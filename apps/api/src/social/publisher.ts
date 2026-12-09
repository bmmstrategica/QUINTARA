/**
 * QÉRA Social Studio's background work, run by the API's housekeeping loop (and nudged at once when someone presses
 * Publish): the publishing queue, platform confirmations, account health and token renewal, measured performance,
 * proactive assistance and Level 3 autonomous management.
 *
 * The queue is social_variants itself. A due version is claimed with FOR UPDATE SKIP LOCKED, so two workers never
 * take the same one. It is published only if, at that moment: publishing is not paused, its post is approved, the
 * account is connected and belongs to the post's brand, the platform is switched on, and (for QÉRA's own posts) the
 * Level 3 authorisation still covers it. A version is never sent twice: one that already has the platform's id is
 * skipped, and one whose worker stopped mid-way is not retried automatically but handed to the person to check.
 * Success is recorded only when the platform confirms it.
 */
import { randomBytes } from 'node:crypto';
import { calendarGaps, DEFAULT_AUTONOMY_SCOPE, engagementRate, platformLabel, upcomingKeyDates } from '@quintara/domain';
import type { AutonomyScope, StudioPlatform } from '@quintara/domain';
import type { Db, Queryable, Row } from '../db.ts';
import { anyoneHas } from '../features.ts';
import { PlatformError } from './connectors.ts';
import type { MediaRef } from './connectors.ts';
import { activity, apiLogger, brandShape, connectorFor, createPostInternal, mediaBytes, notify, postSchema, refreshPostStatus, tokenFor } from './service.ts';
import type { SocialDeps } from './service.ts';

const MAX_ATTEMPTS = 5;
/** Conservative daily publishing caps per account, below each platform's own limits. */
const DAILY_CAP: Record<StudioPlatform, number> = { instagram: 50, tiktok: 15, youtube: 6, linkedin: 100, x: 100, facebook: 50, pinterest: 100 };
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.replace(/^\{|\}$/g, '').split(',').filter(Boolean).map((x) => x.replace(/^"|"$/g, '')) : []);
const json = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v ?? {}) as Record<string, unknown>;

let running = false;
const last: Record<string, number> = {};
const every = (key: string, ms: number) => { const now = Date.now(); if (now - (last[key] ?? 0) < ms) return false; last[key] = now; return true; };

/** One pass of everything that is due. Safe to call often; each part keeps its own pace. */
export async function runSocialJobs(db: Db, deps: SocialDeps): Promise<{ published: number; failed: number }> {
  if (running || !deps.config) return { published: 0, failed: 0 };
  running = true;
  try {
    if (!(await anyoneHas(db, 'social_studio'))) return { published: 0, failed: 0 };
    await recoverStuck(db);
    const r = await publishDue(db, deps);
    await checkProcessing(db, deps);
    await remindDue(db);
    if (every('health', 6 * 3_600_000)) await accountHealth(db, deps);
    if (every('metrics', 6 * 3_600_000)) await syncMetrics(db, deps);
    if (every('proactive', 3_600_000) && await anyoneHas(db, 'social_proactive')) await proactive(db);
    if (every('autonomous', 3_600_000) && await anyoneHas(db, 'social_autonomous')) await autonomous(db, deps);
    return r;
  } finally { running = false; }
}

/* ---------- Publishing ---------- */

/** A worker that stopped mid-publish: we cannot know whether the platform received it, so a person checks. */
async function recoverStuck(db: Db) {
  const stuck = await db.query<Row>(`UPDATE social_variants SET status = 'needs_action', locked_until = NULL, updated_at = now(),
      last_error = 'QÉRA could not confirm whether this was published (publishing was interrupted). Check the platform before trying again.'
    WHERE status = 'publishing' AND locked_until < now() RETURNING id, post_id, user_id, platform`);
  for (const v of stuck) { await refreshPostStatus(db, String(v.post_id)); await notify(db, String(v.user_id), `Check ${platformLabel(v.platform as StudioPlatform)}: QÉRA could not confirm a publication.`, `/qera/social?tab=scheduled&post=${v.post_id}`); }
}

async function claim(db: Db, statuses: string[], limit: number) {
  return db.query<Row>(`UPDATE social_variants SET status = CASE WHEN status = 'scheduled' THEN 'publishing' ELSE status END, locked_until = now() + interval '5 minutes', attempts = attempts + CASE WHEN status = 'scheduled' THEN 1 ELSE 0 END, updated_at = now()
    WHERE id IN (SELECT id FROM social_variants WHERE status = ANY($1::text[]) AND next_attempt_at <= now() AND (locked_until IS NULL OR locked_until < now()) ORDER BY next_attempt_at LIMIT $2 FOR UPDATE SKIP LOCKED)
    RETURNING *`, [statuses, limit]);
}

async function mediaFor(db: Db, deps: SocialDeps, ids: string[]): Promise<MediaRef[]> {
  if (!ids.length) return [];
  const rows = await db.query<Row>(`SELECT id, kind, mime, storage_key, public_token FROM social_media WHERE id = ANY($1::uuid[])`, [ids]);
  const out: MediaRef[] = [];
  for (const id of ids) {
    const r = rows.find((x) => String(x.id) === id);
    if (!r || !['image', 'video'].includes(String(r.kind))) continue;
    let token = r.public_token ? String(r.public_token) : null;
    if (!token) { token = randomBytes(24).toString('base64url'); }
    await db.query(`UPDATE social_media SET public_token = $2, public_until = now() + interval '3 days' WHERE id = $1`, [id, token]);
    out.push({ url: `${deps.config!.apiUrl}/v1/social/m/${token}`, kind: r.kind as 'image' | 'video', mime: String(r.mime), load: () => mediaBytes(db, deps, r) });
  }
  return out;
}

/** Why a version may not be published now, or null when it may. */
async function blocked(db: Db, v: Row, post: Row, account: Row | undefined): Promise<{ status: 'held' | 'needs_action' | 'awaiting_user' | 'cancelled'; reason: string } | null> {
  const paused = (await db.query<{ paused: boolean }>('SELECT paused FROM social_settings WHERE user_id = $1', [v.user_id]))[0]?.paused;
  if (paused) return { status: 'held', reason: 'Publishing is paused.' };
  const brand = (await db.query<Row>('SELECT * FROM social_brands WHERE id = $1', [post.brand_id]))[0];
  if (!brand || brand.archived) return { status: 'cancelled', reason: 'The brand was archived.' };
  if (!account || account.status === 'revoked') return { status: 'cancelled', reason: 'The account is no longer connected.' };
  if (account.status !== 'connected') return { status: 'needs_action', reason: `Reconnect ${platformLabel(account.platform as StudioPlatform)} to publish.` };
  // Strict separation: an account publishes only for the brand it belongs to.
  if (String(account.brand_id ?? '') !== String(post.brand_id) || String(account.user_id) !== String(brand.user_id)) return { status: 'needs_action', reason: 'This account does not belong to the post’s brand; QÉRA will not publish across brands.' };
  if (!(await anyoneHas(db, `social_${account.platform}`))) return { status: 'held', reason: `${platformLabel(account.platform as StudioPlatform)} publishing is switched off at the moment.` };
  if (Number(brand.autonomy) === 1 && post.origin !== 'user' && !post.approved_by) return { status: 'awaiting_user', reason: 'Assisted mode: waiting for you to publish.' };
  if (!post.approved_at) return { status: 'needs_action', reason: 'This post has not been approved.' };
  if (post.origin === 'autonomous' && !post.approved_by) {
    const scope = { ...DEFAULT_AUTONOMY_SCOPE, ...json(brand.autonomy_scope) } as AutonomyScope;
    const today = new Date().toISOString().slice(0, 10);
    if (Number(brand.autonomy) !== 3 || (scope.until && scope.until < today) || !scope.accounts.includes(String(account.id)) || !scope.pillars.includes(String(post.pillar ?? ''))) return { status: 'needs_action', reason: 'This is outside QÉRA’s current authorisation. Approve it to publish.' };
    const n = (await db.query<{ d: string; w: string }>(`SELECT count(*) FILTER (WHERE v.published_at > now() - interval '1 day')::text AS d, count(*) FILTER (WHERE v.published_at > now() - interval '7 days')::text AS w
      FROM social_variants v JOIN social_posts p ON p.id = v.post_id WHERE p.brand_id = $1 AND p.origin = 'autonomous' AND v.status = 'published'`, [post.brand_id]))[0]!;
    if (Number(n.d) >= scope.maxPerDay || Number(n.w) >= scope.maxPerWeek) return { status: 'held', reason: 'QÉRA reached the publishing limit you authorised; it will continue when allowed.' };
  }
  return null;
}

async function settle(db: Db, v: Row, outcome: { status: string; error?: string | null; externalId?: string | null; url?: string | null; processingId?: string | null; next?: Date | null; note?: string; progress?: Record<string, unknown> }, attempt: { started: number; httpStatus?: number | null; outcome: string }) {
  await db.query(`UPDATE social_variants SET status = $2, last_error = $3, external_id = coalesce($4, external_id), external_url = coalesce($5, external_url), processing_id = coalesce($6, processing_id),
      next_attempt_at = $7, locked_until = NULL, published_at = CASE WHEN $2 = 'published' THEN now() ELSE published_at END,
      options = options || $8::jsonb, updated_at = now() WHERE id = $1`,
  [v.id, outcome.status, outcome.error ?? null, outcome.externalId ?? null, outcome.url ?? null, outcome.processingId ?? null, outcome.next ?? null, JSON.stringify({ ...(outcome.note ? { note: outcome.note } : {}), ...(outcome.progress ? { progress: outcome.progress } : {}) })]);
  await db.query(`INSERT INTO social_publish_attempts (variant_id, platform, attempt, started_at, finished_at, outcome, http_status, error, latency_ms) VALUES ($1, $2, $3, to_timestamp($4 / 1000.0), now(), $5, $6, $7, $8)`,
    [v.id, v.platform, Number(v.attempts), attempt.started, attempt.outcome, attempt.httpStatus ?? null, outcome.error?.slice(0, 500) ?? null, Date.now() - attempt.started]);
  await refreshPostStatus(db, String(v.post_id));
}

async function tell(db: Db, v: Row, kind: 'published' | 'failed' | 'action', detail = '') {
  const notified = arr(v.notified);
  if (notified.includes(kind)) return;
  await db.query(`UPDATE social_variants SET notified = array_append(notified, $2) WHERE id = $1`, [v.id, kind]);
  const p = (await db.query<{ title: string; brand_id: string }>('SELECT title, brand_id FROM social_posts WHERE id = $1', [v.post_id]))[0];
  const label = platformLabel(v.platform as StudioPlatform), title = (p?.title ?? '').slice(0, 60);
  const sandbox = Boolean(v.sandbox);
  const text = kind === 'published' ? (sandbox ? `Sandbox: “${title}” was published in the ${label} simulation. Nothing was posted to ${label}.` : `Published on ${label}: “${title}”.${detail ? ` ${detail}` : ''}`)
    : kind === 'failed' ? `Not published on ${label}: “${title}”. ${detail}` : `Needs your attention on ${label}: “${title}”. ${detail}`;
  await notify(db, String(v.user_id), text, `/qera/social?tab=scheduled&post=${v.post_id}`);
  await activity(db, String(v.user_id), p?.brand_id ?? null, 'system', `publish.${kind}`, text, { variant: v.id });
}

async function publishDue(db: Db, deps: SocialDeps) {
  let published = 0, failed = 0;
  for (const v of await claim(db, ['scheduled'], 20)) {
    const started = Date.now();
    if (v.external_id) { await settle(db, v, { status: 'published' }, { started, outcome: 'published' }); continue; }
    const post = (await db.query<Row>('SELECT * FROM social_posts WHERE id = $1', [v.post_id]))[0]!;
    const account = v.account_id ? (await db.query<Row>('SELECT * FROM social_accounts WHERE id = $1', [v.account_id]))[0] : undefined;
    const stop = await blocked(db, v, post, account);
    if (stop) {
      // Only the emergency pause holds a version (resuming releases it); other temporary blocks are tried again in an hour.
      const status = stop.status === 'held' && stop.reason !== 'Publishing is paused.' ? 'scheduled' : stop.status;
      await settle(db, v, { status, error: stop.reason, next: status === 'scheduled' ? new Date(Date.now() + 3_600_000) : null }, { started, outcome: stop.status === 'held' ? 'held' : 'needs_action' });
      if (stop.status === 'needs_action') await tell(db, v, 'action', stop.reason);
      if (stop.status === 'awaiting_user') await tell(db, v, 'action', 'It is time to publish: open Social Studio and press Publish.');
      continue;
    }
    const today = (await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM social_variants WHERE account_id = $1 AND published_at > now() - interval '24 hours'`, [account!.id]))[0]!;
    if (Number(today.n) >= DAILY_CAP[v.platform as StudioPlatform]) { await settle(db, v, { status: 'scheduled', error: 'The daily publishing limit for this account was reached; QÉRA will try again shortly.', next: new Date(Date.now() + 3_600_000) }, { started, outcome: 'retry' }); continue; }
    try {
      const { token, connector, row } = await tokenFor(db, deps, String(account!.id));
      const media = await mediaFor(db, deps, arr(post.media_ids));
      const opts = json(v.options);
      const r = await connector.publish({ token, externalId: String(row.external_id), handle: String(row.handle), meta: json(row.meta), progress: (opts.progress ?? {}) as Record<string, unknown> },
        { text: String(v.text), thread: arr(v.thread), media, link: (post.link as string | null) ?? null, title: String(post.title), format: v.format as never, options: { ...opts, boardId: opts.boardId ?? json(row.meta).defaultBoardId } });
      if (r.state === 'published') {
        await settle(db, v, { status: 'published', externalId: r.externalId, url: r.url, note: r.note, progress: r.progress }, { started, outcome: 'published' });
        await tell(db, { ...v, sandbox: v.sandbox }, 'published', r.note ?? '');
        published++;
      } else await settle(db, v, { status: 'processing', processingId: r.processingId, note: r.note, progress: r.progress, next: new Date(Date.now() + 20_000) }, { started, outcome: 'processing' });
    } catch (e) {
      const pe = e instanceof PlatformError ? e : new PlatformError((e as Error).message, null, /reconnect/i.test((e as Error).message) ? 'reauth' : 'retry', null);
      if (pe.kind === 'retry' && Number(v.attempts) < MAX_ATTEMPTS) {
        const wait = (pe.retryAfterSec ?? 60 * 2 ** (Number(v.attempts) - 1)) * 1000;
        await settle(db, v, { status: 'scheduled', error: `${pe.message} Trying again in ${Math.round(wait / 60000) || 1} min.`, next: new Date(Date.now() + wait), progress: pe.progress }, { started, httpStatus: pe.status, outcome: 'retry' });
      } else if (pe.kind === 'reauth') {
        if (account) await db.query(`UPDATE social_accounts SET status = 'needs_reauth', last_error = $2 WHERE id = $1`, [account.id, pe.message.slice(0, 300)]);
        await settle(db, v, { status: 'needs_action', error: `Reconnect ${platformLabel(v.platform as StudioPlatform)}: ${pe.message}`, progress: pe.progress }, { started, httpStatus: pe.status, outcome: 'needs_action' });
        await tell(db, v, 'action', `Reconnect ${platformLabel(v.platform as StudioPlatform)} in Social Studio.`);
      } else {
        await settle(db, v, { status: 'failed', error: pe.message, progress: pe.progress }, { started, httpStatus: pe.status, outcome: 'failed' });
        await tell(db, v, 'failed', pe.message);
        failed++;
      }
    }
  }
  return { published, failed };
}

/** Platforms that process media first (Instagram, TikTok): asked until they confirm, never assumed. */
async function checkProcessing(db: Db, deps: SocialDeps) {
  for (const v of await claim(db, ['processing'], 20)) {
    const started = Date.now();
    try {
      const { token, connector, row } = await tokenFor(db, deps, String(v.account_id));
      const r = await connector.check!({ token, externalId: String(row.external_id), handle: String(row.handle), meta: json(row.meta), progress: (json(v.options).progress ?? {}) as Record<string, unknown> }, String(v.processing_id));
      if (r.state === 'published') { await settle(db, v, { status: 'published', externalId: r.externalId, url: r.url, note: r.note ?? (json(v.options).note as string | undefined) }, { started, outcome: 'published' }); await tell(db, v, 'published', (json(v.options).note as string | undefined) ?? ''); }
      else if (r.state === 'failed') { await settle(db, v, { status: 'failed', error: r.error }, { started, outcome: 'failed' }); await tell(db, v, 'failed', r.error); }
      else {
        const age = Date.now() - new Date(String(v.updated_at ?? v.created_at)).getTime();
        const tooLong = new Date(String(v.scheduled_at ?? v.created_at)).getTime() < Date.now() - 24 * 3_600_000;
        if (tooLong) { await settle(db, v, { status: 'needs_action', error: 'The platform has not confirmed this publication after a day. Check the platform.' }, { started, outcome: 'needs_action' }); await tell(db, v, 'action', 'The platform has not confirmed it yet.'); }
        else await db.query(`UPDATE social_variants SET locked_until = NULL, next_attempt_at = now() + make_interval(secs => $2) WHERE id = $1`, [v.id, Math.min(300, 20 + Math.round(age / 20_000))]);
      }
    } catch (e) {
      await db.query(`UPDATE social_variants SET locked_until = NULL, next_attempt_at = now() + interval '2 minutes', last_error = $2 WHERE id = $1`, [v.id, (e as Error).message.slice(0, 300)]);
    }
  }
}

/** An hour before a publication, and when an assisted-mode post is due: a reminder. */
async function remindDue(db: Db) {
  const soon = await db.query<Row>(`SELECT DISTINCT ON (p.id) p.id, p.user_id, p.title, v.platform FROM social_posts p JOIN social_variants v ON v.post_id = p.id
    WHERE v.status IN ('scheduled', 'awaiting_user') AND v.scheduled_at BETWEEN now() AND now() + interval '60 minutes' AND NOT ('soon' = ANY(v.notified)) ORDER BY p.id LIMIT 50`);
  for (const p of soon) {
    await db.query(`UPDATE social_variants SET notified = array_append(notified, 'soon') WHERE post_id = $1`, [p.id]);
    await notify(db, String(p.user_id), `Within the hour: “${String(p.title).slice(0, 60)}” is due to publish.`, `/qera/social?tab=scheduled&post=${p.id}`);
  }
  const due = await db.query<Row>(`SELECT v.* FROM social_variants v WHERE v.status = 'awaiting_user' AND v.scheduled_at <= now() AND NOT ('due' = ANY(v.notified)) LIMIT 50`);
  for (const v of due) {
    await db.query(`UPDATE social_variants SET notified = array_append(notified, 'due') WHERE id = $1`, [v.id]);
    await notify(db, String(v.user_id), `Ready for you to publish on ${platformLabel(v.platform as StudioPlatform)}. Open Social Studio and press Publish.`, `/qera/social?tab=scheduled&post=${v.post_id}`);
  }
}

/* ---------- Accounts and measurements ---------- */

async function accountHealth(db: Db, deps: SocialDeps) {
  for (const a of await db.query<Row>(`SELECT id, user_id, platform, mode, refresh_sealed, access_expires, handle FROM social_accounts WHERE status IN ('connected', 'error') ORDER BY health_checked_at NULLS FIRST LIMIT 50`)) {
    try {
      const { token, connector, row } = await tokenFor(db, deps, String(a.id));
      const h = await connector.health({ token, externalId: String(row.external_id), handle: String(row.handle), meta: json(row.meta), progress: {} });
      await db.query(`UPDATE social_accounts SET health_checked_at = now(), followers = coalesce($2, followers), status = CASE WHEN $3 THEN 'connected' ELSE 'error' END, last_error = $4 WHERE id = $1`, [a.id, h.followers ?? null, h.ok, h.ok ? null : h.error?.slice(0, 300) ?? null]);
      // Tokens that cannot be renewed (LinkedIn without refresh tokens): a week's warning to reconnect.
      if (!a.refresh_sealed && a.platform !== 'instagram' && a.access_expires && new Date(String(a.access_expires)).getTime() < Date.now() + 7 * 86_400_000) {
        const told = (await db.query(`SELECT 1 FROM social_activity WHERE user_id = $1 AND action = 'account.expiring' AND ref->>'account' = $2 AND created_at > now() - interval '6 days'`, [a.user_id, String(a.id)])).length;
        if (!told) { await notify(db, String(a.user_id), `Your ${platformLabel(a.platform as StudioPlatform)} connection expires soon. Reconnect it in Social Studio to keep publishing.`, '/qera/social?tab=accounts'); await activity(db, String(a.user_id), null, 'system', 'account.expiring', `${platformLabel(a.platform as StudioPlatform)} needs reconnecting within a week.`, { account: String(a.id) }); }
      }
    } catch (e) { await db.query(`UPDATE social_accounts SET health_checked_at = now(), last_error = $2 WHERE id = $1`, [a.id, (e as Error).message.slice(0, 300)]); }
  }
}

export async function syncMetrics(db: Db, deps: SocialDeps) {
  const accounts = await db.query<Row>(`SELECT DISTINCT a.id, a.mode FROM social_accounts a JOIN social_variants v ON v.account_id = a.id WHERE a.status = 'connected' AND v.status = 'published' AND v.published_at > now() - interval '35 days' LIMIT 100`);
  const day = new Date().toISOString().slice(0, 10);
  for (const a of accounts) {
    try {
      const { token, connector, row } = await tokenFor(db, deps, String(a.id));
      if (!connector.metrics) continue;
      const vs = await db.query<{ id: string; external_id: string }>(`SELECT id, external_id FROM social_variants WHERE account_id = $1 AND status = 'published' AND external_id IS NOT NULL AND published_at > now() - interval '35 days'`, [a.id]);
      const m = await connector.metrics({ token, externalId: String(row.external_id), handle: String(row.handle), meta: json(row.meta), progress: {} }, vs.map((v) => v.external_id));
      const source = a.mode === 'sandbox' ? 'sandbox' : 'platform';
      const up = (variant: string | null, x: Record<string, number | null | undefined>) => db.query(`INSERT INTO social_metrics (user_id, account_id, variant_id, day, source, followers, impressions, reach, likes, comments, shares, saves, video_views, clicks)
        VALUES ((SELECT user_id FROM social_accounts WHERE id = $1), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        ON CONFLICT (account_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), day) DO UPDATE SET followers = EXCLUDED.followers, impressions = EXCLUDED.impressions, reach = EXCLUDED.reach, likes = EXCLUDED.likes,
          comments = EXCLUDED.comments, shares = EXCLUDED.shares, saves = EXCLUDED.saves, video_views = EXCLUDED.video_views, clicks = EXCLUDED.clicks, fetched_at = now()`,
      [a.id, variant, day, source, x.followers ?? null, x.impressions ?? null, x.reach ?? null, x.likes ?? null, x.comments ?? null, x.shares ?? null, x.saves ?? null, x.videoViews ?? null, x.clicks ?? null]);
      await up(null, m.account as Record<string, number | null>);
      if (m.account.followers != null) await db.query('UPDATE social_accounts SET followers = $2 WHERE id = $1', [a.id, m.account.followers]);
      for (const v of vs) if (m.posts[v.external_id]) await up(v.id, m.posts[v.external_id] as Record<string, number | null>);
    } catch { /* the next pass tries again */ }
  }
}

/* ---------- Proactive assistance ---------- */

async function proactive(db: Db) {
  const brands = await db.query<Row>(`SELECT b.* FROM social_brands b WHERE NOT b.archived AND EXISTS (SELECT 1 FROM social_accounts a WHERE a.brand_id = b.id AND a.status = 'connected')
    AND NOT EXISTS (SELECT 1 FROM social_activity s WHERE s.brand_id = b.id AND s.action = 'qera.suggestion' AND s.created_at > now() - interval '20 hours') LIMIT 200`);
  for (const b of brands) {
    const brand = brandShape({ ...b, my_role: 'owner' });
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: brand.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const hour = Number(local.find((p) => p.type === 'hour')?.value ?? 0);
    if (hour < 7 || hour > 10) continue; // a morning note, once a day
    const today = `${local.find((p) => p.type === 'year')!.value}-${local.find((p) => p.type === 'month')!.value}-${local.find((p) => p.type === 'day')!.value}`;
    const tips: string[] = [];
    const sched = (await db.query<{ d: string }>(`SELECT to_char(v.scheduled_at AT TIME ZONE $2, 'YYYY-MM-DD') AS d FROM social_variants v JOIN social_posts p ON p.id = v.post_id WHERE p.brand_id = $1 AND v.status IN ('scheduled', 'awaiting_user', 'pending_approval', 'held')`, [brand.id, brand.timezone])).map((r) => r.d);
    const gaps = calendarGaps(sched, today, brand.frequencyPerWeek);
    if (gaps.missing > 0) tips.push(`${gaps.missing} open slot${gaps.missing === 1 ? '' : 's'} in ${brand.name}’s calendar this week. Ask QÉRA to fill them.`);
    const dates = upcomingKeyDates(today, 10);
    if (dates[0]) tips.push(`${dates[0].label} is on ${dates[0].date}: shall QÉRA prepare something for it?`);
    const events = await db.query<{ title: string; d: string }>(`SELECT title, to_char(starts_at AT TIME ZONE $2, 'YYYY-MM-DD') AS d FROM calendar_events WHERE user_id = $1 AND starts_at BETWEEN now() AND now() + interval '7 days'
      AND title ~* '(launch|event|conference|keynote|panel|summit|award|opening|exhibition|gala|speaking)' ORDER BY starts_at LIMIT 2`, [brand.ownerId, brand.timezone]).catch(() => []);
    for (const e of events) tips.push(`“${e.title}” on ${e.d}: QÉRA can prepare posts before and after it.`);
    const issues = Number((await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM social_variants v JOIN social_posts p ON p.id = v.post_id WHERE p.brand_id = $1 AND v.status IN ('failed', 'needs_action') AND v.updated_at > now() - interval '7 days'`, [brand.id]))[0]!.n);
    if (issues) tips.push(`${issues} publication${issues === 1 ? ' needs' : 's need'} your attention.`);
    // Underperforming campaigns: below half the brand's usual engagement.
    const camp = await db.query<{ name: string; rate: number | null; base: number | null }>(`WITH m AS (SELECT p.campaign_id, sum(coalesce(x.likes,0)+coalesce(x.comments,0)+coalesce(x.shares,0)+coalesce(x.saves,0)+coalesce(x.clicks,0))::float / nullif(sum(x.impressions),0) AS rate
        FROM social_metrics x JOIN social_variants v ON v.id = x.variant_id JOIN social_posts p ON p.id = v.post_id WHERE p.brand_id = $1 AND x.source = 'platform' GROUP BY p.campaign_id)
      SELECT c.name, (SELECT rate FROM m WHERE m.campaign_id = c.id) AS rate, (SELECT avg(rate) FROM m) AS base FROM social_campaigns c WHERE c.brand_id = $1 AND c.status = 'active'`, [brand.id]);
    for (const c of camp) if (c.rate !== null && c.base && c.rate < c.base * 0.5) tips.push(`The campaign “${c.name}” is engaging at under half your usual rate. QÉRA suggests new creative or a different time.`);
    if (!tips.length) continue;
    await notify(db, brand.ownerId, `Social Studio · ${tips[0]}`, '/qera/social');
    await activity(db, brand.ownerId, brand.id, 'qera', 'qera.suggestion', tips.join(' '));
  }
}

/* ---------- Level 3: autonomous management ---------- */

async function autonomous(db: Db, deps: SocialDeps) {
  const brands = await db.query<Row>(`SELECT b.* FROM social_brands b WHERE b.autonomy = 3 AND NOT b.archived
    AND NOT EXISTS (SELECT 1 FROM social_settings s WHERE s.user_id = b.user_id AND s.paused)
    AND NOT EXISTS (SELECT 1 FROM social_activity s WHERE s.brand_id = b.id AND s.action = 'qera.autonomous' AND s.created_at > now() - interval '20 hours') LIMIT 50`);
  for (const b of brands) {
    const brand = brandShape({ ...b, my_role: 'owner' });
    const scope = brand.autonomyScope;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: brand.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    if (scope.until && scope.until < today) continue;
    const accounts = await db.query<Row>(`SELECT id, platform FROM social_accounts WHERE brand_id = $1 AND status = 'connected' AND id = ANY($2::uuid[])`, [brand.id, scope.accounts]);
    if (!accounts.length || !scope.pillars.length) continue;
    const planned = Number((await db.query<{ n: string }>(`SELECT count(DISTINCT p.id)::text AS n FROM social_posts p JOIN social_variants v ON v.post_id = p.id WHERE p.brand_id = $1 AND v.status IN ('scheduled', 'pending_approval', 'awaiting_user', 'held') AND v.scheduled_at < now() + interval '7 days'`, [brand.id]))[0]!.n);
    const want = Math.min(scope.maxPerWeek, brand.frequencyPerWeek) - planned;
    if (want <= 0) { await activity(db, brand.ownerId, brand.id, 'qera', 'qera.autonomous', 'QÉRA checked the coming week: the calendar is full.'); continue; }
    const { planContent } = await import('@quintara/domain');
    const plan = planContent({ kind: 'series', platforms: accounts.map((a) => a.platform as StudioPlatform), topic: '', date: null, time: null, count: Math.min(want, scope.maxPerDay * 7), perWeek: null, days: 7 },
      { ...brand, pillars: scope.pillars }, accounts.map((a) => a.platform as StudioPlatform), today);
    let scheduled = 0, waiting = 0;
    for (const x of plan) {
      const accs = accounts.filter((a) => a.platform === x.platform).map((a) => String(a.id));
      const r = await createPostInternal(db, brand.ownerId, postSchema.parse({ brandId: brand.id, title: x.idea, body: x.text, accountIds: accs, pillar: x.pillar, date: x.date, time: x.time, timezone: brand.timezone }), 'autonomous', 'Level 3: keep the calendar full within the authorised scope.');
      if (brand.sensitiveReview && r.sensitive.length) {
        await db.query(`UPDATE social_posts SET status = 'pending_approval' WHERE id = $1`, [r.postId]);
        await db.query(`UPDATE social_variants SET status = 'pending_approval' WHERE post_id = $1`, [r.postId]);
        waiting++;
      } else {
        await db.query(`UPDATE social_posts SET status = 'scheduled', approved_at = now() WHERE id = $1`, [r.postId]);
        await db.query(`UPDATE social_variants SET status = 'scheduled', next_attempt_at = scheduled_at WHERE post_id = $1`, [r.postId]);
        scheduled++;
      }
    }
    await db.query(`INSERT INTO social_usage (user_id, period, ai_generations) VALUES ($1, $2, $3) ON CONFLICT (user_id, period) DO UPDATE SET ai_generations = social_usage.ai_generations + EXCLUDED.ai_generations`, [brand.ownerId, today.slice(0, 7), plan.length]);
    const text = `QÉRA scheduled ${scheduled} post${scheduled === 1 ? '' : 's'} for ${brand.name} under your Level 3 authorisation${waiting ? `; ${waiting} touch sensitive subjects and wait for your approval` : ''}.`;
    await activity(db, brand.ownerId, brand.id, 'qera', 'qera.autonomous', text);
    await notify(db, brand.ownerId, text, '/qera/social?tab=scheduled');
  }
  void deps; void engagementRate;
}

export { apiLogger, connectorFor };
