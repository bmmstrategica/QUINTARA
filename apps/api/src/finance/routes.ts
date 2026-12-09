/** The Finance Centre's HTTP routes (all under /admin/v1/finance). Thin: each calls the service and shapes the reply. */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { audit } from '../context.ts';
import type { Db } from '../db.ts';
import { HttpError } from '../errors.ts';
import { fileBase, packZip, reportCsv, reportPdf, reportsXlsx, strToU8 } from './render.ts';
import type { Report } from './reports.ts';
import * as f from './service.ts';
import * as v from './valuation.ts';
import { valuationPdf } from './valuation-pdf.ts';

type Id = { Params: { id: string } };
const FORMATS = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv; charset=utf-8', zip: 'application/zip' } as const;

async function sendReport(reply: FastifyReply, report: Report, format: string | undefined, name?: string) {
  const base = name ?? fileBase(report);
  if (!format || format === 'json') return report;
  if (format === 'pdf') return reply.type(FORMATS.pdf).header('content-disposition', `attachment; filename="Quintara_${base}.pdf"`).send(await reportPdf(report));
  if (format === 'xlsx') return reply.type(FORMATS.xlsx).header('content-disposition', `attachment; filename="Quintara_${base}.xlsx"`).send(Buffer.from(reportsXlsx([report])));
  if (format === 'csv') return reply.type(FORMATS.csv).header('content-disposition', `attachment; filename="Quintara_${base}.csv"`).send(reportCsv(report));
  throw new HttpError(400, 'Choose PDF, Excel or CSV.');
}

export function registerFinanceRoutes(app: FastifyInstance, db: Db, documentKey: string) {
  const P = '/admin/v1/finance';
  const fmt = (q: unknown) => (q as { format?: string } | undefined)?.format;

  app.get(`${P}/access`, (request) => f.access(request.ctx));
  app.get(`${P}/dashboard`, (request) => f.dashboard(db, request.ctx, request.query));
  app.post(`${P}/sync`, (request) => f.runSync(db, request.ctx));
  app.get(`${P}/settings`, (request) => f.settings(db, request.ctx));
  app.post(`${P}/entities`, (request) => f.saveEntity(db, request.ctx, null, request.body));
  app.put<Id>(`${P}/entities/:id`, (request) => f.saveEntity(db, request.ctx, request.params.id, request.body));
  app.post(`${P}/rates`, async (request) => { await f.addRate(db, request.ctx, request.body); return { ok: true }; });
  app.post(`${P}/accounts`, (request) => f.addAccount(db, request.ctx, request.body));
  app.patch<{ Params: { code: string } }>(`${P}/accounts/:code`, async (request) => { await f.updateAccount(db, request.ctx, request.params.code, request.body); return { ok: true }; });

  app.get(`${P}/journals`, (request) => f.listJournals(db, request.ctx, request.query));
  app.post(`${P}/journals`, (request) => f.createJournal(db, request.ctx, request.body));
  app.get<Id>(`${P}/journals/:id`, (request) => f.getJournal(db, request.ctx, request.params.id));
  app.put<Id>(`${P}/journals/:id`, async (request) => { await f.updateJournal(db, request.ctx, request.params.id, request.body); return { ok: true }; });
  app.delete<Id>(`${P}/journals/:id`, async (request) => { await f.deleteJournal(db, request.ctx, request.params.id); return { ok: true }; });
  app.post<Id>(`${P}/journals/:id/submit`, async (request) => { await f.submitJournal(db, request.ctx, request.params.id); return { ok: true }; });
  app.post<Id>(`${P}/journals/:id/approve`, async (request) => { await f.approveJournal(db, request.ctx, request.params.id); return { ok: true }; });
  app.post<Id>(`${P}/journals/:id/reject`, async (request) => { await f.rejectJournal(db, request.ctx, request.params.id, request.body); return { ok: true }; });
  app.post<Id>(`${P}/journals/:id/reverse`, (request) => f.reverseJournal(db, request.ctx, request.params.id, request.body));

  app.get(`${P}/periods`, (request) => f.listPeriods(db, request.ctx, request.query));
  app.put<{ Params: { period: string } }>(`${P}/periods/:period`, async (request) => { await f.setPeriod(db, request.ctx, request.params.period, request.body); return { ok: true }; });

  app.get(`${P}/banking`, (request) => f.banking(db, request.ctx, request.query));
  app.post(`${P}/bank-accounts`, (request) => f.addBankAccount(db, request.ctx, request.body));
  app.post<Id>(`${P}/bank-accounts/:id/import`, { bodyLimit: 6 * 1024 * 1024 }, (request) => f.importStatement(db, request.ctx, request.params.id, request.body));
  app.post<Id>(`${P}/bank-accounts/:id/auto-match`, (request) => f.autoMatch(db, request.ctx, request.params.id));
  app.post<Id>(`${P}/bank-lines/:id/match`, async (request) => { await f.matchLine(db, request.ctx, request.params.id, request.body); return { ok: true }; });
  app.post<Id>(`${P}/bank-lines/:id/post`, (request) => f.postLine(db, request.ctx, request.params.id, request.body));
  app.post<Id>(`${P}/bank-lines/:id/status`, async (request) => { await f.setLineStatus(db, request.ctx, request.params.id, request.body); return { ok: true }; });
  app.post(`${P}/bank-rules`, (request) => f.addRule(db, request.ctx, request.body));
  app.delete<Id>(`${P}/bank-rules/:id`, async (request) => { await f.deleteRule(db, request.ctx, request.params.id); return { ok: true }; });

  app.get(`${P}/invoices`, (request) => f.listInvoices(db, request.ctx, request.query));
  app.post(`${P}/invoices`, (request) => f.createInvoice(db, request.ctx, request.body));
  app.post<Id>(`${P}/invoices/:id/pay`, (request) => f.payInvoice(db, request.ctx, request.params.id, request.body));
  app.post<Id>(`${P}/invoices/:id/void`, async (request) => { await f.voidInvoice(db, request.ctx, request.params.id, request.body); return { ok: true }; });

  app.get(`${P}/payroll`, (request) => f.listPayroll(db, request.ctx));
  app.post(`${P}/payroll`, (request) => f.createPayroll(db, request.ctx, request.body));

  app.get(`${P}/budget`, (request) => f.getBudget(db, request.ctx, request.query));
  app.put(`${P}/budget`, async (request) => { await f.saveBudget(db, request.ctx, request.body); return { ok: true }; });
  app.get(`${P}/scenarios`, (request) => f.listScenarios(db, request.ctx));
  app.post(`${P}/scenarios`, (request) => f.saveScenario(db, request.ctx, null, request.body));
  app.put<Id>(`${P}/scenarios/:id`, (request) => f.saveScenario(db, request.ctx, request.params.id, request.body));

  app.get(`${P}/cap-table`, (request) => f.capTableData(db, request.ctx));
  app.post(`${P}/share-classes`, (request) => f.addShareClass(db, request.ctx, request.body));
  app.post(`${P}/shareholders`, (request) => f.addShareholder(db, request.ctx, request.body));
  app.post(`${P}/rounds`, (request) => f.addRound(db, request.ctx, request.body));
  app.post(`${P}/share-issues`, (request) => f.addShareIssue(db, request.ctx, request.body));

  app.get(`${P}/documents`, (request) => f.listDocuments(db, request.ctx));
  app.post(`${P}/documents`, { bodyLimit: 15 * 1024 * 1024 }, (request) => f.uploadDocument(db, request.ctx, documentKey, request.body));
  app.get<Id>(`${P}/documents/:id`, async (request, reply) => {
    const d = await f.downloadDocument(db, request.ctx, documentKey, request.params.id);
    return reply.type(d.mime).header('content-disposition', `attachment; filename="${d.name.replace(/[^\w.\- ]+/g, '_')}"`).header('cache-control', 'no-store').send(d.data);
  });

  app.get(`${P}/chain`, (request) => f.chain(db, request.ctx));

  app.get(`${P}/reports`, (request) => f.catalogue(db, request.ctx));
  app.get<{ Params: { kind: string } }>(`${P}/reports/:kind`, async (request, reply) => {
    const report = await f.liveReport(db, request.ctx, request.params.kind, request.query);
    const format = fmt(request.query);
    if (format && format !== 'json') await audit(db, request.ctx.userId, 'finance.report.downloaded', 'finance', null, { kind: report.kind, format, from: report.from, to: report.to, basis: report.basis });
    reply.header('cache-control', 'no-store');
    return sendReport(reply, report, format);
  });
  app.post<{ Params: { kind: string } }>(`${P}/reports/:kind/snapshots`, (request) => f.saveSnapshot(db, request.ctx, request.params.kind, request.body));
  app.get<Id>(`${P}/snapshots/:id`, async (request, reply) => {
    const r = await f.snapshot(db, request.ctx, request.params.id);
    const format = fmt(request.query);
    if (format && format !== 'json') await audit(db, request.ctx.userId, 'finance.report.downloaded', 'fin_report', request.params.id, { kind: r.kind, format, version: r.version, status: r.status });
    reply.header('cache-control', 'no-store');
    return sendReport(reply, r, format, `${fileBase(r)}_v${r.version}_${r.status}`);
  });
  app.post<Id>(`${P}/snapshots/:id/approve`, async (request) => { await f.signReport(db, request.ctx, request.params.id, 'approve', request.body); return { ok: true }; });
  app.post<Id>(`${P}/snapshots/:id/audit`, async (request) => { await f.signReport(db, request.ctx, request.params.id, 'audit', request.body); return { ok: true }; });

  // A ZIP of a category's reports (PDF and CSV each, and one Excel workbook), or of every report: the data room.
  app.get(`${P}/pack`, async (request, reply) => {
    f.view(request.ctx);
    const q = f.packRange(request.query);
    const groups = await f.reportsFor(db, request.ctx, request.query);
    const zip = await packZip(groups);
    await audit(db, request.ctx.userId, 'finance.pack.downloaded', 'finance', null, { category: q.category ?? 'all', from: q.from, to: q.to });
    return reply.type(FORMATS.zip).header('content-disposition', `attachment; filename="Quintara_${q.category ?? 'reports'}_${q.from}_${q.to}.zip"`).header('cache-control', 'no-store').send(Buffer.from(zip));
  });
  app.get(`${P}/data-room`, async (request, reply) => {
    f.view(request.ctx);
    const q = f.packRange(request.query);
    const withDocuments = z.object({ documents: z.enum(['0', '1']).optional() }).parse(request.query ?? {}).documents === '1';
    const groups = await f.reportsFor(db, request.ctx, request.query);
    const extra: Record<string, Uint8Array> = {};
    // Approved and audited versions saved for the period, as they were signed off.
    const saved = await db.query<{ id: string }>(`SELECT id FROM fin_reports WHERE status IN ('approved', 'audited') AND period_to BETWEEN $1::date AND $2::date ORDER BY generated_at`, [q.from, q.to]);
    for (const s of saved) {
      const r = await f.snapshot(db, request.ctx, s.id);
      extra[`09 Approved and audited versions/${fileBase(r)}_v${r.version}_${r.status}.pdf`] = new Uint8Array(await reportPdf(r));
    }
    if (withDocuments && (f.can(request.ctx, 'admin.finance.approve') || f.can(request.ctx, 'admin.finance.audit'))) {
      const docs = await db.query<{ id: string; name: string; category: string }>(`SELECT id, name, category FROM fin_documents WHERE created_at::date <= $1::date ORDER BY created_at`, [q.to]);
      for (const d of docs) {
        const file = await f.downloadDocument(db, request.ctx, documentKey, d.id);
        extra[`10 Supporting documents/${d.category}/${d.id.slice(0, 8)}_${d.name.replace(/[^\w.\- ]+/g, '_')}`] = new Uint8Array(file.data);
      }
    }
    const index = ['Quintara Financial Data Room', `Period: ${q.from} to ${q.to}`, `Prepared: ${new Date().toISOString()}`, '', ...groups.flatMap((g) => [g.folder, ...g.reports.map((r) => `  ${r.title} (${r.basis})`)]),
      ...(Object.keys(extra).length ? ['', ...Object.keys(extra).map((k) => `  ${k}`)] : []), '', 'Every figure is generated from the Quintara general ledger. PDF files are branded and paginated; CSV and Excel files carry the same figures.'].join('\r\n');
    extra['00 Index.txt'] = strToU8(index);
    const zip = await packZip(groups, extra);
    await audit(db, request.ctx.userId, 'finance.data_room.downloaded', 'finance', null, { from: q.from, to: q.to, documents: withDocuments, files: Object.keys(extra).length });
    return reply.type(FORMATS.zip).header('content-disposition', `attachment; filename="Quintara_Data_Room_${q.from}_${q.to}.zip"`).header('cache-control', 'no-store').send(Buffer.from(zip));
  });

  /* ---------- Company valuation ---------- */
  app.get(`${P}/valuation`, (request) => v.overview(db, request.ctx, request.query));
  app.put<{ Params: { key: string } }>(`${P}/valuation/scenarios/:key`, (request) => v.saveScenario(db, request.ctx, request.params.key, request.body));
  app.post<{ Params: { key: string } }>(`${P}/valuation/scenarios/:key/reset`, (request) => v.resetScenario(db, request.ctx, request.params.key, request.body));
  app.post(`${P}/valuation/snapshots`, (request) => v.createSnapshot(db, request.ctx, request.body));
  app.get<Id>(`${P}/valuation/snapshots/:id`, (request) => v.getSnapshot(db, request.ctx, request.params.id));
  app.post<Id>(`${P}/valuation/snapshots/:id/submit`, (request) => v.decideSnapshot(db, request.ctx, request.params.id, 'submit', request.body));
  app.post<Id>(`${P}/valuation/snapshots/:id/approve`, (request) => v.decideSnapshot(db, request.ctx, request.params.id, 'approve', request.body));
  app.post<Id>(`${P}/valuation/snapshots/:id/return`, (request) => v.decideSnapshot(db, request.ctx, request.params.id, 'return', request.body));
  app.post<Id>(`${P}/valuation/snapshots/:id/verify`, (request) => v.verifySnapshot(db, request.ctx, request.params.id, request.body));
  app.post(`${P}/valuation/qera`, (request) => v.intelligence(db, request.ctx, request.body));
  app.get(`${P}/valuation/report`, async (request, reply) => {
    const input = await v.reportInput(db, request.ctx, request.query);
    const day = new Date().toISOString().slice(0, 10);
    const name = `Quintara_Valuation_${input.snapshot ? input.snapshot.label.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') : 'Live-estimate'}_${day}`;
    await audit(db, request.ctx.userId, 'finance.valuation.report_downloaded', 'fin_valuation_snapshot', input.snapshot?.id ?? null, { format: input.format, source: input.baseline.source });
    reply.header('cache-control', 'no-store');
    if (input.format === 'xlsx') {
      const reports = v.valuationReports({ title: input.title, baseline: input.baseline, assumptions: input.assumptions, scenarios: input.scenarios, status: input.status, log: input.log, snapshots: input.snapshots, verified: input.verified, entity: input.entity });
      return reply.type(FORMATS.xlsx).header('content-disposition', `attachment; filename="${name}.xlsx"`).send(Buffer.from(reportsXlsx(reports)));
    }
    const pdf = await valuationPdf({ title: input.title, entity: input.entity, status: input.status, baseline: input.baseline, assumptions: input.assumptions, snapshot: input.snapshot, verified: input.verified });
    return reply.type(FORMATS.pdf).header('content-disposition', `attachment; filename="${name}.pdf"`).send(pdf);
  });
}
