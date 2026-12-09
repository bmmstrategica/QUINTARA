/**
 * QÉRA Social Studio: one connector per platform, each speaking only to that platform's official API with OAuth.
 *
 *  - Instagram: Instagram API with Instagram Login (content publishing via media containers and media_publish).
 *  - Facebook: Pages API (a Page access token; /feed, /photos, /videos).
 *  - LinkedIn: Posts API (versioned REST, LinkedIn-Version header), as the signed-in member.
 *  - X: API v2, OAuth 2.0 with PKCE (POST /2/tweets; threads as replies).
 *  - TikTok: Content Posting API (Direct Post), confirmed by the status endpoint.
 *  - Pinterest: API v5 (boards and pins; mood boards are saved as a board).
 *
 * A connector is "configured" only when its app credentials are set. Without them a platform cannot be connected for
 * real; the sandbox connector stands in for testing and is labelled as a simulation everywhere it appears.
 *
 * No connector reports a publication as done until the platform answered with the post's id (and, where the platform
 * processes media first, until its status endpoint says it is complete).
 */
import { createHash, randomBytes } from 'node:crypto';
import type { SocialFormat, StudioPlatform, PinSignal } from '@quintara/domain';

export interface FetchLike { (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array }): Promise<{ status: number; headers: { get(name: string): string | null }; json(): Promise<any>; text(): Promise<string> }> } // eslint-disable-line @typescript-eslint/no-explicit-any

export interface AppCredentials { clientId: string; clientSecret: string }
export interface SocialConfig {
  /** Seals tokens (32+ characters). */
  tokenKey: string;
  /** The API's public address: OAuth redirects and the media addresses platforms fetch from. */
  apiUrl: string;
  webUrl: string;
  apps: Partial<Record<StudioPlatform, AppCredentials>>;
  versions?: { graph?: string; linkedin?: string };
  pinterestBase?: string;
  fetch?: FetchLike;
}

export interface TokenSet { access: string; refresh?: string | null; expiresIn?: number | null; refreshExpiresIn?: number | null; scopes: string[] }
export interface Identity { externalId: string; handle: string; displayName: string; accountType: string; avatarUrl?: string | null; followers?: number | null; meta?: Record<string, unknown>; tokens?: TokenSet }
export interface MediaRef { url: string; kind: 'image' | 'video'; mime: string; load: () => Promise<Buffer> }
export interface PublishInput { text: string; thread: string[]; media: MediaRef[]; link: string | null; title: string; format: SocialFormat; options: Record<string, unknown> }
export type PublishResult =
  | { state: 'published'; externalId: string; url: string | null; note?: string; progress?: Record<string, unknown> }
  | { state: 'processing'; processingId: string; note?: string; progress?: Record<string, unknown> };
export type CheckResult = PublishResult | { state: 'failed'; error: string };
export interface AccountContext { token: string; externalId: string; handle: string; meta: Record<string, unknown>; progress: Record<string, unknown> }
export interface Metrics { followers?: number | null; impressions?: number | null; reach?: number | null; likes?: number | null; comments?: number | null; shares?: number | null; saves?: number | null; videoViews?: number | null; clicks?: number | null }

/** A platform's refusal: retry later (rate limits, outages), reconnect (expired or revoked access) or stop. */
export class PlatformError extends Error {
  readonly status: number | null; readonly kind: 'retry' | 'reauth' | 'fatal'; readonly retryAfterSec: number | null;
  /** What was done before the failure (the posts of a thread already live), so a retry never repeats it. */
  progress?: Record<string, unknown>;
  constructor(message: string, status: number | null, kind: 'retry' | 'reauth' | 'fatal', retryAfterSec: number | null = null) { super(message); this.status = status; this.kind = kind; this.retryAfterSec = retryAfterSec; }
}

export interface Connector {
  platform: StudioPlatform;
  mode: 'live' | 'sandbox';
  usesPkce: boolean;
  authorizeUrl(state: string, challenge: string): string;
  exchange(code: string, verifier: string): Promise<{ tokens: TokenSet; identities: Identity[] }>;
  refresh?(refreshToken: string): Promise<TokenSet>;
  publish(ctx: AccountContext, input: PublishInput): Promise<PublishResult>;
  check?(ctx: AccountContext, processingId: string): Promise<CheckResult>;
  health(ctx: AccountContext): Promise<{ ok: boolean; followers?: number | null; error?: string }>;
  metrics?(ctx: AccountContext, externalIds: string[]): Promise<{ account: Metrics; posts: Record<string, Metrics> }>;
  revoke?(ctx: AccountContext): Promise<void>;
  /** Pinterest: the person's boards and pins, for mood boards. */
  pins?(ctx: AccountContext, limit: number): Promise<PinSignal[]>;
  createBoard?(ctx: AccountContext, name: string, description: string, pinIds: string[]): Promise<{ id: string; url: string | null; saved: number }>;
}

/* ---------- Helpers ---------- */

export const pkce = () => { const verifier = randomBytes(32).toString('base64url'); return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }; };
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const q = (base: string, o: Record<string, string>) => `${base}?${form(o)}`;
/** The outcome of a call that may fail: errors are classified, never swallowed. */
async function call(http: FetchLike, url: string, init: Parameters<FetchLike>[1], what: string, onCall?: (ok: boolean, status: number) => void) {
  let res: Awaited<ReturnType<FetchLike>>;
  try { res = await http(url, init); } catch (e) { onCall?.(false, 0); throw new PlatformError(`${what}: the platform could not be reached (${(e as Error).message}).`, null, 'retry', 60); }
  onCall?.(res.status < 400, res.status);
  if (res.status < 400) return res;
  let detail = '';
  try { const b = await res.json(); detail = b?.error?.message ?? b?.error_description ?? b?.message ?? b?.detail ?? b?.title ?? (typeof b?.error === 'string' ? b.error : '') ?? ''; } catch { /* no body */ }
  const after = Number(res.headers.get('retry-after')) || null;
  const kind = res.status === 401 || /expired|invalid.*token|revoked|OAuthException|session/i.test(detail) && res.status < 500 ? 'reauth' : res.status === 429 || res.status >= 500 ? 'retry' : 'fatal';
  throw new PlatformError(`${what} (${res.status}${detail ? `: ${String(detail).slice(0, 200)}` : ''}).`, res.status, kind, after);
}
const bearer = (t: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${t}`, ...extra });
const json = (o: unknown) => JSON.stringify(o);

/* ---------- Instagram (Instagram Login) ---------- */

function instagram(cfg: SocialConfig, http: FetchLike, log: CallLog): Connector {
  const app = cfg.apps.instagram!, v = cfg.versions?.graph ?? 'v24.0', G = `https://graph.instagram.com/${v}`;
  const redirect = `${cfg.apiUrl}/v1/qera/social/oauth/instagram/callback`;
  const L = log('instagram');
  const container = async (ctx: AccountContext, body: Record<string, string>) => (await (await call(http, `${G}/${ctx.externalId}/media`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...bearer(ctx.token) }, body: form(body) }, 'Instagram media container', L)).json()).id as string;
  const publishContainer = async (ctx: AccountContext, id: string): Promise<PublishResult> => {
    const r = await (await call(http, `${G}/${ctx.externalId}/media_publish`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...bearer(ctx.token) }, body: form({ creation_id: id }) }, 'Instagram publish', L)).json();
    let url: string | null = null;
    try { url = (await (await call(http, q(`${G}/${r.id}`, { fields: 'permalink' }), { headers: bearer(ctx.token) }, 'Instagram permalink', L)).json()).permalink ?? null; } catch { /* the id is the confirmation */ }
    return { state: 'published', externalId: String(r.id), url };
  };
  return {
    platform: 'instagram', mode: 'live', usesPkce: false,
    authorizeUrl: (state) => q('https://www.instagram.com/oauth/authorize', { client_id: app.clientId, redirect_uri: redirect, response_type: 'code', scope: 'instagram_business_basic,instagram_business_content_publish,instagram_business_manage_insights', state }),
    async exchange(code) {
      const short = await (await call(http, 'https://api.instagram.com/oauth/access_token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_id: app.clientId, client_secret: app.clientSecret, grant_type: 'authorization_code', redirect_uri: redirect, code }) }, 'Instagram sign-in', L)).json();
      const long = await (await call(http, q('https://graph.instagram.com/access_token', { grant_type: 'ig_exchange_token', client_secret: app.clientSecret, access_token: short.access_token }), {}, 'Instagram long-lived token', L)).json();
      const me = await (await call(http, q(`${G}/me`, { fields: 'user_id,username,name,account_type,profile_picture_url,followers_count' }), { headers: bearer(long.access_token) }, 'Instagram profile', L)).json();
      return { tokens: { access: long.access_token, expiresIn: Number(long.expires_in ?? 5_184_000), scopes: String(short.permissions ?? '').split(',').filter(Boolean) },
        identities: [{ externalId: String(me.user_id ?? me.id), handle: me.username ?? '', displayName: me.name ?? me.username ?? '', accountType: String(me.account_type ?? '').toLowerCase(), avatarUrl: me.profile_picture_url ?? null, followers: me.followers_count ?? null }] };
    },
    // Instagram renews a long-lived token with the token itself.
    async refresh(token) { const r = await (await call(http, q('https://graph.instagram.com/refresh_access_token', { grant_type: 'ig_refresh_token', access_token: token }), {}, 'Instagram token renewal', L)).json(); return { access: r.access_token, refresh: r.access_token, expiresIn: Number(r.expires_in ?? 5_184_000), scopes: [] }; },
    async publish(ctx, input) {
      const caption = input.text;
      let id: string;
      if (input.format === 'story') id = await container(ctx, { media_type: 'STORIES', ...(input.media[0]!.kind === 'video' ? { video_url: input.media[0]!.url } : { image_url: input.media[0]!.url }) });
      else if (input.media.length > 1) {
        const children: string[] = [];
        for (const m of input.media.slice(0, 10)) children.push(await container(ctx, { is_carousel_item: 'true', ...(m.kind === 'video' ? { media_type: 'VIDEO', video_url: m.url } : { image_url: m.url }) }));
        id = await container(ctx, { media_type: 'CAROUSEL', children: children.join(','), caption });
      } else if (input.media[0]?.kind === 'video') id = await container(ctx, { media_type: 'REELS', video_url: input.media[0].url, caption });
      else if (input.media[0]) id = await container(ctx, { image_url: input.media[0].url, caption });
      else throw new PlatformError('Instagram needs an image or a video.', null, 'fatal');
      return this.check!(ctx, id) as Promise<PublishResult>;
    },
    async check(ctx, id) {
      const s = await (await call(http, q(`${G}/${id}`, { fields: 'status_code,status' }), { headers: bearer(ctx.token) }, 'Instagram container status', L)).json();
      if (s.status_code === 'FINISHED') return publishContainer(ctx, id);
      if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') return { state: 'failed', error: `Instagram could not process the media (${s.status ?? s.status_code}).` };
      return { state: 'processing', processingId: id };
    },
    async health(ctx) { try { const me = await (await call(http, q(`${G}/me`, { fields: 'username,followers_count' }), { headers: bearer(ctx.token) }, 'Instagram profile', L)).json(); return { ok: true, followers: me.followers_count ?? null }; } catch (e) { return { ok: false, error: (e as Error).message }; } },
    async metrics(ctx, ids) {
      const posts: Record<string, Metrics> = {};
      for (const id of ids.slice(0, 25)) {
        try {
          const r = await (await call(http, q(`${G}/${id}/insights`, { metric: 'reach,likes,comments,shares,saved,views' }), { headers: bearer(ctx.token) }, 'Instagram insights', L)).json();
          const m = Object.fromEntries((r.data ?? []).map((x: { name: string; values?: { value: number }[]; total_value?: { value: number } }) => [x.name, x.total_value?.value ?? x.values?.[0]?.value ?? null]));
          posts[id] = { reach: m.reach, impressions: m.views ?? m.reach, likes: m.likes, comments: m.comments, shares: m.shares, saves: m.saved, videoViews: m.views };
        } catch { /* insights are not available for every media */ }
      }
      const h = await this.health(ctx);
      return { account: { followers: h.followers ?? null }, posts };
    },
  };
}

/* ---------- Facebook Pages ---------- */

function facebook(cfg: SocialConfig, http: FetchLike, log: CallLog): Connector {
  const app = cfg.apps.facebook!, v = cfg.versions?.graph ?? 'v24.0', G = `https://graph.facebook.com/${v}`;
  const redirect = `${cfg.apiUrl}/v1/qera/social/oauth/facebook/callback`;
  const L = log('facebook');
  return {
    platform: 'facebook', mode: 'live', usesPkce: false,
    authorizeUrl: (state) => q(`https://www.facebook.com/${v}/dialog/oauth`, { client_id: app.clientId, redirect_uri: redirect, state, response_type: 'code', scope: 'pages_show_list,pages_manage_posts,pages_read_engagement,read_insights' }),
    async exchange(code) {
      const short = await (await call(http, q(`${G}/oauth/access_token`, { client_id: app.clientId, client_secret: app.clientSecret, redirect_uri: redirect, code }), {}, 'Facebook sign-in', L)).json();
      const long = await (await call(http, q(`${G}/oauth/access_token`, { grant_type: 'fb_exchange_token', client_id: app.clientId, client_secret: app.clientSecret, fb_exchange_token: short.access_token }), {}, 'Facebook long-lived token', L)).json();
      const pages = await (await call(http, q(`${G}/me/accounts`, { fields: 'id,name,access_token,category,tasks,followers_count,picture{url}' }), { headers: bearer(long.access_token) }, 'Facebook Pages', L)).json();
      const usable = (pages.data ?? []).filter((p: { tasks?: string[] }) => !p.tasks || p.tasks.includes('CREATE_CONTENT') || p.tasks.includes('MANAGE'));
      // A Page token from a long-lived user token does not expire.
      return { tokens: { access: long.access_token, expiresIn: Number(long.expires_in ?? 5_184_000), scopes: [] },
        identities: usable.map((p: { id: string; name: string; access_token: string; category?: string; followers_count?: number; picture?: { data?: { url?: string } } }) => ({ externalId: p.id, handle: p.name, displayName: p.name, accountType: `page${p.category ? ` · ${p.category}` : ''}`, avatarUrl: p.picture?.data?.url ?? null, followers: p.followers_count ?? null, tokens: { access: p.access_token, expiresIn: null, scopes: [] } })) };
    },
    async publish(ctx, input) {
      const page = ctx.externalId, h = { 'content-type': 'application/x-www-form-urlencoded', ...bearer(ctx.token) };
      let r: { id?: string; post_id?: string };
      if (input.media[0]?.kind === 'video') r = await (await call(http, `${G}/${page}/videos`, { method: 'POST', headers: h, body: form({ file_url: input.media[0].url, description: input.text }) }, 'Facebook video', L)).json();
      else if (input.media.length === 1) r = await (await call(http, `${G}/${page}/photos`, { method: 'POST', headers: h, body: form({ url: input.media[0]!.url, caption: input.text }) }, 'Facebook photo', L)).json();
      else if (input.media.length > 1) {
        const ids: string[] = [];
        for (const m of input.media.slice(0, 10)) ids.push((await (await call(http, `${G}/${page}/photos`, { method: 'POST', headers: h, body: form({ url: m.url, published: 'false' }) }, 'Facebook photo', L)).json()).id);
        r = await (await call(http, `${G}/${page}/feed`, { method: 'POST', headers: h, body: form({ message: input.text, ...Object.fromEntries(ids.map((id, i) => [`attached_media[${i}]`, json({ media_fbid: id })])) }) }, 'Facebook post', L)).json();
      } else r = await (await call(http, `${G}/${page}/feed`, { method: 'POST', headers: h, body: form({ message: input.text, ...(input.link ? { link: input.link } : {}) }) }, 'Facebook post', L)).json();
      const id = String(r.post_id ?? r.id ?? '');
      if (!id) throw new PlatformError('Facebook did not return the post’s id.', null, 'fatal');
      return { state: 'published', externalId: id, url: `https://www.facebook.com/${id}` };
    },
    async health(ctx) { try { const p = await (await call(http, q(`${G}/${ctx.externalId}`, { fields: 'name,followers_count' }), { headers: bearer(ctx.token) }, 'Facebook Page', L)).json(); return { ok: true, followers: p.followers_count ?? null }; } catch (e) { return { ok: false, error: (e as Error).message }; } },
    async metrics(ctx, ids) {
      const posts: Record<string, Metrics> = {};
      for (const id of ids.slice(0, 25)) {
        try {
          const r = await (await call(http, q(`${G}/${id}`, { fields: 'shares,reactions.summary(true),comments.summary(true)' }), { headers: bearer(ctx.token) }, 'Facebook post', L)).json();
          posts[id] = { likes: r.reactions?.summary?.total_count ?? null, comments: r.comments?.summary?.total_count ?? null, shares: r.shares?.count ?? 0 };
        } catch { /* skipped */ }
      }
      return { account: { followers: (await this.health(ctx)).followers ?? null }, posts };
    },
  };
}

/* ---------- LinkedIn ---------- */

/** LinkedIn's "little text" format reserves these characters in commentary. */
const liEscape = (s: string) => s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => (c === '#' ? c : `\\${c}`)).replace(/#(?=\s)/g, '\\#');
function linkedin(cfg: SocialConfig, http: FetchLike, log: CallLog): Connector {
  const app = cfg.apps.linkedin!, ver = cfg.versions?.linkedin ?? '202509';
  const redirect = `${cfg.apiUrl}/v1/qera/social/oauth/linkedin/callback`;
  const L = log('linkedin');
  const rest = (t: string) => ({ ...bearer(t), 'LinkedIn-Version': ver, 'X-Restli-Protocol-Version': '2.0.0', 'content-type': 'application/json' });
  return {
    platform: 'linkedin', mode: 'live', usesPkce: false,
    authorizeUrl: (state) => q('https://www.linkedin.com/oauth/v2/authorization', { response_type: 'code', client_id: app.clientId, redirect_uri: redirect, state, scope: 'openid profile w_member_social' }),
    async exchange(code) {
      const t = await (await call(http, 'https://www.linkedin.com/oauth/v2/accessToken', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: app.clientId, client_secret: app.clientSecret }) }, 'LinkedIn sign-in', L)).json();
      const me = await (await call(http, 'https://api.linkedin.com/v2/userinfo', { headers: bearer(t.access_token) }, 'LinkedIn profile', L)).json();
      return { tokens: { access: t.access_token, refresh: t.refresh_token ?? null, expiresIn: Number(t.expires_in ?? 5_184_000), refreshExpiresIn: t.refresh_token_expires_in ?? null, scopes: String(t.scope ?? '').split(/[ ,]/).filter(Boolean) },
        identities: [{ externalId: `urn:li:person:${me.sub}`, handle: me.name ?? '', displayName: me.name ?? '', accountType: 'member', avatarUrl: me.picture ?? null }] };
    },
    async refresh(token) {
      const t = await (await call(http, 'https://www.linkedin.com/oauth/v2/accessToken', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'refresh_token', refresh_token: token, client_id: app.clientId, client_secret: app.clientSecret }) }, 'LinkedIn token renewal', L)).json();
      return { access: t.access_token, refresh: t.refresh_token ?? token, expiresIn: Number(t.expires_in ?? 5_184_000), scopes: [] };
    },
    async publish(ctx, input) {
      let content: Record<string, unknown> | undefined;
      const image = input.media.find((m) => m.kind === 'image');
      if (image) {
        const init = await (await call(http, 'https://api.linkedin.com/rest/images?action=initializeUpload', { method: 'POST', headers: rest(ctx.token), body: json({ initializeUploadRequest: { owner: ctx.externalId } }) }, 'LinkedIn image upload', L)).json();
        await call(http, init.value.uploadUrl, { method: 'PUT', headers: { ...bearer(ctx.token), 'content-type': image.mime }, body: await image.load() }, 'LinkedIn image upload', L);
        content = { media: { id: init.value.image, altText: input.title.slice(0, 120) } };
      } else if (input.link) content = { article: { source: input.link, title: input.title.slice(0, 200) || input.link } };
      const res = await call(http, 'https://api.linkedin.com/rest/posts', { method: 'POST', headers: rest(ctx.token), body: json({
        author: ctx.externalId, commentary: liEscape(input.text), visibility: 'PUBLIC', lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, ...(content ? { content } : {}),
      }) }, 'LinkedIn post', L);
      const id = res.headers.get('x-restli-id') ?? res.headers.get('x-linkedin-id');
      if (!id) throw new PlatformError('LinkedIn did not return the post’s id.', res.status, 'fatal');
      return { state: 'published', externalId: id, url: `https://www.linkedin.com/feed/update/${encodeURIComponent(id)}` };
    },
    async health(ctx) { try { await call(http, 'https://api.linkedin.com/v2/userinfo', { headers: bearer(ctx.token) }, 'LinkedIn profile', L); return { ok: true }; } catch (e) { return { ok: false, error: (e as Error).message }; } },
  };
}

/* ---------- X ---------- */

function x(cfg: SocialConfig, http: FetchLike, log: CallLog): Connector {
  const app = cfg.apps.x!, redirect = `${cfg.apiUrl}/v1/qera/social/oauth/x/callback`;
  const L = log('x');
  const basic = `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64')}`;
  const token = async (body: Record<string, string>) => (await call(http, 'https://api.x.com/2/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: basic }, body: form(body) }, 'X sign-in', L)).json();
  return {
    platform: 'x', mode: 'live', usesPkce: true,
    authorizeUrl: (state, challenge) => q('https://x.com/i/oauth2/authorize', { response_type: 'code', client_id: app.clientId, redirect_uri: redirect, scope: 'tweet.read tweet.write users.read offline.access', state, code_challenge: challenge, code_challenge_method: 'S256' }),
    async exchange(code, verifier) {
      const t = await token({ code, grant_type: 'authorization_code', client_id: app.clientId, redirect_uri: redirect, code_verifier: verifier });
      const me = (await (await call(http, q('https://api.x.com/2/users/me', { 'user.fields': 'profile_image_url,public_metrics,verified' }), { headers: bearer(t.access_token) }, 'X profile', L)).json()).data;
      return { tokens: { access: t.access_token, refresh: t.refresh_token ?? null, expiresIn: Number(t.expires_in ?? 7200), scopes: String(t.scope ?? '').split(' ').filter(Boolean) },
        identities: [{ externalId: me.id, handle: `@${me.username}`, displayName: me.name, accountType: me.verified ? 'verified' : 'standard', avatarUrl: me.profile_image_url ?? null, followers: me.public_metrics?.followers_count ?? null }] };
    },
    async refresh(rt) { const t = await token({ grant_type: 'refresh_token', refresh_token: rt, client_id: app.clientId }); return { access: t.access_token, refresh: t.refresh_token ?? rt, expiresIn: Number(t.expires_in ?? 7200), scopes: [] }; },
    async publish(ctx, input) {
      // A thread is a chain of replies. Posts already sent (kept in progress) are never sent again.
      const parts = input.thread.length ? input.thread : [input.text];
      const done = (ctx.progress.threadIds as string[] | undefined) ?? [];
      const ids = [...done];
      for (let i = done.length; i < parts.length; i++) {
        try {
          const r = await (await call(http, 'https://api.x.com/2/tweets', { method: 'POST', headers: { ...bearer(ctx.token), 'content-type': 'application/json' }, body: json({ text: parts[i], ...(ids.length ? { reply: { in_reply_to_tweet_id: ids[ids.length - 1] } } : {}) }) }, 'X post', L)).json();
          ids.push(r.data.id);
        } catch (e) {
          if (e instanceof PlatformError && ids.length) throw Object.assign(new PlatformError(`${e.message} ${ids.length} of ${parts.length} posts of the thread are live.`, e.status, e.kind === 'retry' ? 'retry' : 'fatal', e.retryAfterSec), { progress: { threadIds: ids } });
          throw e;
        }
      }
      return { state: 'published', externalId: ids[0]!, url: `https://x.com/${ctx.handle.replace(/^@/, '')}/status/${ids[0]}`, progress: { threadIds: ids }, note: input.media.length ? 'Media is not attached on X yet (it needs the media upload scope).' : undefined };
    },
    async health(ctx) { try { const me = (await (await call(http, q('https://api.x.com/2/users/me', { 'user.fields': 'public_metrics' }), { headers: bearer(ctx.token) }, 'X profile', L)).json()).data; return { ok: true, followers: me?.public_metrics?.followers_count ?? null }; } catch (e) { return { ok: false, error: (e as Error).message }; } },
    async revoke(ctx) { await call(http, 'https://api.x.com/2/oauth2/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: basic }, body: form({ token: ctx.token, token_type_hint: 'access_token', client_id: app.clientId }) }, 'X revoke', L); },
  };
}

/* ---------- TikTok ---------- */

function tiktok(cfg: SocialConfig, http: FetchLike, log: CallLog): Connector {
  const app = cfg.apps.tiktok!, redirect = `${cfg.apiUrl}/v1/qera/social/oauth/tiktok/callback`, API = 'https://open.tiktokapis.com/v2';
  const L = log('tiktok');
  const post = async (path: string, t: string, body: unknown, what: string) => {
    const r = await (await call(http, `${API}${path}`, { method: 'POST', headers: { ...bearer(t), 'content-type': 'application/json; charset=UTF-8' }, body: json(body) }, what, L)).json();
    if (r.error?.code && r.error.code !== 'ok') throw new PlatformError(`${what}: ${r.error.message || r.error.code}.`, null, /access_token|scope/.test(r.error.code) ? 'reauth' : /rate_limit|spam_risk_too_many/.test(r.error.code) ? 'retry' : 'fatal');
    return r.data;
  };
  return {
    platform: 'tiktok', mode: 'live', usesPkce: false,
    authorizeUrl: (state) => q('https://www.tiktok.com/v2/auth/authorize/', { client_key: app.clientId, response_type: 'code', scope: 'user.info.basic,video.publish', redirect_uri: redirect, state }),
    async exchange(code) {
      const t = await (await call(http, `${API}/oauth/token/`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_key: app.clientId, client_secret: app.clientSecret, code, grant_type: 'authorization_code', redirect_uri: redirect }) }, 'TikTok sign-in', L)).json();
      if (!t.access_token) throw new PlatformError(`TikTok sign-in: ${t.error_description ?? t.error ?? 'no token'}.`, null, 'fatal');
      const me = (await (await call(http, q(`${API}/user/info/`, { fields: 'open_id,display_name,avatar_url' }), { headers: bearer(t.access_token) }, 'TikTok profile', L)).json()).data?.user ?? {};
      return { tokens: { access: t.access_token, refresh: t.refresh_token, expiresIn: Number(t.expires_in ?? 86_400), refreshExpiresIn: Number(t.refresh_expires_in ?? 31_536_000), scopes: String(t.scope ?? '').split(',') },
        identities: [{ externalId: String(t.open_id ?? me.open_id), handle: me.display_name ?? '', displayName: me.display_name ?? 'TikTok account', accountType: 'creator', avatarUrl: me.avatar_url ?? null }] };
    },
    async refresh(rt) {
      const t = await (await call(http, `${API}/oauth/token/`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_key: app.clientId, client_secret: app.clientSecret, grant_type: 'refresh_token', refresh_token: rt }) }, 'TikTok token renewal', L)).json();
      return { access: t.access_token, refresh: t.refresh_token ?? rt, expiresIn: Number(t.expires_in ?? 86_400), refreshExpiresIn: Number(t.refresh_expires_in ?? 31_536_000), scopes: [] };
    },
    async publish(ctx, input) {
      // The creator's allowed privacy levels decide what we may ask for: public where allowed, otherwise private.
      const creator = await post('/post/publish/creator_info/query/', ctx.token, {}, 'TikTok creator info');
      const levels: string[] = creator?.privacy_level_options ?? ['SELF_ONLY'];
      const wanted = String(input.options.privacy ?? 'PUBLIC_TO_EVERYONE');
      const privacy = levels.includes(wanted) ? wanted : levels.includes('PUBLIC_TO_EVERYONE') ? 'PUBLIC_TO_EVERYONE' : levels[levels.length - 1] ?? 'SELF_ONLY';
      const note = privacy === 'SELF_ONLY' ? 'Posted privately: TikTok allows public posts once Quintara’s app has passed its audit (or the account allows only private posts).' : undefined;
      const video = input.media.find((m) => m.kind === 'video');
      const data = video
        ? await post('/post/publish/video/init/', ctx.token, { post_info: { title: input.text.slice(0, 2200), privacy_level: privacy, disable_comment: false, disable_duet: false, disable_stitch: false }, source_info: { source: 'PULL_FROM_URL', video_url: video.url } }, 'TikTok video')
        : await post('/post/publish/content/init/', ctx.token, { post_info: { title: input.title.slice(0, 90), description: input.text.slice(0, 4000), privacy_level: privacy }, source_info: { source: 'PULL_FROM_URL', photo_images: input.media.filter((m) => m.kind === 'image').slice(0, 35).map((m) => m.url), photo_cover_index: 0 }, post_mode: 'DIRECT_POST', media_type: 'PHOTO' }, 'TikTok photos');
      return { state: 'processing', processingId: String(data.publish_id), note, progress: { privacy } };
    },
    async check(ctx, id) {
      const s = await post('/post/publish/status/fetch/', ctx.token, { publish_id: id }, 'TikTok status');
      if (s.status === 'PUBLISH_COMPLETE') { const pid = s.publicaly_available_post_id?.[0] ?? s.publicly_available_post_id?.[0]; return { state: 'published', externalId: String(pid ?? id), url: pid ? `https://www.tiktok.com/@${ctx.handle}/video/${pid}` : null }; }
      if (s.status === 'FAILED') return { state: 'failed', error: `TikTok could not publish it (${s.fail_reason ?? 'no reason given'}).` };
      return { state: 'processing', processingId: id };
    },
    async health(ctx) { try { await call(http, q(`${API}/user/info/`, { fields: 'open_id' }), { headers: bearer(ctx.token) }, 'TikTok profile', L); return { ok: true }; } catch (e) { return { ok: false, error: (e as Error).message }; } },
    async revoke(ctx) { await call(http, `${API}/oauth/revoke/`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_key: app.clientId, client_secret: app.clientSecret, token: ctx.token }) }, 'TikTok revoke', L); },
  };
}

/* ---------- YouTube (YouTube Data API v3, Google OAuth 2.0) ---------- */

function youtube(cfg: SocialConfig, http: FetchLike, log: CallLog): Connector {
  const app = cfg.apps.youtube!, redirect = `${cfg.apiUrl}/v1/qera/social/oauth/youtube/callback`, API = 'https://www.googleapis.com/youtube/v3';
  const L = log('youtube');
  const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];
  const token = async (body: Record<string, string>, what: string) => (await call(http, 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_id: app.clientId, client_secret: app.clientSecret, ...body }) }, what, L)).json();
  const channel = async (t: string) => (await (await call(http, q(`${API}/channels`, { part: 'snippet,statistics', mine: 'true' }), { headers: bearer(t) }, 'YouTube channel', L)).json()).items?.[0];
  return {
    platform: 'youtube', mode: 'live', usesPkce: true,
    authorizeUrl: (state, challenge) => q('https://accounts.google.com/o/oauth2/v2/auth', { client_id: app.clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state, code_challenge: challenge, code_challenge_method: 'S256' }),
    async exchange(code, verifier) {
      const t = await token({ code, grant_type: 'authorization_code', redirect_uri: redirect, code_verifier: verifier }, 'YouTube sign-in');
      if (!t.access_token) throw new PlatformError(`YouTube sign-in: ${t.error_description ?? t.error ?? 'no token'}.`, null, 'fatal');
      const ch = await channel(t.access_token);
      if (!ch) throw new PlatformError('This Google account has no YouTube channel. Create one on YouTube, then connect again.', null, 'fatal');
      const subs = ch.statistics?.hiddenSubscriberCount ? null : Number(ch.statistics?.subscriberCount ?? 0);
      return { tokens: { access: t.access_token, refresh: t.refresh_token ?? null, expiresIn: Number(t.expires_in ?? 3600), scopes: String(t.scope ?? SCOPES.join(' ')).split(' ') },
        identities: [{ externalId: String(ch.id), handle: ch.snippet?.customUrl ?? '', displayName: ch.snippet?.title ?? 'YouTube channel', accountType: 'channel', avatarUrl: ch.snippet?.thumbnails?.default?.url ?? null, followers: subs }] };
    },
    async refresh(rt) {
      const t = await token({ grant_type: 'refresh_token', refresh_token: rt }, 'YouTube token renewal');
      return { access: t.access_token, refresh: rt, expiresIn: Number(t.expires_in ?? 3600), scopes: String(t.scope ?? '').split(' ') };
    },
    async publish(ctx, input) {
      const video = input.media.find((m) => m.kind === 'video');
      if (!video) throw new PlatformError('YouTube publishes video: add a video to this publication.', null, 'fatal');
      const short = input.format === 'short' || input.options.short === true;
      const firstLine = input.text.split('\n').find((l) => l.trim())?.trim() ?? '';
      let title = (input.title || firstLine || 'New video').replace(/[<>]/g, '').slice(0, short ? 90 : 100);
      if (short && !/#shorts/i.test(title)) title = `${title} #Shorts`.slice(0, 100);
      const privacy = ['public', 'unlisted', 'private'].includes(String(input.options.privacy)) ? String(input.options.privacy) : 'public';
      const bytes = await video.load();
      const meta = { snippet: { title, description: input.text.replace(/[<>]/g, '').slice(0, 5000), tags: (input.options.tags as string[] | undefined)?.slice(0, 15) ?? [], categoryId: String(input.options.categoryId ?? '22') },
        status: { privacyStatus: privacy, selfDeclaredMadeForKids: false } };
      // A resumable upload: the session first (its address in the Location header), then the file itself.
      const init = await call(http, q('https://www.googleapis.com/upload/youtube/v3/videos', { uploadType: 'resumable', part: 'snippet,status' }), {
        method: 'POST', headers: { ...bearer(ctx.token), 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': video.mime, 'x-upload-content-length': String(bytes.length) }, body: json(meta) }, 'YouTube upload', L);
      const session = init.headers.get('location');
      if (!session) throw new PlatformError('YouTube upload: no upload session was returned.', null, 'retry', 60);
      const done = await (await call(http, session, { method: 'PUT', headers: { 'content-type': video.mime }, body: new Uint8Array(bytes) }, 'YouTube upload', L)).json();
      if (!done?.id) throw new PlatformError('YouTube upload: the video was not accepted.', null, 'fatal');
      const note = done.status?.privacyStatus === 'private' && privacy !== 'private' ? 'Uploaded as private: YouTube makes uploads public once Quintara’s API project has passed its audit.' : undefined;
      // Recorded as processing with the video's id, so a later check confirms it once YouTube has processed it; never uploaded twice.
      return { state: 'processing', processingId: String(done.id), note, progress: { videoId: String(done.id), privacy } };
    },
    async check(ctx, id) {
      const v = (await (await call(http, q(`${API}/videos`, { part: 'status,processingDetails', id }), { headers: bearer(ctx.token) }, 'YouTube status', L)).json()).items?.[0];
      if (!v) return { state: 'failed', error: 'YouTube no longer has this video (it may have been removed).' };
      const up = v.status?.uploadStatus;
      if (up === 'processed') return { state: 'published', externalId: id, url: `https://www.youtube.com/watch?v=${id}` };
      if (up === 'failed' || up === 'rejected' || up === 'deleted') return { state: 'failed', error: `YouTube could not publish it (${v.status?.failureReason ?? v.status?.rejectionReason ?? up}).` };
      return { state: 'processing', processingId: id };
    },
    async health(ctx) { try { const ch = await channel(ctx.token); return ch ? { ok: true, followers: ch.statistics?.hiddenSubscriberCount ? null : Number(ch.statistics?.subscriberCount ?? 0) } : { ok: false, error: 'The YouTube channel is no longer available.' }; } catch (e) { return { ok: false, error: (e as Error).message }; } },
    async metrics(ctx, ids) {
      const posts: Record<string, Metrics> = {};
      for (let i = 0; i < ids.length; i += 50) {
        const items = (await (await call(http, q(`${API}/videos`, { part: 'statistics', id: ids.slice(i, i + 50).join(',') }), { headers: bearer(ctx.token) }, 'YouTube statistics', L)).json()).items ?? [];
        for (const v of items) posts[v.id] = { videoViews: Number(v.statistics?.viewCount ?? 0), likes: Number(v.statistics?.likeCount ?? 0), comments: Number(v.statistics?.commentCount ?? 0), impressions: null, reach: null, shares: null, saves: null, clicks: null };
      }
      const ch = await channel(ctx.token);
      return { account: { followers: ch?.statistics?.hiddenSubscriberCount ? null : Number(ch?.statistics?.subscriberCount ?? 0) }, posts };
    },
    async revoke(ctx) { await call(http, q('https://oauth2.googleapis.com/revoke', { token: ctx.token }), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' } }, 'YouTube revoke', L); },
  };
}

/* ---------- Pinterest ---------- */

function pinterest(cfg: SocialConfig, http: FetchLike, log: CallLog): Connector {
  const app = cfg.apps.pinterest!, redirect = `${cfg.apiUrl}/v1/qera/social/oauth/pinterest/callback`, API = `${(cfg.pinterestBase ?? 'https://api.pinterest.com').replace(/\/$/, '')}/v5`;
  const L = log('pinterest');
  const basic = `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64')}`;
  const tok = async (body: Record<string, string>) => (await call(http, 'https://api.pinterest.com/v5/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: basic }, body: form(body) }, 'Pinterest sign-in', L)).json();
  const get = async (path: string, t: string, what: string) => (await call(http, `${API}${path}`, { headers: bearer(t) }, what, L)).json();
  const postJ = async (path: string, t: string, body: unknown, what: string) => (await call(http, `${API}${path}`, { method: 'POST', headers: { ...bearer(t), 'content-type': 'application/json' }, body: json(body) }, what, L)).json();
  return {
    platform: 'pinterest', mode: 'live', usesPkce: false,
    authorizeUrl: (state) => q('https://www.pinterest.com/oauth/', { client_id: app.clientId, redirect_uri: redirect, response_type: 'code', scope: 'user_accounts:read,boards:read,pins:read,boards:write,pins:write', state }),
    async exchange(code) {
      const t = await tok({ grant_type: 'authorization_code', code, redirect_uri: redirect });
      const me = await get('/user_account', t.access_token, 'Pinterest profile');
      return { tokens: { access: t.access_token, refresh: t.refresh_token ?? null, expiresIn: Number(t.expires_in ?? 2_592_000), refreshExpiresIn: Number(t.refresh_token_expires_in ?? 31_536_000), scopes: String(t.scope ?? '').split(/[ ,]/).filter(Boolean) },
        identities: [{ externalId: String(me.username), handle: `@${me.username}`, displayName: me.business_name || me.username, accountType: String(me.account_type ?? '').toLowerCase(), avatarUrl: me.profile_image ?? null, followers: me.follower_count ?? null }] };
    },
    async refresh(rt) { const t = await tok({ grant_type: 'refresh_token', refresh_token: rt }); return { access: t.access_token, refresh: t.refresh_token ?? rt, expiresIn: Number(t.expires_in ?? 2_592_000), scopes: [] }; },
    async publish(ctx, input) {
      const image = input.media.find((m) => m.kind === 'image');
      if (!image) throw new PlatformError('A pin needs an image.', null, 'fatal');
      const boardId = String(input.options.boardId ?? ctx.meta.defaultBoardId ?? '');
      if (!boardId) throw new PlatformError('Choose a Pinterest board for this pin.', null, 'fatal');
      const r = await postJ('/pins', ctx.token, { board_id: boardId, title: input.title.slice(0, 100), description: input.text.slice(0, 500), ...(input.link ? { link: input.link } : {}), media_source: { source_type: 'image_url', url: image.url } }, 'Pinterest pin');
      return { state: 'published', externalId: String(r.id), url: `https://www.pinterest.com/pin/${r.id}/` };
    },
    async health(ctx) { try { const me = await get('/user_account', ctx.token, 'Pinterest profile'); return { ok: true, followers: me.follower_count ?? null }; } catch (e) { return { ok: false, error: (e as Error).message }; } },
    async pins(ctx, limit) {
      const boards = new Map<string, string>();
      let bookmark: string | undefined;
      do {
        const b = await get(`/boards?page_size=100${bookmark ? `&bookmark=${bookmark}` : ''}`, ctx.token, 'Pinterest boards');
        for (const x of b.items ?? []) boards.set(x.id, x.name);
        bookmark = b.bookmark ?? undefined;
      } while (bookmark && boards.size < 250);
      const out: PinSignal[] = [];
      bookmark = undefined;
      do {
        const p = await get(`/pins?page_size=100${bookmark ? `&bookmark=${bookmark}` : ''}`, ctx.token, 'Pinterest pins');
        for (const x of p.items ?? []) out.push({
          id: String(x.id), title: x.title ?? '', description: x.description ?? x.alt_text ?? '', board: boards.get(x.board_id) ?? '', link: x.link ?? null,
          imageUrl: x.media?.images?.['600x']?.url ?? x.media?.images?.['400x300']?.url ?? x.media?.images?.originals?.url ?? null, dominantColor: x.dominant_color ?? null, createdAt: x.created_at ?? null,
        });
        bookmark = p.bookmark ?? undefined;
      } while (bookmark && out.length < limit);
      return out.slice(0, limit);
    },
    async createBoard(ctx, name, description, pinIds) {
      const b = await postJ('/boards', ctx.token, { name: name.slice(0, 180), description: description.slice(0, 500), privacy: 'SECRET' }, 'Pinterest board');
      let saved = 0;
      for (const id of pinIds) { try { await postJ(`/pins/${id}/save`, ctx.token, { board_id: b.id }, 'Pinterest save pin'); saved++; } catch { /* a pin that cannot be saved is skipped */ } }
      return { id: String(b.id), url: `https://www.pinterest.com/${ctx.handle.replace(/^@/, '')}/`, saved };
    },
  };
}

/* ---------- Sandbox ---------- */

const SAMPLE_PINS = (web: string): PinSignal[] => [
  ['Garden wedding reception under the oaks', 'Long tables, linen and candlelight, organic greenery', 'Wedding ideas', '#9CAF88', 'winelands'],
  ['Blush peony arch', 'Romantic floral ceremony arch, soft and dreamy', 'Wedding ideas', '#E8BEBA', 'candle'],
  ['Minimal tablescape', 'Matte flatware, single-stem arrangements, clean and modern', 'Entertaining', '#F5F0E6', 'dinner2'],
  ['Golden hour terrace', 'Champagne on the terrace at sunset, elegant evening', 'Events', '#E7D3A6', 'villa'],
  ['Emerald velvet lounge', 'Classic luxury, velvet and crystal, moody candle glow', 'Interiors', '#183C32', 'lounge'],
  ['Coastal dinner by the sea', 'Airy, white and blue coastal tablescape', 'Entertaining', '#8CA5BE', 'yacht'],
  ['Terracotta and linen', 'Earthy boho styling, rattan, dried grasses', 'Home', '#C46A4C', 'throw'],
  ['Candlelit long table', 'Dark, dramatic, taper candles and burgundy blooms', 'Events', '#6E1E2D', 'dinner3'],
].map(([title, description, board, color, photo], i) => ({ id: `sandbox-pin-${i + 1}`, title: title!, description: description!, board: board!, dominantColor: color!, imageUrl: `${web}/photos/${photo}.webp`, link: null, createdAt: null }));

/** A stand-in for testing: it never contacts a platform, and everything it does is labelled as simulated. */
export function sandboxConnector(platform: StudioPlatform, cfg: Pick<SocialConfig, 'webUrl' | 'apiUrl'>): Connector {
  return {
    platform, mode: 'sandbox', usesPkce: false,
    authorizeUrl: (state) => `${cfg.apiUrl}/v1/qera/social/oauth/${platform}/callback?sandbox=1&code=sandbox&state=${encodeURIComponent(state)}`,
    async exchange() {
      return { tokens: { access: `sandbox-${randomBytes(6).toString('hex')}`, refresh: null, expiresIn: 30 * 86_400, scopes: ['sandbox'] },
        identities: [{ externalId: `sandbox-${platform}`, handle: `@sandbox_${platform}`, displayName: `Sandbox · ${platform}`, accountType: 'sandbox', followers: 1200 }] };
    },
    async publish(_ctx, input) {
      if (/\[sandbox:fail\]/i.test(input.text)) throw new PlatformError('Sandbox: a simulated platform refusal.', 400, 'fatal');
      if (/\[sandbox:retry\]/i.test(input.text)) throw new PlatformError('Sandbox: a simulated outage.', 503, 'retry', 1);
      const id = `sandbox_${randomBytes(6).toString('hex')}`;
      if (platform === 'youtube' && !input.media.some((m) => m.kind === 'video')) throw new PlatformError('YouTube publishes video: add a video to this publication.', null, 'fatal');
      if (platform === 'tiktok' || platform === 'youtube' || (platform === 'instagram' && input.media.some((m) => m.kind === 'video'))) return { state: 'processing', processingId: id, note: 'Sandbox: simulated, not published.' };
      return { state: 'published', externalId: id, url: null, note: 'Sandbox: simulated, not published.' };
    },
    async check(_ctx, id) { return { state: 'published', externalId: id, url: null, note: 'Sandbox: simulated, not published.' }; },
    async health() { return { ok: true, followers: 1200 }; },
    async metrics(_ctx, ids) {
      const posts: Record<string, Metrics> = {};
      for (const id of ids) { const h = [...id].reduce((s, c) => s + c.charCodeAt(0), 0); posts[id] = { impressions: 800 + (h % 900), reach: 600 + (h % 700), likes: 30 + (h % 60), comments: 2 + (h % 9), shares: 1 + (h % 6), saves: h % 12, clicks: h % 25, videoViews: platform === 'tiktok' || platform === 'youtube' ? 1500 + (h % 2000) : null }; }
      return { account: { followers: 1200 }, posts };
    },
    async pins() { return SAMPLE_PINS(cfg.webUrl); },
    async createBoard(_ctx, _name, _d, pinIds) { return { id: `sandbox_board_${randomBytes(4).toString('hex')}`, url: null, saved: pinIds.length }; },
  };
}

/* ---------- The register ---------- */

type CallLog = (platform: StudioPlatform) => (ok: boolean, status: number) => void;
const BUILDERS: Record<StudioPlatform, (cfg: SocialConfig, http: FetchLike, log: CallLog) => Connector> = { instagram, facebook, linkedin, x, tiktok, youtube, pinterest };

export function liveConnector(platform: StudioPlatform, cfg: SocialConfig, log: CallLog = () => () => {}): Connector | null {
  if (!cfg.apps[platform]?.clientId || !cfg.apps[platform]?.clientSecret) return null;
  const http: FetchLike = cfg.fetch ?? (async (url, init) => { const r = await fetch(url, init as RequestInit); return { status: r.status, headers: r.headers, json: () => r.json(), text: () => r.text() }; });
  return BUILDERS[platform](cfg, http, log);
}

/** Social configuration from the environment; the token key falls back to CALENDAR_SECRET, as Google's does. */
export function socialConfigFromEnv(env: Record<string, string | undefined>): SocialConfig | null {
  const tokenKey = env.SOCIAL_TOKEN_KEY && env.SOCIAL_TOKEN_KEY.length >= 32 ? env.SOCIAL_TOKEN_KEY : env.CALENDAR_SECRET && env.CALENDAR_SECRET.length >= 32 ? env.CALENDAR_SECRET : env.NODE_ENV === 'production' ? '' : 'development-only-social-token-key-do-not-use';
  if (!tokenKey) return null;
  const pair = (id?: string, secret?: string) => (id && secret ? { clientId: id, clientSecret: secret } : undefined);
  return {
    tokenKey, apiUrl: (env.API_URL ?? 'http://localhost:4000').replace(/\/$/, ''), webUrl: (env.WEB_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
    apps: {
      instagram: pair(env.INSTAGRAM_APP_ID, env.INSTAGRAM_APP_SECRET), facebook: pair(env.META_APP_ID, env.META_APP_SECRET), linkedin: pair(env.LINKEDIN_CLIENT_ID, env.LINKEDIN_CLIENT_SECRET),
      x: pair(env.X_CLIENT_ID, env.X_CLIENT_SECRET), tiktok: pair(env.TIKTOK_CLIENT_KEY, env.TIKTOK_CLIENT_SECRET), youtube: pair(env.YOUTUBE_CLIENT_ID ?? env.GOOGLE_CLIENT_ID, env.YOUTUBE_CLIENT_SECRET ?? env.GOOGLE_CLIENT_SECRET), pinterest: pair(env.PINTEREST_APP_ID, env.PINTEREST_APP_SECRET),
    },
    versions: { graph: env.META_GRAPH_VERSION || undefined, linkedin: env.LINKEDIN_VERSION || undefined },
    pinterestBase: env.PINTEREST_API_BASE || undefined,
  };
}
