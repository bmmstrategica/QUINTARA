/**
 * The Finance Centre's operations: the dashboard, journals and approvals, banking and reconciliation, invoices and
 * bills, payroll, budgets and scenarios, the cap table, periods, documents and saved reports.
 *
 * Who may do what (the domain package defines the roles):
 *  - admin.finance.view: read the dashboard, the books and every report.
 *  - admin.finance.post: keep the books; journals entered by hand wait for someone else's approval.
 *  - admin.finance.approve: approve and reverse journals, close and lock periods, approve reports, the cap table.
 *  - admin.finance.audit: sign approved reports off as audited.
 *  - admin.finance.investor: investor reports once approved, and nothing else.
 * Every change, and every download, is written to the audit log.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { staffCan } from '@quintara/domain';
import { z } from 'zod';
import { audit, requireStaff, requireStaffAny } from '../context.ts';
import type { RequestContext } from '../context.ts';
import type { Db, Queryable } from '../db.ts';
import { conflict, forbidden, HttpError, notFound, validation } from '../errors.ts';
import { addMonths, DIVISION_LABELS, DIVISIONS, ensureSynced, lastDay, lastHeld, loadAccounts, loadEntities, today, writeJournal } from './ledger.ts';
import type { Division, LineIn } from './ledger.ts';
import { Book, book, dayBefore, memberMonths, pnl, position, resolveScope, yearStart } from './data.ts';
import { basisOf, buildReport, CATEGORIES, hashReport, REPORTS, scenarios, STARTING_SCENARIOS, verifyChain } from './reports.ts';
import type { Category, Params, Report } from './reports.ts';

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw validation(result.error.issues);
  return result.data;
}
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.');
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month as YYYY-MM.');
const division = z.enum(DIVISIONS);
const cents = z.number().int().min(0).max(1e15);
const uuid = z.uuid();

export const view = (ctx: RequestContext) => requireStaff(ctx, 'admin.finance.view');
const post = (ctx: RequestContext) => requireStaff(ctx, 'admin.finance.post');
const approve = (ctx: RequestContext) => requireStaff(ctx, 'admin.finance.approve');
const can = (ctx: RequestContext, p: 'admin.finance.view' | 'admin.finance.post' | 'admin.finance.approve' | 'admin.finance.audit' | 'admin.finance.investor') => staffCan(ctx.staffRoles, p);

/* ---------- What the person may do ---------- */

export function access(ctx: RequestContext) {
  requireStaffAny(ctx, ['admin.finance.view', 'admin.finance.investor']);
  return { view: can(ctx, 'admin.finance.view'), post: can(ctx, 'admin.finance.post'), approve: can(ctx, 'admin.finance.approve'), audit: can(ctx, 'admin.finance.audit'), investor: can(ctx, 'admin.finance.investor') };
}

/* ---------- Dashboard ---------- */

export async function dashboard(db: Db, ctx: RequestContext, query: unknown) {
  view(ctx);
  const q = parse(z.object({ entity: z.string().optional() }), query);
  const sync = await ensureSynced(db);
  const scope = await resolveScope(db, q.entity);
  const day = today();
  const month = day.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => addMonths(month, i - 11));
  const fy = yearStart(day, scope.entity.year_end_month);
  const span = await book(db, scope, `${addMonths(month, -23)}-01`, day);
  const mtd = pnl(span.period(month));
  const lastMonth = pnl(span.period(addMonths(month, -1)));
  const ytd = pnl(span.between(fy.slice(0, 7), month));
  const ttm = pnl(span.between(months[0]!, month));
  const priorTtm = pnl(span.between(addMonths(month, -23), addMonths(month, -12)));
  const pos = await position(db, scope, day);
  const cashSeries: { period: string; cash: number }[] = [];
  const before = (await book(db, scope, '1900-01-01', dayBefore(`${months[0]}-01`))).subtype('cash');
  let running = before;
  for (const m of months) { running += span.period(m).subtype('cash'); cashSeries.push({ period: m, cash: running }); }
  // Burn: average net cash used over the last three complete months, money raised left out.
  const burnMonths = [1, 2, 3].map((i) => addMonths(month, -i));
  const netCash = burnMonths.map((m) => { const b = span.period(m); let fin = 0; for (const r of b.rows) if (b.accounts.get(r.code)!.cash_flow === 'financing') fin += r.cr - r.dr; return b.subtype('cash') - fin; });
  const avg = netCash.reduce((s, n) => s + n, 0) / 3;
  const burn = avg < 0 ? Math.round(-avg) : 0;
  const mm = await memberMonths(db, [addMonths(month, -1), month]);
  const joinedTtm = (await memberMonths(db, months)).reduce((s, x) => s + x.joined, 0);
  const marketingTtm = span.between(months[0]!, month).subtype('opex_marketing');
  const leftTtm = (await memberMonths(db, months)).reduce((s, x) => s + x.left, 0);
  const avgActive = mm[0]!.active || mm[1]!.active;
  const mrr = pnl(span.period(addMonths(month, -1)), 'membership').netRevenue || pnl(span.period(month), 'membership').netRevenue;
  const cac = joinedTtm && marketingTtm > 0 ? Math.round(marketingTtm / joinedTtm) : null;
  const arpu = avgActive ? ttm.netRevenue / 12 / avgActive : null;
  const gm = ttm.netRevenue ? ttm.grossProfit / ttm.netRevenue : null;
  const churn = avgActive ? leftTtm / 12 / avgActive : null;
  const ltv = arpu !== null && gm !== null && churn ? Math.round(arpu * gm / churn) : null;
  const divisions = DIVISIONS.map((d) => {
    const cur = pnl(span.between(months[0]!, month), d), prev = pnl(span.between(addMonths(month, -23), addMonths(month, -12)), d), m0 = pnl(span.period(month), d);
    return { division: d, label: DIVISION_LABELS[d], revenueTtm: cur.netRevenue, revenueMtd: m0.netRevenue, growth: prev.netRevenue ? (cur.netRevenue - prev.netRevenue) / Math.abs(prev.netRevenue) : null, grossMargin: cur.netRevenue ? cur.grossProfit / cur.netRevenue : null, contribution: cur.ebitda };
  });
  const counts = await db.query<{ k: string; n: string }>(`
    SELECT 'submitted' AS k, count(*)::text AS n FROM fin_journals WHERE status = 'submitted'
    UNION ALL SELECT 'unmatched', count(*)::text FROM fin_bank_lines WHERE status = 'unmatched'
    UNION ALL SELECT 'draft_invoices', count(*)::text FROM fin_invoices WHERE status = 'draft'
    UNION ALL SELECT 'overdue_receivables', count(*)::text FROM fin_invoices WHERE kind = 'receivable' AND status = 'approved' AND due_date < CURRENT_DATE
    UNION ALL SELECT 'overdue_payables', count(*)::text FROM fin_invoices WHERE kind = 'payable' AND status = 'approved' AND due_date < CURRENT_DATE
    UNION ALL SELECT 'open_periods', count(*)::text FROM (SELECT DISTINCT period FROM fin_journals WHERE status = 'posted' AND period < $1 EXCEPT SELECT period FROM fin_periods WHERE status <> 'open') x`, [month]);
  const c = Object.fromEntries(counts.map((r) => [r.k, Number(r.n)]));
  const held = sync?.held ?? lastHeld(db);
  return {
    asAt: day, entity: scope.label, entities: scope.entities.map((e) => ({ id: e.id, code: e.code, name: e.name })), basis: await basisOf(db, scope, `${month}-01`, day), yearStart: fy,
    kpis: {
      revenueMtd: mtd.netRevenue, revenueLastMonth: lastMonth.netRevenue, revenueYtd: ytd.netRevenue, revenueTtm: ttm.netRevenue,
      growthMoM: lastMonth.netRevenue ? (mtd.netRevenue - lastMonth.netRevenue) / Math.abs(lastMonth.netRevenue) : null,
      growthYoY: priorTtm.netRevenue ? (ttm.netRevenue - priorTtm.netRevenue) / Math.abs(priorTtm.netRevenue) : null,
      grossMargin: gm, ebitdaMtd: mtd.ebitda, ebitdaYtd: ytd.ebitda, ebitdaTtm: ttm.ebitda, netProfitYtd: ytd.netProfit, opexMtd: mtd.opex, opexYtd: ytd.opex,
      cash: pos.cash, burn, runwayMonths: burn ? pos.cash / burn : null, mrr, arr: mrr * 12, activeMembers: mm[1]!.active, cac, ltv, ltvToCac: ltv !== null && cac ? ltv / cac : null,
      deferredRevenue: pos.deferredRevenue, receivables: pos.receivables, payables: pos.payables, workingCapital: pos.currentAssets - pos.currentLiabilities,
    },
    monthly: months.map((m) => { const x = pnl(span.period(m)); return { period: m, revenue: x.netRevenue, costs: x.costOfSales + x.opex, ebitda: x.ebitda, cash: cashSeries.find((s) => s.period === m)!.cash }; }),
    divisions,
    attention: {
      approvals: c.submitted ?? 0, unmatched: c.unmatched ?? 0, draftInvoices: c.draft_invoices ?? 0, overdueReceivables: c.overdue_receivables ?? 0, overduePayables: c.overdue_payables ?? 0, periodsToClose: c.open_periods ?? 0,
      held,
    },
  };
}

export async function runSync(db: Db, ctx: RequestContext) {
  const me = post(ctx);
  const result = await ensureSynced(db, true) ?? { posted: 0, held: [] };
  if (result.posted) await audit(db, me, 'finance.synced', 'finance', null, { posted: result.posted });
  return result;
}

/* ---------- Settings: companies, chart of accounts, exchange rates ---------- */

export async function settings(db: Queryable, ctx: RequestContext) {
  view(ctx);
  const entities = await loadEntities(db);
  const accounts = [...(await loadAccounts(db)).values()];
  const banks = await db.query(`SELECT b.id, b.entity_id AS "entityId", b.name, b.institution, b.account_mask AS "mask", trim(b.currency) AS currency, b.kind, a.code AS "glCode", b.is_active AS active FROM fin_bank_accounts b JOIN fin_accounts a ON a.id = b.gl_account_id ORDER BY b.created_at`);
  const rates = await db.query(`SELECT trim(currency) AS currency, to_char(rate_date, 'YYYY-MM-DD') AS date, rate::float AS rate, source FROM fin_fx_rates ORDER BY rate_date DESC, currency LIMIT 60`);
  const markets = await db.query(`SELECT m.id, m.name, trim(m.currency_code) AS currency, fm.entity_id AS "entityId" FROM markets m LEFT JOIN fin_entity_markets fm ON fm.market_id = m.id ORDER BY m.name`);
  return { entities, accounts, banks, rates, markets, divisions: DIVISIONS.map((d) => ({ key: d, label: DIVISION_LABELS[d] })) };
}

const entitySchema = z.object({
  code: z.string().regex(/^[A-Z0-9]{2,8}$/).optional(), name: z.string().trim().min(2).max(120).optional(), legalName: z.string().trim().max(160).nullable().optional(),
  registrationNo: z.string().trim().max(40).nullable().optional(), taxNo: z.string().trim().max(40).nullable().optional(), vatNo: z.string().trim().max(40).nullable().optional(),
  vatRegistered: z.boolean().optional(), vatRateBp: z.number().int().min(0).max(5000).optional(), citRateBp: z.number().int().min(0).max(5000).optional(),
  functionalCurrency: z.string().regex(/^[A-Z]{3}$/).optional(), framework: z.enum(['IFRS', 'IFRS for SMEs']).optional(), yearEndMonth: z.number().int().min(1).max(12).optional(),
  markets: z.array(uuid).optional(),
});

export async function saveEntity(db: Db, ctx: RequestContext, id: string | null, body: unknown) {
  const me = approve(ctx);
  const b = parse(entitySchema, body);
  const entityId = await db.tx(async (tx) => {
    let target = id;
    if (!target) {
      if (!b.code || !b.name) throw new HttpError(400, 'A new company needs a code and a name.');
      target = (await tx.query<{ id: string }>(`INSERT INTO fin_entities (code, name) VALUES ($1, $2) RETURNING id`, [b.code, b.name]))[0]!.id;
    }
    const fields: [string, unknown][] = [['name', b.name], ['legal_name', b.legalName], ['registration_no', b.registrationNo], ['tax_no', b.taxNo], ['vat_no', b.vatNo], ['vat_registered', b.vatRegistered],
      ['vat_rate_bp', b.vatRateBp], ['cit_rate_bp', b.citRateBp], ['functional_currency', b.functionalCurrency], ['framework', b.framework], ['year_end_month', b.yearEndMonth]];
    for (const [col, v] of fields) if (v !== undefined) await tx.query(`UPDATE fin_entities SET ${col} = $2 WHERE id = $1`, [target, v]);
    if (b.markets) for (const m of b.markets) await tx.query(`INSERT INTO fin_entity_markets (market_id, entity_id) VALUES ($1, $2) ON CONFLICT (market_id) DO UPDATE SET entity_id = EXCLUDED.entity_id`, [m, target]);
    return target;
  });
  await audit(db, me, id ? 'finance.entity.updated' : 'finance.entity.created', 'fin_entity', entityId, b);
  return { id: entityId };
}

export async function addRate(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ currency: z.string().regex(/^[A-Z]{3}$/), date, rate: z.number().positive().max(100000), source: z.string().trim().max(80).optional() }), body);
  if (b.currency === 'ZAR') throw new HttpError(400, 'Rand is the base currency.');
  await db.query(`INSERT INTO fin_fx_rates (currency, rate_date, rate, source, created_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (currency, rate_date) DO UPDATE SET rate = EXCLUDED.rate, source = EXCLUDED.source, created_by = EXCLUDED.created_by`, [b.currency, b.date, b.rate, b.source ?? null, me]);
  await audit(db, me, 'finance.rate.saved', 'fin_fx_rate', null, b);
}

const accountSchema = z.object({
  code: z.string().regex(/^\d{4}$/), name: z.string().trim().min(2).max(120), type: z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']), subtype: z.string().regex(/^[a-z_]{3,40}$/),
  division: division.nullable().optional(), cashFlow: z.enum(['cash', 'operating', 'investing', 'financing']).nullable().optional(), taxDeductible: z.boolean().optional(), description: z.string().max(400).nullable().optional(),
});
const SUBTYPES: Record<string, string[]> = {
  asset: ['cash', 'receivable', 'current_asset', 'tax', 'inventory', 'fixed_asset', 'accumulated_depreciation'],
  liability: ['payable', 'current_liability', 'tax', 'payroll', 'deferred_revenue', 'borrowing'],
  equity: ['share_capital', 'share_premium', 'retained_earnings', 'dividends', 'reserve'],
  revenue: ['operating_revenue', 'contra_revenue', 'other_income', 'finance_income'],
  expense: ['cost_of_sales', 'opex_people', 'opex_marketing', 'opex_technology', 'opex_premises', 'opex_admin', 'depreciation', 'finance_cost', 'income_tax'],
};
export async function addAccount(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = approve(ctx);
  const b = parse(accountSchema, body);
  if (!SUBTYPES[b.type]!.includes(b.subtype)) throw new HttpError(400, `A ${b.type} account's class is one of: ${SUBTYPES[b.type]!.join(', ')}.`);
  const cf = b.cashFlow ?? (b.type === 'revenue' || b.type === 'expense' ? null : b.subtype === 'cash' ? 'cash' : ['fixed_asset'].includes(b.subtype) ? 'investing' : ['borrowing', 'share_capital', 'share_premium', 'dividends'].includes(b.subtype) ? 'financing' : 'operating');
  const existing = await db.query('SELECT 1 FROM fin_accounts WHERE code = $1', [b.code]);
  if (existing.length) throw conflict(`Account ${b.code} already exists.`);
  const id = (await db.query<{ id: string }>(`INSERT INTO fin_accounts (code, name, type, subtype, division, cash_flow, tax_deductible, description) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [b.code, b.name, b.type, b.subtype, b.division ?? null, cf, b.taxDeductible ?? true, b.description ?? null]))[0]!.id;
  await audit(db, me, 'finance.account.created', 'fin_account', id, b);
  return { id };
}
export async function updateAccount(db: Queryable, ctx: RequestContext, code: string, body: unknown) {
  const me = approve(ctx);
  const b = parse(z.object({ name: z.string().trim().min(2).max(120).optional(), active: z.boolean().optional(), division: division.nullable().optional(), taxDeductible: z.boolean().optional() }), body);
  const row = (await db.query<{ id: string; is_system: boolean }>('SELECT id, is_system FROM fin_accounts WHERE code = $1', [code]))[0];
  if (!row) throw notFound('There is no such account.');
  if (b.active === false && row.is_system) throw conflict('This account is used by the automatic journals and stays open.');
  if (b.name !== undefined) await db.query('UPDATE fin_accounts SET name = $2 WHERE id = $1', [row.id, b.name]);
  if (b.active !== undefined) await db.query('UPDATE fin_accounts SET is_active = $2 WHERE id = $1', [row.id, b.active]);
  if (b.division !== undefined) await db.query('UPDATE fin_accounts SET division = $2 WHERE id = $1', [row.id, b.division]);
  if (b.taxDeductible !== undefined) await db.query('UPDATE fin_accounts SET tax_deductible = $2 WHERE id = $1', [row.id, b.taxDeductible]);
  await audit(db, me, 'finance.account.updated', 'fin_account', row.id, b);
}

/* ---------- Journals ---------- */

const JOURNAL_SELECT = `SELECT j.id, j.number, to_char(j.date, 'YYYY-MM-DD') AS date, j.period, j.description, j.source, j.source_ref AS "sourceRef", j.status, j.entity_id AS "entityId",
  (SELECT code FROM fin_entities WHERE id = j.entity_id) AS entity, j.reverses_id AS "reversesId", (SELECT id FROM fin_journals r WHERE r.reverses_id = j.id) AS "reversedById",
  (SELECT COALESCE(sum(debit_minor), 0) FROM fin_lines WHERE journal_id = j.id)::bigint::float AS amount,
  j.created_by AS "createdById", (SELECT full_name FROM staff_accounts WHERE user_id = j.created_by) AS "createdBy",
  (SELECT full_name FROM staff_accounts WHERE user_id = j.approved_by) AS "approvedBy", j.rejected_reason AS "rejectedReason",
  to_char(j.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt", to_char(j.posted_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "postedAt", j.hash,
  (SELECT count(*) FROM fin_documents d WHERE d.journal_id = j.id)::int AS documents
  FROM fin_journals j`;

export async function listJournals(db: Queryable, ctx: RequestContext, query: unknown) {
  view(ctx);
  const q = parse(z.object({ status: z.enum(['draft', 'submitted', 'posted', 'rejected']).optional(), source: z.string().max(20).optional(), from: date.optional(), to: date.optional(), search: z.string().max(80).optional(),
    account: z.string().regex(/^\d{4}$/).optional(), offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(200).default(50) }), query);
  const where = `WHERE ($1::text IS NULL OR j.status = $1) AND ($2::text IS NULL OR j.source = $2) AND ($3::date IS NULL OR j.date >= $3::date) AND ($4::date IS NULL OR j.date <= $4::date)
    AND ($5::text IS NULL OR j.description ILIKE '%' || $5 || '%' OR j.number ILIKE '%' || $5 || '%')
    AND ($6::text IS NULL OR EXISTS (SELECT 1 FROM fin_lines l JOIN fin_accounts a ON a.id = l.account_id WHERE l.journal_id = j.id AND a.code = $6))`;
  const params = [q.status ?? null, q.source ?? null, q.from ?? null, q.to ?? null, q.search ?? null, q.account ?? null];
  const rows = await db.query(`${JOURNAL_SELECT} ${where} ORDER BY COALESCE(j.seq, 0) = 0 DESC, j.seq DESC NULLS LAST, j.created_at DESC LIMIT $7 OFFSET $8`, [...params, q.limit, q.offset]);
  const total = Number((await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM fin_journals j ${where}`, params))[0]!.n);
  return { journals: rows, total, nextOffset: q.offset + rows.length < total ? q.offset + rows.length : null };
}

export async function getJournal(db: Queryable, ctx: RequestContext, id: string) {
  view(ctx);
  if (!uuid.safeParse(id).success) throw notFound('There is no such journal.');
  const j = (await db.query(`${JOURNAL_SELECT} WHERE j.id = $1`, [id]))[0];
  if (!j) throw notFound('There is no such journal.');
  const lines = await db.query(`SELECT l.line_no AS "lineNo", a.code AS account, a.name AS "accountName", l.division, l.description, l.debit_minor::float AS debit, l.credit_minor::float AS credit,
      trim(l.currency) AS currency, l.txn_minor::float AS "txnMinor", l.fx_rate::float AS "fxRate", l.tax_code AS "taxCode", l.counterparty
      FROM fin_lines l JOIN fin_accounts a ON a.id = l.account_id WHERE l.journal_id = $1 ORDER BY l.line_no`, [id]);
  const documents = await db.query(`SELECT id, name, mime, size_bytes AS size, category, to_char(created_at, 'YYYY-MM-DD') AS created FROM fin_documents WHERE journal_id = $1 ORDER BY created_at`, [id]);
  return { ...j, lines, documents };
}

const lineSchema = z.object({ account: z.string().regex(/^\d{4}$/), division: division.optional(), debit: cents.optional(), credit: cents.optional(), description: z.string().max(200).nullable().optional(),
  taxCode: z.enum(['std', 'zero', 'exempt', 'out_of_scope']).nullable().optional(), counterparty: z.string().max(120).nullable().optional() });
const journalSchema = z.object({ entityId: uuid.optional(), date, description: z.string().trim().min(3).max(300), lines: z.array(lineSchema).min(2).max(100), submit: z.boolean().default(false) });

async function entityFor(db: Queryable, entityId?: string) {
  const entities = await loadEntities(db);
  const e = entityId ? entities.find((x) => x.id === entityId) : entities[0];
  if (!e) throw notFound('There is no such company.');
  return e;
}

export async function createJournal(db: Db, ctx: RequestContext, body: unknown) {
  const me = post(ctx);
  const b = parse(journalSchema, body);
  const e = await entityFor(db, b.entityId);
  const id = await writeJournal(db, { entityId: e.id, date: b.date, description: b.description, source: 'manual', createdBy: me, status: b.submit ? 'submitted' : 'draft', lines: b.lines as LineIn[] });
  await audit(db, me, b.submit ? 'finance.journal.submitted' : 'finance.journal.drafted', 'fin_journal', id, { date: b.date, description: b.description, lines: b.lines.length });
  return { id };
}

async function journalRow(db: Queryable, id: string) {
  if (!uuid.safeParse(id).success) throw notFound('There is no such journal.');
  const j = (await db.query<{ id: string; status: string; created_by: string | null; source: string; entity_id: string; date: string; description: string; reverses_id: string | null }>(
    `SELECT id, status, created_by, source, entity_id, to_char(date, 'YYYY-MM-DD') AS date, description, reverses_id FROM fin_journals WHERE id = $1`, [id]))[0];
  if (!j) throw notFound('There is no such journal.');
  return j;
}

export async function updateJournal(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = post(ctx);
  const j = await journalRow(db, id);
  if (!['draft', 'rejected'].includes(j.status)) throw conflict('Only a draft or a returned journal can be changed.');
  if (j.created_by !== me && !can(ctx, 'admin.finance.approve')) throw forbidden('Only the person who entered this journal can change it.');
  const b = parse(journalSchema, body);
  const accounts = await loadAccounts(db);
  const debits = b.lines.reduce((s, l) => s + (l.debit ?? 0), 0), credits = b.lines.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (debits !== credits || !debits) throw new HttpError(400, `The journal does not balance: debits ${(debits / 100).toFixed(2)}, credits ${(credits / 100).toFixed(2)}.`);
  await db.tx(async (tx) => {
    await tx.query(`UPDATE fin_journals SET date = $2, period = to_char($2::date, 'YYYY-MM'), description = $3, status = $4, submitted_by = $5, rejected_reason = NULL WHERE id = $1`, [id, b.date, b.description, b.submit ? 'submitted' : 'draft', b.submit ? me : null]);
    await tx.query('DELETE FROM fin_lines WHERE journal_id = $1', [id]);
    let n = 0;
    for (const l of b.lines) {
      const a = accounts.get(l.account);
      if (!a || !a.is_active) throw new HttpError(400, `There is no open account ${l.account}.`);
      if ((l.debit ?? 0) > 0 === (l.credit ?? 0) > 0) throw new HttpError(400, 'Each line is a debit or a credit.');
      await tx.query(`INSERT INTO fin_lines (journal_id, line_no, account_id, division, description, debit_minor, credit_minor, tax_code, counterparty) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, ++n, a.id, l.division ?? a.division ?? 'corporate', l.description ?? null, l.debit ?? 0, l.credit ?? 0, l.taxCode ?? null, l.counterparty ?? null]);
    }
  });
  await audit(db, me, b.submit ? 'finance.journal.submitted' : 'finance.journal.updated', 'fin_journal', id, { date: b.date, lines: b.lines.length });
}

export async function submitJournal(db: Db, ctx: RequestContext, id: string) {
  const me = post(ctx);
  const j = await journalRow(db, id);
  if (!['draft', 'rejected'].includes(j.status)) throw conflict('Only a draft can be sent for approval.');
  await db.query(`UPDATE fin_journals SET status = 'submitted', submitted_by = $2, rejected_reason = NULL WHERE id = $1`, [id, me]);
  await audit(db, me, 'finance.journal.submitted', 'fin_journal', id);
}

/** Posting: by someone other than the person who entered it (segregation of duties). */
export async function approveJournal(db: Db, ctx: RequestContext, id: string) {
  const me = approve(ctx);
  const j = await journalRow(db, id);
  if (j.status !== 'submitted') throw conflict('Only a journal sent for approval can be approved.');
  if (j.created_by === me) throw forbidden('Someone other than the person who entered a journal must approve it.');
  try {
    await db.query(`UPDATE fin_journals SET status = 'posted', approved_by = $2 WHERE id = $1`, [id, me]);
  } catch (error) { throw dbRule(error); }
  await afterPosting(db, id);
  await audit(db, me, 'finance.journal.approved', 'fin_journal', id);
}

export async function rejectJournal(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = approve(ctx);
  const b = parse(z.object({ reason: z.string().trim().min(3).max(400) }), body);
  const j = await journalRow(db, id);
  if (j.status !== 'submitted') throw conflict('Only a journal sent for approval can be returned.');
  await db.query(`UPDATE fin_journals SET status = 'rejected', rejected_reason = $2 WHERE id = $1`, [id, b.reason]);
  await audit(db, me, 'finance.journal.rejected', 'fin_journal', id, b);
}

export async function deleteJournal(db: Db, ctx: RequestContext, id: string) {
  const me = post(ctx);
  const j = await journalRow(db, id);
  if (!['draft', 'rejected'].includes(j.status)) throw conflict('Only a draft or returned journal can be deleted; a posted one is reversed.');
  if (j.source !== 'manual') throw conflict('This journal belongs to a bill, invoice or payroll run: void that instead.');
  if (j.created_by !== me && !can(ctx, 'admin.finance.approve')) throw forbidden('Only the person who entered this journal can delete it.');
  await db.query(`UPDATE fin_documents SET journal_id = NULL WHERE journal_id = $1`, [id]);
  await db.query(`UPDATE fin_payroll_runs SET journal_id = NULL WHERE journal_id = $1`, [id]);
  await db.query(`UPDATE fin_invoices SET journal_id = NULL, status = 'draft' WHERE journal_id = $1`, [id]);
  await db.query('DELETE FROM fin_journals WHERE id = $1', [id]);
  await audit(db, me, 'finance.journal.deleted', 'fin_journal', id, { description: j.description });
}

/** A posted journal is put right by its mirror image, dated in an open period. */
export async function reverseJournal(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = approve(ctx);
  const b = parse(z.object({ date: date.optional(), reason: z.string().trim().min(3).max(300) }), body);
  const j = await journalRow(db, id);
  if (j.status !== 'posted') throw conflict('Only a posted journal can be reversed.');
  if (j.source === 'reversal') throw conflict('A reversal cannot itself be reversed: post a new journal instead.');
  if ((await db.query('SELECT 1 FROM fin_journals WHERE reverses_id = $1', [id])).length) throw conflict('This journal has already been reversed.');
  const lines = await db.query<{ code: string; division: Division; debit: string; credit: string; description: string | null; currency: string; txn: string | null; fx: string | null; tax: 'std' | null; cp: string | null }>(
    `SELECT a.code, l.division, l.debit_minor::text AS debit, l.credit_minor::text AS credit, l.description, trim(l.currency) AS currency, l.txn_minor::text AS txn, l.fx_rate::text AS fx, l.tax_code AS tax, l.counterparty AS cp
       FROM fin_lines l JOIN fin_accounts a ON a.id = l.account_id WHERE l.journal_id = $1 ORDER BY l.line_no`, [id]);
  const when = b.date ?? (today() >= j.date ? today() : j.date);
  let newId: string | null;
  try {
    newId = await writeJournal(db, { entityId: j.entity_id, date: when, description: `Reversal of ${j.description}: ${b.reason}`, source: 'reversal', reversesId: id, createdBy: me, approvedBy: me, status: 'posted',
      lines: lines.map((l) => ({ account: l.code, division: l.division, debit: Number(l.credit), credit: Number(l.debit), description: l.description, currency: l.currency, txnMinor: l.txn === null ? null : Number(l.txn), fxRate: l.fx === null ? null : Number(l.fx), taxCode: l.tax, counterparty: l.cp })) });
  } catch (error) { throw dbRule(error); }
  await db.query(`UPDATE fin_bank_lines SET status = 'unmatched', journal_id = NULL, matched_by = NULL, matched_at = NULL WHERE journal_id = $1`, [id]);
  await audit(db, me, 'finance.journal.reversed', 'fin_journal', id, { reversal: newId, reason: b.reason });
  return { id: newId };
}

/** The database's own refusals, said plainly. */
function dbRule(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (/Period .* is (closed|locked)/.test(message)) return new HttpError(409, message.replace(/^.*?(Period)/, '$1') + '. Choose a date in an open period.');
  if (/does not balance/.test(message)) return new HttpError(400, message);
  if (/posted journal/.test(message)) return new HttpError(409, message);
  return error instanceof Error ? error : new Error(message);
}

/** What else follows from a journal being posted: an approved bill or invoice, a payroll run. */
async function afterPosting(db: Db, journalId: string) {
  await db.query(`UPDATE fin_invoices SET status = 'approved' WHERE journal_id = $1 AND status = 'draft'`, [journalId]);
}

/* ---------- Periods ---------- */

export async function listPeriods(db: Queryable, ctx: RequestContext, query: unknown) {
  view(ctx);
  const q = parse(z.object({ entity: z.string().optional() }), query);
  const e = await entityFor(db, q.entity && q.entity !== 'group' ? q.entity : undefined);
  const first = (await db.query<{ p: string | null }>(`SELECT min(period) AS p FROM fin_journals WHERE entity_id = $1`, [e.id]))[0]?.p ?? today().slice(0, 7);
  const months: string[] = [];
  for (let p = addMonths(today().slice(0, 7), 1); p >= first && months.length < 60; p = addMonths(p, -1)) months.push(p);
  const rows = await db.query<{ period: string; status: string; changed: string; who: string | null; note: string | null }>(`SELECT period, status, to_char(changed_at, 'YYYY-MM-DD HH24:MI') AS changed, (SELECT full_name FROM staff_accounts WHERE user_id = changed_by) AS who, note FROM fin_periods WHERE entity_id = $1`, [e.id]);
  const stats = await db.query<{ period: string; posted: string; pending: string }>(`SELECT period, count(*) FILTER (WHERE status = 'posted')::text AS posted, count(*) FILTER (WHERE status IN ('draft', 'submitted'))::text AS pending FROM fin_journals WHERE entity_id = $1 GROUP BY period`, [e.id]);
  const unmatched = await db.query<{ period: string; n: string }>(`SELECT to_char(l.date, 'YYYY-MM') AS period, count(*)::text AS n FROM fin_bank_lines l JOIN fin_bank_accounts b ON b.id = l.bank_account_id WHERE b.entity_id = $1 AND l.status = 'unmatched' GROUP BY 1`, [e.id]);
  return {
    entityId: e.id,
    periods: months.map((p) => {
      const r = rows.find((x) => x.period === p), s = stats.find((x) => x.period === p);
      return { period: p, status: r?.status ?? 'open', changed: r?.changed ?? null, by: r?.who ?? null, note: r?.note ?? null, posted: Number(s?.posted ?? 0), pending: Number(s?.pending ?? 0), unmatched: Number(unmatched.find((x) => x.period === p)?.n ?? 0) };
    }),
  };
}

export async function setPeriod(db: Db, ctx: RequestContext, p: string, body: unknown) {
  const me = approve(ctx);
  if (!period.safeParse(p).success) throw new HttpError(400, 'Use a month as YYYY-MM.');
  const b = parse(z.object({ status: z.enum(['open', 'closed', 'locked']), entityId: uuid.optional(), note: z.string().max(300).optional() }), body);
  const e = await entityFor(db, b.entityId);
  if (b.status !== 'open') {
    const pending = Number((await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM fin_journals WHERE entity_id = $1 AND period = $2 AND status = 'submitted'`, [e.id, p]))[0]!.n);
    if (pending) throw conflict(`${pending} journal${pending === 1 ? ' is' : 's are'} waiting for approval in ${p}: approve or return them first.`);
    // Everything due by then is in the books before the month closes.
    await ensureSynced(db, true);
  }
  if (b.status === 'locked') {
    const earlierOpen = Number((await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM (SELECT DISTINCT period FROM fin_journals WHERE entity_id = $1 AND period < $2 AND status = 'posted') x WHERE period NOT IN (SELECT period FROM fin_periods WHERE entity_id = $1 AND status = 'locked')`, [e.id, p]))[0]!.n);
    if (earlierOpen) throw conflict('Lock earlier months first: periods are locked in order.');
  }
  try {
    await db.query(`INSERT INTO fin_periods (entity_id, period, status, changed_by, note) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (entity_id, period) DO UPDATE SET status = EXCLUDED.status, changed_by = EXCLUDED.changed_by, changed_at = now(), note = EXCLUDED.note`, [e.id, p, b.status, me, b.note ?? null]);
  } catch (error) {
    if (/locked/.test(String(error))) throw conflict(`${p} is locked and cannot be reopened.`);
    throw error;
  }
  await audit(db, me, `finance.period.${b.status === 'open' ? 'reopened' : b.status}`, 'fin_period', null, { period: p, entity: e.code, note: b.note });
}

/* ---------- Banking and reconciliation ---------- */

export async function banking(db: Queryable, ctx: RequestContext, query: unknown) {
  view(ctx);
  const q = parse(z.object({ account: uuid.optional(), status: z.enum(['unmatched', 'matched', 'excluded', 'all']).default('unmatched'), offset: z.coerce.number().int().min(0).default(0) }), query);
  const accounts = await db.query<{ id: string; name: string; kind: string; institution: string | null; mask: string | null; currency: string; code: string; glName: string; book: number; statement: number; unmatched: number; lastDate: string | null }>(`
    SELECT b.id, b.name, b.kind, b.institution, b.account_mask AS mask, trim(b.currency) AS currency, a.code, a.name AS "glName",
      COALESCE((SELECT sum(l.debit_minor - l.credit_minor) FROM fin_lines l JOIN fin_journals j ON j.id = l.journal_id AND j.status = 'posted' WHERE l.account_id = a.id AND j.entity_id = b.entity_id), 0)::float AS book,
      COALESCE((SELECT sum(amount_minor) FROM fin_bank_lines WHERE bank_account_id = b.id AND status <> 'excluded'), 0)::float AS statement,
      (SELECT count(*) FROM fin_bank_lines WHERE bank_account_id = b.id AND status = 'unmatched')::int AS unmatched,
      (SELECT to_char(max(date), 'YYYY-MM-DD') FROM fin_bank_lines WHERE bank_account_id = b.id) AS "lastDate"
    FROM fin_bank_accounts b JOIN fin_accounts a ON a.id = b.gl_account_id WHERE b.is_active ORDER BY b.created_at`);
  const chosen = q.account ?? accounts[0]?.id ?? null;
  const lines = chosen ? await db.query(`SELECT l.id, to_char(l.date, 'YYYY-MM-DD') AS date, l.description, l.reference, l.amount_minor::float AS amount, l.balance_minor::float AS balance, l.status,
      l.journal_id AS "journalId", (SELECT number FROM fin_journals WHERE id = l.journal_id) AS "journalNumber"
      FROM fin_bank_lines l WHERE l.bank_account_id = $1 AND ($2 = 'all' OR l.status = $2) ORDER BY l.date DESC, l.created_at DESC LIMIT 200 OFFSET $3`, [chosen, q.status, q.offset]) : [];
  const rules = await db.query(`SELECT r.id, r.pattern, a.code AS account, a.name AS "accountName", r.division, r.tax_code AS "taxCode" FROM fin_bank_rules r JOIN fin_accounts a ON a.id = r.account_id ORDER BY r.created_at`);
  return { accounts, account: chosen, lines, rules };
}

export async function addBankAccount(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = approve(ctx);
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), institution: z.string().trim().max(80).optional(), mask: z.string().trim().max(20).optional(), currency: z.string().regex(/^[A-Z]{3}$/).default('ZAR'),
    kind: z.enum(['bank', 'gateway', 'card', 'cash']).default('bank'), glCode: z.string().regex(/^\d{4}$/), entityId: uuid.optional() }), body);
  const e = await entityFor(db, b.entityId);
  const gl = (await db.query<{ id: string; subtype: string }>('SELECT id, subtype FROM fin_accounts WHERE code = $1', [b.glCode]))[0];
  if (!gl || gl.subtype !== 'cash') throw new HttpError(400, 'Link the bank account to a cash account in the chart (10xx or 1100).');
  const id = (await db.query<{ id: string }>(`INSERT INTO fin_bank_accounts (entity_id, name, institution, account_mask, currency, kind, gl_account_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [e.id, b.name, b.institution ?? null, b.mask ?? null, b.currency, b.kind, gl.id]))[0]!.id;
  await audit(db, me, 'finance.bank_account.created', 'fin_bank_account', id, b);
  return { id };
}

/** Bank statement CSV: finds the date, description, amount (or money in and out), reference and balance columns. */
export function parseStatement(csv: string): { date: string; description: string; reference: string | null; amount: number; balance: number | null }[] {
  const rows: string[][] = [];
  let cur: string[] = [], cell = '', quoted = false;
  const text = csv.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; continue; }
    if (ch === '"') quoted = true;
    else if (ch === ',' || ch === ';' || ch === '\t') { cur.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; cur.push(cell); rows.push(cur); cur = []; cell = ''; }
    else cell += ch;
  }
  if (cell || cur.length) { cur.push(cell); rows.push(cur); }
  const clean = rows.filter((r) => r.some((c) => c.trim()));
  const headerAt = clean.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /amount|debit|credit|money|value/i.test(c)));
  if (headerAt < 0) throw new HttpError(400, 'The file needs a header row with a date column and an amount (or debit and credit) column.');
  const head = clean[headerAt]!.map((c) => c.trim().toLowerCase());
  const find = (re: RegExp) => head.findIndex((h) => re.test(h));
  const iDate = find(/date/), iDesc = find(/desc|narrat|detail|particular|transaction/), iRef = find(/ref/), iBal = find(/balance/);
  const iAmt = find(/^amount|amount$|^value/), iIn = find(/credit|money in|paid in|deposit/), iOut = find(/debit|money out|paid out|withdraw/);
  if (iAmt < 0 && (iIn < 0 || iOut < 0)) throw new HttpError(400, 'The file needs an amount column, or both money in (credit) and money out (debit) columns.');
  const money = (s: string | undefined): number | null => {
    if (!s || !s.trim()) return null;
    let t = s.trim().replace(/[R$€£\s ]/g, '');
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    if (/dr$/i.test(t)) { neg = true; t = t.slice(0, -2); } else if (/cr$/i.test(t)) t = t.slice(0, -2);
    if (/^-/.test(t)) { neg = !neg; t = t.slice(1); }
    if (/,\d{2}$/.test(t) && !/\.\d/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/,/g, '');
    const n = Number(t);
    if (!Number.isFinite(n)) return null;
    return Math.round(n * 100) * (neg ? -1 : 1);
  };
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const parseDate = (s: string): string | null => {
    const t = s.trim();
    let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(t);
    if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(t);
    if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
    m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(t);
    if (m && MONTHS.includes(m[2]!.toLowerCase())) return `${m[3]}-${String(MONTHS.indexOf(m[2]!.toLowerCase()) + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
    m = /^(\d{4})(\d{2})(\d{2})$/.exec(t);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    return null;
  };
  const out: ReturnType<typeof parseStatement> = [];
  for (const r of clean.slice(headerAt + 1)) {
    const d = parseDate(r[iDate] ?? '');
    if (!d) continue;
    let amount: number | null;
    if (iAmt >= 0) amount = money(r[iAmt]);
    else { const inn = money(r[iIn]) ?? 0, outt = money(r[iOut]) ?? 0; amount = Math.abs(inn) - Math.abs(outt); }
    if (!amount) continue;
    out.push({ date: d, description: (r[iDesc] ?? r[iRef] ?? 'Statement line').trim().slice(0, 300) || 'Statement line', reference: iRef >= 0 && iRef !== iDesc ? (r[iRef] ?? '').trim().slice(0, 120) || null : null, amount, balance: iBal >= 0 ? money(r[iBal]) : null });
  }
  if (!out.length) throw new HttpError(400, 'No statement lines with a date and an amount were found.');
  return out;
}

export async function importStatement(db: Db, ctx: RequestContext, accountId: string, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ csv: z.string().min(10).max(5_000_000) }), body);
  const account = (await db.query<{ id: string }>('SELECT id FROM fin_bank_accounts WHERE id = $1', [accountId]))[0];
  if (!account) throw notFound('There is no such bank account.');
  const lines = parseStatement(b.csv);
  const batch = (await db.query<{ id: string }>('SELECT gen_random_uuid() AS id'))[0]!.id;
  const seen = new Map<string, number>();
  let added = 0;
  await db.tx(async (tx) => {
    for (const l of lines) {
      const key = `${l.date}|${l.amount}|${l.description}|${l.reference ?? ''}`;
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      const fingerprint = createHash('sha256').update(`${key}|${n}`).digest('hex');
      const r = await tx.query(`INSERT INTO fin_bank_lines (bank_account_id, date, description, reference, amount_minor, balance_minor, fingerprint, import_batch, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (bank_account_id, fingerprint) DO NOTHING RETURNING id`, [accountId, l.date, l.description, l.reference, l.amount, l.balance, fingerprint, batch, me]);
      added += r.length;
    }
  });
  await audit(db, me, 'finance.statement.imported', 'fin_bank_account', accountId, { lines: lines.length, added, batch });
  const matched = await autoMatch(db, ctx, accountId);
  return { read: lines.length, added, duplicates: lines.length - added, matched: matched.matched, categorised: matched.categorised };
}

/** Matches statement lines to ledger entries of the same amount within five days, then applies the rules. */
export async function autoMatch(db: Db, ctx: RequestContext, accountId: string) {
  const me = post(ctx);
  const acc = (await db.query<{ gl: string; code: string; entity_id: string }>('SELECT b.gl_account_id AS gl, a.code, b.entity_id FROM fin_bank_accounts b JOIN fin_accounts a ON a.id = b.gl_account_id WHERE b.id = $1', [accountId]))[0];
  if (!acc) throw notFound('There is no such bank account.');
  const open = await db.query<{ id: string; date: string; amount: string; description: string }>(`SELECT id, to_char(date, 'YYYY-MM-DD') AS date, amount_minor::text AS amount, description FROM fin_bank_lines WHERE bank_account_id = $1 AND status = 'unmatched' ORDER BY date`, [accountId]);
  let matched = 0, categorised = 0;
  const rules = await db.query<{ pattern: string; code: string; division: Division; tax: 'std' | null }>(`SELECT r.pattern, a.code, r.division, r.tax_code AS tax FROM fin_bank_rules r JOIN fin_accounts a ON a.id = r.account_id ORDER BY length(r.pattern) DESC`);
  for (const line of open) {
    const candidate = (await db.query<{ id: string }>(`
      SELECT j.id FROM fin_journals j JOIN fin_lines l ON l.journal_id = j.id
       WHERE j.status = 'posted' AND j.entity_id = $5 AND l.account_id = $1 AND (l.debit_minor - l.credit_minor) = $2::bigint AND j.date BETWEEN $3::date - 5 AND $3::date + 5
         AND NOT EXISTS (SELECT 1 FROM fin_bank_lines x WHERE x.journal_id = j.id) AND $4::uuid IS NOT NULL
       ORDER BY abs(j.date - $3::date), j.seq LIMIT 1`, [acc.gl, line.amount, line.date, line.id, acc.entity_id]))[0];
    if (candidate) {
      await db.query(`UPDATE fin_bank_lines SET status = 'matched', journal_id = $2, matched_by = $3, matched_at = now() WHERE id = $1 AND status = 'unmatched'`, [line.id, candidate.id, me]);
      matched++; continue;
    }
    const rule = rules.find((r) => line.description.toLowerCase().includes(r.pattern.toLowerCase()));
    if (rule) {
      try { await postLine(db, ctx, line.id, { account: rule.code, division: rule.division, taxCode: rule.tax ?? undefined }); categorised++; } catch { /* left for a person */ }
    }
  }
  if (matched || categorised) await audit(db, me, 'finance.statement.auto_matched', 'fin_bank_account', accountId, { matched, categorised });
  return { matched, categorised };
}

export async function matchLine(db: Db, ctx: RequestContext, lineId: string, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ journalId: uuid }), body);
  const line = await bankLine(db, lineId);
  if (line.status !== 'unmatched') throw conflict('This statement line is already dealt with.');
  const ok = (await db.query(`SELECT 1 FROM fin_journals j JOIN fin_lines l ON l.journal_id = j.id WHERE j.id = $1 AND j.status = 'posted' AND l.account_id = $2 AND (l.debit_minor - l.credit_minor) = $3::bigint`, [b.journalId, line.gl, line.amount])).length;
  if (!ok) throw conflict('That journal does not record this amount on the bank account.');
  if ((await db.query('SELECT 1 FROM fin_bank_lines WHERE journal_id = $1', [b.journalId])).length) throw conflict('That journal is already matched to another statement line.');
  await db.query(`UPDATE fin_bank_lines SET status = 'matched', journal_id = $2, matched_by = $3, matched_at = now() WHERE id = $1`, [lineId, b.journalId, me]);
  await audit(db, me, 'finance.statement.matched', 'fin_bank_line', lineId, b);
}

async function bankLine(db: Queryable, lineId: string) {
  if (!uuid.safeParse(lineId).success) throw notFound('There is no such statement line.');
  const line = (await db.query<{ id: string; status: string; date: string; amount: string; description: string; gl: string; code: string; entity_id: string; currency: string; account_id: string }>(
    `SELECT l.id, l.status, to_char(l.date, 'YYYY-MM-DD') AS date, l.amount_minor::text AS amount, l.description, b.gl_account_id AS gl, a.code, b.entity_id, trim(b.currency) AS currency, b.id AS account_id
       FROM fin_bank_lines l JOIN fin_bank_accounts b ON b.id = l.bank_account_id JOIN fin_accounts a ON a.id = b.gl_account_id WHERE l.id = $1`, [lineId]))[0];
  if (!line) throw notFound('There is no such statement line.');
  return line;
}

/** Records a statement line in the ledger against the account chosen (with VAT where it applies), and matches it. */
export async function postLine(db: Db, ctx: RequestContext, lineId: string, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ account: z.string().regex(/^\d{4}$/), division: division.optional(), taxCode: z.enum(['std', 'zero', 'exempt', 'out_of_scope']).optional(), description: z.string().max(200).optional(), remember: z.boolean().optional() }), body);
  const line = await bankLine(db, lineId);
  if (line.status !== 'unmatched') throw conflict('This statement line is already dealt with.');
  if (b.account === line.code) throw new HttpError(400, 'Choose the account on the other side of the bank entry.');
  const amount = Number(line.amount), abs = Math.abs(amount);
  const entity = await entityFor(db, line.entity_id);
  const vat = b.taxCode === 'std' && entity.vat_registered ? Math.round(abs * entity.vat_rate_bp / (10000 + entity.vat_rate_bp)) : 0;
  const inflow = amount > 0;
  const lines: LineIn[] = inflow
    ? [{ account: line.code, debit: abs, description: line.description }, { account: b.account, division: b.division, credit: abs - vat, taxCode: b.taxCode ?? null, description: b.description ?? line.description }, ...(vat ? [{ account: '2200', credit: vat, description: 'VAT output' }] : [])]
    : [{ account: b.account, division: b.division, debit: abs - vat, taxCode: b.taxCode ?? null, description: b.description ?? line.description }, ...(vat ? [{ account: '1250', debit: vat, description: 'VAT input' }] : []), { account: line.code, credit: abs, description: line.description }];
  let id: string | null;
  try {
    id = await writeJournal(db, { entityId: line.entity_id, date: line.date, description: b.description ?? line.description, source: 'bank', sourceRef: `bank:${line.id}`, createdBy: me, approvedBy: me, status: 'posted', lines });
  } catch (error) { throw dbRule(error); }
  await db.query(`UPDATE fin_bank_lines SET status = 'matched', journal_id = $2, matched_by = $3, matched_at = now() WHERE id = $1`, [lineId, id, me]);
  if (b.remember) {
    const pattern = line.description.replace(/\d{3,}.*$/, '').trim().slice(0, 40);
    if (pattern.length >= 3) await db.query(`INSERT INTO fin_bank_rules (pattern, account_id, division, tax_code, created_by) SELECT $1, id, $3, $4, $5 FROM fin_accounts WHERE code = $2`, [pattern, b.account, b.division ?? 'corporate', b.taxCode ?? null, me]);
  }
  await audit(db, me, 'finance.statement.posted', 'fin_bank_line', lineId, { journal: id, account: b.account });
  return { journalId: id };
}

export async function setLineStatus(db: Db, ctx: RequestContext, lineId: string, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ status: z.enum(['excluded', 'unmatched']) }), body);
  const line = await bankLine(db, lineId);
  if (b.status === 'excluded' && line.status !== 'unmatched') throw conflict('Only a line still to match can be excluded.');
  // Unmatching leaves any journal posted from the line in the ledger: reverse it there if it was wrong.
  await db.query(`UPDATE fin_bank_lines SET status = $2, journal_id = NULL, matched_by = NULL, matched_at = NULL WHERE id = $1`, [lineId, b.status]);
  await audit(db, me, `finance.statement.${b.status}`, 'fin_bank_line', lineId);
}

export async function addRule(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ pattern: z.string().trim().min(3).max(60), account: z.string().regex(/^\d{4}$/), division: division.default('corporate'), taxCode: z.enum(['std', 'zero', 'exempt', 'out_of_scope']).nullable().optional() }), body);
  const r = await db.query<{ id: string }>(`INSERT INTO fin_bank_rules (pattern, account_id, division, tax_code, created_by) SELECT $1, id, $3, $4, $5 FROM fin_accounts WHERE code = $2 RETURNING id`, [b.pattern, b.account, b.division, b.taxCode ?? null, me]);
  if (!r.length) throw new HttpError(400, `There is no account ${b.account}.`);
  await audit(db, me, 'finance.rule.created', 'fin_bank_rule', r[0]!.id, b);
  return { id: r[0]!.id };
}
export async function deleteRule(db: Queryable, ctx: RequestContext, id: string) {
  const me = post(ctx);
  await db.query('DELETE FROM fin_bank_rules WHERE id = $1', [id]);
  await audit(db, me, 'finance.rule.deleted', 'fin_bank_rule', id);
}

/* ---------- Invoices (receivable) and bills (payable) ---------- */

export async function listInvoices(db: Queryable, ctx: RequestContext, query: unknown) {
  view(ctx);
  const q = parse(z.object({ kind: z.enum(['receivable', 'payable']).optional(), status: z.string().max(20).optional() }), query);
  return db.query(`SELECT i.id, i.kind, i.number, i.counterparty, to_char(i.issue_date, 'YYYY-MM-DD') AS "issueDate", to_char(i.due_date, 'YYYY-MM-DD') AS "dueDate", i.description, a.code AS account, a.name AS "accountName",
      i.division, i.net_minor::float AS net, i.vat_minor::float AS vat, (i.net_minor + i.vat_minor)::float AS total, i.paid_minor::float AS paid, i.status, i.journal_id AS "journalId",
      (SELECT status FROM fin_journals WHERE id = i.journal_id) AS "journalStatus", (CURRENT_DATE - i.due_date) AS "daysOverdue",
      (SELECT count(*) FROM fin_documents d WHERE d.invoice_id = i.id)::int AS documents
      FROM fin_invoices i JOIN fin_accounts a ON a.id = i.account_id WHERE ($1::text IS NULL OR i.kind = $1) AND ($2::text IS NULL OR i.status = $2) ORDER BY i.issue_date DESC, i.number DESC LIMIT 500`, [q.kind ?? null, q.status ?? null]);
}

export async function createInvoice(db: Db, ctx: RequestContext, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ kind: z.enum(['receivable', 'payable']), number: z.string().trim().min(1).max(40), counterparty: z.string().trim().min(2).max(120), issueDate: date, dueDate: date,
    description: z.string().max(300).optional(), account: z.string().regex(/^\d{4}$/), division: division.default('corporate'), net: cents.min(1), vat: cents.default(0), entityId: uuid.optional() }), body);
  if (b.dueDate < b.issueDate) throw new HttpError(400, 'The due date is on or after the issue date.');
  const e = await entityFor(db, b.entityId);
  const acct = (await db.query<{ id: string; type: string }>('SELECT id, type FROM fin_accounts WHERE code = $1 AND is_active', [b.account]))[0];
  if (!acct) throw new HttpError(400, `There is no open account ${b.account}.`);
  if (b.kind === 'receivable' && acct.type !== 'revenue') throw new HttpError(400, 'An invoice is booked to a revenue account.');
  if (b.kind === 'payable' && !['expense', 'asset'].includes(acct.type)) throw new HttpError(400, 'A bill is booked to an expense or asset account.');
  let id: string;
  try {
    id = (await db.query<{ id: string }>(`INSERT INTO fin_invoices (entity_id, kind, number, counterparty, issue_date, due_date, description, account_id, division, net_minor, vat_minor, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [e.id, b.kind, b.number, b.counterparty, b.issueDate, b.dueDate, b.description ?? null, acct.id, b.division, b.net, b.vat, me]))[0]!.id;
  } catch (error) { if (/unique/i.test(String(error))) throw conflict(`${b.kind === 'receivable' ? 'Invoice' : 'Bill'} ${b.number} already exists.`); throw error; }
  // The journal that will post it waits for approval like any entry made by hand.
  const jid = await writeJournal(db, {
    entityId: e.id, date: b.issueDate, description: `${b.kind === 'receivable' ? 'Invoice' : 'Bill'} ${b.number}: ${b.counterparty}`, source: 'invoice', sourceRef: `invoice:${id}`, sourceKey: id, createdBy: me, status: 'submitted',
    lines: b.kind === 'receivable'
      ? [{ account: '1200', debit: b.net + b.vat, counterparty: b.counterparty }, { account: b.account, division: b.division, credit: b.net, taxCode: b.vat ? 'std' : null, counterparty: b.counterparty }, ...(b.vat ? [{ account: '2200', credit: b.vat }] : [])]
      : [{ account: b.account, division: b.division, debit: b.net, taxCode: b.vat ? 'std' : null, counterparty: b.counterparty }, ...(b.vat ? [{ account: '1250', debit: b.vat }] : []), { account: '2000', credit: b.net + b.vat, counterparty: b.counterparty }],
  });
  await db.query('UPDATE fin_invoices SET journal_id = $2 WHERE id = $1', [id, jid]);
  await audit(db, me, 'finance.invoice.created', 'fin_invoice', id, { kind: b.kind, number: b.number, total: b.net + b.vat });
  return { id, journalId: jid };
}

export async function payInvoice(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ date, amount: cents.min(1), bankAccountId: uuid }), body);
  const inv = (await db.query<{ id: string; kind: string; number: string; counterparty: string; total: string; paid: string; status: string; entity_id: string }>(
    `SELECT id, kind, number, counterparty, (net_minor + vat_minor)::text AS total, paid_minor::text AS paid, status, entity_id FROM fin_invoices WHERE id = $1`, [id]))[0];
  if (!inv) throw notFound('There is no such invoice.');
  if (inv.status !== 'approved') throw conflict('Only an approved invoice or bill can be settled.');
  const left = Number(inv.total) - Number(inv.paid);
  if (b.amount > left) throw new HttpError(400, `Only ${(left / 100).toFixed(2)} is outstanding.`);
  const bank = (await db.query<{ code: string }>('SELECT a.code FROM fin_bank_accounts b JOIN fin_accounts a ON a.id = b.gl_account_id WHERE b.id = $1', [b.bankAccountId]))[0];
  if (!bank) throw notFound('There is no such bank account.');
  const n = Number((await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM fin_journals WHERE source = 'invoice_payment' AND source_key = $1`, [id]))[0]!.n);
  let jid: string | null;
  try {
    jid = await writeJournal(db, { entityId: inv.entity_id, date: b.date, description: `${inv.kind === 'receivable' ? 'Received for invoice' : 'Paid bill'} ${inv.number}: ${inv.counterparty}`, source: 'invoice_payment', sourceRef: `pay:${id}:${n + 1}`, sourceKey: id,
      createdBy: me, approvedBy: me, status: 'posted',
      lines: inv.kind === 'receivable' ? [{ account: bank.code, debit: b.amount }, { account: '1200', credit: b.amount, counterparty: inv.counterparty }] : [{ account: '2000', debit: b.amount, counterparty: inv.counterparty }, { account: bank.code, credit: b.amount }] });
  } catch (error) { throw dbRule(error); }
  await db.query(`UPDATE fin_invoices SET paid_minor = paid_minor + $2, status = CASE WHEN paid_minor + $2 >= net_minor + vat_minor THEN 'paid' ELSE status END WHERE id = $1`, [id, b.amount]);
  await audit(db, me, 'finance.invoice.settled', 'fin_invoice', id, { amount: b.amount, journal: jid });
  return { journalId: jid };
}

export async function voidInvoice(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = approve(ctx);
  const b = parse(z.object({ reason: z.string().trim().min(3).max(300) }), body);
  const inv = (await db.query<{ status: string; paid: string; journal_id: string | null; jstatus: string | null }>(`SELECT i.status, i.paid_minor::text AS paid, i.journal_id, j.status AS jstatus FROM fin_invoices i LEFT JOIN fin_journals j ON j.id = i.journal_id WHERE i.id = $1`, [id]))[0];
  if (!inv) throw notFound('There is no such invoice.');
  if (Number(inv.paid) > 0) throw conflict('Part of this has been settled: reverse the settlement first.');
  if (inv.status === 'void') return;
  if (inv.journal_id && inv.jstatus === 'posted') await reverseJournal(db, ctx, inv.journal_id, { reason: `voided: ${b.reason}` });
  else if (inv.journal_id) await db.query(`UPDATE fin_journals SET status = 'rejected', rejected_reason = $2 WHERE id = $1`, [inv.journal_id, `Voided: ${b.reason}`]);
  await db.query(`UPDATE fin_invoices SET status = 'void' WHERE id = $1`, [id]);
  await audit(db, me, 'finance.invoice.voided', 'fin_invoice', id, b);
}

/* ---------- Payroll ---------- */

export async function listPayroll(db: Queryable, ctx: RequestContext) {
  view(ctx);
  return db.query(`SELECT r.id, r.period, to_char(r.pay_date, 'YYYY-MM-DD') AS "payDate", r.headcount, r.gross_minor::float AS gross, r.paye_minor::float AS paye, r.uif_employee_minor::float AS "uifEmployee",
      r.uif_employer_minor::float AS "uifEmployer", r.sdl_minor::float AS sdl, r.other_deductions_minor::float AS other, r.division, j.status AS "journalStatus", j.number AS "journalNumber", r.journal_id AS "journalId"
      FROM fin_payroll_runs r LEFT JOIN fin_journals j ON j.id = r.journal_id ORDER BY r.period DESC`);
}

export async function createPayroll(db: Db, ctx: RequestContext, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ period, payDate: date, headcount: z.number().int().min(0).max(100000), gross: cents.min(1), paye: cents.default(0), uifEmployee: cents.default(0), uifEmployer: cents.default(0),
    sdl: cents.default(0), other: cents.default(0), division: division.default('corporate'), entityId: uuid.optional() }), body);
  return recordPayrollRun(db, me, b);
}

export interface PayrollRunInput { period: string; payDate: string; headcount: number; gross: number; paye: number; uifEmployee: number; uifEmployer: number; sdl: number; other: number; division: (typeof DIVISIONS)[number]; entityId?: string; note?: string }

/**
 * Records a month's payroll in the books: the run, and its journal submitted for approval (gross salaries and the
 * employer's UIF and SDL as expenses; PAYE, UIF and SDL due to SARS, other deductions and net pay as liabilities).
 * Used by the Finance Centre directly and by an authorised payroll from Admin & HR.
 */
export async function recordPayrollRun(db: Db, me: string, b: PayrollRunInput) {
  const e = await entityFor(db, b.entityId);
  const net = b.gross - b.paye - b.uifEmployee - b.other;
  if (net < 0) throw new HttpError(400, 'Deductions are more than gross pay.');
  let id: string;
  try {
    id = (await db.query<{ id: string }>(`INSERT INTO fin_payroll_runs (entity_id, period, pay_date, headcount, gross_minor, paye_minor, uif_employee_minor, uif_employer_minor, sdl_minor, other_deductions_minor, division, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`, [e.id, b.period, b.payDate, b.headcount, b.gross, b.paye, b.uifEmployee, b.uifEmployer, b.sdl, b.other, b.division, me]))[0]!.id;
  } catch (error) { if (/unique/i.test(String(error))) throw conflict(`Payroll for ${b.period} is already recorded.`); throw error; }
  const jid = await writeJournal(db, {
    entityId: e.id, date: lastDay(b.period) < b.payDate ? lastDay(b.period) : b.payDate, description: b.note ?? `Payroll ${b.period} (${b.headcount} people)`, source: 'payroll', sourceRef: `payroll:${id}`, sourceKey: id, createdBy: me, status: 'submitted',
    lines: [
      { account: '6000', division: b.division, debit: b.gross, description: 'Gross salaries' },
      { account: '6010', division: b.division, debit: b.uifEmployer + b.sdl, description: 'Employer UIF and SDL' },
      { account: '2250', credit: b.paye, description: 'PAYE due to SARS' },
      { account: '2260', credit: b.uifEmployee + b.uifEmployer, description: 'UIF due to SARS' },
      { account: '2270', credit: b.sdl, description: 'SDL due to SARS' },
      { account: '2100', credit: b.other, description: 'Other deductions' },
      { account: '2500', credit: net, description: 'Net salaries payable' },
    ],
  });
  await db.query('UPDATE fin_payroll_runs SET journal_id = $2 WHERE id = $1', [id, jid]);
  await audit(db, me, 'finance.payroll.recorded', 'fin_payroll_run', id, { period: b.period, gross: b.gross });
  return { id, journalId: jid };
}

/* ---------- Budgets and scenarios ---------- */

export async function getBudget(db: Queryable, ctx: RequestContext, query: unknown) {
  view(ctx);
  const q = parse(z.object({ year: z.coerce.number().int().min(2000).max(2100), entity: z.string().optional() }), query);
  const e = await entityFor(db, q.entity && q.entity !== 'group' ? q.entity : undefined);
  const start = `${q.year}-${String((e.year_end_month % 12) + 1).padStart(2, '0')}`;
  const begin = e.year_end_month === 12 ? `${q.year}-01` : addMonths(start, -12);
  const months = Array.from({ length: 12 }, (_, i) => addMonths(begin, i));
  const lines = await db.query(`SELECT a.code AS account, b.division, b.period, b.amount_minor::float AS amount FROM fin_budgets b JOIN fin_accounts a ON a.id = b.account_id WHERE b.entity_id = $1 AND b.period = ANY($2::text[])`, [e.id, months]);
  const actualBook = await book(db, { entityId: e.id, label: e.name, entity: e, entities: [e] }, `${months[0]}-01`, lastDay(months[11]!));
  const actuals = actualBook.rows.filter((r) => { const a = actualBook.accounts.get(r.code)!; return a.type === 'revenue' || a.type === 'expense'; }).map((r) => ({ account: r.code, period: r.period, division: r.division, amount: Book.natural(actualBook.accounts.get(r.code)!, r.dr, r.cr) }));
  return { entityId: e.id, year: q.year, months, lines, actuals };
}

export async function saveBudget(db: Db, ctx: RequestContext, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ entityId: uuid.optional(), lines: z.array(z.object({ account: z.string().regex(/^\d{4}$/), division: division.default('corporate'), period, amount: z.number().int().min(-1e13).max(1e13) })).max(5000) }), body);
  const e = await entityFor(db, b.entityId);
  const accounts = await loadAccounts(db);
  await db.tx(async (tx) => {
    for (const l of b.lines) {
      const a = accounts.get(l.account);
      if (!a || (a.type !== 'revenue' && a.type !== 'expense')) throw new HttpError(400, `Budgets are set for revenue and expense accounts (${l.account}).`);
      if (l.amount === 0) await tx.query('DELETE FROM fin_budgets WHERE entity_id = $1 AND period = $2 AND account_id = $3 AND division = $4', [e.id, l.period, a.id, l.division]);
      else await tx.query(`INSERT INTO fin_budgets (entity_id, period, account_id, division, amount_minor, updated_by) VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (entity_id, period, account_id, division) DO UPDATE SET amount_minor = EXCLUDED.amount_minor, updated_by = EXCLUDED.updated_by, updated_at = now()`, [e.id, l.period, a.id, l.division, l.amount, me]);
    }
  });
  await audit(db, me, 'finance.budget.saved', 'fin_budget', null, { lines: b.lines.length });
}

const growth5 = z.array(z.number().min(-1).max(20)).length(5);
const assumptionsSchema = z.object({
  revenueGrowth: z.partialRecord(division, growth5), costOfSalesShare: z.partialRecord(division, z.number().min(0).max(5)).optional(),
  opexGrowth: growth5, capex: z.array(z.number().int().min(0).max(1e14)).length(5), funding: z.array(z.number().int().min(0).max(1e14)).length(5), depreciationYears: z.number().int().min(1).max(50),
});

export async function listScenarios(db: Queryable, ctx: RequestContext) {
  view(ctx);
  const rows = await scenarios(db);
  return { scenarios: rows, starting: rows.length ? [] : STARTING_SCENARIOS };
}
export async function saveScenario(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), kind: z.enum(['base', 'upside', 'downside', 'custom']).default('custom'), assumptions: assumptionsSchema }), body);
  let target = id;
  try {
    if (id) {
      const r = await db.query(`UPDATE fin_scenarios SET name = $2, kind = $3, assumptions = $4::jsonb, updated_by = $5, updated_at = now() WHERE id = $1 RETURNING id`, [id, b.name, b.kind, JSON.stringify(b.assumptions), me]);
      if (!r.length) throw notFound('There is no such scenario.');
    } else target = (await db.query<{ id: string }>(`INSERT INTO fin_scenarios (name, kind, assumptions, updated_by) VALUES ($1, $2, $3::jsonb, $4) RETURNING id`, [b.name, b.kind, JSON.stringify(b.assumptions), me]))[0]!.id;
  } catch (error) { if (/unique/i.test(String(error))) throw conflict(`A scenario called ${b.name} already exists.`); throw error; }
  await audit(db, me, id ? 'finance.scenario.updated' : 'finance.scenario.created', 'fin_scenario', target, { name: b.name });
  return { id: target };
}

/* ---------- Cap table ---------- */

export async function capTableData(db: Queryable, ctx: RequestContext) {
  requireStaffAny(ctx, ['admin.finance.view', 'admin.finance.investor']);
  const classes = await db.query(`SELECT id, name, par_value_micro::float AS "parMicro", votes_per_share AS votes, liquidation_preference::float AS preference FROM fin_share_classes ORDER BY name`);
  const holders = await db.query(`SELECT id, name, kind, email FROM fin_shareholders ORDER BY name`);
  const rounds = await db.query(`SELECT id, name, to_char(closed_on, 'YYYY-MM-DD') AS "closedOn", instrument, pre_money_minor::float AS "preMoney", use_of_funds AS "useOfFunds" FROM fin_funding_rounds ORDER BY closed_on`);
  const issues = await db.query(`SELECT i.id, s.name AS holder, c.name AS class, i.kind, to_char(i.date, 'YYYY-MM-DD') AS date, i.shares::float AS shares, i.price_micro::float AS "priceMicro", i.consideration_minor::float AS consideration,
      (SELECT name FROM fin_funding_rounds WHERE id = i.round_id) AS round, (SELECT number FROM fin_journals WHERE id = i.journal_id) AS journal, i.note
      FROM fin_share_issues i JOIN fin_shareholders s ON s.id = i.shareholder_id JOIN fin_share_classes c ON c.id = i.class_id ORDER BY i.date, i.created_at`);
  return { classes, holders, rounds, issues };
}

export async function addShareClass(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = approve(ctx);
  const b = parse(z.object({ name: z.string().trim().min(2).max(60), parMicro: z.number().int().min(0).default(0), votes: z.number().int().min(0).max(100).default(1), preference: z.number().min(0).max(10).default(1), entityId: uuid.optional() }), body);
  const e = await entityFor(db, b.entityId);
  const id = (await db.query<{ id: string }>(`INSERT INTO fin_share_classes (entity_id, name, par_value_micro, votes_per_share, liquidation_preference) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [e.id, b.name, b.parMicro, b.votes, b.preference]))[0]!.id;
  await audit(db, me, 'finance.share_class.created', 'fin_share_class', id, b);
  return { id };
}
export async function addShareholder(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = approve(ctx);
  const b = parse(z.object({ name: z.string().trim().min(2).max(120), kind: z.enum(['founder', 'investor', 'employee', 'trust', 'other']).default('investor'), email: z.email().optional() }), body);
  const id = (await db.query<{ id: string }>(`INSERT INTO fin_shareholders (name, kind, email) VALUES ($1, $2, $3) RETURNING id`, [b.name, b.kind, b.email ?? null]))[0]!.id;
  await audit(db, me, 'finance.shareholder.created', 'fin_shareholder', id, { name: b.name, kind: b.kind });
  return { id };
}
export async function addRound(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = approve(ctx);
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), closedOn: date, instrument: z.enum(['equity', 'safe', 'convertible', 'loan', 'grant']).default('equity'), preMoney: cents.optional(),
    useOfFunds: z.partialRecord(z.enum(['people', 'marketing', 'technology', 'operations', 'capex']), cents).default({}), entityId: uuid.optional() }), body);
  const e = await entityFor(db, b.entityId);
  const id = (await db.query<{ id: string }>(`INSERT INTO fin_funding_rounds (entity_id, name, closed_on, instrument, pre_money_minor, use_of_funds, created_by) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7) RETURNING id`,
    [e.id, b.name, b.closedOn, b.instrument, b.preMoney ?? null, JSON.stringify(b.useOfFunds), me]))[0]!.id;
  await audit(db, me, 'finance.round.created', 'fin_funding_round', id, b);
  return { id };
}

/** An issue of shares for cash posts to the bank, share capital (at par) and share premium (the rest). */
export async function addShareIssue(db: Db, ctx: RequestContext, body: unknown) {
  const me = approve(ctx);
  const b = parse(z.object({ shareholderId: uuid, classId: uuid, roundId: uuid.nullable().optional(), kind: z.enum(['issue', 'transfer_in', 'transfer_out', 'buyback', 'option_grant']).default('issue'), date,
    shares: z.number().int().min(1).max(1e12), priceMicro: z.number().int().min(0).default(0), consideration: cents.default(0), bankAccountId: uuid.nullable().optional(), note: z.string().max(300).optional() }), body);
  const cls = (await db.query<{ entity_id: string; par: string; name: string }>('SELECT entity_id, par_value_micro::text AS par, name FROM fin_share_classes WHERE id = $1', [b.classId]))[0];
  if (!cls) throw notFound('There is no such share class.');
  const holder = (await db.query<{ name: string }>('SELECT name FROM fin_shareholders WHERE id = $1', [b.shareholderId]))[0];
  if (!holder) throw notFound('There is no such shareholder.');
  let jid: string | null = null;
  if (b.kind === 'issue' && b.consideration > 0) {
    if (!b.bankAccountId) throw new HttpError(400, 'Choose the bank account the money was paid into.');
    const bank = (await db.query<{ code: string }>('SELECT a.code FROM fin_bank_accounts b JOIN fin_accounts a ON a.id = b.gl_account_id WHERE b.id = $1', [b.bankAccountId]))[0];
    if (!bank) throw notFound('There is no such bank account.');
    const par = Math.min(b.consideration, Math.round(b.shares * Number(cls.par) / 10000));
    try {
      jid = await writeJournal(db, { entityId: cls.entity_id, date: b.date, description: `${b.shares.toLocaleString('en-ZA')} ${cls.name} shares issued to ${holder.name}`, source: 'equity', createdBy: me, approvedBy: me, status: 'posted',
        lines: [{ account: bank.code, debit: b.consideration, counterparty: holder.name }, { account: '3000', credit: par }, { account: '3100', credit: b.consideration - par }] });
    } catch (error) { throw dbRule(error); }
  }
  const id = (await db.query<{ id: string }>(`INSERT INTO fin_share_issues (entity_id, shareholder_id, class_id, round_id, kind, date, shares, price_micro, consideration_minor, journal_id, note, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`, [cls.entity_id, b.shareholderId, b.classId, b.roundId ?? null, b.kind, b.date, b.shares, b.priceMicro, b.consideration, jid, b.note ?? null, me]))[0]!.id;
  await audit(db, me, 'finance.shares.recorded', 'fin_share_issue', id, { kind: b.kind, shares: b.shares, consideration: b.consideration, journal: jid });
  return { id, journalId: jid };
}

/* ---------- Documents (encrypted) ---------- */

const keyOf = (secret: string) => createHash('sha256').update(`quintara-finance-documents|${secret}`).digest();
export function seal(data: Buffer, secret: string): Buffer {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
export function unseal(sealed: Buffer, secret: string): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', keyOf(secret), sealed.subarray(0, 12));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}
const DOC_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/csv', 'text/plain', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel'];

export async function uploadDocument(db: Queryable, ctx: RequestContext, secret: string, body: unknown) {
  const me = post(ctx);
  const b = parse(z.object({ name: z.string().trim().min(1).max(160), mime: z.enum(DOC_TYPES as [string, ...string[]]), data: z.string().min(4).max(14_000_000), journalId: uuid.nullable().optional(), invoiceId: uuid.nullable().optional(),
    category: z.enum(['supporting', 'statement', 'contract', 'tax', 'audit', 'board', 'other']).default('supporting'), entityId: uuid.optional() }), body);
  const raw = Buffer.from(b.data, 'base64');
  if (!raw.length || raw.length > 10 * 1024 * 1024) throw new HttpError(400, 'A document can be up to 10 MB.');
  const e = await entityFor(db, b.entityId);
  const id = (await db.query<{ id: string }>(`INSERT INTO fin_documents (entity_id, name, mime, size_bytes, sha256, sealed, journal_id, invoice_id, category, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [e.id, b.name, b.mime, raw.length, createHash('sha256').update(raw).digest('hex'), seal(raw, secret), b.journalId ?? null, b.invoiceId ?? null, b.category, me]))[0]!.id;
  await audit(db, me, 'finance.document.uploaded', 'fin_document', id, { name: b.name, size: raw.length, category: b.category });
  return { id };
}

export async function listDocuments(db: Queryable, ctx: RequestContext) {
  view(ctx);
  return db.query(`SELECT d.id, d.name, d.mime, d.size_bytes AS size, d.category, d.sha256, to_char(d.created_at, 'YYYY-MM-DD') AS created, (SELECT full_name FROM staff_accounts WHERE user_id = d.uploaded_by) AS "uploadedBy",
      (SELECT number FROM fin_journals WHERE id = d.journal_id) AS journal, (SELECT number FROM fin_invoices WHERE id = d.invoice_id) AS invoice FROM fin_documents d ORDER BY d.created_at DESC LIMIT 500`);
}

export async function downloadDocument(db: Queryable, ctx: RequestContext, secret: string, id: string) {
  const me = view(ctx);
  if (!uuid.safeParse(id).success) throw notFound('There is no such document.');
  const d = (await db.query<{ name: string; mime: string; sealed: Uint8Array; sha256: string }>('SELECT name, mime, sealed, sha256 FROM fin_documents WHERE id = $1', [id]))[0];
  if (!d) throw notFound('There is no such document.');
  const data = unseal(Buffer.from(d.sealed), secret);
  if (createHash('sha256').update(data).digest('hex') !== d.sha256) throw new HttpError(500, 'This document does not match its fingerprint.');
  await audit(db, me, 'finance.document.downloaded', 'fin_document', id, { name: d.name });
  return { name: d.name, mime: d.mime, data };
}

/* ---------- Reports: catalogue, live, saved versions ---------- */

const reportQuery = z.object({ from: date, to: date, entity: z.string().max(40).optional(), compare: z.enum(['none', 'prior_period', 'prior_year']).default('none'), scenario: uuid.optional(), account: z.string().regex(/^\d{4}$/).optional() });

export async function catalogue(db: Queryable, ctx: RequestContext) {
  const a = access(ctx);
  const reports = REPORTS.filter((r) => a.view || r.category === 'investor').map((r) => ({ kind: r.kind, title: r.title, category: r.category, summary: r.summary }));
  const saved = await db.query<{ id: string; kind: string; status: string; version: number; from: string; to: string; entity: string | null; generatedBy: string | null; generatedAt: string; approvedBy: string | null; auditedBy: string | null; sha256: string; note: string | null }>(
    `SELECT r.id, r.kind, r.status, r.version, to_char(r.period_from, 'YYYY-MM-DD') AS "from", to_char(r.period_to, 'YYYY-MM-DD') AS "to", (SELECT code FROM fin_entities WHERE id = r.entity_id) AS entity,
       (SELECT full_name FROM staff_accounts WHERE user_id = r.generated_by) AS "generatedBy", to_char(r.generated_at, 'YYYY-MM-DD HH24:MI') AS "generatedAt",
       (SELECT full_name FROM staff_accounts WHERE user_id = r.approved_by) AS "approvedBy", (SELECT full_name FROM staff_accounts WHERE user_id = r.audited_by) AS "auditedBy", r.sha256, r.note
     FROM fin_reports r ORDER BY r.generated_at DESC LIMIT 500`);
  const investorKinds = new Set(REPORTS.filter((r) => r.category === 'investor').map((r) => r.kind));
  return {
    access: a, categories: Object.entries(CATEGORIES).filter(([k]) => a.view || k === 'investor').map(([key, label]) => ({ key, label })), reports,
    saved: saved.filter((s) => a.view || (investorKinds.has(s.kind) && ['approved', 'audited'].includes(s.status))),
  };
}

export async function liveReport(db: Db, ctx: RequestContext, kind: string, query: unknown): Promise<Report> {
  view(ctx);
  const q = parse(reportQuery, query);
  await ensureSynced(db);
  const scope = await resolveScope(db, q.entity);
  return buildReport(db, scope, kind, { from: q.from, to: q.to, compare: q.compare, scenario: q.scenario ?? null, account: q.account ?? null });
}

export async function saveSnapshot(db: Db, ctx: RequestContext, kind: string, body: unknown) {
  const me = post(ctx);
  const q = parse(reportQuery.extend({ note: z.string().max(300).optional() }), body);
  await ensureSynced(db, true);
  const scope = await resolveScope(db, q.entity);
  const report = await buildReport(db, scope, kind, { from: q.from, to: q.to, compare: q.compare, scenario: q.scenario ?? null, account: q.account ?? null });
  const sha = hashReport(report);
  const id = await db.tx(async (tx) => {
    const version = Number((await tx.query<{ n: string }>(`SELECT COALESCE(max(version), 0)::text AS n FROM fin_reports WHERE kind = $1 AND entity_id IS NOT DISTINCT FROM $2::uuid AND period_from = $3 AND period_to = $4`, [kind, scope.entityId, q.from, q.to]))[0]!.n) + 1;
    await tx.query(`UPDATE fin_reports SET status = 'superseded' WHERE kind = $1 AND entity_id IS NOT DISTINCT FROM $2::uuid AND period_from = $3 AND period_to = $4 AND status IN ('provisional', 'reconciled')`, [kind, scope.entityId, q.from, q.to]);
    return (await tx.query<{ id: string }>(`INSERT INTO fin_reports (kind, entity_id, period_from, period_to, version, status, data, sha256, generated_by, note) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10) RETURNING id`,
      [kind, scope.entityId, q.from, q.to, version, report.basis, JSON.stringify(report), sha, me, q.note ?? null]))[0]!.id;
  });
  await audit(db, me, 'finance.report.saved', 'fin_report', id, { kind, from: q.from, to: q.to, basis: report.basis, sha256: sha });
  return { id, basis: report.basis, sha256: sha };
}

export async function snapshot(db: Queryable, ctx: RequestContext, id: string): Promise<Report & { id: string; status: string; version: number; sha256: string }> {
  const a = access(ctx);
  if (!uuid.safeParse(id).success) throw notFound('There is no such report.');
  const r = (await db.query<{ data: Report; status: string; version: number; sha256: string; kind: string }>('SELECT data, status, version, sha256, kind FROM fin_reports WHERE id = $1', [id]))[0];
  if (!r) throw notFound('There is no such report.');
  if (!a.view && !(REPORTS.find((x) => x.kind === r.kind)?.category === 'investor' && ['approved', 'audited'].includes(r.status))) throw forbidden('Investors see investor reports once they are approved.');
  const basis = (['approved', 'audited'].includes(r.status) ? r.status : r.data.basis) as Report['basis'];
  return { ...r.data, basis, id, status: r.status, version: r.version, sha256: r.sha256 };
}

export async function signReport(db: Db, ctx: RequestContext, id: string, action: 'approve' | 'audit', body: unknown) {
  const me = action === 'approve' ? approve(ctx) : requireStaff(ctx, 'admin.finance.audit');
  const b = parse(z.object({ note: z.string().max(300).optional() }), body);
  const r = (await db.query<{ status: string; generated_by: string | null; approved_by: string | null }>('SELECT status, generated_by, approved_by FROM fin_reports WHERE id = $1', [id]))[0];
  if (!r) throw notFound('There is no such report.');
  if (action === 'approve') {
    if (!['provisional', 'reconciled'].includes(r.status)) throw conflict('Only a report awaiting approval can be approved.');
    if (r.generated_by === me) throw forbidden('Someone other than the person who saved a report must approve it.');
    await db.query(`UPDATE fin_reports SET status = 'approved', approved_by = $2, approved_at = now(), note = COALESCE($3, note) WHERE id = $1`, [id, me, b.note ?? null]);
  } else {
    if (r.status !== 'approved') throw conflict('Only an approved report can be signed off as audited.');
    await db.query(`UPDATE fin_reports SET status = 'audited', audited_by = $2, audited_at = now(), note = COALESCE($3, note) WHERE id = $1`, [id, me, b.note ?? null]);
  }
  await audit(db, me, action === 'approve' ? 'finance.report.approved' : 'finance.report.audited', 'fin_report', id, b);
}

export async function chain(db: Queryable, ctx: RequestContext) {
  const me = view(ctx);
  const result = await verifyChain(db);
  await audit(db, me, 'finance.chain.verified', 'finance', null, result);
  return result;
}

/* ---------- Packs ---------- */

export function packRange(query: unknown) {
  return parse(z.object({ from: date, to: date, entity: z.string().max(40).optional(), category: z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]]).optional(), compare: z.enum(['none', 'prior_period', 'prior_year']).default('prior_period') }), query);
}

export async function reportsFor(db: Db, ctx: RequestContext, query: unknown): Promise<{ folder: string; reports: Report[] }[]> {
  view(ctx);
  const q = packRange(query);
  await ensureSynced(db, true);
  const scope = await resolveScope(db, q.entity);
  const cats = q.category ? [q.category] : (Object.keys(CATEGORIES) as Category[]);
  const groups: { folder: string; reports: Report[] }[] = [];
  for (const [i, c] of cats.entries()) {
    const reports: Report[] = [];
    for (const def of REPORTS.filter((r) => r.category === c)) {
      const p: Params = { from: q.from, to: q.to, compare: ['income_statement', 'balance_sheet', 'cash_flow', 'revenue_analysis', 'expense_analysis'].includes(def.kind) ? q.compare : 'none' };
      reports.push(await buildReport(db, scope, def.kind, p));
    }
    groups.push({ folder: `${String(i + 1).padStart(2, '0')} ${CATEGORIES[c]}`, reports });
  }
  return groups;
}

export { DIVISION_LABELS, can };
