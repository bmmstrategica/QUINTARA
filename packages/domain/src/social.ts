/**
 * QÉRA Social Studio: the rules of social publishing, shared by the API, the web app, the mobile app and the console.
 *
 * Pure functions only (no network, no database):
 *  - the platform register: what each platform's official API can publish, its limits, and what access it needs;
 *  - adapting one central publication to each platform (length, threads, hashtags, calls to action, format);
 *  - reading an instruction ("Prepare my LinkedIn content for the next two weeks") into a publishing plan;
 *  - a content planner built on a brand's pillars, objectives and voice, with recommended times;
 *  - the sensitive-content check that keeps some posts waiting for a person even in autonomous mode;
 *  - autonomy levels and plan entitlements.
 *
 * Nothing here claims anything was published: only a platform's own confirmation, recorded by the API, does that.
 */

/* ---------- Platforms ---------- */

export const STUDIO_PLATFORMS = ['instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'facebook', 'pinterest'] as const;
export type StudioPlatform = (typeof STUDIO_PLATFORMS)[number];

export type SocialFormat = 'post' | 'carousel' | 'reel' | 'story' | 'video' | 'photo' | 'thread' | 'article' | 'pin' | 'short';

export interface PlatformSpec {
  key: StudioPlatform;
  label: string;
  /** Characters per post (per item of a thread on X). */
  maxChars: number;
  /** A comfortable length the copy aims for. */
  idealChars: number;
  hashtags: { min: number; max: number; ideal: number };
  formats: SocialFormat[];
  /** What a post must carry: TikTok publishes video (or photos), Instagram an image or video. */
  needsMedia: 'none' | 'image_or_video' | 'video_or_photos' | 'image' | 'video';
  threads: boolean;
  /** Links in the text are clickable. */
  clickableLinks: boolean;
  audience: string;
  voice: string;
  /** The official API, its scopes, and what Quintara needs before it works for everyone. */
  api: { name: string; scopes: string[]; access: string; limits: string; docs: string };
  /** Typical best hours (local time) by weekday 1 (Mon) to 7 (Sun); an estimate until the account's own data exists. */
  bestHours: Record<number, number[]>;
}

const weekdays = (hours: number[], weekend: number[]) => ({ 1: hours, 2: hours, 3: hours, 4: hours, 5: hours, 6: weekend, 7: weekend });

export const PLATFORM_SPECS: Record<StudioPlatform, PlatformSpec> = {
  instagram: {
    key: 'instagram', label: 'Instagram', maxChars: 2200, idealChars: 600, hashtags: { min: 3, max: 30, ideal: 8 }, formats: ['post', 'carousel', 'reel', 'story'],
    needsMedia: 'image_or_video', threads: false, clickableLinks: false, audience: 'Visual, lifestyle-led and aspirational', voice: 'Evocative, warm, image-first; the first line must stop the scroll',
    api: { name: 'Instagram API with Instagram Login (Content Publishing)', scopes: ['instagram_business_basic', 'instagram_business_content_publish', 'instagram_business_manage_insights'],
      access: 'Professional (Business or Creator) accounts only. Meta App Review with Advanced Access and Business Verification before any account outside the developer team can connect.',
      limits: 'Media must be at a public URL Meta can fetch. A rolling cap of published posts per 24 hours, read from content_publishing_limit (carousels count once).', docs: 'https://developers.facebook.com/docs/instagram-platform/content-publishing/' },
    bestHours: weekdays([7, 12, 19], [10, 19]),
  },
  tiktok: {
    key: 'tiktok', label: 'TikTok', maxChars: 2200, idealChars: 150, hashtags: { min: 2, max: 8, ideal: 4 }, formats: ['video', 'photo'],
    needsMedia: 'video_or_photos', threads: false, clickableLinks: false, audience: 'Short-form, entertaining and authentic', voice: 'Direct, human and quick; a hook in the first words',
    api: { name: 'TikTok Content Posting API (Direct Post)', scopes: ['user.info.basic', 'video.publish'],
      access: 'App review for video.publish, then the Content Posting API audit. Until audited, posts are private (SELF_ONLY), the posting account must be private, and only a handful of users may post each day.',
      limits: 'Video by URL from a verified domain, or by upload. The creator’s allowed privacy levels are read before each post. Publication is confirmed by the status endpoint.', docs: 'https://developers.tiktok.com/doc/content-posting-api-get-started' },
    bestHours: weekdays([12, 18, 21], [11, 20]),
  },
  youtube: {
    key: 'youtube', label: 'YouTube', maxChars: 5000, idealChars: 900, hashtags: { min: 0, max: 15, ideal: 3 }, formats: ['video', 'short'],
    needsMedia: 'video', threads: false, clickableLinks: true, audience: 'Search-led and long-lived: people looking to learn, decide or be inspired', voice: 'A clear, searchable title; a description that tells viewers what they will get in the first two lines',
    api: { name: 'YouTube Data API v3 (videos.insert, resumable upload), Google OAuth 2.0', scopes: ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'],
      access: 'A Google Cloud project with the YouTube Data API enabled and an OAuth consent screen; Google verification of the sensitive upload scope before people outside the test users can connect. Until the project passes YouTube’s API compliance audit, uploaded videos are locked to private.',
      limits: 'Each upload costs 1,600 of the default 10,000 daily quota units, so about six uploads a day across all members until more quota is granted. Video only; titles up to 100 characters, descriptions up to 5,000. Published once YouTube has processed the video.', docs: 'https://developers.google.com/youtube/v3/guides/uploading_a_video' },
    bestHours: weekdays([12, 17, 20], [10, 16]),
  },
  linkedin: {
    key: 'linkedin', label: 'LinkedIn', maxChars: 3000, idealChars: 1300, hashtags: { min: 0, max: 5, ideal: 3 }, formats: ['post', 'article'],
    needsMedia: 'none', threads: false, clickableLinks: true, audience: 'Professional: leaders, peers, investors and talent', voice: 'Considered, insightful and credible; short paragraphs, a clear point of view',
    api: { name: 'LinkedIn Posts API (Share on LinkedIn; Community Management API for Pages)', scopes: ['openid', 'profile', 'w_member_social'],
      access: 'Personal profiles: the self-serve “Share on LinkedIn” product. Company Pages: the Community Management API (application and review) with w_organization_social.',
      limits: 'Versioned REST API (LinkedIn-Version header). Access tokens last about 60 days; reconnecting is needed after that unless refresh tokens are granted.', docs: 'https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api' },
    bestHours: { 1: [8, 12], 2: [8, 10, 12], 3: [8, 10, 12], 4: [8, 10, 17], 5: [8, 11], 6: [10], 7: [18] },
  },
  x: {
    key: 'x', label: 'X', maxChars: 280, idealChars: 240, hashtags: { min: 0, max: 2, ideal: 1 }, formats: ['post', 'thread'],
    needsMedia: 'none', threads: true, clickableLinks: true, audience: 'Fast, conversational and news-led', voice: 'Concise and sharp; one idea per post',
    api: { name: 'X API v2 (POST /2/tweets), OAuth 2.0 with PKCE', scopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'],
      access: 'A developer account and an app in the X Developer Console. Writing is billed per use (pay-per-usage credits).',
      limits: 'Usage is billed and capped per app; threads are replies to the first post. Media needs the media upload endpoint and its scope.', docs: 'https://docs.x.com/x-api/introduction' },
    bestHours: weekdays([8, 12, 17], [10, 18]),
  },
  facebook: {
    key: 'facebook', label: 'Facebook', maxChars: 63206, idealChars: 400, hashtags: { min: 0, max: 3, ideal: 1 }, formats: ['post', 'photo', 'video'],
    needsMedia: 'none', threads: false, clickableLinks: true, audience: 'Community, events and announcements', voice: 'Friendly, community-minded and clear',
    api: { name: 'Facebook Pages API (POST /{page-id}/feed and /photos)', scopes: ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement', 'read_insights'],
      access: 'Facebook Pages only (not personal profiles). The person connecting must be able to create content on the Page. App Review, Advanced Access and Business Verification for public use.',
      limits: 'Posts are published as the Page with a Page access token.', docs: 'https://developers.facebook.com/docs/pages-api/posts' },
    bestHours: weekdays([9, 13, 19], [11, 19]),
  },
  pinterest: {
    key: 'pinterest', label: 'Pinterest', maxChars: 500, idealChars: 220, hashtags: { min: 0, max: 5, ideal: 3 }, formats: ['pin'],
    needsMedia: 'image', threads: false, clickableLinks: true, audience: 'Planners and dreamers: inspiration, ideas and events', voice: 'Descriptive, searchable and inspiring; keywords over hashtags',
    api: { name: 'Pinterest API v5 (boards, pins, save pin)', scopes: ['user_accounts:read', 'boards:read', 'pins:read', 'boards:write', 'pins:write'],
      access: 'A Pinterest developer app. Trial access first: boards and pins created then are sandbox items visible only to their owner. Standard access (Pinterest review) is needed before QÉRA can create public boards and pins for everyone. Reading personal (non-business) accounts may be restricted for newer apps.',
      limits: 'A pin needs an image and a board. Titles up to 100 characters, descriptions up to 500. Rate limits per app and per user.', docs: 'https://developers.pinterest.com/docs/getting-started/' },
    bestHours: weekdays([14, 20, 21], [11, 20]),
  },
};
export const platformLabel = (p: StudioPlatform) => PLATFORM_SPECS[p].label;

/* ---------- Autonomy, statuses and entitlements ---------- */

export const AUTONOMY_LEVELS = {
  1: { label: 'Assisted', line: 'QÉRA prepares; you approve and press Publish for every post.' },
  2: { label: 'Scheduled execution', line: 'You approve posts or a whole calendar; QÉRA publishes them at the set times.' },
  3: { label: 'Autonomous management', line: 'QÉRA prepares, schedules and publishes within the guidelines, categories, accounts and limits you authorise.' },
} as const;
export type AutonomyLevel = keyof typeof AUTONOMY_LEVELS;

export interface AutonomyScope {
  /** Content pillars QÉRA may publish on its own. Empty: none. */
  pillars: string[];
  /** Accounts (ids) QÉRA may publish to on its own. */
  accounts: string[];
  maxPerDay: number;
  maxPerWeek: number;
  /** Until when this authorisation holds (ISO date), or null for until revoked. */
  until: string | null;
}
export const DEFAULT_AUTONOMY_SCOPE: AutonomyScope = { pillars: [], accounts: [], maxPerDay: 1, maxPerWeek: 5, until: null };

export const POST_STATUSES = ['draft', 'pending_approval', 'approved', 'scheduled', 'publishing', 'partially_published', 'published', 'failed', 'cancelled'] as const;
export type PostStatus = (typeof POST_STATUSES)[number];
export const VARIANT_STATUSES = ['draft', 'pending_approval', 'awaiting_user', 'scheduled', 'publishing', 'processing', 'published', 'failed', 'needs_action', 'cancelled', 'held'] as const;
export type VariantStatus = (typeof VARIANT_STATUSES)[number];
export const VARIANT_STATUS_LABEL: Record<VariantStatus, string> = {
  draft: 'Draft', pending_approval: 'Awaiting approval', awaiting_user: 'Ready for you to publish', scheduled: 'Scheduled', publishing: 'Publishing',
  processing: 'Waiting for the platform to confirm', published: 'Published', failed: 'Failed', needs_action: 'Needs your attention', cancelled: 'Cancelled', held: 'Held (publishing paused)',
};

export interface SocialLimits {
  accounts: number; brands: number; monthlyPosts: number; aiGenerations: number; storageMb: number;
  advancedAnalytics: boolean; autonomous: boolean; team: boolean;
}
/** Starting entitlements per QÉRA plan. Management sets the final limits and any prices in the Admin Console. */
export const DEFAULT_SOCIAL_LIMITS: Record<'essential' | 'plus' | 'elite' | 'enterprise', SocialLimits> = {
  essential: { accounts: 2, brands: 1, monthlyPosts: 20, aiGenerations: 30, storageMb: 250, advancedAnalytics: false, autonomous: false, team: false },
  plus: { accounts: 5, brands: 2, monthlyPosts: 120, aiGenerations: 300, storageMb: 2_000, advancedAnalytics: true, autonomous: false, team: false },
  elite: { accounts: 12, brands: 5, monthlyPosts: 500, aiGenerations: 1_500, storageMb: 10_000, advancedAnalytics: true, autonomous: true, team: true },
  enterprise: { accounts: 40, brands: 20, monthlyPosts: 3_000, aiGenerations: 10_000, storageMb: 50_000, advancedAnalytics: true, autonomous: true, team: true },
};

/* ---------- Brands ---------- */

export interface BrandProfile {
  id: string; name: string; kind: 'personal' | 'corporate';
  identity: string; tone: string; audience: string; industry: string; positioning: string; objectives: string[];
  frequencyPerWeek: number; pillars: string[]; hashtags: string[]; terminology: string[]; avoid: string[];
  cta: string; timezone: string;
}

/* ---------- Sensitive content ---------- */

const SENSITIVE: [string, RegExp][] = [
  ['Politics or elections', /\b(election|vote|voting|political|politic(s|ian)|government|minister|parliament|ANC|DA\b|EFF|referendum|protest)\b/i],
  ['Financial promises or investment advice', /\b(guarantee[ds]?|returns? of \d|invest(ment)? opportunit|crypto|bitcoin|get rich|risk[- ]free|double your)\b/i],
  ['Health or medical claims', /\b(cure[sd]?|treat(s|ment) (for|of)|clinically|medical advice|diagnos|weight loss|covid|vaccine)\b/i],
  ['Legal matters, disputes or litigation', /\b(lawsuit|litigation|court case|sued|legal action|allegation|settlement)\b/i],
  ['Crisis, tragedy or safety incidents', /\b(died|death|tragedy|accident|crisis|emergency|shooting|attack|disaster|condolence)\b/i],
  ['Pricing, discounts or offers', /\b(\d+% off|discount|promo code|free (gift|trial)|offer ends|limited time|R ?\d[\d ,.]*)\b/i],
  ['Named people or competitors', /@\w{2,}/],
  ['Strong language', /\b(damn|hell|shit|fuck|crap|bastard)\b/i],
];
/** Reasons a post should wait for a person, even when QÉRA may publish on its own. */
export function sensitiveReasons(text: string): string[] {
  return SENSITIVE.filter(([, re]) => re.test(text)).map(([label]) => label);
}

/* ---------- Adapting a publication to a platform ---------- */

export interface AdaptInput { text: string; link?: string | null; mediaKinds?: ('image' | 'video')[]; brand?: Partial<BrandProfile> | null; pillar?: string | null; cta?: string | null }
export interface Adapted {
  platform: StudioPlatform; format: SocialFormat; text: string; thread: string[]; hashtags: string[]; chars: number;
  warnings: string[]; ready: boolean;
}

const STOP = new Set('a an the and or but of to in on for with at by from is are was were be been this that these those our your my we you it its as into about over after before more most very just also than then there their they them his her he she i me us will can could would should may might must not no yes do does did have has had what when where who why how all any each few other some such only own same so too out up down off again further once here new one two three'.split(' '));
const words = (s: string) => s.toLowerCase().replace(/https?:\/\/\S+/g, ' ').match(/[a-zà-ÿ][a-zà-ÿ'-]{2,}/g) ?? [];
const tagOf = (w: string) => `#${w.replace(/[^a-zà-ÿ0-9]/gi, '').replace(/^./, (c) => c.toUpperCase())}`;
const titleCaseTag = (phrase: string) => `#${phrase.split(/\s+/).filter(Boolean).map((w) => w.replace(/[^a-zà-ÿ0-9]/gi, '')).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')}`;

/** Hashtags for a text: the brand's approved ones first, then the strongest keywords. */
export function suggestHashtags(text: string, platform: StudioPlatform, brand?: Partial<BrandProfile> | null, existing: string[] = []): string[] {
  const spec = PLATFORM_SPECS[platform];
  const already = new Set([...existing, ...(text.match(/#[\wÀ-ÿ]+/g) ?? [])].map((h) => h.toLowerCase()));
  const out: string[] = [];
  const push = (t: string) => { if (t.length > 2 && !already.has(t.toLowerCase()) && out.length < spec.hashtags.ideal) { out.push(t); already.add(t.toLowerCase()); } };
  for (const h of brand?.hashtags ?? []) push(h.startsWith('#') ? h : `#${h}`);
  const counts = new Map<string, number>();
  for (const w of words(text)) if (!STOP.has(w) && !(brand?.avoid ?? []).some((a) => a.toLowerCase() === w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).map(([w]) => w);
  for (const w of ranked) push(tagOf(w));
  if (brand?.industry) push(titleCaseTag(brand.industry));
  return out.slice(0, spec.hashtags.max);
}

/** Splits text into posts of at most `max` characters at sentence, then word, boundaries, numbered 1/n. */
export function splitThread(text: string, max = 280): string[] {
  const clean = text.replace(/\s+\n/g, '\n').trim();
  if (clean.length <= max) return [clean];
  const sentences = clean.match(/[^.!?\n]+[.!?]*\s*|\n+/g) ?? [clean];
  const room = max - 6; // space for " 10/12"
  const parts: string[] = [];
  let cur = '';
  const flush = () => { if (cur.trim()) parts.push(cur.trim()); cur = ''; };
  for (const s of sentences) {
    if ((cur + s).length <= room) { cur += s; continue; }
    flush();
    if (s.length <= room) { cur = s; continue; }
    for (const w of s.split(/\s+/)) { if ((cur + ' ' + w).trim().length > room) flush(); cur = `${cur} ${w}`.trim(); }
  }
  flush();
  return parts.length > 1 ? parts.map((p, i) => `${p} ${i + 1}/${parts.length}`) : parts;
}

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);
const firstSentence = (s: string) => (s.match(/^[^.!?\n]+[.!?]?/)?.[0] ?? s).trim();

/**
 * One central publication, adapted for a platform: within its length, with its hashtags and call to action, in the
 * format its API accepts. Warnings say what still stands between the post and publication (a video for TikTok, say).
 */
export function adaptForPlatform(platform: StudioPlatform, input: AdaptInput): Adapted {
  const spec = PLATFORM_SPECS[platform];
  const brand = input.brand ?? null;
  const media = input.mediaKinds ?? [];
  const warnings: string[] = [];
  let body = input.text.trim().replace(/\n{3,}/g, '\n\n');
  // Terminology: the brand's preferred words, and none of those it avoids.
  for (const t of brand?.terminology ?? []) { const [from, to] = t.split(/\s*(?:=>|→|->)\s*/); if (from && to) body = body.replace(new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), to); }
  for (const a of brand?.avoid ?? []) if (a && new RegExp(`\\b${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(body)) warnings.push(`Uses “${a}”, which ${brand?.name ?? 'the brand'} avoids.`);
  const cta = input.cta ?? brand?.cta ?? '';
  const link = input.link ?? null;
  let format: SocialFormat = 'post';
  let text = body, thread: string[] = [];
  const tags = suggestHashtags(body, platform, brand);
  const tagLine = tags.join(' ');

  switch (platform) {
    case 'x': {
      const core = `${body}${link ? ` ${link}` : ''}`;
      const withTag = tags.length ? `${core} ${tags[0]}` : core;
      if (withTag.length <= spec.maxChars) { text = withTag; } else { thread = splitThread(`${body}${cta ? ` ${cta}` : ''}${link ? ` ${link}` : ''}`, spec.maxChars); text = thread[0]!; format = 'thread'; }
      break;
    }
    case 'linkedin': {
      const paras = body.split(/\n+/).map((p) => p.trim()).filter(Boolean);
      text = [...paras, cta, link ?? '', tags.slice(0, spec.hashtags.ideal).join(' ')].filter(Boolean).join('\n\n');
      if (body.length > 1800) format = 'article';
      break;
    }
    case 'instagram': {
      format = media.length > 1 ? 'carousel' : media[0] === 'video' ? 'reel' : 'post';
      const hook = firstSentence(body);
      const rest = body.slice(hook.length).trim();
      text = [hook, rest, cta ? `${cta}${link ? ' Link in bio.' : ''}` : link ? 'Link in bio.' : '', '·', tagLine].filter(Boolean).join('\n\n');
      if (!media.length) warnings.push('Instagram needs an image or a video. Add one from the library.');
      break;
    }
    case 'tiktok': {
      format = media.includes('video') ? 'video' : 'photo';
      text = [clip(firstSentence(body), 140), cta, tagLine].filter(Boolean).join(' ');
      if (!media.length) warnings.push('TikTok publishes video (or photos). Add a video from the library.');
      break;
    }
    case 'youtube': {
      format = 'video';
      // The description: what the viewer gets first, then the detail, the link and a few hashtags (YouTube shows three above the title).
      text = [body, cta, link ?? '', tags.slice(0, spec.hashtags.ideal).join(' ')].filter(Boolean).join('\n\n');
      if (!media.includes('video')) warnings.push('YouTube publishes video. Add a video from the library.');
      break;
    }
    case 'pinterest': {
      format = 'pin';
      text = [clip(body, 440), cta].filter(Boolean).join(' ');
      if (!media.includes('image')) warnings.push('Pinterest needs an image for a pin. Add one from the library.');
      break;
    }
    case 'facebook': {
      format = media.includes('video') ? 'video' : media.length ? 'photo' : 'post';
      text = [body, cta, link ?? '', tags.slice(0, spec.hashtags.ideal).join(' ')].filter(Boolean).join('\n\n');
      break;
    }
  }
  if (text.length > spec.maxChars) { text = clip(text, spec.maxChars); warnings.push(`Shortened to ${spec.maxChars} characters for ${spec.label}.`); }
  if (!spec.clickableLinks && link) warnings.push(`Links are not clickable in ${spec.label} captions; the link points to your bio.`);
  const ready = !warnings.some((w) => /needs an|needs a |publishes video/.test(w));
  return { platform, format, text, thread, hashtags: tags, chars: text.length, warnings, ready };
}

/* ---------- Reading an instruction ---------- */

export interface SocialIntent {
  kind: 'single' | 'series' | 'campaign' | 'strategy' | 'publish_now';
  platforms: StudioPlatform[] | 'all';
  topic: string;
  /** A first publishing date and time (local), if one was said. */
  date: string | null; time: string | null;
  /** How many posts in all, and how often. */
  count: number;
  perWeek: number | null;
  days: number;
}

const PLATFORM_WORDS: [StudioPlatform, RegExp][] = [
  ['linkedin', /\blinked ?in\b/i], ['instagram', /\b(instagram|insta|ig|reels?)\b/i], ['tiktok', /\btik ?tok\b/i], ['youtube', /\b(you ?tube|yt|shorts?)\b/i],
  ['x', /\b(twitter|tweets?|x\.com|on x|my x|x posts?|x threads?)\b/i], ['facebook', /\b(facebook|fb)\b/i], ['pinterest', /\b(pinterest|pins?)\b/i],
];
const NUM: Record<string, number> = { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fourteen: 14, twenty: 20, thirty: 30 };
const n = (s: string | undefined) => (s ? (Number(s) || NUM[s.toLowerCase()] || 0) : 0);
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, k: number) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return iso(d); };

/** Reads what someone asked QÉRA to do with their social media. `today` is the local date. */
export function parseSocialInstruction(text: string, today: string): SocialIntent {
  const t = text.toLowerCase();
  const found = PLATFORM_WORDS.filter(([, re]) => re.test(text)).map(([p]) => p);
  const platforms: SocialIntent['platforms'] = /\b(all|every|each) (of )?(my )?(connected )?(social|platforms|channels|accounts)\b|\bacross (all|every)|\beverywhere\b/.test(t) || (!found.length && /\b(social|campaign|strategy)\b/.test(t)) ? 'all' : found.length ? found : 'all';
  // When.
  let date: string | null = null, time: string | null = null;
  const tm = t.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/) ?? t.match(/\bat\s+(\d{1,2}):(\d{2})\b/);
  if (tm) { let h = Number(tm[1]); const m = Number(tm[2] ?? 0); if (tm[3] === 'pm' && h < 12) h += 12; if (tm[3] === 'am' && h === 12) h = 0; time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
  else if (/\bmorning\b/.test(t)) time = '08:00'; else if (/\b(lunch|midday|noon)\b/.test(t)) time = '12:00'; else if (/\bevening|tonight\b/.test(t)) time = '18:00';
  if (/\btoday|tonight\b/.test(t)) date = today; else if (/\btomorrow\b/.test(t)) date = addDays(today, 1);
  else {
    const dn = DAY_NAMES.findIndex((d) => new RegExp(`\\b(on |this |next )?${d}\\b`).test(t));
    if (dn >= 0) { const cur = new Date(`${today}T12:00:00Z`).getUTCDay(); let k = (dn - cur + 7) % 7 || 7; if (new RegExp(`next ${DAY_NAMES[dn]}`).test(t) && k < 7) k += 7; date = addDays(today, k); }
    const dm = t.match(/\b(\d{1,2})(?:st|nd|rd|th)? (?:of )?(january|february|march|april|may|june|july|august|september|october|november|december)\b/) ?? t.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december) (\d{1,2})\b/);
    if (dm) {
      const [day, mon] = /\d/.test(dm[1]!) ? [Number(dm[1]), dm[2]!] : [Number(dm[2]), dm[1]!];
      const y = Number(today.slice(0, 4)); let d = `${y}-${String(MONTHS.indexOf(mon) + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (d < today) d = `${y + 1}${d.slice(4)}`;
      date = d;
    }
  }
  // How long and how often.
  let days = 1;
  const span = t.match(/\b(?:next|for the next|over the next|for)\s+(\w+)\s+(day|week|month)s?\b/) ?? t.match(/\b(?:next|this)\s+(week|month)\b/);
  if (span) { const qty = span.length === 3 && span[2] ? n(span[1]) || 1 : 1; const unit = span[2] ?? span[1]; days = qty * (unit === 'day' ? 1 : unit === 'week' ? 7 : 30); }
  const monthName = MONTHS.find((m) => new RegExp(`\\b(for|in|during|throughout) ${m}\\b`).test(t));
  if (monthName && !date) {
    const y = Number(today.slice(0, 4)); const mi = MONTHS.indexOf(monthName);
    let start = `${y}-${String(mi + 1).padStart(2, '0')}-01`; if (start.slice(0, 7) < today.slice(0, 7)) start = `${y + 1}${start.slice(4)}`;
    date = start < today ? today : start; days = 30;
  }
  if (/\bevery (week|day)\b|\bweekly\b|\bdaily\b/.test(t) && days === 1) days = /\bmonth\b/.test(t) ? 30 : 28;
  const NUMW = '(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|twenty|thirty)';
  const per = t.match(new RegExp(`\\b${NUMW}\\s+(?:\\w+\\s+){0,2}(?:posts?|videos?|reels?|tweets?|pins?|updates?|times?)\\s+(?:a|per|each|every)\\s+week\\b`)) ?? t.match(new RegExp(`\\b${NUMW}\\s+times?\\s+a\\s+week\\b`));
  const perDay = /\bdaily\b|\bevery day\b|\bper day\b|\ba day\b/.test(t);
  const perWeek = per ? n(per[1]) || null : perDay ? 7 : null;
  const explicit = t.match(new RegExp(`\\b${NUMW}\\s+(?:\\w+\\s+){0,2}(?:posts?|videos?|reels?|tweets?|pins?|updates?|articles?)\\b`));
  let count = explicit ? n(explicit[1]) : 0;
  // What kind.
  let kind: SocialIntent['kind'] = /\bstrategy|plan(ning)? my|content plan\b/.test(t) && !/\bcampaign\b/.test(t) ? 'strategy'
    : /\bcampaign|launch\b/.test(t) ? 'campaign'
    : !date && (/\b(publish|post) (this|it) (now|across|to|everywhere)|\b(publish|post)\b.*\b(now|right away|immediately)\b/.test(t) || /\bpublish this\b/.test(t)) ? 'publish_now'
    : days > 1 || perWeek ? 'series' : 'single';
  if (kind === 'campaign' && days === 1) days = 14;
  if (perWeek && days > 1) count = Math.max(count && !per ? count : 0, Math.round(perWeek * days / 7));
  if (!count) count = kind === 'single' || kind === 'publish_now' ? 1 : kind === 'campaign' ? 6 : Math.max(2, Math.round((perWeek ?? 3) * Math.max(days, 7) / 7));
  // The subject: what follows "about", "announcing", "for our", or the quoted text.
  const quoted = text.match(/[“"]([^”"]{6,})[”"]/)?.[1];
  const about = text.match(/\b(?:about|announcing|announce|on|for our|for my|for the|promoting|promote|celebrating|launching)\s+(.{4,140}?)(?:\s+(?:and|then)?\s*(?:publish|post|schedule|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|at \d|every|for the next|next week|tomorrow|today)\b|[.!?]?$)/i)?.[1];
  const topic = (quoted ?? (about && !/^(the )?(next|this|coming)\s+(\w+\s+)?(days?|weeks?|months?)$/i.test(about.trim()) && !/^(january|february|march|april|may|june|july|august|september|october|november|december)$/i.test(about.trim()) ? about : '') ?? '').replace(/\b(my|our)\s+(linkedin|instagram|tiktok|x|facebook|social media)\b/gi, '').replace(/\s+/g, ' ').trim();
  return { kind, platforms, topic, date, time, count: Math.min(count, 60), perWeek, days: Math.min(days, 92) };
}

/* ---------- Planning ---------- */

export interface PlannedPost { date: string; time: string; platform: StudioPlatform; pillar: string; idea: string; text: string }

/** Recommended local hours for a platform on a date: the account's own best hours when known, else typical ones (an estimate). */
export function recommendedTimes(platform: StudioPlatform, date: string, measured?: number[] | null): { hours: number[]; source: 'measured' | 'estimate' } {
  if (measured?.length) return { hours: measured, source: 'measured' };
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay() || 7;
  return { hours: PLATFORM_SPECS[platform].bestHours[dow] ?? [12], source: 'estimate' };
}

const IDEA_SHAPES = [
  (topic: string, pillar: string, b: Partial<BrandProfile>) => ({ idea: `Point of view: ${pillar}`, text: `${capital(topic || pillar)}: here is how we see it at ${b.name ?? 'our house'}. ${b.positioning ? `${capital(b.positioning)}. ` : ''}What matters most is the detail others overlook — and that is where we focus.` }),
  (topic: string, pillar: string, b: Partial<BrandProfile>) => ({ idea: `Behind the scenes: ${pillar}`, text: `Behind the scenes of ${topic || pillar.toLowerCase()}. A glimpse of the people, the craft and the care that go into everything ${b.name ?? 'we'} ${b.name ? 'does' : 'do'}.` }),
  (topic: string, pillar: string) => ({ idea: `Three lessons: ${pillar}`, text: `Three things we have learned about ${(topic || pillar).toLowerCase()}:\n1. Begin with the person, not the product.\n2. Consistency builds trust faster than volume.\n3. The best experiences feel effortless because the work is invisible.` }),
  (topic: string, pillar: string, b: Partial<BrandProfile>) => ({ idea: `Question to the audience: ${pillar}`, text: `A question for ${b.audience ? b.audience.toLowerCase() : 'you'}: what does ${(topic || pillar).toLowerCase()} mean to you this season? We read every reply.` }),
  (topic: string, pillar: string, b: Partial<BrandProfile>) => ({ idea: `Announcement: ${topic || pillar}`, text: `${capital(topic || `Something new in ${pillar.toLowerCase()}`)}. ${b.objectives?.[0] ? `It is part of how we ${b.objectives[0].toLowerCase().replace(/\.$/, '')}. ` : ''}More to follow soon.` }),
  (topic: string, pillar: string) => ({ idea: `Moment of the week: ${pillar}`, text: `This week's moment: ${(topic || pillar).toLowerCase()}. Some things are best experienced in person — this is one of them.` }),
];
function capital(s: string) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

/**
 * A publishing plan for an intent: dates spread across the span, each platform at its recommended hour (or the time
 * asked for), ideas rotated through the brand's pillars. The copy is a starting draft for QÉRA (or a hosted model) to
 * refine, and every post is adapted to its platform before anyone approves it.
 */
export function planContent(intent: SocialIntent, brand: Partial<BrandProfile>, platforms: StudioPlatform[], today: string, opts: { measuredHours?: Partial<Record<StudioPlatform, number[]>> } = {}): PlannedPost[] {
  const pillars = brand.pillars?.length ? brand.pillars : ['Expertise', 'Community', 'Behind the scenes', 'Announcements'];
  const start = intent.date ?? addDays(today, 1);
  const out: PlannedPost[] = [];
  const total = intent.kind === 'strategy' ? Math.max(intent.count, Math.round((brand.frequencyPerWeek ?? 3) * Math.max(intent.days, 7) / 7)) : intent.count;
  const span = Math.max(1, intent.days);
  for (let i = 0; i < total; i++) {
    const date = total === 1 ? start : addDays(start, Math.floor((i * span) / total));
    const pillar = pillars[i % pillars.length]!;
    const shape = intent.kind === 'campaign'
      ? [IDEA_SHAPES[4]!, IDEA_SHAPES[1]!, IDEA_SHAPES[2]!, IDEA_SHAPES[3]!, IDEA_SHAPES[5]!, IDEA_SHAPES[0]!][i % 6]!
      : IDEA_SHAPES[i % IDEA_SHAPES.length]!;
    const { idea, text } = shape(intent.topic, pillar, brand);
    const ps = intent.kind === 'single' || intent.kind === 'publish_now' || intent.kind === 'campaign' ? platforms : [platforms[i % platforms.length]!];
    for (const platform of ps) {
      const hours = recommendedTimes(platform, date, opts.measuredHours?.[platform]).hours;
      const time = intent.time ?? `${String(hours[i % hours.length]!).padStart(2, '0')}:00`;
      out.push({ date, time, platform, pillar, idea, text });
    }
  }
  return out;
}

/** Gaps in the coming week: days without anything scheduled, against the brand's chosen frequency. */
export function calendarGaps(scheduledDates: string[], today: string, frequencyPerWeek: number): { missing: number; emptyDays: string[] } {
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));
  const set = new Set(scheduledDates.filter((d) => week.includes(d)));
  return { missing: Math.max(0, frequencyPerWeek - scheduledDates.filter((d) => week.includes(d)).length), emptyDays: week.filter((d) => !set.has(d)) };
}

/** Dates worth posting about (South Africa and the luxury calendar), for proactive suggestions. */
export const KEY_DATES: { md: string; label: string }[] = [
  { md: '01-01', label: 'New Year' }, { md: '02-14', label: 'Valentine’s Day' }, { md: '03-08', label: 'International Women’s Day' }, { md: '03-21', label: 'Human Rights Day' },
  { md: '04-27', label: 'Freedom Day' }, { md: '05-01', label: 'Workers’ Day' }, { md: '06-16', label: 'Youth Day' }, { md: '07-18', label: 'Mandela Day' },
  { md: '08-09', label: 'National Women’s Day' }, { md: '09-24', label: 'Heritage Day' }, { md: '10-10', label: 'World Mental Health Day' }, { md: '11-28', label: 'Black Friday' },
  { md: '12-16', label: 'Day of Reconciliation' }, { md: '12-25', label: 'Christmas Day' }, { md: '12-31', label: 'New Year’s Eve' },
];
export function upcomingKeyDates(today: string, days = 21): { date: string; label: string }[] {
  const y = Number(today.slice(0, 4));
  return KEY_DATES.flatMap((k) => [`${y}-${k.md}`, `${y + 1}-${k.md}`].map((date) => ({ date, label: k.label })))
    .filter((k) => k.date > today && k.date <= addDays(today, days)).sort((a, b) => a.date.localeCompare(b.date));
}

/** A short engagement rate (engagements per impression), or null without impressions. */
export const engagementRate = (m: { impressions?: number | null; likes?: number | null; comments?: number | null; shares?: number | null; saves?: number | null; clicks?: number | null }) =>
  m.impressions ? ((m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0) + (m.clicks ?? 0)) / m.impressions : null;

/* ---------- Pinterest mood boards ---------- */

/** A pin as QÉRA reads it from the person's own Pinterest (title, description, the board it is on, its colour). */
export interface PinSignal { id: string; title: string; description: string; board: string; imageUrl: string | null; link: string | null; dominantColor: string | null; createdAt: string | null }
export interface MoodBoardRequest { event: string; date?: string | null; guests?: number | null; venue?: string | null; notes?: string | null }
export interface MoodTheme { name: string; weight: number; keywords: string[] }
export interface MoodBoard {
  title: string; summary: string;
  themes: MoodTheme[];
  palette: { hex: string; name: string; share: number }[];
  pins: (PinSignal & { score: number; why: string })[];
  directions: { area: string; suggestion: string }[];
  /** Searches to run on Pinterest for more of the same. */
  searches: string[];
  basis: { pinsRead: number; boards: number; source: 'pinterest' | 'sandbox' };
}

const EVENT_WORDS: Record<string, string[]> = {
  wedding: ['wedding', 'bride', 'bridal', 'ceremony', 'reception', 'vows', 'florals', 'bouquet'],
  birthday: ['birthday', 'party', 'cake', 'celebration', 'balloons'],
  dinner: ['dinner', 'tablescape', 'table setting', 'supper', 'dining', 'menu', 'candlelight'],
  gala: ['gala', 'black tie', 'ball', 'evening', 'glamour'],
  launch: ['launch', 'product', 'brand', 'activation', 'pop-up', 'popup'],
  garden: ['garden', 'outdoor', 'alfresco', 'picnic', 'botanical'],
  beach: ['beach', 'coastal', 'seaside', 'ocean'],
  corporate: ['conference', 'corporate', 'summit', 'offsite', 'retreat'],
};
const STYLE_WORDS: Record<string, string[]> = {
  'Minimal and modern': ['minimal', 'minimalist', 'modern', 'clean', 'monochrome', 'sleek', 'contemporary'],
  'Romantic and floral': ['romantic', 'floral', 'flowers', 'roses', 'peony', 'blush', 'soft', 'dreamy'],
  'Organic and earthy': ['organic', 'natural', 'earthy', 'linen', 'rattan', 'wood', 'terracotta', 'boho', 'greenery'],
  'Classic luxury': ['luxury', 'gold', 'crystal', 'chandelier', 'velvet', 'classic', 'elegant', 'opulent', 'marble'],
  'Coastal and airy': ['coastal', 'ocean', 'beach', 'blue', 'white', 'airy', 'nautical'],
  'Moody and dramatic': ['moody', 'dark', 'black', 'burgundy', 'candle', 'candles', 'dramatic', 'noir'],
  'Bold and colourful': ['bold', 'colourful', 'colorful', 'vibrant', 'pop', 'bright', 'maximalist'],
  'African heritage': ['african', 'heritage', 'beadwork', 'kente', 'shweshwe', 'ndebele', 'safari'],
};
const COLOR_NAMES: [string, number, number, number][] = [
  ['Ivory', 245, 240, 230], ['Champagne', 231, 211, 166], ['Gold', 201, 171, 114], ['Blush', 232, 190, 186], ['Terracotta', 196, 106, 76], ['Burgundy', 110, 30, 45],
  ['Emerald', 24, 60, 50], ['Sage', 156, 175, 136], ['Olive', 110, 115, 70], ['Navy', 30, 40, 70], ['Dusty blue', 140, 165, 190], ['Charcoal', 50, 52, 55], ['Black', 15, 15, 15],
  ['White', 250, 250, 250], ['Taupe', 160, 145, 130], ['Lilac', 190, 170, 210], ['Coral', 240, 128, 110], ['Mustard', 210, 170, 60],
];
function nameColour(hex: string): string {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return 'Neutral';
  const [r, g, b] = [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
  return COLOR_NAMES.reduce((best, c) => { const d = (c[1] - r) ** 2 + (c[2] - g) ** 2 + (c[3] - b) ** 2; return d < best[1] ? [c[0], d] as [string, number] : best; }, ['Neutral', Infinity] as [string, number])[0];
}

/**
 * A mood board for an event from the person's own Pinterest: the themes their saves return to, the colours they
 * favour, the pins that best fit the event (and why), and directions for each part of the event. Built only from
 * what the person saved; nothing here is invented about their taste.
 */
export function buildMoodBoard(req: MoodBoardRequest, pins: PinSignal[], source: 'pinterest' | 'sandbox' = 'pinterest'): MoodBoard {
  const ev = req.event.toLowerCase();
  const eventKeys = Object.entries(EVENT_WORDS).filter(([k, ws]) => ev.includes(k) || ws.some((w) => ev.includes(w))).flatMap(([, ws]) => ws);
  const eventWords = new Set([...words(req.event), ...eventKeys, ...words(req.notes ?? '')].filter((w) => !STOP.has(w)));
  const textOf = (p: PinSignal) => `${p.title} ${p.description} ${p.board}`.toLowerCase();
  // Themes: the styles the saves return to.
  const themes: MoodTheme[] = Object.entries(STYLE_WORDS).map(([name, ws]) => {
    const hits = ws.filter((w) => pins.some((p) => textOf(p).includes(w)));
    const weight = pins.filter((p) => ws.some((w) => textOf(p).includes(w))).length;
    return { name, weight, keywords: hits };
  }).filter((t) => t.weight > 0).sort((a, b) => b.weight - a.weight).slice(0, 4);
  const total = Math.max(1, themes.reduce((s, t) => s + t.weight, 0));
  themes.forEach((t) => { t.weight = Math.round((t.weight / total) * 100) / 100; });
  // Pins: relevance to the event, and to the leading themes.
  const themeWords = new Set(themes.slice(0, 2).flatMap((t) => STYLE_WORDS[t.name] ?? []));
  const scored = pins.map((p) => {
    const tw = words(textOf(p));
    const ev = tw.filter((w) => eventWords.has(w));
    const st = tw.filter((w) => themeWords.has(w));
    const score = ev.length * 2 + st.length + (p.imageUrl ? 0.5 : 0);
    const why = ev.length ? `Matches the event (${[...new Set(ev)].slice(0, 3).join(', ')})` : st.length ? `In your ${themes[0]?.name.toLowerCase() ?? 'favourite'} style` : `From your board “${p.board}”`;
    return { ...p, score, why };
  }).sort((a, b) => b.score - a.score);
  const chosen = scored.filter((p) => p.imageUrl).slice(0, 12);
  // Palette: the colours of the chosen pins, then of all saves.
  const counts = new Map<string, number>();
  for (const p of (chosen.length ? chosen : scored)) if (p.dominantColor) { const nm = nameColour(p.dominantColor); counts.set(nm, (counts.get(nm) ?? 0) + 1); }
  const pal = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const palTotal = Math.max(1, pal.reduce((s, [, c]) => s + c, 0));
  const hexFor = (nm: string) => { const c = COLOR_NAMES.find((x) => x[0] === nm); return c ? `#${[c[1], c[2], c[3]].map((v) => v.toString(16).padStart(2, '0')).join('')}` : '#CCCCCC'; };
  const palette = pal.map(([nm, c]) => ({ hex: hexFor(nm), name: nm, share: Math.round((c / palTotal) * 100) / 100 }));
  const lead = themes[0]?.name ?? 'Timeless elegance';
  const colours = palette.map((c) => c.name.toLowerCase());
  const directions = [
    { area: 'Overall feel', suggestion: `${lead}${themes[1] ? `, with a touch of ${themes[1].name.toLowerCase()}` : ''}.` },
    { area: 'Colour', suggestion: colours.length ? `Lead with ${colours.slice(0, 2).join(' and ')}${colours[2] ? `; accent in ${colours.slice(2).join(', ')}` : ''}.` : 'Your saves do not settle on colours yet; QÉRA suggests ivory, champagne and deep green as a calm base.' },
    { area: 'Florals and styling', suggestion: /floral|romantic/i.test(lead) ? 'Abundant, garden-style florals at different heights; soft candlelight.' : /minimal/i.test(lead) ? 'Single-stem arrangements, sculptural vessels and a restrained table.' : /organic|earthy/i.test(lead) ? 'Loose greenery, dried grasses, linen and natural wood.' : /moody/i.test(lead) ? 'Deep-toned blooms, taper candles and low, intimate lighting.' : 'Layered textures and a single statement piece per table.' },
    { area: 'Tablescape', suggestion: `${req.guests ? `For ${req.guests} guests, ` : ''}${/minimal/i.test(lead) ? 'long tables, crisp linen and matte flatware' : /luxury/i.test(lead) ? 'gold-rimmed glassware, crystal and velvet runners' : 'mixed textures, handwritten place cards and candlelight'}.` },
    { area: 'Venue', suggestion: req.venue ? `At ${req.venue}: let the setting lead and echo it in the palette.` : 'QÉRA can suggest Quintara partner venues that suit this feel.' },
  ];
  const searches = [...new Set([`${req.event} ${lead.split(' ')[0]!.toLowerCase()}`, ...themes.slice(0, 2).map((t) => `${t.keywords[0] ?? t.name.split(' ')[0]!.toLowerCase()} ${eventKeys[0] ?? 'event'} decor`), ...colours.slice(0, 2).map((c) => `${c} ${eventKeys[0] ?? 'event'} styling`)])].slice(0, 5);
  const boards = new Set(pins.map((p) => p.board)).size;
  return {
    title: `${req.event}${req.date ? ` · ${req.date}` : ''}`,
    summary: pins.length
      ? `From ${pins.length} pins across ${boards} board${boards === 1 ? '' : 's'}: your taste leans ${lead.toLowerCase()}${palette.length ? `, in ${colours.slice(0, 3).join(', ')}` : ''}. ${chosen.length} pins fit this event best.`
      : 'No pins to read yet. Save a few ideas on Pinterest (or connect it) and QÉRA will build the board from your taste.',
    themes, palette, pins: chosen, directions, searches, basis: { pinsRead: pins.length, boards, source },
  };
}
