/**
 * Company valuation in the Finance Centre: the baseline read from the books, the bear, base and bull assumptions with
 * their change log, snapshots prepared by one person and approved by another, an independent valuation recorded apart
 * from the estimate, QÉRA's reading of the value, and the reports for the Board, fundraising and investors.
 *
 * The engine itself (valueCompany and friends) lives in @quintara/domain, so the Admin Console recalculates as a slider
 * moves and the API reproduces exactly the same figures for a snapshot or a report.
 *
 * Who may do what:
 *  - admin.finance.view: the dashboard, the simulation (unsaved), the methods, sensitivity and reports.
 *  - admin.finance.post: save scenario assumptions (every change logged with a reason), prepare and submit snapshots.
 *  - admin.finance.approve: approve or return a snapshot someone else prepared; record an independent valuation.
 *  - admin.finance.audit: record an independent valuation too.
 *  - admin.finance.investor (alone): approved snapshots and their reports, and nothing else.
 */
import { createHash } from 'node:crypto';
import {
  ASSUMPTION_INFO, ASSUMPTION_LIMITS, ILLUSTRATIVE_BASELINE, indicativeValue, resolveAssumptions, sensitivity, staffCan, valuationIntelligence, valueCompany,
  VALUATION_DIVISION_LABELS, VALUATION_DIVISIONS, VALUATION_METHOD_LABELS, VALUATION_METHODS, VALUATION_PRESETS, VALUATION_SCENARIO_LABELS, VALUATION_SCENARIOS, PEER_GROUPS,
} from '@quintara/domain';
import type { ValuationAssumptions, ValuationBaseline, ValuationDivision, ValuationResult, ValuationScenario } from '@quintara/domain';
import { z } from 'zod';
import { audit, requireStaff, requireStaffAny } from '../context.ts';
import type { RequestContext } from '../context.ts';
import type { Db, Queryable } from '../db.ts';
import { conflict, forbidden, notFound, validation } from '../errors.ts';
import { addMonths, ensureSynced, today } from './ledger.ts';
import { book, memberMonths, pnl, position, resolveScope } from './data.ts';
import type { Report, Table } from './reports.ts';

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw validation(result.error.issues);
  return result.data;
}
const can = (ctx: RequestContext, p: 'admin.finance.view' | 'admin.finance.post' | 'admin.finance.approve' | 'admin.finance.audit' | 'admin.finance.investor') => staffCan(ctx.staffRoles, p);
const R = (cents: number) => cents / 100;
/** Below this trailing revenue the books are too young to value, and the illustrative figures are shown instead. */
export const MIN_ACTUAL_REVENUE = 1_000_000;

export function valuationAccess(ctx: RequestContext) {
  requireStaffAny(ctx, ['admin.finance.view', 'admin.finance.investor']);
  return { view: can(ctx, 'admin.finance.view'), post: can(ctx, 'admin.finance.post'), approve: can(ctx, 'admin.finance.approve'), audit: can(ctx, 'admin.finance.audit'), investor: can(ctx, 'admin.finance.investor') };
}

/* ---------- The baseline, from the books ---------- */

const safe = async <T>(f: () => Promise<T>, fallback: T): Promise<T> => { try { return await f(); } catch { return fallback; } };

export async function actualBaseline(db: Db): Promise<ValuationBaseline> {
  await ensureSynced(db);
  const scope = await resolveScope(db, undefined);
  const day = today();
  const month = day.slice(0, 7);
  const from = addMonths(month, -11), priorFrom = addMonths(month, -23), priorTo = addMonths(month, -12);
  const span = await book(db, scope, `${priorFrom}-01`, day);
  const ttm = span.between(from, month), prior = span.between(priorFrom, priorTo);
  const notes: string[] = [];
  const revenue = {} as Record<ValuationDivision, number>, contributionMargin = {} as Record<ValuationDivision, number>, grossMargin = {} as Record<ValuationDivision, number>;
  for (const d of VALUATION_DIVISIONS) {
    const p = pnl(ttm, d);
    revenue[d] = R(p.netRevenue);
    if (p.netRevenue > 0) {
      contributionMargin[d] = Math.max(-1, Math.min(0.95, p.ebitda / p.netRevenue));
      grossMargin[d] = Math.max(0, Math.min(1, p.grossProfit / p.netRevenue));
    } else {
      contributionMargin[d] = ILLUSTRATIVE_BASELINE.contributionMargin[d];
      grossMargin[d] = ILLUSTRATIVE_BASELINE.grossMargin[d];
      notes.push(`${VALUATION_DIVISION_LABELS[d]}: no revenue in the last twelve months; its margins are the model's defaults.`);
    }
  }
  const corporate = pnl(ttm, 'corporate');
  const centralCosts = Math.max(0, R(corporate.costOfSales + corporate.opex - corporate.otherIncome));
  const otherRevenue = R(corporate.netRevenue);
  const priorRevenue = R(pnl(prior).netRevenue);
  const pos = await position(db, scope, day);
  const months = Array.from({ length: 12 }, (_, i) => addMonths(month, i - 11));
  const mm = await safe(() => memberMonths(db, months), []);
  const members = mm.at(-1)?.active ?? 0;
  const newMembers = mm.reduce((s, x) => s + x.joined, 0);
  const churnedMembers = mm.reduce((s, x) => s + x.left, 0);
  const avgMembers = mm.length ? mm.reduce((s, x) => s + x.active, 0) / mm.length : 0;
  const marketing = R(ttm.subtype('opex_marketing'));
  const adoption = await safe(async () => {
    const r = await db.query<{ n: string }>(`SELECT count(DISTINCT c.user_id)::text AS n FROM qera_model_calls c JOIN members m ON m.user_id = c.user_id WHERE c.created_at > now() - interval '90 days'`);
    return members ? Math.min(1, Number(r[0]?.n ?? 0) / members) : 0;
  }, 0);
  const agreements = await safe(async () => (await db.query<{ n: string; v: string }>(`SELECT count(*)::text AS n, coalesce(sum(contracted_value_minor), 0)::text AS v FROM pn_agreements WHERE status IN ('signed', 'active')`))[0], { n: '0', v: '0' });
  const listedPartners = await safe(async () => Number((await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM partners WHERE status = 'published'`))[0]?.n ?? 0), 0);
  const partnerships = Number(agreements?.n ?? 0) || listedPartners;
  const partnershipValue = partnerships ? (Number(agreements?.v ?? 0) > 0 ? R(Number(agreements!.v)) / partnerships : revenue.partnerships / partnerships) : 0;

  // The cap table: shares held by each holder; options granted form the pool.
  const issues = await safe(() => db.query<{ holder: string; kind: string; ikind: string; shares: string }>(
    `SELECT s.name AS holder, s.kind, i.kind AS ikind, i.shares::text AS shares FROM fin_share_issues i JOIN fin_shareholders s ON s.id = i.shareholder_id`), []);
  const byHolder = new Map<string, { name: string; kind: string; shares: number }>();
  let optionPool = 0;
  for (const i of issues) {
    const n = Number(i.shares);
    if (i.ikind === 'option_grant') { optionPool += n; continue; }
    const sign = i.ikind === 'transfer_out' || i.ikind === 'buyback' ? -1 : 1;
    const h = byHolder.get(i.holder) ?? { name: i.holder, kind: i.kind, shares: 0 };
    h.shares += sign * n; byHolder.set(i.holder, h);
  }
  let holders = [...byHolder.values()].filter((h) => h.shares > 0).sort((a, b) => b.shares - a.shares);
  let sharesOutstanding = holders.reduce((s, h) => s + h.shares, 0);
  if (!sharesOutstanding) {
    holders = ILLUSTRATIVE_BASELINE.holders; sharesOutstanding = ILLUSTRATIVE_BASELINE.sharesOutstanding; optionPool = ILLUSTRATIVE_BASELINE.optionPool;
    notes.push('The cap table has no share issues yet; the illustrative share structure is used for the value per share.');
  }
  const capitalRaised = R(span.subtype(['share_capital', 'share_premium'])) || 0;

  notes.push('Revenue, margins, central costs, cash, borrowings and liabilities are read from the general ledger for the last twelve months.');
  notes.push('Members, joiners and leavers come from the membership records; QÉRA adoption from QÉRA usage in the last 90 days; partnerships from signed agreements in the Partnership Network.');
  if (!marketing) notes.push('No marketing spend is booked, so the cost to acquire a member cannot be measured.');
  return {
    source: 'actual', asAt: day, revenue, contributionMargin, grossMargin, otherRevenue, centralCosts, intercompany: 0, priorRevenue,
    cash: R(pos.cash), debt: R(pos.borrowings), debtLike: R(pos.taxes),
    members, newMembers, churnedMembers, arpm: avgMembers ? revenue.membership / avgMembers : 0, cac: newMembers && marketing > 0 ? marketing / newMembers : null,
    platformAdoption: adoption || 0.3, partnerships, partnershipValue,
    sharesOutstanding, optionPool, holders, capitalRaised, notes,
  };
}

const ttmOf = (b: ValuationBaseline) => VALUATION_DIVISIONS.reduce((s, d) => s + b.revenue[d], 0) + b.otherRevenue - b.intercompany;
export const illustrativeBaseline = (): ValuationBaseline => ({ ...ILLUSTRATIVE_BASELINE, asAt: today() });

async function baselineFor(db: Db, source: 'auto' | 'actual' | 'illustrative') {
  const actual = await safe(() => actualBaseline(db), null);
  const sufficient = !!actual && ttmOf(actual) >= MIN_ACTUAL_REVENUE;
  const use = source === 'actual' ? (actual ? 'actual' : 'illustrative') : source === 'illustrative' ? 'illustrative' : sufficient ? 'actual' : 'illustrative';
  return { actual, sufficient, use: use as 'actual' | 'illustrative', baseline: use === 'actual' && actual ? actual : illustrativeBaseline() };
}

/* ---------- Scenarios ---------- */

async function savedScenarios(db: Queryable) {
  const rows = await db.query<{ key: ValuationScenario; assumptions: Partial<ValuationAssumptions>; updated_at: string; by: string | null }>(
    `SELECT s.key, s.assumptions, to_char(s.updated_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated_at, (SELECT full_name FROM profiles p WHERE p.user_id = s.updated_by) AS by FROM fin_valuation_scenarios s`);
  return Object.fromEntries(VALUATION_SCENARIOS.map((k) => {
    const r = rows.find((x) => x.key === k);
    return [k, { assumptions: resolveAssumptions(k, r?.assumptions), updatedAt: r?.updated_at ?? null, updatedBy: r?.by ?? null, saved: !!r }];
  })) as Record<ValuationScenario, { assumptions: ValuationAssumptions; updatedAt: string | null; updatedBy: string | null; saved: boolean }>;
}

const num = z.number().finite();
const assumptionsSchema = z.object({
  ...Object.fromEntries((Object.keys(ASSUMPTION_INFO) as (keyof typeof ASSUMPTION_INFO)[]).map((k) => [k, num.optional()])),
  divisionMultiples: z.object(Object.fromEntries(VALUATION_DIVISIONS.map((d) => [d, num.min(0).max(30).optional()]))).optional(),
  weights: z.object(Object.fromEntries(VALUATION_METHODS.map((m) => [m, num.min(0).max(1).optional()]))).optional(),
}).strict();

/** Keeps every assumption within the range the console offers, so a saved scenario cannot break the model. */
function bounded(a: ValuationAssumptions): ValuationAssumptions {
  const out = { ...a } as Record<string, unknown>;
  for (const [k, lim] of Object.entries(ASSUMPTION_LIMITS)) if (lim && typeof out[k] === 'number') out[k] = Math.min(lim[1], Math.max(lim[0], out[k] as number));
  return out as unknown as ValuationAssumptions;
}

export async function saveScenario(db: Db, ctx: RequestContext, key: string, body: unknown) {
  const me = requireStaff(ctx, 'admin.finance.post');
  if (!(VALUATION_SCENARIOS as readonly string[]).includes(key)) throw notFound('There is no such scenario.');
  const k = key as ValuationScenario;
  const b = parse(z.object({ assumptions: assumptionsSchema, reason: z.string().trim().min(3, 'Say why the assumptions changed.').max(500) }), body);
  const current = (await savedScenarios(db))[k].assumptions;
  const next = bounded(resolveAssumptions(k, { ...current, ...(b.assumptions as Partial<ValuationAssumptions>), divisionMultiples: { ...current.divisionMultiples, ...(b.assumptions.divisionMultiples ?? {}) } as ValuationAssumptions['divisionMultiples'], weights: { ...current.weights, ...(b.assumptions.weights ?? {}) } as ValuationAssumptions['weights'] }));
  const changes: [string, unknown, unknown][] = [];
  for (const f of Object.keys(next) as (keyof ValuationAssumptions)[]) {
    if (JSON.stringify(current[f]) !== JSON.stringify(next[f])) changes.push([f, current[f], next[f]]);
  }
  if (!changes.length) return { changed: 0 };
  await db.query(`INSERT INTO fin_valuation_scenarios (key, assumptions, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
    ON CONFLICT (key) DO UPDATE SET assumptions = EXCLUDED.assumptions, updated_by = EXCLUDED.updated_by, updated_at = now()`, [k, JSON.stringify(next), me]);
  for (const [field, before, after] of changes) {
    await db.query(`INSERT INTO fin_valuation_assumption_log (scenario, field, before_value, after_value, reason, changed_by) VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6)`, [k, field, JSON.stringify(before), JSON.stringify(after), b.reason, me]);
  }
  await audit(db, me, 'finance.valuation.assumptions_saved', 'fin_valuation_scenario', null, { scenario: k, fields: changes.map(([f]) => f), reason: b.reason });
  return { changed: changes.length };
}

export async function resetScenario(db: Db, ctx: RequestContext, key: string, body: unknown) {
  const me = requireStaff(ctx, 'admin.finance.post');
  if (!(VALUATION_SCENARIOS as readonly string[]).includes(key)) throw notFound('There is no such scenario.');
  const b = parse(z.object({ reason: z.string().trim().min(3, 'Say why.').max(500) }), body);
  const before = (await savedScenarios(db))[key as ValuationScenario];
  if (!before.saved) return { changed: 0 };
  await db.query(`DELETE FROM fin_valuation_scenarios WHERE key = $1`, [key]);
  await db.query(`INSERT INTO fin_valuation_assumption_log (scenario, field, before_value, after_value, reason, changed_by) VALUES ($1, 'all', $2::jsonb, $3::jsonb, $4, $5)`, [key, JSON.stringify(before.assumptions), JSON.stringify(VALUATION_PRESETS[key as ValuationScenario]), `Reset to the model's preset. ${b.reason}`, me]);
  await audit(db, me, 'finance.valuation.assumptions_reset', 'fin_valuation_scenario', null, { scenario: key, reason: b.reason });
  return { changed: 1 };
}

/* ---------- The overview ---------- */

async function history(db: Db, baseline: ValuationBaseline, a: ValuationAssumptions) {
  if (baseline.source === 'illustrative') {
    // An illustrative path to today's illustrative figures: clearly marked as such in the console and reports.
    const ttm = ttmOf(baseline);
    const ebitda = VALUATION_DIVISIONS.reduce((s, d) => s + baseline.revenue[d] * baseline.contributionMargin[d], 0) - baseline.centralCosts;
    const now = today().slice(0, 7);
    return Array.from({ length: 12 }, (_, i) => {
      const t = (i - 11) / 12;
      const f = (ttm / Math.max(1, baseline.priorRevenue)) ** t * (1 + 0.025 * Math.sin(i * 1.7));
      return { period: addMonths(now, i - 11), revenue: ttm * f, ebitda: ebitda * f * (1 + t * 0.6), value: indicativeValue(ttm * f, ebitda * f * (1 + t * 0.6), a), source: 'illustrative' as const };
    });
  }
  const scope = await resolveScope(db, undefined);
  const month = today().slice(0, 7);
  const span = await book(db, scope, `${addMonths(month, -23)}-01`, today());
  return Array.from({ length: 12 }, (_, i) => {
    const end = addMonths(month, i - 11);
    const p = pnl(span.between(addMonths(end, -11), end));
    return { period: end, revenue: R(p.netRevenue), ebitda: R(p.ebitda), value: indicativeValue(R(p.netRevenue), R(p.ebitda), a), source: 'actual' as const };
  });
}

const SNAPSHOT_COLS = `s.id, s.label, s.purpose, s.scenario, s.data_source AS "dataSource", s.status, s.note,
  s.enterprise_value::float AS "enterpriseValue", s.equity_value::float AS "equityValue", s.value_low::float AS low, s.value_high::float AS high,
  s.price_per_share::float AS "pricePerShare", s.health_score AS "healthScore", s.sha256,
  to_char(s.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt", to_char(s.approved_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "approvedAt",
  (SELECT full_name FROM profiles p WHERE p.user_id = s.prepared_by) AS "preparedBy", s.prepared_by AS "preparedById",
  (SELECT full_name FROM profiles p WHERE p.user_id = s.approved_by) AS "approvedBy", s.decision_note AS "decisionNote",
  s.verified_value::float AS "verifiedValue", s.verified_by_firm AS "verifiedBy", to_char(s.verified_on, 'YYYY-MM-DD') AS "verifiedOn", s.verified_note AS "verifiedNote"`;
export type SnapshotRow = {
  id: string; label: string; purpose: string; scenario: string; dataSource: 'actual' | 'illustrative'; status: string; note: string;
  enterpriseValue: number; equityValue: number; low: number; high: number; pricePerShare: number; healthScore: number; sha256: string;
  createdAt: string; approvedAt: string | null; preparedBy: string | null; preparedById: string | null; approvedBy: string | null; decisionNote: string | null;
  verifiedValue: number | null; verifiedBy: string | null; verifiedOn: string | null; verifiedNote: string | null;
};

export async function overview(db: Db, ctx: RequestContext, query: unknown) {
  const access = valuationAccess(ctx);
  const q = parse(z.object({ source: z.enum(['auto', 'actual', 'illustrative']).default('auto') }), query);
  if (!access.view) {
    // Investors: approved valuations only.
    const snapshots = await db.query<SnapshotRow>(`SELECT ${SNAPSHOT_COLS} FROM fin_valuation_snapshots s WHERE s.status IN ('approved', 'superseded') AND s.approved_at IS NOT NULL ORDER BY s.approved_at DESC LIMIT 24`);
    const latest = snapshots[0] ? await snapshotFull(db, snapshots[0].id) : null;
    return { access, investorView: true, snapshots, latest };
  }
  const { actual, sufficient, use, baseline } = await baselineFor(db, q.source);
  const scenarios = await savedScenarios(db);
  const snapshots = await db.query<SnapshotRow>(`SELECT ${SNAPSHOT_COLS} FROM fin_valuation_snapshots s ORDER BY s.created_at DESC LIMIT 50`);
  const log = await db.query(`SELECT l.id, l.scenario, l.field, l.before_value AS before, l.after_value AS after, l.reason, to_char(l.changed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "changedAt",
    (SELECT full_name FROM profiles p WHERE p.user_id = l.changed_by) AS "changedBy" FROM fin_valuation_assumption_log l ORDER BY l.changed_at DESC LIMIT 100`);
  const approved = snapshots.find((s) => s.status === 'approved') ?? null;
  const approvedFull = approved ? await snapshotFull(db, approved.id) : null;
  return {
    access, investorView: false, source: use, actualAvailable: !!actual, actualSufficient: sufficient, minActualRevenue: MIN_ACTUAL_REVENUE,
    baseline, actualBaseline: actual, scenarios,
    history: await safe(() => history(db, baseline, scenarios.base.assumptions), []),
    snapshots, log, approved: approvedFull ? { id: approvedFull.id, label: approvedFull.label, baseline: approvedFull.baseline, assumptions: approvedFull.assumptions, enterpriseValue: approvedFull.enterpriseValue, approvedAt: approvedFull.approvedAt, verifiedValue: approvedFull.verifiedValue, verifiedBy: approvedFull.verifiedBy, verifiedOn: approvedFull.verifiedOn } : null,
    peers: PEER_GROUPS,
  };
}

/* ---------- Snapshots and their approval ---------- */

async function snapshotFull(db: Queryable, id: string) {
  const row = (await db.query<SnapshotRow & { baseline: ValuationBaseline; assumptions: ValuationAssumptions; result: ValuationResult }>(
    `SELECT ${SNAPSHOT_COLS}, s.baseline, s.assumptions, s.result FROM fin_valuation_snapshots s WHERE s.id = $1`, [id]))[0];
  if (!row) throw notFound('There is no such valuation snapshot.');
  return row;
}

export async function getSnapshot(db: Db, ctx: RequestContext, id: string) {
  const access = valuationAccess(ctx);
  const s = await snapshotFull(db, id);
  if (!access.view && !(s.approvedAt && ['approved', 'superseded'].includes(s.status))) throw forbidden('Investors see approved valuations only.');
  return s;
}

export async function createSnapshot(db: Db, ctx: RequestContext, body: unknown) {
  const me = requireStaff(ctx, 'admin.finance.post');
  const b = parse(z.object({
    label: z.string().trim().min(2).max(160), purpose: z.enum(['board', 'fundraising', 'investor', 'strategy', 'other']).default('board'),
    scenario: z.enum(['bear', 'base', 'bull', 'custom']).default('base'), source: z.enum(['auto', 'actual', 'illustrative']).default('auto'),
    assumptions: assumptionsSchema.optional(), note: z.string().max(1000).default(''),
  }), body);
  const { baseline } = await baselineFor(db, b.source);
  const scenarios = await savedScenarios(db);
  const start = b.scenario === 'custom' ? scenarios.base.assumptions : scenarios[b.scenario].assumptions;
  const assumptions = bounded(b.scenario === 'custom' && b.assumptions ? { ...start, ...(b.assumptions as Partial<ValuationAssumptions>), divisionMultiples: { ...start.divisionMultiples, ...(b.assumptions.divisionMultiples ?? {}) } as ValuationAssumptions['divisionMultiples'], weights: { ...start.weights, ...(b.assumptions.weights ?? {}) } as ValuationAssumptions['weights'] } : start);
  const result = valueCompany(baseline, assumptions);
  const sha256 = createHash('sha256').update(JSON.stringify({ baseline, assumptions, result })).digest('hex');
  const id = (await db.query<{ id: string }>(`INSERT INTO fin_valuation_snapshots (label, purpose, scenario, data_source, baseline, assumptions, result, enterprise_value, equity_value, value_low, value_high, price_per_share, health_score, sha256, note, prepared_by)
    VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
    [b.label, b.purpose, b.scenario, baseline.source, JSON.stringify(baseline), JSON.stringify(assumptions), JSON.stringify(result), result.enterpriseValue.toFixed(2), result.equity.equityValue.toFixed(2), result.low.toFixed(2), result.high.toFixed(2), result.shares.pricePerShare.toFixed(6), result.health.score, sha256, b.note, me]))[0]!.id;
  await audit(db, me, 'finance.valuation.snapshot_created', 'fin_valuation_snapshot', id, { label: b.label, scenario: b.scenario, source: baseline.source, enterpriseValue: Math.round(result.enterpriseValue) });
  return { id };
}

export async function decideSnapshot(db: Db, ctx: RequestContext, id: string, action: 'submit' | 'approve' | 'return', body: unknown) {
  const b = parse(z.object({ note: z.string().trim().max(1000).optional() }), body);
  const s = await snapshotFull(db, id);
  if (action === 'submit') {
    const me = requireStaff(ctx, 'admin.finance.post');
    if (!['draft', 'returned'].includes(s.status)) throw conflict('Only a draft or returned valuation can be submitted.');
    await db.query(`UPDATE fin_valuation_snapshots SET status = 'submitted', submitted_at = now() WHERE id = $1`, [id]);
    await audit(db, me, 'finance.valuation.snapshot_submitted', 'fin_valuation_snapshot', id, null);
    return { ok: true };
  }
  const me = requireStaff(ctx, 'admin.finance.approve');
  if (s.status !== 'submitted') throw conflict('Only a submitted valuation can be approved or returned.');
  if (s.preparedById === me) throw forbidden('A valuation is approved by someone other than the person who prepared it.');
  if (action === 'return') {
    if (!b.note) throw validation([{ path: ['note'], message: 'Say what needs to change.' }]);
    await db.query(`UPDATE fin_valuation_snapshots SET status = 'returned', decision_note = $2 WHERE id = $1`, [id, b.note]);
    await audit(db, me, 'finance.valuation.snapshot_returned', 'fin_valuation_snapshot', id, { note: b.note });
    return { ok: true };
  }
  if (s.dataSource === 'illustrative') throw conflict('An illustrative valuation demonstrates the model and cannot be approved as Quintara’s valuation.');
  await db.query(`UPDATE fin_valuation_snapshots SET status = 'superseded' WHERE status = 'approved'`);
  await db.query(`UPDATE fin_valuation_snapshots SET status = 'approved', approved_by = $2, approved_at = now(), decision_note = $3 WHERE id = $1`, [id, me, b.note ?? null]);
  await audit(db, me, 'finance.valuation.snapshot_approved', 'fin_valuation_snapshot', id, { enterpriseValue: s.enterpriseValue });
  return { ok: true };
}

export async function verifySnapshot(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.finance.approve', 'admin.finance.audit']);
  const b = parse(z.object({ value: z.number().positive().max(1e13), firm: z.string().trim().min(2).max(160), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string().max(1000).default('') }), body);
  const s = await snapshotFull(db, id);
  if (!s.approvedAt) throw conflict('Record an independent valuation against an approved valuation.');
  await db.query(`UPDATE fin_valuation_snapshots SET verified_value = $2, verified_by_firm = $3, verified_on = $4, verified_note = $5, verified_recorded_by = $6 WHERE id = $1`, [id, b.value.toFixed(2), b.firm, b.date, b.note, me]);
  await audit(db, me, 'finance.valuation.independent_recorded', 'fin_valuation_snapshot', id, { value: b.value, firm: b.firm, date: b.date });
  return { ok: true };
}

/* ---------- QÉRA ---------- */

export async function intelligence(db: Db, ctx: RequestContext, body: unknown) {
  const me = requireStaff(ctx, 'admin.finance.view');
  const b = parse(z.object({ scenario: z.enum(['bear', 'base', 'bull']).default('base'), source: z.enum(['auto', 'actual', 'illustrative']).default('auto'), assumptions: assumptionsSchema.optional(), compareTo: z.enum(['base', 'approved', 'none']).default('base') }), body);
  const { baseline } = await baselineFor(db, b.source);
  const scenarios = await savedScenarios(db);
  const start = scenarios[b.scenario].assumptions;
  const a = bounded(b.assumptions ? { ...start, ...(b.assumptions as Partial<ValuationAssumptions>) } : start);
  let compare: Parameters<typeof valuationIntelligence>[2];
  if (b.compareTo === 'base') compare = { label: 'saved base case', assumptions: scenarios.base.assumptions };
  if (b.compareTo === 'approved') {
    const ap = (await db.query<{ id: string }>(`SELECT id FROM fin_valuation_snapshots WHERE status = 'approved' ORDER BY approved_at DESC LIMIT 1`))[0];
    if (ap) { const s = await snapshotFull(db, ap.id); compare = { label: `approved valuation “${s.label}”`, assumptions: s.assumptions, baseline: s.baseline }; }
  }
  await audit(db, me, 'finance.valuation.qera_consulted', 'finance', null, { scenario: b.scenario, compareTo: b.compareTo });
  return valuationIntelligence(baseline, a, compare);
}

/* ---------- Reports ---------- */

const money = (rand: number) => Math.round(rand * 100);
const pctv = (x: number) => x;

/** The valuation as a set of tables: the same shape every Finance Centre report has, for the Excel workbook. */
export function valuationReports(input: { title: string; baseline: ValuationBaseline; assumptions: ValuationAssumptions; scenarios?: Record<ValuationScenario, ValuationAssumptions>; status: string; log?: { scenario: string; field: string; before: unknown; after: unknown; reason: string; changedAt: string; changedBy: string | null }[]; snapshots?: SnapshotRow[]; verified?: { value: number; firm: string; date: string } | null; entity: string }): Report[] {
  const { baseline: b, assumptions: a } = input;
  const r = valueCompany(b, a);
  const s = sensitivity(b, a);
  const basis = input.status === 'approved' ? 'approved' : 'provisional';
  const day = today();
  const base = { category: 'investor' as const, entity: input.entity, from: b.asAt || day, to: b.asAt || day, periodLabel: `As at ${b.asAt || day}`, currency: 'ZAR' as const, basis: basis as Report['basis'], generatedAt: new Date().toISOString() };
  const sourceNote = b.source === 'illustrative' ? 'ILLUSTRATIVE FIGURES: this valuation runs on illustrative figures prepared to demonstrate the model. They are not Quintara’s actual results.' : 'Baseline figures are actual, read from the general ledger and Quintara’s records.';
  const estimateNote = input.verified ? `Independent valuation: R ${input.verified.value.toLocaleString('en-ZA')} by ${input.verified.firm} on ${input.verified.date}. The model’s figure remains an estimate.` : 'This is a management estimate produced by the valuation model. It has not been independently verified.';
  const summary: Report = {
    ...base, kind: 'valuation_summary', title: `${input.title}: summary`,
    kpis: [
      { label: 'Enterprise value', value: money(r.enterpriseValue), format: 'money' }, { label: 'Equity value', value: money(r.equity.equityValue), format: 'money' },
      { label: 'Low', value: money(r.low), format: 'money' }, { label: 'High', value: money(r.high), format: 'money' },
      { label: 'Value per share', value: Math.round(r.shares.pricePerShare * 100), format: 'money' }, { label: 'Financial health (0–100)', value: r.health.score, format: 'count' },
      { label: 'WACC', value: r.wacc, format: 'pct' }, { label: 'Rule of 40', value: r.investor.ruleOf40, format: 'ratio' },
    ],
    tables: [
      { title: 'Valuation by method', columns: [{ label: 'Method', format: 'text' }, { label: 'Low', format: 'money' }, { label: 'Value', format: 'money' }, { label: 'High', format: 'money' }, { label: 'Weight', format: 'pct' }, { label: 'Basis', format: 'text' }],
        rows: [...r.methods.map((m) => ({ cells: [m.label, money(m.low), money(m.value), money(m.high), m.weight, m.usable ? m.detail.join('; ') : 'Not used: no positive value'] })), { cells: ['Weighted enterprise value', money(r.low), money(r.enterpriseValue), money(r.high), 1, `${r.confidence} confidence`], style: 'grand' as const }] },
      { title: 'Equity bridge', columns: [{ label: 'Item', format: 'text' }, { label: 'Amount', format: 'money' }],
        rows: [{ cells: ['Enterprise value', money(r.equity.enterpriseValue)] }, { cells: ['Add: cash', money(r.equity.cash)] }, { cells: ['Add: new equity raised', money(r.equity.newCapital)] }, { cells: ['Less: borrowings', money(-r.equity.debt)] }, { cells: ['Less: debt-like items', money(-r.equity.debtLike)] }, { cells: ['Equity value', money(r.equity.equityValue)], style: 'grand' }] },
      { title: 'Financial health', columns: [{ label: 'Measure', format: 'text' }, { label: 'Reading', format: 'text' }, { label: 'Score', format: 'pct' }, { label: 'Weight', format: 'pct' }],
        rows: [...r.health.parts.map((p) => ({ cells: [p.label, p.value, p.score, p.weight] })), { cells: ['Financial health score', `${r.health.score} / 100 · ${r.health.label}`, r.health.score / 100, 1], style: 'grand' as const }] },
    ],
    notes: [sourceNote, estimateNote, r.investor.positioning],
  };
  const fc = r.forecast;
  const forecast: Report = {
    ...base, kind: 'valuation_forecast', title: `${input.title}: five-year forecast`, kpis: [],
    tables: [{ title: 'Forecast', columns: [{ label: 'Line', format: 'text' }, ...fc.map((y) => ({ label: `Year ${y.year}`, format: 'money' as const }))],
      rows: [
        ...VALUATION_DIVISIONS.map((d) => ({ cells: [VALUATION_DIVISION_LABELS[d], ...fc.map((y) => money(y.revenue[d]))], indent: 1 })),
        { cells: ['Less: internal revenue eliminated', ...fc.map((y) => money(-y.intercompany))], indent: 1, style: 'muted' as const },
        { cells: ['Revenue', ...fc.map((y) => money(y.totalRevenue))], style: 'total' as const },
        { cells: ['Division contribution', ...fc.map((y) => money(VALUATION_DIVISIONS.reduce((t, d) => t + y.contribution[d], 0)))] },
        { cells: ['Less: central costs', ...fc.map((y) => money(-y.centralCosts))] },
        { cells: ['EBITDA', ...fc.map((y) => money(y.ebitda))], style: 'total' as const },
        { cells: ['Less: tax', ...fc.map((y) => money(-y.tax))] }, { cells: ['Less: capital expenditure', ...fc.map((y) => money(-y.capex))] }, { cells: ['Less: working capital', ...fc.map((y) => money(-y.workingCapital))] },
        { cells: ['Free cash flow', ...fc.map((y) => money(y.fcf))], style: 'total' as const },
        { cells: ['Estimated enterprise value at year end', ...fc.map((y) => money(y.enterpriseValue))], style: 'grand' as const },
      ] },
    { title: 'Operating drivers', columns: [{ label: 'Driver', format: 'text' }, ...fc.map((y) => ({ label: `Year ${y.year}`, format: 'count' as const }))],
      rows: [{ cells: ['Members at year end', ...fc.map((y) => y.members)] }, { cells: ['New members', ...fc.map((y) => y.newMembers)] }, { cells: ['Contracted partnerships', ...fc.map((y) => y.partnerships)] }] }],
    notes: [sourceNote],
  };
  const sotp: Report = {
    ...base, kind: 'valuation_sotp', title: `${input.title}: divisions (sum of the parts)`, kpis: [],
    tables: [{ title: 'Sum of the parts', columns: [{ label: 'Division', format: 'text' }, { label: 'Forward revenue', format: 'money' }, { label: 'Central costs allocated', format: 'money' }, { label: 'Margin after allocation', format: 'pct' }, { label: 'EV / revenue', format: 'ratio' }, { label: 'Quality', format: 'ratio' }, { label: 'Value', format: 'money' }],
      rows: [...r.sotp.map((x) => ({ cells: [x.label, money(x.revenue), money(x.allocatedCosts), x.margin, x.multiple, x.quality, money(x.value)] })), { cells: ['Sum of the parts', money(r.sotp.reduce((t, x) => t + x.revenue, 0)), money(r.sotp.reduce((t, x) => t + x.allocatedCosts, 0)), null, null, null, money(r.sotp.reduce((t, x) => t + x.value, 0))], style: 'grand' as const }],
      note: 'Central costs are allocated to the divisions once and not deducted again; revenue one division charges another is removed first; cash is added once, in the equity bridge.' }],
    notes: [],
  };
  const grid = (g: typeof s.dcf, fmtRow: (x: number) => string, fmtCol: (x: number) => string): Table => ({
    title: `${g.rowLabel} (rows) against ${g.colLabel} (columns)`, columns: [{ label: g.rowLabel, format: 'text' }, ...g.cols.map((c) => ({ label: fmtCol(c), format: 'money' as const }))],
    rows: g.rows.map((row, i) => ({ cells: [fmtRow(row), ...g.values[i]!.map(money)] })),
  });
  const p1 = (x: number) => `${(x * 100).toFixed(1)}%`;
  const sens: Report = {
    ...base, kind: 'valuation_sensitivity', title: `${input.title}: sensitivity`, kpis: [],
    tables: [grid(s.dcf, p1, p1), grid(s.operating, p1, (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} pp`),
      { title: 'What moves the value most', columns: [{ label: 'Assumption', format: 'text' }, { label: 'Swing', format: 'text' }, { label: 'Low', format: 'money' }, { label: 'High', format: 'money' }], rows: s.tornado.map((t) => ({ cells: [t.label, t.range, money(t.low), money(t.high)] })) }],
    notes: [],
  };
  const scen = input.scenarios ?? { bear: VALUATION_PRESETS.bear, base: a, bull: VALUATION_PRESETS.bull };
  const fmtA = (k: string, v: number) => { const lim = ASSUMPTION_LIMITS[k as keyof ValuationAssumptions]; return lim?.[3] === 'pct' ? `${(v * 100).toFixed(2)}%` : lim?.[3] === 'x' ? `${v.toFixed(2)}×` : lim?.[3] === 'rand' ? `R ${Math.round(v).toLocaleString('en-ZA')}` : v.toFixed(2); };
  const assumptions: Report = {
    ...base, kind: 'valuation_assumptions', title: `${input.title}: assumptions and sources`, kpis: [],
    tables: [
      { title: 'Assumptions by scenario', columns: [{ label: 'Assumption', format: 'text' }, { label: 'Group', format: 'text' }, { label: 'Source', format: 'text' }, { label: 'This valuation', format: 'text' }, ...VALUATION_SCENARIOS.map((k) => ({ label: VALUATION_SCENARIO_LABELS[k], format: 'text' as const }))],
        rows: [
          ...(Object.keys(ASSUMPTION_INFO) as (keyof typeof ASSUMPTION_INFO)[]).map((k) => ({ cells: [ASSUMPTION_INFO[k].label, ASSUMPTION_INFO[k].group, ASSUMPTION_INFO[k].source === 'market' ? 'Market data' : 'Management assumption', fmtA(k, a[k] as number), ...VALUATION_SCENARIOS.map((sc) => fmtA(k, scen[sc][k] as number))] })),
          ...VALUATION_DIVISIONS.map((d) => ({ cells: [`EV / revenue: ${VALUATION_DIVISION_LABELS[d]}`, 'Division multiples', 'Market data', `${a.divisionMultiples[d].toFixed(2)}×`, ...VALUATION_SCENARIOS.map((sc) => `${scen[sc].divisionMultiples[d].toFixed(2)}×`)] })),
          ...VALUATION_METHODS.map((m) => ({ cells: [`Weight: ${VALUATION_METHOD_LABELS[m]}`, 'Method weights', 'Management assumption', `${Math.round(a.weights[m] * 100)}%`, ...VALUATION_SCENARIOS.map((sc) => `${Math.round(scen[sc].weights[m] * 100)}%`)] })),
        ] },
      { title: 'Baseline: the last twelve months', columns: [{ label: 'Item', format: 'text' }, { label: 'Value', format: 'text' }, { label: 'Source', format: 'text' }],
        rows: [
          ...VALUATION_DIVISIONS.map((d) => ({ cells: [`Revenue: ${VALUATION_DIVISION_LABELS[d]}`, `R ${Math.round(b.revenue[d]).toLocaleString('en-ZA')}`, b.source === 'actual' ? 'General ledger' : 'Illustrative'] })),
          { cells: ['Central costs', `R ${Math.round(b.centralCosts).toLocaleString('en-ZA')}`, b.source === 'actual' ? 'General ledger (corporate)' : 'Illustrative'] },
          { cells: ['Cash', `R ${Math.round(b.cash).toLocaleString('en-ZA')}`, b.source === 'actual' ? 'Balance sheet' : 'Illustrative'] },
          { cells: ['Borrowings', `R ${Math.round(b.debt).toLocaleString('en-ZA')}`, b.source === 'actual' ? 'Balance sheet' : 'Illustrative'] },
          { cells: ['Members', Math.round(b.members).toLocaleString('en-ZA'), b.source === 'actual' ? 'Membership records' : 'Illustrative'] },
          { cells: ['Shares in issue', Math.round(b.sharesOutstanding).toLocaleString('en-ZA'), b.source === 'actual' ? 'Cap table' : 'Illustrative'] },
        ] },
      { title: 'Comparable peer groups (illustrative market data)', columns: [{ label: 'Peer group', format: 'text' }, { label: 'Examples', format: 'text' }, { label: 'EV / revenue', format: 'ratio' }, { label: 'EV / EBITDA', format: 'ratio' }],
        rows: PEER_GROUPS.map((p) => ({ cells: [p.name, p.examples, p.evRevenue, p.evEbitda] })) },
    ],
    notes: [sourceNote, ...b.notes, 'Market data (rates, multiples, peers) is illustrative and should be refreshed from a market data provider before external use.'],
  };
  const out = [summary, forecast, sotp, sens, assumptions];
  if (input.log?.length) out.push({ ...base, kind: 'valuation_log', title: `${input.title}: assumption log`, kpis: [], notes: [],
    tables: [{ columns: [{ label: 'When', format: 'text' }, { label: 'Who', format: 'text' }, { label: 'Scenario', format: 'text' }, { label: 'Assumption', format: 'text' }, { label: 'Before', format: 'text' }, { label: 'After', format: 'text' }, { label: 'Reason', format: 'text' }],
      rows: input.log.map((l) => ({ cells: [l.changedAt.replace('T', ' ').slice(0, 16), l.changedBy ?? '', l.scenario, ASSUMPTION_INFO[l.field as keyof typeof ASSUMPTION_INFO]?.label ?? l.field, JSON.stringify(l.before).slice(0, 60), JSON.stringify(l.after).slice(0, 60), l.reason] })) }] });
  if (input.snapshots?.length) out.push({ ...base, kind: 'valuation_snapshots', title: `${input.title}: valuation history`, kpis: [], notes: [],
    tables: [{ columns: [{ label: 'Date', format: 'text' }, { label: 'Valuation', format: 'text' }, { label: 'Scenario', format: 'text' }, { label: 'Figures', format: 'text' }, { label: 'Status', format: 'text' }, { label: 'Enterprise value', format: 'money' }, { label: 'Equity value', format: 'money' }, { label: 'Independent value', format: 'money' }],
      rows: input.snapshots.map((x) => ({ cells: [x.createdAt.slice(0, 10), x.label, x.scenario, x.dataSource, x.status, money(x.enterpriseValue), money(x.equityValue), x.verifiedValue ? money(x.verifiedValue) : null] })) }] });
  void pctv;
  return out;
}

/** What a report is built from: a snapshot (as it was frozen), or the live model for a scenario. */
export async function reportInput(db: Db, ctx: RequestContext, query: unknown) {
  const access = valuationAccess(ctx);
  const q = parse(z.object({ snapshot: z.uuid().optional(), scenario: z.enum(['bear', 'base', 'bull']).default('base'), source: z.enum(['auto', 'actual', 'illustrative']).default('auto'), format: z.enum(['pdf', 'xlsx']).default('pdf') }), query);
  const scope = await safe(() => resolveScope(db, undefined), null);
  const entity = scope?.label ?? 'Quintara';
  if (q.snapshot) {
    const s = await snapshotFull(db, q.snapshot);
    if (!access.view && !(s.approvedAt && ['approved', 'superseded'].includes(s.status))) throw forbidden('Investors see approved valuations only.');
    return { format: q.format, title: s.label, status: s.status, baseline: s.baseline, assumptions: s.assumptions, entity, snapshot: s,
      verified: s.verifiedValue ? { value: s.verifiedValue, firm: s.verifiedBy ?? '', date: s.verifiedOn ?? '' } : null, scenarios: undefined, log: undefined, snapshots: undefined };
  }
  if (!access.view) throw forbidden('Investors download approved valuations only.');
  const { baseline } = await baselineFor(db, q.source);
  const sc = await savedScenarios(db);
  const log = await db.query<{ scenario: string; field: string; before: unknown; after: unknown; reason: string; changedAt: string; changedBy: string | null }>(`SELECT l.scenario, l.field, l.before_value AS before, l.after_value AS after, l.reason, to_char(l.changed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "changedAt", (SELECT full_name FROM profiles p WHERE p.user_id = l.changed_by) AS "changedBy" FROM fin_valuation_assumption_log l ORDER BY l.changed_at DESC LIMIT 200`);
  const snapshots = await db.query<SnapshotRow>(`SELECT ${SNAPSHOT_COLS} FROM fin_valuation_snapshots s ORDER BY s.created_at DESC LIMIT 50`);
  return { format: q.format, title: `Company valuation · ${VALUATION_SCENARIO_LABELS[q.scenario]}`, status: 'estimate', baseline, assumptions: sc[q.scenario].assumptions, entity, snapshot: null,
    verified: null, scenarios: { bear: sc.bear.assumptions, base: sc.base.assumptions, bull: sc.bull.assumptions }, log, snapshots };
}

export { VALUATION_SCENARIOS };
