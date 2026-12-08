/**
 * The Founding Operations Team in the Admin Console: the organigram and its positions, and a dashboard for each of
 * the four positions over the data each one is responsible for, with the records only they keep.
 *
 * - The Operator (admin.ops.manage): finance, departments, people, procurement, inventory, documents, risks, milestones.
 * - The Dealmaker (admin.commercial.manage): the commercial pipeline, sponsorships, corporate accounts, revenue and commission.
 * - The Host (admin.events.plan): membership, guest relations and the planning of every experience.
 * - The Innovator (admin.tech.manage): application health, incidents, releases, the roadmap, AI and technology spend.
 *
 * Executive approvals (admin.ops.approve) cover agreements, commission plans, releases and experience budgets above
 * the Head of Operations' limit; nobody approves their own request. QÉRA composes briefings and drafts from the
 * records each role may see; nothing is sent until a person approves it.
 */
import { OPS_POSITIONS, OPS_TEAM, staffCan } from '@quintara/domain';
import type { StaffPermission } from '@quintara/domain';
import { z } from 'zod';
import { audit, requireAnyStaff, requireStaff, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable } from './db.ts';
import { conflict, forbidden, HttpError, notFound, validation } from './errors.ts';

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw validation(r.error.issues);
  return r.data;
}
const uuid = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.');
const money = z.number().int().min(0).max(1e13);
const idOk = (id: string, what: string) => { if (!uuid.safeParse(id).success) throw notFound(`There is no such ${what}.`); };
const can = (ctx: RequestContext, p: StaffPermission) => staffCan(ctx.staffRoles, p);
const opsView = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.ops.view', 'admin.hr.view']);

/** Inserts or updates a row from a camelCase body using a column map. */
async function upsert(db: Queryable, table: string, id: string | null, cols: Record<string, string>, body: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const keys = Object.keys(cols).filter((k) => body[k] !== undefined);
  const values = keys.map((k) => body[k] ?? null);
  const extraKeys = Object.keys(extra);
  if (id) {
    idOk(id, 'record');
    const sets = [...keys.map((k, i) => `${cols[k]} = $${i + 2}`), ...extraKeys.map((k, i) => `${k} = $${keys.length + i + 2}`)];
    if (!sets.length) return id;
    const r = await db.query<{ id: string }>(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1 RETURNING id`, [id, ...values, ...extraKeys.map((k) => extra[k])]);
    if (!r.length) throw notFound('There is no such record.');
    return id;
  }
  const names = [...keys.map((k) => cols[k]), ...extraKeys];
  const all = [...values, ...extraKeys.map((k) => extra[k])];
  return (await db.query<{ id: string }>(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, all))[0]!.id;
}
const n = (v: unknown) => Number(v ?? 0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const one = (rows: unknown[]) => (rows[0] ?? {}) as Record<string, any>;

/* ======================= The organigram ======================= */

export async function organigram(db: Queryable, ctx: RequestContext) {
  opsView(ctx);
  const departments = await db.query(`SELECT key, name, purpose FROM hr_departments ORDER BY position`);
  const positions = await db.query<Record<string, unknown> & { key: string }>(`
    SELECT p.key, p.title, p.department, p.reports_to AS "reportsTo", p.dotted_to AS "dottedTo", p.staff_role AS "staffRole", p.monthly_budget_minor::float AS "monthlyBudget",
      p.authority, p.escalates, p.spend_limit_minor::float AS "spendLimit", p.is_leadership AS "isLeadership", p.persona, p.pathway, p.status, p.job_id AS "jobId",
      e.id AS "employeeId", e.full_name AS holder, e.employee_number AS "employeeNumber"
    FROM hr_positions p LEFT JOIN hr_employees e ON e.id = p.employee_id ORDER BY p.position_order`);
  const profiles = Object.fromEntries(OPS_POSITIONS.map((p) => [p.key, { personaLine: p.personaLine, purpose: p.purpose, responsibilities: p.responsibilities, note: p.note ?? null, profile: p.profile, kpis: p.kpis,
    dashboard: p.dashboard, qera: p.qera, approvals: p.approvals, recruiting: p.recruiting, remuneration: p.remuneration ?? null, principle: p.principle, department: p.department, coordinatesThrough: p.coordinatesThrough ?? null }]));
  return { team: OPS_TEAM, departments, positions: positions.map((p) => ({ ...p, profile: profiles[p.key] ?? null })) };
}

/** Appointing someone to a position (or marking it vacant or recruiting): HR's decision, made on executive approval. */
export async function assignPosition(db: Queryable, ctx: RequestContext, key: string, body: unknown) {
  const me = requireStaff(ctx, 'admin.hr.manage');
  const b = parse(z.object({ employeeId: uuid.nullable().optional(), status: z.enum(['vacant', 'recruiting', 'filled', 'frozen']).optional() }), body);
  const status = b.employeeId ? 'filled' : b.status ?? (b.employeeId === null ? 'vacant' : undefined);
  const r = await db.query(`UPDATE hr_positions SET employee_id = CASE WHEN $2 THEN $3::uuid ELSE employee_id END, status = coalesce($4, status), updated_at = now() WHERE key = $1 AND NOT is_leadership RETURNING key`,
    [key, b.employeeId !== undefined, b.employeeId ?? null, status ?? null]);
  if (!r.length) throw notFound('There is no such position.');
  // The holder's job description and line manager follow the position.
  if (b.employeeId) {
    await db.query(`UPDATE hr_employees e SET job_id = coalesce(p.job_id, e.job_id), manager_id = coalesce((SELECT employee_id FROM hr_positions WHERE key = p.reports_to), e.manager_id), updated_at = now()
      FROM hr_positions p WHERE p.key = $1 AND e.id = $2`, [key, b.employeeId]);
  }
  await audit(db, me, 'ops.position.assigned', 'hr_position', null, { key, ...b });
}

/* ======================= The Operator: operations dashboard ======================= */

export async function operationsDashboard(db: Queryable, ctx: RequestContext) {
  requireStaffAny(ctx, ['admin.ops.manage', 'admin.ops.approve']);
  const month = new Date().toISOString().slice(0, 7);
  const [revenue, bills, departments, people, inventory, orders, experiences, documents, contracts, risks, milestones, approvals] = await Promise.all([
    db.query(`SELECT purpose, sum(amount_minor - refunded_minor)::float AS amount, count(*)::int AS n FROM payments WHERE status = 'paid' AND paid_at >= date_trunc('month', now()) GROUP BY 1 ORDER BY 2 DESC`),
    db.query(`SELECT count(*) FILTER (WHERE status = 'draft')::int AS "awaitingApproval", coalesce(sum(net_minor + vat_minor - paid_minor) FILTER (WHERE status = 'approved'), 0)::float AS "approvedUnpaid",
      count(*) FILTER (WHERE status = 'approved' AND due_date <= current_date + 14)::int AS "dueSoon" FROM fin_invoices WHERE kind = 'payable'`),
    db.query(`SELECT d.key, d.name, count(DISTINCT e.id)::int AS headcount,
        count(t.id) FILTER (WHERE t.status <> 'done')::int AS "openTasks", count(t.id) FILTER (WHERE t.status <> 'done' AND t.due_date < current_date)::int AS overdue
      FROM hr_departments d LEFT JOIN hr_positions p ON p.department = d.key LEFT JOIN hr_employees e ON e.id = p.employee_id AND e.status <> 'terminated' LEFT JOIN hr_tasks t ON t.employee_id = e.id
      GROUP BY d.key, d.name, d.position ORDER BY d.position`),
    db.query(`SELECT count(*) FILTER (WHERE status <> 'terminated')::int AS current, count(*) FILTER (WHERE status = 'onboarding')::int AS onboarding, count(*) FILTER (WHERE status = 'on_leave')::int AS "onLeave",
      (SELECT count(*) FROM hr_leave_requests WHERE status = 'pending')::int AS "pendingLeave" FROM hr_employees`),
    db.query(`SELECT id, title, stock, status FROM products WHERE status <> 'archived' AND stock <= 3 ORDER BY stock, title LIMIT 12`),
    db.query(`SELECT count(*) FILTER (WHERE status IN ('paid', 'preparing'))::int AS "toDispatch", count(*) FILTER (WHERE status = 'dispatched')::int AS "inTransit",
      coalesce(sum(total_minor) FILTER (WHERE status IN ('paid', 'preparing', 'dispatched', 'delivered') AND created_at >= date_trunc('month', now())), 0)::float AS "salesThisMonth" FROM orders`),
    db.query(`SELECT x.id, x.title, to_char(x.starts_at, 'YYYY-MM-DD') AS date, coalesce(p.stage, 'concept') AS stage, coalesce(p.budget_minor, 0)::float AS budget, p.budget_approved_at IS NOT NULL AS "budgetApproved",
        coalesce((SELECT sum(coalesce(actual_minor, estimate_minor)) FROM exp_budget_lines WHERE experience_id = x.id), 0)::float AS committed,
        coalesce((SELECT sum(b.seats * x.member_price_minor) FROM experience_bookings b WHERE b.experience_id = x.id AND b.status IN ('confirmed', 'attended')), 0)::float AS "ticketRevenue"
      FROM experiences x LEFT JOIN exp_plans p ON p.experience_id = x.id WHERE x.starts_at > now() - interval '30 days' AND x.status <> 'cancelled' ORDER BY x.starts_at LIMIT 12`),
    db.query(`SELECT id, title, category, to_char(expiry_date, 'YYYY-MM-DD') AS expiry FROM company_documents WHERE is_current AND expiry_date IS NOT NULL AND expiry_date <= current_date + 60 ORDER BY expiry_date LIMIT 10`),
    db.query(`SELECT count(*) FILTER (WHERE status IN ('draft', 'in_review'))::int AS drafting, count(*) FILTER (WHERE status = 'sent')::int AS "awaitingSignature" FROM legal_contracts`),
    db.query(`SELECT id, title, category, likelihood, impact, likelihood * impact AS score, mitigation, owner_position AS owner, status, to_char(review_on, 'YYYY-MM-DD') AS "reviewOn" FROM ops_risks WHERE status <> 'closed' ORDER BY likelihood * impact DESC LIMIT 20`),
    db.query(`SELECT id, title, horizon, department, to_char(due_on, 'YYYY-MM-DD') AS "dueOn", status, note FROM ops_milestones ORDER BY horizon, position, due_on NULLS LAST`),
    approvalsQueue(db),
  ]);
  const payroll = (await db.query(`SELECT period, status, gross_minor::float AS gross, employer_cost_minor::float AS "employerCost" FROM hr_payroll_batches ORDER BY period DESC LIMIT 1`))[0] ?? null;
  return { month, revenue, bills: one(bills), departments, people: one(people), inventory: { low: inventory, ...one(orders) } as Record<string, any> & { low: unknown[] }, experiences, documents, contracts: contracts[0], risks, milestones, payroll, approvals,
    payrollBudget: { monthlyGross: OPS_TEAM.monthlyGrossMinor, annualGross: OPS_TEAM.annualGrossMinor } };
}

/** Everything waiting on an executive decision. */
async function approvalsQueue(db: Queryable) {
  const [payroll, releases, plans, deals, budgets] = await Promise.all([
    db.query(`SELECT id, period AS title FROM hr_payroll_batches WHERE status = 'submitted'`),
    db.query(`SELECT id, title FROM tech_releases WHERE status = 'awaiting_approval'`),
    db.query(`SELECT id, 'Commission plan from ' || to_char(effective_from, 'YYYY-MM-DD') AS title FROM com_commission_plans WHERE status = 'proposed'`),
    db.query(`SELECT id, name AS title FROM com_opportunities WHERE stage = 'awaiting_approval'`),
    db.query(`SELECT p.experience_id AS id, x.title FROM exp_plans p JOIN experiences x ON x.id = p.experience_id WHERE p.budget_minor > 0 AND p.budget_approved_at IS NULL`),
  ]);
  return { payroll, releases, commissionPlans: plans, agreements: deals, experienceBudgets: budgets };
}

const milestoneSchema = z.object({ title: z.string().trim().min(3).max(200), horizon: z.enum(['year_1', 'year_2', 'year_3', 'year_4', 'year_5']).optional(), department: z.string().max(40).nullable().optional(),
  dueOn: date.nullable().optional(), status: z.enum(['planned', 'on_track', 'at_risk', 'done', 'deferred']).optional(), note: z.string().trim().max(1000).optional() });
export async function saveMilestone(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.ops.manage', 'admin.ops.approve']);
  const b = parse(id ? milestoneSchema.partial() : milestoneSchema, body);
  const rid = await upsert(db, 'ops_milestones', id, { title: 'title', horizon: 'horizon', department: 'department', dueOn: 'due_on', status: 'status', note: 'note' }, b, { updated_at: new Date().toISOString() });
  await audit(db, me, 'ops.milestone.saved', 'ops_milestone', rid, b);
  return { id: rid };
}

const riskSchema = z.object({ title: z.string().trim().min(3).max(200), category: z.enum(['financial', 'operational', 'compliance', 'reputational', 'technology', 'people', 'event', 'supplier']),
  likelihood: z.number().int().min(1).max(5), impact: z.number().int().min(1).max(5), mitigation: z.string().trim().max(2000).optional(), ownerPosition: z.string().max(60).nullable().optional(),
  status: z.enum(['open', 'mitigating', 'accepted', 'closed']).optional(), reviewOn: date.nullable().optional() });
export async function saveRisk(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.ops.manage', 'admin.ops.approve', 'admin.tech.manage']);
  const b = parse(id ? riskSchema.partial() : riskSchema, body);
  // The Technology & Product Manager keeps technology risks; the rest belong to Operations.
  if (!can(ctx, 'admin.ops.manage') && !can(ctx, 'admin.ops.approve') && b.category && b.category !== 'technology') throw forbidden('Operations keeps this register; you can add technology risks.');
  const rid = await upsert(db, 'ops_risks', id, { title: 'title', category: 'category', likelihood: 'likelihood', impact: 'impact', mitigation: 'mitigation', ownerPosition: 'owner_position', status: 'status', reviewOn: 'review_on' }, b, { updated_at: new Date().toISOString() });
  await audit(db, me, 'ops.risk.saved', 'ops_risk', rid, b);
  return { id: rid };
}

export async function listProcedures(db: Queryable, ctx: RequestContext) {
  opsView(ctx);
  return db.query(`SELECT p.id, p.title, p.department, d.name AS "departmentName", p.body, p.version, p.status, to_char(p.updated_at, 'YYYY-MM-DD') AS updated, (SELECT full_name FROM staff_accounts WHERE user_id = p.approved_by) AS "approvedBy"
    FROM ops_procedures p JOIN hr_departments d ON d.key = p.department WHERE p.status <> 'retired' ORDER BY d.position, p.title`);
}
export async function saveProcedure(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.ops.manage', 'admin.ops.approve']);
  const b = parse(z.object({ title: z.string().trim().min(3).max(200), department: z.string().max(40), body: z.string().trim().max(20000).default('') }), body);
  // An approved procedure that changes goes back to draft, as a new version.
  const rid = id
    ? (await db.query<{ id: string }>(`UPDATE ops_procedures SET title = $2, department = $3, body = $4, version = version + CASE WHEN status = 'approved' THEN 1 ELSE 0 END, status = 'draft', approved_by = NULL, approved_at = NULL, updated_by = $5, updated_at = now() WHERE id = $1 RETURNING id`, [id, b.title, b.department, b.body, me]))[0]?.id
    : (await db.query<{ id: string }>(`INSERT INTO ops_procedures (title, department, body, updated_by) VALUES ($1, $2, $3, $4) RETURNING id`, [b.title, b.department, b.body, me]))[0]!.id;
  if (!rid) throw notFound('There is no such procedure.');
  await audit(db, me, 'ops.procedure.saved', 'ops_procedure', rid, { title: b.title });
  return { id: rid };
}
export async function approveProcedure(db: Queryable, ctx: RequestContext, id: string) {
  const me = requireStaff(ctx, 'admin.ops.approve');
  idOk(id, 'procedure');
  const r = await db.query(`UPDATE ops_procedures SET status = 'approved', approved_by = $2, approved_at = now() WHERE id = $1 AND status = 'draft' AND updated_by IS DISTINCT FROM $2 RETURNING id`, [id, me]);
  if (!r.length) throw conflict('Only a draft someone else wrote can be approved.');
  await audit(db, me, 'ops.procedure.approved', 'ops_procedure', id, null);
}

/* ======================= The Dealmaker: commercial ======================= */

const commercial = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.commercial.manage', 'admin.ops.approve']);
const OPP_KINDS = ['partnership', 'sponsorship', 'corporate_membership', 'maison_retail', 'international', 'brand_activation', 'listing'] as const;
const OPP_STAGES = ['prospect', 'qualified', 'proposal', 'negotiation', 'awaiting_approval', 'won', 'lost', 'dormant'] as const;

export async function commercialDashboard(db: Queryable, ctx: RequestContext) {
  commercial(ctx);
  const [pipeline, revenue, partners, corporate, followUps, recent, plans, markets] = await Promise.all([
    db.query(`SELECT stage, kind, count(*)::int AS n, sum(value_minor)::float AS value, sum(value_minor * probability / 100.0)::float AS weighted, sum(benefit_value_minor)::float AS benefits FROM com_opportunities GROUP BY 1, 2`),
    db.query(`SELECT kind, sum(amount_minor) FILTER (WHERE received_on >= date_trunc('month', current_date))::float AS month, sum(amount_minor) FILTER (WHERE received_on >= date_trunc('year', current_date))::float AS year,
      sum(commission_minor) FILTER (WHERE received_on >= date_trunc('year', current_date))::float AS commission FROM com_revenue GROUP BY 1`),
    db.query(`SELECT count(*) FILTER (WHERE status = 'published')::int AS live, (SELECT count(*) FROM privileges)::int AS privileges,
      (SELECT count(*) FROM com_opportunities WHERE stage = 'won' AND renewal_on <= current_date + 60)::int AS "renewalsDue" FROM partners`),
    db.query(`SELECT count(*) FILTER (WHERE status = 'active')::int AS active, count(*)::int AS total FROM corporate_accounts`),
    db.query(`SELECT a.id, a.summary, to_char(a.due_on, 'YYYY-MM-DD') AS "dueOn", o.id AS "opportunityId", o.name FROM com_activities a JOIN com_opportunities o ON o.id = a.opportunity_id
      WHERE NOT a.done AND a.due_on <= current_date + 7 ORDER BY a.due_on LIMIT 20`),
    db.query(`SELECT id, name, kind, stage, value_minor::float AS value, probability, city, country, to_char(next_step_on, 'YYYY-MM-DD') AS "nextStepOn", next_step AS "nextStep" FROM com_opportunities ORDER BY updated_at DESC LIMIT 60`),
    db.query(`SELECT id, rates, to_char(effective_from, 'YYYY-MM-DD') AS "effectiveFrom", status, note FROM com_commission_plans ORDER BY created_at DESC LIMIT 5`),
    db.query(`SELECT country, city, count(*)::int AS n, sum(value_minor)::float AS value FROM com_opportunities WHERE stage NOT IN ('lost', 'dormant') AND (country <> 'South Africa' OR city IN ('Johannesburg', 'Durban')) GROUP BY 1, 2 ORDER BY 4 DESC`),
  ]);
  const closed = pipeline.filter((p: Record<string, unknown>) => p.stage === 'won' || p.stage === 'lost');
  const won = closed.filter((p: Record<string, unknown>) => p.stage === 'won').reduce((s: number, p: Record<string, unknown>) => s + n(p.n), 0);
  const conversion = closed.length ? Math.round((won / closed.reduce((s: number, p: Record<string, unknown>) => s + n(p.n), 0)) * 1000) / 10 : null;
  return { pipeline, revenue, partners: one(partners), corporate: one(corporate), followUps, opportunities: recent, commissionPlans: plans, markets, conversion };
}

const oppSchema = z.object({
  name: z.string().trim().min(2).max(160), kind: z.enum(OPP_KINDS), sector: z.string().trim().max(60).optional(), city: z.string().trim().max(60).optional(), country: z.string().trim().max(60).optional(),
  contactName: z.string().trim().max(120).optional(), contactRole: z.string().trim().max(120).optional(), contactEmail: z.string().trim().max(160).optional(),
  stage: z.enum(OPP_STAGES).optional(), valueMinor: money.optional(), probability: z.number().int().min(0).max(100).optional(), memberBenefit: z.string().trim().max(500).optional(),
  benefitValueMinor: money.optional(), experienceId: uuid.nullable().optional(), partnerId: uuid.nullable().optional(), corporateAccountId: uuid.nullable().optional(),
  nextStep: z.string().trim().max(300).optional(), nextStepOn: date.nullable().optional(), lostReason: z.string().trim().max(300).optional(), renewalOn: date.nullable().optional(),
});
const OPP_COLS = { name: 'name', kind: 'kind', sector: 'sector', city: 'city', country: 'country', contactName: 'contact_name', contactRole: 'contact_role', contactEmail: 'contact_email', stage: 'stage',
  valueMinor: 'value_minor', probability: 'probability', memberBenefit: 'member_benefit', benefitValueMinor: 'benefit_value_minor', experienceId: 'experience_id', partnerId: 'partner_id',
  corporateAccountId: 'corporate_account_id', nextStep: 'next_step', nextStepOn: 'next_step_on', lostReason: 'lost_reason', renewalOn: 'renewal_on' };

export async function saveOpportunity(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = requireStaff(ctx, 'admin.commercial.manage');
  const b = parse(id ? oppSchema.partial() : oppSchema, body);
  // An agreement is signed by executive management: the team brings it to "awaiting approval"; it becomes won on approval.
  if (b.stage === 'won') throw forbidden('Executive management signs agreements: move it to "awaiting approval".');
  const rid = await upsert(db, 'com_opportunities', id, OPP_COLS, b, id ? { updated_at: new Date().toISOString() } : { owner_id: me });
  await audit(db, me, id ? 'commercial.opportunity.updated' : 'commercial.opportunity.created', 'com_opportunity', rid, { stage: b.stage, kind: b.kind });
  return { id: rid };
}

export async function getOpportunity(db: Queryable, ctx: RequestContext, id: string) {
  commercial(ctx);
  idOk(id, 'opportunity');
  const o = (await db.query(`SELECT o.*, o.value_minor::float AS "valueMinor", o.benefit_value_minor::float AS "benefitValueMinor", to_char(o.next_step_on, 'YYYY-MM-DD') AS "nextStepOn", to_char(o.renewal_on, 'YYYY-MM-DD') AS "renewalOn",
      (SELECT full_name FROM staff_accounts WHERE user_id = o.owner_id) AS owner, (SELECT full_name FROM staff_accounts WHERE user_id = o.approved_by) AS "approvedBy" FROM com_opportunities o WHERE o.id = $1`, [id]))[0];
  if (!o) throw notFound('There is no such opportunity.');
  const activities = await db.query(`SELECT id, kind, summary, to_char(due_on, 'YYYY-MM-DD') AS "dueOn", done, to_char(created_at, 'YYYY-MM-DD') AS created, (SELECT full_name FROM staff_accounts WHERE user_id = a.by_user) AS by FROM com_activities a WHERE opportunity_id = $1 ORDER BY created_at DESC`, [id]);
  const revenue = await db.query(`SELECT id, description, to_char(received_on, 'YYYY-MM-DD') AS "receivedOn", amount_minor::float AS amount, commission_minor::float AS commission FROM com_revenue WHERE opportunity_id = $1 ORDER BY received_on DESC`, [id]);
  return { ...o, activities, revenue };
}

export async function addActivity(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const me = requireStaff(ctx, 'admin.commercial.manage');
  idOk(id, 'opportunity');
  const b = parse(z.object({ kind: z.enum(['note', 'call', 'meeting', 'email', 'proposal', 'hosted', 'follow_up']), summary: z.string().trim().min(1).max(2000), dueOn: date.nullable().optional() }), body);
  const aid = (await db.query<{ id: string }>(`INSERT INTO com_activities (opportunity_id, kind, summary, due_on, done, by_user) SELECT $1, $2, $3, $4, $5, $6 WHERE EXISTS (SELECT 1 FROM com_opportunities WHERE id = $1) RETURNING id`,
    [id, b.kind, b.summary, b.dueOn ?? null, b.kind !== 'follow_up', me]))[0]?.id;
  if (!aid) throw notFound('There is no such opportunity.');
  await db.query(`UPDATE com_opportunities SET updated_at = now() WHERE id = $1`, [id]);
  return { id: aid };
}

export async function completeActivity(db: Queryable, ctx: RequestContext, id: string) {
  requireStaff(ctx, 'admin.commercial.manage');
  idOk(id, 'activity');
  await db.query(`UPDATE com_activities SET done = true WHERE id = $1`, [id]);
}

/** Executive sign-off on an agreement: approve (won) or send back to negotiation. */
export async function decideOpportunity(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const me = requireStaff(ctx, 'admin.ops.approve');
  idOk(id, 'opportunity');
  const b = parse(z.object({ decision: z.enum(['approve', 'return']), note: z.string().trim().max(300).default('') }), body);
  const r = await db.query(`UPDATE com_opportunities SET stage = $2, approved_by = CASE WHEN $2 = 'won' THEN $3::uuid END, approved_at = CASE WHEN $2 = 'won' THEN now() END, updated_at = now()
    WHERE id = $1 AND stage = 'awaiting_approval' AND owner_id IS DISTINCT FROM $3 RETURNING id`, [id, b.decision === 'approve' ? 'won' : 'negotiation', me]);
  if (!r.length) throw conflict('Only an agreement awaiting approval, brought by someone else, can be decided.');
  await db.query(`INSERT INTO com_activities (opportunity_id, kind, summary, by_user) VALUES ($1, 'note', $2, $3)`, [id, b.decision === 'approve' ? `Approved by executive management. ${b.note}`.trim() : `Returned for negotiation: ${b.note}`, me]);
  await audit(db, me, `commercial.agreement.${b.decision}`, 'com_opportunity', id, b);
}

/** Commission plans: proposed by HR or the commercial lead, approved separately by executive management. */
export async function proposeCommissionPlan(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.hr.manage', 'admin.commercial.manage', 'admin.ops.approve']);
  const b = parse(z.object({ employeeId: uuid.nullable().optional(), rates: z.partialRecord(z.enum(OPP_KINDS), z.number().min(0).max(50)), effectiveFrom: date, note: z.string().trim().max(500).default('') }), body);
  if (!Object.keys(b.rates).length) throw new HttpError(400, 'Give at least one rate.');
  const id = (await db.query<{ id: string }>(`INSERT INTO com_commission_plans (employee_id, rates, effective_from, proposed_by, note) VALUES ($1, $2::jsonb, $3, $4, $5) RETURNING id`, [b.employeeId ?? null, JSON.stringify(b.rates), b.effectiveFrom, me, b.note]))[0]!.id;
  await audit(db, me, 'commercial.commission_plan.proposed', 'com_commission_plan', id, b);
  return { id };
}

export async function approveCommissionPlan(db: Queryable, ctx: RequestContext, id: string) {
  const me = requireStaff(ctx, 'admin.ops.approve');
  idOk(id, 'commission plan');
  const p = (await db.query<{ employee_id: string | null; status: string; proposed_by: string | null }>(`SELECT employee_id, status, proposed_by FROM com_commission_plans WHERE id = $1`, [id]))[0];
  if (!p) throw notFound('There is no such commission plan.');
  if (p.status !== 'proposed') throw conflict('Only a proposed plan can be approved.');
  if (p.proposed_by === me) throw forbidden('A plan is approved by someone other than the person who proposed it.');
  if (p.employee_id && (await db.query(`SELECT 1 FROM hr_employees WHERE id = $1 AND user_id = $2`, [p.employee_id, me])).length) throw forbidden('Nobody approves their own commission.');
  await db.query(`UPDATE com_commission_plans SET status = 'retired' WHERE status = 'approved' AND employee_id IS NOT DISTINCT FROM $1`, [p.employee_id]);
  await db.query(`UPDATE com_commission_plans SET status = 'approved', approved_by = $2, approved_at = now() WHERE id = $1`, [id, me]);
  await audit(db, me, 'commercial.commission_plan.approved', 'com_commission_plan', id, null);
}

/**
 * Revenue actually received, recorded by Finance or Operations (never by the person earning commission on it). The
 * commission is worked out from the approved plan for whoever owns the opportunity, and paid through payroll.
 */
export async function recordRevenue(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.finance.post', 'admin.ops.manage']);
  const b = parse(z.object({ opportunityId: uuid.nullable().optional(), kind: z.enum(OPP_KINDS), description: z.string().trim().min(2).max(300), receivedOn: date, amountMinor: z.number().int().min(1).max(1e13), qualifying: z.boolean().default(true) }), body);
  let plan: { id: string; rates: Record<string, number> } | undefined;
  if (b.opportunityId && b.qualifying) {
    const owner = (await db.query<{ owner_id: string | null }>(`SELECT owner_id FROM com_opportunities WHERE id = $1`, [b.opportunityId]))[0];
    if (!owner) throw notFound('There is no such opportunity.');
    if (owner.owner_id === me) throw forbidden('Revenue on your own opportunities is recorded by someone else.');
    plan = (await db.query<{ id: string; rates: Record<string, number> }>(`SELECT cp.id, cp.rates FROM com_commission_plans cp JOIN hr_employees e ON e.id = cp.employee_id
      WHERE cp.status = 'approved' AND cp.effective_from <= $2 AND e.user_id = $1 ORDER BY cp.effective_from DESC LIMIT 1`, [owner.owner_id, b.receivedOn]))[0];
  }
  const rate = plan ? Number((typeof plan.rates === 'string' ? JSON.parse(plan.rates) : plan.rates)[b.kind] ?? 0) : 0;
  const commission = Math.round((b.amountMinor * rate) / 100);
  const id = (await db.query<{ id: string }>(`INSERT INTO com_revenue (opportunity_id, kind, description, received_on, amount_minor, qualifying, commission_minor, plan_id, recorded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [b.opportunityId ?? null, b.kind, b.description, b.receivedOn, b.amountMinor, b.qualifying, commission, plan?.id ?? null, me]))[0]!.id;
  await audit(db, me, 'commercial.revenue.recorded', 'com_revenue', id, { amount: b.amountMinor, commission });
  return { id, commissionMinor: commission, ratePct: rate };
}

/* ======================= The Innovator: technology ======================= */

const tech = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.tech.manage', 'admin.ops.approve']);

export async function technologyDashboard(db: Queryable, ctx: RequestContext) {
  tech(ctx);
  const started = Date.now();
  await db.query('SELECT 1');
  const dbMs = Date.now() - started;
  const [ai, payments, incidents, mttr, releases, roadmap, vendors, email, security, support] = await Promise.all([
    db.query(`SELECT count(*)::int AS calls, count(*) FILTER (WHERE NOT ok)::int AS failed, coalesce(avg(latency_ms), 0)::int AS "avgLatency", coalesce(sum(cost_micro), 0)::float / 1e6 AS "costUsd",
      count(DISTINCT user_id)::int AS users FROM qera_model_calls WHERE created_at > now() - interval '30 days'`),
    db.query(`SELECT count(*) FILTER (WHERE status = 'paid')::int AS paid, count(*) FILTER (WHERE status = 'failed')::int AS failed, count(*) FILTER (WHERE status = 'pending' AND created_at < now() - interval '1 hour')::int AS stuck
      FROM payments WHERE created_at > now() - interval '30 days'`),
    db.query(`SELECT id, kind, title, detail, root_cause, resolution, system, severity, status, to_char(opened_at, 'YYYY-MM-DD HH24:MI') AS opened FROM tech_incidents WHERE status NOT IN ('resolved', 'closed') ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, opened_at`),
    db.query(`SELECT coalesce(avg(extract(epoch FROM resolved_at - opened_at) / 3600), 0)::float AS hours, count(*)::int AS n FROM tech_incidents WHERE resolved_at > now() - interval '90 days'`),
    db.query(`SELECT id, title, systems, version, notes, rollback_plan, risk, tests_passed AS "testsPassed", status, to_char(planned_for, 'YYYY-MM-DD HH24:MI') AS "plannedFor", to_char(deployed_at, 'YYYY-MM-DD') AS "deployedAt",
      (SELECT full_name FROM staff_accounts WHERE user_id = r.requested_by) AS "requestedBy", (SELECT full_name FROM staff_accounts WHERE user_id = r.approved_by) AS "approvedBy" FROM tech_releases r ORDER BY created_at DESC LIMIT 20`),
    db.query(`SELECT id, title, area, quarter, status, impact, hours_saved_month::float AS "hoursSaved" FROM tech_roadmap WHERE status <> 'dropped' ORDER BY quarter, position, title`),
    db.query(`SELECT id, name, category, monthly_cost_minor::float AS "monthlyCost", trim(currency) AS currency, to_char(renews_on, 'YYYY-MM-DD') AS "renewsOn", account_owner AS "accountOwner", status, notes FROM tech_vendors WHERE status <> 'ended' ORDER BY category, name`),
    db.query(`SELECT count(*) FILTER (WHERE status = 'failed')::int AS failed, count(*) FILTER (WHERE status = 'pending')::int AS pending FROM email_outbox WHERE created_at > now() - interval '7 days'`),
    db.query(`SELECT count(*)::int AS staff, count(m.user_id)::int AS "withTwoFactor" FROM staff_accounts s LEFT JOIN user_mfa m ON m.user_id = s.user_id`),
    db.query(`SELECT count(*) FILTER (WHERE kind = 'support' AND status NOT IN ('resolved', 'closed'))::int AS "openTickets", count(*) FILTER (WHERE kind IN ('security', 'vulnerability') AND status NOT IN ('resolved', 'closed'))::int AS "openSecurity" FROM tech_incidents`),
  ]);
  const p = payments[0] as { paid: number; failed: number };
  return {
    health: { api: 'ok', databaseMs: dbMs, checkedAt: new Date().toISOString() },
    ai: one(ai), payments: { ...one(payments), successRate: p.paid + p.failed ? Math.round((p.paid / (p.paid + p.failed)) * 1000) / 10 : null },
    incidents, resolution: one(mttr), releases, roadmap, vendors, email: one(email), security: one(security), support: one(support),
    spend: { monthlyZar: vendors.filter((v: Record<string, unknown>) => v.currency === 'ZAR').reduce((s: number, v: Record<string, unknown>) => s + n(v.monthlyCost), 0) },
    hoursSaved: roadmap.filter((r: Record<string, unknown>) => r.status === 'shipped').reduce((s: number, r: Record<string, unknown>) => s + n(r.hoursSaved), 0),
  };
}

const incidentSchema = z.object({ kind: z.enum(['incident', 'security', 'support', 'vulnerability']), title: z.string().trim().min(3).max(200), detail: z.string().trim().max(5000).optional(),
  system: z.enum(['web', 'ios', 'android', 'admin', 'api', 'database', 'qera', 'payments', 'partner_portal', 'maison', 'email', 'other']).optional(), severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  status: z.enum(['open', 'investigating', 'mitigated', 'resolved', 'closed']).optional(), rootCause: z.string().trim().max(3000).optional(), resolution: z.string().trim().max(3000).optional() });

/** Anyone on staff can report a technical problem; the technology lead works it. */
export async function saveIncident(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = id ? requireStaff(ctx, 'admin.tech.manage') : requireAnyStaff(ctx);
  const b = parse(id ? incidentSchema.partial() : incidentSchema, body);
  const extra: Record<string, unknown> = id ? {} : { reported_by: me };
  if (b.status === 'resolved' || b.status === 'closed') extra.resolved_at = new Date().toISOString();
  const rid = await upsert(db, 'tech_incidents', id, { kind: 'kind', title: 'title', detail: 'detail', system: 'system', severity: 'severity', status: 'status', rootCause: 'root_cause', resolution: 'resolution' }, b, extra);
  await audit(db, me, id ? 'tech.incident.updated' : 'tech.incident.reported', 'tech_incident', rid, { status: b.status, severity: b.severity });
  return { id: rid };
}

const releaseSchema = z.object({ title: z.string().trim().min(3).max(200), systems: z.array(z.string().max(30)).max(12).optional(), version: z.string().trim().max(40).optional(), notes: z.string().trim().max(10000).optional(),
  risk: z.enum(['standard', 'database', 'payments', 'security']).optional(), testsPassed: z.boolean().optional(), rollbackPlan: z.string().trim().max(3000).optional(), plannedFor: z.string().max(40).nullable().optional() });
export async function saveRelease(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = requireStaff(ctx, 'admin.tech.manage');
  const b = parse(id ? releaseSchema.partial() : releaseSchema, body);
  if (id && !(await db.query(`SELECT 1 FROM tech_releases WHERE id = $1 AND status IN ('draft', 'awaiting_approval')`, [id])).length) throw conflict('An approved release cannot change; raise a new one.');
  // A change to a release awaiting approval sends it back to draft.
  const rid = await upsert(db, 'tech_releases', id, { title: 'title', systems: 'systems', version: 'version', notes: 'notes', risk: 'risk', testsPassed: 'tests_passed', rollbackPlan: 'rollback_plan', plannedFor: 'planned_for' }, b,
    id ? { status: 'draft' } : { requested_by: me });
  await audit(db, me, 'tech.release.saved', 'tech_release', rid, { title: b.title, risk: b.risk });
  return { id: rid };
}

export async function moveRelease(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  idOk(id, 'release');
  const b = parse(z.object({ action: z.enum(['submit', 'approve', 'return', 'deployed', 'rolled_back', 'cancel']), note: z.string().trim().max(500).optional() }), body);
  const r = (await db.query<{ status: string; requested_by: string | null; tests_passed: boolean; rollback_plan: string; risk: string }>(`SELECT status, requested_by, tests_passed, rollback_plan, risk FROM tech_releases WHERE id = $1`, [id]))[0];
  if (!r) throw notFound('There is no such release.');
  let me: string;
  const go = async (from: string[], to: string, extra = '') => {
    if (!from.includes(r.status)) throw conflict(`A ${r.status.replace('_', ' ')} release cannot be moved that way.`);
    await db.query(`UPDATE tech_releases SET status = $2${extra} WHERE id = $1`, extra.includes('$3') ? [id, to, me] : [id, to]);
  };
  if (b.action === 'approve' || b.action === 'return') {
    me = requireStaff(ctx, 'admin.ops.approve');
    if (r.requested_by === me) throw forbidden('A release is approved by someone other than the person who requested it.');
    if (b.action === 'approve') await go(['awaiting_approval'], 'approved', ', approved_by = $3, approved_at = now()');
    else await go(['awaiting_approval'], 'draft');
  } else {
    me = requireStaff(ctx, 'admin.tech.manage');
    if (b.action === 'submit') {
      if (!r.tests_passed) throw new HttpError(400, 'Record that the tests have passed before asking for approval.');
      if (r.risk !== 'standard' && !r.rollback_plan) throw new HttpError(400, 'A database, payments or security release needs a rollback plan.');
      await go(['draft'], 'awaiting_approval');
    } else if (b.action === 'deployed') await go(['approved'], 'deployed', ', deployed_at = now()');
    else if (b.action === 'rolled_back') await go(['deployed'], 'rolled_back');
    else await go(['draft', 'awaiting_approval', 'approved'], 'cancelled');
  }
  await audit(db, me, `tech.release.${b.action}`, 'tech_release', id, b);
}

const roadmapSchema = z.object({ title: z.string().trim().min(3).max(200), area: z.enum(['product', 'qera', 'payments', 'infrastructure', 'security', 'experiences', 'maison', 'internal']).optional(),
  quarter: z.string().regex(/^\d{4}-Q[1-4]$/, 'Use a quarter like 2027-Q1.'), status: z.enum(['idea', 'planned', 'in_progress', 'shipped', 'dropped']).optional(), impact: z.string().trim().max(1000).optional(), hoursSavedMonth: z.number().min(0).max(1000).optional() });
export async function saveRoadmapItem(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = requireStaff(ctx, 'admin.tech.manage');
  const b = parse(id ? roadmapSchema.partial() : roadmapSchema, body);
  const rid = await upsert(db, 'tech_roadmap', id, { title: 'title', area: 'area', quarter: 'quarter', status: 'status', impact: 'impact', hoursSavedMonth: 'hours_saved_month' }, b);
  await audit(db, me, 'tech.roadmap.saved', 'tech_roadmap', rid, b);
  return { id: rid };
}

const vendorSchema = z.object({ name: z.string().trim().min(2).max(120), category: z.enum(['hosting', 'database', 'ai', 'payments', 'email', 'analytics', 'app_store', 'contractor', 'security', 'software', 'other']),
  monthlyCostMinor: money.optional(), currency: z.string().length(3).optional(), renewsOn: date.nullable().optional(), accountOwner: z.string().trim().max(120).optional(), status: z.enum(['evaluating', 'active', 'ending', 'ended']).optional(), notes: z.string().trim().max(1000).optional() });
export async function saveVendor(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.tech.manage', 'admin.ops.manage']);
  const b = parse(id ? vendorSchema.partial() : vendorSchema, body);
  const rid = await upsert(db, 'tech_vendors', id, { name: 'name', category: 'category', monthlyCostMinor: 'monthly_cost_minor', currency: 'currency', renewsOn: 'renews_on', accountOwner: 'account_owner', status: 'status', notes: 'notes' }, b);
  await audit(db, me, 'tech.vendor.saved', 'tech_vendor', rid, b);
  return { id: rid };
}

/* ======================= The Host: membership and experiences ======================= */

const host = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.events.plan', 'admin.ops.approve']);
const planner = (ctx: RequestContext) => requireStaff(ctx, 'admin.events.plan');

export async function experiencesDashboard(db: Queryable, ctx: RequestContext) {
  host(ctx);
  const [membership, upcoming, recent, guestRelations, followUps] = await Promise.all([
    db.query(`SELECT (SELECT count(*) FROM membership_applications WHERE status IN ('submitted', 'under_review', 'interview'))::int AS "applicationsWaiting",
      (SELECT count(*) FROM members WHERE joined_at > now() - interval '30 days')::int AS "newMembers30",
      (SELECT count(*) FROM members WHERE status = 'active')::int AS "activeMembers",
      (SELECT count(*) FROM memberships WHERE status IN ('active', 'expiring') AND ends_at BETWEEN now() AND now() + interval '30 days')::int AS "renewalsDue30",
      (SELECT count(*) FROM memberships WHERE status = 'expired' AND updated_at > now() - interval '30 days')::int AS "lapsed30",
      (SELECT count(*) FROM charter_designations)::int AS charter,
      (SELECT count(*) FROM concierge_requests WHERE status NOT IN ('completed', 'cancelled'))::int AS "openConcierge"`),
    db.query(`SELECT x.id, x.title, to_char(x.starts_at, 'YYYY-MM-DD HH24:MI') AS "startsAt", x.venue_name AS venue, x.capacity, x.status, coalesce(p.stage, 'concept') AS stage,
        coalesce(p.budget_minor, 0)::float AS budget, p.budget_approved_at IS NOT NULL AS "budgetApproved",
        coalesce((SELECT sum(coalesce(actual_minor, estimate_minor)) FROM exp_budget_lines WHERE experience_id = x.id), 0)::float AS committed,
        (SELECT count(*) FROM experience_bookings b WHERE b.experience_id = x.id AND b.status IN ('confirmed', 'attended'))::int AS confirmed,
        (SELECT count(*) FROM experience_bookings b WHERE b.experience_id = x.id AND b.status IN ('applied', 'waitlisted'))::int AS pending,
        (SELECT count(*) FROM exp_checklist c WHERE c.experience_id = x.id)::int AS "checklistTotal", (SELECT count(*) FROM exp_checklist c WHERE c.experience_id = x.id AND c.done_at IS NOT NULL)::int AS "checklistDone",
        (SELECT count(*) FROM exp_suppliers s WHERE s.experience_id = x.id AND s.status <> 'confirmed' AND s.status <> 'declined')::int AS "suppliersPending"
      FROM experiences x LEFT JOIN exp_plans p ON p.experience_id = x.id WHERE x.starts_at > now() - interval '1 day' AND x.status <> 'cancelled' ORDER BY x.starts_at LIMIT 20`),
    db.query(`SELECT x.id, x.title, to_char(x.starts_at, 'YYYY-MM-DD') AS date,
        (SELECT count(*) FROM experience_bookings b WHERE b.experience_id = x.id AND b.status = 'attended')::int AS attended,
        (SELECT count(*) FROM experience_bookings b WHERE b.experience_id = x.id AND b.status IN ('confirmed', 'attended'))::int AS confirmed,
        (SELECT avg(rating) FROM exp_feedback f WHERE f.experience_id = x.id)::float AS rating, (SELECT count(*) FROM exp_feedback f WHERE f.experience_id = x.id)::int AS responses,
        (SELECT (100.0 * (count(*) FILTER (WHERE recommend >= 9) - count(*) FILTER (WHERE recommend <= 6)) / nullif(count(recommend), 0)) FROM exp_feedback f WHERE f.experience_id = x.id)::float AS nps,
        coalesce(p.budget_minor, 0)::float AS budget, coalesce((SELECT sum(coalesce(actual_minor, estimate_minor)) FROM exp_budget_lines WHERE experience_id = x.id), 0)::float AS spent,
        coalesce((SELECT sum(b.seats * x.member_price_minor) FROM experience_bookings b WHERE b.experience_id = x.id AND b.status IN ('confirmed', 'attended')), 0)::float AS revenue,
        (SELECT count(*) FROM exp_guest_notes g WHERE g.experience_id = x.id AND g.opportunity <> '')::int AS opportunities
      FROM experiences x LEFT JOIN exp_plans p ON p.experience_id = x.id WHERE x.starts_at <= now() AND x.starts_at > now() - interval '365 days' ORDER BY x.starts_at DESC LIMIT 20`),
    db.query(`SELECT count(*) FILTER (WHERE vip)::int AS vip, count(*) FILTER (WHERE opportunity <> '')::int AS opportunities, count(*) FILTER (WHERE requests <> '' OR dietary <> '')::int AS "specialRequests" FROM exp_guest_notes`),
    db.query(`SELECT x.id, x.title FROM experiences x LEFT JOIN exp_plans p ON p.experience_id = x.id WHERE x.starts_at < now() AND x.starts_at > now() - interval '45 days' AND coalesce(p.stage, 'concept') NOT IN ('reviewed') ORDER BY x.starts_at DESC`),
  ]);
  const totals = recent.reduce((s: { att: number; conf: number }, r: Record<string, unknown>) => ({ att: s.att + n(r.attended), conf: s.conf + n(r.confirmed) }), { att: 0, conf: 0 });
  const rated = recent.filter((r: Record<string, unknown>) => r.rating !== null);
  return {
    membership: one(membership), upcoming, recent, guestRelations: guestRelations[0], awaitingReview: followUps,
    analytics: { attendanceRate: totals.conf ? Math.round((totals.att / totals.conf) * 1000) / 10 : null, satisfaction: rated.length ? Math.round((rated.reduce((s: number, r: Record<string, unknown>) => s + n(r.rating), 0) / rated.length) * 10) / 10 : null },
  };
}

const DEFAULT_CHECKLIST: readonly [string, string, number][] = [
  ['planning', 'Concept, programme and guest list agreed with executive and creative leadership', -42],
  ['planning', 'Budget submitted to the Head of Operations', -35],
  ['planning', 'Venue, hospitality partners and suppliers confirmed in writing', -28],
  ['inspection', 'Venue inspection: access, sound, lighting, bathrooms, accessibility, weather plan', -21],
  ['inspection', 'Insurance, permits and supplier contracts checked by Operations', -14],
  ['pre_event', 'Invitations sent; RSVPs and special requests chased', -14],
  ['pre_event', 'Seating plan and VIP notes finalised; host briefing pack ready', -3],
  ['pre_event', 'Run of show shared with suppliers and the team; arrival times confirmed', -2],
  ['pre_event', 'Pre-event quality assurance walk-through', -1],
  ['day_of', 'Check-in ready (digital list and tickets); welcome team briefed', 0],
  ['day_of', 'Guests welcomed personally; introductions made', 0],
  ['day_of', 'Departures, transport and lost property handled', 0],
  ['post_event', 'Thank-you messages sent and feedback requested', 1],
  ['post_event', 'Supplier invoices reconciled against the budget', 7],
  ['post_event', 'Post-event report: attendance, feedback, budget, opportunities', 7],
];

async function experienceOk(db: Queryable, id: string) {
  idOk(id, 'experience');
  const x = (await db.query<{ id: string; title: string; starts_at: string }>(`SELECT id, title, starts_at::text FROM experiences WHERE id = $1`, [id]))[0];
  if (!x) throw notFound('There is no such experience.');
  return x;
}

export async function experiencePlan(db: Queryable, ctx: RequestContext, id: string) {
  host(ctx);
  const x = await experienceOk(db, id);
  const [exp, plan, suppliers, budget, checklist, tables, seats, guests, feedback] = await Promise.all([
    db.query(`SELECT id, title, to_char(starts_at, 'YYYY-MM-DD HH24:MI') AS "startsAt", venue_name AS venue, area, capacity, status, member_price_minor::float AS price, dress_code AS "dressCode" FROM experiences WHERE id = $1`, [id]),
    db.query(`SELECT concept, programme, stage, budget_minor::float AS budget, (SELECT full_name FROM staff_accounts WHERE user_id = p.budget_approved_by) AS "budgetApprovedBy", to_char(budget_approved_at, 'YYYY-MM-DD') AS "budgetApprovedAt",
      dress_code AS "dressCode", run_of_show AS "runOfShow", post_event_summary AS "postEventSummary" FROM exp_plans p WHERE experience_id = $1`, [id]),
    db.query(`SELECT id, name, kind, contact_name AS "contactName", phone, email, arrival_time AS "arrivalTime", status, notes FROM exp_suppliers WHERE experience_id = $1 ORDER BY kind, name`, [id]),
    db.query(`SELECT id, category, description, supplier_id AS "supplierId", estimate_minor::float AS estimate, actual_minor::float AS actual, status FROM exp_budget_lines WHERE experience_id = $1 ORDER BY category, created_at`, [id]),
    db.query(`SELECT id, phase, item, to_char(due_at, 'YYYY-MM-DD') AS "dueOn", to_char(done_at, 'YYYY-MM-DD') AS "doneOn", (SELECT full_name FROM staff_accounts WHERE user_id = c.done_by) AS "doneBy" FROM exp_checklist c WHERE experience_id = $1 ORDER BY position, due_at`, [id]),
    db.query(`SELECT id, name, seats FROM exp_tables WHERE experience_id = $1 ORDER BY position, name`, [id]),
    db.query(`SELECT s.id, s.table_id AS "tableId", s.booking_id AS "bookingId", s.seat_no AS "seatNo", coalesce(nullif(s.guest_name, ''), pr.full_name) AS name FROM exp_seats s JOIN exp_tables t ON t.id = s.table_id
      LEFT JOIN experience_bookings b ON b.id = s.booking_id LEFT JOIN members m ON m.id = b.member_id LEFT JOIN profiles pr ON pr.user_id = m.user_id WHERE t.experience_id = $1`, [id]),
    db.query(`SELECT b.id AS "bookingId", pr.full_name AS name, m.member_number AS "memberNumber", b.seats, b.status, pr.company, pr.position AS role, pr.interests,
        g.vip, g.dietary, g.requests, g.host_note AS "hostNote", g.opportunity
      FROM experience_bookings b JOIN members m ON m.id = b.member_id LEFT JOIN profiles pr ON pr.user_id = m.user_id LEFT JOIN exp_guest_notes g ON g.booking_id = b.id
      WHERE b.experience_id = $1 AND b.status NOT IN ('cancelled', 'declined') ORDER BY g.vip DESC NULLS LAST, pr.full_name`, [id]),
    db.query(`SELECT id, coalesce(nullif(guest_name, ''), (SELECT full_name FROM profiles WHERE user_id = f.user_id)) AS name, rating, recommend, comment, source, to_char(created_at, 'YYYY-MM-DD') AS created FROM exp_feedback f WHERE experience_id = $1 ORDER BY created_at DESC`, [id]),
  ]);
  const rsvp = guests.reduce((s: Record<string, number>, g: Record<string, unknown>) => { s[String(g.status)] = (s[String(g.status)] ?? 0) + n(g.seats); return s; }, {});
  const limit = OPS_POSITIONS.find((p) => p.key === 'head_operations')!.spendLimitMinor;
  return { experience: exp[0], plan: plan[0] ?? null, suppliers, budget, checklist, tables, seats, guests, feedback, rsvp, title: x.title, headOfOperationsLimit: limit };
}

export async function savePlan(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const me = planner(ctx);
  await experienceOk(db, id);
  const b = parse(z.object({ concept: z.string().max(5000).optional(), programme: z.string().max(5000).optional(), stage: z.enum(['concept', 'planning', 'confirmed', 'live', 'completed', 'reviewed']).optional(),
    budgetMinor: money.optional(), dressCode: z.string().max(200).optional(), runOfShow: z.string().max(10000).optional(), postEventSummary: z.string().max(10000).optional() }), body);
  await db.query(`INSERT INTO exp_plans (experience_id, updated_by) VALUES ($1, $2) ON CONFLICT (experience_id) DO NOTHING`, [id, me]);
  const cols: Record<string, string> = { concept: 'concept', programme: 'programme', stage: 'stage', budgetMinor: 'budget_minor', dressCode: 'dress_code', runOfShow: 'run_of_show', postEventSummary: 'post_event_summary' };
  const keys = Object.keys(cols).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  const prior = (await db.query<{ budget: string }>(`SELECT budget_minor::text AS budget FROM exp_plans WHERE experience_id = $1`, [id]))[0]!;
  // A changed budget needs approving again.
  const reset = b.budgetMinor !== undefined && b.budgetMinor !== Number(prior.budget) ? ', budget_approved_by = NULL, budget_approved_at = NULL' : '';
  if (keys.length) await db.query(`UPDATE exp_plans SET ${keys.map((k, i) => `${cols[k]} = $${i + 3}`).join(', ')}, updated_by = $2, updated_at = now()${reset} WHERE experience_id = $1`, [id, me, ...keys.map((k) => (b as Record<string, unknown>)[k])]);
  if (!(await db.query(`SELECT 1 FROM exp_checklist WHERE experience_id = $1`, [id])).length) {
    for (const [i, [phase, item, days]] of DEFAULT_CHECKLIST.entries()) await db.query(`INSERT INTO exp_checklist (experience_id, phase, item, due_at, position) SELECT $1, $2, $3, starts_at + ($4::int * interval '1 day'), $5 FROM experiences WHERE id = $1`, [id, phase, item, days, i]);
  }
  await audit(db, me, 'experience.plan.saved', 'experience', id, { fields: keys });
}

/** The Head of Operations approves an experience budget within their limit; above it, executive management. */
export async function approveBudget(db: Queryable, ctx: RequestContext, id: string) {
  const me = requireStaffAny(ctx, ['admin.ops.manage', 'admin.ops.approve']);
  await experienceOk(db, id);
  const p = (await db.query<{ budget: string; updated_by: string | null }>(`SELECT budget_minor::text AS budget, updated_by FROM exp_plans WHERE experience_id = $1`, [id]))[0];
  if (!p || Number(p.budget) <= 0) throw new HttpError(400, 'Set a budget first.');
  if (p.updated_by === me) throw forbidden('The budget is approved by someone other than the person who set it.');
  const limit = OPS_POSITIONS.find((x) => x.key === 'head_operations')!.spendLimitMinor;
  if (!can(ctx, 'admin.ops.approve') && Number(p.budget) > limit) throw forbidden('That budget is above the Head of Operations\' limit: executive management approves it.');
  await db.query(`UPDATE exp_plans SET budget_approved_by = $2, budget_approved_at = now() WHERE experience_id = $1`, [id, me]);
  await audit(db, me, 'experience.budget.approved', 'experience', id, { budget: Number(p.budget) });
}

const supplierSchema = z.object({ name: z.string().trim().min(2).max(120), kind: z.enum(['venue', 'catering', 'beverage', 'entertainment', 'decor', 'photography', 'transport', 'security', 'staffing', 'other']),
  partnerId: uuid.nullable().optional(), contactName: z.string().max(120).optional(), phone: z.string().max(40).optional(), email: z.string().max(160).optional(), arrivalTime: z.string().max(40).optional(),
  status: z.enum(['requested', 'quoted', 'confirmed', 'declined']).optional(), notes: z.string().max(2000).optional() });
export async function saveSupplier(db: Queryable, ctx: RequestContext, experienceId: string, id: string | null, body: unknown) {
  const me = planner(ctx);
  await experienceOk(db, experienceId);
  const b = parse(id ? supplierSchema.partial() : supplierSchema, body);
  if (id && !(await db.query(`SELECT 1 FROM exp_suppliers WHERE id = $1 AND experience_id = $2`, [id, experienceId])).length) throw notFound('There is no such supplier.');
  const rid = await upsert(db, 'exp_suppliers', id, { name: 'name', kind: 'kind', partnerId: 'partner_id', contactName: 'contact_name', phone: 'phone', email: 'email', arrivalTime: 'arrival_time', status: 'status', notes: 'notes' }, b, id ? {} : { experience_id: experienceId });
  await audit(db, me, 'experience.supplier.saved', 'experience', experienceId, { supplier: rid });
  return { id: rid };
}

const lineSchema = z.object({ category: z.enum(['venue', 'catering', 'beverage', 'entertainment', 'decor', 'photography', 'transport', 'security', 'staffing', 'marketing', 'gifts', 'other']), description: z.string().trim().min(2).max(200),
  supplierId: uuid.nullable().optional(), estimateMinor: money.optional(), actualMinor: money.nullable().optional(), status: z.enum(['estimate', 'committed', 'invoiced', 'paid']).optional() });
export async function saveBudgetLine(db: Queryable, ctx: RequestContext, experienceId: string, id: string | null, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.events.plan', 'admin.ops.manage']);
  await experienceOk(db, experienceId);
  const b = parse(id ? lineSchema.partial() : lineSchema, body);
  if (id && !(await db.query(`SELECT 1 FROM exp_budget_lines WHERE id = $1 AND experience_id = $2`, [id, experienceId])).length) throw notFound('There is no such budget line.');
  // Committing money needs an approved budget.
  if (b.status && b.status !== 'estimate' && !(await db.query(`SELECT 1 FROM exp_plans WHERE experience_id = $1 AND budget_approved_at IS NOT NULL`, [experienceId])).length) throw conflict('The experience budget has not been approved yet.');
  const rid = await upsert(db, 'exp_budget_lines', id, { category: 'category', description: 'description', supplierId: 'supplier_id', estimateMinor: 'estimate_minor', actualMinor: 'actual_minor', status: 'status' }, b, id ? {} : { experience_id: experienceId });
  await audit(db, me, 'experience.budget_line.saved', 'experience', experienceId, { line: rid, ...b });
  return { id: rid };
}

export async function deleteChild(db: Queryable, ctx: RequestContext, experienceId: string, table: 'suppliers' | 'budget' | 'checklist' | 'tables', id: string) {
  const me = planner(ctx);
  idOk(id, 'record');
  const t = { suppliers: 'exp_suppliers', budget: 'exp_budget_lines', checklist: 'exp_checklist', tables: 'exp_tables' }[table];
  const r = await db.query(`DELETE FROM ${t} WHERE id = $1 AND experience_id = $2${table === 'budget' ? ` AND status = 'estimate'` : ''} RETURNING id`, [id, experienceId]);
  if (!r.length) throw notFound('There is no such record (committed budget lines stay).');
  await audit(db, me, `experience.${table}.deleted`, 'experience', experienceId, { id });
}

export async function addChecklistItem(db: Queryable, ctx: RequestContext, experienceId: string, body: unknown) {
  planner(ctx);
  await experienceOk(db, experienceId);
  const b = parse(z.object({ phase: z.enum(['planning', 'inspection', 'pre_event', 'day_of', 'post_event']), item: z.string().trim().min(2).max(300), dueOn: date.nullable().optional() }), body);
  return { id: (await db.query<{ id: string }>(`INSERT INTO exp_checklist (experience_id, phase, item, due_at, position) VALUES ($1, $2, $3, $4, 100) RETURNING id`, [experienceId, b.phase, b.item, b.dueOn ?? null]))[0]!.id };
}

export async function tickChecklist(db: Queryable, ctx: RequestContext, experienceId: string, id: string, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.events.plan', 'admin.ops.manage']);
  idOk(id, 'checklist item');
  const b = parse(z.object({ done: z.boolean() }), body);
  const r = await db.query(`UPDATE exp_checklist SET done_at = CASE WHEN $3 THEN now() END, done_by = CASE WHEN $3 THEN $4::uuid END WHERE id = $1 AND experience_id = $2 RETURNING id`, [id, experienceId, b.done, me]);
  if (!r.length) throw notFound('There is no such checklist item.');
}

export async function saveTable(db: Queryable, ctx: RequestContext, experienceId: string, body: unknown) {
  planner(ctx);
  await experienceOk(db, experienceId);
  const b = parse(z.object({ name: z.string().trim().min(1).max(60), seats: z.number().int().min(1).max(40) }), body);
  return { id: (await db.query<{ id: string }>(`INSERT INTO exp_tables (experience_id, name, seats, position) VALUES ($1, $2, $3, (SELECT count(*) FROM exp_tables WHERE experience_id = $1)) RETURNING id`, [experienceId, b.name, b.seats]))[0]!.id };
}

/** Seats a confirmed guest (or a named non-member guest) at a table; one seat per booking. */
export async function assignSeat(db: Queryable, ctx: RequestContext, experienceId: string, body: unknown) {
  const me = planner(ctx);
  const b = parse(z.object({ tableId: uuid, bookingId: uuid.nullable().optional(), guestName: z.string().trim().max(120).optional(), seatNo: z.number().int().min(1).max(40).nullable().optional() }), body);
  const t = (await db.query<{ seats: number; used: string }>(`SELECT seats, (SELECT count(*) FROM exp_seats WHERE table_id = t.id)::text AS used FROM exp_tables t WHERE id = $1 AND experience_id = $2`, [b.tableId, experienceId]))[0];
  if (!t) throw notFound('There is no such table.');
  if (!b.bookingId && !b.guestName) throw new HttpError(400, 'Choose a guest.');
  if (b.bookingId) {
    if (!(await db.query(`SELECT 1 FROM experience_bookings WHERE id = $1 AND experience_id = $2 AND status IN ('confirmed', 'attended')`, [b.bookingId, experienceId])).length) throw new HttpError(400, 'Only confirmed guests can be seated.');
    await db.query(`DELETE FROM exp_seats WHERE booking_id = $1`, [b.bookingId]);
  }
  if (Number(t.used) >= t.seats) throw conflict('That table is full.');
  try {
    const id = (await db.query<{ id: string }>(`INSERT INTO exp_seats (table_id, booking_id, guest_name, seat_no) VALUES ($1, $2, $3, $4) RETURNING id`, [b.tableId, b.bookingId ?? null, b.guestName ?? '', b.seatNo ?? null]))[0]!.id;
    await audit(db, me, 'experience.seat.assigned', 'experience', experienceId, { table: b.tableId });
    return { id };
  } catch (error) { if (/unique|duplicate/i.test(String(error))) throw conflict('That seat is taken.'); throw error; }
}

export async function removeSeat(db: Queryable, ctx: RequestContext, experienceId: string, id: string) {
  planner(ctx);
  idOk(id, 'seat');
  await db.query(`DELETE FROM exp_seats s USING exp_tables t WHERE s.id = $1 AND t.id = s.table_id AND t.experience_id = $2`, [id, experienceId]);
}

export async function saveGuestNote(db: Queryable, ctx: RequestContext, experienceId: string, body: unknown) {
  const me = planner(ctx);
  const b = parse(z.object({ bookingId: uuid, vip: z.boolean().optional(), dietary: z.string().max(300).optional(), requests: z.string().max(1000).optional(), hostNote: z.string().max(1000).optional(),
    opportunity: z.enum(['', 'membership', 'partnership', 'sponsorship', 'corporate']).optional() }), body);
  if (!(await db.query(`SELECT 1 FROM experience_bookings WHERE id = $1 AND experience_id = $2`, [b.bookingId, experienceId])).length) throw notFound('There is no such guest.');
  await db.query(`INSERT INTO exp_guest_notes (experience_id, booking_id, vip, dietary, requests, host_note, opportunity, updated_by) VALUES ($1, $2, coalesce($3, false), coalesce($4, ''), coalesce($5, ''), coalesce($6, ''), coalesce($7, ''), $8)
    ON CONFLICT (booking_id) WHERE booking_id IS NOT NULL DO UPDATE SET vip = coalesce($3, exp_guest_notes.vip), dietary = coalesce($4, exp_guest_notes.dietary), requests = coalesce($5, exp_guest_notes.requests),
      host_note = coalesce($6, exp_guest_notes.host_note), opportunity = coalesce($7, exp_guest_notes.opportunity), updated_by = $8, updated_at = now()`,
  [experienceId, b.bookingId, b.vip ?? null, b.dietary ?? null, b.requests ?? null, b.hostNote ?? null, b.opportunity ?? null, me]);
}

export async function addFeedback(db: Queryable, ctx: RequestContext, experienceId: string, body: unknown) {
  const me = planner(ctx);
  await experienceOk(db, experienceId);
  const b = parse(z.object({ guestName: z.string().trim().max(120).default(''), rating: z.number().int().min(1).max(5), recommend: z.number().int().min(0).max(10).nullable().optional(), comment: z.string().trim().max(3000).default('') }), body);
  const id = (await db.query<{ id: string }>(`INSERT INTO exp_feedback (experience_id, guest_name, rating, recommend, comment, source) VALUES ($1, $2, $3, $4, $5, 'staff') RETURNING id`, [experienceId, b.guestName, b.rating, b.recommend ?? null, b.comment]))[0]!.id;
  await audit(db, me, 'experience.feedback.recorded', 'experience', experienceId, { rating: b.rating });
  return { id };
}

/** A member's own feedback after an experience they attended (from the app). */
export async function memberFeedback(db: Queryable, ctx: RequestContext, experienceId: string, body: unknown) {
  if (!ctx.userId || !ctx.session) throw forbidden('This is for members.');
  idOk(experienceId, 'experience');
  const b = parse(z.object({ rating: z.number().int().min(1).max(5), recommend: z.number().int().min(0).max(10).nullable().optional(), comment: z.string().trim().max(3000).default('') }), body);
  if (!(await db.query(`SELECT 1 FROM experience_bookings b JOIN members m ON m.id = b.member_id WHERE b.experience_id = $1 AND m.user_id = $2 AND b.status IN ('confirmed', 'attended')`, [experienceId, ctx.userId])).length) throw forbidden('Feedback is for guests of the experience.');
  await db.query(`INSERT INTO exp_feedback (experience_id, user_id, rating, recommend, comment, source) VALUES ($1, $2, $3, $4, $5, 'member')
    ON CONFLICT (experience_id, user_id) WHERE user_id IS NOT NULL DO UPDATE SET rating = EXCLUDED.rating, recommend = EXCLUDED.recommend, comment = EXCLUDED.comment`, [experienceId, ctx.userId, b.rating, b.recommend ?? null, b.comment]);
}

/* ======================= QÉRA for the team ======================= */

const money2 = (minor: number) => `R ${(minor / 100).toLocaleString('en-ZA', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

/**
 * A briefing for the person asking, over only what their role may see: QÉRA, the team's Chief of Staff. Composed from
 * live records inside Quintara, so no personal data leaves the platform; it suggests, people decide.
 */
export async function teamBriefing(db: Queryable, ctx: RequestContext) {
  const me = requireAnyStaff(ctx);
  const sections: { title: string; items: string[] }[] = [];
  const name = (await db.query<{ full_name: string }>(`SELECT full_name FROM staff_accounts WHERE user_id = $1`, [me]))[0]?.full_name ?? '';
  if (can(ctx, 'admin.ops.manage') || can(ctx, 'admin.ops.approve')) {
    const d = await operationsDashboard(db, ctx);
    const items: string[] = [];
    const rev = d.revenue.reduce((s: number, r: Record<string, unknown>) => s + n(r.amount), 0);
    items.push(`Revenue received this month: ${money2(rev)} across ${d.revenue.length} streams.`);
    if (n(d.bills?.awaitingApproval)) items.push(`${d.bills.awaitingApproval} supplier bill(s) await approval; ${d.bills.dueSoon} approved bill(s) fall due within 14 days.`);
    const overdue = d.departments.reduce((s: number, x: Record<string, unknown>) => s + n(x.overdue), 0);
    if (overdue) items.push(`${overdue} task(s) are overdue across departments.`);
    if (d.inventory.low.length) items.push(`Maison Quintara: ${d.inventory.low.length} piece(s) at three or fewer in stock; ${d.inventory.toDispatch} order(s) to dispatch.`);
    const risky = d.risks.filter((r: Record<string, unknown>) => n(r.score) >= 15);
    if (risky.length) items.push(`High risks open: ${risky.map((r: Record<string, unknown>) => r.title).join('; ')}.`);
    const atRisk = d.milestones.filter((m: Record<string, unknown>) => m.status === 'at_risk');
    if (atRisk.length) items.push(`Milestones at risk: ${atRisk.map((m: Record<string, unknown>) => m.title).join('; ')}.`);
    const unapproved = d.experiences.filter((x: Record<string, unknown>) => n(x.budget) > 0 && !x.budgetApproved);
    if (unapproved.length) items.push(`Experience budgets to approve: ${unapproved.map((x: Record<string, unknown>) => x.title).join('; ')}.`);
    const q = d.approvals;
    const waiting = q.payroll.length + q.releases.length + q.commissionPlans.length + q.agreements.length;
    if (waiting) items.push(`${waiting} item(s) await executive approval (payroll, releases, commission plans, agreements).`);
    sections.push({ title: 'Operations', items });
  }
  if (can(ctx, 'admin.commercial.manage')) {
    const d = await commercialDashboard(db, ctx);
    const open = d.pipeline.filter((p: Record<string, unknown>) => !['won', 'lost', 'dormant'].includes(String(p.stage)));
    const items = [`Open pipeline: ${open.reduce((s: number, p: Record<string, unknown>) => s + n(p.n), 0)} opportunities, weighted ${money2(open.reduce((s: number, p: Record<string, unknown>) => s + n(p.weighted), 0))}.`];
    if (d.followUps.length) items.push(`Follow-ups due this week: ${d.followUps.map((f: Record<string, unknown>) => `${f.name} (${f.dueOn})`).join('; ')}.`);
    if (n(d.partners?.renewalsDue)) items.push(`${d.partners.renewalsDue} partnership(s) renew within 60 days.`);
    if (d.conversion !== null) items.push(`Proposal conversion to date: ${d.conversion}%.`);
    sections.push({ title: 'Commercial', items });
  }
  if (can(ctx, 'admin.events.plan')) {
    const d = await experiencesDashboard(db, ctx);
    const items: string[] = [];
    if (n(d.membership?.applicationsWaiting)) items.push(`${d.membership.applicationsWaiting} membership application(s) are waiting.`);
    if (n(d.membership?.renewalsDue30)) items.push(`${d.membership.renewalsDue30} membership(s) renew in the next 30 days: a personal note goes a long way.`);
    for (const x of d.upcoming.slice(0, 5) as Record<string, unknown>[]) {
      const left = n(x.checklistTotal) - n(x.checklistDone);
      items.push(`${x.title} (${String(x.startsAt).slice(0, 10)}): ${x.confirmed} confirmed of ${x.capacity}, ${x.pending} pending${left ? `, ${left} checklist item(s) open` : ''}${n(x.suppliersPending) ? `, ${x.suppliersPending} supplier(s) unconfirmed` : ''}.`);
    }
    if (d.awaitingReview.length) items.push(`Post-event reports to complete: ${d.awaitingReview.map((x: Record<string, unknown>) => x.title).join('; ')}.`);
    sections.push({ title: 'Membership & Experiences', items });
  }
  if (can(ctx, 'admin.tech.manage')) {
    const d = await technologyDashboard(db, ctx);
    const items = [`API healthy; database answered in ${d.health.databaseMs} ms.`];
    if (d.incidents.length) items.push(`${d.incidents.length} open incident(s), most severe: ${(d.incidents[0] as Record<string, unknown>).title} (${(d.incidents[0] as Record<string, unknown>).severity}).`);
    const ai = d.ai as Record<string, unknown>;
    items.push(`QÉRA, last 30 days: ${ai.calls} model calls, ${ai.failed} failed, average ${ai.avgLatency} ms, about US$${n(ai.costUsd).toFixed(2)}.`);
    if (d.payments.successRate !== null) items.push(`Payment success rate: ${d.payments.successRate}%.`);
    const sec = d.security as { staff: number; withTwoFactor: number };
    if (sec.staff > sec.withTwoFactor) items.push(`${sec.staff - sec.withTwoFactor} staff account(s) have no two-factor sign-in.`);
    sections.push({ title: 'Technology', items });
  }
  const mine = (await db.query<{ open: string; overdue: string; leave: string }>(`SELECT count(*) FILTER (WHERE t.status <> 'done')::text AS open, count(*) FILTER (WHERE t.status <> 'done' AND t.due_date < current_date)::text AS overdue,
      (SELECT count(*) FROM hr_leave_requests l JOIN hr_employees r ON r.id = l.employee_id WHERE r.manager_id = e.id AND l.status = 'pending')::text AS leave
    FROM hr_employees e LEFT JOIN hr_tasks t ON t.employee_id = e.id WHERE e.user_id = $1 GROUP BY e.id`, [me]))[0];
  if (mine) sections.unshift({ title: 'You', items: [`${mine.open} open task(s), ${mine.overdue} overdue.`, ...(Number(mine.leave) ? [`${mine.leave} leave request(s) from your team to decide.`] : [])] });
  await audit(db, me, 'qera.team.briefing', 'staff', me, { sections: sections.map((s) => s.title) });
  return { greeting: name ? `Good day, ${name.split(' ')[0]}.` : 'Good day.', generatedAt: new Date().toISOString(), sections, oversight: 'QÉRA suggests; you decide. Nothing is sent or approved without a person.' };
}

const DRAFT_KINDS = ['guest_message', 'reminder', 'post_event_report', 'proposal', 'follow_up', 'meeting_brief', 'incident_summary', 'management_report', 'release_notes'] as const;
const DRAFT_PERMISSION: Record<(typeof DRAFT_KINDS)[number], StaffPermission[]> = {
  guest_message: ['admin.events.plan'], reminder: ['admin.events.plan'], post_event_report: ['admin.events.plan', 'admin.ops.manage'],
  proposal: ['admin.commercial.manage'], follow_up: ['admin.commercial.manage'], meeting_brief: ['admin.commercial.manage'],
  incident_summary: ['admin.tech.manage'], release_notes: ['admin.tech.manage'], management_report: ['admin.ops.manage', 'admin.ops.approve'],
};

/** QÉRA drafts from the record; the person edits it, then approves (and, for guest messages, sends). */
export async function createDraft(db: Queryable, ctx: RequestContext, body: unknown) {
  const b = parse(z.object({ kind: z.enum(DRAFT_KINDS), ref: z.string().max(80).default(''), tone: z.enum(['warm', 'formal']).default('warm') }), body);
  const me = requireStaffAny(ctx, DRAFT_PERMISSION[b.kind]);
  const [refKind, refId] = b.ref.split(':');
  let title = '', text = '', audience = 0;
  if (['guest_message', 'reminder', 'post_event_report'].includes(b.kind)) {
    if (refKind !== 'experience' || !refId) throw new HttpError(400, 'Choose an experience.');
    const p = await experiencePlan(db, ctx, refId);
    const x = p.experience as Record<string, unknown>;
    const when = new Date(String(x.startsAt).replace(' ', 'T') + ':00Z');
    const day = when.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' });
    const time = String(x.startsAt).slice(11, 16);
    audience = p.guests.filter((g: Record<string, unknown>) => g.status === 'confirmed').length;
    if (b.kind === 'guest_message') {
      title = `${x.title}: a note for our guests`;
      text = `We are delighted you will be joining us for ${x.title} on ${day} at ${time}${x.venue ? `, ${x.venue}` : ''}.${(p.plan as Record<string, unknown> | null)?.dressCode || x.dressCode ? ` Dress: ${(p.plan as Record<string, unknown> | null)?.dressCode || x.dressCode}.` : ''} Your ticket is in the Quintara app; we will welcome you at the door. With warm regards, the Quintara team.`;
    } else if (b.kind === 'reminder') {
      title = `Reminder: ${x.title}`;
      text = `A gentle reminder: ${x.title} is on ${day} at ${time}${x.venue ? ` at ${x.venue}` : ''}. Your ticket is in the Quintara app. We look forward to seeing you.`;
    } else {
      const att = p.guests.filter((g: Record<string, unknown>) => g.status === 'attended').length;
      const conf = audience + att;
      const est = p.budget.reduce((s: number, l: Record<string, unknown>) => s + n(l.actual ?? l.estimate), 0);
      const ratings = p.feedback.map((f: Record<string, unknown>) => n(f.rating));
      const opps = p.guests.filter((g: Record<string, unknown>) => g.opportunity);
      title = `Post-event report: ${x.title}`;
      text = [`${x.title}, ${day}.`,
        `Attendance: ${att} attended of ${conf} confirmed (capacity ${x.capacity}).`,
        `Budget: ${money2(n((p.plan as Record<string, unknown> | null)?.budget))} approved; ${money2(est)} spent or committed.`,
        `Feedback: ${ratings.length ? `${(ratings.reduce((a: number, c: number) => a + c, 0) / ratings.length).toFixed(1)} out of 5 from ${ratings.length} guest(s)` : 'none recorded yet'}.`,
        `Opportunities noted: ${opps.length ? opps.map((g: Record<string, unknown>) => `${g.name} (${g.opportunity})`).join(', ') : 'none'}.`,
        `Checklist: ${p.checklist.filter((c: Record<string, unknown>) => c.doneOn).length} of ${p.checklist.length} complete.`,
        'What went well:', 'What to improve:', 'Follow-ups:'].join('\n');
    }
  } else if (['proposal', 'follow_up', 'meeting_brief'].includes(b.kind)) {
    if (refKind !== 'opportunity' || !refId) throw new HttpError(400, 'Choose an opportunity.');
    const o = await getOpportunity(db, ctx, refId) as Record<string, unknown> & { activities: Record<string, unknown>[] };
    const who = o.contact_name ? String(o.contact_name) : 'the team';
    if (b.kind === 'proposal') {
      title = `Proposal: Quintara × ${o.name}`;
      text = [`Dear ${who},`, '', `Quintara is a private members' club and lifestyle platform for South Africa's most discerning professionals, founders and international visitors. We would like to propose a ${String(o.kind).replace('_', ' ')} between Quintara and ${o.name}.`,
        '', 'What we propose:', `• For Quintara members: ${o.member_benefit || '[the privilege]'}`, '• For you: introductions to a curated community, presence at Quintara Experiences and placement across the Quintara app.',
        `• Commercial terms: ${n(o.valueMinor) ? `an expected annual value of ${money2(n(o.valueMinor))}` : '[to be agreed]'}, subject to executive approval.`, '', 'We would be glad to host you at a forthcoming Quintara Experience.', '', 'With warm regards,'].join('\n');
    } else if (b.kind === 'follow_up') {
      title = `Following up: ${o.name}`;
      const last = o.activities[0];
      text = `Dear ${who},\n\nThank you for your time${last ? ` (${String(last.summary).slice(0, 120)})` : ''}. ${o.next_step ? `As agreed, the next step is: ${o.next_step}.` : 'I would welcome the chance to take our conversation further.'} Please let me know a time that suits you.\n\nWith warm regards,`;
    } else {
      title = `Meeting brief: ${o.name}`;
      text = [`${o.name} · ${o.sector || 'sector to confirm'} · ${[o.city, o.country].filter(Boolean).join(', ')}`, `Contact: ${who}${o.contact_role ? `, ${o.contact_role}` : ''}.`,
        `Stage: ${o.stage}; value ${money2(n(o.valueMinor))} at ${o.probability}%.`, `Member benefit on the table: ${o.member_benefit || 'not yet defined'}.`,
        `History: ${o.activities.slice(0, 5).map((a) => `${a.created} ${a.kind}: ${a.summary}`).join(' | ') || 'first meeting'}.`,
        'Objectives for the meeting:', 'Our walk-away position:', 'Questions to ask:'].join('\n');
    }
  } else if (b.kind === 'incident_summary' || b.kind === 'release_notes') {
    requireStaff(ctx, 'admin.tech.manage');
    if (b.kind === 'incident_summary') {
      if (refKind !== 'incident' || !refId) throw new HttpError(400, 'Choose an incident.');
      idOk(refId, 'incident');
      const i = (await db.query<Record<string, string>>(`SELECT title, kind, system, severity, status, detail, root_cause, resolution, to_char(opened_at, 'YYYY-MM-DD HH24:MI') AS opened, to_char(resolved_at, 'YYYY-MM-DD HH24:MI') AS resolved FROM tech_incidents WHERE id = $1`, [refId]))[0];
      if (!i) throw notFound('There is no such incident.');
      title = `Incident summary: ${i.title}`;
      text = [`What happened: ${i.detail || i.title}`, `System: ${i.system}. Severity: ${i.severity}. Status: ${i.status}.`, `Opened ${i.opened}${i.resolved ? `; resolved ${i.resolved}` : ''}.`, `Root cause: ${i.root_cause || 'under investigation'}.`, `Resolution: ${i.resolution || 'in progress'}.`, 'Member impact:', 'Preventive actions:'].join('\n');
    } else {
      if (refKind !== 'release' || !refId) throw new HttpError(400, 'Choose a release.');
      idOk(refId, 'release');
      const r = (await db.query<Record<string, string>>(`SELECT title, version, notes, risk, array_to_string(systems, ', ') AS systems FROM tech_releases WHERE id = $1`, [refId]))[0];
      if (!r) throw notFound('There is no such release.');
      title = `Release notes: ${r.title}${r.version ? ` (${r.version})` : ''}`;
      text = [`Systems: ${r.systems || 'to confirm'}. Risk: ${r.risk}.`, '', r.notes || 'What changes for members and staff:', '', 'Known issues:', 'Rollback:'].join('\n');
    }
  } else {
    const d = await operationsDashboard(db, ctx);
    title = `Management report: ${d.month}`;
    text = [`Revenue received: ${money2(d.revenue.reduce((s: number, r: Record<string, unknown>) => s + n(r.amount), 0))}.`,
      `Payroll: ${d.payroll ? `${d.payroll.period} ${d.payroll.status}, employer cost ${money2(n(d.payroll.employerCost))}` : 'not yet prepared'} (budget ${money2(OPS_TEAM.monthlyGrossMinor)} gross a month).`,
      `People: ${d.people.current} current, ${d.people.onboarding} onboarding, ${d.people.pendingLeave} leave request(s) pending.`,
      `Departments: ${d.departments.map((x: Record<string, unknown>) => `${x.name} ${x.openTasks} open / ${x.overdue} overdue`).join('; ')}.`,
      `Maison Quintara: ${money2(n(d.inventory.salesThisMonth))} sales this month; ${d.inventory.low.length} low-stock piece(s).`,
      `Risks: ${d.risks.slice(0, 3).map((r: Record<string, unknown>) => `${r.title} (${r.score})`).join('; ') || 'none open'}.`,
      `Milestones: ${d.milestones.filter((m: Record<string, unknown>) => m.status === 'done').length} done, ${d.milestones.filter((m: Record<string, unknown>) => m.status === 'at_risk').length} at risk.`,
      'Commentary:', 'Decisions requested from executive management:'].join('\n');
  }
  const position = OPS_POSITIONS.find((p) => ctx.staffRoles.includes(p.staffRole))?.key ?? null;
  const id = (await db.query<{ id: string }>(`INSERT INTO ops_qera_drafts (user_id, position_key, kind, subject_ref, title, body, audience_count) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [me, position, b.kind, b.ref, title, text, audience]))[0]!.id;
  await audit(db, me, 'qera.team.drafted', 'ops_qera_draft', id, { kind: b.kind, ref: b.ref });
  return { id, kind: b.kind, title, body: text, audienceCount: audience, status: 'draft' };
}

export async function listDrafts(db: Queryable, ctx: RequestContext) {
  const me = requireAnyStaff(ctx);
  return db.query(`SELECT id, kind, subject_ref AS ref, title, body, audience_count AS "audienceCount", status, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS created FROM ops_qera_drafts WHERE user_id = $1 AND status <> 'discarded' ORDER BY created_at DESC LIMIT 50`, [me]);
}

/** Edit, approve, send (guest messages, once approved) or discard a draft. Only its author works on it. */
export async function updateDraft(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = requireAnyStaff(ctx);
  idOk(id, 'draft');
  const b = parse(z.object({ action: z.enum(['edit', 'approve', 'send', 'discard']), title: z.string().trim().min(2).max(200).optional(), body: z.string().trim().min(2).max(20000).optional() }), body);
  const d = (await db.query<{ kind: (typeof DRAFT_KINDS)[number]; status: string; subject_ref: string; title: string; body: string }>(`SELECT kind, status, subject_ref, title, body FROM ops_qera_drafts WHERE id = $1 AND user_id = $2`, [id, me]))[0];
  if (!d) throw notFound('There is no such draft of yours.');
  requireStaffAny(ctx, DRAFT_PERMISSION[d.kind]);
  if (b.action === 'edit') {
    if (d.status !== 'draft' && d.status !== 'approved') throw conflict('This draft has been sent.');
    await db.query(`UPDATE ops_qera_drafts SET title = coalesce($2, title), body = coalesce($3, body), status = 'draft', reviewed_by = NULL, reviewed_at = NULL WHERE id = $1`, [id, b.title ?? null, b.body ?? null]);
  } else if (b.action === 'approve') {
    if (d.status !== 'draft') throw conflict('Only a draft can be approved.');
    await db.query(`UPDATE ops_qera_drafts SET status = 'approved', reviewed_by = $2, reviewed_at = now() WHERE id = $1`, [id, me]);
  } else if (b.action === 'discard') {
    await db.query(`UPDATE ops_qera_drafts SET status = 'discarded' WHERE id = $1`, [id]);
  } else {
    if (d.kind !== 'guest_message' && d.kind !== 'reminder') throw new HttpError(400, 'Only guest messages and reminders are sent from here; copy the rest where they are needed.');
    if (d.status !== 'approved') throw conflict('Approve the message before sending it.');
    const [, expId] = d.subject_ref.split(':');
    idOk(expId ?? '', 'experience');
    const sent = await db.tx(async (tx) => {
      const users = await tx.query<{ user_id: string }>(`SELECT DISTINCT m.user_id FROM experience_bookings b JOIN members m ON m.id = b.member_id WHERE b.experience_id = $1 AND b.status = 'confirmed'`, [expId]);
      for (const u of users) await tx.query(`INSERT INTO notifications (user_id, category, title, link) VALUES ($1, 'booking_confirmation', $2, $3::jsonb)`, [u.user_id, `${d.title}. ${d.body}`.slice(0, 1000), JSON.stringify({ kind: 'experience', id: expId })]);
      await tx.query(`UPDATE ops_qera_drafts SET status = 'sent', audience_count = $2 WHERE id = $1`, [id, users.length]);
      return users.length;
    });
    await audit(db, me, 'qera.team.sent', 'ops_qera_draft', id, { recipients: sent });
    return { sent };
  }
  await audit(db, me, `qera.team.${b.action}`, 'ops_qera_draft', id, null);
  return { ok: true };
}
