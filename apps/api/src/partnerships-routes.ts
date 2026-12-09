/** Routes for the Quintara Partnership Network: public (/v1/partnerships), the Partner Portal (/v1/partnerships/portal) and the Admin Console (/admin/v1/partnerships). */
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from './db.ts';
import { reportCsv, reportPdf, reportsXlsx } from './finance/render.ts';
import * as pn from './partnerships.ts';
import type { LlmProvider, ProviderName } from './qera-gateway/providers.ts';

type Id = { Params: { id: string } };
type Q = { Querystring: Record<string, string | undefined> };
const ok = async (work: Promise<unknown>) => { await work; return { ok: true }; };
const file = (reply: FastifyReply, f: { data: Buffer; fileName: string; mime: string }) =>
  reply.type(f.mime).header('content-disposition', `attachment; filename="${f.fileName.replace(/["\r\n]/g, '')}"`).header('cache-control', 'no-store').header('x-content-type-options', 'nosniff').send(f.data);

export function registerPartnershipRoutes(app: FastifyInstance, db: Db, cfg: { key: string; providers: Partial<Record<ProviderName, LlmProvider>> }) {
  const P = '/v1/partnerships';
  // Public: the network, its categories and process.
  app.get(P, () => pn.publicNetwork(db));

  // The Partner Portal (any signed-in account; no membership needed).
  app.get(`${P}/portal`, (r) => pn.portal(db, r.ctx));
  app.put(`${P}/organisation`, (r) => pn.saveOrganisation(db, r.ctx, r.body));
  app.post(`${P}/applications`, (r) => pn.saveApplication(db, r.ctx, null, r.body));
  app.patch<Id>(`${P}/applications/:id`, (r) => pn.saveApplication(db, r.ctx, r.params.id, r.body));
  app.delete<Id>(`${P}/applications/:id`, (r) => ok(pn.deleteDraft(db, r.ctx, r.params.id)));
  app.post<Id>(`${P}/applications/:id/submit`, (r) => pn.submitApplication(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${P}/applications/:id/answer`, (r) => ok(pn.answerInfoRequest(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${P}/applications/:id/withdraw`, (r) => ok(pn.withdrawApplication(db, r.ctx, r.params.id)));
  app.post(`${P}/messages`, (r) => pn.partnerMessage(db, r.ctx, r.body));
  app.post<Id>(`${P}/meetings/:id/respond`, (r) => ok(pn.respondMeeting(db, r.ctx, r.params.id, r.body)));
  app.post(`${P}/documents`, { bodyLimit: 15 * 1024 * 1024 }, (r) => pn.uploadPartnerDocument(db, r.ctx, cfg.key, r.body));
  app.delete<Id>(`${P}/documents/:id`, (r) => ok(pn.deletePartnerDocument(db, r.ctx, r.params.id)));
  app.get<Id>(`${P}/documents/:id`, async (r, reply) => file(reply, await pn.downloadDocument(db, r.ctx, cfg.key, r.params.id)));

  // The Admin Console: Partnership Management.
  const A = '/admin/v1/partnerships';
  app.get<Q>(`${A}/analytics`, (r) => pn.analytics(db, r.ctx, r.query));
  app.get<Q & { Params: { format: string } }>(`${A}/report.:format`, async (r, reply) => {
    const rep = await pn.report(db, r.ctx, r.query);
    const base = `Quintara_Partnership-Network_${rep.from}_${rep.to}`;
    if (r.params.format === 'pdf') return reply.type('application/pdf').header('content-disposition', `attachment; filename="${base}.pdf"`).send(await reportPdf(rep));
    if (r.params.format === 'xlsx') return reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('content-disposition', `attachment; filename="${base}.xlsx"`).send(Buffer.from(reportsXlsx([rep])));
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${base}.csv"`).send(reportCsv(rep));
  });
  app.get<Q>(`${A}/applications`, (r) => pn.listApplications(db, r.ctx, r.query));
  app.get<Id>(`${A}/applications/:id`, (r) => pn.getApplication(db, r.ctx, r.params.id));
  app.patch<Id>(`${A}/applications/:id`, (r) => ok(pn.updateApplication(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${A}/applications/:id/stage`, (r) => pn.moveStage(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${A}/applications/:id/decision`, (r) => pn.decide(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${A}/applications/:id/assess`, (r) => pn.assess(db, r.ctx, cfg.providers, r.params.id, r.body));
  app.post<Id>(`${A}/applications/:id/due-diligence`, (r) => ok(pn.dueDiligence(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${A}/applications/:id/messages`, (r) => ok(pn.staffMessage(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${A}/applications/:id/documents`, { bodyLimit: 15 * 1024 * 1024 }, (r) => pn.uploadStaffDocument(db, r.ctx, cfg.key, r.params.id, r.body));
  app.get<Id>(`${A}/documents/:id`, async (r, reply) => file(reply, await pn.downloadDocument(db, r.ctx, cfg.key, r.params.id)));
  app.post(`${A}/meetings`, (r) => pn.saveMeeting(db, r.ctx, null, r.body));
  app.patch<Id>(`${A}/meetings/:id`, (r) => pn.saveMeeting(db, r.ctx, r.params.id, r.body));
  app.get<Q>(`${A}/organisations`, (r) => pn.listOrganisations(db, r.ctx, r.query));
  app.get<Id>(`${A}/organisations/:id`, (r) => pn.getOrganisation(db, r.ctx, r.params.id));
  app.patch<Id>(`${A}/organisations/:id`, (r) => ok(pn.updateOrganisation(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${A}/organisations/:id/terms`, (r) => pn.saveTerm(db, r.ctx, r.params.id, null, r.body));
  app.patch<{ Params: { id: string; termId: string } }>(`${A}/organisations/:id/terms/:termId`, (r) => pn.saveTerm(db, r.ctx, r.params.id, r.params.termId, r.body));
  app.post<Id>(`${A}/organisations/:id/agreements`, (r) => pn.saveAgreement(db, r.ctx, r.params.id, null, r.body));
  app.patch<{ Params: { id: string; agreementId: string } }>(`${A}/organisations/:id/agreements/:agreementId`, (r) => pn.saveAgreement(db, r.ctx, r.params.id, r.params.agreementId, r.body));
  app.post<Id>(`${A}/organisations/:id/money`, (r) => pn.recordMoney(db, r.ctx, r.params.id, r.body));
  app.get(`${A}/managers`, (r) => pn.managers(db, r.ctx));
  app.get(`${A}/settings`, (r) => pn.settings(db, r.ctx));
  app.put(`${A}/settings`, (r) => ok(pn.saveSettings(db, r.ctx, r.body)));
  app.put<{ Params: { key: string } }>(`${A}/categories/:key`, (r) => ok(pn.saveCategory(db, r.ctx, r.params.key, r.body)));
}
