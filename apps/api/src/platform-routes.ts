/**
 * Routes for the QÉRA platform: the City Intelligence Engine (city.ts) and personas, the Life Manager, Journey and
 * Landing, Resolve, Command, feature flags, the Visitor Pass and impact analytics (platform.ts).
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from './db.ts';
import * as city from './city.ts';
import * as p from './platform.ts';
import { requireStaff } from './context.ts';

const noContent = async (work: Promise<unknown>, reply: FastifyReply) => { await work; return reply.status(204).send(); };
type CityQs = { q?: string; domain?: string; kind?: string; category?: string; area?: string; limit?: string; state?: string; minMbps?: string; backupPower?: string; calls?: string; maxDay?: string };
const query = (q: CityQs) => ({ q: (q.q ?? '').slice(0, 120), domain: q.domain, kind: q.kind, category: q.category, area: (q.area ?? '').slice(0, 80), limit: q.limit ? Number(q.limit) : undefined, state: q.state,
  filters: { minMbps: q.minMbps, backupPower: q.backupPower, calls: q.calls, maxDay: q.maxDay } });

export function registerPlatformRoutes(app: FastifyInstance, db: Db): void {
  // The city: open to everyone (verified, public records only); safety is always open.
  app.get<{ Querystring: CityQs }>('/v1/city', (r) => city.searchCity(db, r.ctx, query(r.query)));
  app.get<{ Querystring: { area?: string } }>('/v1/city/today', (r) => city.cityToday(db, r.ctx, (r.query.area ?? '').slice(0, 80)));
  app.get('/v1/city/safety', (r) => city.safety(db, r.ctx));
  app.get<{ Params: { id: string } }>('/v1/city/:id', (r) => city.getEntity(db, r.ctx, r.params.id));

  // Personas, features and the Life Manager.
  app.get('/v1/qera/persona', (r) => p.getPersona(db, r.ctx));
  app.put('/v1/qera/persona', (r) => p.setPersona(db, r.ctx, r.body));
  app.get('/v1/qera/life', (r) => p.lifeOverview(db, r.ctx));
  app.post('/v1/qera/life', (r) => p.addLifeItem(db, r.ctx, r.body));
  app.patch<{ Params: { id: string } }>('/v1/qera/life/:id', (r) => p.updateLifeItem(db, r.ctx, r.params.id, r.body));
  app.delete<{ Params: { id: string } }>('/v1/qera/life/:id', (r, reply) => noContent(p.deleteLifeItem(db, r.ctx, r.params.id), reply));
  app.post('/v1/qera/journey', (r) => p.startJourney(db, r.ctx, r.body));
  app.post('/v1/qera/landing', (r) => p.startLanding(db, r.ctx, r.body));

  // Resolve and Command.
  app.get('/v1/qera/resolve', (r) => p.listCases(db, r.ctx));
  app.post('/v1/qera/resolve', (r) => p.openCase(db, r.ctx, r.body));
  app.get<{ Params: { id: string } }>('/v1/qera/resolve/:id', (r) => p.getCase(db, r.ctx, r.params.id));
  app.post<{ Params: { id: string } }>('/v1/qera/resolve/:id', (r) => p.actOnCase(db, r.ctx, r.params.id, r.body));
  app.get('/v1/qera/commands', (r) => p.listCommands(db, r.ctx));
  app.post('/v1/qera/commands', (r) => p.createCommand(db, r.ctx, r.body));
  app.post<{ Params: { id: string } }>('/v1/qera/commands/:id', (r) => p.decideCommand(db, r.ctx, r.params.id, r.body));
  app.get('/v1/qera/passes', (r) => p.publicPasses(db, r.ctx));

  // Staff: the city records, sources and graph.
  app.get<{ Querystring: CityQs }>('/admin/v1/city', (r) => city.listForStaff(db, r.ctx, query(r.query)));
  app.post('/admin/v1/city', (r) => city.saveEntity(db, r.ctx, null, r.body));
  app.put<{ Params: { id: string } }>('/admin/v1/city/:id', (r) => city.saveEntity(db, r.ctx, r.params.id, r.body));
  app.post<{ Params: { id: string } }>('/admin/v1/city/:id/verification', (r) => city.setVerification(db, r.ctx, r.params.id, r.body));
  app.post('/admin/v1/city-relations', (r, reply) => noContent(city.relate(db, r.ctx, r.body), reply));
  app.get('/admin/v1/city-sources', (r) => city.listSources(db, r.ctx));
  app.patch<{ Params: { key: string } }>('/admin/v1/city-sources/:key', (r) => city.updateSource(db, r.ctx, r.params.key, r.body));
  app.post<{ Params: { key: string } }>('/admin/v1/city-sources/:key/run', (r) => city.runSourceNow(db, r.ctx, r.params.key));

  // Staff: the Resolve desk, features, Visitor Pass products and impact.
  app.get<{ Querystring: { state?: string } }>('/admin/v1/resolve', (r) => p.listCasesForStaff(db, r.ctx, r.query.state ?? 'open'));
  app.get<{ Params: { id: string } }>('/admin/v1/resolve/:id', (r) => p.getCase(db, r.ctx, r.params.id));
  app.post<{ Params: { id: string } }>('/admin/v1/resolve/:id', (r) => p.deskAction(db, r.ctx, r.params.id, r.body));
  app.get('/admin/v1/qera/features', async (r) => { requireStaff(r.ctx, 'admin.qera.view'); return p.listFlags(db); });
  app.patch<{ Params: { key: string } }>('/admin/v1/qera/features/:key', (r) => p.updateFlag(db, r.ctx, r.params.key, r.body));
  app.get('/admin/v1/qera/passes', (r) => p.listPassProducts(db, r.ctx));
  app.put<{ Params: { id: string } }>('/admin/v1/qera/passes/:id', (r) => p.updatePassProduct(db, r.ctx, r.params.id, r.body));
  app.get<{ Querystring: { days?: string } }>('/admin/v1/qera/impact', (r) => p.impact(db, r.ctx, Number(r.query.days ?? 30) || 30));
}
