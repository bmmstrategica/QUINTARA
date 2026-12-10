/**
 * Routes for QÉRA, Your Chief of Staff (qera-cos.ts) and QÉRA Intelligence for partners (partner-intelligence.ts).
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { requireStaff } from './context.ts';
import type { Db } from './db.ts';
import type { EmailProvider } from './email.ts';
import * as cos from './qera-cos.ts';
import * as pi from './partner-intelligence.ts';
import type { LlmProvider, ProviderName } from './qera-gateway/providers.ts';

const noContent = async (work: Promise<unknown>, reply: FastifyReply) => { await work; return reply.status(204).send(); };

export function registerQeraCosRoutes(app: FastifyInstance, db: Db, providers: Partial<Record<ProviderName, LlmProvider>>, portal: { email: EmailProvider; webUrl: string }): void {
  // GET /v1/qera/chief (the Daily Brief) is in qera-launch-routes.ts, for members and non-members alike.
  app.post('/v1/qera/plans', (r) => cos.createPlan(db, r.ctx, r.body));
  // The QÉRA subscriptions, for everyone (visitors included): only plans management has approved, never internal limits.
  app.get('/v1/qera/subscriptions', async () => ({ plans: (await cos.listPlans(db)).filter((x) => x.status === 'approved' || x.status === 'active').map(({ key, name, priceMinor, period, features, includedWith }) => ({ key, name, priceMinor, currency: 'ZAR', period, features, includedWith })) }));
  app.get('/v1/qera/pulse', (r) => cos.getPulse(db, r.ctx));
  app.get<{ Params: { key: string }; Querystring: { budget?: string; occasion?: string } }>('/v1/qera/moments/:key', (r) => cos.getMoment(db, r.ctx, r.params.key, r.query));

  app.get('/v1/qera/radar', (r) => cos.listWatches(db, r.ctx));
  app.post('/v1/qera/radar', (r) => cos.createWatch(db, r.ctx, r.body));
  app.patch<{ Params: { id: string } }>('/v1/qera/radar/:id', (r, reply) => noContent(cos.updateWatch(db, r.ctx, r.params.id, r.body), reply));
  app.delete<{ Params: { id: string } }>('/v1/qera/radar/:id', (r, reply) => noContent(cos.deleteWatch(db, r.ctx, r.params.id), reply));
  app.patch<{ Params: { id: string } }>('/v1/qera/radar/hits/:id', (r, reply) => noContent(cos.setHit(db, r.ctx, r.params.id, r.body), reply));

  app.get('/v1/qera/autopilot', (r) => cos.listDelegations(db, r.ctx));
  app.post('/v1/qera/autopilot', (r) => cos.createDelegation(db, r.ctx, r.body));
  app.patch<{ Params: { id: string } }>('/v1/qera/autopilot/:id', (r, reply) => noContent(cos.updateDelegation(db, r.ctx, r.params.id, r.body), reply));
  app.delete<{ Params: { id: string } }>('/v1/qera/autopilot/:id', (r, reply) => noContent(cos.deleteDelegation(db, r.ctx, r.params.id), reply));

  app.get('/v1/qera/profile', (r) => cos.getProfile(db, r.ctx));
  app.put('/v1/qera/profile/settings', (r) => cos.saveSettings(db, r.ctx, r.body));
  app.patch<{ Params: { id: string } }>('/v1/qera/profile/items/:id', (r, reply) => noContent(cos.setItemInUse(db, r.ctx, r.params.id, r.body), reply));
  app.get('/v1/qera/activity', (r) => cos.listActivity(db, r.ctx));

  app.get<{ Querystring: { q?: string; who?: string } }>('/v1/qera/people', (r) => cos.findPeople(db, r.ctx, (r.query.q ?? '').slice(0, 100), r.query.who ?? ''));
  app.post<{ Params: { id: string } }>('/v1/qera/people/:id/introduce', (r, reply) => noContent(cos.introduce(db, r.ctx, r.params.id, r.body ?? {}), reply));
  app.post<{ Params: { id: string } }>('/v1/qera/intros/:id', (r, reply) => noContent(cos.answerIntro(db, r.ctx, r.params.id, r.body), reply));

  app.get('/v1/qera/splits', (r) => cos.listSplits(db, r.ctx));
  app.post('/v1/qera/splits', (r) => cos.createSplit(db, r.ctx, r.body));
  app.patch<{ Params: { id: string } }>('/v1/qera/splits/:id', (r) => cos.markSplitPaid(db, r.ctx, r.params.id, r.body));
  app.delete<{ Params: { id: string } }>('/v1/qera/splits/:id', (r, reply) => noContent(cos.deleteSplit(db, r.ctx, r.params.id), reply));

  app.post('/v1/qera/lens', { bodyLimit: 8 * 1024 * 1024 }, (r) => cos.lens(db, r.ctx, providers, r.body));

  // Staff: QÉRA plans (proposed pricing, approved by management) and reference exchange rates.
  app.get('/admin/v1/qera/plans', async (r) => { requireStaff(r.ctx, 'admin.qera.view'); return { plans: await cos.listPlans(db), rates: await cos.listRates(db), canDecide: r.ctx.staffRoles.some((x) => ['admin', 'ceo', 'executive_admin'].includes(x)) }; });
  app.patch<{ Params: { key: string } }>('/admin/v1/qera/plans/:key', (r) => cos.updatePlan(db, r.ctx, r.params.key, r.body));
  app.put('/admin/v1/qera/rates', (r) => cos.setRate(db, r.ctx, r.body));

  // Staff: QÉRA Intelligence for partners.
  app.get('/admin/v1/partner-intelligence', (r) => pi.listPartnerSummaries(db, r.ctx));
  app.get<{ Params: { id: string } }>('/admin/v1/partner-intelligence/:id', (r) => pi.getPartnerIntelligence(db, r.ctx, r.params.id));
  app.post<{ Params: { id: string } }>('/admin/v1/partner-intelligence/:id/campaigns', (r) => pi.draftCampaign(db, r.ctx, providers, r.params.id, r.body));
  app.patch<{ Params: { id: string } }>('/admin/v1/partner-intelligence/campaigns/:id', (r, reply) => noContent(pi.decideCampaign(db, r.ctx, r.params.id, r.body), reply));
  app.post<{ Params: { id: string } }>('/admin/v1/partner-intelligence/:id/description', (r) => pi.draftDescription(db, r.ctx, providers, r.params.id));
  // Staff: who may open the Partner Portal for a partner.
  app.get<{ Params: { id: string } }>('/admin/v1/partner-intelligence/:id/portal', (r) => pi.listPortalAccess(db, r.ctx, r.params.id));
  app.post<{ Params: { id: string } }>('/admin/v1/partner-intelligence/:id/portal/invites', (r) => pi.invitePortalUser(db, r.ctx, portal.email, portal.webUrl, r.params.id, r.body));
  app.delete<{ Params: { id: string; userId: string } }>('/admin/v1/partner-intelligence/:id/portal/users/:userId', (r, reply) => noContent(pi.revokePortalUser(db, r.ctx, r.params.id, r.params.userId), reply));

  // The Partner Portal: QÉRA for partners, for accounts staff have invited.
  app.get('/v1/qera/partner', async (r) => ({ partners: await pi.myPartners(db, r.ctx) }));
  app.post('/v1/qera/partner/join', (r) => pi.acceptPortalInvite(db, r.ctx, r.body));
  app.get<{ Params: { id: string } }>('/v1/qera/partner/:id', (r) => pi.getPartnerPortal(db, r.ctx, r.params.id));
  app.post<{ Params: { id: string; bookingId: string } }>('/v1/qera/partner/:id/bookings/:bookingId', (r, reply) => noContent(pi.answerAsPartner(db, r.ctx, r.params.id, r.params.bookingId, r.body), reply));
  app.post<{ Params: { id: string } }>('/v1/qera/partner/:id/campaigns', (r) => pi.draftCampaignAsPartner(db, r.ctx, providers, r.params.id, r.body));
  app.post<{ Params: { id: string } }>('/v1/qera/partner/:id/description', (r) => pi.draftDescriptionAsPartner(db, r.ctx, providers, r.params.id));
}
