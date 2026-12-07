/** Routes for Admin & HR (/admin/v1/hr) and Legal Affairs (/admin/v1/legal, /admin/v1/data-room). */
import type { FastifyInstance } from 'fastify';
import type { Db } from './db.ts';
import * as hr from './hr.ts';
import * as legal from './legal.ts';

type Id = { Params: { id: string } };
const ok = async (work: Promise<unknown>) => { await work; return { ok: true }; };

export function registerPeopleRoutes(app: FastifyInstance, db: Db, key: string) {
  const H = '/admin/v1/hr';
  app.get(`${H}/dashboard`, (r) => hr.dashboard(db, r.ctx));
  app.get(`${H}/jobs`, (r) => hr.listJobs(db, r.ctx));
  app.post(`${H}/jobs`, (r) => hr.saveJob(db, r.ctx, null, r.body));
  app.patch<Id>(`${H}/jobs/:id`, (r) => hr.saveJob(db, r.ctx, r.params.id, r.body));
  app.get(`${H}/employees`, (r) => hr.listEmployees(db, r.ctx, key, r.query));
  app.post(`${H}/employees`, (r) => hr.createEmployee(db, r.ctx, key, r.body));
  app.get<Id>(`${H}/employees/:id`, (r) => hr.getEmployee(db, r.ctx, key, r.params.id));
  app.patch<Id>(`${H}/employees/:id`, (r) => ok(hr.updateEmployee(db, r.ctx, key, r.params.id, r.body)));
  app.post<Id>(`${H}/employees/:id/terminate`, (r) => ok(hr.terminateEmployee(db, r.ctx, r.params.id, r.body)));
  app.post<Id>(`${H}/employees/:id/salary`, (r) => hr.addSalary(db, r.ctx, r.params.id, r.body));
  app.get(`${H}/recruitment`, (r) => hr.listVacancies(db, r.ctx));
  app.post(`${H}/vacancies`, (r) => hr.saveVacancy(db, r.ctx, null, r.body));
  app.patch<Id>(`${H}/vacancies/:id`, (r) => hr.saveVacancy(db, r.ctx, r.params.id, r.body));
  app.post(`${H}/candidates`, (r) => hr.saveCandidate(db, r.ctx, null, r.body));
  app.patch<Id>(`${H}/candidates/:id`, (r) => hr.saveCandidate(db, r.ctx, r.params.id, r.body));
  app.post<Id>(`${H}/candidates/:id/hire`, (r) => hr.hireCandidate(db, r.ctx, key, r.params.id, r.body));
  app.get(`${H}/tasks`, (r) => hr.listTasks(db, r.ctx, r.query));
  app.post(`${H}/tasks`, (r) => hr.saveTask(db, r.ctx, null, r.body));
  app.patch<Id>(`${H}/tasks/:id`, (r) => hr.saveTask(db, r.ctx, r.params.id, r.body));
  app.delete<Id>(`${H}/tasks/:id`, (r) => ok(hr.deleteTask(db, r.ctx, r.params.id)));
  app.get(`${H}/kpis`, (r) => hr.listKpis(db, r.ctx, r.query));
  app.post(`${H}/kpis`, (r) => hr.saveKpi(db, r.ctx, null, r.body));
  app.patch<Id>(`${H}/kpis/:id`, (r) => hr.saveKpi(db, r.ctx, r.params.id, r.body));
  app.delete<Id>(`${H}/kpis/:id`, (r) => ok(hr.deleteKpi(db, r.ctx, r.params.id)));

  const L = '/admin/v1/legal';
  app.get(`${L}/company`, (r) => legal.getCompany(db, r.ctx));
  app.put(`${L}/company`, (r) => ok(legal.saveCompany(db, r.ctx, r.body)));
  app.get(`${L}/templates`, (r) => legal.listTemplates(db, r.ctx));
  app.get(`${L}/counterparties`, (r) => legal.counterparties(db, r.ctx));
  app.post(`${L}/templates`, (r) => legal.saveTemplate(db, r.ctx, null, r.body));
  app.patch<Id>(`${L}/templates/:id`, (r) => legal.saveTemplate(db, r.ctx, r.params.id, r.body));
  app.get(`${L}/contracts`, (r) => legal.listContracts(db, r.ctx, r.query));
  app.post(`${L}/contracts`, (r) => legal.createContract(db, r.ctx, key, r.body));
  app.get<Id>(`${L}/contracts/:id`, (r) => legal.getContract(db, r.ctx, r.params.id));
  app.patch<Id>(`${L}/contracts/:id`, (r) => ok(legal.updateContract(db, r.ctx, r.params.id, r.body)));
  app.delete<Id>(`${L}/contracts/:id`, (r) => ok(legal.deleteContract(db, r.ctx, r.params.id)));
  app.post<Id>(`${L}/contracts/:id/regenerate`, (r) => ok(legal.regenerateContract(db, r.ctx, key, r.params.id)));
  app.get<Id>(`${L}/contracts/:id/pdf`, async (r, reply) => {
    const f = await legal.contractFile(db, r.ctx, r.params.id);
    return reply.type('application/pdf').header('content-disposition', `attachment; filename="${f.name}"`).header('cache-control', 'no-store').send(f.pdf);
  });

  const D = '/admin/v1/data-room';
  app.get(D, (r) => legal.listDocuments(db, r.ctx, r.query));
  app.post(`${D}/documents`, { bodyLimit: 30 * 1024 * 1024 }, (r) => legal.uploadDocument(db, r.ctx, key, r.body));
  app.get<Id>(`${D}/documents/:id`, async (r, reply) => {
    const d = await legal.downloadDocument(db, r.ctx, key, r.params.id);
    return reply.type(d.mime).header('content-disposition', `attachment; filename="${d.name.replace(/[^\w.\- ]+/g, '_')}"`).header('cache-control', 'no-store').send(d.data);
  });
  app.patch<Id>(`${D}/documents/:id`, (r) => ok(legal.updateDocument(db, r.ctx, r.params.id, r.body)));
  app.delete<Id>(`${D}/documents/:id`, (r) => ok(legal.deleteDocument(db, r.ctx, r.params.id)));
  app.get(`${D}/export`, async (r, reply) => {
    const zip = await legal.exportDataRoom(db, r.ctx, key);
    return reply.type('application/zip').header('content-disposition', `attachment; filename="Quintara_Data_Room_${new Date().toISOString().slice(0, 10)}.zip"`).header('cache-control', 'no-store').send(Buffer.from(zip));
  });
}
