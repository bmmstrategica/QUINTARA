/** Routes for the Operations Team (/admin/v1/ops), payroll and the workforce (/admin/v1/hr), and My workspace (/admin/v1/me). */
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from './db.ts';
import * as docs from './ops-docs.ts';
import * as ops from './operations.ts';
import * as wf from './workforce.ts';

type Id = { Params: { id: string } };
type Exp = { Params: { id: string; child: string } };
const ok = async (work: Promise<unknown>) => { await work; return { ok: true }; };
const pdf = (reply: FastifyReply, f: { pdf: Buffer; name: string }) =>
  reply.type('application/pdf').header('content-disposition', `attachment; filename="${f.name.replace(/"/g, '')}"`).header('cache-control', 'no-store').send(f.pdf);

export function registerOperationsRoutes(app: FastifyInstance, db: Db) {
  const O = '/admin/v1/ops';
  // The organigram and the team's documents.
  app.get(`${O}/organigram`, (r) => ops.organigram(db, r.ctx));
  app.patch<{ Params: { key: string } }>(`${O}/positions/:key`, (r) => ok(ops.assignPosition(db, r.ctx, r.params.key, r.body)));
  app.get(`${O}/documents`, (r) => docs.listDocuments(r.ctx));
  app.get<{ Params: { key: string } }>(`${O}/documents/:key`, async (r, reply) => pdf(reply, await docs.corporateDocument(db, r.ctx, r.params.key)));

  // The Operator.
  app.get(`${O}/operations`, (r) => ops.operationsDashboard(db, r.ctx));
  app.post(`${O}/milestones`, (r) => ops.saveMilestone(db, r.ctx, null, r.body));
  app.patch<Id>(`${O}/milestones/:id`, (r) => ops.saveMilestone(db, r.ctx, r.params.id, r.body));
  app.post(`${O}/risks`, (r) => ops.saveRisk(db, r.ctx, null, r.body));
  app.patch<Id>(`${O}/risks/:id`, (r) => ops.saveRisk(db, r.ctx, r.params.id, r.body));
  app.get(`${O}/procedures`, (r) => ops.listProcedures(db, r.ctx));
  app.post(`${O}/procedures`, (r) => ops.saveProcedure(db, r.ctx, null, r.body));
  app.patch<Id>(`${O}/procedures/:id`, (r) => ops.saveProcedure(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${O}/procedures/:id/approve`, (r) => ok(ops.approveProcedure(db, r.ctx, r.params.id)));

  // The Dealmaker.
  app.get(`${O}/commercial`, (r) => ops.commercialDashboard(db, r.ctx));
  app.post(`${O}/opportunities`, (r) => ops.saveOpportunity(db, r.ctx, null, r.body));
  app.get<Id>(`${O}/opportunities/:id`, (r) => ops.getOpportunity(db, r.ctx, r.params.id));
  app.patch<Id>(`${O}/opportunities/:id`, (r) => ops.saveOpportunity(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${O}/opportunities/:id/activities`, (r) => ops.addActivity(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${O}/opportunities/:id/decision`, (r) => ok(ops.decideOpportunity(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${O}/activities/:id/done`, (r) => ok(ops.completeActivity(db, r.ctx, r.params.id)));
  app.post(`${O}/commission-plans`, (r) => ops.proposeCommissionPlan(db, r.ctx, r.body));
  app.post<Id>(`${O}/commission-plans/:id/approve`, (r) => ok(ops.approveCommissionPlan(db, r.ctx, r.params.id)));
  app.post(`${O}/revenue`, (r) => ops.recordRevenue(db, r.ctx, r.body));

  // The Innovator.
  app.get(`${O}/technology`, (r) => ops.technologyDashboard(db, r.ctx));
  app.post(`${O}/incidents`, (r) => ops.saveIncident(db, r.ctx, null, r.body));
  app.patch<Id>(`${O}/incidents/:id`, (r) => ops.saveIncident(db, r.ctx, r.params.id, r.body));
  app.post(`${O}/releases`, (r) => ops.saveRelease(db, r.ctx, null, r.body));
  app.patch<Id>(`${O}/releases/:id`, (r) => ops.saveRelease(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${O}/releases/:id/move`, (r) => ok(ops.moveRelease(db, r.ctx, r.params.id, r.body)));
  app.post(`${O}/roadmap`, (r) => ops.saveRoadmapItem(db, r.ctx, null, r.body));
  app.patch<Id>(`${O}/roadmap/:id`, (r) => ops.saveRoadmapItem(db, r.ctx, r.params.id, r.body));
  app.post(`${O}/vendors`, (r) => ops.saveVendor(db, r.ctx, null, r.body));
  app.patch<Id>(`${O}/vendors/:id`, (r) => ops.saveVendor(db, r.ctx, r.params.id, r.body));

  // The Host.
  app.get(`${O}/experiences`, (r) => ops.experiencesDashboard(db, r.ctx));
  app.get<Id>(`${O}/experiences/:id`, (r) => ops.experiencePlan(db, r.ctx, r.params.id));
  app.put<Id>(`${O}/experiences/:id/plan`, (r) => ok(ops.savePlan(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${O}/experiences/:id/approve-budget`, (r) => ok(ops.approveBudget(db, r.ctx, r.params.id)));
  app.post<Id>(`${O}/experiences/:id/suppliers`, (r) => ops.saveSupplier(db, r.ctx, r.params.id, null, r.body));
  app.patch<Exp>(`${O}/experiences/:id/suppliers/:child`, (r) => ops.saveSupplier(db, r.ctx, r.params.id, r.params.child, r.body));
  app.post<Id>(`${O}/experiences/:id/budget`, (r) => ops.saveBudgetLine(db, r.ctx, r.params.id, null, r.body));
  app.patch<Exp>(`${O}/experiences/:id/budget/:child`, (r) => ops.saveBudgetLine(db, r.ctx, r.params.id, r.params.child, r.body));
  app.post<Id>(`${O}/experiences/:id/checklist`, (r) => ops.addChecklistItem(db, r.ctx, r.params.id, r.body));
  app.patch<Exp>(`${O}/experiences/:id/checklist/:child`, (r) => ok(ops.tickChecklist(db, r.ctx, r.params.id, r.params.child, r.body)));
  app.post<Id>(`${O}/experiences/:id/tables`, (r) => ops.saveTable(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${O}/experiences/:id/seats`, (r) => ops.assignSeat(db, r.ctx, r.params.id, r.body));
  app.delete<Exp>(`${O}/experiences/:id/seats/:child`, (r) => ok(ops.removeSeat(db, r.ctx, r.params.id, r.params.child)));
  app.put<Id>(`${O}/experiences/:id/guests`, (r) => ok(ops.saveGuestNote(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${O}/experiences/:id/feedback`, (r) => ops.addFeedback(db, r.ctx, r.params.id, r.body));
  for (const t of ['suppliers', 'budget', 'checklist', 'tables'] as const) {
    app.delete<Exp>(`${O}/experiences/:id/${t}/:child`, (r) => ok(ops.deleteChild(db, r.ctx, r.params.id, t, r.params.child)));
  }
  // A member's feedback after an experience.
  app.post<Id>('/v1/experiences/:id/feedback', (r) => ok(ops.memberFeedback(db, r.ctx, r.params.id, r.body)));

  // QÉRA for the team.
  app.get(`${O}/qera/briefing`, (r) => ops.teamBriefing(db, r.ctx));
  app.get(`${O}/qera/drafts`, (r) => ops.listDrafts(db, r.ctx));
  app.post(`${O}/qera/drafts`, (r) => ops.createDraft(db, r.ctx, r.body));
  app.patch<Id>(`${O}/qera/drafts/:id`, (r) => ops.updateDraft(db, r.ctx, r.params.id, r.body));

  // Payroll.
  const P = '/admin/v1/hr/payroll';
  app.get(`${P}/tax-years`, (r) => wf.listTaxYears(db, r.ctx));
  app.put<{ Params: { y1: string; y2: string } }>(`${P}/tax-years/:y1/:y2`, (r) => ok(wf.saveTaxYear(db, r.ctx, `${r.params.y1}/${r.params.y2}`, r.body)));
  app.post<{ Params: { y1: string; y2: string } }>(`${P}/tax-years/:y1/:y2/verify`, (r) => ok(wf.verifyTaxYear(db, r.ctx, `${r.params.y1}/${r.params.y2}`)));
  app.get(`${P}/budget`, (r) => wf.payrollBudget(db, r.ctx));
  app.get(`${P}/department-costs.pdf`, async (r, reply) => pdf(reply, await docs.departmentCostFile(db, r.ctx)));
  app.get(`${P}/batches`, (r) => wf.listBatches(db, r.ctx));
  app.post(`${P}/batches`, (r) => wf.createBatch(db, r.ctx, r.body));
  app.get<Id>(`${P}/batches/:id`, (r) => wf.getBatch(db, r.ctx, r.params.id));
  app.get<Id>(`${P}/batches/:id/summary.pdf`, async (r, reply) => pdf(reply, await docs.payrollSummaryFile(db, r.ctx, r.params.id)));
  app.post<Id>(`${P}/batches/:id/recalculate`, (r) => ok(wf.recalculateBatch(db, r.ctx, r.params.id)));
  app.post<Id>(`${P}/batches/:id/submit`, (r) => ok(wf.submitBatch(db, r.ctx, r.params.id)));
  app.post<Id>(`${P}/batches/:id/return`, (r) => ok(wf.returnBatch(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${P}/batches/:id/authorise`, (r) => ok(wf.authoriseBatch(db, r.ctx, r.params.id)));
  app.post<Id>(`${P}/batches/:id/paid`, (r) => ok(wf.markBatchPaid(db, r.ctx, r.params.id, r.body)));
  app.delete<Id>(`${P}/batches/:id`, (r) => ok(wf.cancelBatch(db, r.ctx, r.params.id)));
  app.get<Id>(`${P}/payslips/:id/pdf`, async (r, reply) => pdf(reply, await docs.payslipFile(db, r.ctx, r.params.id)));

  // The workforce.
  const H = '/admin/v1/hr';
  app.get(`${H}/leave`, (r) => wf.listLeave(db, r.ctx, r.query));
  app.post(`${H}/leave`, (r) => wf.requestLeave(db, r.ctx, r.body));
  app.post<Id>(`${H}/leave/:id/decision`, (r) => ok(wf.decideLeave(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${H}/leave/:id/cancel`, (r) => ok(wf.cancelLeave(db, r.ctx, r.params.id)));
  app.get(`${H}/attendance`, (r) => wf.attendanceMonth(db, r.ctx, r.query));
  app.put(`${H}/attendance`, (r) => ok(wf.recordAttendance(db, r.ctx, r.body)));
  app.get(`${H}/lifecycle`, (r) => wf.listLifecycle(db, r.ctx));
  app.post<Id>(`${H}/employees/:id/lifecycle`, (r) => ok(wf.startLifecycle(db, r.ctx, r.params.id, r.body)));
  app.patch<Id>(`${H}/lifecycle/:id`, (r) => ok(wf.tickLifecycle(db, r.ctx, r.params.id, r.body)));
  app.get(`${H}/appraisals`, (r) => wf.listAppraisals(db, r.ctx));
  app.post(`${H}/appraisals`, (r) => wf.saveAppraisal(db, r.ctx, r.body));
  app.post<Id>(`${H}/appraisals/:id/move`, (r) => ok(wf.moveAppraisal(db, r.ctx, r.params.id, r.body)));

  // My workspace: each employee's own record.
  app.get('/admin/v1/me/workspace', (r) => wf.workspace(db, r.ctx));
  app.patch<Id>('/admin/v1/me/tasks/:id', (r) => ok(wf.updateMyTask(db, r.ctx, r.params.id, r.body)));
}
