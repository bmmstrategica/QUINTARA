/**
 * QÉRA's feature management: one place that decides, for a person and a request, which capabilities are on.
 *
 * A capability is on for someone when its stage allows them (off: no one; internal: staff and named testers; beta:
 * staff and named beta users; live: its audience) and, when live, their plan, city and user category are among those
 * it targets (an empty list means all). Changes in the Admin Console apply within seconds, without a deployment.
 *
 * The same answer is used everywhere: routes a capability owns are refused (featureGate), its chat tools are not
 * offered to the model, its background jobs do not run, and the apps hide it.
 */
import { capability, DEFAULT_PLAN_LIMITS, ENTITLEMENTS, FEATURE_STAGES, QERA_CAPABILITIES, QERA_FEATURES, routeCapability, USER_CATEGORIES } from '@quintara/domain';
import type { FeatureControl, FeatureStage, PlanKey, PlanLimits, QeraFeature, UserCategory } from '@quintara/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, requireStaff } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Queryable, Row } from './db.ts';
import { forbidden, notFound, validation } from './errors.ts';

export interface FlagRow { key: string; stage: FeatureStage; tiers: string[]; markets: string[]; categories: UserCategory[]; note: string; updatedAt: string | null; updatedBy: string | null; testers: string[] }

/* ---------- Loading, with a short cache ---------- */

const TTL = 10_000;
const cache = new WeakMap<object, { at: number; rows: Map<string, FlagRow> }>();
export function invalidateFlags(db: Queryable) { cache.delete(db); }

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.replace(/^\{|\}$/g, '').split(',').filter(Boolean).map((x) => x.replace(/^"|"$/g, '')) : []);

export async function loadFlags(db: Queryable): Promise<Map<string, FlagRow>> {
  const hit = cache.get(db);
  if (hit && Date.now() - hit.at < TTL) return hit.rows;
  const rows = await db.query(`SELECT f.key, f.stage, f.tiers, f.markets, f.categories, f.note, f.updated_at, (SELECT full_name FROM staff_accounts WHERE user_id = f.updated_by) AS by,
      coalesce((SELECT array_agg(user_id::text) FROM qera_feature_testers t WHERE t.feature_key = f.key), '{}') AS testers FROM qera_features f`);
  const map = new Map<string, FlagRow>(rows.map((r: Row) => [r.key as string, {
    key: r.key as string, stage: r.stage as FeatureStage, tiers: arr(r.tiers), markets: arr(r.markets), categories: arr(r.categories) as UserCategory[], note: (r.note as string) ?? '',
    updatedAt: r.updated_at ? new Date(r.updated_at as string).toISOString() : null, updatedBy: (r.by as string) ?? null, testers: arr(r.testers),
  }]));
  cache.set(db, { at: Date.now(), rows: map });
  return map;
}

/** Whether a capability is on for anyone at all: background jobs stop when it is off. */
export async function anyoneHas(db: Queryable, key: string): Promise<boolean> {
  const f = (await loadFlags(db)).get(key);
  return Boolean(f && f.stage !== 'off');
}

/* ---------- Who someone is ---------- */

export interface Audience { userId: string | null; staff: boolean; plan: PlanKey; market: string; categories: UserCategory[] }

const PLAN_ORDER: PlanKey[] = ['essential', 'plus', 'elite', 'enterprise'];
const higher = (a: PlanKey, b: PlanKey) => (PLAN_ORDER.indexOf(a) >= PLAN_ORDER.indexOf(b) ? a : b);

/**
 * A person's QÉRA plan: the higher of a QÉRA subscription held on its own, and the plan that comes with their Quintara
 * membership. QÉRA does not need membership: without either, it is Essential.
 */
export async function planFor(db: Queryable, ctx: RequestContext): Promise<PlanKey> {
  if (!ctx.userId) return 'essential';
  const sub = (await db.query<{ plan_key: PlanKey }>(`SELECT plan_key FROM qera_subscriptions WHERE user_id = $1 AND status = 'active' AND (ends_at IS NULL OR ends_at > now())`, [ctx.userId]))[0]?.plan_key ?? 'essential';
  let viaMembership: PlanKey = 'essential';
  if (ctx.session) {
    const tier = ((await db.query<{ name: string }>('SELECT t.name FROM members m JOIN membership_tiers t ON t.id = m.tier_id WHERE m.id = $1', [ctx.session.memberId]))[0]?.name ?? '').toLowerCase();
    viaMembership = /private|charter|founding|founder|international|resident|elite|obsidian|platinum|emerald/.test(tier) ? 'elite' : /plus/.test(tier) ? 'plus' : 'plus';
  } else {
    const held = await db.query<{ category: string }>(`SELECT p.category FROM memberships m JOIN membership_products p ON p.id = m.product_id
      LEFT JOIN membership_holders h ON h.membership_id = m.id LEFT JOIN users u ON lower(u.email) = lower(h.email)
      WHERE (m.user_id = $1 OR u.id = $1) AND m.status IN ('active', 'complimentary', 'expiring') AND (m.ends_at IS NULL OR m.ends_at > now())`, [ctx.userId]);
    const cats = new Set(held.map((h) => h.category));
    viaMembership = cats.has('private_residency') ? 'elite' : cats.has('corporate') ? 'enterprise' : cats.has('plus') || cats.has('passport') ? 'plus' : 'essential';
  }
  return higher(sub, viaMembership);
}

export async function audienceOf(db: Queryable, ctx: RequestContext): Promise<Audience> {
  const staff = ctx.staffRoles.length > 0;
  const categories: UserCategory[] = [];
  if (staff) categories.push('staff');
  if (ctx.session) categories.push('member');
  else if (ctx.userId) categories.push('non_member');
  let persona: string | null = null;
  if (ctx.userId) persona = ((await db.query<{ persona: string | null }>('SELECT persona FROM qera_profile_settings WHERE user_id = $1', [ctx.userId]))[0]?.persona) ?? null;
  if (persona === 'resident' || persona === 'visitor' || persona === 'nomad') categories.push(persona);
  const market = (await db.query<{ slug: string }>('SELECT slug FROM markets WHERE id = $1', [ctx.marketId]))[0]?.slug ?? '';
  return { userId: ctx.userId, staff, plan: await planFor(db, ctx), market, categories };
}

/** The decision for one capability. */
export function decide(f: FlagRow | undefined, a: Audience, key: string): boolean {
  if (!f || f.stage === 'off') return false;
  const tester = a.userId !== null && f.testers.includes(a.userId);
  if (f.stage === 'internal') return a.staff || tester;
  if (f.stage === 'beta') return a.staff || tester;
  // Live: plan, city and category, each when set. Staff see every plan's capabilities (to support members).
  const tiers = f.tiers.length ? f.tiers : (QERA_FEATURES as readonly string[]).includes(key) ? (Object.keys(ENTITLEMENTS) as PlanKey[]).filter((p) => ENTITLEMENTS[p].includes(key as QeraFeature)) : [];
  if (tiers.length && !a.staff && !tiers.includes(a.plan)) return false;
  if (f.markets.length && !a.staff && !f.markets.includes(a.market)) return false;
  if (f.categories.length && !f.categories.some((c) => a.categories.includes(c))) return false;
  return true;
}

export async function featureMap(db: Queryable, ctx: RequestContext): Promise<Record<string, boolean>> {
  const [flags, a] = await Promise.all([loadFlags(db), audienceOf(db, ctx)]);
  const out: Record<string, boolean> = {};
  for (const key of flags.keys()) out[key] = decide(flags.get(key), a, key);
  return out;
}

export async function hasFeature(db: Queryable, ctx: RequestContext, key: string): Promise<boolean> {
  const [flags, a] = await Promise.all([loadFlags(db), audienceOf(db, ctx)]);
  return decide(flags.get(key), a, key);
}

export async function requireCapability(db: Queryable, ctx: RequestContext, key: string): Promise<void> {
  if (!(await hasFeature(db, ctx, key))) throw forbidden(`${capability(key)?.label ?? 'This part of QÉRA'} is not available yet.`);
}

/** What the apps need: the capabilities on for this person, their plan and its limits. */
export async function myFeatures(db: Queryable, ctx: RequestContext) {
  const [features, plan] = await Promise.all([featureMap(db, ctx), planFor(db, ctx)]);
  const row = (await db.query<{ name: string; limits: unknown }>('SELECT name, limits FROM qera_plans WHERE key = $1', [plan]))[0];
  const limits = { ...DEFAULT_PLAN_LIMITS[plan], ...((typeof row?.limits === 'string' ? JSON.parse(row.limits) : row?.limits) as Partial<PlanLimits> ?? {}) };
  return { features, plan, planName: row?.name ?? 'QÉRA Essential', limits, member: Boolean(ctx.session) };
}

/* ---------- The gate on the API ---------- */

/** Refuses any request to a route owned by a capability that is off for the person asking. */
export function registerFeatureGate(app: FastifyInstance, db: Queryable) {
  app.addHook('preHandler', async (request) => {
    const path = request.url.split('?')[0]!;
    if (!path.startsWith('/v1/') || path === '/v1/city/safety') return;   // safety is always open
    const key = routeCapability(request.method, path);
    if (!key) return;
    await requireCapability(db, request.ctx, key);
  });
}

/* ---------- The console ---------- */

const manager = (ctx: RequestContext) => {
  const id = requireStaff(ctx, 'admin.qera.view');
  if (!ctx.staffRoles.some((r) => ['admin', 'ceo', 'executive_admin', 'technology'].includes(r))) throw forbidden('Only administrators and the Technology & Product Manager change features.');
  return id;
};

export async function listControls(db: Queryable, ctx: RequestContext): Promise<{ controls: FeatureControl[]; markets: { slug: string; name: string }[]; plans: { key: string; name: string }[]; canManage: boolean }> {
  requireStaff(ctx, 'admin.qera.view');
  invalidateFlags(db);
  const flags = await loadFlags(db);
  const testerRows = await db.query<{ feature_key: string; user_id: string; email: string }>(`SELECT t.feature_key, t.user_id, u.email FROM qera_feature_testers t JOIN users u ON u.id = t.user_id ORDER BY u.email`);
  const controls: FeatureControl[] = QERA_CAPABILITIES.map((c) => {
    const f = flags.get(c.key);
    return {
      key: c.key, label: c.label, group: c.group, pillar: c.pillar, description: c.description, phase: c.phase, stage: f?.stage ?? 'off',
      tiers: f?.tiers ?? [], markets: f?.markets ?? [], categories: f?.categories ?? [], testers: testerRows.filter((t) => t.feature_key === c.key).map((t) => ({ userId: t.user_id, email: t.email })),
      jobs: c.jobs ?? [], tools: (c.tools ?? []) as string[], routes: c.routes ?? [], dependsOn: c.dependsOn ?? null, note: f?.note ?? '', updatedAt: f?.updatedAt ?? null, updatedBy: f?.updatedBy ?? null,
    };
  });
  // Other releases (sales channels) are listed too, so the console has one place for every switch.
  for (const [key, f] of flags) if (!controls.some((c) => c.key === key)) controls.push({ key, label: key.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase()), group: 'supporting', pillar: 'delivers', description: f.note, phase: 1, stage: f.stage, tiers: f.tiers, markets: f.markets, categories: f.categories, testers: [], jobs: [], tools: [], routes: [], dependsOn: null, note: f.note, updatedAt: f.updatedAt, updatedBy: f.updatedBy });
  const markets = await db.query<{ slug: string; name: string }>('SELECT slug, name FROM markets ORDER BY position, name');
  const plans = await db.query<{ key: string; name: string }>(`SELECT key, name FROM qera_plans ORDER BY array_position(ARRAY['essential', 'plus', 'elite', 'enterprise'], key)`);
  return { controls, markets, plans, canManage: ctx.staffRoles.some((r) => ['admin', 'ceo', 'executive_admin', 'technology'].includes(r)) };
}

const controlSchema = z.object({
  stage: z.enum(FEATURE_STAGES).optional(),
  tiers: z.array(z.enum(['essential', 'plus', 'elite', 'enterprise'])).max(4).optional(),
  markets: z.array(z.string().regex(/^[a-z0-9-]{1,60}$/)).max(50).optional(),
  categories: z.array(z.enum(USER_CATEGORIES)).max(6).optional(),
  note: z.string().trim().max(300).optional(),
});

export async function updateControl(db: Queryable, ctx: RequestContext, key: string, body: unknown) {
  const me = manager(ctx);
  if (capability(key)?.group === 'not_built') throw forbidden('That capability is not part of QÉRA and cannot be switched on.');
  const r = controlSchema.safeParse(body ?? {});
  if (!r.success) throw validation(r.error.issues);
  const b = r.data;
  const row = await db.query(`UPDATE qera_features SET stage = coalesce($2, stage), enabled = coalesce($2, stage) <> 'off',
      audience = CASE WHEN coalesce($2, stage) = 'internal' THEN 'staff' WHEN coalesce($5::text[], categories) && ARRAY['member']::text[] AND NOT (coalesce($5::text[], categories) && ARRAY['non_member']::text[]) THEN 'members' ELSE 'everyone' END,
      tiers = coalesce($3, tiers), markets = coalesce($4, markets), categories = coalesce($5, categories), note = coalesce($6, note), updated_by = $7, updated_at = now() WHERE key = $1 RETURNING key`,
  [key, b.stage ?? null, b.tiers ?? null, b.markets ?? null, b.categories ?? null, b.note ?? null, me]);
  if (!row.length) throw notFound('There is no such feature.');
  invalidateFlags(db);
  await audit(db, me, 'qera.feature.controlled', 'qera_feature', null, { key, ...b });
}

export async function addTester(db: Queryable, ctx: RequestContext, key: string, body: unknown) {
  const me = manager(ctx);
  const email = z.object({ email: z.email() }).safeParse(body ?? {});
  if (!email.success) throw validation(email.error.issues);
  const user = (await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email.data.email]))[0];
  if (!user) throw notFound('There is no account with that email address.');
  if (!(await db.query('SELECT 1 FROM qera_features WHERE key = $1', [key])).length) throw notFound('There is no such feature.');
  await db.query('INSERT INTO qera_feature_testers (feature_key, user_id, added_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [key, user.id, me]);
  invalidateFlags(db);
  await audit(db, me, 'qera.feature.tester_added', 'qera_feature', null, { key, user: user.id });
}

export async function removeTester(db: Queryable, ctx: RequestContext, key: string, userId: string) {
  const me = manager(ctx);
  await db.query('DELETE FROM qera_feature_testers WHERE feature_key = $1 AND user_id::text = $2', [key, userId]);
  invalidateFlags(db);
  await audit(db, me, 'qera.feature.tester_removed', 'qera_feature', null, { key, user: userId });
}

/* ---------- QÉRA plans held on their own ---------- */

export async function listSubscriptions(db: Queryable, ctx: RequestContext) {
  requireStaff(ctx, 'admin.qera.view');
  return db.query(`SELECT s.user_id AS "userId", u.email, s.plan_key AS plan, s.status, s.source, to_char(s.starts_at, 'YYYY-MM-DD') AS "startsAt", to_char(s.ends_at, 'YYYY-MM-DD') AS "endsAt", s.note
    FROM qera_subscriptions s JOIN users u ON u.id = s.user_id ORDER BY s.updated_at DESC LIMIT 200`);
}

/** Granting a plan (complimentary, beta or for staff testing). Paid subscriptions arrive with the payment connector. */
export async function grantSubscription(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = manager(ctx);
  const r = z.object({ email: z.email(), plan: z.enum(['essential', 'plus', 'elite', 'enterprise']), source: z.enum(['complimentary', 'beta', 'staff_grant']).default('complimentary'),
    endsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), note: z.string().trim().max(200).default('') }).safeParse(body ?? {});
  if (!r.success) throw validation(r.error.issues);
  const user = (await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [r.data.email]))[0];
  if (!user) throw notFound('There is no account with that email address.');
  await db.query(`INSERT INTO qera_subscriptions (user_id, plan_key, status, source, ends_at, granted_by, note) VALUES ($1, $2, 'active', $3, $4, $5, $6)
    ON CONFLICT (user_id) DO UPDATE SET plan_key = EXCLUDED.plan_key, status = 'active', source = EXCLUDED.source, ends_at = EXCLUDED.ends_at, granted_by = EXCLUDED.granted_by, note = EXCLUDED.note, updated_at = now()`,
  [user.id, r.data.plan, r.data.source, r.data.endsAt ?? null, me, r.data.note]);
  await audit(db, me, 'qera.subscription.granted', 'user', user.id, r.data);
}

export async function endSubscription(db: Queryable, ctx: RequestContext, userId: string) {
  const me = manager(ctx);
  await db.query(`UPDATE qera_subscriptions SET status = 'cancelled', updated_at = now() WHERE user_id::text = $1`, [userId]);
  await audit(db, me, 'qera.subscription.ended', 'user', null, { userId });
}

export const isStage = (s: string): s is FeatureStage => (FEATURE_STAGES as readonly string[]).includes(s);
