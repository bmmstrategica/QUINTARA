/**
 * QÉRA for market entry: the launch settings (the seven core capabilities on; the rest paused, refused by the API and
 * kept from the model), the feature manager (stages, plans, cities, categories and testers, without a deployment),
 * QÉRA plans independent of membership, the Daily Brief for everyone, Assignments, and Gmail and Google Calendar with
 * consent and approval before anything reaches Google. Google is a scripted stand-in.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ApiError } from '@quintara/api-client';
import { emailSignals, findConflicts, QERA_CAPABILITIES, routeCapability, toolCapability } from '@quintara/domain';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';
import type { GoogleFetch } from '../src/google.ts';

const fails = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;
const at = (h: number, m = 0) => { const d = new Date(); d.setUTCHours(h, m, 0, 0); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString(); };

/** Google, scripted: the consent exchange, Gmail metadata, Calendar events, and what QÉRA asks Google to create. */
class FakeGoogle {
  calls: { url: string; method: string; body?: string }[] = [];
  fetch: GoogleFetch = async (url, init) => {
    this.calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
    const ok = (json: unknown) => ({ status: 200, json: async () => json });
    if (url.startsWith('https://oauth2.googleapis.com/token')) return ok({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600, scope: 'openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/calendar.events' });
    if (url.startsWith('https://oauth2.googleapis.com/revoke')) return ok({});
    if (url.startsWith('https://openidconnect.googleapis.com')) return ok({ email: 'naledi.qera@gmail.com' });
    if (url.includes('/gmail/v1/users/me/messages?')) return ok({ messages: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }] });
    if (url.includes('/gmail/v1/users/me/messages/m1')) return ok({ id: 'm1', threadId: 't1', labelIds: ['UNREAD', 'IMPORTANT'], snippet: 'Can you send the signed lease by Friday? It is urgent.', internalDate: String(Date.now() - 3_600_000), payload: { headers: [{ name: 'From', value: 'Sipho Dlamini <sipho@lease.co.za>' }, { name: 'Subject', value: 'Lease renewal' }] } });
    if (url.includes('/gmail/v1/users/me/messages/m2')) return ok({ id: 'm2', threadId: 't2', labelIds: [], snippet: 'Thanks for lunch. I will send the proposal tomorrow.', internalDate: String(Date.now() - 7_200_000), payload: { headers: [{ name: 'From', value: 'Amara <amara@studio.com>' }, { name: 'Subject', value: 'Lunch' }] } });
    if (url.includes('/gmail/v1/users/me/messages/m3')) return ok({ id: 'm3', threadId: 't3', labelIds: ['UNREAD'], snippet: 'Your weekly digest is here', internalDate: String(Date.now() - 9_000_000), payload: { headers: [{ name: 'From', value: 'Digest <newsletter@news.com>' }, { name: 'Subject', value: 'Weekly digest' }] } });
    if (url.includes('/gmail/v1/users/me/drafts')) return ok({ id: 'draft-1' });
    if (url.includes('/calendar/v3/calendars/primary/events?timeMin')) return ok({ items: [
      { id: 'e1', summary: 'Board meeting', start: { dateTime: at(8) }, end: { dateTime: at(10) }, attendees: [{ email: 'sipho@lease.co.za' }, { email: 'me@x.com', self: true }] },
      { id: 'e2', summary: 'Dentist', start: { dateTime: at(9) }, end: { dateTime: at(9, 30) } },
    ] });
    if (url.includes('/calendar/v3/calendars/primary/events?sendUpdates')) return ok({ id: 'new-event' });
    return { status: 404, json: async () => ({}) };
  };
}

let server: TestServer;
const google = new FakeGoogle();
let admin: Awaited<ReturnType<TestServer['staff']>>;

before(async () => {
  server = await startServer({ google: { clientId: 'cid', clientSecret: 'secret', redirectUri: 'http://api.test/v1/qera/google/callback', webUrl: 'https://app.quintara.test', secret: 'test-calendar-secret-of-at-least-32-characters', fetch: google.fetch } }, { launchFeatures: true });
  admin = await server.staff('admin@example.com');
});
after(async () => { await server.close(); });

const member = async (email = 'thandi@example.com') => { const api = server.client(); await api.signIn({ email }); return api; };
const guest = async (email: string, fullName = 'Naledi Guest') => { const api = server.client(); await api.createGuestAccount({ fullName, email }); return api; };

describe('the register', () => {
  test('every route and tool of a paused capability is owned by it; seven core capabilities', () => {
    assert.equal(QERA_CAPABILITIES.filter((c) => c.group === 'core').length, 7);
    assert.equal(routeCapability('GET', '/v1/qera/radar'), 'radar');
    assert.equal(routeCapability('POST', '/v1/qera/plans'), 'documents');
    assert.equal(routeCapability('GET', '/v1/qera/plans'), null);
    assert.equal(toolCapability('search_web'), 'web_research');
    assert.equal(toolCapability('create_itinerary'), 'documents');
    assert.equal(toolCapability('book_experience'), 'concierge');
  });
  test('email signals: urgency, replies owed, commitments and follow-ups; automated mail is ignored', () => {
    const s = emailSignals({ from: 'Sipho <sipho@x.com>', subject: 'Lease', snippet: 'Can you send the signed lease by Friday? It is urgent.', receivedAt: '' }, '2026-12-07');
    assert.ok(s.urgent && s.needsReply);
    assert.ok(s.commitments.some((c) => /send the signed lease/.test(c)));
    assert.equal(s.followUpOn, '2026-12-11');
    assert.deepEqual(emailSignals({ from: 'newsletter@news.com', subject: 'Urgent: sale today', snippet: 'Can you believe it?', receivedAt: '' }, '2026-12-07'), { urgent: false, needsReply: false, commitments: [], followUpOn: null });
    assert.equal(findConflicts([{ id: 'a', title: 'A', startsAt: at(8), endsAt: at(10) }, { id: 'b', title: 'B', startsAt: at(9), endsAt: at(9, 30) }, { id: 'c', title: 'C', startsAt: at(11), endsAt: at(12) }]).length, 1);
  });
});

describe('the launch settings', () => {
  test('the core is on; paused capabilities are refused by the API and hidden', async () => {
    const api = await member();
    const f = await api.qera<{ features: Record<string, boolean>; planName: string }>('GET', '/features');
    for (const k of ['daily', 'agenda', 'communications', 'delegate', 'memory', 'concierge', 'voice', 'lifestyle', 'find_my_people', 'city_intel']) assert.equal(f.features[k], true, k);
    for (const k of ['documents', 'web_research', 'lens', 'autopilot', 'radar', 'splits', 'whatsapp', 'journey', 'landing']) assert.equal(f.features[k], false, k);
    await assert.rejects(api.qera('GET', '/radar'), fails('forbidden'));
    await assert.rejects(api.qera('GET', '/autopilot'), fails('forbidden'));
    await assert.rejects(api.qera('GET', '/splits'), fails('forbidden'));
    await assert.rejects(api.qera('POST', '/plans', { kind: 'day' }), fails('forbidden'));
    await assert.rejects(api.qera('POST', '/lens', { mode: 'menu', image: 'x' }), fails('forbidden'));
    // Nothing was deleted: the tables are there and the data with them.
    assert.ok((await server.db.query(`SELECT 1 FROM information_schema.tables WHERE table_name IN ('qera_watches', 'qera_delegations', 'qera_splits')`)).length === 3);
  });

  test('the console stages a capability: beta for named testers, then live for a plan, a city or a category', async () => {
    const api = await member();
    const me = (await server.db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'thandi@example.com'`))[0]!.id;
    const ctl = (await admin('GET', '/admin/v1/qera/controls')).body;
    assert.ok(ctl.controls.some((c: { key: string; group: string }) => c.key === 'coding_assistance' && c.group === 'not_built'));
    assert.equal((await admin('PATCH', '/admin/v1/qera/controls/coding_assistance', { stage: 'live' })).status, 403);
    assert.equal((await admin('PATCH', '/admin/v1/qera/controls/radar', { stage: 'beta' })).status, 200);
    await assert.rejects(api.qera('GET', '/radar'), fails('forbidden'));
    assert.equal((await admin('POST', '/admin/v1/qera/controls/radar/testers', { email: 'thandi@example.com' })).status, 200);
    assert.ok(Array.isArray(await api.qera('GET', '/radar')));
    const other = await member('kabelo@example.com').catch(() => null);
    if (other) await assert.rejects(other.qera('GET', '/radar'), fails('forbidden'));
    assert.equal((await admin('DELETE', `/admin/v1/qera/controls/radar/testers/${me}`)).status, 200);
    // Live, but only for non-members: a member is refused; for members, let in.
    assert.equal((await admin('PATCH', '/admin/v1/qera/controls/radar', { stage: 'live', categories: ['non_member'] })).status, 200);
    await assert.rejects(api.qera('GET', '/radar'), fails('forbidden'));
    assert.equal((await admin('PATCH', '/admin/v1/qera/controls/radar', { categories: ['member'] })).status, 200);
    assert.ok(Array.isArray(await api.qera('GET', '/radar')));
    // Only in a city the person is not in: refused.
    assert.equal((await admin('PATCH', '/admin/v1/qera/controls/radar', { categories: [], markets: ['johannesburg'] })).status, 200);
    await assert.rejects(api.qera('GET', '/radar'), fails('forbidden'));
    // Back off for the launch.
    assert.equal((await admin('PATCH', '/admin/v1/qera/controls/radar', { stage: 'off', markets: [] })).status, 200);
    // A member of staff without the right cannot change features.
    const content = await server.staff('content@example.com');
    assert.equal((await content('PATCH', '/admin/v1/qera/controls/radar', { stage: 'live' })).status, 403);
    assert.ok((await server.db.query(`SELECT 1 FROM audit_logs WHERE action = 'qera.feature.controlled'`)).length >= 3);
  });

  test('QÉRA without membership: Essential for free; a granted plan opens multi-step instructions', async () => {
    const g = await guest('plan.guest@example.com', 'Lindiwe Guest');
    assert.equal((await g.qera<{ plan: string }>('GET', '/features')).plan, 'essential');
    await assert.rejects(g.qera('POST', '/commands', { instruction: 'Organise a birthday dinner for six on Friday' }), fails('forbidden'));
    assert.equal((await admin('POST', '/admin/v1/qera/subscriptions', { email: 'plan.guest@example.com', plan: 'plus', source: 'beta' })).status, 200);
    const f = await g.qera<{ plan: string; planName: string; limits: { emailDays: number } }>('GET', '/features');
    assert.deepEqual([f.plan, f.planName, f.limits.emailDays], ['plus', 'QÉRA Plus', 7]);
    const plans = (await admin('GET', '/admin/v1/qera/plans')).body.plans;
    assert.deepEqual(plans.map((p: { name: string; priceMinor: number | null }) => [p.name, p.priceMinor]).slice(0, 3), [['QÉRA Essential', 0], ['QÉRA Plus', 59_900], ['QÉRA Executive', 85_900]]);
    assert.equal((await admin('PATCH', '/admin/v1/qera/plans/plus', { priceMinor: 64_900, limits: { asksPerDay: 120 } })).status, 200);
    assert.equal((await g.qera<{ limits: { asksPerDay: number } }>('GET', '/features')).limits.asksPerDay, 120);
  });
});

describe('the Daily Brief, Assignments, Gmail and Calendar', () => {
  test('the briefing downloads as a branded PDF for its owner only', async () => {
    assert.equal((await server.app.inject({ method: 'GET', url: '/v1/qera/chief.pdf' })).statusCode, 401);
    const signIn = await server.app.inject({ method: 'POST', url: '/v1/session', payload: { email: 'thandi@example.com' } });
    const cookie = signIn.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const res = await server.app.inject({ method: 'GET', url: '/v1/qera/chief.pdf', headers: { cookie } });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.headers['content-type']), /application\/pdf/);
    assert.match(String(res.headers['content-disposition']), /QERA_.+-briefing_\d{4}-\d{2}-\d{2}\.pdf/);
    assert.equal(res.rawPayload.subarray(0, 5).toString(), '%PDF-');
  });

  test('a non-member has a Daily Brief and Assignments', async () => {
    const g = await guest('brief.guest@example.com');
    const brief = await g.qera<{ greeting: string; features: Record<string, boolean>; communications: { connected: boolean } | null }>('GET', '/chief');
    assert.match(brief.greeting, /Naledi/);
    assert.equal(brief.communications?.connected, false);
    await g.qera('POST', '/life', { kind: 'task', title: 'Renew the car licence', dueAt: new Date(Date.now() - 3_600_000).toISOString() });
    const a = await g.qera<{ tasks: { title: string }[] }>('GET', '/assignments');
    assert.ok(a.tasks.some((t) => t.title === 'Renew the car licence'));
    assert.ok((await g.qera<{ priorities: { title: string }[] }>('GET', '/chief')).priorities.some((p) => p.title === 'Renew the car licence'));
  });

  test('connecting Google needs consent; Gmail is read for what matters; drafts and meetings wait for approval', async () => {
    const g = await guest('naledi.qera@example.com');
    await assert.rejects(g.qera('POST', '/google/connect', { gmail: true, calendar: true }), fails('validation'));
    const { url } = await g.qera<{ url: string }>('POST', '/google/connect', { gmail: true, calendar: true, consent: true });
    const auth = new URL(url);
    assert.equal(auth.searchParams.get('access_type'), 'offline');
    assert.match(auth.searchParams.get('scope')!, /gmail\.readonly/);
    const userId = (await server.db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'naledi.qera@example.com'`))[0]!.id;
    assert.equal((await server.db.query(`SELECT 1 FROM consent_events WHERE user_id = $1 AND consent_key IN ('qera_gmail', 'qera_calendar') AND granted`, [userId])).length, 2);
    // Google sends the browser back with a code; QÉRA keeps the tokens encrypted.
    const back = await server.app.inject({ method: 'GET', url: `/v1/qera/google/callback?code=abc&state=${encodeURIComponent(auth.searchParams.get('state')!)}` });
    assert.equal(back.statusCode, 302);
    assert.match(String(back.headers.location), /google=connected/);
    const stored = (await server.db.query<{ refresh_sealed: string; gmail: boolean; calendar: boolean }>('SELECT refresh_sealed, gmail, calendar FROM qera_google_accounts WHERE user_id = $1', [userId]))[0]!;
    assert.ok(stored.gmail && stored.calendar && !stored.refresh_sealed.includes('rt-1'));
    // A forged state is refused.
    assert.match(String((await server.app.inject({ method: 'GET', url: '/v1/qera/google/callback?code=abc&state=forged' })).headers.location), /google=failed/);

    // Communications: urgent, a reply owed and a commitment; the newsletter is ignored.
    const comms = await g.qera<{ items: { id: string; urgent: boolean; needsReply: boolean; commitments: string[] }[]; summary: { urgent: number } }>('GET', '/comms');
    const lease = comms.items.find((i) => i.id === 'm1')!;
    assert.ok(lease.urgent && lease.needsReply && lease.commitments.length);
    assert.ok(!comms.items.find((i) => i.id === 'm3')!.urgent);
    const kept = (await server.db.query<{ snippet: string }>(`SELECT snippet FROM qera_email_items WHERE user_id = $1 AND message_id = 'm1'`, [userId]))[0]!;
    assert.ok(kept.snippet.length <= 500);

    // The Daily Brief brings it together: the urgent email, the clash tomorrow is not today's, and approvals.
    const brief = await g.qera<{ communications: { urgent: { id: string }[] }; briefing: string }>('GET', '/chief');
    assert.ok(brief.communications.urgent.some((u) => u.id === 'm1'));
    assert.match(brief.briefing, /urgent/);

    // A reply, drafted by QÉRA, reaches Gmail only when approved (as a draft; QÉRA never sends).
    const draft = await g.qera<{ id: string; body: string }>('POST', '/comms/m1/draft', { intent: 'I will send it on Thursday' });
    assert.match(draft.body, /Thursday/);
    assert.ok(!google.calls.some((c) => c.url.includes('/drafts')));
    await g.qera('POST', `/comms/drafts/${draft.id}/approve`, {});
    const sent = google.calls.find((c) => c.url.includes('/drafts'))!;
    assert.equal(sent.method, 'POST');
    assert.ok(!google.calls.some((c) => c.url.includes('/messages/send')));

    // A commitment becomes an assignment.
    const assigned = await g.qera<{ lifeItemId: string }>('POST', '/comms/m2/assign', {});
    assert.ok(assigned.lifeItemId);
    assert.ok((await g.qera<{ tasks: { id: string }[] }>('GET', '/assignments')).tasks.some((t) => t.id === assigned.lifeItemId));

    // Agenda: the week, the clash, and preparation for the board meeting (Sipho wrote about the lease).
    const agenda = await g.qera<{ events: { title: string }[]; conflicts: unknown[]; prep: { title: string; recentEmails: string[] }[] }>('GET', '/agenda');
    assert.equal(agenda.events.length, 2);
    assert.equal(agenda.conflicts.length, 1);
    assert.ok(agenda.prep.find((p) => p.title === 'Board meeting')!.recentEmails.some((e) => /Lease/.test(e)));
    // A meeting QÉRA proposes is created only on approval, with its clash shown.
    const proposed = await g.qera<{ id: string; conflicts: string[] }>('POST', '/agenda/requests', { title: 'Call with Amara', startsAt: at(9, 15), endsAt: at(9, 45), attendees: ['amara@studio.com'] });
    assert.ok(proposed.conflicts.length >= 1);
    assert.ok(!google.calls.some((c) => c.url.includes('sendUpdates')));
    await g.qera('POST', `/agenda/requests/${proposed.id}`, { decision: 'approve' });
    assert.ok(google.calls.some((c) => c.url.includes('sendUpdates=all') && c.method === 'POST'));

    // Disconnecting revokes at Google and forgets what QÉRA read.
    await g.qera('DELETE', '/google');
    assert.ok(google.calls.some((c) => c.url.includes('/revoke')));
    assert.equal((await server.db.query('SELECT 1 FROM qera_email_items WHERE user_id = $1', [userId])).length, 0);
    assert.equal((await server.db.query(`SELECT 1 FROM calendar_events WHERE user_id = $1 AND uid LIKE 'google:%'`, [userId])).length, 0);
    assert.equal((await server.db.query(`SELECT 1 FROM consent_events WHERE user_id = $1 AND NOT granted`, [userId])).length, 2);
  });

  test('when Communications is switched off, its routes are refused and the brief leaves it out', async () => {
    assert.equal((await admin('PATCH', '/admin/v1/qera/controls/communications', { stage: 'off' })).status, 200);
    const g = await guest('off.guest@example.com');
    await assert.rejects(g.qera('GET', '/comms'), fails('forbidden'));
    assert.equal((await g.qera<{ communications: unknown }>('GET', '/chief')).communications, null);
    assert.equal((await admin('PATCH', '/admin/v1/qera/controls/communications', { stage: 'live' })).status, 200);
  });
});
