/** QÉRA Social Studio's HTTP routes: /v1/qera/social/* for people, /v1/social/m/* for platforms, /admin/v1/social/* for staff. */
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.ts';
import { adminOverview, setFlag, setPlanLimits } from './admin.ts';
import { analytics, reportFile } from './analytics.ts';
import * as s from './service.ts';
import type { SocialDeps } from './service.ts';

type Id = { Params: { id: string } };
type Q = { Querystring: Record<string, string | undefined> };

export function registerSocialRoutes(app: FastifyInstance, db: Db, deps: SocialDeps) {
  const P = '/v1/qera/social';
  app.get(P, (r) => s.overview(db, r.ctx, deps));
  app.post(`${P}/settings/pause`, (r) => s.setPaused(db, r.ctx, r.body));

  app.post(`${P}/brands`, (r) => s.createBrand(db, r.ctx, r.body));
  app.patch<Id>(`${P}/brands/:id`, (r) => s.updateBrand(db, r.ctx, r.params.id, r.body));
  app.delete<Id>(`${P}/brands/:id`, (r) => s.archiveBrand(db, r.ctx, r.params.id));
  app.put<Id>(`${P}/brands/:id/autonomy`, (r) => s.setAutonomy(db, r.ctx, r.params.id, r.body));
  app.get<Id>(`${P}/brands/:id/members`, (r) => s.listMembers(db, r.ctx, r.params.id));
  app.post<Id>(`${P}/brands/:id/members`, (r) => s.addMember(db, r.ctx, r.params.id, r.body));
  app.delete<{ Params: { id: string; userId: string } }>(`${P}/brands/:id/members/:userId`, (r) => s.removeMember(db, r.ctx, r.params.id, r.params.userId));

  app.post<{ Params: { platform: string } }>(`${P}/connect/:platform`, (r) => s.startConnect(db, r.ctx, deps, r.params.platform, r.body));
  app.get<{ Params: { platform: string } } & Q>(`${P}/oauth/:platform/callback`, async (r, reply) => reply.redirect(await s.oauthCallback(db, r.ctx, deps, r.params.platform, r.query)));
  app.patch<Id>(`${P}/accounts/:id`, (r) => s.updateAccount(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${P}/accounts/:id/check`, (r) => s.checkAccount(db, r.ctx, deps, r.params.id));
  app.delete<Id>(`${P}/accounts/:id`, (r) => s.disconnect(db, r.ctx, deps, r.params.id));

  app.register(async (scope) => {
    scope.addContentTypeParser([...s.MEDIA_TYPES], { parseAs: 'buffer', bodyLimit: s.MAX_MEDIA_BYTES }, (_r, body, done) => done(null, body));
    scope.post<Q>(`${P}/media`, (r) => s.uploadMedia(db, r.ctx, deps, r.headers['content-type'], r.body, r.query));
  });
  app.get<Id>(`${P}/media/:id`, async (r, reply) => { const m = await s.readMedia(db, r.ctx, deps, r.params.id); return reply.type(m.mime).header('cache-control', 'private, max-age=300').send(m.bytes); });
  app.delete<Id>(`${P}/media/:id`, (r) => s.deleteMedia(db, r.ctx, deps, r.params.id));
  // The address platforms fetch media from: unguessable and short-lived, no session needed.
  app.get<{ Params: { token: string } }>('/v1/social/m/:token', async (r, reply) => { const m = await s.publicMedia(db, deps, r.params.token); return reply.type(m.mime).header('cache-control', 'public, max-age=600').send(m.bytes); });

  app.post(`${P}/posts`, (r) => s.createPost(db, r.ctx, r.body));
  app.patch<Id>(`${P}/posts/:id`, (r) => s.updatePost(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${P}/posts/:id/submit`, (r) => s.submitPost(db, r.ctx, r.params.id));
  app.post(`${P}/approve`, (r) => s.approve(db, r.ctx, deps, r.body));
  app.post<Id>(`${P}/posts/:id/reject`, (r) => s.rejectPost(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${P}/posts/:id/schedule`, (r) => s.schedulePost(db, r.ctx, deps, r.params.id, r.body));
  app.post<Id>(`${P}/posts/:id/publish`, (r) => s.publishNow(db, r.ctx, deps, r.params.id, r.body));
  app.post<Id>(`${P}/posts/:id/cancel`, (r) => s.cancelPost(db, r.ctx, r.params.id));
  app.post<Id>(`${P}/posts/:id/duplicate`, (r) => s.duplicatePost(db, r.ctx, r.params.id));
  app.post<Id>(`${P}/variants/:id/retry`, (r) => s.retryVariant(db, r.ctx, deps, r.params.id));

  app.post(`${P}/campaigns`, (r) => s.createCampaign(db, r.ctx, r.body));
  app.patch<Id>(`${P}/campaigns/:id`, (r) => s.updateCampaign(db, r.ctx, r.params.id, r.body));

  app.post(`${P}/prepare`, (r) => s.prepare(db, r.ctx, deps, r.body));
  app.post(`${P}/moodboards`, (r) => s.createMoodBoard(db, r.ctx, deps, r.body));
  app.delete<Id>(`${P}/moodboards/:id`, (r) => s.deleteMoodBoard(db, r.ctx, r.params.id));

  app.get<Q>(`${P}/analytics`, (r) => analytics(db, r.ctx, r.query));
  app.get<Q>(`${P}/report`, async (r, reply) => { const f = await reportFile(db, r.ctx, r.query); return reply.type(f.mime).header('content-disposition', `attachment; filename="${f.name}"`).header('cache-control', 'no-store').send(f.body); });

  app.get('/admin/v1/social', (r) => adminOverview(db, r.ctx, deps));
  app.put<{ Params: { key: string } }>('/admin/v1/social/plans/:key', (r) => setPlanLimits(db, r.ctx, r.params.key, r.body));
  app.put<{ Params: { key: string } }>('/admin/v1/social/flags/:key', (r) => setFlag(db, r.ctx, r.params.key, r.body));
}
