/**
 * Social Studio in the Admin Console: aggregates only. Staff see how many accounts are connected, the health of each
 * platform integration, API use and its estimated cost, publishing success and failure, the background jobs, adoption,
 * entitlements and incidents. They never see tokens, captions, media or unpublished content.
 */
import { DEFAULT_SOCIAL_LIMITS, STUDIO_PLATFORMS, platformLabel } from '@quintara/domain';
import type { SocialLimits } from '@quintara/domain';
import { z } from 'zod';
import { audit, requireStaff } from '../context.ts';
import type { RequestContext } from '../context.ts';
import type { Db, Row } from '../db.ts';
import { notFound, validation } from '../errors.ts';
import { invalidateFlags, loadFlags } from '../features.ts';
import { liveConnector } from './connectors.ts';
import type { SocialDeps } from './service.ts';

const num = (v: unknown) => Number(v ?? 0);

export async function adminOverview(db: Db, ctx: RequestContext, deps: SocialDeps) {
  requireStaff(ctx, 'admin.qera.view');
  const accounts = await db.query<Row>(`SELECT platform, mode, status, count(*)::int AS n FROM social_accounts GROUP BY 1, 2, 3`);
  const calls = await db.query<Row>(`SELECT platform, sandbox, count(*)::int AS calls, count(*) FILTER (WHERE NOT ok)::int AS errors, count(*) FILTER (WHERE status = 429)::int AS throttled, round(avg(latency_ms))::int AS latency, sum(cost_micro)::bigint AS cost
    FROM social_api_calls WHERE at > now() - interval '30 days' GROUP BY 1, 2`);
  const outcomes = await db.query<Row>(`SELECT platform, outcome, count(*)::int AS n, round(avg(latency_ms))::int AS ms FROM social_publish_attempts WHERE started_at > now() - interval '30 days' GROUP BY 1, 2`);
  const queue = (await db.query<Row>(`SELECT count(*) FILTER (WHERE status = 'scheduled' AND next_attempt_at <= now())::int AS due, count(*) FILTER (WHERE status = 'scheduled' AND next_attempt_at > now())::int AS upcoming,
      count(*) FILTER (WHERE status = 'processing')::int AS processing, count(*) FILTER (WHERE status = 'publishing')::int AS publishing, count(*) FILTER (WHERE status = 'held')::int AS held,
      count(*) FILTER (WHERE status = 'needs_action')::int AS needs_action, count(*) FILTER (WHERE status = 'failed' AND updated_at > now() - interval '7 days')::int AS failed_7d,
      count(*) FILTER (WHERE status = 'published' AND sandbox)::int AS sandbox_published,
      round(avg(extract(epoch FROM published_at - scheduled_at)) FILTER (WHERE status = 'published' AND published_at > now() - interval '30 days' AND NOT sandbox))::int AS avg_delay_s,
      count(*) FILTER (WHERE attempts > 1 AND updated_at > now() - interval '30 days')::int AS retried
    FROM social_variants`))[0]!;
  const adoption = (await db.query<Row>(`SELECT (SELECT count(DISTINCT user_id) FROM social_brands)::int AS brand_users, (SELECT count(*) FROM social_brands WHERE NOT archived)::int AS brands,
      (SELECT count(DISTINCT user_id) FROM social_accounts WHERE status = 'connected')::int AS connected_users, (SELECT count(DISTINCT user_id) FROM social_posts WHERE created_at > now() - interval '30 days')::int AS active_30d,
      (SELECT count(*) FROM social_posts WHERE created_at > now() - interval '30 days')::int AS posts_30d, (SELECT count(*) FROM social_posts WHERE origin <> 'user' AND created_at > now() - interval '30 days')::int AS qera_posts_30d,
      (SELECT count(*) FROM social_moodboards)::int AS moodboards, (SELECT coalesce(sum(ai_generations), 0) FROM social_usage WHERE period = to_char(now(), 'YYYY-MM'))::int AS ai_month,
      (SELECT coalesce(sum(bytes), 0) FROM social_media)::bigint AS storage_bytes`))[0]!;
  const autonomy = await db.query<Row>(`SELECT autonomy, count(*)::int AS n FROM social_brands WHERE NOT archived GROUP BY 1 ORDER BY 1`);
  const errors = await db.query<Row>(`SELECT a.platform, a.outcome, a.http_status AS status, left(a.error, 160) AS error, to_char(a.started_at, 'YYYY-MM-DD HH24:MI') AS at FROM social_publish_attempts a
    WHERE a.outcome IN ('failed', 'needs_action', 'retry') ORDER BY a.started_at DESC LIMIT 25`);
  const incidents = await db.query<Row>(`SELECT action, count(*)::int AS n, to_char(max(created_at), 'YYYY-MM-DD HH24:MI') AS last FROM audit_log
    WHERE action IN ('social.oauth.rejected', 'social.paused', 'social.account.disconnected', 'social.autonomy.changed') AND created_at > now() - interval '30 days' GROUP BY 1`).catch(() => []);
  const reauth = await db.query<Row>(`SELECT platform, count(*)::int AS n FROM social_accounts WHERE status IN ('needs_reauth', 'error') GROUP BY 1`);
  const plans = await db.query<Row>(`SELECT key, name, limits->'social' AS social FROM qera_plans ORDER BY price_minor NULLS FIRST, key`);
  const flags = await loadFlags(db);
  const keys = ['social_studio', ...STUDIO_PLATFORMS.map((p) => `social_${p}`), 'social_autonomous', 'social_proactive', 'social_sandbox', 'social_media_generation'];
  return {
    platforms: STUDIO_PLATFORMS.map((p) => {
      const acc = accounts.filter((a) => a.platform === p);
      const live = calls.filter((c) => c.platform === p && !c.sandbox)[0];
      const oc = outcomes.filter((o) => o.platform === p);
      const ok = num(oc.find((o) => o.outcome === 'published')?.n), bad = num(oc.find((o) => o.outcome === 'failed')?.n) + num(oc.find((o) => o.outcome === 'needs_action')?.n);
      return {
        platform: p, label: platformLabel(p), configured: Boolean(deps.config && liveConnector(p, deps.config)), flag: flags.get(`social_${p}`)?.stage ?? 'off',
        accounts: { live: acc.filter((a) => a.mode === 'live' && a.status === 'connected').reduce((s, a) => s + num(a.n), 0), sandbox: acc.filter((a) => a.mode === 'sandbox' && a.status === 'connected').reduce((s, a) => s + num(a.n), 0), attention: num(reauth.find((r) => r.platform === p)?.n) },
        api: { calls: num(live?.calls), errors: num(live?.errors), throttled: num(live?.throttled), latencyMs: num(live?.latency), costUsd: num(live?.cost) / 1_000_000 },
        publishing: { published: ok, failed: bad, retries: num(oc.find((o) => o.outcome === 'retry')?.n), successRate: ok + bad ? ok / (ok + bad) : null, avgMs: num(oc.find((o) => o.outcome === 'published')?.ms) },
      };
    }),
    queue, adoption: { ...adoption, storageMb: Math.round(num(adoption.storage_bytes) / 1048576) }, autonomy: autonomy.map((a) => ({ level: num(a.autonomy), brands: num(a.n) })),
    errors, incidents, plans: plans.map((p) => ({ key: String(p.key), name: String(p.name), social: { ...DEFAULT_SOCIAL_LIMITS[p.key as keyof typeof DEFAULT_SOCIAL_LIMITS], ...((typeof p.social === 'string' ? JSON.parse(p.social) : p.social) ?? {}) } as SocialLimits })),
    flags: keys.map((k) => ({ key: k, stage: flags.get(k)?.stage ?? 'off', note: flags.get(k)?.note ?? '' })),
    canManage: ctx.staffRoles.length > 0 && (await import('@quintara/domain')).staffCan(ctx.staffRoles, 'admin.qera.manage'),
  };
}

const limitsSchema = z.object({ accounts: z.number().int().min(0).max(1000), brands: z.number().int().min(0).max(500), monthlyPosts: z.number().int().min(0).max(100_000), aiGenerations: z.number().int().min(0).max(1_000_000), storageMb: z.number().int().min(0).max(1_000_000), advancedAnalytics: z.boolean(), autonomous: z.boolean(), team: z.boolean() });

/** Social entitlements per QÉRA plan. Limits only: prices stay with the plans, approved by management. */
export async function setPlanLimits(db: Db, ctx: RequestContext, key: string, body: unknown) {
  const me = requireStaff(ctx, 'admin.qera.manage');
  const b = limitsSchema.safeParse(body ?? {});
  if (!b.success) throw validation(b.error.issues);
  const r = await db.query(`UPDATE qera_plans SET limits = limits || jsonb_build_object('social', $2::jsonb) WHERE key = $1 RETURNING key`, [key, JSON.stringify(b.data)]);
  if (!r.length) throw notFound('There is no such plan.');
  await audit(db, me, 'social.entitlements.changed', 'qera_plan', null, { plan: key, ...b.data });
  return { ok: true };
}

/** Switches a Social Studio capability's stage, without deleting anything behind it. */
export async function setFlag(db: Db, ctx: RequestContext, key: string, body: unknown) {
  const me = requireStaff(ctx, 'admin.qera.manage');
  if (!key.startsWith('social_')) throw notFound('There is no such Social Studio capability.');
  const b = z.object({ stage: z.enum(['off', 'internal', 'beta', 'live']) }).safeParse(body ?? {});
  if (!b.success) throw validation(b.error.issues);
  const r = await db.query(`UPDATE qera_features SET stage = $2, enabled = $2 <> 'off', updated_at = now(), updated_by = $3 WHERE key = $1 RETURNING key`, [key, b.data.stage, me]);
  if (!r.length) throw notFound('There is no such capability.');
  invalidateFlags(db);
  await audit(db, me, 'qera.feature.stage_changed', 'qera_feature', null, { key, stage: b.data.stage });
  return { ok: true };
}
