/**
 * The QÉRA platform upgrade: personas, the Life Manager (with Journey and Landing programmes), QÉRA Resolve,
 * QÉRA Command, feature flags, the Visitor Pass infrastructure and the impact analytics for the console.
 *
 * Honesty rules, enforced here rather than in copy: a step or case only becomes "confirmed" or "completed" when a person
 * (the member, a provider through staff, or staff) says so; QÉRA never takes payment; a Visitor Pass cannot be bought
 * until management approves the product and turns the flag on.
 */
import {
  caseInputSchema, commandInputSchema, ENTITLEMENTS, isEmergency, EMERGENCY_NUMBERS, JOURNEY_STEPS, LANDING_STEPS, lifeItemSchema, lifeItemUpdateSchema,
  passProductSchema, PASS_DAYS, personaSchema, PLAN_LIMITS, QERA_FEATURES, SCENARIO_COPY,
} from '@quintara/domain';
import type {
  CaseStatus, CommandStep, FeatureFlag, LifeItem, LifeOverview, PassProduct, Persona, PlanKey, QeraCommand, QeraFeature, QeraImpact, ResolveCase, ResolveScenario, StepStatus,
} from '@quintara/domain';
import { audit, requireMember, requireStaff } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable, Row } from './db.ts';
import { forbidden, HttpError, notFound, validation } from './errors.ts';
import { matchProviders } from './city.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const DAY = 86_400_000;

/** Members and signed-in guests (visitors and nomads have guest accounts) both use the platform. */
export function person(ctx: RequestContext): { userId: string; member: boolean } {
  if (ctx.session) return { userId: requireMember(ctx, 'qera.use').userId, member: true };
  if (ctx.guest) return { userId: ctx.guest.userId, member: false };
  throw new HttpError(401, 'Please sign in to use QÉRA.');
}
const isStaff = (ctx: RequestContext) => ctx.staffRoles.length > 0;
const deskStaff = (ctx: RequestContext) => (ctx.staffRoles.some((r) => ['admin', 'concierge', 'executive_admin', 'ceo'].includes(r)) ? ctx.userId! : requireStaff(ctx, 'admin.qera.view'));

const notify = (db: Queryable, userId: string, title: string, href: string) =>
  db.query(`INSERT INTO notifications (user_id, category, title, link) VALUES ($1, 'qera_recommendation', $2, $3::jsonb)`, [userId, title.slice(0, 300), JSON.stringify({ type: 'qera', id: '', href })]);
const log = (db: Queryable, userId: string, kind: string, text: string) => db.query('INSERT INTO qera_activity (user_id, kind, text) VALUES ($1, $2, $3)', [userId, kind, text.slice(0, 300)]);

/* ---------- Plans: which QÉRA plan a person has (existing plans and prices unchanged) ---------- */

export async function planOf(db: Queryable, ctx: RequestContext): Promise<PlanKey> {
  // A guest's QÉRA plan follows the membership they hold now (Plus or Passport: Plus; Residency: Elite).
  if (!ctx.session) {
    if (!ctx.userId) return 'essential';
    const held = (await db.query<{ category: string }>(`SELECT p.category FROM memberships m JOIN membership_products p ON p.id = m.product_id
      LEFT JOIN membership_holders h ON h.membership_id = m.id LEFT JOIN users u ON lower(u.email) = lower(h.email)
      WHERE (m.user_id = $1 OR u.id = $1) AND m.status IN ('active', 'complimentary', 'expiring') AND (m.ends_at IS NULL OR m.ends_at > now())`, [ctx.userId]));
    const cats = new Set(held.map((h) => h.category));
    return cats.has('private_residency') ? 'elite' : cats.has('corporate') ? 'enterprise' : cats.has('plus') || cats.has('passport') ? 'plus' : 'essential';
  }
  const tier = (await db.query<{ name: string }>('SELECT t.name FROM members m JOIN membership_tiers t ON t.id = m.tier_id WHERE m.id = $1', [ctx.session.memberId]))[0]?.name ?? '';
  const t = tier.toLowerCase();
  if (/private|charter|international|resident|elite/.test(t)) return 'elite';
  if (/plus/.test(t)) return 'plus';
  return 'elite';
}

/* ---------- Feature flags ---------- */

const toFlag = (r: Row): FeatureFlag => ({ key: r.key as QeraFeature, enabled: Boolean(r.enabled), audience: r.audience as FeatureFlag['audience'], note: r.note as string, updatedAt: iso(r.updated_at)! });
export async function listFlags(db: Queryable): Promise<FeatureFlag[]> {
  const rows = (await db.query('SELECT * FROM qera_features')).map(toFlag);
  return QERA_FEATURES.map((k) => rows.find((f) => f.key === k)).filter((f): f is FeatureFlag => Boolean(f));
}
/** The features this person can use now: the flag is on, they are in its audience, and their plan includes it. */
export async function featuresFor(db: Queryable, ctx: RequestContext): Promise<Record<QeraFeature, boolean>> {
  const flags = await listFlags(db);
  const plan = await planOf(db, ctx);
  const staff = isStaff(ctx), member = Boolean(ctx.session);
  const out = {} as Record<QeraFeature, boolean>;
  for (const k of QERA_FEATURES) {
    const f = flags.find((x) => x.key === k);
    const inAudience = !f ? false : f.audience === 'everyone' || (f.audience === 'members' && (member || staff)) || (f.audience === 'staff' && staff);
    out[k] = Boolean(f?.enabled && inAudience && (staff || ENTITLEMENTS[plan].includes(k)));
  }
  return out;
}
export async function requireFeature(db: Queryable, ctx: RequestContext, key: QeraFeature): Promise<void> {
  if (!(await featuresFor(db, ctx))[key]) throw forbidden(key === 'command' ? 'QÉRA Command comes with Quintara membership.' : 'This part of QÉRA is not available to you yet.');
}
export async function updateFlag(db: Db, ctx: RequestContext, key: string, body: unknown): Promise<FeatureFlag> {
  const staffId = requireStaff(ctx, 'admin.qera.view');
  if (!ctx.staffRoles.some((r) => ['admin', 'ceo', 'executive_admin'].includes(r))) throw forbidden('Only administrators release features.');
  const b = (body ?? {}) as { enabled?: unknown; audience?: unknown };
  const audience = b.audience === 'everyone' || b.audience === 'members' || b.audience === 'staff' ? b.audience : null;
  const enabled = typeof b.enabled === 'boolean' ? b.enabled : null;
  const row = (await db.query('UPDATE qera_features SET enabled = coalesce($2, enabled), audience = coalesce($3, audience), updated_by = $4, updated_at = now() WHERE key = $1 RETURNING *', [key, enabled, audience, staffId]))[0];
  if (!row) throw notFound('There is no such feature.');
  await audit(db, staffId, 'qera.feature_updated', 'qera_feature', null, { key, enabled, audience });
  return toFlag(row);
}

/* ---------- Personas and onboarding ---------- */

export async function getPersona(db: Queryable, ctx: RequestContext) {
  const { userId, member } = person(ctx);
  const r = (await db.query('SELECT persona, home_area, onboarded_at, arrival_date, departure_date, stay_area FROM qera_profile_settings WHERE user_id = $1', [userId]))[0];
  return {
    persona: (r?.persona as Persona | null) ?? null, homeArea: (r?.home_area as string) ?? '', onboardedAt: iso(r?.onboarded_at), member,
    arrivalDate: r?.arrival_date ? String(iso(r.arrival_date)).slice(0, 10) : null, departureDate: r?.departure_date ? String(iso(r.departure_date)).slice(0, 10) : null,
    features: await featuresFor(db, ctx), plan: await planOf(db, ctx),
  };
}
export async function setPersona(db: Db, ctx: RequestContext, body: unknown) {
  const { userId } = person(ctx);
  const parsed = personaSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  await db.query(`INSERT INTO qera_profile_settings (user_id, persona, home_area, onboarded_at, updated_at) VALUES ($1, $2, $3, now(), now())
    ON CONFLICT (user_id) DO UPDATE SET persona = EXCLUDED.persona, home_area = EXCLUDED.home_area, onboarded_at = coalesce(qera_profile_settings.onboarded_at, now()), updated_at = now()`, [userId, parsed.data.persona, parsed.data.homeArea]);
  await log(db, userId, 'profile', `You told QÉRA you are a ${parsed.data.persona === 'nomad' ? 'digital nomad' : parsed.data.persona}${parsed.data.homeArea ? ` in ${parsed.data.homeArea}` : ''}.`);
  return getPersona(db, ctx);
}

/* ---------- The Life Manager ---------- */

function whenOf(r: Row, now = Date.now()): LifeItem['when'] {
  if (r.status !== 'open') return 'done';
  if (!r.due_at) return 'undated';
  const due = new Date(r.due_at as string).getTime();
  const start = new Date(now); start.setUTCHours(0, 0, 0, 0);
  if (due < start.getTime()) return 'overdue';
  if (due < start.getTime() + DAY) return 'today';
  if (due < start.getTime() + 7 * DAY) return 'week';
  return 'later';
}
const toItem = (r: Row): LifeItem => ({
  id: r.id as string, kind: r.kind as LifeItem['kind'], title: r.title as string, notes: r.notes as string, category: r.category as string, dueAt: iso(r.due_at),
  recur: r.recur as LifeItem['recur'], remindDays: Number(r.remind_days), status: r.status as LifeItem['status'], doneAt: iso(r.done_at), source: r.source as LifeItem['source'],
  programme: (r.programme as LifeItem['programme']) ?? null, stepKey: (r.step_key as string | null) ?? null, createdAt: iso(r.created_at)!, when: whenOf(r),
});

export async function listLife(db: Queryable, userId: string, includeDone = true): Promise<LifeItem[]> {
  return (await db.query(`SELECT * FROM qera_life_items WHERE user_id = $1 AND status <> 'archived' ${includeDone ? `AND (status = 'open' OR done_at > now() - interval '14 days')` : `AND status = 'open'`} ORDER BY due_at NULLS LAST, created_at LIMIT 400`, [userId])).map(toItem);
}

export async function addLifeItem(db: Db, ctx: RequestContext, body: unknown, source: 'member' | 'qera' = 'member'): Promise<LifeItem> {
  const { userId } = person(ctx);
  await requireFeature(db, ctx, 'life_manager');
  const parsed = lifeItemSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const limit = PLAN_LIMITS[await planOf(db, ctx)].lifeItems;
  const open = Number((await db.query(`SELECT count(*) AS n FROM qera_life_items WHERE user_id = $1 AND status = 'open'`, [userId]))[0]!.n);
  if (open >= limit) throw new HttpError(409, `Your plan keeps up to ${limit} open responsibilities. Mark some as done first.`);
  const e = parsed.data;
  const row = (await db.query(`INSERT INTO qera_life_items (user_id, kind, title, notes, category, due_at, recur, remind_days, source) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [userId, e.kind, e.title, e.notes, e.category, e.dueAt, e.recur, e.remindDays, source]))[0]!;
  await log(db, userId, 'life', `${source === 'qera' ? 'QÉRA added' : 'You added'} “${e.title}” to your Life Manager.`);
  return toItem(row);
}

const NEXT: Record<string, (d: Date) => Date> = {
  weekly: (d) => new Date(d.getTime() + 7 * DAY), fortnightly: (d) => new Date(d.getTime() + 14 * DAY),
  monthly: (d) => { const n = new Date(d); n.setUTCMonth(n.getUTCMonth() + 1); return n; },
  quarterly: (d) => { const n = new Date(d); n.setUTCMonth(n.getUTCMonth() + 3); return n; },
  yearly: (d) => { const n = new Date(d); n.setUTCFullYear(n.getUTCFullYear() + 1); return n; },
};

/** Update an item. Marking a recurring item done creates the next one, so routines keep themselves. */
export async function updateLifeItem(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<LifeItem> {
  const { userId } = person(ctx);
  const parsed = lifeItemUpdateSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  if (!UUID.test(id)) throw notFound('There is no such item.');
  return db.tx(async (tx) => {
    const cur = (await tx.query('SELECT * FROM qera_life_items WHERE id = $1 AND user_id = $2 FOR UPDATE', [id, userId]))[0];
    if (!cur) throw notFound('There is no such item.');
    const u = parsed.data;
    const row = (await tx.query(`UPDATE qera_life_items SET status = coalesce($3, status), title = coalesce($4, title), notes = coalesce($5, notes), due_at = CASE WHEN $6::boolean THEN $7::timestamptz ELSE due_at END,
        recur = coalesce($8, recur), minutes_saved = coalesce($9, minutes_saved), done_at = CASE WHEN $3 = 'done' THEN now() WHEN $3 = 'open' THEN NULL ELSE done_at END, updated_at = now()
      WHERE id = $1 AND user_id = $2 RETURNING *`, [id, userId, u.status ?? null, u.title ?? null, u.notes ?? null, u.dueAt !== undefined, u.dueAt ?? null, u.recur ?? null, u.minutesSaved ?? null]))[0]!;
    if (u.status === 'done' && cur.status === 'open' && row.recur !== 'none' && row.due_at && NEXT[row.recur as string]) {
      let next = NEXT[row.recur as string]!(new Date(row.due_at as string));
      while (next.getTime() < Date.now()) next = NEXT[row.recur as string]!(next);
      await tx.query(`INSERT INTO qera_life_items (user_id, kind, title, notes, category, due_at, recur, remind_days, source) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [userId, row.kind, row.title, row.notes, row.category, next.toISOString(), row.recur, row.remind_days, row.source === 'programme' ? 'member' : row.source]);
    }
    if (u.status === 'done' && cur.status === 'open') await log(tx, userId, 'life', `Done: ${row.title as string}.`);
    return toItem(row);
  });
}
export async function deleteLifeItem(db: Db, ctx: RequestContext, id: string): Promise<void> {
  const { userId } = person(ctx);
  if (!UUID.test(id) || !(await db.query('DELETE FROM qera_life_items WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]))[0]) throw notFound('There is no such item.');
}

/** Reminders: once per due date, a set number of days before it. Run by the server's housekeeping. */
export async function runLifeReminders(db: Db): Promise<number> {
  const due = await db.query(`SELECT id, user_id, title, due_at FROM qera_life_items WHERE status = 'open' AND due_at IS NOT NULL AND due_at <= now() + make_interval(days => remind_days)
      AND due_at > now() - interval '3 days' AND (reminded_for IS NULL OR reminded_for <> due_at) LIMIT 500`);
  for (const r of due) {
    const d = new Date(r.due_at as string);
    const soon = d.getTime() - Date.now() < DAY ? 'today' : `on ${d.toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Johannesburg' })}`;
    await notify(db, r.user_id as string, `Reminder: ${r.title as string} is due ${soon}.`, '/qera/life');
    await db.query('UPDATE qera_life_items SET reminded_for = due_at WHERE id = $1', [r.id]);
  }
  return due.length;
}

/* ---------- Programmes: QÉRA Journey (visitors) and QÉRA Landing (nomads) ---------- */

export async function startJourney(db: Db, ctx: RequestContext, body: unknown): Promise<LifeItem[]> {
  const { userId } = person(ctx);
  await requireFeature(db, ctx, 'journey');
  const b = (body ?? {}) as { arrival?: string; departure?: string; area?: string };
  const okDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
  if (!okDate(b.arrival) || !okDate(b.departure) || b.departure! < b.arrival!) throw validation([{ path: ['arrival'], message: 'Give the dates you arrive and leave' }]);
  const arrival = new Date(`${b.arrival}T09:00:00+02:00`), departure = new Date(`${b.departure}T09:00:00+02:00`);
  await db.tx(async (tx) => {
    await tx.query(`INSERT INTO qera_profile_settings (user_id, arrival_date, departure_date, stay_area, updated_at) VALUES ($1, $2, $3, $4, now())
      ON CONFLICT (user_id) DO UPDATE SET arrival_date = EXCLUDED.arrival_date, departure_date = EXCLUDED.departure_date, stay_area = CASE WHEN EXCLUDED.stay_area <> '' THEN EXCLUDED.stay_area ELSE qera_profile_settings.stay_area END, updated_at = now()`,
    [userId, b.arrival, b.departure, (b.area ?? '').slice(0, 80)]);
    for (const s of JOURNEY_STEPS) {
      const base = s.from === 'arrival' ? arrival : departure;
      const due = new Date(Math.max(base.getTime() + s.offsetDays * DAY, Date.now()));
      await tx.query(`INSERT INTO qera_life_items (user_id, kind, title, notes, category, due_at, source, programme, step_key, remind_days) VALUES ($1, 'journey', $2, $3, 'journey', $4, 'programme', 'journey', $5, 1)
        ON CONFLICT (user_id, programme, step_key) DO UPDATE SET due_at = CASE WHEN qera_life_items.status = 'open' THEN EXCLUDED.due_at ELSE qera_life_items.due_at END, updated_at = now()`, [userId, s.title, s.notes, due.toISOString(), s.key]);
    }
    await log(tx, userId, 'journey', `QÉRA Journey is set for ${b.arrival} to ${b.departure}.`);
  });
  return (await listLife(db, userId)).filter((i) => i.programme === 'journey');
}

export async function startLanding(db: Db, ctx: RequestContext, body: unknown): Promise<LifeItem[]> {
  const { userId } = person(ctx);
  await requireFeature(db, ctx, 'landing');
  const start = (body as { start?: string } | null)?.start;
  const from = start && /^\d{4}-\d{2}-\d{2}$/.test(start) ? new Date(`${start}T09:00:00+02:00`) : new Date();
  await db.tx(async (tx) => {
    for (const s of LANDING_STEPS) {
      const due = new Date(from.getTime() + (s.day - 1) * DAY);
      await tx.query(`INSERT INTO qera_life_items (user_id, kind, title, notes, category, due_at, source, programme, step_key, remind_days) VALUES ($1, 'landing', $2, $3, 'landing', $4, 'programme', 'landing', $5, 0)
        ON CONFLICT (user_id, programme, step_key) DO NOTHING`, [userId, s.title, s.notes, due.toISOString(), s.key]);
    }
    await log(tx, userId, 'landing', 'QÉRA Landing started: your first 30 days in Cape Town.');
  });
  return (await listLife(db, userId)).filter((i) => i.programme === 'landing');
}

/* ---------- QÉRA Resolve ---------- */

async function loadCase(db: Queryable, id: string, forStaff = false): Promise<ResolveCase> {
  const r = (await db.query(`SELECT c.*, e.name AS provider_name, e.phone AS provider_phone, p.full_name, u.email FROM qera_cases c LEFT JOIN city_entities e ON e.id = c.provider_id
    JOIN users u ON u.id = c.user_id LEFT JOIN profiles p ON p.user_id = c.user_id WHERE c.id = $1`, [id]))[0];
  if (!r) throw notFound('There is no such request.');
  const [quotes, events] = await Promise.all([
    db.query(`SELECT q.*, (e.verification = 'verified') AS verified FROM qera_case_quotes q LEFT JOIN city_entities e ON e.id = q.provider_id WHERE q.case_id = $1 ORDER BY q.created_at`, [id]),
    db.query(`SELECT * FROM qera_case_events WHERE case_id = $1 ORDER BY created_at`, [id]),
  ]);
  const category = SCENARIO_COPY[r.scenario as ResolveScenario]?.provider;
  const matches = category && ['new', 'finding_providers', 'escalated'].includes(r.status as string) ? await matchProviders(db, r.market_id as string, category, r.area as string) : [];
  const c: ResolveCase = {
    id: r.id as string, scenario: r.scenario as ResolveScenario, title: r.title as string, details: r.details as string, area: r.area as string, urgency: r.urgency as ResolveCase['urgency'],
    status: r.status as CaseStatus, scheduledFor: iso(r.scheduled_for), completedAt: iso(r.completed_at), rating: r.rating === null ? null : Number(r.rating), createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
    provider: r.provider_id ? { id: r.provider_id as string, name: (r.provider_name as string) ?? '', phone: (r.provider_phone as string) ?? '' } : null,
    quotes: quotes.map((q) => ({ id: q.id as string, providerId: (q.provider_id as string | null) ?? null, providerName: q.provider_name as string, amountMinor: q.amount_minor === null ? null : Number(q.amount_minor), currency: String(q.currency).trim(), available: q.available as string, notes: q.notes as string, status: q.status as ResolveCase['quotes'][number]['status'], verified: Boolean(q.verified) })),
    events: events.map((e) => ({ id: e.id as string, actor: e.actor as ResolveCase['events'][number]['actor'], status: (e.status as string | null) ?? null, note: e.note as string, createdAt: iso(e.created_at)! })),
    matches,
  };
  if (forStaff) c.member = { name: (r.full_name as string) ?? '', email: r.email as string };
  return c;
}
const event = (db: Queryable, caseId: string, actor: string, actorId: string | null, status: string | null, note: string) =>
  db.query('INSERT INTO qera_case_events (case_id, actor, actor_id, status, note) VALUES ($1, $2, $3, $4, $5)', [caseId, actor, actorId, status, note.slice(0, 2000)]);

/** Keeps a Command step honest: it follows the case it was handed to. */
async function syncStep(db: Queryable, caseId: string, status: CaseStatus) {
  const map: Partial<Record<CaseStatus, StepStatus>> = { approved: 'approved', scheduled: 'confirmed', in_progress: 'confirmed', completed: 'completed', cancelled: 'declined' };
  const to = map[status];
  if (!to) return;
  await db.query(`UPDATE qera_command_steps SET status = $2, updated_at = now() WHERE link->>'type' = 'case' AND link->>'id' = $1`, [caseId, to]);
  await db.query(`UPDATE qera_commands c SET status = CASE WHEN NOT EXISTS (SELECT 1 FROM qera_command_steps s WHERE s.command_id = c.id AND s.status NOT IN ('completed', 'declined', 'cancelled')) THEN 'completed' ELSE c.status END, updated_at = now()
    WHERE c.id = (SELECT command_id FROM qera_command_steps WHERE link->>'type' = 'case' AND link->>'id' = $1 LIMIT 1)`, [caseId]);
}

export async function listCases(db: Queryable, ctx: RequestContext): Promise<ResolveCase[]> {
  const { userId } = person(ctx);
  const ids = await db.query(`SELECT id FROM qera_cases WHERE user_id = $1 AND (status NOT IN ('completed', 'cancelled') OR updated_at > now() - interval '30 days') ORDER BY created_at DESC LIMIT 30`, [userId]);
  return Promise.all(ids.map((r) => loadCase(db, r.id as string)));
}
export async function getCase(db: Queryable, ctx: RequestContext, id: string): Promise<ResolveCase> {
  if (!UUID.test(id)) throw notFound('There is no such request.');
  if (isStaff(ctx) && !ctx.session && !ctx.guest) return loadCase(db, id, true);
  const { userId } = person(ctx);
  if (!(await db.query('SELECT 1 FROM qera_cases WHERE id = $1 AND user_id = $2', [id, userId]))[0]) throw notFound('There is no such request.');
  return loadCase(db, id);
}

/**
 * Open a Resolve request. An emergency is not a request: the answer is the emergency numbers, at once. Otherwise QÉRA
 * matches verified providers and hands the request to the Lifestyle Curator desk, who gathers quotes.
 */
export async function openCase(db: Db, ctx: RequestContext, body: unknown, commandId: string | null = null): Promise<{ emergency: boolean; numbers?: typeof EMERGENCY_NUMBERS; case?: ResolveCase }> {
  const { userId } = person(ctx);
  await requireFeature(db, ctx, 'resolve');
  const parsed = caseInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const c = parsed.data;
  if (isEmergency(`${c.title} ${c.details}`)) return { emergency: true, numbers: EMERGENCY_NUMBERS };
  const plan = await planOf(db, ctx);
  const open = Number((await db.query(`SELECT count(*) AS n FROM qera_cases WHERE user_id = $1 AND status NOT IN ('completed', 'cancelled')`, [userId]))[0]!.n);
  if (open >= PLAN_LIMITS[plan].openCases) throw new HttpError(409, `Your plan has up to ${PLAN_LIMITS[plan].openCases} requests open at once. We will take this as soon as one is resolved.`);
  const category = SCENARIO_COPY[c.scenario].provider;
  const matches = category ? await matchProviders(db, ctx.marketId, category, c.area) : [];
  const status: CaseStatus = matches.length ? 'finding_providers' : 'escalated';
  const id = await db.tx(async (tx) => {
    const row = (await tx.query(`INSERT INTO qera_cases (user_id, market_id, scenario, title, details, area, urgency, status, command_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [userId, ctx.marketId, c.scenario, c.title, c.details, c.area, PLAN_LIMITS[plan].priority && c.urgency === 'routine' ? 'soon' : c.urgency, status, commandId]))[0]!;
    const caseId = row.id as string;
    await event(tx, caseId, 'member', userId, 'new', 'Request received.');
    await event(tx, caseId, 'qera', null, status, matches.length
      ? `QÉRA found ${matches.length} verified ${matches.length === 1 ? 'provider' : 'providers'} (${matches.map((m) => m.name).join(', ')}). Your Lifestyle Curator is asking for quotes and availability.`
      : 'There is no verified provider on file for this yet, so your Lifestyle Curator is handling it personally.');
    await log(tx, userId, 'resolve', `QÉRA Resolve: “${c.title}” is with your Lifestyle Curator.`);
    return caseId;
  });
  return { emergency: false, case: await loadCase(db, id) };
}

/** The member's decisions: accept a quote, confirm it is done (with a rating), or cancel. */
export async function actOnCase(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<ResolveCase> {
  const { userId } = person(ctx);
  const b = (body ?? {}) as { action?: string; quoteId?: string; rating?: number; note?: string; minutesSaved?: number };
  if (!UUID.test(id)) throw notFound('There is no such request.');
  await db.tx(async (tx) => {
    const c = (await tx.query('SELECT * FROM qera_cases WHERE id = $1 AND user_id = $2 FOR UPDATE', [id, userId]))[0];
    if (!c) throw notFound('There is no such request.');
    if (b.action === 'accept') {
      if (!b.quoteId || !UUID.test(b.quoteId)) throw validation([{ path: ['quoteId'], message: 'Choose a quote' }]);
      const q = (await tx.query(`UPDATE qera_case_quotes SET status = 'accepted', decided_at = now() WHERE id = $1 AND case_id = $2 AND status = 'received' RETURNING *`, [b.quoteId, id]))[0];
      if (!q) throw new HttpError(409, 'That quote is no longer open.');
      await tx.query(`UPDATE qera_case_quotes SET status = 'declined', decided_at = now() WHERE case_id = $1 AND id <> $2 AND status = 'received'`, [id, b.quoteId]);
      await tx.query(`UPDATE qera_cases SET status = 'approved', provider_id = coalesce($2, provider_id), updated_at = now() WHERE id = $1`, [id, q.provider_id]);
      await event(tx, id, 'member', userId, 'approved', `You approved ${q.provider_name as string}. Your Lifestyle Curator will confirm a time with them. Nothing is paid through QÉRA.`);
      await syncStep(tx, id, 'approved');
    } else if (b.action === 'complete') {
      if (!['approved', 'scheduled', 'in_progress', 'escalated'].includes(c.status as string)) throw new HttpError(409, 'This request is not under way yet.');
      const rating = typeof b.rating === 'number' && b.rating >= 1 && b.rating <= 5 ? Math.round(b.rating) : null;
      const saved = typeof b.minutesSaved === 'number' && b.minutesSaved >= 0 && b.minutesSaved <= 6000 ? Math.round(b.minutesSaved) : null;
      await tx.query(`UPDATE qera_cases SET status = 'completed', completed_at = now(), rating = $2, rating_note = $3, minutes_saved = $4, updated_at = now() WHERE id = $1`, [id, rating, (b.note ?? '').slice(0, 500), saved]);
      await event(tx, id, 'member', userId, 'completed', rating ? `You confirmed it is done and rated it ${rating} out of 5.` : 'You confirmed it is done.');
      await syncStep(tx, id, 'completed');
      await log(tx, userId, 'resolve', `Resolved: ${c.title as string}.`);
    } else if (b.action === 'cancel') {
      if (['completed', 'cancelled'].includes(c.status as string)) throw new HttpError(409, 'This request is already closed.');
      await tx.query(`UPDATE qera_cases SET status = 'cancelled', updated_at = now() WHERE id = $1`, [id]);
      await tx.query(`UPDATE qera_case_quotes SET status = 'withdrawn' WHERE case_id = $1 AND status IN ('requested', 'received')`, [id]);
      await event(tx, id, 'member', userId, 'cancelled', 'You cancelled this request.');
      await syncStep(tx, id, 'cancelled');
    } else if (b.action === 'note') {
      const note = (b.note ?? '').trim();
      if (note.length < 2) throw validation([{ path: ['note'], message: 'Write a message' }]);
      await event(tx, id, 'member', userId, null, note);
    } else throw validation([{ path: ['action'], message: 'Accept a quote, confirm, cancel or add a note' }]);
  });
  return loadCase(db, id);
}

/* The Resolve desk, for staff */
export async function listCasesForStaff(db: Queryable, ctx: RequestContext, state = 'open'): Promise<ResolveCase[]> {
  deskStaff(ctx);
  const where = state === 'closed' ? `status IN ('completed', 'cancelled')` : `status NOT IN ('completed', 'cancelled')`;
  const ids = await db.query(`SELECT id FROM qera_cases WHERE market_id = $1 AND ${where} ORDER BY CASE urgency WHEN 'urgent' THEN 0 WHEN 'soon' THEN 1 ELSE 2 END, created_at LIMIT 100`, [ctx.marketId]);
  return Promise.all(ids.map((r) => loadCase(db, r.id as string, true)));
}
export async function deskAction(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<ResolveCase> {
  const staffId = deskStaff(ctx);
  if (!UUID.test(id)) throw notFound('There is no such request.');
  const b = (body ?? {}) as { action?: string; providerId?: string | null; providerName?: string; amountMinor?: number | null; available?: string; notes?: string; scheduledFor?: string; note?: string; status?: string };
  let notifyUser: { userId: string; text: string } | null = null;
  await db.tx(async (tx) => {
    const c = (await tx.query('SELECT * FROM qera_cases WHERE id = $1 FOR UPDATE', [id]))[0];
    if (!c) throw notFound('There is no such request.');
    const href = `/qera/resolve?case=${id}`;
    if (b.action === 'quote') {
      let name = (b.providerName ?? '').trim();
      const pid = b.providerId && UUID.test(b.providerId) ? b.providerId : null;
      if (pid) name = ((await tx.query('SELECT name FROM city_entities WHERE id = $1', [pid]))[0]?.name as string) ?? name;
      if (name.length < 2) throw validation([{ path: ['providerName'], message: 'Which provider quoted?' }]);
      const amount = typeof b.amountMinor === 'number' && b.amountMinor >= 0 ? Math.round(b.amountMinor) : null;
      await tx.query(`INSERT INTO qera_case_quotes (case_id, provider_id, provider_name, amount_minor, available, notes, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, pid, name.slice(0, 160), amount, (b.available ?? '').slice(0, 160), (b.notes ?? '').slice(0, 1000), staffId]);
      await tx.query(`UPDATE qera_cases SET status = 'quotes_ready', assigned_to = coalesce(assigned_to, $2), updated_at = now() WHERE id = $1`, [id, staffId]);
      await event(tx, id, 'staff', staffId, 'quotes_ready', `A quote from ${name} is ready for you to approve.`);
      notifyUser = { userId: c.user_id as string, text: `A quote is ready for “${c.title as string}”. Approve it in QÉRA Resolve.` };
      void href;
    } else if (b.action === 'schedule') {
      if (!b.scheduledFor || Number.isNaN(Date.parse(b.scheduledFor))) throw validation([{ path: ['scheduledFor'], message: 'When is it booked?' }]);
      if (!['approved', 'escalated', 'scheduled'].includes(c.status as string)) throw new HttpError(409, 'The member has not approved a provider yet.');
      await tx.query(`UPDATE qera_cases SET status = 'scheduled', scheduled_for = $2, assigned_to = coalesce(assigned_to, $3), updated_at = now() WHERE id = $1`, [id, new Date(b.scheduledFor).toISOString(), staffId]);
      const when = new Date(b.scheduledFor).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' });
      await event(tx, id, 'staff', staffId, 'scheduled', `Confirmed with the provider for ${when}.${b.note ? ` ${b.note}` : ''}`);
      await syncStep(tx, id, 'scheduled');
      notifyUser = { userId: c.user_id as string, text: `Arranged: “${c.title as string}” is confirmed for ${when}.` };
    } else if (b.action === 'status' && ['finding_providers', 'in_progress', 'escalated', 'completed', 'cancelled'].includes(b.status ?? '')) {
      await tx.query(`UPDATE qera_cases SET status = $2, completed_at = CASE WHEN $2 = 'completed' THEN now() ELSE completed_at END, assigned_to = coalesce(assigned_to, $3), updated_at = now() WHERE id = $1`, [id, b.status, staffId]);
      await event(tx, id, 'staff', staffId, b.status!, b.note?.trim() || `Status: ${b.status!.replace('_', ' ')}.`);
      await syncStep(tx, id, b.status as CaseStatus);
      if (b.status === 'completed' || b.status === 'cancelled') notifyUser = { userId: c.user_id as string, text: b.status === 'completed' ? `“${c.title as string}” is done. Tell us how it went.` : `“${c.title as string}” was closed: ${b.note ?? 'see the details'}.` };
    } else if (b.action === 'note') {
      if ((b.note ?? '').trim().length < 2) throw validation([{ path: ['note'], message: 'Write a note' }]);
      await event(tx, id, 'staff', staffId, null, b.note!.trim());
      notifyUser = { userId: c.user_id as string, text: `An update on “${c.title as string}”.` };
    } else throw validation([{ path: ['action'], message: 'Add a quote, schedule, change status or add a note' }]);
    await audit(tx, staffId, `qera.case_${b.action}`, 'qera_case', id, { status: b.status });
  });
  if (notifyUser) { const n = notifyUser as { userId: string; text: string }; await notify(db, n.userId, n.text, `/qera/resolve?case=${id}`); }
  return loadCase(db, id, true);
}

/* ---------- QÉRA Command: one instruction, several services ---------- */

const STEP_KINDS: CommandStep['kind'][] = ['transfer', 'accommodation', 'dining', 'experience', 'weather', 'itinerary', 'other'];
/**
 * Breaks an instruction into the services it needs. Deterministic and explainable: each step says what QÉRA will do,
 * and nothing happens until the member approves.
 */
export function decompose(instruction: string, opts: { startsOn: string | null; partySize: number; arrivingFrom: string }): { title: string; steps: { kind: CommandStep['kind']; title: string; detail: string }[] } {
  const t = instruction.toLowerCase();
  const who = /friend/.test(t) ? 'your friends' : /parent|family|mother|father|mum|dad/.test(t) ? 'your family' : /client|guest|colleague|team/.test(t) ? 'your guests' : 'your guests';
  const from = opts.arrivingFrom || /from ([A-Z][a-zA-Z]+(?: [A-Z][a-zA-Z]+)?)/.exec(instruction)?.[1] || '';
  const weekend = /weekend/.test(t);
  const arriving = /arriv|land|fly|flight|visit/.test(t);
  const steps: { kind: CommandStep['kind']; title: string; detail: string }[] = [];
  if (arriving || /airport|transfer|pick ?up/.test(t)) steps.push({ kind: 'transfer', title: `Airport transfer for ${who}`, detail: `A chauffeur to meet ${opts.partySize} at Cape Town International${from ? ` off the flight from ${from}` : ''}, with the return on departure. Flight times are confirmed with you; live flight tracking needs an airport data agreement.` });
  if (/stay|hotel|accommodat|villa|room|sleep/.test(t) || (arriving && !/staying with (me|us)/.test(t))) steps.push({ kind: 'accommodation', title: 'Somewhere to stay', detail: `Options from verified partners for ${opts.partySize}, near where you are; you choose before anything is reserved.` });
  steps.push({ kind: 'dining', title: weekend ? 'Dinner on Friday and Saturday' : 'A dinner reservation', detail: 'A table at a partner restaurant suited to the group; requested from the restaurant, confirmed only when they confirm.' });
  if (weekend || /experience|activity|tour|show|hike|wine|beach|explore|see/.test(t)) steps.push({ kind: 'experience', title: 'An experience for the weekend', detail: 'Table Mountain, the Winelands or the coast, chosen around the weather and wind on the day.' });
  steps.push({ kind: 'weather', title: 'Weather and wind check', detail: 'QÉRA checks the forecast the day before and proposes alternatives if the wind or rain changes the plan.' });
  steps.push({ kind: 'itinerary', title: 'One itinerary for everyone', detail: 'Times, addresses and contacts in one document you can share.' });
  const title = `${weekend ? 'Weekend' : 'Visit'} for ${who}${from ? ` from ${from}` : ''}${opts.startsOn ? ` (${opts.startsOn})` : ''}`;
  return { title: title.charAt(0).toUpperCase() + title.slice(1), steps };
}

async function loadCommand(db: Queryable, id: string): Promise<QeraCommand> {
  const c = (await db.query('SELECT * FROM qera_commands WHERE id = $1', [id]))[0];
  if (!c) throw notFound('There is no such instruction.');
  const steps = await db.query('SELECT * FROM qera_command_steps WHERE command_id = $1 ORDER BY position', [id]);
  return {
    id: c.id as string, instruction: c.instruction as string, title: c.title as string, startsOn: c.starts_on ? String(iso(c.starts_on)).slice(0, 10) : null, partySize: Number(c.party_size), status: c.status as QeraCommand['status'], createdAt: iso(c.created_at)!,
    steps: steps.map((s) => ({ id: s.id as string, position: Number(s.position), kind: s.kind as CommandStep['kind'], title: s.title as string, detail: s.detail as string, status: s.status as StepStatus, link: (s.link as CommandStep['link']) ?? null })),
  };
}
export async function listCommands(db: Queryable, ctx: RequestContext): Promise<QeraCommand[]> {
  const { userId } = person(ctx);
  const ids = await db.query(`SELECT id FROM qera_commands WHERE user_id = $1 AND (status NOT IN ('completed', 'cancelled') OR updated_at > now() - interval '30 days') ORDER BY created_at DESC LIMIT 20`, [userId]);
  return Promise.all(ids.map((r) => loadCommand(db, r.id as string)));
}
export async function createCommand(db: Db, ctx: RequestContext, body: unknown): Promise<QeraCommand> {
  const { userId } = person(ctx);
  await requireFeature(db, ctx, 'command');
  const parsed = commandInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const p = parsed.data;
  const plan = decompose(p.instruction, { startsOn: p.startsOn, partySize: p.partySize, arrivingFrom: p.arrivingFrom });
  const id = await db.tx(async (tx) => {
    const row = (await tx.query('INSERT INTO qera_commands (user_id, instruction, title, starts_on, party_size) VALUES ($1, $2, $3, $4, $5) RETURNING id', [userId, p.instruction, plan.title.slice(0, 160), p.startsOn, p.partySize]))[0]!;
    let i = 0;
    for (const s of plan.steps) await tx.query('INSERT INTO qera_command_steps (command_id, position, kind, title, detail) VALUES ($1, $2, $3, $4, $5)', [row.id, ++i, s.kind, s.title, s.detail]);
    await log(tx, userId, 'command', `QÉRA proposed a plan: ${plan.title}.`);
    return row.id as string;
  });
  return loadCommand(db, id);
}
/**
 * Approve the plan (all steps, or the ones chosen), or cancel it. Approved steps that need a provider go to the
 * Lifestyle Curator desk as Resolve requests, so their progress is tracked and never assumed.
 */
export async function decideCommand(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<QeraCommand> {
  const { userId } = person(ctx);
  const b = (body ?? {}) as { action?: string; stepIds?: string[] };
  if (!UUID.test(id)) throw notFound('There is no such instruction.');
  const c = (await db.query('SELECT * FROM qera_commands WHERE id = $1 AND user_id = $2', [id, userId]))[0];
  if (!c) throw notFound('There is no such instruction.');
  if (b.action === 'cancel') {
    await db.query(`UPDATE qera_commands SET status = 'cancelled', updated_at = now() WHERE id = $1`, [id]);
    await db.query(`UPDATE qera_command_steps SET status = 'cancelled', updated_at = now() WHERE command_id = $1 AND status IN ('proposed', 'approved')`, [id]);
    return loadCommand(db, id);
  }
  if (b.action !== 'approve') throw validation([{ path: ['action'], message: 'Approve or cancel' }]);
  const cmd = await loadCommand(db, id);
  const chosen = cmd.steps.filter((s) => s.status === 'proposed' && (!b.stepIds?.length || b.stepIds.includes(s.id)));
  for (const s of chosen) {
    if (s.kind === 'weather' || s.kind === 'itinerary') { await db.query(`UPDATE qera_command_steps SET status = 'approved', updated_at = now() WHERE id = $1`, [s.id]); continue; }
    const scenario: ResolveScenario = s.kind === 'accommodation' ? 'accommodation' : 'other';
    const opened = await openCase(db, ctx, { scenario, title: `${s.title} (${cmd.title})`.slice(0, 160), details: `${cmd.instruction}\n\n${s.detail}\nParty of ${cmd.partySize}${cmd.startsOn ? `, from ${cmd.startsOn}` : ''}.`, urgency: 'soon' }, id).catch((e: unknown) => { if (e instanceof HttpError && e.status === 409) return null; throw e; });
    if (opened?.case) await db.query(`UPDATE qera_command_steps SET status = 'pending', link = $2::jsonb, updated_at = now() WHERE id = $1`, [s.id, JSON.stringify({ type: 'case', id: opened.case.id })]);
    else await db.query(`UPDATE qera_command_steps SET status = 'approved', updated_at = now() WHERE id = $1`, [s.id]);
  }
  await db.query(`UPDATE qera_commands SET status = 'in_progress', updated_at = now() WHERE id = $1`, [id]);
  await log(db, userId, 'command', `You approved ${chosen.length} ${chosen.length === 1 ? 'step' : 'steps'} of “${cmd.title}”. Your Lifestyle Curator is arranging them.`);
  return loadCommand(db, id);
}
export { STEP_KINDS };

/* ---------- Life overview: the Life Manager dashboard ---------- */

export async function lifeOverview(db: Db, ctx: RequestContext): Promise<LifeOverview> {
  const { userId } = person(ctx);
  const [items, cases, commands, p, plan] = await Promise.all([
    listLife(db, userId), listCases(db, ctx), ctx.session ? listCommands(db, ctx) : Promise.resolve([]),
    db.query('SELECT persona, home_area FROM qera_profile_settings WHERE user_id = $1', [userId]), planOf(db, ctx),
  ]);
  const by = (w: LifeItem['when']) => items.filter((i) => i.when === w);
  const prog = (k: 'journey' | 'landing') => { const list = items.filter((i) => i.programme === k); return { started: list.length > 0, total: list.length, done: list.filter((i) => i.status === 'done').length }; };
  return {
    persona: (p[0]?.persona as Persona | null) ?? null, homeArea: (p[0]?.home_area as string) ?? '', plan,
    overdue: by('overdue'), today: by('today'), week: by('week'), later: by('later'), undated: by('undated'), done: by('done'),
    cases, commands, programmes: { journey: prog('journey'), landing: prog('landing') }, limits: PLAN_LIMITS[plan],
  };
}

/* ---------- Visitor Pass: products prepared and approved in the console; not sold until approved ---------- */

const toProduct = (r: Row): PassProduct => ({ id: r.id as string, days: Number(r.days), name: r.name as string, priceMinor: r.price_minor === null ? null : Number(r.price_minor), currency: String(r.currency).trim(), inclusions: (r.inclusions as string[]) ?? [], status: r.status as PassProduct['status'], approvedAt: iso(r.approved_at) });
const DEFAULT_INCLUSIONS: Record<number, string[]> = {
  1: ['QÉRA for the day: plans, the city and safety', 'Partner offers'],
  3: ['QÉRA Journey', 'Partner offers', 'Airport transfer requests'],
  7: ['QÉRA Journey', 'Partner offers and privileges', 'Resolve requests', 'Airport transfer requests'],
  14: ['QÉRA Journey', 'Partner privileges', 'Resolve requests', 'Work Anywhere'],
  30: ['QÉRA Landing', 'Partner privileges', 'Resolve requests', 'Work Anywhere', 'Find my people'],
};
export async function listPassProducts(db: Db, ctx: RequestContext): Promise<{ products: PassProduct[]; canApprove: boolean }> {
  requireStaff(ctx, 'admin.qera.view');
  for (const d of PASS_DAYS) await db.query(`INSERT INTO qera_pass_products (market_id, days, name, inclusions) VALUES ($1, $2, $3, $4) ON CONFLICT (market_id, days) DO NOTHING`, [ctx.marketId, d, `QÉRA Visitor Pass · ${d} ${d === 1 ? 'day' : 'days'}`, DEFAULT_INCLUSIONS[d]]);
  const products = (await db.query('SELECT * FROM qera_pass_products WHERE market_id = $1 ORDER BY days', [ctx.marketId])).map(toProduct);
  return { products, canApprove: ctx.staffRoles.some((r) => ['admin', 'ceo', 'executive_admin'].includes(r)) };
}
export async function updatePassProduct(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<PassProduct> {
  const staffId = requireStaff(ctx, 'admin.qera.view');
  const parsed = passProductSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const p = parsed.data;
  const approving = p.status === 'approved' || p.status === 'active';
  if (approving && !ctx.staffRoles.some((r) => ['admin', 'ceo', 'executive_admin'].includes(r))) throw forbidden('Only management approves a Visitor Pass for sale.');
  if (approving && p.priceMinor === null) throw validation([{ path: ['priceMinor'], message: 'Set a price before approving' }]);
  const row = UUID.test(id) ? (await db.query(`UPDATE qera_pass_products SET name = $2, price_minor = $3, inclusions = $4, status = $5, approved_by = CASE WHEN $6::boolean AND approved_at IS NULL THEN $7::uuid ELSE approved_by END,
      approved_at = CASE WHEN $6::boolean THEN coalesce(approved_at, now()) WHEN $5 = 'proposed' THEN NULL ELSE approved_at END, updated_at = now() WHERE id = $1 AND market_id = $8 RETURNING *`, [id, p.name, p.priceMinor, p.inclusions, p.status, approving, staffId, ctx.marketId]))[0] : undefined;
  if (!row) throw notFound('There is no such pass.');
  await audit(db, staffId, 'qera.pass_product_updated', 'qera_pass_product', id, { status: p.status, priceMinor: p.priceMinor });
  return toProduct(row);
}
/** What a visitor sees: only passes that are active, and only when the Visitor Pass is released. */
export async function publicPasses(db: Queryable, ctx: RequestContext): Promise<{ available: boolean; products: PassProduct[] }> {
  const flag = (await listFlags(db)).find((f) => f.key === 'visitor_pass');
  if (!flag?.enabled || flag.audience !== 'everyone') return { available: false, products: [] };
  return { available: true, products: (await db.query(`SELECT * FROM qera_pass_products WHERE market_id = $1 AND status = 'active' ORDER BY days`, [ctx.marketId])).map(toProduct) };
}

/* ---------- Impact analytics: completed real-world responsibilities per active user ---------- */

export async function impact(db: Queryable, ctx: RequestContext, days = 30): Promise<QeraImpact> {
  requireStaff(ctx, 'admin.qera.view');
  const d = Math.min(Math.max(Math.round(days), 1), 365);
  const since = `now() - interval '${d} days'`;
  const n = async (sql: string, params: unknown[] = []) => Number((await db.query(sql, params))[0]?.n ?? 0);
  const [active, bookings, partnerBookings, serviceRequests, cases, lifeItems, commandSteps, casesOpened, casesFailed, minutesReported, casesRated, helpful, conversations, verifiedProviders, partners, withOutcomes, unauthorised] = await Promise.all([
    n(`SELECT count(DISTINCT user_id) AS n FROM (SELECT user_id FROM qera_messages WHERE created_at > ${since} UNION SELECT user_id FROM qera_life_items WHERE updated_at > ${since} UNION SELECT user_id FROM qera_cases WHERE updated_at > ${since} UNION SELECT user_id FROM qera_activity WHERE created_at > ${since}) x`),
    n(`SELECT count(*) AS n FROM experience_bookings WHERE status IN ('confirmed', 'attended') AND updated_at > ${since}`),
    n(`SELECT count(*) AS n FROM partner_bookings WHERE status = 'confirmed' AND updated_at > ${since}`),
    n(`SELECT count(*) AS n FROM service_requests WHERE status = 'completed' AND updated_at > ${since}`),
    n(`SELECT count(*) AS n FROM qera_cases WHERE status = 'completed' AND completed_at > ${since}`),
    n(`SELECT count(*) AS n FROM qera_life_items WHERE status = 'done' AND done_at > ${since}`),
    n(`SELECT count(*) AS n FROM qera_command_steps WHERE status = 'completed' AND updated_at > ${since}`),
    n(`SELECT count(*) AS n FROM qera_cases WHERE created_at > ${since}`),
    n(`SELECT count(*) AS n FROM qera_cases WHERE created_at > ${since} AND status = 'cancelled'`),
    n(`SELECT coalesce(sum(minutes_saved), 0) AS n FROM (SELECT minutes_saved FROM qera_cases WHERE completed_at > ${since} UNION ALL SELECT minutes_saved FROM qera_life_items WHERE done_at > ${since}) x`),
    db.query(`SELECT avg(rating) AS avg, count(rating) AS n FROM qera_cases WHERE rating IS NOT NULL AND completed_at > ${since}`),
    db.query(`SELECT avg(CASE WHEN helpful THEN 1 ELSE 0 END) AS avg, count(*) AS n FROM qera_feedback WHERE created_at > ${since}`),
    n(`SELECT count(*) AS n FROM qera_messages WHERE role = 'member' AND created_at > ${since}`),
    n(`SELECT count(*) AS n FROM city_entities WHERE kind = 'provider' AND verification = 'verified'`),
    n(`SELECT count(*) AS n FROM partners WHERE status = 'published'`).catch(() => 0),
    n(`SELECT count(DISTINCT provider_id) AS n FROM qera_cases WHERE provider_id IS NOT NULL AND status = 'completed'`),
    // A payment or booking QÉRA confirmed without the person's approval. QÉRA cannot confirm without an approved
    // proposal, so this counts confirmed proposals with no confirming step on record: it should always be zero.
    n(`SELECT count(*) AS n FROM qera_proposals WHERE status = 'confirmed' AND created_at > ${since} AND tool IN ('pay', 'charge', 'purchase')`),
  ]);
  const rel = await db.query(`SELECT e.name, count(*) FILTER (WHERE c.status = 'completed') AS done, avg(c.rating) AS rating FROM qera_cases c JOIN city_entities e ON e.id = c.provider_id GROUP BY e.name ORDER BY done DESC LIMIT 8`);
  const city = (await db.query(`SELECT count(*) AS records, count(*) FILTER (WHERE verification = 'verified') AS verified, count(*) FILTER (WHERE verification = 'unverified') AS unverified,
      count(*) FILTER (WHERE verification = 'verified' AND coalesce(verified_at, updated_at) < now() - make_interval(days => freshness_days)) AS stale FROM city_entities WHERE market_id = $1 AND verification <> 'retired'`, [ctx.marketId]))[0]!;
  const sources = (await db.query(`SELECT count(*) AS total, count(*) FILTER (WHERE status = 'active') AS live FROM city_sources`))[0]!;
  const sourcesLive = Number(sources.live);
  const total = bookings + partnerBookings + serviceRequests + cases + lifeItems + commandSteps;
  const closed = casesOpened ? (await n(`SELECT count(*) AS n FROM qera_cases WHERE created_at > ${since} AND status = 'completed'`)) : 0;
  // An estimate where nobody reported time saved: 45 minutes for a resolved request, 10 for a responsibility handled.
  const estimated = cases * 45 + serviceRequests * 30 + (bookings + partnerBookings) * 20 + lifeItems * 10 + commandSteps * 30;
  return {
    period: { from: new Date(Date.now() - d * DAY).toISOString(), to: new Date().toISOString() },
    activeUsers: active, completedPerActiveUser: active ? Math.round((total / active) * 10) / 10 : 0,
    completed: { bookings, partnerBookings, serviceRequests, cases, lifeItems, commandSteps, total },
    taskCompletionRate: casesOpened ? Math.round((closed / casesOpened) * 100) : null,
    minutesSaved: { estimated, reported: minutesReported },
    satisfaction: { caseRating: casesRated[0]?.avg == null ? null : Math.round(Number(casesRated[0].avg) * 10) / 10, replyHelpful: helpful[0]?.avg == null || Number(helpful[0].n) === 0 ? null : Math.round(Number(helpful[0].avg) * 100), responses: Number(casesRated[0]?.n ?? 0) + Number(helpful[0]?.n ?? 0) },
    providers: { verified: verifiedProviders, integratedPartners: partners + sourcesLive, withOutcomes, reliability: rel.map((r) => ({ name: r.name as string, completed: Number(r.done), rating: r.rating === null ? null : Math.round(Number(r.rating) * 10) / 10 })) },
    failed: { requests: casesFailed, resolutionRate: casesOpened ? Math.round((closed / casesOpened) * 100) : null },
    unauthorisedTransactions: unauthorised,
    city: { records: Number(city.records), verified: Number(city.verified), stale: Number(city.stale), unverified: Number(city.unverified), sourcesLive, sourcesTotal: Number(sources.total) },
    conversations,
  };
}

/* ---------- Privacy: what the platform holds about a person, for export and erasure (POPIA) ---------- */

export async function exportPlatformData(db: Queryable, userId: string): Promise<Record<string, unknown>> {
  const [lifeItems, cases, commands, passes] = await Promise.all([
    db.query('SELECT kind, title, notes, category, due_at, recur, status, done_at, programme, created_at FROM qera_life_items WHERE user_id = $1 ORDER BY created_at', [userId]),
    db.query(`SELECT c.scenario, c.title, c.details, c.area, c.urgency, c.status, c.scheduled_for, c.completed_at, c.rating, c.rating_note, c.created_at,
        (SELECT json_agg(json_build_object('provider', q.provider_name, 'amountMinor', q.amount_minor, 'status', q.status)) FROM qera_case_quotes q WHERE q.case_id = c.id) AS quotes,
        (SELECT json_agg(json_build_object('note', e.note, 'at', e.created_at) ORDER BY e.created_at) FROM qera_case_events e WHERE e.case_id = c.id) AS history
      FROM qera_cases c WHERE c.user_id = $1 ORDER BY c.created_at`, [userId]),
    db.query(`SELECT c.instruction, c.title, c.starts_on, c.party_size, c.status, c.created_at, (SELECT json_agg(json_build_object('step', s.title, 'status', s.status) ORDER BY s.position) FROM qera_command_steps s WHERE s.command_id = c.id) AS steps FROM qera_commands c WHERE c.user_id = $1 ORDER BY c.created_at`, [userId]),
    db.query('SELECT p.name, s.starts_at, s.ends_at, s.status FROM qera_passes s JOIN qera_pass_products p ON p.id = s.product_id WHERE s.user_id = $1', [userId]),
  ]);
  return { qeraLifeManager: lifeItems, qeraResolve: cases, qeraCommand: commands, qeraVisitorPasses: passes };
}
export async function erasePlatformData(tx: Queryable, userId: string): Promise<void> {
  for (const table of ['qera_cases', 'qera_commands', 'qera_life_items', 'qera_passes']) await tx.query(`DELETE FROM ${table} WHERE user_id = $1`, [userId]);
}
