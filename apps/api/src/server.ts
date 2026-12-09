/**
 * Entry point.
 *   DATABASE_URL set   -> PostgreSQL (run `pnpm --filter @quintara/api migrate` first)
 *   DATABASE_URL unset -> an in-memory database, migrated and filled with sample data on start
 */
import { webSearchFromEnv } from './web-search.ts';
import { dueEcbRates } from './currency.ts';
import { socialConfigFromEnv } from './social/connectors.ts';
import { runSocialJobs } from './social/publisher.ts';
import { buildApp } from './app.ts';
import { createMemoryDb, createPostgresDb } from './db.ts';
import { migrate } from './migrate.ts';
import { deliverEmails, MockEmailProvider, ResendEmailProvider } from './email.ts';
import type { EmailProvider } from './email.ts';
import { deliverPartnerBookings } from './partner-bookings.ts';
import { choosePaymentProvider, takesRealPayments } from './payments.ts';
import { localNow } from './time.ts';
import { redisRateLimiter } from './ratelimit.ts';
import { auditObjectStore, mediaObjectStore } from './objects-config.ts';
import { copyDueAuditDays } from './audit-export.ts';
import { purgeDeletedMedia, sweepUnusedMedia } from './media.ts';
import type { RateLimiter } from './ratelimit.ts';
import { dispatchPush, ExpoPushProvider, MockPushProvider } from './push.ts';
import type { PushProvider } from './push.ts';
import { runRenewals } from './renewals.ts';
import { sendWeeklyReport } from './insights.ts';
import { eraseDueAccounts } from './privacy.ts';
import { checkDeployment } from './preflight.ts';
import { purgeExpiredData, retentionFromEnv } from './retention.ts';
import { runChiefOfStaff } from './chief.ts';
import { runAutopilot, runRadar } from './qera-cos.ts';
import { runCitySources } from './city.ts';
import { runLifeReminders } from './platform.ts';
import { anyoneHas } from './features.ts';
import { ensureCatalogue, runMembershipLifecycle } from './memberships.ts';
import { httpCalendarFetcher, syncDueCalendars } from './calendar.ts';
import { seed } from './seed.ts';
import { CloudApiWhatsAppProvider, MockWhatsAppProvider } from './whatsapp.ts';
import type { WhatsAppConfig } from './whatsapp.ts';
import { providersFromEnv } from './qera-gateway/providers.ts';

const production = process.env.NODE_ENV === 'production';
// In production, every setting is checked before anything starts: all the problems are listed at once, then it stops.
if (production) {
  const { errors, warnings } = checkDeployment(process.env);
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  if (errors.length) {
    console.error(`The API cannot start until these are fixed:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
    process.exit(1);
  }
}
const url = process.env.DATABASE_URL;
if (production && !url) throw new Error('DATABASE_URL is required in production.');

const db = url ? createPostgresDb(url) : createMemoryDb();
if (!url) {
  await migrate(db);
  await seed(db, { history: true });
  console.log('Using an in-memory database with sample data. Member: thandi@example.com. Staff: admin@example.com, desk@example.com.');
}

const env = process.env;
const env0 = (key: string) => (process.env[key] ?? '').trim();
// Production signs in with one-time codes sent by email. AUTH_MODE=dev (email alone) is refused in production.
const authMode = process.env.AUTH_MODE === 'code' ? 'code' : 'dev';
if (production && authMode !== 'code') throw new Error('Set AUTH_MODE=code in production.');
// App store review: one address that signs in with a fixed code (REVIEW_EMAIL, REVIEW_CODE: six digits).
const reviewAccount = process.env.REVIEW_EMAIL && /^\d{6}$/.test(process.env.REVIEW_CODE ?? '') ? { email: process.env.REVIEW_EMAIL, code: process.env.REVIEW_CODE! } : null;

// Email: Resend when RESEND_API_KEY and EMAIL_FROM are set. In development without them, each message is printed
// (sign-in codes included), so links and codes can be followed. Production refuses to start without a mail service,
// as nobody could sign in.
let email: EmailProvider;
if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
  email = new ResendEmailProvider({ apiKey: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM });
} else {
  if (production) throw new Error('Set RESEND_API_KEY and EMAIL_FROM: sign-in codes and notifications are sent by email.');
  const mock = new MockEmailProvider();
  const keep = mock.send.bind(mock);
  mock.send = async (message) => { await keep(message); console.log(`\n[email not sent: development] To: ${message.to}\nSubject: ${message.subject}\n${message.text}\n`); };
  email = mock;
}
const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';

// Two-factor authentication. Members, guests and applicants choose: optional by default (asked only of those who
// have set it up, and they may turn it off); TWO_FACTOR=required|optional|off changes that. Staff in the admin
// console must use it in production (TWO_FACTOR_STAFF in development). MFA_ENCRYPTION_KEY (32+ characters)
// encrypts authenticator secrets; production refuses to start without it.
const policyFrom = (value: string, fallback: 'required' | 'optional' | 'off') => (['required', 'optional', 'off'].includes(value) ? value : fallback) as 'required' | 'optional' | 'off';
const twoFactorPolicy = policyFrom(env0('TWO_FACTOR'), 'optional');
const staffTwoFactorPolicy = production ? 'required' : policyFrom(env0('TWO_FACTOR_STAFF'), twoFactorPolicy);
const mfaKey = (process.env.MFA_ENCRYPTION_KEY ?? '').length >= 32 ? process.env.MFA_ENCRYPTION_KEY! : production ? null : 'development-only-two-factor-key-do-not-use';
if (!mfaKey) throw new Error('Set MFA_ENCRYPTION_KEY (32 or more random characters): it encrypts the authenticator secrets for two-factor sign-in.');
if (production && process.env.CALENDAR_SECRET && process.env.CALENDAR_SECRET === process.env.MFA_ENCRYPTION_KEY) throw new Error('Use a different MFA_ENCRYPTION_KEY from CALENDAR_SECRET.');
// App store review: the review account's second step takes a fixed six-digit code (REVIEW_2FA_CODE).
const reviewSecondCode = /^\d{6}$/.test(process.env.REVIEW_2FA_CODE ?? '') ? process.env.REVIEW_2FA_CODE! : null;
if (reviewAccount && production && !reviewSecondCode) throw new Error('Set REVIEW_2FA_CODE (six digits) for the review account, or remove REVIEW_EMAIL.');
if (reviewAccount && reviewSecondCode === reviewAccount.code) throw new Error('REVIEW_2FA_CODE must differ from REVIEW_CODE.');

// QÉRA on WhatsApp. With Meta's details set, messages go through the WhatsApp Cloud API. In development a stand-in
// keeps what would be sent and prints it. In production without them, the apps say WhatsApp is not available yet.
const whatsappReady = env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN && env.WHATSAPP_BUSINESS_NUMBER && (env.WHATSAPP_NUMBER_SECRET ?? '').length >= 32;
let whatsapp: WhatsAppConfig | null = null;
if (whatsappReady) {
  whatsapp = { provider: new CloudApiWhatsAppProvider({ token: env.WHATSAPP_ACCESS_TOKEN!, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID! }), businessNumber: env.WHATSAPP_BUSINESS_NUMBER!,
    verifyToken: env.WHATSAPP_VERIFY_TOKEN!, appSecret: env.WHATSAPP_APP_SECRET!, numberSecret: env.WHATSAPP_NUMBER_SECRET! };
} else if (!production) {
  const provider = new MockWhatsAppProvider();
  const keep = provider.send.bind(provider);
  provider.send = async (to, message) => { const sent = await keep(to, message); console.log(`\n[WhatsApp not sent: development] To: +${to}\n${message.text}${message.type === 'buttons' ? `\n[${message.buttons.map((b) => b.title).join('] [')}]` : ''}\n`); return sent; };
  whatsapp = { provider, businessNumber: '+27 21 000 0000', verifyToken: 'development-verify-token', appSecret: 'development-app-secret', numberSecret: 'development-only-whatsapp-secret-do-not-use' };
}

// Push notifications go through Expo's push service (Apple and Google behind it), set up with the app's EAS
// credentials. EXPO_ACCESS_TOKEN is optional ("enhanced push security" in the Expo project). PUSH=off turns push
// off; in development a stand-in prints what would be sent.
let push: PushProvider | undefined;
if (env0('PUSH') === 'off') push = undefined;
else if (production || env0('PUSH') === 'expo') push = new ExpoPushProvider(process.env.EXPO_ACCESS_TOKEN || undefined);
else {
  const mock = new MockPushProvider();
  const keep = mock.send.bind(mock);
  mock.send = async (messages) => { const out = await keep(messages); for (const m of messages) console.log(`\n[push not sent: development] To: ${m.to.slice(0, 24)}…\n${m.title}: ${m.body}\n`); return out; };
  push = mock;
}
// Payments: simulated in development (and on a staging deployment, DEPLOY_ENV=staging). Production refuses payments
// until a real provider's adapter is written and passed here (see payments.ts): it never marks anything paid without money.
// The test checkout sends members to a page on the API itself, so it needs the API's public address (API_URL).
const apiUrl = env0('API_URL') || (production ? '' : `http://localhost:${process.env.PORT ?? 4000}`);
const payments = choosePaymentProvider({ production, deployEnv: env0('DEPLOY_ENV'), mode: env0('PAYMENTS'), apiUrl, secret: env0('PAYMENTS_TEST_SECRET') });
if (production && !takesRealPayments(payments)) console.warn(`Payments: ${payments.name}${payments.hosted ? ' (test checkout)' : ''}. No money can be taken until a payment provider is configured.`);

// Sign-in attempts per address per minute (10). Development and test runs may raise it (SIGN_IN_LIMIT); production never.
const signInLimit = !production && Number(env0('SIGN_IN_LIMIT')) > 0 ? Number(env0('SIGN_IN_LIMIT')) : undefined;

// Rate limits are shared through Redis when REDIS_URL is set (needed once more than one API process runs); otherwise
// they are counted in this process.
let rateLimiter: RateLimiter | undefined;
let redis: { quit(): Promise<unknown> } | undefined;
if (env0('REDIS_URL')) {
  const shared = redisRateLimiter(env0('REDIS_URL'), (message) => console.error(message));
  redis = { quit: shared.quit };
  rateLimiter = shared.limiter;
  console.log('Rate limits: shared through Redis.');
} else if (production) {
  console.warn('Rate limits: counted in this process. Set REDIS_URL before running more than one API process.');
}

// Photographs in an S3-compatible bucket when MEDIA_S3_BUCKET is set; otherwise in the database (fine to start with,
// heavy once the library grows). Moving existing photographs: pnpm --filter @quintara/api run media:to-objects
const objects = mediaObjectStore(env0) ?? undefined;
if (objects) console.log('Photographs: in object storage.');
else if (production) console.warn('Photographs: in the database. Set MEDIA_S3_BUCKET to keep them in object storage.');

// Daily copies of the audit log in a write-once bucket (S3 Object Lock, compliance mode), kept AUDIT_RETENTION_DAYS.
const auditCopies = auditObjectStore(env0);
const auditRetentionDays = Math.max(1, Number(env0('AUDIT_RETENTION_DAYS')) || 2555);
if (production && !auditCopies) console.warn('Audit log: no copies outside the database. Set AUDIT_S3_BUCKET (a bucket with Object Lock).');

const llmProviders = providersFromEnv(process.env);
const socialConfig = socialConfigFromEnv(process.env);
if (production && socialConfig && !Object.keys(socialConfig.apps).some((k) => socialConfig.apps[k as keyof typeof socialConfig.apps])) console.warn('Social Studio: no platform app credentials set; only sandbox accounts can be connected.');
const app = await buildApp(db, {
  rateLimiter,
  objects,
  signInLimit,
  webOrigins: (process.env.WEB_ORIGINS ?? 'http://localhost:3000,http://localhost:3001,http://localhost:3002').split(',').map((origin) => origin.trim()),
  authMode,
  reviewAccount,
  secureCookies: production,
  payments,
  push,
  // QÉRA's hosted models: ANTHROPIC_API_KEY, OPENAI_API_KEY and/or GEMINI_API_KEY. They are used only once an
  // administrator turns hosted models on in the QÉRA Control Centre; until then QÉRA runs on its built-in rules.
  llmProviders,
  webSearch: webSearchFromEnv(process.env),
  // Replace with the real mail service's adapter (see email.ts). The stand-in sends nothing.
  email,
  webUrl,
  // Encrypts the calendar addresses members give QÉRA. Without it, only the sample calendar can be connected.
  whatsapp,
  google: process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.CALENDAR_SECRET && process.env.CALENDAR_SECRET.length >= 32
    ? { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, secret: process.env.CALENDAR_SECRET,
      redirectUri: `${(process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '')}/v1/qera/google/callback`, webUrl: (process.env.WEB_URL ?? 'http://localhost:3000').replace(/\/$/, '') }
    : null,
  // QÉRA Social Studio: SOCIAL_TOKEN_KEY (or CALENDAR_SECRET) and each platform's app credentials; without them only sandbox accounts can be connected.
  social: socialConfig,
  calendar: { secret: process.env.CALENDAR_SECRET && process.env.CALENDAR_SECRET.length >= 32 ? process.env.CALENDAR_SECRET : production ? null : 'development-only-calendar-secret-do-not-use' },
  // Supporting documents in the Finance Centre are encrypted with FINANCE_DOCUMENT_KEY, or a key derived from the two-factor key.
  financeKey: env0('FINANCE_DOCUMENT_KEY').length >= 32 ? env0('FINANCE_DOCUMENT_KEY') : `finance|${mfaKey}`,
  twoFactor: { policy: twoFactorPolicy, staffPolicy: staffTwoFactorPolicy, key: mfaKey, issuer: 'Quintara', review: reviewAccount && reviewSecondCode ? { email: reviewAccount.email, code: reviewSecondCode } : null },
  // Behind a load balancer: TRUST_PROXY=true (or the proxy's address), so rate limits see the real address.
  trustProxy: env0('TRUST_PROXY') === 'true' ? true : env0('TRUST_PROXY') || false,
  // The admin console: up to STAFF_SEATS active accounts (five unless set), and its address for new staff's emails.
  staffSeats: Math.max(1, Math.min(50, Number(env0('STAFF_SEATS')) || 5)),
  adminUrl: env0('ADMIN_URL') || (production ? 'https://admin.quintaraapp.com' : 'http://localhost:3001'),
  logger: true,
});
const calendarConfig = { fetcher: httpCalendarFetcher, secret: process.env.CALENDAR_SECRET && process.env.CALENDAR_SECRET.length >= 32 ? process.env.CALENDAR_SECRET : production ? null : 'development-only-calendar-secret-do-not-use', allowSample: !production };
await app.listen({ port: Number(process.env.PORT ?? 4000), host: process.env.HOST ?? '127.0.0.1' });

// Housekeeping: retry any email that did not go out, erase closed accounts whose cooling-off period has ended,
// and let QÉRA send what it sends of its own accord.
// Working records past their retention period (retention.ts), checked hourly. A bad RETENTION_*_DAYS stops the start.
const retention = retentionFromEnv(process.env);
let retentionAt = 0;
let sweptAt = 0;
// The membership catalogue for every city, as drafts (idempotent): nothing is on sale until approved.
void ensureCatalogue(db).catch((error) => app.log.error(error));
const housekeeping = setInterval(() => {
  if (Date.now() - retentionAt >= 3_600_000) {
    retentionAt = Date.now();
    void purgeExpiredData(db, retention).then((r) => { if (Object.values(r).some((n) => n > 0)) app.log.info(r, 'retention'); }).catch((error) => app.log.error(error));
  }
  void deliverEmails(db, email, webUrl).then(() => deliverPartnerBookings(db, email, webUrl)).catch((error) => app.log.error(error));
  void eraseDueAccounts(db).then((n) => { if (n) app.log.info(`Erased ${n} closed account(s).`); }).catch((error) => app.log.error(error));
  // Pictures nothing uses any more (replaced or removed anywhere, or uploaded and never used) are deleted every ten
  // minutes, an hour after upload at the earliest, to free the space.
  if (Date.now() - sweptAt >= 600_000) {
    sweptAt = Date.now();
    void sweepUnusedMedia(db).then((n) => { if (n) app.log.info(`Deleted ${n} unused photograph(s).`); }).catch((error) => app.log.error(error));
  }
  // Files of deleted photographs (replaced pictures, erased accounts) are removed from the bucket too.
  if (objects) void purgeDeletedMedia(db, objects).then((n) => { if (n) app.log.info(`Removed the files of ${n} deleted photograph(s).`); }).catch((error) => app.log.error(error));
  // QÉRA as Chief of Staff: due reminders, the Monday brief, dates coming up and tomorrow's bookings.
  void runChiefOfStaff(db).catch((error) => app.log.error(error));
  // Reference exchange rates (USD and EUR to rand) from the European Central Bank, every six hours.
  void dueEcbRates(db).catch((error) => app.log.warn(error));
  // QÉRA Social Studio: the publishing queue, platform confirmations, account health, metrics, proactive help and Level 3.
  void runSocialJobs(db, { config: socialConfig, objects: objects ?? null, providers: llmProviders }).catch((error) => app.log.error(error));
  // QÉRA Radar (what members asked QÉRA to watch) and Autopilot (what they delegated): checked each minute, each
  // watch at most every ten minutes, each delegation when it is due.
  // Paused capabilities cost nothing: their background work runs only while they are on for someone.
  void (async () => {
    if (await anyoneHas(db, 'radar')) await runRadar(db);
    if (await anyoneHas(db, 'autopilot')) await runAutopilot(db);
  })().catch((error) => app.log.error(error));
  // The City Intelligence Engine: each trusted source when it is due (weather hourly; notices once configured).
  // Life Manager reminders, once per due date.
  void runCitySources(db).then((r) => { const bad = r.filter((x) => !x.ok); if (bad.length) app.log.warn(bad, 'city sources'); }).catch((error) => app.log.error(error));
  void runLifeReminders(db).catch((error) => app.log.error(error));
  // Memberships: start on their day, remind, renew what members authorised, expire back to Access; credits expire.
  void runMembershipLifecycle(db, payments).catch((error) => app.log.error(error));
  // Members' calendars, read again every half hour for the daily brief.
  void syncDueCalendars(db, calendarConfig).catch((error) => app.log.error(error));
  // Membership renewals: reminders, charges that are due, and lapses. Not run in production while payments are the
  // stand-in, which would mark renewals paid without taking any money.
  if (!production || takesRealPayments(payments)) void runRenewals(db, payments).then((r) => { if (r.renewed + r.failed + r.lapsed) app.log.info(r, 'renewals'); }).catch((error) => app.log.error(error));
  // Yesterday's audit log, copied to write-once storage (AUDIT_S3_BUCKET, with Object Lock).
  if (auditCopies) void copyDueAuditDays(db, auditCopies, { retentionDays: auditRetentionDays }).then((days) => { if (days.length) app.log.info(`Audit log copied for ${days.join(', ')}.`); }).catch((error) => app.log.error(error));
  // The weekly insights report, Monday from 07:00, to the staff who asked for it.
  void sendWeeklyReport(db, email, env0('ADMIN_URL') || (production ? 'https://admin.quintaraapp.com' : 'http://localhost:3001')).catch((error) => app.log.error(error));
}, 60_000);
housekeeping.unref();

// Push notifications are sent within a few seconds of being created.
let pushing = false;
const pushLoop = setInterval(() => {
  if (!push || pushing) return;
  pushing = true;
  void dispatchPush(db, push).catch((error) => app.log.error(error)).finally(() => { pushing = false; });
}, 4_000);
pushLoop.unref();

// Graceful shutdown (a deploy or a scale-down sends SIGTERM): stop taking requests, let those in flight finish, then
// close the database and Redis. A second signal, or 25 seconds, ends the process regardless.
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (stopping) process.exit(1);
    stopping = true;
    app.log.info(`${signal}: finishing requests in flight, then stopping.`);
    setTimeout(() => process.exit(1), 25_000).unref();
    clearInterval(housekeeping); clearInterval(pushLoop);
    void app.close()
      .then(() => redis?.quit())
      .then(() => db.close())
      .then(() => process.exit(0), (error) => { app.log.error(error); process.exit(1); });
  });
}
