/**
 * QÉRA for market entry: "Your Chief of Staff", not a general-purpose AI. QÉRA KNOWS (understands the user), MANAGES
 * (organises their life) and DELIVERS (turns instructions into outcomes).
 *
 * This is the register of every capability: the seven at the heart of the launch, the surfaces around them, and those
 * temporarily switched off (kept in full, never deleted, and switched back on from the Admin Console without a
 * deployment). Each capability lists the chat tools, API routes and background jobs it owns, so switching it off hides
 * it in the apps, refuses it at the API, keeps its tools from the model, and pauses its jobs.
 */
import type { QeraToolName } from './qera.ts';

export const QERA_PILLARS = {
  knows: { title: 'QÉRA KNOWS', line: 'Understands the user.' },
  manages: { title: 'QÉRA MANAGES', line: 'Organises the user’s life.' },
  delivers: { title: 'QÉRA DELIVERS', line: 'Transforms instructions into meaningful outcomes.' },
} as const;
export type QeraPillar = keyof typeof QERA_PILLARS;
export const QERA_POSITIONING = 'Traditional AI platforms help people think, research and create. QÉRA helps people organise, coordinate and execute their daily lives.';

/** Where a capability is in its release: off; staff only; staff and named beta users; or live for its audience. */
export const FEATURE_STAGES = ['off', 'internal', 'beta', 'live'] as const;
export type FeatureStage = (typeof FEATURE_STAGES)[number];
export const FEATURE_STAGE_LABEL: Record<FeatureStage, string> = { off: 'Off', internal: 'Internal testing', beta: 'Beta users', live: 'Live' };

/** Who a user is, for targeting. A person can be several: a member who is also a resident, say. */
export const USER_CATEGORIES = ['member', 'non_member', 'resident', 'visitor', 'nomad', 'staff'] as const;
export type UserCategory = (typeof USER_CATEGORIES)[number];
export const USER_CATEGORY_LABEL: Record<UserCategory, string> = { member: 'Quintara members', non_member: 'Non-members (QÉRA only)', resident: 'Residents', visitor: 'Visitors', nomad: 'Digital nomads', staff: 'Quintara staff' };

export interface QeraCapability {
  key: string;
  label: string;
  /** Launch: the seven core capabilities. Surface: part of the launch navigation. Supporting: kept live, behind a core capability. Paused: switched off for launch. Not built: refused by policy; nothing to switch on. */
  group: 'core' | 'surface' | 'supporting' | 'paused' | 'not_built';
  pillar: QeraPillar;
  description: string;
  /** The stage it launches at. */
  launch: FeatureStage;
  /** The roadmap phase it is planned to (re)activate in: 1 is the launch. */
  phase: 1 | 2 | 3 | 4;
  tools?: QeraToolName[];
  /** API routes it owns: "METHOD /path/prefix" or "/path/prefix" for every method. */
  routes?: string[];
  jobs?: string[];
  /** For the register: what it depends on. */
  dependsOn?: string;
}

export const QERA_CAPABILITIES: readonly QeraCapability[] = [
  /* ---------- The seven core capabilities ---------- */
  { key: 'daily', label: 'QÉRA Daily Brief', group: 'core', pillar: 'knows', launch: 'live', phase: 1, tools: ['weekly_brief'], routes: ['/v1/qera/brief', '/v1/qera/chief', '/v1/qera/pulse'], jobs: ['Morning brief notification'],
    description: 'The flagship: a proactive, personalised briefing on appointments, priorities, urgent communications, commitments and recommendations.' },
  { key: 'agenda', label: 'QÉRA Agenda', group: 'core', pillar: 'manages', launch: 'live', phase: 1, routes: ['/v1/me/calendar', '/v1/qera/agenda', '/v1/qera/google/calendar'], jobs: ['Calendar sync'],
    description: 'Calendar management: Google Calendar (and private calendar addresses), scheduling with approval, conflict detection and meeting preparation.', dependsOn: 'Google OAuth client for Google Calendar' },
  { key: 'communications', label: 'QÉRA Communications', group: 'core', pillar: 'manages', launch: 'live', phase: 1, routes: ['/v1/qera/comms', '/v1/qera/google/gmail'],
    description: 'Email intelligence for Gmail: what is urgent, what needs a reply, commitments detected, follow-ups, and reply drafts saved to Gmail only on approval.', dependsOn: 'Google OAuth client with Gmail scopes (restricted-scope verification)' },
  { key: 'delegate', label: 'QÉRA Delegate', group: 'core', pillar: 'delivers', launch: 'live', phase: 1, tools: ['set_reminder'], routes: ['/v1/qera/assignments', '/v1/qera/reminders'], jobs: ['Reminders'],
    description: 'Assignments: tasks delegated to QÉRA or the desk, workflows, reminders, approvals and tracking until done.' },
  { key: 'memory', label: 'QÉRA Memory', group: 'core', pillar: 'knows', launch: 'live', phase: 1, tools: ['list_memory', 'remember', 'forget'], routes: ['/v1/qera/memory'],
    description: 'What QÉRA knows about preferences, relationships, routines, objectives and communication style: visible, editable and erasable by the user.' },
  { key: 'concierge', label: 'QÉRA Concierge', group: 'core', pillar: 'delivers', launch: 'live', phase: 1,
    tools: ['list_experiences', 'list_bookings', 'list_partners', 'list_services', 'recommend', 'list_partner_bookings', 'book_partner', 'request_service', 'book_experience', 'cancel_booking', 'create_concierge_request', 'about_quintara', 'search', 'search_knowledge', 'membership_info'],
    routes: ['/v1/qera/moments'],
    description: 'Lifestyle recommendations, reservations and experiences through Quintara’s partners, with the human Lifestyle Curator; enhanced privileges for members.' },
  { key: 'voice', label: 'QÉRA Voice', group: 'core', pillar: 'knows', launch: 'live', phase: 1,
    description: 'Speaking to QÉRA and hearing it: speech recognition and text-to-speech in the browser, with typing as the fallback.' },

  /* ---------- The launch navigation ---------- */
  { key: 'lifestyle', label: 'Lifestyle', group: 'surface', pillar: 'delivers', launch: 'live', phase: 1, description: 'Discover, privileges and the concierge, in one place.' },
  { key: 'find_my_people', label: 'QÉRA Social · Find My People', group: 'surface', pillar: 'knows', launch: 'live', phase: 1, tools: ['list_suggestions', 'request_connection'], routes: ['/v1/qera/people', '/v1/qera/intros'],
    description: 'Members and visitors worth meeting, with reasons, and introductions on both sides’ consent.' },
  { key: 'city_intel', label: 'QÉRA City Intelligence', group: 'surface', pillar: 'knows', launch: 'live', phase: 1, tools: ['city_intel'], routes: ['/v1/city'], jobs: ['City sources (weather, notices, load-shedding)'],
    description: 'Verified city records: weather and wind, municipal and load-shedding notices, transport, providers, workspaces and safety.' },

  { key: 'social_studio', label: 'QÉRA Social Studio', group: 'surface', pillar: 'delivers', launch: 'beta', phase: 1, tools: ['social_prepare', 'social_moodboard'], routes: ['/v1/qera/social'], jobs: ['Social publishing queue', 'Platform confirmations', 'Account health and metrics'],
    description: 'Social media management and publishing: brands, connected accounts, a content calendar, the studio, approvals, scheduled and automated publishing, analytics and Pinterest mood boards.', dependsOn: 'Developer apps approved by Meta (Instagram, Facebook), TikTok, LinkedIn, X and Pinterest' },

  /* ---------- Kept live behind the core ---------- */
  { key: 'life_manager', label: 'Assignments: tasks and responsibilities', group: 'supporting', pillar: 'manages', launch: 'live', phase: 1, routes: ['/v1/qera/life'], description: 'The tasks, renewals and appointments behind Assignments (part of Delegate).' },
  { key: 'command', label: 'Assignments: multi-step instructions', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 1, routes: ['/v1/qera/commands'], description: 'An instruction turned into steps, each approved before it runs (part of Delegate).' },
  { key: 'resolve', label: 'Assignments: problems to resolve', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 1, routes: ['/v1/qera/resolve'], description: 'Household and life problems handed to QÉRA and the desk, with quotes for approval (part of Delegate and Concierge).' },
  { key: 'onboarding', label: 'Onboarding', group: 'supporting', pillar: 'knows', launch: 'live', phase: 1, routes: ['/v1/qera/persona'], description: 'Resident, visitor or digital nomad, chosen once; QÉRA adapts.' },
  { key: 'visitor_pass', label: 'QÉRA visitor passes', group: 'supporting', pillar: 'delivers', launch: 'off', phase: 2, description: 'Short-stay passes for visitors (a sales channel), on sale once management approves the product.' },

  { key: 'social_instagram', label: 'Social Studio · Instagram', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 1, description: 'Publishing to Instagram professional accounts (posts, carousels, Reels, Stories).', dependsOn: 'Meta App Review, Advanced Access and Business Verification' },
  { key: 'social_facebook', label: 'Social Studio · Facebook', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 1, description: 'Publishing to Facebook Pages.', dependsOn: 'Meta App Review for pages_manage_posts' },
  { key: 'social_linkedin', label: 'Social Studio · LinkedIn', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 1, description: 'Publishing to LinkedIn as the member (Pages with the Community Management API).', dependsOn: 'LinkedIn “Share on LinkedIn” product; Community Management API for Pages' },
  { key: 'social_x', label: 'Social Studio · X', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 1, description: 'Publishing posts and threads to X.', dependsOn: 'X developer app with pay-per-use credits' },
  { key: 'social_tiktok', label: 'Social Studio · TikTok', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 1, description: 'Publishing video and photo posts to TikTok.', dependsOn: 'TikTok app review and the Content Posting API audit (private posts until then)' },
  { key: 'social_youtube', label: 'Social Studio · YouTube', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 2, description: 'Uploading and publishing videos and Shorts to the user’s YouTube channel.', dependsOn: 'Google verification of the YouTube upload scope and the YouTube API compliance audit (private uploads until then); upload quota' },
  { key: 'social_pinterest', label: 'Social Studio · Pinterest', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 2, description: 'Pins and event mood boards built from the user’s own Pinterest.', dependsOn: 'Pinterest Standard access (trial access creates sandbox boards only)' },
  { key: 'social_autonomous', label: 'Social Studio · Level 3 autonomous management', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 3, jobs: ['Autonomous planner'], description: 'QÉRA prepares, schedules and publishes within the user’s explicit, revocable authorisation.' },
  { key: 'social_proactive', label: 'Social Studio · proactive assistance', group: 'supporting', pillar: 'knows', launch: 'live', phase: 3, jobs: ['Social proactive assistant'], description: 'Reminders, calendar gaps, key dates, meetings and launches, failed publications and underperforming campaigns.' },
  { key: 'social_sandbox', label: 'Social Studio · sandbox accounts', group: 'supporting', pillar: 'delivers', launch: 'live', phase: 1, description: 'Simulated accounts for testing; nothing is ever published to a platform.' },

  /* ---------- Paused for launch (kept in full) ---------- */
  { key: 'documents', label: 'Advanced document generation (itineraries and plans)', group: 'paused', pillar: 'delivers', launch: 'off', phase: 3, tools: ['create_itinerary', 'book_plan'], routes: ['POST /v1/qera/plans', '/v1/qera/documents'],
    description: 'Generated itineraries and multi-day plans as Quintara documents, booked in one confirmation.' },
  { key: 'web_research', label: 'General web research', group: 'paused', pillar: 'knows', launch: 'off', phase: 4, tools: ['search_web'],
    description: 'Searching the open internet. Paused: QÉRA is a Chief of Staff, not a research engine.' },
  { key: 'lens', label: 'QÉRA Lens (image understanding)', group: 'paused', pillar: 'knows', launch: 'off', phase: 3, routes: ['/v1/qera/lens'],
    description: 'Showing QÉRA a photograph to identify a place, a dish or a problem. Model cost per image.' },
  { key: 'autopilot', label: 'Autopilot (autonomous shortlists and purchasing)', group: 'paused', pillar: 'delivers', launch: 'off', phase: 3, routes: ['/v1/qera/autopilot'], jobs: ['Autopilot runner'],
    description: 'Standing instructions QÉRA works on by itself. Paused with the rule that nothing is bought without approval.' },
  { key: 'radar', label: 'Radar (watches)', group: 'paused', pillar: 'knows', launch: 'off', phase: 2, routes: ['/v1/qera/radar'], jobs: ['Radar runner'],
    description: 'Watching for availability, prices and openings, and reporting matches.' },
  { key: 'splits', label: 'Financial management (bill splitting)', group: 'paused', pillar: 'manages', launch: 'off', phase: 4, routes: ['/v1/qera/splits'],
    description: 'Splitting costs between people and tracking who has paid.' },
  { key: 'whatsapp', label: 'QÉRA on WhatsApp', group: 'paused', pillar: 'delivers', launch: 'off', phase: 2, routes: ['/v1/me/whatsapp'], jobs: ['WhatsApp messages'],
    description: 'Talking to QÉRA on WhatsApp. Retained for activation after the launch.', dependsOn: 'Meta WhatsApp Business account' },
  { key: 'journey', label: 'Journey (visitor programme)', group: 'paused', pillar: 'manages', launch: 'off', phase: 2, routes: ['/v1/qera/journey'], description: 'A visitor’s trip as a programme of steps.' },
  { key: 'landing', label: 'Landing (relocation programme)', group: 'paused', pillar: 'manages', launch: 'off', phase: 2, routes: ['/v1/qera/landing'], description: 'Settling in a new resident: banking, home, schools and services.' },
  { key: 'work_anywhere', label: 'Work Anywhere (workspaces)', group: 'paused', pillar: 'delivers', launch: 'off', phase: 2, description: 'Workspaces for digital nomads (from City Intelligence).' },

  /* ---------- Not built: refused by policy ---------- */
  { key: 'social_media_generation', label: 'Social Studio · AI image and video generation', group: 'paused', pillar: 'delivers', launch: 'off', phase: 4, description: 'Generating images and video for posts through an approved AI provider. Off until a provider is approved.', dependsOn: 'An approved image and video generation provider' },
  { key: 'image_video_generation', label: 'Image and video generation', group: 'not_built', pillar: 'delivers', launch: 'off', phase: 4, description: 'Not part of QÉRA; QÉRA declines and explains what it does instead.' },
  { key: 'coding_assistance', label: 'Coding assistance', group: 'not_built', pillar: 'knows', launch: 'off', phase: 4, description: 'Not part of QÉRA; QÉRA declines and explains what it does instead.' },
  { key: 'browser_automation', label: 'Advanced browser automation', group: 'not_built', pillar: 'delivers', launch: 'off', phase: 4, description: 'Not part of QÉRA. External actions go through Quintara’s partners and approved integrations only.' },
];

/** The capabilities that can be switched (everything except the not-built register entries). */
export const SWITCHABLE = QERA_CAPABILITIES.filter((c) => c.group !== 'not_built');
export const capability = (key: string) => QERA_CAPABILITIES.find((c) => c.key === key);

/** Which capability owns a chat tool (tools no capability names stay with Concierge). */
export function toolCapability(tool: QeraToolName): string {
  return QERA_CAPABILITIES.find((c) => c.tools?.includes(tool))?.key ?? 'concierge';
}

/** Which capability owns an API route, if any. */
export function routeCapability(method: string, path: string): string | null {
  let best: { key: string; len: number } | null = null;
  for (const c of QERA_CAPABILITIES) {
    for (const r of c.routes ?? []) {
      const [m, p] = r.includes(' ') ? r.split(' ') as [string, string] : [null, r];
      if (m && m !== method) continue;
      if ((path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`)) && (!best || p.length > best.len)) best = { key: c.key, len: p.length };
    }
  }
  return best?.key ?? null;
}

/** The launch navigation of the QÉRA app. */
export const QERA_NAV: readonly { href: string; label: string; icon: string; feature: string | null }[] = [
  { href: '/qera', label: 'Today', icon: 'today', feature: 'daily' },
  { href: '/qera/assignments', label: 'Assignments', icon: 'check', feature: 'delegate' },
  { href: '/qera/social', label: 'Social Studio', icon: 'social', feature: 'social_studio' },
  { href: '/qera/ask', label: 'Ask QÉRA', icon: 'chat', feature: null },
  { href: '/qera/discover', label: 'Lifestyle', icon: 'compass', feature: 'lifestyle' },
  { href: '/qera/people', label: 'Find My People', icon: 'users', feature: 'find_my_people' },
  { href: '/qera/city', label: 'City Intelligence', icon: 'city', feature: 'city_intel' },
  { href: '/qera/profile', label: 'Profile', icon: 'user', feature: null },
];

/** The QÉRA plans for launch; prices and entitlements are set in the Admin Console. */
export const QERA_LAUNCH_PLANS = [
  { key: 'essential', name: 'QÉRA Essential', priceMinor: 0 },
  { key: 'plus', name: 'QÉRA Plus', priceMinor: 59_900 },
  { key: 'elite', name: 'QÉRA Executive', priceMinor: 85_900 },
] as const;

export interface PlanLimits { asksPerDay: number; memoryItems: number; connectedAccounts: number; voice: boolean; emailDays: number }
export const DEFAULT_PLAN_LIMITS: Record<'essential' | 'plus' | 'elite' | 'enterprise', PlanLimits> = {
  essential: { asksPerDay: 20, memoryItems: 40, connectedAccounts: 1, voice: true, emailDays: 2 },
  plus: { asksPerDay: 100, memoryItems: 300, connectedAccounts: 2, voice: true, emailDays: 7 },
  elite: { asksPerDay: 400, memoryItems: 2000, connectedAccounts: 5, voice: true, emailDays: 14 },
  enterprise: { asksPerDay: 1000, memoryItems: 5000, connectedAccounts: 10, voice: true, emailDays: 30 },
};

/** A feature flag as the console manages it. */
export interface FeatureControl {
  key: string; label: string; group: QeraCapability['group']; pillar: QeraPillar; description: string; phase: number;
  stage: FeatureStage; tiers: string[]; markets: string[]; categories: UserCategory[]; testers: { userId: string; email: string }[];
  jobs: string[]; tools: string[]; routes: string[]; dependsOn: string | null; note: string; updatedAt: string | null; updatedBy: string | null;
}

/* ---------- Email intelligence (deterministic, private: it runs inside Quintara) ---------- */

export interface EmailSignals { urgent: boolean; needsReply: boolean; commitments: string[]; followUpOn: string | null }
const URGENT = /\b(urgent|asap|as soon as possible|immediately|today|tonight|deadline|overdue|final notice|by (?:end of )?(?:day|today|tomorrow)|time[- ]sensitive|action required)\b/i;
const QUESTION = /\?|\b(can you|could you|would you|please (?:confirm|send|review|let me know|advise)|let me know|are you available|what do you think|kindly)\b/i;
const I_WILL = /\b(?:I|we)(?:'ll| will| shall| am going to| are going to)\s+([^.!?\n]{4,90})/gi;
const ASKED_OF_YOU = /\b(?:can you|could you|please)\s+([^.!?\n]{4,90})/gi;
const WHEN = /\b(today|tomorrow|tonight|this week|next week|by (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:monday|tuesday|wednesday|thursday|friday)|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/i;
const NO_REPLY = /no-?reply|notifications?@|mailer-daemon|newsletter|updates@|news@|marketing@/i;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Reads an email's subject and snippet for urgency, a reply owed, commitments and a follow-up date. */
export function emailSignals(e: { from: string; subject: string; snippet: string; receivedAt: string }, today: string): EmailSignals {
  const text = `${e.subject}. ${e.snippet}`;
  const automated = NO_REPLY.test(e.from);
  const commitments: string[] = [];
  for (const re of [I_WILL, ASKED_OF_YOU]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) && commitments.length < 3) {
      const phrase = m[1]!.trim().replace(/\s+/g, ' ');
      if (!/^(be|have|need|want|like|see)\b/i.test(phrase)) commitments.push(`${re === I_WILL ? 'Promised' : 'Asked of you'}: ${phrase}`);
    }
  }
  const when = WHEN.exec(text)?.[1]?.toLowerCase() ?? null;
  let followUpOn: string | null = null;
  if (when) {
    const base = new Date(`${today}T12:00:00Z`);
    const add = (n: number) => new Date(base.getTime() + n * 86_400_000).toISOString().slice(0, 10);
    if (when === 'today' || when === 'tonight') followUpOn = today;
    else if (when === 'tomorrow') followUpOn = add(1);
    else if (when === 'this week') followUpOn = add(Math.max(0, 5 - base.getUTCDay()));
    else if (when === 'next week') followUpOn = add(7);
    else {
      const d = DAYS.findIndex((x) => when.includes(x));
      if (d >= 0) followUpOn = add(((d - base.getUTCDay()) + 7) % 7 || 7);
    }
  }
  return { urgent: !automated && URGENT.test(text), needsReply: !automated && QUESTION.test(text), commitments: automated ? [] : commitments, followUpOn: automated ? null : followUpOn };
}

/** Calendar conflicts: pairs of timed events that overlap. */
export function findConflicts<T extends { id: string; title: string; startsAt: string; endsAt: string | null; allDay?: boolean }>(events: T[]): { a: T; b: T }[] {
  const timed = events.filter((e) => !e.allDay).map((e) => ({ e, s: Date.parse(e.startsAt), f: Date.parse(e.endsAt ?? e.startsAt) || Date.parse(e.startsAt) + 3_600_000 })).sort((x, y) => x.s - y.s);
  const out: { a: T; b: T }[] = [];
  for (let i = 0; i < timed.length; i++) for (let j = i + 1; j < timed.length && timed[j]!.s < timed[i]!.f; j++) out.push({ a: timed[i]!.e, b: timed[j]!.e });
  return out;
}
