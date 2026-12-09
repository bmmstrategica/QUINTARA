/**
 * QÉRA Social Studio, the person's side: brands, connected accounts, the media library, publications and their
 * platform versions, approvals and autonomy, QÉRA's planner, Pinterest mood boards, entitlements and activity.
 *
 * Isolation: every query is filtered by the signed-in user (or a brand they were invited to). An account can only
 * publish for the brand it belongs to; a variant is checked against that again by the publisher.
 * Tokens are sealed at rest and never leave this module; nothing here returns them.
 */
import { randomBytes } from 'node:crypto';
import {
  adaptForPlatform, AUTONOMY_LEVELS, buildMoodBoard, DEFAULT_AUTONOMY_SCOPE, DEFAULT_SOCIAL_LIMITS, parseSocialInstruction, planContent, platformLabel,
  sensitiveReasons, STUDIO_PLATFORMS, VARIANT_STATUS_LABEL,
} from '@quintara/domain';
import type { AutonomyScope, BrandProfile, PlanKey, SocialLimits, SocialIntent, StudioPlatform } from '@quintara/domain';
import { z } from 'zod';
import { openAddress, sealAddress } from '../calendar.ts';
import { audit } from '../context.ts';
import type { RequestContext } from '../context.ts';
import type { Db, Queryable, Row } from '../db.ts';
import { conflict, forbidden, HttpError, notFound, validation } from '../errors.ts';
import { featureMap, planFor } from '../features.ts';
import type { ObjectStore } from '../objects.ts';
import { person } from '../platform.ts';
import { loadSettings } from '../qera-gateway/model.ts';
import type { LlmProvider, ProviderName } from '../qera-gateway/providers.ts';
import { zonedInstant } from '../time.ts';
import { liveConnector, pkce, sandboxConnector } from './connectors.ts';
import type { Connector, SocialConfig } from './connectors.ts';

export interface SocialDeps { config: SocialConfig | null; objects?: ObjectStore | null; providers: Partial<Record<ProviderName, LlmProvider>>; kick?: () => void }

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw validation(r.error.issues);
  return r.data;
}
const uuid = z.uuid();
const PLATFORM = z.enum(STUDIO_PLATFORMS);
const month = () => new Date().toISOString().slice(0, 7);
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.replace(/^\{|\}$/g, '').split(',').filter(Boolean).map((x) => x.replace(/^"|"$/g, '')) : []);

/* ---------- Who, what they may do, and their limits ---------- */

export const userOf = (ctx: RequestContext) => person(ctx).userId;

export async function socialLimits(db: Queryable, ctx: RequestContext): Promise<{ plan: PlanKey; limits: SocialLimits }> {
  const plan = await planFor(db, ctx);
  const row = (await db.query<{ limits: unknown }>('SELECT limits FROM qera_plans WHERE key = $1', [plan]))[0];
  const lim = (typeof row?.limits === 'string' ? JSON.parse(row.limits) : row?.limits) as { social?: Partial<SocialLimits> } | undefined;
  return { plan, limits: { ...DEFAULT_SOCIAL_LIMITS[plan], ...(lim?.social ?? {}) } };
}

export async function usage(db: Queryable, userId: string) {
  const r = (await db.query<{ accounts: string; brands: string; posts: string; storage: string; ai: string | null }>(`SELECT
      (SELECT count(*) FROM social_accounts WHERE user_id = $1 AND status <> 'revoked')::text AS accounts,
      (SELECT count(*) FROM social_brands WHERE user_id = $1 AND NOT archived)::text AS brands,
      (SELECT count(*) FROM social_variants WHERE user_id = $1 AND status NOT IN ('draft', 'cancelled', 'pending_approval') AND coalesce(scheduled_at, created_at) >= date_trunc('month', now()))::text AS posts,
      (SELECT coalesce(sum(bytes), 0) FROM social_media WHERE user_id = $1)::text AS storage,
      (SELECT ai_generations FROM social_usage WHERE user_id = $1 AND period = $2)::text AS ai`, [userId, month()]))[0]!;
  return { accounts: Number(r.accounts), brands: Number(r.brands), monthlyPosts: Number(r.posts), storageMb: Math.round(Number(r.storage) / 1048576 * 10) / 10, aiGenerations: Number(r.ai ?? 0) };
}

function overLimit(what: string, limit: number) { return new HttpError(402, `Your QÉRA plan includes ${limit} ${what}. Upgrade your plan to add more.`); }

export async function requireSocial(db: Queryable, ctx: RequestContext, flag = 'social_studio') {
  const userId = userOf(ctx);
  const f = await featureMap(db, ctx);
  if (!f.social_studio) throw forbidden('QÉRA Social Studio is not available to you yet.');
  if (flag !== 'social_studio' && !f[flag]) throw forbidden('That part of Social Studio is switched off at the moment.');
  return { userId, flags: f };
}

/** A brand the person owns, or was invited to with at least `need`. */
export async function brandFor(db: Queryable, userId: string, brandId: string, need: 'view' | 'edit' | 'approve' = 'view') {
  const b = (await db.query<Row>(`SELECT b.*, CASE WHEN b.user_id = $2 THEN 'owner' ELSE m.role END AS my_role FROM social_brands b
    LEFT JOIN social_brand_members m ON m.brand_id = b.id AND m.user_id = $2 WHERE b.id = $1 AND (b.user_id = $2 OR m.user_id IS NOT NULL)`, [brandId, userId]))[0];
  if (!b) throw notFound('There is no such brand.');
  const role = String(b.my_role);
  const ok = role === 'owner' || (need === 'view') || (need === 'edit' && ['editor', 'approver'].includes(role)) || (need === 'approve' && role === 'approver');
  if (!ok) throw forbidden(need === 'approve' ? 'Only the brand’s owner or an approver can approve.' : 'You can view this brand, not change it.');
  return b;
}

const brandShape = (b: Row) => ({
  id: String(b.id), ownerId: String(b.user_id), role: String(b.my_role ?? 'owner'), name: String(b.name), kind: b.kind as 'personal' | 'corporate', identity: String(b.identity), tone: String(b.tone), audience: String(b.audience), industry: String(b.industry),
  positioning: String(b.positioning), objectives: arr(b.objectives), frequencyPerWeek: Number(b.frequency_per_week), pillars: arr(b.pillars), hashtags: arr(b.hashtags), terminology: arr(b.terminology), avoid: arr(b.avoid),
  cta: String(b.cta), guidelines: String(b.guidelines), colours: arr(b.colours), timezone: String(b.timezone), autonomy: Number(b.autonomy) as 1 | 2 | 3,
  autonomyScope: { ...DEFAULT_AUTONOMY_SCOPE, ...((typeof b.autonomy_scope === 'string' ? JSON.parse(b.autonomy_scope) : b.autonomy_scope) as Partial<AutonomyScope>) }, sensitiveReview: Boolean(b.sensitive_review), archived: Boolean(b.archived),
});
export type BrandShape = ReturnType<typeof brandShape>;
const asProfile = (b: BrandShape): BrandProfile => ({ id: b.id, name: b.name, kind: b.kind, identity: b.identity, tone: b.tone, audience: b.audience, industry: b.industry, positioning: b.positioning, objectives: b.objectives,
  frequencyPerWeek: b.frequencyPerWeek, pillars: b.pillars, hashtags: b.hashtags, terminology: b.terminology, avoid: b.avoid, cta: b.cta, timezone: b.timezone });

export async function activity(db: Queryable, userId: string, brandId: string | null, actor: 'user' | 'qera' | 'system' | 'collaborator', action: string, summary: string, ref: Record<string, unknown> | null = null) {
  await db.query(`INSERT INTO social_activity (user_id, brand_id, actor, action, summary, ref) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`, [userId, brandId, actor, action, summary.slice(0, 500), ref ? JSON.stringify(ref) : null]);
}
export const notify = (db: Queryable, userId: string, title: string, href = '/qera/social') =>
  db.query(`INSERT INTO notifications (user_id, category, title, link) VALUES ($1, 'qera_recommendation', $2, $3::jsonb)`, [userId, title.slice(0, 300), JSON.stringify({ type: 'qera', id: '', href })]);

/* ---------- Connectors for this deployment ---------- */

export function connectorFor(deps: SocialDeps, platform: StudioPlatform, mode: 'live' | 'sandbox', log?: (p: StudioPlatform) => (ok: boolean, status: number) => void): Connector | null {
  if (!deps.config) return null;
  return mode === 'sandbox' ? sandboxConnector(platform, deps.config) : liveConnector(platform, deps.config, log);
}
export const apiLogger = (db: Queryable, sandbox = false) => (platform: StudioPlatform) => (ok: boolean, status: number) => {
  void db.query(`INSERT INTO social_api_calls (platform, operation, status, ok, sandbox, cost_micro) VALUES ($1, 'call', $2, $3, $4, $5)`, [platform, status || null, ok, sandbox, platform === 'x' && ok ? 10_000 : 0]).catch(() => {});
};
export function platformStatus(deps: SocialDeps, flags: Record<string, boolean>) {
  return STUDIO_PLATFORMS.map((p) => ({ platform: p, label: platformLabel(p), live: Boolean(deps.config && liveConnector(p, deps.config)), on: Boolean(flags[`social_${p}`]), sandbox: Boolean(flags.social_sandbox) }));
}

/* ---------- Overview ---------- */

const ACCOUNT_COLS = `a.id, a.platform, a.mode, a.handle, a.display_name AS "displayName", a.account_type AS "accountType", a.avatar_url AS "avatarUrl", a.status, a.last_error AS "lastError",
  a.brand_id AS "brandId", a.followers, a.scopes, to_char(a.access_expires, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "expiresAt", to_char(a.connected_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "connectedAt",
  to_char(a.health_checked_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "checkedAt", a.meta->>'note' AS note`;
const VARIANT_COLS = `v.id, v.post_id AS "postId", v.platform, v.format, v.text, v.thread, v.hashtags, v.status, v.account_id AS "accountId", v.attempts, v.last_error AS "lastError",
  v.external_url AS "externalUrl", v.external_id AS "externalId", v.sandbox, v.options->>'note' AS note, to_char(v.scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "scheduledAt", to_char(v.published_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "publishedAt"`;
const POST_COLS = `p.id, p.brand_id AS "brandId", p.campaign_id AS "campaignId", p.title, p.body, p.link, p.media_ids AS "mediaIds", p.pillar, p.status, p.origin, p.sensitive, p.instruction, p.timezone, p.series_id AS "seriesId",
  to_char(p.scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "scheduledAt", to_char(p.approved_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "approvedAt", to_char(p.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"`;

/** The brands this person can see: their own, and those they were invited to. */
async function visibleBrands(db: Queryable, userId: string) {
  return (await db.query<Row>(`SELECT b.*, CASE WHEN b.user_id = $1 THEN 'owner' ELSE m.role END AS my_role FROM social_brands b LEFT JOIN social_brand_members m ON m.brand_id = b.id AND m.user_id = $1
    WHERE (b.user_id = $1 OR m.user_id IS NOT NULL) AND NOT b.archived ORDER BY b.created_at`, [userId])).map(brandShape);
}

export async function overview(db: Db, ctx: RequestContext, deps: SocialDeps) {
  const { userId, flags } = await requireSocial(db, ctx);
  const brands = await visibleBrands(db, userId);
  const ids = brands.map((b) => b.id);
  const settings = (await db.query<{ paused: boolean; timezone: string; paused_reason: string | null }>('SELECT paused, timezone, paused_reason FROM social_settings WHERE user_id = $1', [userId]))[0] ?? { paused: false, timezone: 'Africa/Johannesburg', paused_reason: null };
  const accounts = await db.query(`SELECT ${ACCOUNT_COLS} FROM social_accounts a WHERE (a.user_id = $1 OR a.brand_id = ANY($2::uuid[])) AND a.status <> 'revoked' ORDER BY a.platform, a.connected_at`, [userId, ids]);
  const posts = await db.query(`SELECT ${POST_COLS} FROM social_posts p WHERE p.brand_id = ANY($1::uuid[]) AND (p.status NOT IN ('published', 'cancelled') OR p.updated_at > now() - interval '60 days') ORDER BY coalesce(p.scheduled_at, p.created_at) DESC LIMIT 400`, [ids]);
  const variants = await db.query(`SELECT ${VARIANT_COLS} FROM social_variants v WHERE v.post_id = ANY($1::uuid[])`, [posts.map((p) => p.id)]);
  const campaigns = await db.query(`SELECT c.id, c.brand_id AS "brandId", c.name, c.objective, to_char(c.starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(c.ends_on, 'YYYY-MM-DD') AS "endsOn", c.status,
    (SELECT count(*) FROM social_posts p WHERE p.campaign_id = c.id)::int AS posts FROM social_campaigns c WHERE c.brand_id = ANY($1::uuid[]) ORDER BY c.created_at DESC`, [ids]);
  const media = await db.query(`SELECT id, brand_id AS "brandId", kind, name, mime, bytes::float AS bytes, tags, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt" FROM social_media WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200`, [userId]);
  const recent = await db.query(`SELECT id, brand_id AS "brandId", actor, action, summary, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at FROM social_activity WHERE user_id = $1 OR brand_id = ANY($2::uuid[]) ORDER BY created_at DESC LIMIT 60`, [userId, ids]);
  const boards = await db.query(`SELECT id, event, to_char(event_date, 'YYYY-MM-DD') AS "eventDate", board, pinterest_board_url AS "pinterestUrl", sandbox, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt" FROM social_moodboards WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`, [userId]);
  const { plan, limits } = await socialLimits(db, ctx);
  return {
    settings: { paused: settings.paused, timezone: settings.timezone, pausedReason: settings.paused_reason }, brands, accounts, posts, variants, campaigns, media, activity: recent, moodboards: boards,
    plan, limits, usage: await usage(db, userId), platforms: platformStatus(deps, flags), flags: Object.fromEntries(Object.entries(flags).filter(([k]) => k.startsWith('social_'))),
    statusLabels: VARIANT_STATUS_LABEL, autonomyLevels: AUTONOMY_LEVELS,
  };
}

/* ---------- Brands ---------- */

const brandSchema = z.object({
  name: z.string().trim().min(1).max(120), kind: z.enum(['personal', 'corporate']).default('personal'),
  identity: z.string().max(2000).default(''), tone: z.string().max(500).default(''), audience: z.string().max(500).default(''), industry: z.string().max(200).default(''), positioning: z.string().max(1000).default(''),
  objectives: z.array(z.string().trim().max(200)).max(12).default([]), frequencyPerWeek: z.number().int().min(0).max(70).default(3), pillars: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
  hashtags: z.array(z.string().trim().max(60)).max(30).default([]), terminology: z.array(z.string().trim().max(120)).max(40).default([]), avoid: z.array(z.string().trim().max(60)).max(40).default([]),
  cta: z.string().max(200).default(''), guidelines: z.string().max(8000).default(''), colours: z.array(z.string().regex(/^#?[0-9a-f]{3,8}$/i)).max(10).default([]), timezone: z.string().max(60).default('Africa/Johannesburg'),
});

export async function createBrand(db: Db, ctx: RequestContext, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const b = parse(brandSchema, body);
  const { limits } = await socialLimits(db, ctx);
  if ((await usage(db, userId)).brands >= limits.brands) throw overLimit(limits.brands === 1 ? 'one brand profile' : `${limits.brands} brand profiles`, limits.brands);
  const id = (await db.query<{ id: string }>(`INSERT INTO social_brands (user_id, name, kind, identity, tone, audience, industry, positioning, objectives, frequency_per_week, pillars, hashtags, terminology, avoid, cta, guidelines, colours, timezone)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
  [userId, b.name, b.kind, b.identity, b.tone, b.audience, b.industry, b.positioning, b.objectives, b.frequencyPerWeek, b.pillars, b.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)), b.terminology, b.avoid, b.cta, b.guidelines, b.colours, b.timezone]))[0]!.id;
  await activity(db, userId, id, 'user', 'brand.created', `Created the brand profile “${b.name}”.`);
  return { id };
}

export async function updateBrand(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const cur = await brandFor(db, userId, id, 'edit');
  const b = parse(brandSchema.partial(), body);
  const sets: string[] = [], vals: unknown[] = [id];
  const col: Record<string, string> = { frequencyPerWeek: 'frequency_per_week' };
  for (const [k, v] of Object.entries(b)) { if (v === undefined) continue; vals.push(k === 'hashtags' ? (v as string[]).map((h) => (h.startsWith('#') ? h : `#${h}`)) : v); sets.push(`${col[k] ?? k} = $${vals.length}`); }
  if (sets.length) await db.query(`UPDATE social_brands SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, vals);
  await activity(db, String(cur.user_id), id, String(cur.user_id) === userId ? 'user' : 'collaborator', 'brand.updated', `Updated the brand profile “${b.name ?? cur.name}”.`);
  return { ok: true };
}

export async function archiveBrand(db: Db, ctx: RequestContext, id: string) {
  const { userId } = await requireSocial(db, ctx);
  const b = await brandFor(db, userId, id, 'edit');
  if (String(b.user_id) !== userId) throw forbidden('Only the brand’s owner can archive it.');
  await db.query(`UPDATE social_variants SET status = 'cancelled', last_error = 'The brand was archived.' WHERE post_id IN (SELECT id FROM social_posts WHERE brand_id = $1) AND status IN ('scheduled', 'awaiting_user', 'pending_approval', 'held')`, [id]);
  await db.query(`UPDATE social_brands SET archived = true, autonomy = 1 WHERE id = $1`, [id]);
  await activity(db, userId, id, 'user', 'brand.archived', `Archived “${b.name}”; its pending posts were cancelled.`);
  return { ok: true };
}

/** Autonomy: levels 1 to 3, with an explicit, revocable scope for level 3. Every change is recorded as consent. */
export async function setAutonomy(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const { userId, flags } = await requireSocial(db, ctx);
  const b = await brandFor(db, userId, id, 'edit');
  if (String(b.user_id) !== userId) throw forbidden('Only the brand’s owner can change how much QÉRA may do on its own.');
  const p = parse(z.object({
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]), sensitiveReview: z.boolean().default(true),
    scope: z.object({ pillars: z.array(z.string().max(80)).max(12).default([]), accounts: z.array(uuid).max(40).default([]), maxPerDay: z.number().int().min(1).max(10).default(1), maxPerWeek: z.number().int().min(1).max(50).default(5), until: z.iso.date().nullable().default(null) }).default(DEFAULT_AUTONOMY_SCOPE),
    consent: z.boolean().default(false),
  }), body);
  if (p.level === 3) {
    const { limits } = await socialLimits(db, ctx);
    if (!flags.social_autonomous) throw forbidden('Autonomous management is switched off at the moment.');
    if (!limits.autonomous) throw new HttpError(402, 'Autonomous social media management is part of QÉRA Executive. Upgrade to authorise it.');
    if (!p.consent) throw validation([{ path: ['consent'], message: 'Confirm that QÉRA may publish on its own within this scope.' }]);
    if (!p.scope.accounts.length || !p.scope.pillars.length) throw validation([{ path: ['scope'], message: 'Choose at least one account and one content pillar QÉRA may publish on its own.' }]);
    const own = await db.query<{ id: string }>(`SELECT id FROM social_accounts WHERE id = ANY($1::uuid[]) AND brand_id = $2 AND status = 'connected'`, [p.scope.accounts, id]);
    if (own.length !== p.scope.accounts.length) throw validation([{ path: ['scope', 'accounts'], message: 'QÉRA may only publish to this brand’s own connected accounts.' }]);
  }
  await db.query(`UPDATE social_brands SET autonomy = $2, autonomy_scope = $3::jsonb, sensitive_review = $4, updated_at = now() WHERE id = $1`, [id, p.level, JSON.stringify(p.scope), p.sensitiveReview]);
  await db.query(`INSERT INTO consent_events (user_id, consent_key, granted) VALUES ($1, 'qera_social_autonomy', $2)`, [userId, p.level === 3]);
  // Lowering the level stops what QÉRA queued on its own and waits for approval; level 1 publishes nothing by itself.
  if (p.level < 3) await db.query(`UPDATE social_variants SET status = 'pending_approval' WHERE status = 'scheduled' AND post_id IN (SELECT id FROM social_posts WHERE brand_id = $1 AND origin = 'autonomous' AND approved_by IS NULL)`, [id]);
  if (p.level === 1) await db.query(`UPDATE social_variants SET status = 'awaiting_user' WHERE status = 'scheduled' AND post_id IN (SELECT id FROM social_posts WHERE brand_id = $1)`, [id]);
  await audit(db, userId, 'social.autonomy.changed', 'social_brand', id, { level: p.level, scope: p.scope });
  await activity(db, userId, id, 'user', 'autonomy.changed', `Set publishing to Level ${p.level} — ${AUTONOMY_LEVELS[p.level].label} for “${b.name}”.`);
  return { ok: true };
}

/** Corporate collaboration: invite people by email, each an editor, approver or viewer. */
export async function addMember(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const b = await brandFor(db, userId, id, 'edit');
  if (String(b.user_id) !== userId) throw forbidden('Only the brand’s owner can invite collaborators.');
  const { limits } = await socialLimits(db, ctx);
  if (!limits.team) throw new HttpError(402, 'Team collaboration is part of QÉRA Executive and corporate plans.');
  const p = parse(z.object({ email: z.email(), role: z.enum(['editor', 'approver', 'viewer']) }), body);
  const u = (await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [p.email]))[0];
  if (!u) throw notFound('There is no Quintara or QÉRA account with that email yet. Ask them to join QÉRA first.');
  if (u.id === userId) throw conflict('You already own this brand.');
  await db.query(`INSERT INTO social_brand_members (brand_id, user_id, role, added_by) VALUES ($1, $2, $3, $4) ON CONFLICT (brand_id, user_id) DO UPDATE SET role = EXCLUDED.role`, [id, u.id, p.role, userId]);
  await activity(db, userId, id, 'user', 'team.added', `Invited ${p.email} as ${p.role}.`);
  return { ok: true };
}
export async function removeMember(db: Db, ctx: RequestContext, id: string, memberId: string) {
  const { userId } = await requireSocial(db, ctx);
  const b = await brandFor(db, userId, id, 'edit');
  if (String(b.user_id) !== userId) throw forbidden('Only the brand’s owner can remove collaborators.');
  await db.query(`DELETE FROM social_brand_members WHERE brand_id = $1 AND user_id = $2`, [id, memberId]);
  await activity(db, userId, id, 'user', 'team.removed', 'Removed a collaborator.');
  return { ok: true };
}
export async function listMembers(db: Db, ctx: RequestContext, id: string) {
  const { userId } = await requireSocial(db, ctx);
  await brandFor(db, userId, id, 'view');
  return db.query(`SELECT m.user_id AS "userId", u.email, coalesce(p.full_name, u.email) AS name, m.role FROM social_brand_members m JOIN users u ON u.id = m.user_id LEFT JOIN profiles p ON p.user_id = m.user_id WHERE m.brand_id = $1 ORDER BY m.added_at`, [id]);
}

/* ---------- Emergency pause ---------- */

export async function setPaused(db: Db, ctx: RequestContext, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const p = parse(z.object({ paused: z.boolean(), reason: z.string().max(300).default('') }), body);
  await db.query(`INSERT INTO social_settings (user_id, paused, paused_at, paused_reason) VALUES ($1, $2, CASE WHEN $2 THEN now() END, $3)
    ON CONFLICT (user_id) DO UPDATE SET paused = EXCLUDED.paused, paused_at = EXCLUDED.paused_at, paused_reason = EXCLUDED.paused_reason, updated_at = now()`, [userId, p.paused, p.paused ? p.reason : null]);
  if (p.paused) await db.query(`UPDATE social_variants SET status = 'held', updated_at = now() WHERE user_id = $1 AND status = 'scheduled'`, [userId]);
  else await db.query(`UPDATE social_variants SET status = 'scheduled', next_attempt_at = greatest(coalesce(scheduled_at, now()), now()), updated_at = now() WHERE user_id = $1 AND status = 'held'`, [userId]);
  await audit(db, userId, p.paused ? 'social.paused' : 'social.resumed', 'user', userId, { reason: p.reason });
  await activity(db, userId, null, 'user', p.paused ? 'publishing.paused' : 'publishing.resumed', p.paused ? `Paused all publishing${p.reason ? `: ${p.reason}` : ''}. Nothing will be published until you resume.` : 'Resumed publishing. Held posts are scheduled again.');
  return { ok: true };
}

/* ---------- Accounts and OAuth ---------- */

export async function startConnect(db: Db, ctx: RequestContext, deps: SocialDeps, platform: string, body: unknown) {
  const p = PLATFORM.parse(platform);
  const { userId, flags } = await requireSocial(db, ctx, `social_${p}`);
  const b = parse(z.object({ brandId: uuid.nullable().default(null), sandbox: z.boolean().default(false), returnTo: z.string().regex(/^\/[\w\-/?=&]*$/).default('/qera/social?tab=accounts') }), body);
  if (b.brandId) await brandFor(db, userId, b.brandId, 'edit');
  else {
    // With a single brand there is no choice to make: the account joins it.
    const own = await db.query<{ id: string }>(`SELECT id FROM social_brands WHERE user_id = $1 AND NOT archived LIMIT 2`, [userId]);
    if (own.length === 1) b.brandId = own[0]!.id;
  }
  const { limits } = await socialLimits(db, ctx);
  if ((await usage(db, userId)).accounts >= limits.accounts) throw overLimit(`${limits.accounts} connected accounts`, limits.accounts);
  if (!deps.config) throw new HttpError(503, 'Social Studio is not configured on this server yet.');
  let connector = b.sandbox ? null : liveConnector(p, deps.config);
  if (!connector) {
    if (!flags.social_sandbox) throw new HttpError(503, `${platformLabel(p)} cannot be connected yet: Quintara’s ${platformLabel(p)} app is awaiting the platform’s approval.`);
    connector = sandboxConnector(p, deps.config);
  }
  const { verifier, challenge } = pkce();
  const state = randomBytes(24).toString('base64url');
  await db.query(`DELETE FROM social_oauth_states WHERE expires_at < now()`);
  await db.query(`INSERT INTO social_oauth_states (state, user_id, platform, brand_id, verifier_sealed, return_to, expires_at) VALUES ($1, $2, $3, $4, $5, $6, now() + interval '15 minutes')`,
    [state, userId, `${p}${connector.mode === 'sandbox' ? ':sandbox' : ''}`, b.brandId, sealAddress(verifier, deps.config.tokenKey), b.returnTo]);
  await db.query(`INSERT INTO consent_events (user_id, consent_key, granted) VALUES ($1, $2, true)`, [userId, `qera_social_${p}`]);
  return { url: connector.authorizeUrl(state, challenge), mode: connector.mode };
}

/** The platform sends the person back here. Returns where to send them in the app. */
export async function oauthCallback(db: Db, ctx: RequestContext, deps: SocialDeps, platform: string, query: Record<string, string | undefined>): Promise<string> {
  const web = deps.config?.webUrl ?? '';
  const p = PLATFORM.safeParse(platform);
  const back = (to: string, result: string) => `${web}${to}${to.includes('?') ? '&' : '?'}connected=${p.success ? p.data : 'account'}&result=${result}`;
  if (!p.success || !deps.config) return back('/qera/social', 'failed');
  if (!query.state) return back('/qera/social', 'failed');
  const st = (await db.query<{ user_id: string; platform: string; brand_id: string | null; verifier_sealed: string; return_to: string; live: boolean }>(
    `DELETE FROM social_oauth_states WHERE state = $1 RETURNING user_id, platform, brand_id, verifier_sealed, return_to, expires_at > now() AS live`, [query.state]))[0];
  if (!st || !st.live || !st.platform.startsWith(p.data) || (ctx.userId && ctx.userId !== st.user_id)) { await audit(db, ctx.userId ?? null, 'social.oauth.rejected', 'user', ctx.userId ?? null, { platform: p.data }); return back(st?.return_to ?? '/qera/social', 'failed'); }
  if (query.error || !query.code) return back(st.return_to, 'cancelled');
  const sandbox = st.platform.endsWith(':sandbox');
  const connector = sandbox ? sandboxConnector(p.data, deps.config) : liveConnector(p.data, deps.config, apiLogger(db));
  if (!connector) return back(st.return_to, 'failed');
  let res: Awaited<ReturnType<Connector['exchange']>>;
  try { res = await connector.exchange(query.code, openAddress(st.verifier_sealed, deps.config.tokenKey)); } catch (e) {
    await activity(db, st.user_id, st.brand_id, 'system', 'account.connect_failed', `${platformLabel(p.data)} could not be connected: ${(e as Error).message}`);
    return back(st.return_to, 'failed');
  }
  const key = deps.config.tokenKey;
  const seal = (s: string | null | undefined) => (s ? sealAddress(s, key) : null);
  for (const id of res.identities) {
    const t = id.tokens ?? res.tokens;
    const note = sandbox ? 'Sandbox: a simulated account for testing. Nothing is ever posted to the platform.' : p.data === 'tiktok' ? 'Posts are private until Quintara’s TikTok app passes the Content Posting API audit.' : p.data === 'pinterest' ? 'Boards and pins created during Pinterest trial access are sandbox items, visible only to you.' : p.data === 'youtube' ? 'Videos upload as private until Quintara’s YouTube API project passes its compliance audit.' : null;
    await db.query(`INSERT INTO social_accounts (user_id, brand_id, platform, mode, external_id, handle, display_name, account_type, avatar_url, scopes, access_sealed, refresh_sealed, access_expires, refresh_expires, followers, meta, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CASE WHEN $13::int IS NULL THEN NULL ELSE now() + make_interval(secs => $13::int) END, CASE WHEN $14::int IS NULL THEN NULL ELSE now() + make_interval(secs => $14::int) END, $15, $16::jsonb, 'connected')
      ON CONFLICT (user_id, platform, external_id) DO UPDATE SET brand_id = coalesce(EXCLUDED.brand_id, social_accounts.brand_id), mode = EXCLUDED.mode, handle = EXCLUDED.handle, display_name = EXCLUDED.display_name, account_type = EXCLUDED.account_type, avatar_url = EXCLUDED.avatar_url,
        scopes = EXCLUDED.scopes, access_sealed = EXCLUDED.access_sealed, refresh_sealed = coalesce(EXCLUDED.refresh_sealed, social_accounts.refresh_sealed), access_expires = EXCLUDED.access_expires, refresh_expires = EXCLUDED.refresh_expires,
        followers = EXCLUDED.followers, meta = social_accounts.meta || EXCLUDED.meta, status = 'connected', last_error = NULL, connected_at = now()`,
    [st.user_id, st.brand_id, p.data, connector.mode, id.externalId, id.handle, id.displayName, id.accountType, id.avatarUrl ?? null, t.scopes, seal(t.access), seal(t.refresh ?? null),
      t.expiresIn ? Math.max(60, Number(t.expiresIn) - 120) : null, t.refreshExpiresIn ?? null, id.followers ?? null, JSON.stringify({ ...(id.meta ?? {}), ...(note ? { note } : {}) })]);
  }
  await audit(db, st.user_id, 'social.account.connected', 'user', st.user_id, { platform: p.data, mode: connector.mode, accounts: res.identities.length });
  await activity(db, st.user_id, st.brand_id, 'user', 'account.connected', `Connected ${platformLabel(p.data)}${sandbox ? ' (sandbox)' : ''}: ${res.identities.map((i) => i.displayName || i.handle).join(', ')}.`);
  return back(st.return_to, res.identities.length ? 'connected' : 'none');
}

export async function updateAccount(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const p = parse(z.object({ brandId: uuid.nullable().optional(), defaultBoardId: z.string().max(80).optional() }), body);
  const a = (await db.query<{ id: string; brand_id: string | null }>('SELECT id, brand_id FROM social_accounts WHERE id = $1 AND user_id = $2', [id, userId]))[0];
  if (!a) throw notFound('There is no such account.');
  if (p.brandId !== undefined) {
    if (p.brandId) { const b = await brandFor(db, userId, p.brandId, 'edit'); if (String(b.user_id) !== userId) throw forbidden('Accounts belong to brands you own.'); }
    // Moving an account between brands cancels what was queued for the old brand, so nothing crosses over.
    if (a.brand_id && a.brand_id !== p.brandId) await db.query(`UPDATE social_variants SET status = 'cancelled', last_error = 'The account moved to another brand.' WHERE account_id = $1 AND status IN ('scheduled', 'awaiting_user', 'pending_approval', 'held')`, [id]);
    await db.query('UPDATE social_accounts SET brand_id = $2 WHERE id = $1', [id, p.brandId]);
  }
  if (p.defaultBoardId !== undefined) await db.query(`UPDATE social_accounts SET meta = meta || jsonb_build_object('defaultBoardId', $2::text) WHERE id = $1`, [id, p.defaultBoardId]);
  return { ok: true };
}

async function tokenFor(db: Queryable, deps: SocialDeps, accountId: string): Promise<{ token: string; connector: Connector; row: Row }> {
  const a = (await db.query<Row>(`SELECT *, access_expires IS NOT NULL AND access_expires < now() + interval '5 minutes' AS stale FROM social_accounts WHERE id = $1`, [accountId]))[0];
  if (!a || !deps.config) throw notFound('There is no such account.');
  const connector = connectorFor(deps, a.platform as StudioPlatform, a.mode as 'live' | 'sandbox', apiLogger(db, a.mode === 'sandbox'));
  if (!connector) throw new HttpError(503, `${platformLabel(a.platform as StudioPlatform)} is not configured on this server.`);
  if (a.status === 'revoked' || !a.access_sealed) throw new HttpError(409, 'This account is disconnected.');
  let token = openAddress(String(a.access_sealed), deps.config.tokenKey);
  if (a.stale && connector.refresh) {
    const rt = a.refresh_sealed ? openAddress(String(a.refresh_sealed), deps.config.tokenKey) : a.platform === 'instagram' ? token : null;
    if (rt) {
      try {
        const t = await connector.refresh(rt);
        token = t.access;
        await db.query(`UPDATE social_accounts SET access_sealed = $2, refresh_sealed = coalesce($3, refresh_sealed), access_expires = CASE WHEN $4::int IS NULL THEN NULL ELSE now() + make_interval(secs => $4::int) END, status = 'connected', last_error = NULL WHERE id = $1`,
          [accountId, sealAddress(t.access, deps.config.tokenKey), t.refresh ? sealAddress(t.refresh, deps.config.tokenKey) : null, t.expiresIn ? Math.max(60, t.expiresIn - 120) : null]);
      } catch (e) {
        await db.query(`UPDATE social_accounts SET status = 'needs_reauth', last_error = $2 WHERE id = $1`, [accountId, `Reconnect ${platformLabel(a.platform as StudioPlatform)}: ${(e as Error).message}`.slice(0, 300)]);
        throw new HttpError(409, `${platformLabel(a.platform as StudioPlatform)} asked to be reconnected.`);
      }
    }
  }
  return { token, connector, row: a };
}
export { tokenFor };

export async function checkAccount(db: Db, ctx: RequestContext, deps: SocialDeps, id: string) {
  const { userId } = await requireSocial(db, ctx);
  if (!(await db.query('SELECT 1 FROM social_accounts WHERE id = $1 AND user_id = $2', [id, userId])).length) throw notFound('There is no such account.');
  const { token, connector, row } = await tokenFor(db, deps, id);
  const h = await connector.health({ token, externalId: String(row.external_id), handle: String(row.handle), meta: (row.meta ?? {}) as Record<string, unknown>, progress: {} });
  await db.query(`UPDATE social_accounts SET health_checked_at = now(), status = CASE WHEN $2 THEN 'connected' ELSE 'needs_reauth' END, last_error = $3, followers = coalesce($4, followers) WHERE id = $1`, [id, h.ok, h.ok ? null : h.error?.slice(0, 300) ?? 'Reconnect this account.', h.followers ?? null]);
  return h;
}

export async function disconnect(db: Db, ctx: RequestContext, deps: SocialDeps, id: string) {
  const { userId } = await requireSocial(db, ctx);
  const a = (await db.query<Row>('SELECT * FROM social_accounts WHERE id = $1 AND user_id = $2', [id, userId]))[0];
  if (!a) throw notFound('There is no such account.');
  try { const { token, connector, row } = await tokenFor(db, deps, id); await connector.revoke?.({ token, externalId: String(row.external_id), handle: String(row.handle), meta: {}, progress: {} }); } catch { /* removed here regardless */ }
  await db.tx(async (tx) => {
    await tx.query(`UPDATE social_variants SET status = 'cancelled', last_error = 'The account was disconnected.' WHERE account_id = $1 AND status IN ('scheduled', 'awaiting_user', 'pending_approval', 'held', 'processing')`, [id]);
    await tx.query(`UPDATE social_accounts SET status = 'revoked', access_sealed = NULL, refresh_sealed = NULL, access_expires = NULL WHERE id = $1`, [id]);
    await tx.query(`INSERT INTO consent_events (user_id, consent_key, granted) VALUES ($1, $2, false)`, [userId, `qera_social_${a.platform}`]);
  });
  await audit(db, userId, 'social.account.disconnected', 'user', userId, { platform: a.platform });
  await activity(db, userId, a.brand_id ? String(a.brand_id) : null, 'user', 'account.disconnected', `Disconnected ${platformLabel(a.platform as StudioPlatform)} (${a.display_name || a.handle}). QÉRA’s access was revoked and its tokens deleted.`);
  return { ok: true };
}

/* ---------- Media ---------- */

export const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'application/pdf'] as const;
export const MAX_MEDIA_BYTES = 200 * 1024 * 1024;

export async function uploadMedia(db: Db, ctx: RequestContext, deps: SocialDeps, contentType: string | undefined, body: unknown, query: Record<string, string | undefined>) {
  const { userId } = await requireSocial(db, ctx);
  const mime = String(contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (!(MEDIA_TYPES as readonly string[]).includes(mime)) throw validation([{ path: ['file'], message: 'Upload a JPEG, PNG, WebP or GIF image, an MP4 or MOV video, or a PDF.' }]);
  const bytes = Buffer.isBuffer(body) ? body : null;
  if (!bytes?.length) throw validation([{ path: ['file'], message: 'The file is empty.' }]);
  const { limits } = await socialLimits(db, ctx);
  if ((await usage(db, userId)).storageMb + bytes.length / 1048576 > limits.storageMb) throw overLimit(`${limits.storageMb} MB of media storage`, limits.storageMb);
  const brandId = query.brandId && uuid.safeParse(query.brandId).success ? query.brandId : null;
  if (brandId) await brandFor(db, userId, brandId, 'edit');
  const kind = query.kind === 'guideline' ? 'guideline' : mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : 'document';
  const name = String(query.name ?? `${kind}-${Date.now()}`).replace(/[^\w.\- ]+/g, '_').slice(0, 160);
  const id = (await db.query<{ id: string }>(`INSERT INTO social_media (user_id, brand_id, kind, name, mime, bytes, data) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [userId, brandId, kind, name, mime, bytes.length, deps.objects ? null : bytes]))[0]!.id;
  if (deps.objects) { await deps.objects.put(`social/${userId}/${id}`, bytes, mime); await db.query('UPDATE social_media SET storage_key = $2 WHERE id = $1', [id, `social/${userId}/${id}`]); }
  await activity(db, userId, brandId, 'user', 'media.uploaded', `Added “${name}” to the library.`);
  return { id, kind, name };
}

export async function mediaBytes(db: Queryable, deps: SocialDeps, row: Row): Promise<Buffer> {
  if (row.storage_key && deps.objects) { const b = await deps.objects.get(String(row.storage_key)); if (b) return b; }
  const r = (await db.query<{ data: Buffer | Uint8Array | null }>('SELECT data FROM social_media WHERE id = $1', [row.id]))[0];
  if (!r?.data) throw notFound('The file is missing.');
  return Buffer.from(r.data);
}

/** The person's own file, for previews in the studio. */
export async function readMedia(db: Db, ctx: RequestContext, deps: SocialDeps, id: string) {
  const userId = userOf(ctx);
  const row = (await db.query<Row>('SELECT id, user_id, mime, storage_key, brand_id FROM social_media WHERE id = $1', [id]))[0];
  if (!row) throw notFound('There is no such file.');
  if (String(row.user_id) !== userId && !(row.brand_id && (await db.query('SELECT 1 FROM social_brand_members WHERE brand_id = $1 AND user_id = $2', [row.brand_id, userId])).length)) throw notFound('There is no such file.');
  return { mime: String(row.mime), bytes: await mediaBytes(db, deps, row) };
}

/** The address a platform fetches from: unguessable, and only while a post still needs it. */
export async function publicMedia(db: Db, deps: SocialDeps, token: string) {
  const row = (await db.query<Row>('SELECT id, mime, storage_key FROM social_media WHERE public_token = $1 AND public_until > now()', [token]))[0];
  if (!row) throw notFound('Not found.');
  return { mime: String(row.mime), bytes: await mediaBytes(db, deps, row) };
}

export async function deleteMedia(db: Db, ctx: RequestContext, deps: SocialDeps, id: string) {
  const { userId } = await requireSocial(db, ctx);
  const row = (await db.query<Row>('SELECT id, storage_key, name FROM social_media WHERE id = $1 AND user_id = $2', [id, userId]))[0];
  if (!row) throw notFound('There is no such file.');
  const used = await db.query(`SELECT 1 FROM social_posts p JOIN social_variants v ON v.post_id = p.id WHERE $1 = ANY(p.media_ids) AND v.status IN ('scheduled', 'publishing', 'processing', 'awaiting_user', 'held') LIMIT 1`, [id]);
  if (used.length) throw conflict('This file is part of a post waiting to be published. Remove it from the post first.');
  if (row.storage_key && deps.objects) await deps.objects.deletePrefix(String(row.storage_key));
  await db.query('DELETE FROM social_media WHERE id = $1', [id]);
  return { ok: true };
}

/* ---------- Posts and their platform versions ---------- */

const postSchema = z.object({
  brandId: uuid, title: z.string().trim().max(200).default(''), body: z.string().trim().min(1, 'Write something to publish.').max(20000), link: z.url().nullable().default(null),
  mediaIds: z.array(uuid).max(10).default([]), accountIds: z.array(uuid).max(20).default([]), campaignId: uuid.nullable().default(null), pillar: z.string().max(80).nullable().default(null),
  date: z.iso.date().nullable().default(null), time: z.string().regex(/^[0-2]\d:[0-5]\d$/).nullable().default(null), timezone: z.string().max(60).nullable().default(null),
  recurrence: z.object({ every: z.enum(['day', 'week']), interval: z.number().int().min(1).max(4).default(1), count: z.number().int().min(2).max(60) }).nullable().default(null),
  overrides: z.record(z.string(), z.object({ text: z.string().max(63206).optional(), time: z.string().regex(/^[0-2]\d:[0-5]\d$/).optional(), boardId: z.string().max(80).optional() })).default({}),
  submit: z.boolean().default(false),
});

async function brandAccounts(db: Queryable, brandId: string) {
  return db.query<Row>(`SELECT id, platform, mode, handle, display_name, meta FROM social_accounts WHERE brand_id = $1 AND status = 'connected'`, [brandId]);
}

/** Creates a post with one version per chosen account, each adapted to its platform. */
export async function createPostInternal(db: Db, userId: string, input: z.output<typeof postSchema>, origin: 'user' | 'qera' | 'autonomous', instruction: string | null = null, seriesId: string | null = null) {
  const brand = brandShape((await db.query<Row>(`SELECT *, 'owner' AS my_role FROM social_brands WHERE id = $1`, [input.brandId]))[0]!);
  const accounts = (await brandAccounts(db, input.brandId)).filter((a) => !input.accountIds.length || input.accountIds.includes(String(a.id)));
  if (input.accountIds.length && accounts.length !== input.accountIds.length) throw validation([{ path: ['accountIds'], message: 'Choose accounts connected to this brand.' }]);
  const media = input.mediaIds.length ? await db.query<{ id: string; kind: string }>(`SELECT id, kind FROM social_media WHERE id = ANY($1::uuid[]) AND (user_id = $2 OR brand_id = $3)`, [input.mediaIds, userId, input.brandId]) : [];
  if (media.length !== input.mediaIds.length) throw validation([{ path: ['mediaIds'], message: 'Choose files from your library.' }]);
  const tz = input.timezone ?? brand.timezone;
  const at = input.date ? zonedInstant(input.date, input.time ?? '09:00', tz) : null;
  const sensitive = sensitiveReasons(`${input.title} ${input.body}`);
  const postId = (await db.query<{ id: string }>(`INSERT INTO social_posts (user_id, brand_id, campaign_id, title, body, link, media_ids, pillar, scheduled_at, timezone, recurrence, series_id, origin, instruction, sensitive, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16) RETURNING id`,
  [brand.ownerId, input.brandId, input.campaignId, input.title || input.body.split('\n')[0]!.slice(0, 80), input.body, input.link, input.mediaIds, input.pillar, at, tz, input.recurrence ? JSON.stringify(input.recurrence) : null, seriesId, origin, instruction, sensitive, userId]))[0]!.id;
  const kinds = media.map((m) => (m.kind === 'video' ? 'video' : 'image')) as ('image' | 'video')[];
  for (const a of accounts) {
    const pl = a.platform as StudioPlatform;
    const ad = adaptForPlatform(pl, { text: input.body, link: input.link, mediaKinds: kinds, brand: asProfile(brand), pillar: input.pillar });
    const o = input.overrides[String(a.id)] ?? input.overrides[pl] ?? {};
    const vAt = o.time && input.date ? zonedInstant(input.date, o.time, tz) : at;
    await db.query(`INSERT INTO social_variants (post_id, user_id, account_id, platform, format, text, thread, hashtags, options, scheduled_at, idempotency_key, sandbox)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12)`,
    [postId, brand.ownerId, a.id, pl, ad.format, o.text ?? ad.text, ad.thread, ad.hashtags, JSON.stringify({ warnings: ad.warnings, ...(o.boardId ? { boardId: o.boardId } : {}) }), vAt, `${postId}:${a.id}`, a.mode === 'sandbox']);
  }
  return { postId, sensitive, accounts: accounts.length };
}

export async function createPost(db: Db, ctx: RequestContext, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const input = parse(postSchema, body);
  const brand = await brandFor(db, userId, input.brandId, 'edit');
  // A repeating post becomes a series of posts, each scheduled on its own.
  const posts: string[] = [];
  if (input.recurrence && input.date) {
    const series = (await db.query<{ id: string }>('SELECT gen_random_uuid() AS id'))[0]!.id;
    for (let i = 0; i < input.recurrence.count; i++) {
      const d = new Date(`${input.date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i * input.recurrence.interval * (input.recurrence.every === 'week' ? 7 : 1));
      posts.push((await createPostInternal(db, userId, { ...input, date: d.toISOString().slice(0, 10) }, 'user', null, series)).postId);
    }
  } else posts.push((await createPostInternal(db, userId, input, 'user')).postId);
  await activity(db, String(brand.user_id), input.brandId, String(brand.user_id) === userId ? 'user' : 'collaborator', 'post.created', `Drafted “${(input.title || input.body).slice(0, 60)}”${posts.length > 1 ? ` as a series of ${posts.length}` : ''}.`, { posts });
  if (input.submit) for (const id of posts) await submit(db, userId, id);
  return { ids: posts };
}

async function postFor(db: Queryable, userId: string, id: string, need: 'view' | 'edit' | 'approve') {
  const p = (await db.query<Row>('SELECT * FROM social_posts WHERE id = $1', [id]))[0];
  if (!p) throw notFound('There is no such post.');
  const brand = await brandFor(db, userId, String(p.brand_id), need);
  return { p, brand };
}

export async function updatePost(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const { p } = await postFor(db, userId, id, 'edit');
  if (['publishing', 'published', 'partially_published'].includes(String(p.status))) throw conflict('A post that has started publishing cannot be changed. Duplicate it instead.');
  const b = parse(postSchema.partial().omit({ brandId: true }).extend({ variants: z.record(uuid, z.object({ text: z.string().max(63206).optional(), boardId: z.string().max(80).optional(), time: z.string().regex(/^[0-2]\d:[0-5]\d$/).optional() })).default({}) }), body);
  const sets: string[] = [], vals: unknown[] = [id];
  const map: Record<string, string> = { mediaIds: 'media_ids', campaignId: 'campaign_id' };
  for (const k of ['title', 'body', 'link', 'mediaIds', 'pillar', 'campaignId'] as const) if (b[k] !== undefined) { vals.push(b[k]); sets.push(`${map[k] ?? k} = $${vals.length}`); }
  if (b.body !== undefined || b.title !== undefined) { vals.push(sensitiveReasons(`${b.title ?? p.title} ${b.body ?? p.body}`)); sets.push(`sensitive = $${vals.length}`); }
  // Editing an approved post takes it back to draft: it needs approving again.
  sets.push(`status = CASE WHEN status IN ('approved', 'scheduled', 'pending_approval') THEN 'draft' ELSE status END`);
  if (b.date !== undefined) { const at = b.date ? zonedInstant(b.date, b.time ?? '09:00', String(b.timezone ?? p.timezone)) : null; vals.push(at); sets.push(`scheduled_at = $${vals.length}`); }
  await db.query(`UPDATE social_posts SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, vals);
  // Regenerate the versions from the new text, keeping the platform-specific edits made since.
  if (b.body !== undefined || b.mediaIds !== undefined || b.link !== undefined) {
    const post = (await db.query<Row>('SELECT * FROM social_posts WHERE id = $1', [id]))[0]!;
    const brand = brandShape((await db.query<Row>(`SELECT *, 'owner' AS my_role FROM social_brands WHERE id = $1`, [post.brand_id]))[0]!);
    const media = await db.query<{ kind: string }>(`SELECT kind FROM social_media WHERE id = ANY($1::uuid[])`, [post.media_ids]);
    for (const v of await db.query<Row>(`SELECT id, platform FROM social_variants WHERE post_id = $1 AND status NOT IN ('published', 'cancelled')`, [id])) {
      const ad = adaptForPlatform(v.platform as StudioPlatform, { text: String(post.body), link: post.link as string | null, mediaKinds: media.map((m) => (m.kind === 'video' ? 'video' : 'image')), brand: asProfile(brand) });
      await db.query(`UPDATE social_variants SET text = $2, thread = $3, hashtags = $4, format = $5, options = options || $6::jsonb, status = 'draft', updated_at = now() WHERE id = $1`, [v.id, ad.text, ad.thread, ad.hashtags, ad.format, JSON.stringify({ warnings: ad.warnings })]);
    }
  } else await db.query(`UPDATE social_variants SET status = 'draft' WHERE post_id = $1 AND status IN ('scheduled', 'awaiting_user', 'pending_approval', 'held')`, [id]);
  if (b.date !== undefined) await db.query(`UPDATE social_variants SET scheduled_at = (SELECT scheduled_at FROM social_posts WHERE id = $1) WHERE post_id = $1 AND status NOT IN ('published', 'cancelled')`, [id]);
  for (const [vid, o] of Object.entries(b.variants)) {
    await db.query(`UPDATE social_variants SET text = coalesce($3, text), options = CASE WHEN $4::text IS NULL THEN options ELSE options || jsonb_build_object('boardId', $4::text) END, status = 'draft', updated_at = now() WHERE id = $1 AND post_id = $2 AND status NOT IN ('published', 'cancelled')`, [vid, id, o.text ?? null, o.boardId ?? null]);
  }
  return { ok: true };
}

async function refreshPostStatus(db: Queryable, postId: string) {
  await db.query(`UPDATE social_posts p SET status = CASE
      WHEN x.total = 0 THEN p.status
      WHEN x.published = x.live AND x.live > 0 THEN 'published'
      WHEN x.published > 0 AND x.failed > 0 AND x.pending = 0 THEN 'partially_published'
      WHEN x.publishing > 0 THEN 'publishing'
      WHEN x.failed = x.live AND x.live > 0 THEN 'failed'
      WHEN x.scheduled > 0 THEN 'scheduled'
      WHEN x.approval > 0 THEN 'pending_approval'
      ELSE p.status END, updated_at = now()
    FROM (SELECT count(*) AS total, count(*) FILTER (WHERE status <> 'cancelled') AS live, count(*) FILTER (WHERE status = 'published') AS published, count(*) FILTER (WHERE status IN ('failed', 'needs_action')) AS failed,
      count(*) FILTER (WHERE status IN ('publishing', 'processing')) AS publishing, count(*) FILTER (WHERE status IN ('scheduled', 'awaiting_user', 'held')) AS scheduled, count(*) FILTER (WHERE status = 'pending_approval') AS approval,
      count(*) FILTER (WHERE status IN ('scheduled', 'awaiting_user', 'held', 'publishing', 'processing', 'pending_approval', 'draft')) AS pending
      FROM social_variants WHERE post_id = $1) x WHERE p.id = $1`, [postId]);
}
export { refreshPostStatus };

async function submit(db: Db, userId: string, id: string) {
  const { p, brand } = await postFor(db, userId, id, 'edit');
  if (String(p.status) !== 'draft') return;
  await db.query(`UPDATE social_posts SET status = 'pending_approval', updated_at = now() WHERE id = $1`, [id]);
  await db.query(`UPDATE social_variants SET status = 'pending_approval' WHERE post_id = $1 AND status = 'draft'`, [id]);
  if (String(brand.user_id) !== userId) await notify(db, String(brand.user_id), `A post for ${brand.name} is waiting for your approval.`, `/qera/social?tab=approvals&post=${id}`);
}
export async function submitPost(db: Db, ctx: RequestContext, id: string) { const { userId } = await requireSocial(db, ctx); await submit(db, userId, id); return { ok: true }; }

/**
 * Approval. Level 1 (assisted): approved posts wait for the person to press Publish. Levels 2 and 3: approved posts are
 * published at their time by QÉRA. Approving is the person's authorisation, recorded with their name.
 */
async function approveOne(db: Db, userId: string, id: string, monthlyLeft: { n: number }) {
  const { p, brand } = await postFor(db, userId, id, 'approve');
  if (!['draft', 'pending_approval', 'approved'].includes(String(p.status))) return 0;
  const variants = await db.query<Row>(`SELECT v.id, v.options, a.status AS account_status FROM social_variants v LEFT JOIN social_accounts a ON a.id = v.account_id WHERE v.post_id = $1 AND v.status IN ('draft', 'pending_approval')`, [id]);
  if (!variants.length) throw conflict('Connect an account to this brand before approving: there is nowhere to publish it.');
  if (monthlyLeft.n < variants.length) throw new HttpError(402, 'This would take you past your plan’s monthly publications. Upgrade your plan or approve fewer posts.');
  monthlyLeft.n -= variants.length;
  const assisted = Number(brand.autonomy) === 1;
  const next = !p.scheduled_at ? 'approved_unscheduled' : assisted ? 'awaiting_user' : 'scheduled';
  await db.query(`UPDATE social_variants SET status = $2, next_attempt_at = CASE WHEN $2 = 'scheduled' THEN scheduled_at END, updated_at = now() WHERE post_id = $1 AND status IN ('draft', 'pending_approval')`, [id, next === 'approved_unscheduled' ? 'pending_approval' : next]);
  await db.query(`UPDATE social_posts SET status = $2, approved_by = $3, approved_at = now(), updated_at = now() WHERE id = $1`, [id, next === 'scheduled' || next === 'awaiting_user' ? 'scheduled' : 'approved', userId]);
  if (next === 'approved_unscheduled') await db.query(`UPDATE social_variants SET status = 'draft' WHERE post_id = $1 AND status = 'pending_approval'`, [id]);
  await audit(db, userId, 'social.post.approved', 'social_post', id, { brand: String(brand.id) });
  await activity(db, String(brand.user_id), String(brand.id), String(brand.user_id) === userId ? 'user' : 'collaborator', 'post.approved', `Approved “${String(p.title).slice(0, 60)}”${assisted ? ' — ready for you to publish at its time' : p.scheduled_at ? ' — QÉRA will publish it at its time' : ''}.`);
  return variants.length;
}

export async function approve(db: Db, ctx: RequestContext, deps: SocialDeps, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const b = parse(z.object({ postIds: z.array(uuid).max(200).default([]), brandId: uuid.optional(), from: z.iso.date().optional(), to: z.iso.date().optional() }), body);
  let ids = b.postIds;
  // Approving a whole calendar: every draft or waiting post of the brand in the range.
  if (b.brandId && b.from && b.to) {
    await brandFor(db, userId, b.brandId, 'approve');
    ids = [...ids, ...(await db.query<{ id: string }>(`SELECT id FROM social_posts WHERE brand_id = $1 AND status IN ('draft', 'pending_approval') AND scheduled_at::date BETWEEN $2::date AND $3::date`, [b.brandId, b.from, b.to])).map((r) => r.id)];
  }
  const { limits } = await socialLimits(db, ctx);
  const left = { n: Math.max(0, limits.monthlyPosts - (await usage(db, userId)).monthlyPosts) };
  let n = 0;
  for (const id of [...new Set(ids)]) { n += await approveOne(db, userId, id, left); await refreshPostStatus(db, id); }
  deps.kick?.();
  return { approved: n };
}

export async function rejectPost(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const { p, brand } = await postFor(db, userId, id, 'approve');
  const b = parse(z.object({ note: z.string().trim().min(2).max(500) }), body);
  await db.query(`UPDATE social_posts SET status = 'draft', updated_at = now() WHERE id = $1`, [id]);
  await db.query(`UPDATE social_variants SET status = 'draft' WHERE post_id = $1 AND status IN ('pending_approval', 'scheduled', 'awaiting_user', 'held')`, [id]);
  await activity(db, String(brand.user_id), String(brand.id), 'user', 'post.returned', `Returned “${String(p.title).slice(0, 60)}”: ${b.note}`);
  if (p.created_by && String(p.created_by) !== userId) await notify(db, String(p.created_by), `Changes requested on “${String(p.title).slice(0, 60)}”: ${b.note}`, `/qera/social?post=${id}`);
  return { ok: true };
}

export async function schedulePost(db: Db, ctx: RequestContext, deps: SocialDeps, id: string, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const { p, brand } = await postFor(db, userId, id, 'edit');
  const b = parse(z.object({ date: z.iso.date(), time: z.string().regex(/^[0-2]\d:[0-5]\d$/), timezone: z.string().max(60).optional(), variants: z.record(uuid, z.string().regex(/^[0-2]\d:[0-5]\d$/)).default({}) }), body);
  const tz = b.timezone ?? String(p.timezone);
  const at = zonedInstant(b.date, b.time, tz);
  if (at.getTime() < Date.now() - 60_000) throw conflict('That time has passed. Choose a time in the future, or publish now.');
  if (['publishing', 'published'].includes(String(p.status))) throw conflict('This post has already been published.');
  await db.query(`UPDATE social_posts SET scheduled_at = $2, timezone = $3, updated_at = now() WHERE id = $1`, [id, at, tz]);
  for (const v of await db.query<{ id: string }>(`SELECT id FROM social_variants WHERE post_id = $1 AND status NOT IN ('published', 'cancelled', 'publishing', 'processing')`, [id])) {
    const vAt = b.variants[v.id] ? zonedInstant(b.date, b.variants[v.id]!, tz) : at;
    await db.query(`UPDATE social_variants SET scheduled_at = $2, next_attempt_at = CASE WHEN status = 'scheduled' THEN $2 ELSE next_attempt_at END, updated_at = now() WHERE id = $1`, [v.id, vAt]);
  }
  // A post already approved keeps its approval when it is only moved in time.
  if (p.approved_at) {
    const assisted = Number(brand.autonomy) === 1;
    await db.query(`UPDATE social_variants SET status = $2, next_attempt_at = CASE WHEN $2 = 'scheduled' THEN scheduled_at END WHERE post_id = $1 AND status IN ('draft', 'scheduled', 'awaiting_user')`, [id, assisted ? 'awaiting_user' : 'scheduled']);
    await db.query(`UPDATE social_posts SET status = 'scheduled' WHERE id = $1`, [id]);
  }
  await activity(db, String(brand.user_id), String(brand.id), 'user', 'post.scheduled', `Scheduled “${String(p.title).slice(0, 60)}” for ${b.date} at ${b.time} (${tz}).`);
  deps.kick?.();
  return { ok: true };
}

/** Publish now: the person's explicit instruction. Each version goes to the queue at once (never twice). */
export async function publishNow(db: Db, ctx: RequestContext, deps: SocialDeps, id: string, body?: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const { p, brand } = await postFor(db, userId, id, 'approve');
  const b = parse(z.object({ variantIds: z.array(uuid).default([]) }), body ?? {});
  const paused = (await db.query<{ paused: boolean }>('SELECT paused FROM social_settings WHERE user_id = $1', [String(brand.user_id)]))[0]?.paused;
  if (paused) throw conflict('Publishing is paused. Resume publishing first.');
  const { limits } = await socialLimits(db, ctx);
  const due = await db.query<{ id: string }>(`SELECT id FROM social_variants WHERE post_id = $1 AND status IN ('draft', 'pending_approval', 'awaiting_user', 'scheduled', 'failed') AND account_id IS NOT NULL ${b.variantIds.length ? 'AND id = ANY($2::uuid[])' : ''}`, b.variantIds.length ? [id, b.variantIds] : [id]);
  if (!due.length) throw conflict('Nothing in this post is ready to publish. Connect an account to its brand first.');
  if ((await usage(db, userId)).monthlyPosts + due.length > limits.monthlyPosts) throw new HttpError(402, 'This would take you past your plan’s monthly publications.');
  await db.query(`UPDATE social_variants SET status = 'scheduled', next_attempt_at = now(), scheduled_at = coalesce(scheduled_at, now()), last_error = NULL, updated_at = now() WHERE id = ANY($1::uuid[])`, [due.map((d) => d.id)]);
  await db.query(`UPDATE social_posts SET status = 'scheduled', approved_by = coalesce(approved_by, $2), approved_at = coalesce(approved_at, now()), updated_at = now() WHERE id = $1`, [id, userId]);
  await audit(db, userId, 'social.post.publish_now', 'social_post', id, { variants: due.length });
  await activity(db, String(brand.user_id), String(brand.id), 'user', 'post.publish_now', `Asked QÉRA to publish “${String(p.title).slice(0, 60)}” now.`);
  deps.kick?.();
  return { queued: due.length };
}

export async function cancelPost(db: Db, ctx: RequestContext, id: string) {
  const { userId } = await requireSocial(db, ctx);
  const { p, brand } = await postFor(db, userId, id, 'edit');
  const r = await db.query(`UPDATE social_variants SET status = 'cancelled', updated_at = now() WHERE post_id = $1 AND status IN ('draft', 'pending_approval', 'awaiting_user', 'scheduled', 'held', 'failed', 'needs_action') RETURNING id`, [id]);
  await refreshPostStatus(db, id);
  if (!['published', 'partially_published', 'publishing'].includes(String(p.status))) await db.query(`UPDATE social_posts SET status = 'cancelled' WHERE id = $1`, [id]);
  await activity(db, String(brand.user_id), String(brand.id), 'user', 'post.cancelled', `Cancelled “${String(p.title).slice(0, 60)}”${r.length ? '' : ' (nothing was pending)'}.`);
  return { ok: true };
}

export async function duplicatePost(db: Db, ctx: RequestContext, id: string) {
  const { userId } = await requireSocial(db, ctx);
  const { p } = await postFor(db, userId, id, 'edit');
  const accountIds = (await db.query<{ account_id: string }>(`SELECT DISTINCT account_id FROM social_variants WHERE post_id = $1 AND account_id IS NOT NULL`, [id])).map((r) => r.account_id);
  const live = (await brandAccounts(db, String(p.brand_id))).map((a) => String(a.id));
  const r = await createPostInternal(db, userId, parse(postSchema, { brandId: p.brand_id, title: `${p.title} (copy)`.slice(0, 200), body: p.body, link: p.link, mediaIds: arr(p.media_ids), accountIds: accountIds.filter((a) => live.includes(a)), pillar: p.pillar, campaignId: p.campaign_id }), 'user');
  return { id: r.postId };
}

/** A failed or stuck version, tried again on the person's say-so (after they checked the platform). */
export async function retryVariant(db: Db, ctx: RequestContext, deps: SocialDeps, id: string) {
  const { userId } = await requireSocial(db, ctx);
  const v = (await db.query<Row>(`SELECT v.*, p.brand_id FROM social_variants v JOIN social_posts p ON p.id = v.post_id WHERE v.id = $1`, [id]))[0];
  if (!v) throw notFound('There is no such publication.');
  await brandFor(db, userId, String(v.brand_id), 'approve');
  if (!['failed', 'needs_action'].includes(String(v.status))) throw conflict('Only a failed publication can be tried again.');
  if (v.external_id) throw conflict('The platform already confirmed this publication; it will not be sent twice.');
  await db.query(`UPDATE social_variants SET status = 'scheduled', next_attempt_at = now(), attempts = 0, last_error = NULL WHERE id = $1`, [id]);
  await refreshPostStatus(db, String(v.post_id));
  deps.kick?.();
  return { ok: true };
}

/* ---------- Campaigns ---------- */

export async function createCampaign(db: Db, ctx: RequestContext, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const b = parse(z.object({ brandId: uuid, name: z.string().trim().min(2).max(160), objective: z.string().max(1000).default(''), startsOn: z.iso.date().nullable().default(null), endsOn: z.iso.date().nullable().default(null), goals: z.record(z.string(), z.number()).default({}) }), body);
  await brandFor(db, userId, b.brandId, 'edit');
  const id = (await db.query<{ id: string }>(`INSERT INTO social_campaigns (user_id, brand_id, name, objective, starts_on, ends_on, goals) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING id`, [userId, b.brandId, b.name, b.objective, b.startsOn, b.endsOn, JSON.stringify(b.goals)]))[0]!.id;
  await activity(db, userId, b.brandId, 'user', 'campaign.created', `Created the campaign “${b.name}”.`);
  return { id };
}
export async function updateCampaign(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const c = (await db.query<Row>('SELECT * FROM social_campaigns WHERE id = $1', [id]))[0];
  if (!c) throw notFound('There is no such campaign.');
  await brandFor(db, userId, String(c.brand_id), 'edit');
  const b = parse(z.object({ name: z.string().trim().min(2).max(160).optional(), objective: z.string().max(1000).optional(), status: z.enum(['planning', 'active', 'completed', 'cancelled']).optional(), startsOn: z.iso.date().nullable().optional(), endsOn: z.iso.date().nullable().optional() }), body);
  await db.query(`UPDATE social_campaigns SET name = coalesce($2, name), objective = coalesce($3, objective), status = coalesce($4, status), starts_on = CASE WHEN $5::boolean THEN $6::date ELSE starts_on END, ends_on = CASE WHEN $7::boolean THEN $8::date ELSE ends_on END WHERE id = $1`,
    [id, b.name ?? null, b.objective ?? null, b.status ?? null, b.startsOn !== undefined, b.startsOn ?? null, b.endsOn !== undefined, b.endsOn ?? null]);
  return { ok: true };
}

/* ---------- QÉRA: from an instruction to a plan ---------- */

async function countAi(db: Queryable, userId: string, n: number) {
  await db.query(`INSERT INTO social_usage (user_id, period, ai_generations) VALUES ($1, $2, $3) ON CONFLICT (user_id, period) DO UPDATE SET ai_generations = social_usage.ai_generations + EXCLUDED.ai_generations`, [userId, month(), n]);
}

/** Refines planned copy with the hosted model when an administrator has switched it on; otherwise QÉRA's own drafts stand. */
async function refineWithModel(db: Db, deps: SocialDeps, brand: BrandShape, items: { platform: StudioPlatform; idea: string; text: string }[], topic: string): Promise<string[] | null> {
  try {
    const s = await loadSettings(db);
    if (!s.llmEnabled) return null;
    const name = s.providerOrder.find((p) => deps.providers[p]);
    if (!name) return null;
    const res = await deps.providers[name]!.complete({
      model: s.models[name] ?? '', maxTokens: 4000, timeoutMs: 45_000, tools: [],
      system: 'You write social media copy for QÉRA, a Chief of Staff, on behalf of the user’s brand. Follow the brand voice exactly. Never invent facts, prices, dates or claims that are not in the brief. Reply with a JSON array of strings only, one per item, in order.',
      messages: [{ role: 'user', text: JSON.stringify({ brand: { name: brand.name, tone: brand.tone, audience: brand.audience, industry: brand.industry, positioning: brand.positioning, objectives: brand.objectives, avoid: brand.avoid, cta: brand.cta, guidelines: brand.guidelines.slice(0, 2000) }, topic, items: items.map((i) => ({ platform: i.platform, idea: i.idea, draft: i.text })) }) }],
    });
    const parsed = JSON.parse(String(res.text ?? '').replace(/^```(json)?|```$/g, '').trim());
    return Array.isArray(parsed) && parsed.length === items.length && parsed.every((t) => typeof t === 'string' && t.trim().length > 3) ? parsed.map((t: string) => t.slice(0, 5000)) : null;
  } catch { return null; }
}

export interface PrepareResult { summary: string; intent: SocialIntent; posts: { id: string; date: string; time: string; platforms: StudioPlatform[]; title: string; status: string }[]; campaignId: string | null; missing: StudioPlatform[]; brand: { id: string; name: string } }

/**
 * Turns an instruction into prepared posts: understands the objective, plans dates at recommended times, writes the
 * copy in the brand's voice, adapts it to each connected platform, and leaves the posts for approval. Within a Level 3
 * authorisation (and outside sensitive subjects), QÉRA schedules them itself.
 */
export async function prepare(db: Db, ctx: RequestContext, deps: SocialDeps, body: unknown, origin: 'qera' | 'autonomous' = 'qera'): Promise<PrepareResult> {
  const { userId } = await requireSocial(db, ctx);
  const b = parse(z.object({ instruction: z.string().trim().min(3).max(1000), brandId: uuid.nullable().default(null), text: z.string().trim().max(20000).nullable().default(null), approve: z.boolean().default(false) }), body);
  let brandRow = b.brandId ? await brandFor(db, userId, b.brandId, 'edit') : (await db.query<Row>(`SELECT *, 'owner' AS my_role FROM social_brands WHERE user_id = $1 AND NOT archived ORDER BY (kind = 'personal') DESC, created_at LIMIT 1`, [userId]))[0];
  if (!brandRow) {
    // A first brand, from the person's name, so QÉRA can start at once.
    const name = (await db.query<{ n: string | null }>(`SELECT coalesce(p.full_name, u.email) AS n FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = $1`, [userId]))[0]?.n ?? 'My brand';
    const id = (await createBrand(db, ctx, { name, kind: 'personal', pillars: ['Expertise', 'Behind the scenes', 'Community', 'Announcements'] })).id;
    brandRow = await brandFor(db, userId, id, 'edit');
  }
  const brand = brandShape(brandRow);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: brand.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const intent = parseSocialInstruction(b.instruction, today);
  const accounts = await brandAccounts(db, brand.id);
  const connected = [...new Set(accounts.map((a) => a.platform as StudioPlatform))];
  const asked = intent.platforms === 'all' ? connected : intent.platforms;
  const missing = (intent.platforms === 'all' ? [] : intent.platforms).filter((p) => !connected.includes(p));
  const platforms = asked.length ? asked : intent.platforms === 'all' ? [] : intent.platforms;
  const { limits } = await socialLimits(db, ctx);
  const used = await usage(db, userId);
  if (used.aiGenerations >= limits.aiGenerations) throw new HttpError(402, `You have used this month’s ${limits.aiGenerations} AI-prepared posts on your plan.`);
  const planPlatforms = (platforms.length ? platforms : ['linkedin']) as StudioPlatform[];
  let planned = planContent(intent, asProfile(brand), planPlatforms, today);
  // "Publish this announcement": the person's own words are the post, not a draft of QÉRA's.
  const own = b.text ?? (intent.kind === 'publish_now' ? (await db.query<{ body: string }>(`SELECT body FROM social_posts WHERE brand_id = $1 AND status = 'draft' ORDER BY updated_at DESC LIMIT 1`, [brand.id]))[0]?.body ?? null : null);
  if (own) planned = planned.map((x) => ({ ...x, text: own }));
  planned = planned.slice(0, Math.max(1, Math.min(60, limits.aiGenerations - used.aiGenerations)));
  // Group the platform copies of the same moment into one post with several versions.
  const groups = new Map<string, typeof planned>();
  for (const x of planned) { const k = `${x.date}|${x.idea}`; groups.set(k, [...(groups.get(k) ?? []), x]); }
  const refined = own ? null : await refineWithModel(db, deps, brand, [...groups.values()].map((g) => ({ platform: g[0]!.platform, idea: g[0]!.idea, text: g[0]!.text })), intent.topic);
  let campaignId: string | null = null;
  if (intent.kind === 'campaign') campaignId = (await createCampaign(db, ctx, { brandId: brand.id, name: intent.topic ? `Campaign: ${intent.topic}`.slice(0, 160) : 'New campaign', objective: b.instruction, startsOn: [...groups.values()][0]?.[0]?.date ?? null, endsOn: [...groups.values()].at(-1)?.[0]?.date ?? null })).id;
  const out: PrepareResult['posts'] = [];
  let i = 0;
  for (const g of groups.values()) {
    const first = g[0]!;
    const text = refined?.[i] ?? first.text;
    const accountIds = accounts.filter((a) => g.some((x) => x.platform === a.platform)).map((a) => String(a.id));
    const r = await createPostInternal(db, userId, parse(postSchema, { brandId: brand.id, title: first.idea, body: text, accountIds, campaignId, pillar: first.pillar, date: first.date, time: first.time, timezone: brand.timezone }), origin, b.instruction);
    out.push({ id: r.postId, date: first.date, time: first.time, platforms: [...new Set(g.map((x) => x.platform))], title: first.idea, status: 'draft' });
    i++;
  }
  await countAi(db, userId, out.length);
  // Level 3: within the authorised scope and not sensitive, QÉRA schedules what it prepared. Otherwise it waits for approval.
  const scope = brand.autonomyScope;
  const within = brand.autonomy === 3 && (!scope.until || scope.until >= today);
  for (const p of out) {
    const post = (await db.query<Row>('SELECT sensitive, pillar FROM social_posts WHERE id = $1', [p.id]))[0]!;
    const accs = (await db.query<{ account_id: string }>('SELECT account_id FROM social_variants WHERE post_id = $1', [p.id])).map((r) => r.account_id);
    const ok = within && accs.length > 0 && accs.every((a) => scope.accounts.includes(a)) && scope.pillars.includes(String(post.pillar)) && !(brand.sensitiveReview && arr(post.sensitive).length);
    if (b.approve || ok) {
      if (ok && !b.approve) {
        await db.query(`UPDATE social_variants SET status = 'scheduled', next_attempt_at = scheduled_at WHERE post_id = $1 AND account_id IS NOT NULL`, [p.id]);
        await db.query(`UPDATE social_posts SET status = 'scheduled', origin = 'autonomous', approved_at = now() WHERE id = $1`, [p.id]);
        p.status = 'scheduled';
      } else { await approve(db, ctx, deps, { postIds: [p.id] }); p.status = 'approved'; }
    } else { await submit(db, userId, p.id); p.status = 'pending_approval'; }
    await refreshPostStatus(db, p.id);
  }
  const where = platforms.length ? platforms.map(platformLabel).join(', ') : 'your platforms (connect one to publish)';
  const summary = `${out.length === 1 ? 'One post' : `${out.length} posts`} for ${where}, ${out.length > 1 ? `from ${out[0]!.date} to ${out.at(-1)!.date}` : `for ${out[0]?.date} at ${out[0]?.time}`}, in ${brand.name}’s voice${refined ? '' : ''}. ${out.every((p) => p.status === 'scheduled') ? 'Within your Level 3 authorisation, QÉRA has scheduled them.' : b.approve ? 'Approved as you asked.' : 'They are waiting for your approval in Social Studio.'}${missing.length ? ` ${missing.map(platformLabel).join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not connected yet.` : ''}`;
  await activity(db, brand.ownerId, brand.id, 'qera', 'qera.prepared', `QÉRA prepared ${out.length} post${out.length === 1 ? '' : 's'}: “${b.instruction.slice(0, 120)}”.`, { posts: out.map((p) => p.id) });
  return { summary, intent, posts: out, campaignId, missing, brand: { id: brand.id, name: brand.name } };
}

/* ---------- Pinterest mood boards ---------- */

export async function createMoodBoard(db: Db, ctx: RequestContext, deps: SocialDeps, body: unknown) {
  const { userId } = await requireSocial(db, ctx, 'social_pinterest');
  const b = parse(z.object({ event: z.string().trim().min(3).max(200), date: z.iso.date().nullable().default(null), guests: z.number().int().min(1).max(5000).nullable().default(null), venue: z.string().max(200).nullable().default(null), notes: z.string().max(1000).nullable().default(null), accountId: uuid.nullable().default(null), saveToPinterest: z.boolean().default(false) }), body);
  const acc = (await db.query<Row>(`SELECT id FROM social_accounts WHERE user_id = $1 AND platform = 'pinterest' AND status = 'connected' ${b.accountId ? 'AND id = $2' : ''} ORDER BY (mode = 'live') DESC, connected_at DESC LIMIT 1`, b.accountId ? [userId, b.accountId] : [userId]))[0];
  if (!acc) throw conflict('Connect your Pinterest first, so QÉRA can read the ideas you have saved.');
  const { token, connector, row } = await tokenFor(db, deps, String(acc.id));
  const ctxA = { token, externalId: String(row.external_id), handle: String(row.handle), meta: (row.meta ?? {}) as Record<string, unknown>, progress: {} };
  const pins = await connector.pins!(ctxA, 400);
  const board = buildMoodBoard({ event: b.event, date: b.date, guests: b.guests, venue: b.venue, notes: b.notes }, pins, connector.mode === 'sandbox' ? 'sandbox' : 'pinterest');
  let pinterest: { id: string; url: string | null; saved: number } | null = null;
  if (b.saveToPinterest && connector.createBoard) pinterest = await connector.createBoard(ctxA, `QÉRA · ${b.event}`, board.summary, board.pins.map((p) => p.id));
  const id = (await db.query<{ id: string }>(`INSERT INTO social_moodboards (user_id, account_id, event, event_date, request, board, pinterest_board_id, pinterest_board_url, sandbox) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9) RETURNING id`,
    [userId, acc.id, b.event, b.date, JSON.stringify(b), JSON.stringify(board), pinterest?.id ?? null, pinterest?.url ?? null, connector.mode === 'sandbox']))[0]!.id;
  await countAi(db, userId, 1);
  await activity(db, userId, null, 'qera', 'moodboard.created', `QÉRA made a mood board for “${b.event}” from ${pins.length} of your pins${pinterest ? `, saved as a secret board on Pinterest (${pinterest.saved} pins)` : ''}${connector.mode === 'sandbox' ? ' (sandbox pins)' : ''}.`);
  return { id, board, pinterest, sandbox: connector.mode === 'sandbox' };
}
export async function deleteMoodBoard(db: Db, ctx: RequestContext, id: string) {
  const { userId } = await requireSocial(db, ctx);
  await db.query('DELETE FROM social_moodboards WHERE id = $1 AND user_id = $2', [id, userId]);
  return { ok: true };
}

export { brandShape, asProfile, postSchema };
