/**
 * The workforce around the Operations Team: payroll with South African statutory deductions, leave and attendance,
 * onboarding and offboarding, appraisals, and each employee's own workspace.
 *
 * Who sees what:
 * - Payroll is for those who prepare it (admin.payroll.prepare) and authorise it (admin.payroll.authorise). The person
 *   who prepares a payroll never authorises it, and a payroll is authorised only on a tax table someone has confirmed.
 *   Authorising records the run and its journal in the Finance Centre; salaries are paid only after that.
 * - A line manager sees and decides on their direct reports' leave, attendance and appraisals; HR sees everyone.
 * - Everyone sees their own record, payslips, leave, appraisals and onboarding in "My workspace", and nothing else.
 */
import { LEAVE_KINDS, monthlyPay, OFFBOARDING_STEPS, ONBOARDING_STEPS, staffCan, staffingBudget, OPS_POSITIONS } from '@quintara/domain';
import type { PayslipFigures, TaxTable } from '@quintara/domain';
import { z } from 'zod';
import { audit, requireAnyStaff, requireStaff, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable } from './db.ts';
import { conflict, forbidden, HttpError, notFound, validation } from './errors.ts';
import { recordPayrollRun } from './finance/service.ts';

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw validation(r.error.issues);
  return r.data;
}
const uuid = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.');
const idOk = (id: string, what: string) => { if (!uuid.safeParse(id).success) throw notFound(`There is no such ${what}.`); };
const can = (ctx: RequestContext, p: Parameters<typeof staffCan>[1]) => staffCan(ctx.staffRoles, p);
const payrollView = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.payroll.prepare', 'admin.payroll.authorise']);

/** The current user's employee record, if they have one. */
async function myEmployee(db: Queryable, userId: string) {
  return (await db.query<{ id: string; manager_id: string | null; full_name: string }>(`SELECT id, manager_id, full_name FROM hr_employees WHERE user_id = $1 AND status <> 'terminated'`, [userId]))[0] ?? null;
}
/** HR, or the employee's line manager. Never someone deciding on themselves. */
async function managerOrHr(db: Queryable, ctx: RequestContext, employeeId: string, allowSelf = false) {
  const me = requireAnyStaff(ctx);
  const target = (await db.query<{ id: string; manager_id: string | null; user_id: string | null }>(`SELECT id, manager_id, user_id FROM hr_employees WHERE id = $1`, [employeeId]))[0];
  if (!target) throw notFound('There is no such employee.');
  if (target.user_id === me && !allowSelf) throw forbidden('This is for your manager or HR to decide.');
  if (can(ctx, 'admin.hr.manage')) return { me, target };
  const mine = await myEmployee(db, me);
  if (mine && target.manager_id === mine.id) return { me, target };
  if (allowSelf && target.user_id === me) return { me, target };
  throw forbidden('This is for the employee\'s line manager or HR.');
}

/* ---------- Tax tables ---------- */

type TaxRow = { year_label: string; starts_on: string; ends_on: string; brackets: TaxTable['brackets']; rebates: TaxTable['rebates']; uif_rate_pct: string; uif_ceiling_monthly_minor: string; sdl_rate_pct: string; sdl_threshold_annual_minor: string; coida_rate_pct: string; verified: boolean; verified_at: string | null; note: string; by: string | null };
const TAX_SELECT = `SELECT t.year_label, to_char(t.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(t.ends_on, 'YYYY-MM-DD') AS ends_on, t.brackets, t.rebates, t.uif_rate_pct::text, t.uif_ceiling_monthly_minor::text,
  t.sdl_rate_pct::text, t.sdl_threshold_annual_minor::text, t.coida_rate_pct::text, t.verified, to_char(t.verified_at, 'YYYY-MM-DD') AS verified_at, t.note, (SELECT full_name FROM staff_accounts WHERE user_id = t.verified_by) AS by FROM hr_tax_years t`;
const asTable = (r: TaxRow): TaxTable => ({
  brackets: typeof r.brackets === 'string' ? JSON.parse(r.brackets) : r.brackets, rebates: typeof r.rebates === 'string' ? JSON.parse(r.rebates) : r.rebates,
  uifRatePct: Number(r.uif_rate_pct), uifCeilingMonthlyMinor: Number(r.uif_ceiling_monthly_minor), sdlRatePct: Number(r.sdl_rate_pct), sdlThresholdAnnualMinor: Number(r.sdl_threshold_annual_minor), coidaRatePct: Number(r.coida_rate_pct),
});
const shapeTax = (r: TaxRow) => ({ yearLabel: r.year_label, startsOn: r.starts_on, endsOn: r.ends_on, table: asTable(r), verified: r.verified, verifiedAt: r.verified_at, verifiedBy: r.by, note: r.note });

async function taxYearFor(db: Queryable, day: string) {
  const r = (await db.query<TaxRow>(`${TAX_SELECT} WHERE $1::date BETWEEN t.starts_on AND t.ends_on`, [day]))[0];
  if (!r) throw new HttpError(400, `There is no tax table for ${day}. Add the year's SARS tables first.`);
  return r;
}
async function latestTaxYear(db: Queryable) {
  return (await db.query<TaxRow>(`${TAX_SELECT} ORDER BY t.starts_on DESC LIMIT 1`))[0] ?? null;
}

export async function listTaxYears(db: Queryable, ctx: RequestContext) {
  payrollView(ctx);
  return (await db.query<TaxRow>(`${TAX_SELECT} ORDER BY t.starts_on DESC`)).map(shapeTax);
}

const bracketSchema = z.object({ upTo: z.number().positive().nullable(), base: z.number().min(0), rate: z.number().min(0).max(100) });
export async function saveTaxYear(db: Queryable, ctx: RequestContext, label: string, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.payroll.prepare', 'admin.payroll.authorise']);
  if (!/^\d{4}\/\d{2}$/.test(label)) throw notFound('Use a tax year like 2027/28.');
  const b = parse(z.object({
    startsOn: date, endsOn: date, brackets: z.array(bracketSchema).min(1).max(12), rebates: z.object({ primary: z.number().min(0), secondary: z.number().min(0), tertiary: z.number().min(0) }),
    uifRatePct: z.number().min(0).max(5).default(1), uifCeilingMonthlyMinor: z.number().int().min(0).default(1_771_200), sdlRatePct: z.number().min(0).max(5).default(1),
    sdlThresholdAnnualMinor: z.number().int().min(0).default(50_000_000), coidaRatePct: z.number().min(0).max(10).default(0), note: z.string().trim().max(500).default(''),
  }), body);
  if (b.brackets.at(-1)!.upTo !== null) throw new HttpError(400, 'The last bracket has no upper limit.');
  // Any change makes the table unconfirmed again.
  await db.query(`INSERT INTO hr_tax_years (year_label, starts_on, ends_on, brackets, rebates, uif_rate_pct, uif_ceiling_monthly_minor, sdl_rate_pct, sdl_threshold_annual_minor, coida_rate_pct, note, verified, verified_by, verified_at)
    VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10, $11, false, NULL, NULL)
    ON CONFLICT (year_label) DO UPDATE SET starts_on = EXCLUDED.starts_on, ends_on = EXCLUDED.ends_on, brackets = EXCLUDED.brackets, rebates = EXCLUDED.rebates, uif_rate_pct = EXCLUDED.uif_rate_pct,
      uif_ceiling_monthly_minor = EXCLUDED.uif_ceiling_monthly_minor, sdl_rate_pct = EXCLUDED.sdl_rate_pct, sdl_threshold_annual_minor = EXCLUDED.sdl_threshold_annual_minor, coida_rate_pct = EXCLUDED.coida_rate_pct,
      note = EXCLUDED.note, verified = false, verified_by = NULL, verified_at = NULL`,
  [label, b.startsOn, b.endsOn, JSON.stringify(b.brackets), JSON.stringify(b.rebates), b.uifRatePct, b.uifCeilingMonthlyMinor, b.sdlRatePct, b.sdlThresholdAnnualMinor, b.coidaRatePct, b.note]);
  await audit(db, me, 'payroll.tax_year.saved', 'hr_tax_year', null, { label });
}

/** Confirming a year's tables against SARS: an authoriser's job. */
export async function verifyTaxYear(db: Queryable, ctx: RequestContext, label: string) {
  const me = requireStaff(ctx, 'admin.payroll.authorise');
  const r = await db.query(`UPDATE hr_tax_years SET verified = true, verified_by = $2, verified_at = now() WHERE year_label = $1 RETURNING year_label`, [label, me]);
  if (!r.length) throw notFound('There is no such tax year.');
  await audit(db, me, 'payroll.tax_year.verified', 'hr_tax_year', null, { label });
}

/* ---------- Payroll batches ---------- */

const periodRe = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthEnd = (period: string) => { const [y, m] = period.split('-').map(Number); return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10); };
const monthStart = (period: string) => `${period}-01`;

/** The monthly salary in force at the end of the period, in cents. */
function monthlyFrom(amount: number, period: string, hoursPerWeek: number) {
  if (period === 'year') return Math.round(amount / 12);
  if (period === 'hour') return Math.round((amount * hoursPerWeek * 52) / 12);
  return amount;
}

async function computeSlips(db: Queryable, period: string, table: TaxTable, yearStart: string) {
  const end = monthEnd(period), start = monthStart(period);
  const people = await db.query<{ id: string; title: string; department: string; amount: string; per: string; hours: number }>(`
    SELECT e.id, e.title, e.department, s.amount_minor::text AS amount, s.period AS per, e.hours_per_week AS hours
    FROM hr_employees e
    JOIN LATERAL (SELECT amount_minor, period FROM hr_salaries WHERE employee_id = e.id AND effective_from <= $1 ORDER BY effective_from DESC, created_at DESC LIMIT 1) s ON true
    WHERE e.start_date <= $1 AND (e.terminated_on IS NULL OR e.terminated_on >= $2) AND e.employment_type <> 'contractor'
    ORDER BY e.department, e.full_name`, [end, start]);
  const base = people.map((p) => ({ ...p, monthly: monthlyFrom(Number(p.amount), p.per, p.hours) }));
  // SDL is due when the employer's annual payroll is above the threshold.
  const sdlLiable = base.reduce((s, p) => s + p.monthly * 12, 0) > table.sdlThresholdAnnualMinor;
  const slips = [];
  for (const p of base) {
    // Commission on qualifying revenue actually received, not yet paid through payroll, under an approved plan.
    const commission = Number((await db.query<{ c: string }>(`SELECT coalesce(sum(r.commission_minor), 0)::text AS c FROM com_revenue r JOIN com_commission_plans cp ON cp.id = r.plan_id
      WHERE cp.employee_id = $1 AND cp.status = 'approved' AND r.payslip_id IS NULL AND r.qualifying AND r.received_on <= $2`, [p.id, end]))[0]!.c);
    const figures = monthlyPay(p.monthly + commission, table, { sdlLiable });
    const ytd = (await db.query<{ g: string; t: string }>(`SELECT coalesce(sum(ps.gross_minor), 0)::text AS g, coalesce(sum(ps.paye_minor), 0)::text AS t FROM hr_payslips ps JOIN hr_payroll_batches b ON b.id = ps.batch_id
      WHERE ps.employee_id = $1 AND b.status IN ('authorised', 'paid') AND b.period < $2 AND b.pay_date >= $3`, [p.id, period, yearStart]))[0]!;
    slips.push({ employeeId: p.id, title: p.title, department: p.department, commission, figures, ytdGross: Number(ytd.g) + figures.grossMinor, ytdPaye: Number(ytd.t) + figures.payeMinor });
  }
  return slips;
}

async function writeSlips(db: Queryable, batchId: string, period: string, table: TaxTable, yearStart: string) {
  await db.query('DELETE FROM hr_payslips WHERE batch_id = $1', [batchId]);
  const slips = await computeSlips(db, period, table, yearStart);
  const t: PayslipFigures & { commission: number } = { grossMinor: 0, payeMinor: 0, uifEmployeeMinor: 0, uifEmployerMinor: 0, sdlMinor: 0, coidaMinor: 0, otherDeductionsMinor: 0, netMinor: 0, employerCostMinor: 0, commission: 0 };
  for (const s of slips) {
    const f = s.figures;
    await db.query(`INSERT INTO hr_payslips (batch_id, employee_id, department, title, gross_minor, paye_minor, uif_employee_minor, uif_employer_minor, sdl_minor, coida_minor, other_deductions_minor, net_minor, employer_cost_minor, ytd_gross_minor, ytd_paye_minor, commission_minor)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [batchId, s.employeeId, s.department, s.title, f.grossMinor, f.payeMinor, f.uifEmployeeMinor, f.uifEmployerMinor, f.sdlMinor, f.coidaMinor, f.otherDeductionsMinor, f.netMinor, f.employerCostMinor, s.ytdGross, s.ytdPaye, s.commission]);
    for (const k of Object.keys(f) as (keyof PayslipFigures)[]) t[k] += f[k];
    t.commission += s.commission;
  }
  await db.query(`UPDATE hr_payroll_batches SET headcount = $2, gross_minor = $3, paye_minor = $4, uif_employee_minor = $5, uif_employer_minor = $6, sdl_minor = $7, coida_minor = $8, other_deductions_minor = $9,
    net_minor = $10, employer_cost_minor = $11, commission_minor = $12 WHERE id = $1`,
  [batchId, slips.length, t.grossMinor, t.payeMinor, t.uifEmployeeMinor, t.uifEmployerMinor, t.sdlMinor, t.coidaMinor, t.otherDeductionsMinor, t.netMinor, t.employerCostMinor, t.commission]);
  return slips.length;
}

const BATCH_SELECT = `SELECT b.id, b.period, to_char(b.pay_date, 'YYYY-MM-DD') AS "payDate", b.tax_year AS "taxYear", b.status, b.headcount, b.gross_minor::float AS gross, b.paye_minor::float AS paye,
  b.uif_employee_minor::float AS "uifEmployee", b.uif_employer_minor::float AS "uifEmployer", b.sdl_minor::float AS sdl, b.coida_minor::float AS coida, b.other_deductions_minor::float AS other,
  b.net_minor::float AS net, b.employer_cost_minor::float AS "employerCost", b.commission_minor::float AS commission, b.note,
  (SELECT full_name FROM staff_accounts WHERE user_id = b.prepared_by) AS "preparedBy", b.prepared_by AS "preparedById", to_char(b.submitted_at, 'YYYY-MM-DD HH24:MI') AS "submittedAt",
  (SELECT full_name FROM staff_accounts WHERE user_id = b.authorised_by) AS "authorisedBy", to_char(b.authorised_at, 'YYYY-MM-DD HH24:MI') AS "authorisedAt", to_char(b.paid_at, 'YYYY-MM-DD') AS "paidAt",
  b.fin_payroll_run_id AS "financeRunId" FROM hr_payroll_batches b`;

export async function listBatches(db: Queryable, ctx: RequestContext) {
  payrollView(ctx);
  return db.query(`${BATCH_SELECT} ORDER BY b.period DESC LIMIT 36`);
}

export async function getBatch(db: Queryable, ctx: RequestContext, id: string) {
  payrollView(ctx);
  idOk(id, 'payroll');
  const batch = (await db.query(`${BATCH_SELECT} WHERE b.id = $1`, [id]))[0];
  if (!batch) throw notFound('There is no such payroll.');
  const slips = await db.query(`SELECT ps.id, ps.number, ps.employee_id AS "employeeId", e.full_name AS name, e.employee_number AS "employeeNumber", ps.department, ps.title, ps.gross_minor::float AS gross, ps.commission_minor::float AS commission,
      ps.paye_minor::float AS paye, ps.uif_employee_minor::float AS "uifEmployee", ps.uif_employer_minor::float AS "uifEmployer", ps.sdl_minor::float AS sdl, ps.other_deductions_minor::float AS other,
      ps.net_minor::float AS net, ps.employer_cost_minor::float AS "employerCost" FROM hr_payslips ps JOIN hr_employees e ON e.id = ps.employee_id WHERE ps.batch_id = $1 ORDER BY ps.department, e.full_name`, [id]);
  const byDepartment = await db.query(`SELECT department, count(*)::int AS headcount, sum(gross_minor)::float AS gross, sum(employer_cost_minor)::float AS "employerCost" FROM hr_payslips WHERE batch_id = $1 GROUP BY 1 ORDER BY 1`, [id]);
  return { ...batch, slips, byDepartment };
}

export async function createBatch(db: Db, ctx: RequestContext, body: unknown) {
  const me = requireStaff(ctx, 'admin.payroll.prepare');
  const b = parse(z.object({ period: z.string().regex(periodRe, 'Use a month as YYYY-MM.'), payDate: date, note: z.string().trim().max(300).default('') }), body);
  const tax = await taxYearFor(db, monthEnd(b.period));
  const id = await db.tx(async (tx) => {
    let id: string;
    try {
      id = (await tx.query<{ id: string }>(`INSERT INTO hr_payroll_batches (period, pay_date, tax_year, prepared_by, note) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [b.period, b.payDate, tax.year_label, me, b.note]))[0]!.id;
    } catch (error) { if (/unique|duplicate/i.test(String(error))) throw conflict(`There is already a payroll for ${b.period}.`); throw error; }
    const n = await writeSlips(tx, id, b.period, asTable(tax), tax.starts_on);
    if (!n) throw new HttpError(400, 'Nobody is on the payroll for that month: add employees with a salary first.');
    return id;
  });
  await audit(db, me, 'payroll.prepared', 'hr_payroll_batch', id, { period: b.period });
  return { id };
}

async function batchRow(db: Queryable, id: string) {
  idOk(id, 'payroll');
  const r = (await db.query<{ id: string; period: string; status: string; prepared_by: string | null; tax_year: string; pay_date: string; headcount: number; gross: string; paye: string; uife: string; uifr: string; sdl: string; other: string }>(`
    SELECT id, period, status, prepared_by, tax_year, to_char(pay_date, 'YYYY-MM-DD') AS pay_date, headcount, gross_minor::text AS gross, paye_minor::text AS paye, uif_employee_minor::text AS uife,
      uif_employer_minor::text AS uifr, sdl_minor::text AS sdl, other_deductions_minor::text AS other FROM hr_payroll_batches WHERE id = $1`, [id]))[0];
  if (!r) throw notFound('There is no such payroll.');
  return r;
}

/** Recalculates a draft from the current salaries (after a correction). */
export async function recalculateBatch(db: Db, ctx: RequestContext, id: string) {
  const me = requireStaff(ctx, 'admin.payroll.prepare');
  const b = await batchRow(db, id);
  if (b.status !== 'draft') throw conflict('Only a draft can be recalculated: return it to draft first.');
  const tax = await taxYearFor(db, monthEnd(b.period));
  await db.tx((tx) => writeSlips(tx, id, b.period, asTable(tax), tax.starts_on));
  await db.query('UPDATE hr_payroll_batches SET prepared_by = $2 WHERE id = $1', [id, me]);
  await audit(db, me, 'payroll.recalculated', 'hr_payroll_batch', id, { period: b.period });
}

export async function submitBatch(db: Queryable, ctx: RequestContext, id: string) {
  const me = requireStaff(ctx, 'admin.payroll.prepare');
  const r = await db.query(`UPDATE hr_payroll_batches SET status = 'submitted', submitted_at = now() WHERE id = $1 AND status = 'draft' RETURNING id`, [id]);
  if (!r.length) throw conflict('Only a draft can be submitted for authorisation.');
  await audit(db, me, 'payroll.submitted', 'hr_payroll_batch', id, null);
}

export async function returnBatch(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.payroll.authorise', 'admin.payroll.prepare']);
  const b = parse(z.object({ reason: z.string().trim().min(3).max(300) }), body);
  const r = await db.query(`UPDATE hr_payroll_batches SET status = 'draft', submitted_at = NULL, note = $2 WHERE id = $1 AND status = 'submitted' RETURNING id`, [id, `Returned: ${b.reason}`]);
  if (!r.length) throw conflict('Only a submitted payroll can be returned.');
  await audit(db, me, 'payroll.returned', 'hr_payroll_batch', id, b);
}

/**
 * Authorising: a second person, on a confirmed tax table. Records the run and its journal in the Finance Centre and
 * links commission paid. After this the salaries may be paid.
 */
export async function authoriseBatch(db: Db, ctx: RequestContext, id: string) {
  const me = requireStaff(ctx, 'admin.payroll.authorise');
  const b = await batchRow(db, id);
  if (b.status !== 'submitted') throw conflict('Only a submitted payroll can be authorised.');
  if (b.prepared_by === me) throw forbidden('The person who prepared a payroll cannot authorise it.');
  const tax = (await db.query<{ verified: boolean }>('SELECT verified FROM hr_tax_years WHERE year_label = $1', [b.tax_year]))[0];
  if (!tax?.verified) throw conflict(`The ${b.tax_year} tax tables have not been confirmed against SARS. Confirm them first.`);
  // Claim the batch first, so two authorisers cannot both record it; the finance run is unique per month as well.
  const claimed = await db.query(`UPDATE hr_payroll_batches SET status = 'authorised', authorised_by = $2, authorised_at = now() WHERE id = $1 AND status = 'submitted' RETURNING id`, [id, me]);
  if (!claimed.length) throw conflict('This payroll has just been authorised by someone else.');
  let run: { id: string };
  try {
    run = await recordPayrollRun(db, me, { period: b.period, payDate: b.pay_date, headcount: b.headcount, gross: Number(b.gross), paye: Number(b.paye), uifEmployee: Number(b.uife), uifEmployer: Number(b.uifr),
      sdl: Number(b.sdl), other: Number(b.other), division: 'corporate', note: `Payroll ${b.period} (${b.headcount} people), authorised in Admin & HR` });
  } catch (error) {
    await db.query(`UPDATE hr_payroll_batches SET status = 'submitted', authorised_by = NULL, authorised_at = NULL WHERE id = $1`, [id]);
    throw error;
  }
  await db.query('UPDATE hr_payroll_batches SET fin_payroll_run_id = $2 WHERE id = $1', [id, run.id]);
  // Commission now paid: each revenue line is linked to the payslip that paid it.
  await db.query(`UPDATE com_revenue r SET payslip_id = ps.id FROM hr_payslips ps JOIN com_commission_plans cp ON cp.employee_id = ps.employee_id
    WHERE ps.batch_id = $1 AND ps.commission_minor > 0 AND r.plan_id = cp.id AND cp.status = 'approved' AND r.payslip_id IS NULL AND r.qualifying AND r.received_on <= $2`, [id, monthEnd(b.period)]);
  await audit(db, me, 'payroll.authorised', 'hr_payroll_batch', id, { period: b.period, gross: Number(b.gross) });
}

export async function markBatchPaid(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.payroll.authorise', 'admin.finance.approve']);
  const b = parse(z.object({ paidOn: date }), body);
  const r = await db.query(`UPDATE hr_payroll_batches SET status = 'paid', paid_at = $2 WHERE id = $1 AND status = 'authorised' RETURNING id`, [id, b.paidOn]);
  if (!r.length) throw conflict('Only an authorised payroll can be marked as paid.');
  await audit(db, me, 'payroll.paid', 'hr_payroll_batch', id, b);
}

export async function cancelBatch(db: Queryable, ctx: RequestContext, id: string) {
  const me = requireStaffAny(ctx, ['admin.payroll.prepare', 'admin.payroll.authorise']);
  const r = await db.query(`DELETE FROM hr_payroll_batches WHERE id = $1 AND status IN ('draft', 'submitted') RETURNING id`, [id]);
  if (!r.length) throw conflict('An authorised payroll is in the books: it cannot be cancelled here.');
  await audit(db, me, 'payroll.cancelled', 'hr_payroll_batch', id, null);
}

/** The payroll budget: the team's planned cost at the current tables, against what has been paid this tax year. */
export async function payrollBudget(db: Queryable, ctx: RequestContext) {
  requireStaffAny(ctx, ['admin.payroll.prepare', 'admin.payroll.authorise', 'admin.finance.view']);
  const tax = await latestTaxYear(db);
  if (!tax) return null;
  const plan = staffingBudget(asTable(tax));
  const actual = (await db.query<{ gross: string; cost: string; n: string }>(`SELECT coalesce(sum(gross_minor), 0)::text AS gross, coalesce(sum(employer_cost_minor), 0)::text AS cost, count(*)::text AS n
    FROM hr_payroll_batches WHERE status IN ('authorised', 'paid') AND pay_date BETWEEN $1 AND $2`, [tax.starts_on, tax.ends_on]))[0]!;
  const byDepartment = await db.query(`SELECT ps.department, sum(ps.gross_minor)::float AS gross, sum(ps.employer_cost_minor)::float AS "employerCost" FROM hr_payslips ps JOIN hr_payroll_batches b ON b.id = ps.batch_id
    WHERE b.status IN ('authorised', 'paid') AND b.pay_date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 1`, [tax.starts_on, tax.ends_on]);
  return {
    taxYear: tax.year_label, verified: tax.verified, positions: OPS_POSITIONS.map((p) => ({ key: p.key, title: p.title, department: p.department, monthlyGross: p.monthlyGrossMinor })),
    plan, actual: { gross: Number(actual.gross), employerCost: Number(actual.cost), months: Number(actual.n) }, byDepartment,
  };
}

/** A payslip: for those who run payroll, and for the employee it belongs to. */
export async function payslipData(db: Queryable, ctx: RequestContext, id: string) {
  const me = requireAnyStaff(ctx);
  idOk(id, 'payslip');
  const r = (await db.query<Record<string, string | number | null>>(`SELECT ps.*, ps.gross_minor::float AS gross, ps.commission_minor::float AS commission, ps.paye_minor::float AS paye, ps.uif_employee_minor::float AS uife,
      ps.uif_employer_minor::float AS uifr, ps.sdl_minor::float AS sdl, ps.coida_minor::float AS coida, ps.other_deductions_minor::float AS other, ps.net_minor::float AS net, ps.employer_cost_minor::float AS cost,
      ps.ytd_gross_minor::float AS ytdg, ps.ytd_paye_minor::float AS ytdp, b.period, to_char(b.pay_date, 'YYYY-MM-DD') AS pay_date, b.tax_year, b.status AS batch_status,
      e.full_name, e.employee_number, e.user_id, to_char(e.start_date, 'YYYY-MM-DD') AS start_date
    FROM hr_payslips ps JOIN hr_payroll_batches b ON b.id = ps.batch_id JOIN hr_employees e ON e.id = ps.employee_id WHERE ps.id = $1`, [id]))[0];
  if (!r) throw notFound('There is no such payslip.');
  const own = r.user_id === me;
  if (!own && !staffCan(ctx.staffRoles, 'admin.payroll.prepare') && !staffCan(ctx.staffRoles, 'admin.payroll.authorise')) throw notFound('There is no such payslip.');
  if (own && !['authorised', 'paid'].includes(String(r.batch_status))) throw notFound('There is no such payslip.');
  const company = (await db.query<{ legal_name: string }>(`SELECT coalesce(legal_name, name) AS legal_name FROM fin_entities ORDER BY code LIMIT 1`))[0]?.legal_name ?? 'Quintara';
  await audit(db, me, 'payroll.payslip.viewed', 'hr_payslip', id, { own });
  return { ...r, company };
}

/* ---------- Leave and attendance ---------- */

const leaveSchema = z.object({ employeeId: uuid.optional(), kind: z.enum(LEAVE_KINDS), startsOn: date, endsOn: date, days: z.number().min(0.5).max(120), reason: z.string().trim().max(500).default('') });

export async function leaveBalance(db: Queryable, employeeId: string, year = new Date().getUTCFullYear()) {
  const r = (await db.query<{ entitled: number; taken: string; pending: string }>(`SELECT e.leave_days AS entitled,
      coalesce((SELECT sum(days) FROM hr_leave_requests WHERE employee_id = e.id AND kind = 'annual' AND status = 'approved' AND extract(year FROM starts_on) = $2), 0)::text AS taken,
      coalesce((SELECT sum(days) FROM hr_leave_requests WHERE employee_id = e.id AND kind = 'annual' AND status = 'pending' AND extract(year FROM starts_on) = $2), 0)::text AS pending
    FROM hr_employees e WHERE e.id = $1`, [employeeId, year]))[0];
  if (!r) return null;
  return { entitled: r.entitled, taken: Number(r.taken), pending: Number(r.pending), remaining: r.entitled - Number(r.taken) };
}

export async function requestLeave(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = requireAnyStaff(ctx);
  const b = parse(leaveSchema, body);
  if (b.endsOn < b.startsOn) throw new HttpError(400, 'The leave ends before it starts.');
  let employeeId = b.employeeId;
  if (!employeeId || !can(ctx, 'admin.hr.manage')) {
    const mine = await myEmployee(db, me);
    if (!mine) throw forbidden('Your console account is not linked to an employee record. Ask HR.');
    if (employeeId && employeeId !== mine.id) throw forbidden('You can request leave only for yourself.');
    employeeId = mine.id;
  }
  if (b.kind === 'annual') {
    const bal = await leaveBalance(db, employeeId, Number(b.startsOn.slice(0, 4)));
    if (bal && b.days > bal.remaining - bal.pending) throw new HttpError(400, `That is more annual leave than is left (${bal.remaining - bal.pending} days).`);
  }
  const id = (await db.query<{ id: string }>(`INSERT INTO hr_leave_requests (employee_id, kind, starts_on, ends_on, days, reason) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [employeeId, b.kind, b.startsOn, b.endsOn, b.days, b.reason]))[0]!.id;
  await audit(db, me, 'hr.leave.requested', 'hr_leave_request', id, { kind: b.kind, days: b.days });
  return { id };
}

export async function decideLeave(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  idOk(id, 'leave request');
  const b = parse(z.object({ decision: z.enum(['approved', 'declined']), note: z.string().trim().max(300).default('') }), body);
  const req = (await db.query<{ employee_id: string; status: string; kind: string; starts_on: string; ends_on: string }>(`SELECT employee_id, status, kind, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on FROM hr_leave_requests WHERE id = $1`, [id]))[0];
  if (!req) throw notFound('There is no such leave request.');
  const { me } = await managerOrHr(db, ctx, req.employee_id);
  if (req.status !== 'pending') throw conflict('That request has already been decided.');
  await db.query(`UPDATE hr_leave_requests SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1`, [id, b.decision, me, b.note]);
  if (b.decision === 'approved') {
    // The attendance register shows the leave.
    await db.query(`INSERT INTO hr_attendance (employee_id, day, status, recorded_by)
      SELECT $1, d::date, CASE WHEN $4 = 'sick' THEN 'sick' ELSE 'leave' END, $5 FROM generate_series($2::date, $3::date, interval '1 day') d WHERE extract(isodow FROM d) < 6
      ON CONFLICT (employee_id, day) DO UPDATE SET status = EXCLUDED.status`, [req.employee_id, req.starts_on, req.ends_on, req.kind, me]);
  }
  await audit(db, me, `hr.leave.${b.decision}`, 'hr_leave_request', id, b);
}

export async function cancelLeave(db: Queryable, ctx: RequestContext, id: string) {
  const me = requireAnyStaff(ctx);
  idOk(id, 'leave request');
  const r = await db.query(`UPDATE hr_leave_requests l SET status = 'cancelled' FROM hr_employees e WHERE l.id = $1 AND e.id = l.employee_id AND e.user_id = $2 AND l.status = 'pending' RETURNING l.id`, [id, me]);
  if (!r.length) throw conflict('Only your own pending requests can be withdrawn.');
  await audit(db, me, 'hr.leave.cancelled', 'hr_leave_request', id, null);
}

/** Leave HR sees for everyone; a manager for their reports. */
export async function listLeave(db: Queryable, ctx: RequestContext, query: unknown) {
  const me = requireAnyStaff(ctx);
  const q = parse(z.object({ status: z.enum(['pending', 'all']).default('all') }), query);
  const all = can(ctx, 'admin.hr.view') || can(ctx, 'admin.hr.manage');
  const mine = await myEmployee(db, me);
  if (!all && !mine) return [];
  return db.query(`SELECT l.id, l.employee_id AS "employeeId", e.full_name AS name, e.department, l.kind, to_char(l.starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(l.ends_on, 'YYYY-MM-DD') AS "endsOn",
      l.days::float AS days, l.reason, l.status, l.decision_note AS "decisionNote", (SELECT full_name FROM staff_accounts WHERE user_id = l.decided_by) AS "decidedBy", (e.user_id = $3) AS own
    FROM hr_leave_requests l JOIN hr_employees e ON e.id = l.employee_id
    WHERE ($1 = 'all' OR l.status = 'pending') AND ($2 OR e.manager_id = $4 OR e.user_id = $3)
    ORDER BY l.status = 'pending' DESC, l.starts_on DESC LIMIT 200`, [q.status, all, me, mine?.id ?? null]);
}

export async function recordAttendance(db: Queryable, ctx: RequestContext, body: unknown) {
  const b = parse(z.object({ employeeId: uuid, day: date, status: z.enum(['office', 'remote', 'event', 'leave', 'sick', 'absent', 'public_holiday']), hours: z.number().min(0).max(24).nullable().optional(), note: z.string().trim().max(200).default('') }), body);
  const { me, target } = await managerOrHr(db, ctx, b.employeeId, true);
  // An employee records their own working day (office, remote, event); absences are recorded by their manager or HR.
  if (target.user_id === me && !can(ctx, 'admin.hr.manage') && !['office', 'remote', 'event'].includes(b.status)) throw forbidden('Your manager or HR records absences.');
  await db.query(`INSERT INTO hr_attendance (employee_id, day, status, hours, note, recorded_by) VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (employee_id, day) DO UPDATE SET status = EXCLUDED.status, hours = EXCLUDED.hours, note = EXCLUDED.note, recorded_by = EXCLUDED.recorded_by`, [b.employeeId, b.day, b.status, b.hours ?? null, b.note, me]);
}

export async function attendanceMonth(db: Queryable, ctx: RequestContext, query: unknown) {
  const me = requireAnyStaff(ctx);
  const q = parse(z.object({ month: z.string().regex(periodRe).default(new Date().toISOString().slice(0, 7)) }), query);
  const all = can(ctx, 'admin.hr.view') || can(ctx, 'admin.hr.manage');
  const mine = await myEmployee(db, me);
  const people = await db.query<{ id: string; name: string; department: string }>(`SELECT id, full_name AS name, department FROM hr_employees WHERE status <> 'terminated' AND ($1 OR manager_id = $2 OR user_id = $3) ORDER BY department, full_name`, [all, mine?.id ?? null, me]);
  const days = people.length ? await db.query<{ employeeId: string; day: string; status: string; hours: number | null }>(`SELECT employee_id AS "employeeId", to_char(day, 'YYYY-MM-DD') AS day, status, hours::float AS hours FROM hr_attendance
    WHERE employee_id = ANY($1::uuid[]) AND day BETWEEN $2 AND $3`, [people.map((p) => p.id), monthStart(q.month), monthEnd(q.month)]) : [];
  return { month: q.month, people: people.map((p) => ({ ...p, days: days.filter((d) => d.employeeId === p.id) })) };
}

/* ---------- Onboarding and offboarding ---------- */

export async function startLifecycle(db: Queryable, ctx: RequestContext, employeeId: string, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.hr.manage', 'admin.ops.manage']);
  idOk(employeeId, 'employee');
  const b = parse(z.object({ kind: z.enum(['onboarding', 'offboarding']), from: date.optional() }), body);
  const e = (await db.query<{ start: string }>(`SELECT to_char(start_date, 'YYYY-MM-DD') AS start FROM hr_employees WHERE id = $1`, [employeeId]))[0];
  if (!e) throw notFound('There is no such employee.');
  if ((await db.query(`SELECT 1 FROM hr_lifecycle_items WHERE employee_id = $1 AND kind = $2 AND done_at IS NULL`, [employeeId, b.kind])).length) throw conflict(`The ${b.kind} checklist is already under way.`);
  const from = b.from ?? (b.kind === 'onboarding' ? e.start : new Date().toISOString().slice(0, 10));
  const steps = b.kind === 'onboarding' ? ONBOARDING_STEPS : OFFBOARDING_STEPS;
  for (const [i, s] of steps.entries()) {
    await db.query(`INSERT INTO hr_lifecycle_items (employee_id, kind, step, owner, due_on, position) VALUES ($1, $2, $3, $4, $5::date + $6::int, $7)`, [employeeId, b.kind, s.step, s.owner, from, s.dayOffset, i]);
  }
  await audit(db, me, `hr.${b.kind}.started`, 'hr_employee', employeeId, { from });
}

export async function tickLifecycle(db: Queryable, ctx: RequestContext, itemId: string, body: unknown) {
  const me = requireAnyStaff(ctx);
  idOk(itemId, 'checklist item');
  const b = parse(z.object({ done: z.boolean() }), body);
  const item = (await db.query<{ employee_id: string; owner: string; user_id: string | null }>(`SELECT i.employee_id, i.owner, e.user_id FROM hr_lifecycle_items i JOIN hr_employees e ON e.id = i.employee_id WHERE i.id = $1`, [itemId]))[0];
  if (!item) throw notFound('There is no such checklist item.');
  const allowed = can(ctx, 'admin.hr.manage') || can(ctx, 'admin.ops.manage') || (item.owner === 'employee' && item.user_id === me)
    || (item.owner === 'technology' && can(ctx, 'admin.tech.manage')) || (item.owner === 'finance' && can(ctx, 'admin.payroll.prepare'));
  if (!allowed) await managerOrHr(db, ctx, item.employee_id);
  await db.query(`UPDATE hr_lifecycle_items SET done_at = CASE WHEN $2 THEN now() END, done_by = CASE WHEN $2 THEN $3::uuid END WHERE id = $1`, [itemId, b.done, me]);
  await audit(db, me, 'hr.lifecycle.ticked', 'hr_lifecycle_item', itemId, b);
}

export async function listLifecycle(db: Queryable, ctx: RequestContext) {
  requireStaffAny(ctx, ['admin.hr.view', 'admin.hr.manage', 'admin.ops.manage']);
  return db.query(`SELECT i.id, i.employee_id AS "employeeId", e.full_name AS name, e.title, i.kind, i.step, i.owner, to_char(i.due_on, 'YYYY-MM-DD') AS "dueOn", to_char(i.done_at, 'YYYY-MM-DD') AS "doneOn"
    FROM hr_lifecycle_items i JOIN hr_employees e ON e.id = i.employee_id
    WHERE EXISTS (SELECT 1 FROM hr_lifecycle_items x WHERE x.employee_id = i.employee_id AND x.kind = i.kind AND x.done_at IS NULL) OR i.done_at > now() - interval '30 days'
    ORDER BY e.full_name, i.kind, i.position`);
}

/* ---------- Appraisals ---------- */

const appraisalSchema = z.object({
  employeeId: uuid, period: z.string().regex(/^\d{4}(-Q[1-4]|-H[12]|-FY|-PROBATION)$/, 'Use a period like 2027-Q1, 2027-H1, 2027-FY or 2027-PROBATION.'),
  rating: z.number().int().min(1).max(5).nullable().optional(), strengths: z.string().trim().max(3000).default(''), development: z.string().trim().max(3000).default(''), objectives: z.string().trim().max(3000).default(''),
});

/** Weighted KPI attainment for the period, from the employee's KPIs (as on the HR dashboard). */
async function kpiScore(db: Queryable, employeeId: string, period: string) {
  const r = (await db.query<{ s: string | null }>(`SELECT (sum(least(150, CASE WHEN direction = 'lower' THEN CASE WHEN actual = 0 THEN 150 ELSE target / actual * 100 END ELSE CASE WHEN target = 0 THEN 100 ELSE actual / target * 100 END END) * weight) / nullif(sum(weight), 0))::text AS s
    FROM hr_kpis WHERE employee_id = $1 AND actual IS NOT NULL AND (period = $2 OR period LIKE $3)`, [employeeId, period, `${period.slice(0, 4)}-%`]))[0];
  return r?.s ? Math.round(Number(r.s) * 10) / 10 : null;
}

export async function saveAppraisal(db: Queryable, ctx: RequestContext, body: unknown) {
  const b = parse(appraisalSchema, body);
  const { me } = await managerOrHr(db, ctx, b.employeeId);
  const score = await kpiScore(db, b.employeeId, b.period);
  const r = (await db.query<{ id: string; status: string }>(`INSERT INTO hr_appraisals (employee_id, period, kpi_score, rating, strengths, development, objectives, reviewer_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT (employee_id, period) DO UPDATE SET kpi_score = EXCLUDED.kpi_score, rating = EXCLUDED.rating, strengths = EXCLUDED.strengths, development = EXCLUDED.development, objectives = EXCLUDED.objectives, reviewer_id = EXCLUDED.reviewer_id
    WHERE hr_appraisals.status IN ('draft', 'shared') RETURNING id, status`, [b.employeeId, b.period, score, b.rating ?? null, b.strengths, b.development, b.objectives, me]))[0];
  if (!r) throw conflict('That appraisal has been acknowledged or finalised and can no longer change.');
  await audit(db, me, 'hr.appraisal.saved', 'hr_appraisal', r.id, { period: b.period });
  return { id: r.id, kpiScore: score };
}

export async function moveAppraisal(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  idOk(id, 'appraisal');
  const b = parse(z.object({ action: z.enum(['share', 'acknowledge', 'finalise']), comment: z.string().trim().max(2000).optional() }), body);
  const a = (await db.query<{ employee_id: string; status: string; user_id: string | null }>(`SELECT a.employee_id, a.status, e.user_id FROM hr_appraisals a JOIN hr_employees e ON e.id = a.employee_id WHERE a.id = $1`, [id]))[0];
  if (!a) throw notFound('There is no such appraisal.');
  let me: string;
  if (b.action === 'acknowledge') {
    me = requireAnyStaff(ctx);
    if (a.user_id !== me) throw forbidden('Only the employee acknowledges their appraisal.');
    if (a.status !== 'shared') throw conflict('This appraisal has not been shared with you yet.');
    await db.query(`UPDATE hr_appraisals SET status = 'acknowledged', acknowledged_at = now(), employee_comment = $2 WHERE id = $1`, [id, b.comment ?? '']);
  } else if (b.action === 'share') {
    ({ me } = await managerOrHr(db, ctx, a.employee_id));
    if (a.status !== 'draft') throw conflict('Only a draft can be shared.');
    await db.query(`UPDATE hr_appraisals SET status = 'shared', shared_at = now() WHERE id = $1`, [id]);
  } else {
    me = requireStaff(ctx, 'admin.hr.manage');
    if (a.user_id === me) throw forbidden('HR finalises your appraisal, not you.');
    if (a.status !== 'acknowledged') throw conflict('The employee acknowledges the appraisal before it is finalised.');
    await db.query(`UPDATE hr_appraisals SET status = 'final' WHERE id = $1`, [id]);
  }
  await audit(db, me, `hr.appraisal.${b.action}`, 'hr_appraisal', id, null);
}

export async function listAppraisals(db: Queryable, ctx: RequestContext) {
  const me = requireAnyStaff(ctx);
  const all = can(ctx, 'admin.hr.view') || can(ctx, 'admin.hr.manage');
  const mine = await myEmployee(db, me);
  return db.query(`SELECT a.id, a.employee_id AS "employeeId", e.full_name AS name, e.title, a.period, a.kpi_score::float AS "kpiScore", a.rating, a.strengths, a.development, a.objectives, a.employee_comment AS "employeeComment",
      a.status, (SELECT full_name FROM staff_accounts WHERE user_id = a.reviewer_id) AS reviewer, (e.user_id = $2) AS own
    FROM hr_appraisals a JOIN hr_employees e ON e.id = a.employee_id
    WHERE $1 OR e.manager_id = $3 OR (e.user_id = $2 AND a.status <> 'draft') ORDER BY a.period DESC, e.full_name`, [all, me, mine?.id ?? null]);
}

/* ---------- My workspace ---------- */

/** What one employee sees: their own record, and their team if they manage one. Nobody else's. */
export async function workspace(db: Queryable, ctx: RequestContext) {
  const me = requireAnyStaff(ctx);
  const emp = (await db.query<{ id: string; full_name: string; employee_number: string; title: string; department: string; job_id: string | null; manager: string | null; start: string; status: string }>(`
    SELECT e.id, e.full_name, e.employee_number, e.title, e.department, e.job_id, m.full_name AS manager, to_char(e.start_date, 'YYYY-MM-DD') AS start, e.status
    FROM hr_employees e LEFT JOIN hr_employees m ON m.id = e.manager_id WHERE e.user_id = $1 AND e.status <> 'terminated'`, [me]))[0];
  const roles = ctx.staffRoles;
  if (!emp) return { employee: null, roles };
  const [position, job, tasks, kpis, leave, payslips, appraisals, onboarding, team, teamLeave] = await Promise.all([
    db.query(`SELECT key, title, persona, pathway, authority, escalates, spend_limit_minor::float AS "spendLimit" FROM hr_positions WHERE employee_id = $1 OR staff_role = ANY($2::text[]) ORDER BY employee_id = $1 DESC NULLS LAST LIMIT 1`, [emp.id, roles]),
    emp.job_id ? db.query(`SELECT id, title, purpose, responsibilities, requirements, kpis FROM hr_job_descriptions WHERE id = $1`, [emp.job_id]) : Promise.resolve([]),
    db.query(`SELECT id, title, description, priority, status, to_char(due_date, 'YYYY-MM-DD') AS "dueDate" FROM hr_tasks WHERE employee_id = $1 AND status <> 'done' ORDER BY due_date NULLS LAST LIMIT 50`, [emp.id]),
    db.query(`SELECT id, period, name, target::float, actual::float, unit, direction, weight FROM hr_kpis WHERE employee_id = $1 ORDER BY period DESC, name LIMIT 40`, [emp.id]),
    db.query(`SELECT id, kind, to_char(starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(ends_on, 'YYYY-MM-DD') AS "endsOn", days::float AS days, status, decision_note AS "decisionNote" FROM hr_leave_requests WHERE employee_id = $1 ORDER BY starts_on DESC LIMIT 20`, [emp.id]),
    db.query(`SELECT ps.id, ps.number, b.period, to_char(b.pay_date, 'YYYY-MM-DD') AS "payDate", ps.gross_minor::float AS gross, ps.net_minor::float AS net FROM hr_payslips ps JOIN hr_payroll_batches b ON b.id = ps.batch_id
      WHERE ps.employee_id = $1 AND b.status IN ('authorised', 'paid') ORDER BY b.period DESC LIMIT 24`, [emp.id]),
    db.query(`SELECT id, period, kpi_score::float AS "kpiScore", rating, strengths, development, objectives, employee_comment AS "employeeComment", status FROM hr_appraisals WHERE employee_id = $1 AND status <> 'draft' ORDER BY period DESC`, [emp.id]),
    db.query(`SELECT id, kind, step, owner, to_char(due_on, 'YYYY-MM-DD') AS "dueOn", to_char(done_at, 'YYYY-MM-DD') AS "doneOn" FROM hr_lifecycle_items WHERE employee_id = $1 ORDER BY kind, position`, [emp.id]),
    db.query(`SELECT id, full_name AS name, title, status FROM hr_employees WHERE manager_id = $1 AND status <> 'terminated' ORDER BY full_name`, [emp.id]),
    db.query(`SELECT l.id, e.full_name AS name, l.kind, to_char(l.starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(l.ends_on, 'YYYY-MM-DD') AS "endsOn", l.days::float AS days FROM hr_leave_requests l JOIN hr_employees e ON e.id = l.employee_id WHERE e.manager_id = $1 AND l.status = 'pending' ORDER BY l.starts_on`, [emp.id]),
  ]);
  return {
    employee: { id: emp.id, name: emp.full_name, number: emp.employee_number, title: emp.title, department: emp.department, manager: emp.manager, startDate: emp.start, status: emp.status },
    roles, position: position[0] ?? null, job: job[0] ?? null, tasks, kpis, leave, leaveBalance: await leaveBalance(db, emp.id), payslips, appraisals,
    onboarding: onboarding.filter((o: Record<string, unknown>) => o.kind === 'onboarding'), team, teamLeave,
  };
}

/** My own task status (the employee moves their tasks along; HR and managers set them). */
export async function updateMyTask(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const me = requireAnyStaff(ctx);
  idOk(id, 'task');
  const b = parse(z.object({ status: z.enum(['todo', 'in_progress', 'blocked', 'done']) }), body);
  const r = await db.query(`UPDATE hr_tasks t SET status = $3, completed_at = CASE WHEN $3 = 'done' THEN now() END, updated_at = now() FROM hr_employees e WHERE t.id = $1 AND e.id = t.employee_id AND e.user_id = $2 RETURNING t.id`, [id, me, b.status]);
  if (!r.length) throw notFound('There is no such task of yours.');
  await audit(db, me, 'hr.task.self_updated', 'hr_task', id, b);
}
