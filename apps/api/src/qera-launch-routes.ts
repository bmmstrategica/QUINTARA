/** Routes for QÉRA's launch: the Daily Brief, Assignments, Gmail and Google Calendar, and the feature manager. */
import type { FastifyInstance } from 'fastify';
import type { Db } from './db.ts';
import * as features from './features.ts';
import * as google from './google.ts';
import { dailyBrief, assignments } from './qera-launch.ts';
import { briefingPdf } from './qera-brief-pdf.ts';
import type { LlmProvider, ProviderName } from './qera-gateway/providers.ts';
import { marketNow } from './time.ts';

type Id = { Params: { id: string } };
const ok = async (work: Promise<unknown>) => { await work; return { ok: true }; };

export function registerQeraLaunchRoutes(app: FastifyInstance, db: Db, cfg: { google: google.GoogleConfig | null; providers: Partial<Record<ProviderName, LlmProvider>>; webUrl: string }) {
  const g = cfg.google;
  const today = async (marketId: string) => (await marketNow(db, marketId)).today;
  const days = async (r: { ctx: Parameters<typeof features.myFeatures>[1] }) => (await features.myFeatures(db, r.ctx)).limits.emailDays;

  // What the apps may show this person.
  app.get('/v1/qera/features', (r) => features.myFeatures(db, r.ctx));

  // Today: the Daily Brief; Assignments.
  app.get('/v1/qera/chief', (r) => dailyBrief(db, r.ctx, g));
  app.get('/v1/qera/assignments', (r) => assignments(db, r.ctx));
  // The briefing as a branded document (QÉRA in the Quintara house style).
  app.get('/v1/qera/chief.pdf', async (r, reply) => {
    const brief = await dailyBrief(db, r.ctx, g);
    const { userId } = (await import('./platform.ts')).person(r.ctx);
    const who = (await db.query<{ n: string | null }>(`SELECT coalesce(p.full_name, gu.full_name) AS n FROM users u LEFT JOIN profiles p ON p.user_id = u.id LEFT JOIN guest_accounts gu ON gu.user_id = u.id WHERE u.id = $1`, [userId]))[0]?.n ?? '';
    const f = await briefingPdf(brief, who);
    return reply.type('application/pdf').header('content-disposition', `attachment; filename="${f.name}"`).header('cache-control', 'no-store').send(f.pdf);
  });

  // Google: connecting, with consent, and disconnecting.
  app.get('/v1/qera/google', (r) => google.status(db, r.ctx, g));
  app.post('/v1/qera/google/connect', (r) => google.connect(db, r.ctx, g, r.body));
  // Google's return: open to the browser (the signed state proves who it is); without Google set up, back to the profile.
  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>('/v1/qera/google/callback', async (r, reply) => reply.redirect(g ? await google.callback(db, r.ctx, g, r.query) : `${cfg.webUrl}/qera/profile?google=unavailable`));
  app.delete('/v1/qera/google', (r) => ok(google.disconnect(db, r.ctx, g)));
  app.post('/v1/qera/google/sync', async (r) => {
    const { userId } = (await import('./platform.ts')).person(r.ctx);
    await google.syncIfDue(db, g, userId, await today(r.ctx.marketId), await days(r), true);
    return google.status(db, r.ctx, g);
  });

  // Communications (Gmail).
  app.get('/v1/qera/comms', async (r) => google.communications(db, r.ctx, g, await today(r.ctx.marketId), await days(r)));
  app.patch<Id>('/v1/qera/comms/:id', (r) => ok(google.setEmailState(db, r.ctx, r.params.id, r.body)));
  app.post<Id>('/v1/qera/comms/:id/assign', (r) => google.assignEmail(db, r.ctx, r.params.id, r.body));
  app.post<Id>('/v1/qera/comms/:id/draft', (r) => google.draftReply(db, r.ctx, cfg.providers, r.params.id, r.body));
  app.patch<Id>('/v1/qera/comms/drafts/:id', (r) => ok(google.editDraft(db, r.ctx, r.params.id, r.body)));
  app.post<Id>('/v1/qera/comms/drafts/:id/approve', (r) => google.approveDraft(db, r.ctx, g, r.params.id));

  // Agenda (Google Calendar and calendar addresses).
  app.get('/v1/qera/agenda', async (r) => google.agenda(db, r.ctx, g, await today(r.ctx.marketId), await days(r)));
  app.post('/v1/qera/agenda/requests', (r) => google.proposeMeeting(db, r.ctx, r.body));
  app.post<Id>('/v1/qera/agenda/requests/:id', (r) => google.decideMeeting(db, r.ctx, g, r.params.id, r.body));

  // The feature manager and QÉRA plans held on their own.
  app.get('/admin/v1/qera/controls', (r) => features.listControls(db, r.ctx));
  app.patch<{ Params: { key: string } }>('/admin/v1/qera/controls/:key', (r) => ok(features.updateControl(db, r.ctx, r.params.key, r.body)));
  app.post<{ Params: { key: string } }>('/admin/v1/qera/controls/:key/testers', (r) => ok(features.addTester(db, r.ctx, r.params.key, r.body)));
  app.delete<{ Params: { key: string; userId: string } }>('/admin/v1/qera/controls/:key/testers/:userId', (r) => ok(features.removeTester(db, r.ctx, r.params.key, r.params.userId)));
  app.get('/admin/v1/qera/subscriptions', (r) => features.listSubscriptions(db, r.ctx));
  app.post('/admin/v1/qera/subscriptions', (r) => ok(features.grantSubscription(db, r.ctx, r.body)));
  app.delete<{ Params: { userId: string } }>('/admin/v1/qera/subscriptions/:userId', (r) => ok(features.endSubscription(db, r.ctx, r.params.userId)));
}
