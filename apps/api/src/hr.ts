/**
 * The Admin & Human Resources division: job descriptions, employees and their salary history, recruitment (vacancies
 * and candidates through to hiring), and each person's tasks and KPIs, with a dashboard over all of it.
 *
 * admin.hr.view reads everything except money; admin.hr.manage changes things and sees salaries. Hiring a candidate
 * creates the employee, their salary and a draft contract of employment from Legal Affairs' template. Every change
 * is in the audit log; identity numbers are encrypted.
 */
import { COMPANY_DEPARTMENTS, staffCan } from '@quintara/domain';
import { z } from 'zod';
import { audit, requireAnyStaff, requireStaff, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable } from './db.ts';
import { conflict, HttpError, notFound, validation } from './errors.ts';
import { seal, unseal } from './finance/service.ts';
import { generateEmployeeContract } from './legal.ts';

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw validation(r.error.issues);
  return r.data;
}
const uuid = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.');
const department = z.enum(COMPANY_DEPARTMENTS);
const employmentType = z.enum(['permanent', 'fixed_term', 'part_time', 'contractor', 'intern']);
const lines = z.array(z.string().trim().min(1).max(300)).max(20);

const view = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.hr.view', 'admin.hr.manage']);
const manage = (ctx: RequestContext) => requireStaff(ctx, 'admin.hr.manage');
const canMoney = (ctx: RequestContext) => staffCan(ctx.staffRoles, 'admin.hr.manage');
const idOk = (id: string, what: string) => { if (!uuid.safeParse(id).success) throw notFound(`There is no such ${what}.`); };
export const sealId = (value: string, key: string) => seal(Buffer.from(value, 'utf8'), `hr|${key}`).toString('base64');
export const openId = (sealed: string | null, key: string) => { if (!sealed) return ''; try { return unseal(Buffer.from(sealed, 'base64'), `hr|${key}`).toString('utf8'); } catch { return ''; } };
const mask = (value: string) => (value ? `${'•'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}` : '');

/* ---------- Dashboard ---------- */

export async function dashboard(db: Queryable, ctx: RequestContext) {
  view(ctx);
  const money = canMoney(ctx);
  const one = async (sql: string, p: unknown[] = []) => Number((await db.query<{ n: string }>(sql, p))[0]?.n ?? 0);
  const headcount = await one(`SELECT count(*)::text AS n FROM hr_employees WHERE status IN ('onboarding', 'active', 'on_leave', 'notice')`);
  const byDept = await db.query<{ department: string; n: string }>(`SELECT department, count(*)::text AS n FROM hr_employees WHERE status <> 'terminated' GROUP BY 1 ORDER BY 2 DESC, 1`);
  const joiners = await one(`SELECT count(*)::text AS n FROM hr_employees WHERE start_date > CURRENT_DATE - 90 AND start_date <= CURRENT_DATE`);
  const leavers = await one(`SELECT count(*)::text AS n FROM hr_employees WHERE status = 'terminated' AND terminated_on > CURRENT_DATE - 90`);
  const openVacancies = await one(`SELECT COALESCE(sum(openings), 0)::text AS n FROM hr_vacancies WHERE status = 'open'`);
  const pipeline = await db.query<{ stage: string; n: string }>(`SELECT c.stage, count(*)::text AS n FROM hr_candidates c JOIN hr_vacancies v ON v.id = c.vacancy_id WHERE v.status IN ('open', 'on_hold') GROUP BY 1`);
  const probation = await db.query<{ id: string; name: string; ends: string }>(`SELECT id, full_name AS name, to_char((start_date + make_interval(months => probation_months))::date, 'YYYY-MM-DD') AS ends FROM hr_employees
     WHERE status IN ('onboarding', 'active') AND probation_months > 0 AND (start_date + make_interval(months => probation_months))::date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30 ORDER BY 3`);
  const ending = await db.query<{ id: string; name: string; ends: string }>(`SELECT id, full_name AS name, to_char(end_date, 'YYYY-MM-DD') AS ends FROM hr_employees WHERE status <> 'terminated' AND end_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 60 ORDER BY end_date`);
  const payroll = money ? await one(`SELECT COALESCE(sum(CASE s.period WHEN 'year' THEN s.amount_minor / 12 WHEN 'hour' THEN s.amount_minor * e.hours_per_week * 52 / 12 ELSE s.amount_minor END), 0)::bigint::text AS n
       FROM hr_employees e JOIN LATERAL (SELECT amount_minor, period FROM hr_salaries WHERE employee_id = e.id AND effective_from <= CURRENT_DATE ORDER BY effective_from DESC LIMIT 1) s ON true
      WHERE e.status IN ('onboarding', 'active', 'on_leave', 'notice')`) : null;
  const period = currentQuarter();
  const people = await db.query<{ id: string; name: string; title: string; department: string; status: string; open: string; overdue: string; done30: string; kpi: string | null; kpis: string }>(`
    SELECT e.id, e.full_name AS name, e.title, e.department, e.status,
      (SELECT count(*) FROM hr_tasks t WHERE t.employee_id = e.id AND t.status <> 'done')::text AS open,
      (SELECT count(*) FROM hr_tasks t WHERE t.employee_id = e.id AND t.status <> 'done' AND t.due_date < CURRENT_DATE)::text AS overdue,
      (SELECT count(*) FROM hr_tasks t WHERE t.employee_id = e.id AND t.status = 'done' AND t.completed_at > now() - interval '30 days')::text AS done30,
      (SELECT (sum(k.weight * LEAST(1.5, GREATEST(0, CASE WHEN k.direction = 'lower' THEN CASE WHEN k.actual <= 0 THEN 1.5 ELSE k.target / k.actual END ELSE k.actual / NULLIF(k.target, 0) END))) / NULLIF(sum(k.weight), 0))::text
         FROM hr_kpis k WHERE k.employee_id = e.id AND k.period = $1 AND k.actual IS NOT NULL AND k.target <> 0) AS kpi,
      (SELECT count(*) FROM hr_kpis k WHERE k.employee_id = e.id AND k.period = $1)::text AS kpis
    FROM hr_employees e WHERE e.status <> 'terminated' ORDER BY e.department, e.full_name`, [period]);
  const tasks = await db.query<{ open: string; overdue: string; done30: string; blocked: string }>(`SELECT count(*) FILTER (WHERE status <> 'done')::text AS open, count(*) FILTER (WHERE status <> 'done' AND due_date < CURRENT_DATE)::text AS overdue,
     count(*) FILTER (WHERE status = 'done' AND completed_at > now() - interval '30 days')::text AS done30, count(*) FILTER (WHERE status = 'blocked')::text AS blocked FROM hr_tasks`);
  const due = await db.query(`SELECT t.id, t.title, t.priority, t.status, to_char(t.due_date, 'YYYY-MM-DD') AS "dueDate", e.full_name AS employee, e.id AS "employeeId"
     FROM hr_tasks t JOIN hr_employees e ON e.id = t.employee_id WHERE t.status <> 'done' AND t.due_date <= CURRENT_DATE + 7
     ORDER BY t.due_date, CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END LIMIT 12`);
  const contracts = await one(`SELECT count(*)::text AS n FROM legal_contracts WHERE counterparty_type = 'employee' AND status IN ('draft', 'in_review', 'sent')`);
  const me = ctx.userId ? (await db.query<{ id: string }>('SELECT id FROM hr_employees WHERE user_id = $1', [ctx.userId]))[0]?.id ?? null : null;
  const t = tasks[0]!;
  const scored = people.filter((p) => p.kpi !== null);
  return {
    period, money, myEmployeeId: me,
    kpis: {
      headcount, joiners90: joiners, leavers90: leavers, openVacancies, payrollMonthlyMinor: payroll,
      tasksOpen: Number(t.open), tasksOverdue: Number(t.overdue), tasksDone30: Number(t.done30), tasksBlocked: Number(t.blocked),
      kpiAttainment: scored.length ? scored.reduce((s, p) => s + Number(p.kpi), 0) / scored.length : null, contractsPending: contracts,
    },
    departments: byDept.map((d) => ({ department: d.department, headcount: Number(d.n) })),
    pipeline: Object.fromEntries(pipeline.map((p) => [p.stage, Number(p.n)])),
    probationEnding: probation, contractsEnding: ending, dueSoon: due,
    people: people.map((p) => ({ id: p.id, name: p.name, title: p.title, department: p.department, status: p.status, openTasks: Number(p.open), overdue: Number(p.overdue), done30: Number(p.done30), kpiAttainment: p.kpi === null ? null : Number(p.kpi), kpiCount: Number(p.kpis) })),
  };
}

export function currentQuarter(now = new Date()) {
  const m = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', month: '2-digit' }).format(now));
  const y = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', year: 'numeric' }).format(now);
  return `${y}-Q${Math.ceil(m / 3)}`;
}

/* ---------- Job descriptions ---------- */

const jobSchema = z.object({
  title: z.string().trim().min(2).max(120), department, grade: z.string().trim().max(40).default(''), reportsTo: z.string().trim().max(120).default(''),
  purpose: z.string().trim().max(1500).default(''), responsibilities: lines.default([]), requirements: lines.default([]), kpis: lines.default([]),
  employmentType: employmentType.default('permanent'), salaryMinMinor: z.number().int().min(0).nullable().optional(), salaryMaxMinor: z.number().int().min(0).nullable().optional(),
  status: z.enum(['active', 'archived']).default('active'),
});
const JOB_SELECT = `SELECT j.id, j.title, j.department, j.grade, j.reports_to AS "reportsTo", j.purpose, j.responsibilities, j.requirements, j.kpis, j.employment_type AS "employmentType",
  j.salary_min_minor::float AS "salaryMinMinor", j.salary_max_minor::float AS "salaryMaxMinor", trim(j.currency) AS currency, j.status, to_char(j.updated_at, 'YYYY-MM-DD') AS "updatedAt",
  (SELECT count(*) FROM hr_employees e WHERE e.job_id = j.id AND e.status <> 'terminated')::int AS holders,
  (SELECT count(*) FROM hr_vacancies v WHERE v.job_id = j.id AND v.status = 'open')::int AS vacancies FROM hr_job_descriptions j`;

export async function listJobs(db: Queryable, ctx: RequestContext) {
  view(ctx);
  const rows = await db.query<Record<string, unknown>>(`${JOB_SELECT} ORDER BY j.status, j.department, j.title`);
  return canMoney(ctx) ? rows : rows.map(({ salaryMinMinor: _a, salaryMaxMinor: _b, ...r }) => r);
}

export async function saveJob(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = manage(ctx);
  const b = parse(id ? jobSchema.partial() : jobSchema, body) as Partial<z.infer<typeof jobSchema>>;
  if (b.salaryMinMinor != null && b.salaryMaxMinor != null && b.salaryMinMinor > b.salaryMaxMinor) throw new HttpError(400, 'The bottom of the salary band is above the top.');
  const cols: Record<string, string> = { title: 'title', department: 'department', grade: 'grade', reportsTo: 'reports_to', purpose: 'purpose', responsibilities: 'responsibilities', requirements: 'requirements', kpis: 'kpis', employmentType: 'employment_type', salaryMinMinor: 'salary_min_minor', salaryMaxMinor: 'salary_max_minor', status: 'status' };
  const keys = Object.keys(cols).filter((k) => (b as Record<string, unknown>)[k] !== undefined && (!id || k in (body as object)));
  let target = id;
  if (!id) {
    target = (await db.query<{ id: string }>(`INSERT INTO hr_job_descriptions (${keys.map((k) => cols[k]).join(', ')}, updated_by) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}, $${keys.length + 1}) RETURNING id`,
      [...keys.map((k) => (b as Record<string, unknown>)[k] ?? null), me]))[0]!.id;
  } else {
    idOk(id, 'job description');
    if (!keys.length) return { id };
    const r = await db.query(`UPDATE hr_job_descriptions SET ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')}, updated_by = $${keys.length + 2}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...keys.map((k) => (b as Record<string, unknown>)[k] ?? null), me]);
    if (!r.length) throw notFound('There is no such job description.');
  }
  await audit(db, me, id ? 'hr.job.updated' : 'hr.job.created', 'hr_job_description', target, { fields: keys });
  return { id: target };
}

/* ---------- Employees ---------- */

const EMP_SELECT = `SELECT e.id, e.employee_number AS "employeeNumber", e.full_name AS "fullName", e.email, e.phone, e.address, e.title, e.department, e.employment_type AS "employmentType",
  to_char(e.start_date, 'YYYY-MM-DD') AS "startDate", to_char(e.end_date, 'YYYY-MM-DD') AS "endDate", e.probation_months AS "probationMonths", e.hours_per_week AS "hoursPerWeek", e.leave_days AS "leaveDays",
  e.work_location AS "workLocation", e.status, e.job_id AS "jobId", e.manager_id AS "managerId", (SELECT full_name FROM hr_employees m WHERE m.id = e.manager_id) AS manager,
  e.user_id AS "userId", to_char(e.terminated_on, 'YYYY-MM-DD') AS "terminatedOn", e.termination_reason AS "terminationReason", e.id_number_sealed,
  (SELECT row_to_json(x) FROM (SELECT s.amount_minor::float AS "amountMinor", s.period, trim(s.currency) AS currency, to_char(s.effective_from, 'YYYY-MM-DD') AS "effectiveFrom"
     FROM hr_salaries s WHERE s.employee_id = e.id ORDER BY (s.effective_from <= CURRENT_DATE) DESC, CASE WHEN s.effective_from <= CURRENT_DATE THEN s.effective_from END DESC, s.effective_from LIMIT 1) x) AS salary,
  (SELECT count(*) FROM hr_tasks t WHERE t.employee_id = e.id AND t.status <> 'done')::int AS "openTasks"
  FROM hr_employees e`;

function shapeEmployee(row: Record<string, unknown>, ctx: RequestContext, key: string, full = false) {
  const { id_number_sealed: sealed, salary, ...rest } = row as Record<string, unknown> & { id_number_sealed: string | null };
  const idNumber = openId(sealed, key);
  return { ...rest, idNumber: canMoney(ctx) && full ? idNumber : mask(idNumber), salary: canMoney(ctx) ? salary : null };
}

export async function listEmployees(db: Queryable, ctx: RequestContext, key: string, query: unknown) {
  view(ctx);
  const q = parse(z.object({ status: z.enum(['current', 'all', 'terminated']).default('current') }), query);
  const rows = await db.query(`${EMP_SELECT} WHERE ($1 = 'all' OR ($1 = 'current' AND e.status <> 'terminated') OR ($1 = 'terminated' AND e.status = 'terminated')) ORDER BY e.department, e.full_name`, [q.status]);
  return rows.map((r) => shapeEmployee(r, ctx, key));
}

export async function getEmployee(db: Queryable, ctx: RequestContext, key: string, id: string) {
  view(ctx);
  idOk(id, 'employee');
  const row = (await db.query(`${EMP_SELECT} WHERE e.id = $1`, [id]))[0];
  if (!row) throw notFound('There is no such employee.');
  const salaries = canMoney(ctx) ? await db.query(`SELECT id, amount_minor::float AS "amountMinor", period, trim(currency) AS currency, to_char(effective_from, 'YYYY-MM-DD') AS "effectiveFrom", reason,
      (SELECT full_name FROM staff_accounts WHERE user_id = s.created_by) AS "by" FROM hr_salaries s WHERE employee_id = $1 ORDER BY effective_from DESC`, [id]) : [];
  const tasks = await db.query(`SELECT id, title, description, priority, status, to_char(due_date, 'YYYY-MM-DD') AS "dueDate", to_char(completed_at, 'YYYY-MM-DD') AS "completedAt" FROM hr_tasks WHERE employee_id = $1 ORDER BY status = 'done', due_date NULLS LAST, created_at DESC LIMIT 100`, [id]);
  const kpis = await db.query(`SELECT id, period, name, target::float, actual::float, unit, direction, weight, note FROM hr_kpis WHERE employee_id = $1 ORDER BY period DESC, name`, [id]);
  const contracts = staffCan(ctx.staffRoles, 'admin.legal.view') || canMoney(ctx)
    ? await db.query(`SELECT id, number, title, kind, status, to_char(start_date, 'YYYY-MM-DD') AS "startDate", to_char(signed_on, 'YYYY-MM-DD') AS "signedOn" FROM legal_contracts WHERE employee_id = $1 ORDER BY created_at DESC`, [id]) : [];
  const documents = canMoney(ctx) ? await db.query(`SELECT id, title, file_name AS "fileName", category, to_char(created_at, 'YYYY-MM-DD') AS created FROM company_documents WHERE employee_id = $1 AND is_current ORDER BY created_at DESC`, [id]) : [];
  const reports = await db.query(`SELECT id, full_name AS "fullName", title FROM hr_employees WHERE manager_id = $1 AND status <> 'terminated' ORDER BY full_name`, [id]);
  return { ...shapeEmployee(row, ctx, key, true), salaries, tasks, kpis, contracts, documents, reports };
}

const employeeSchema = z.object({
  fullName: z.string().trim().min(2).max(120), email: z.email(), phone: z.string().trim().max(40).default(''), address: z.string().trim().max(300).default(''),
  idNumber: z.string().trim().max(30).optional(), jobId: uuid.nullable().optional(), title: z.string().trim().min(2).max(120), department,
  managerId: uuid.nullable().optional(), employmentType: employmentType.default('permanent'), startDate: date, endDate: date.nullable().optional(),
  probationMonths: z.number().int().min(0).max(12).default(3), hoursPerWeek: z.number().int().min(1).max(45).default(45), leaveDays: z.number().int().min(0).max(60).default(15),
  workLocation: z.string().trim().max(160).default(''), status: z.enum(['onboarding', 'active', 'on_leave', 'notice']).default('active'),
});
const salarySchema = z.object({ amountMinor: z.number().int().min(1).max(1e13), period: z.enum(['month', 'year', 'hour']).default('month'), effectiveFrom: date, reason: z.string().trim().max(200).default('') });

async function insertEmployee(tx: Queryable, me: string, key: string, b: z.infer<typeof employeeSchema>) {
  if ((b.employmentType === 'fixed_term' || b.employmentType === 'intern') && !b.endDate) throw new HttpError(400, 'A fixed-term appointment or internship needs an end date.');
  if (b.endDate && b.endDate < b.startDate) throw new HttpError(400, 'The end date is before the start date.');
  if ((await tx.query(`SELECT 1 FROM hr_employees WHERE lower(email) = lower($1) AND status <> 'terminated'`, [b.email])).length) throw conflict('Someone current already has that email address.');
  // Linked to their console account, if they have one, so their tasks follow them.
  const user = (await tx.query<{ id: string }>(`SELECT u.id FROM users u JOIN staff_accounts s ON s.user_id = u.id WHERE lower(u.email) = lower($1) AND NOT EXISTS (SELECT 1 FROM hr_employees x WHERE x.user_id = u.id)`, [b.email]))[0]?.id ?? null;
  return (await tx.query<{ id: string }>(`INSERT INTO hr_employees (full_name, email, phone, address, id_number_sealed, job_id, title, department, manager_id, employment_type, start_date, end_date, probation_months, hours_per_week, leave_days, work_location, status, user_id, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) RETURNING id`,
    [b.fullName, b.email, b.phone, b.address, b.idNumber ? sealId(b.idNumber, key) : null, b.jobId ?? null, b.title, b.department, b.managerId ?? null, b.employmentType, b.startDate, b.endDate ?? null,
      b.probationMonths, b.hoursPerWeek, b.leaveDays, b.workLocation, b.status, user, me]))[0]!.id;
}

export async function createEmployee(db: Db, ctx: RequestContext, key: string, body: unknown) {
  const me = manage(ctx);
  const b = parse(employeeSchema.extend({ salary: salarySchema.omit({ effectiveFrom: true }).optional(), generateContract: z.boolean().default(true) }), body);
  const id = await db.tx(async (tx) => {
    const id = await insertEmployee(tx, me, key, b);
    if (b.salary) await tx.query(`INSERT INTO hr_salaries (employee_id, amount_minor, period, effective_from, reason, created_by) VALUES ($1, $2, $3, $4, 'Starting salary', $5)`, [id, b.salary.amountMinor, b.salary.period, b.startDate, me]);
    return id;
  });
  await audit(db, me, 'hr.employee.created', 'hr_employee', id, { title: b.title, department: b.department, salary: Boolean(b.salary) });
  const contract = b.generateContract ? await generateEmployeeContract(db, me, key, id) : null;
  return { id, contractId: contract };
}

export async function updateEmployee(db: Queryable, ctx: RequestContext, key: string, id: string, body: unknown) {
  const me = manage(ctx);
  idOk(id, 'employee');
  const b = parse(employeeSchema.partial().extend({ status: z.enum(['onboarding', 'active', 'on_leave', 'notice']).optional() }), body) as Record<string, unknown>;
  const cols: Record<string, string> = { fullName: 'full_name', email: 'email', phone: 'phone', address: 'address', jobId: 'job_id', title: 'title', department: 'department', managerId: 'manager_id', employmentType: 'employment_type',
    startDate: 'start_date', endDate: 'end_date', probationMonths: 'probation_months', hoursPerWeek: 'hours_per_week', leaveDays: 'leave_days', workLocation: 'work_location', status: 'status' };
  if (b.managerId === id) throw new HttpError(400, 'Someone cannot report to themselves.');
  const keys = Object.keys(cols).filter((k) => k in (body as object) && b[k] !== undefined);
  const values = keys.map((k) => b[k] ?? null);
  if ('idNumber' in (body as object) && typeof b.idNumber === 'string') { keys.push('idNumber'); cols.idNumber = 'id_number_sealed'; values.push(b.idNumber ? sealId(b.idNumber as string, key) : null); }
  if (!keys.length) return;
  const r = await db.query(`UPDATE hr_employees SET ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 AND status <> 'terminated' RETURNING id`, [id, ...values]);
  if (!r.length) throw notFound('There is no such current employee.');
  await audit(db, me, 'hr.employee.updated', 'hr_employee', id, { fields: keys });
}

export async function terminateEmployee(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = manage(ctx);
  idOk(id, 'employee');
  const b = parse(z.object({ date, reason: z.string().trim().min(3).max(300) }), body);
  const r = await db.query(`UPDATE hr_employees SET status = 'terminated', terminated_on = $2, termination_reason = $3, updated_at = now() WHERE id = $1 AND status <> 'terminated' RETURNING id`, [id, b.date, b.reason]);
  if (!r.length) throw notFound('There is no such current employee.');
  await db.query(`UPDATE legal_contracts SET status = 'terminated', updated_at = now() WHERE employee_id = $1 AND status IN ('signed', 'active')`, [id]);
  await audit(db, me, 'hr.employee.terminated', 'hr_employee', id, b);
}

export async function addSalary(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const me = manage(ctx);
  idOk(id, 'employee');
  const b = parse(salarySchema, body);
  if (!(await db.query('SELECT 1 FROM hr_employees WHERE id = $1', [id])).length) throw notFound('There is no such employee.');
  const s = (await db.query<{ id: string }>(`INSERT INTO hr_salaries (employee_id, amount_minor, period, effective_from, reason, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [id, b.amountMinor, b.period, b.effectiveFrom, b.reason, me]))[0]!.id;
  await audit(db, me, 'hr.salary.changed', 'hr_employee', id, { effectiveFrom: b.effectiveFrom, period: b.period, reason: b.reason });
  return { id: s };
}

/* ---------- Recruitment ---------- */

const vacancySchema = z.object({
  jobId: uuid.nullable().optional(), title: z.string().trim().min(2).max(120), department, openings: z.number().int().min(1).max(100).default(1), employmentType: employmentType.default('permanent'),
  location: z.string().trim().max(160).default(''), description: z.string().trim().max(4000).default(''), closingDate: date.nullable().optional(), hiringManagerId: uuid.nullable().optional(),
  status: z.enum(['draft', 'open', 'on_hold', 'filled', 'closed']).default('open'),
});

export async function listVacancies(db: Queryable, ctx: RequestContext) {
  view(ctx);
  const vacancies = await db.query(`SELECT v.id, v.title, v.department, v.openings, v.employment_type AS "employmentType", v.location, v.description, to_char(v.closing_date, 'YYYY-MM-DD') AS "closingDate", v.status, v.job_id AS "jobId",
      v.hiring_manager_id AS "hiringManagerId", (SELECT full_name FROM hr_employees WHERE id = v.hiring_manager_id) AS "hiringManager", to_char(v.created_at, 'YYYY-MM-DD') AS created,
      (SELECT count(*) FROM hr_candidates c WHERE c.vacancy_id = v.id AND c.stage = 'hired')::int AS hired
    FROM hr_vacancies v ORDER BY CASE v.status WHEN 'open' THEN 0 WHEN 'on_hold' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, v.created_at DESC`);
  const candidates = await db.query(`SELECT c.id, c.vacancy_id AS "vacancyId", c.full_name AS "fullName", c.email, c.phone, c.source, c.stage, c.rating, c.notes,
      ${canMoney(ctx) ? 'c.expected_salary_minor::float' : 'NULL::float'} AS "expectedSalaryMinor", to_char(c.interview_at, 'YYYY-MM-DD"T"HH24:MI') AS "interviewAt", c.hired_employee_id AS "hiredEmployeeId", to_char(c.created_at, 'YYYY-MM-DD') AS created,
      (SELECT count(*) FROM company_documents d WHERE d.candidate_id = c.id)::int AS documents
    FROM hr_candidates c ORDER BY c.created_at`);
  return { vacancies, candidates };
}

export async function saveVacancy(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = manage(ctx);
  const b = parse(id ? vacancySchema.partial() : vacancySchema, body) as Record<string, unknown>;
  const cols: Record<string, string> = { jobId: 'job_id', title: 'title', department: 'department', openings: 'openings', employmentType: 'employment_type', location: 'location', description: 'description', closingDate: 'closing_date', hiringManagerId: 'hiring_manager_id', status: 'status' };
  const keys = Object.keys(cols).filter((k) => b[k] !== undefined && (!id || k in (body as object)));
  let target = id;
  if (!id) target = (await db.query<{ id: string }>(`INSERT INTO hr_vacancies (${keys.map((k) => cols[k]).join(', ')}, created_by) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}, $${keys.length + 1}) RETURNING id`, [...keys.map((k) => b[k] ?? null), me]))[0]!.id;
  else {
    idOk(id, 'vacancy');
    if (keys.length) { const r = await db.query(`UPDATE hr_vacancies SET ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...keys.map((k) => b[k] ?? null)]); if (!r.length) throw notFound('There is no such vacancy.'); }
  }
  await audit(db, me, id ? 'hr.vacancy.updated' : 'hr.vacancy.created', 'hr_vacancy', target, { fields: keys });
  return { id: target };
}

const candidateSchema = z.object({
  vacancyId: uuid, fullName: z.string().trim().min(2).max(120), email: z.email(), phone: z.string().trim().max(40).default(''), source: z.enum(['referral', 'linkedin', 'website', 'agency', 'member', 'other']).default('other'),
  stage: z.enum(['applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn']).default('applied'), rating: z.number().int().min(1).max(5).nullable().optional(),
  expectedSalaryMinor: z.number().int().min(0).nullable().optional(), interviewAt: z.string().max(30).nullable().optional(), notes: z.string().trim().max(4000).default(''),
});

export async function saveCandidate(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = manage(ctx);
  const b = parse(id ? candidateSchema.partial() : candidateSchema, body) as Record<string, unknown>;
  const cols: Record<string, string> = { vacancyId: 'vacancy_id', fullName: 'full_name', email: 'email', phone: 'phone', source: 'source', stage: 'stage', rating: 'rating', expectedSalaryMinor: 'expected_salary_minor', interviewAt: 'interview_at', notes: 'notes' };
  if (b.interviewAt && Number.isNaN(Date.parse(String(b.interviewAt)))) throw new HttpError(400, 'Choose a valid interview time.');
  const keys = Object.keys(cols).filter((k) => b[k] !== undefined && (!id || k in (body as object)));
  let target = id;
  if (!id) target = (await db.query<{ id: string }>(`INSERT INTO hr_candidates (${keys.map((k) => cols[k]).join(', ')}, created_by) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}, $${keys.length + 1}) RETURNING id`, [...keys.map((k) => b[k] ?? null), me]))[0]!.id;
  else {
    idOk(id, 'candidate');
    const current = (await db.query<{ stage: string }>('SELECT stage FROM hr_candidates WHERE id = $1', [id]))[0];
    if (!current) throw notFound('There is no such candidate.');
    if (current.stage === 'hired') throw conflict('This candidate has been hired: their record is now under People.');
    if (keys.length) await db.query(`UPDATE hr_candidates SET ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [id, ...keys.map((k) => b[k] ?? null)]);
  }
  await audit(db, me, id ? 'hr.candidate.updated' : 'hr.candidate.added', 'hr_candidate', target, { fields: keys, stage: b.stage });
  return { id: target };
}

/** Hiring: the candidate becomes an employee with a salary, the vacancy fills, and a draft contract of employment is made. */
export async function hireCandidate(db: Db, ctx: RequestContext, key: string, id: string, body: unknown) {
  const me = manage(ctx);
  idOk(id, 'candidate');
  const b = parse(z.object({
    startDate: date, endDate: date.nullable().optional(), title: z.string().trim().min(2).max(120).optional(), employmentType: employmentType.optional(), managerId: uuid.nullable().optional(),
    salary: salarySchema.omit({ effectiveFrom: true }), idNumber: z.string().trim().max(30).optional(), address: z.string().trim().max(300).default(''), workLocation: z.string().trim().max(160).optional(),
    probationMonths: z.number().int().min(0).max(12).default(3),
  }), body);
  const c = (await db.query<{ id: string; full_name: string; email: string; phone: string; stage: string; vacancy_id: string; v_title: string; department: string; job_id: string | null; employment_type: string; location: string; openings: number; hiring_manager_id: string | null }>(
    `SELECT c.id, c.full_name, c.email, c.phone, c.stage, c.vacancy_id, v.title AS v_title, v.department, v.job_id, v.employment_type, v.location, v.openings, v.hiring_manager_id
       FROM hr_candidates c JOIN hr_vacancies v ON v.id = c.vacancy_id WHERE c.id = $1`, [id]))[0];
  if (!c) throw notFound('There is no such candidate.');
  if (c.stage === 'hired') throw conflict('This candidate has already been hired.');
  const employeeId = await db.tx(async (tx) => {
    const eid = await insertEmployee(tx, me, key, {
      fullName: c.full_name, email: c.email, phone: c.phone, address: b.address, idNumber: b.idNumber, jobId: c.job_id, title: b.title ?? c.v_title, department: c.department as z.infer<typeof department>,
      managerId: b.managerId ?? c.hiring_manager_id, employmentType: (b.employmentType ?? c.employment_type) as z.infer<typeof employmentType>, startDate: b.startDate, endDate: b.endDate ?? null,
      probationMonths: b.probationMonths, hoursPerWeek: 45, leaveDays: 15, workLocation: b.workLocation ?? c.location, status: 'onboarding',
    });
    await tx.query(`INSERT INTO hr_salaries (employee_id, amount_minor, period, effective_from, reason, created_by) VALUES ($1, $2, $3, $4, 'Starting salary', $5)`, [eid, b.salary.amountMinor, b.salary.period, b.startDate, me]);
    await tx.query(`UPDATE hr_candidates SET stage = 'hired', hired_employee_id = $2, updated_at = now() WHERE id = $1`, [id, eid]);
    await tx.query(`UPDATE company_documents SET employee_id = $2 WHERE candidate_id = $1`, [id, eid]);
    const hired = Number((await tx.query<{ n: string }>(`SELECT count(*)::text AS n FROM hr_candidates WHERE vacancy_id = $1 AND stage = 'hired'`, [c.vacancy_id]))[0]!.n);
    if (hired >= c.openings) await tx.query(`UPDATE hr_vacancies SET status = 'filled', updated_at = now() WHERE id = $1`, [c.vacancy_id]);
    return eid;
  });
  await audit(db, me, 'hr.candidate.hired', 'hr_candidate', id, { employee: employeeId });
  const contractId = await generateEmployeeContract(db, me, key, employeeId);
  return { employeeId, contractId };
}

/* ---------- Tasks and KPIs ---------- */

const taskSchema = z.object({ employeeId: uuid, title: z.string().trim().min(2).max(160), description: z.string().trim().max(2000).default(''), dueDate: date.nullable().optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'), status: z.enum(['todo', 'in_progress', 'blocked', 'done']).default('todo') });

/** The person's own employee record, when they are one: anyone may move their own tasks along. */
async function ownEmployee(db: Queryable, ctx: RequestContext) {
  return ctx.userId ? (await db.query<{ id: string }>('SELECT id FROM hr_employees WHERE user_id = $1', [ctx.userId]))[0]?.id ?? null : null;
}

export async function listTasks(db: Queryable, ctx: RequestContext, query: unknown) {
  const q = parse(z.object({ employee: uuid.optional(), status: z.enum(['open', 'done', 'all']).default('open'), mine: z.enum(['1']).optional() }), query);
  if (q.mine) requireAnyStaff(ctx); else view(ctx);
  const own = await ownEmployee(db, ctx);
  const employee = q.mine ? own : q.employee ?? null;
  if (q.mine && !own) return [];
  return db.query(`SELECT t.id, t.title, t.description, t.priority, t.status, to_char(t.due_date, 'YYYY-MM-DD') AS "dueDate", to_char(t.completed_at, 'YYYY-MM-DD') AS "completedAt",
      t.employee_id AS "employeeId", e.full_name AS employee, e.department, (SELECT full_name FROM staff_accounts WHERE user_id = t.created_by) AS "createdBy"
    FROM hr_tasks t JOIN hr_employees e ON e.id = t.employee_id
    WHERE ($1::uuid IS NULL OR t.employee_id = $1::uuid) AND ($2 = 'all' OR ($2 = 'open' AND t.status <> 'done') OR ($2 = 'done' AND t.status = 'done'))
    ORDER BY t.status = 'done', t.due_date NULLS LAST, CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END LIMIT 500`, [employee, q.status]);
}

export async function saveTask(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  requireAnyStaff(ctx);
  const own = await ownEmployee(db, ctx);
  const b = parse(id ? taskSchema.partial() : taskSchema, body) as Record<string, unknown>;
  let me: string;
  if (id) {
    idOk(id, 'task');
    const t = (await db.query<{ employee_id: string }>('SELECT employee_id FROM hr_tasks WHERE id = $1', [id]))[0];
    if (!t) throw notFound('There is no such task.');
    // Managers set and change tasks; the person a task belongs to may move its status along.
    if (staffCan(ctx.staffRoles, 'admin.hr.manage')) me = ctx.userId!;
    else if (own && own === t.employee_id && Object.keys(body as object).every((k) => k === 'status')) me = ctx.userId!;
    else me = manage(ctx);
  } else me = manage(ctx);
  const cols: Record<string, string> = { employeeId: 'employee_id', title: 'title', description: 'description', dueDate: 'due_date', priority: 'priority', status: 'status' };
  const keys = Object.keys(cols).filter((k) => b[k] !== undefined && (!id || k in (body as object)));
  let target = id;
  if (!id) target = (await db.query<{ id: string }>(`INSERT INTO hr_tasks (${keys.map((k) => cols[k]).join(', ')}, created_by, completed_at) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}, $${keys.length + 1}, ${b.status === 'done' ? 'now()' : 'NULL'}) RETURNING id`, [...keys.map((k) => b[k] ?? null), me]))[0]!.id;
  else if (keys.length) {
    await db.query(`UPDATE hr_tasks SET ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [id, ...keys.map((k) => b[k] ?? null)]);
    await db.query(`UPDATE hr_tasks SET completed_at = CASE WHEN status = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END WHERE id = $1`, [id]);
  }
  await audit(db, me, id ? 'hr.task.updated' : 'hr.task.created', 'hr_task', target, { fields: keys });
  return { id: target };
}

export async function deleteTask(db: Queryable, ctx: RequestContext, id: string) {
  const me = manage(ctx);
  idOk(id, 'task');
  await db.query('DELETE FROM hr_tasks WHERE id = $1', [id]);
  await audit(db, me, 'hr.task.deleted', 'hr_task', id);
}

const kpiSchema = z.object({ employeeId: uuid, period: z.string().regex(/^\d{4}(-Q[1-4]|-\d{2}|-H[12]|-FY)$/, 'Use a period like 2026-Q4, 2026-12, 2026-H2 or 2026-FY.'), name: z.string().trim().min(2).max(120),
  target: z.number().finite(), actual: z.number().finite().nullable().optional(), unit: z.string().trim().max(20).default(''), direction: z.enum(['higher', 'lower']).default('higher'),
  weight: z.number().int().min(1).max(10).default(1), note: z.string().trim().max(400).default('') });

export async function listKpis(db: Queryable, ctx: RequestContext, query: unknown) {
  view(ctx);
  const q = parse(z.object({ period: z.string().max(10).optional(), employee: uuid.optional() }), query);
  const periods = (await db.query<{ period: string }>(`SELECT DISTINCT period FROM hr_kpis ORDER BY period DESC`)).map((r) => r.period);
  const period = q.period ?? (periods.includes(currentQuarter()) ? currentQuarter() : periods[0] ?? currentQuarter());
  const kpis = await db.query(`SELECT k.id, k.employee_id AS "employeeId", e.full_name AS employee, e.title, e.department, k.period, k.name, k.target::float, k.actual::float, k.unit, k.direction, k.weight, k.note, to_char(k.updated_at, 'YYYY-MM-DD') AS updated
     FROM hr_kpis k JOIN hr_employees e ON e.id = k.employee_id WHERE k.period = $1 AND ($2::uuid IS NULL OR k.employee_id = $2::uuid) ORDER BY e.department, e.full_name, k.name`, [period, q.employee ?? null]);
  return { period, periods: [...new Set([currentQuarter(), ...periods])].sort().reverse(), kpis };
}

export async function saveKpi(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = manage(ctx);
  const b = parse(id ? kpiSchema.partial() : kpiSchema, body) as Record<string, unknown>;
  const cols: Record<string, string> = { employeeId: 'employee_id', period: 'period', name: 'name', target: 'target', actual: 'actual', unit: 'unit', direction: 'direction', weight: 'weight', note: 'note' };
  const keys = Object.keys(cols).filter((k) => b[k] !== undefined && (!id || k in (body as object)));
  let target = id;
  if (!id) target = (await db.query<{ id: string }>(`INSERT INTO hr_kpis (${keys.map((k) => cols[k]).join(', ')}, updated_by) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}, $${keys.length + 1}) RETURNING id`, [...keys.map((k) => b[k] ?? null), me]))[0]!.id;
  else { idOk(id, 'KPI'); if (keys.length) { const r = await db.query(`UPDATE hr_kpis SET ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')}, updated_by = $${keys.length + 2}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...keys.map((k) => b[k] ?? null), me]); if (!r.length) throw notFound('There is no such KPI.'); } }
  await audit(db, me, id ? 'hr.kpi.updated' : 'hr.kpi.created', 'hr_kpi', target, { fields: keys });
  return { id: target };
}

export async function deleteKpi(db: Queryable, ctx: RequestContext, id: string) {
  const me = manage(ctx);
  idOk(id, 'KPI');
  await db.query('DELETE FROM hr_kpis WHERE id = $1', [id]);
  await audit(db, me, 'hr.kpi.deleted', 'hr_kpi', id);
}
