/**
 * QÉRA, Your Chief of Staff: the shapes shared by the API and the apps for the Chief of Staff dashboard, Plan,
 * Discover (QÉRA Pulse and the engagement features), Radar, Autopilot, Find My People, the Personal Lifestyle
 * Profile, Split the Bill, QÉRA plans and QÉRA Lens.
 *
 * The rules every screen keeps:
 *  - Status is honest. Something is "confirmed" only when a partner or Quintara has confirmed it; "bookable now" only
 *    when the app can book it directly; "on request" when a partner must reply; "suggestion" when nothing can be
 *    booked. "Consider it arranged" is said only of something confirmed.
 *  - QÉRA prepares; the member approves. Nothing is booked or paid without their yes.
 *  - Radar watches only sources Quintara is connected to, and says so where it is not.
 */
import { z } from 'zod';
import type { SitePhoto } from './index.ts';

/** QÉRA's brand, kept in one place. */
export const QERA_BRAND = {
  name: 'QÉRA',
  tagline: 'Your Chief of Staff.',
  positioning: 'Personal Agentic AI',
  slogan: 'Everyone deserves a Chief of Staff.',
  signature: 'Consider it arranged.',
  pillars: 'QÉRA KNOWS. QÉRA MANAGES. QÉRA DELIVERS.',
  endorsement: 'Powered by Quintara.',
  ask: 'What would you like me to handle?',
  proceed: 'Shall I proceed?',
} as const;

/** The seven principles each QÉRA capability serves. */
export const QERA_PRINCIPLES = ['Understand me', 'Anticipate for me', 'Think with me', 'Organise for me', 'Act for me', 'Connect me', 'Protect me'] as const;

export type CosStatus =
  | 'confirmed' | 'in_calendar' | 'bookable' | 'on_request' | 'suggestion'
  | 'awaiting_you' | 'awaiting_partner' | 'monitoring' | 'found' | 'needs_source' | 'declined' | 'ready' | 'passed';

/** One thing QÉRA shows: an experience, a partner, a service, a Maison piece, a person or a note. */
export interface CosCard {
  kind: 'experience' | 'partner' | 'service' | 'product' | 'member' | 'privilege' | 'note';
  id: string | null;
  title: string;
  subtitle: string;
  status: CosStatus;
  /** "From R 380 a person". Prices come from Quintara's own records, never estimated by a model. */
  price: string | null;
  /** Why QÉRA chose it, in a sentence. */
  why: string | null;
  /** A member privilege that applies. */
  perk: string | null;
  /** Where in the app it opens. */
  href: string | null;
  when: string | null;
  photo: SitePhoto | null;
  /** Path of a Maison piece's photograph on the API. */
  imagePath?: string | null;
  /** Words the app uses to choose a house photograph when there is no own photograph. */
  sceneHint: string;
}

export interface CosLine { id: string; title: string; detail: string; status: CosStatus; href: string | null; when?: string | null }

/** Something waiting on the member: a QÉRA proposal, an Autopilot shortlist or a Radar find. */
export interface CosApproval {
  id: string;
  source: 'proposal' | 'autopilot' | 'radar';
  eyebrow: string;
  title: string;
  detail: string;
  facts: [string, string][];
  items: CosCard[];
  /** For a proposal: what the member's yes does. */
  proposalId?: string;
}

/** The Chief of Staff dashboard. */
export interface ChiefDashboard {
  greeting: string;
  /** The time where the member is (HH:MM), and the part of the day, for the sky and the timeline. */
  time: string;
  daypart: 'dawn' | 'day' | 'dusk' | 'night';
  dateLabel: string;
  city: string;
  briefing: string;
  briefingMore: string | null;
  stats: { priorities: number; meetings: number; active: number; awaiting: number };
  attention: CosApproval[];
  priorities: CosLine[];
  meetings: CosLine[];
  calendarConnected: boolean;
  handling: CosLine[];
  completed: CosLine[];
  opportunities: CosCard[];
  plan: { key: string; name: string; status: string } | null;
  personalisationPaused: boolean;
}

/** Plan: Plan My Day and the generators. Each becomes a Quintara document that can be booked in one confirmation. */
export const PLAN_KINDS = ['day', 'weekend', '24h', 'date', 'surprise'] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
export const planRequestSchema = z.object({
  kind: z.enum(PLAN_KINDS),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  focus: z.string().trim().max(200).default(''),
  partySize: z.number().int().min(1).max(20).default(2),
  budgetMinor: z.number().int().min(0).max(100_000_000).optional(),
  who: z.enum(['Solo', 'Couple', 'Friends']).optional(),
  mood: z.enum(['Sophisticated', 'Adventurous', 'Romantic', 'Relaxed']).optional(),
});
export type PlanRequest = z.input<typeof planRequestSchema>;
export interface PlanTimelineItem { time: string; title: string; detail: string; status: CosStatus; ref?: { kind: 'experience' | 'partner' | 'service'; id: string } | null }
export interface PlanResult {
  kind: PlanKind;
  title: string;
  subtitle: string;
  days: { label: string; items: PlanTimelineItem[] }[];
  /** The Quintara document it was saved as, to book from or download. Null for a surprise not yet kept. */
  documentId: string | null;
  bookableLines: number;
  /** Of those, how many book at once (the rest are requests a partner answers). */
  bookableNow?: number;
  notes: string[];
  surprise?: CosCard | null;
}

/** Discover: QÉRA Pulse and the engagement features. */
export const MOMENTS = ['move', 'lastmin', 'less', 'gems', 'privileges', 'gift', 'dress', 'wrapped', 'culture', 'balance', 'executive', 'residence', 'mobility', 'sourcing', 'access', 'travel'] as const;
export type MomentKey = (typeof MOMENTS)[number];
export interface MomentResult {
  key: MomentKey;
  title: string;
  lede: string;
  cards: CosCard[];
  lines: CosLine[];
  /** Said plainly when QÉRA cannot do this yet, and why. */
  note: string | null;
  wrapped?: { year: number; stats: [string, string][]; favourite: string | null; highlight: string | null } | null;
}
export interface PulseResult { checkedAt: string; city: string; moments: { key: MomentKey; title: string; lede: string; count: number }[]; tonight: CosCard[] }

/* ---------- Radar ---------- */
export const WATCH_KINDS = ['experience_seats', 'experiences', 'partner_offers', 'maison', 'people', 'flights', 'property', 'other'] as const;
export type WatchKind = (typeof WATCH_KINDS)[number];
export const WATCH_KIND_LABEL: Record<WatchKind, string> = {
  experience_seats: 'Seats at a sold-out experience', experiences: 'New experiences', partner_offers: 'Partner offers and privileges', maison: 'Maison Quintara releases',
  people: 'People to meet', flights: 'Flights', property: 'Properties', other: 'Something else',
};
/** Sources Quintara is connected to. Anything else is kept, and said to need a source. */
export const WATCH_CONNECTED: Record<WatchKind, string | null> = {
  experience_seats: 'Quintara Experiences', experiences: 'Quintara Experiences', partner_offers: 'Quintara partners', maison: 'Maison Quintara', people: 'Members who opted in',
  flights: null, property: null, other: null,
};
export const watchInputSchema = z.object({
  kind: z.enum(WATCH_KINDS),
  label: z.string().trim().min(2, 'Say what to watch for').max(120),
  keywords: z.string().trim().max(200).default(''),
  experienceId: z.string().uuid().nullable().default(null),
  notify: z.enum(['app', 'app_whatsapp']).default('app'),
});
export type WatchInput = z.input<typeof watchInputSchema>;
export interface Watch { id: string; kind: WatchKind; label: string; keywords: string; source: string | null; status: 'active' | 'paused' | 'needs_source'; notify: 'app' | 'app_whatsapp'; lastCheckedAt: string | null; hits: WatchHit[]; createdAt: string }
export interface WatchHit { id: string; refKind: string; refId: string; title: string; detail: string; status: 'new' | 'seen' | 'dismissed' | 'acted'; foundAt: string; href: string | null }

/* ---------- Autopilot ---------- */
export const DELEGATION_KINDS = ['dining', 'fitness', 'dates', 'networking', 'getaway', 'experiences', 'culture', 'custom'] as const;
export type DelegationKind = (typeof DELEGATION_KINDS)[number];
export const DELEGATION_KIND_LABEL: Record<DelegationKind, string> = {
  dining: 'Organise my dinners', fitness: 'Keep me active', dates: 'Never let me miss an important date', networking: 'Find me networking opportunities',
  getaway: 'Plan a getaway', experiences: 'Keep me informed about Quintara experiences', culture: 'Keep me cultured', custom: 'Something else',
};
export const delegationInputSchema = z.object({
  kind: z.enum(DELEGATION_KINDS),
  instruction: z.string().trim().min(3, 'Say what QÉRA should handle').max(200),
  cadence: z.enum(['weekly', 'fortnightly', 'monthly']).default('weekly'),
  budgetMinor: z.number().int().min(0).max(100_000_000).nullable().default(null),
  notify: z.enum(['app', 'app_whatsapp', 'email']).default('app'),
  untilDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
});
export type DelegationInput = z.input<typeof delegationInputSchema>;
export interface DelegationRun { id: string; summary: string; items: CosCard[]; status: 'ready' | 'done' | 'dismissed' | 'nothing_found'; createdAt: string }
export interface Delegation { id: string; kind: DelegationKind; instruction: string; how: string; cadence: 'weekly' | 'fortnightly' | 'monthly'; budgetMinor: number | null; approval: 'always_ask'; notify: string; untilDate: string | null; isActive: boolean; nextRunAt: string; lastRunAt: string | null; latest: DelegationRun | null }

/* ---------- Personal Lifestyle Profile and QÉRA Social ---------- */
export interface ProfileSettings {
  personalisationPaused: boolean;
  socialOptIn: boolean; socialShowCompany: boolean; socialVisitors: boolean; socialInterests: string[]; socialObjective: string;
  /** Show my interests to those I am suggested to. */
  socialShowInterests: boolean;
  /** For visitors: where they are visiting from, e.g. "London". */
  socialFrom: string;
  currency: string; language: 'en' | 'fr' | 'de' | 'es' | 'pt';
  arrivalDate: string | null; departureDate: string | null; stayArea: string;
}
export const profileSettingsSchema = z.object({
  personalisationPaused: z.boolean(), socialOptIn: z.boolean(), socialShowCompany: z.boolean(), socialVisitors: z.boolean(),
  socialInterests: z.array(z.string().trim().min(2).max(40)).max(12), socialObjective: z.string().trim().max(200),
  socialShowInterests: z.boolean(), socialFrom: z.string().trim().max(80),
  currency: z.enum(['ZAR', 'GBP', 'EUR', 'USD', 'AED', 'CHF']), language: z.enum(['en', 'fr', 'de', 'es', 'pt']),
  arrivalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), stayArea: z.string().trim().max(80),
}).partial();
export interface LifestyleProfileItem { id: string; group: string; kind: string; label: string; detail: string; date: string | null; inUse: boolean; sensitive: boolean; source: 'member' | 'qera' }
export interface LifestyleProfile { settings: ProfileSettings; items: LifestyleProfileItem[]; suggestions: { kind: string; label: string; reason: string }[]; plans: QeraPlan[]; myPlan: string | null; rates: FxRate[] }
/**
 * Someone QÉRA suggests. `kind` says whether they are a member or a visitor (a guest account in town for a while).
 * Members among themselves are introduced through connections; anything involving a visitor through an introduction
 * that the other person accepts. Contact details appear only once both have agreed.
 */
export interface PersonMatch {
  /** The member's id for members; an opaque id for visitors. */
  id: string;
  /** Kept for older clients: the same as `id` for members. */
  memberId: string;
  kind: 'member' | 'visitor';
  name: string; initials: string;
  /** "Founder, fintech · Sea Point", or "Visiting from Lyon · arrived last week". */
  role: string;
  /** What they are into, when they chose to show it. */
  interests: string[];
  reasons: string[];
  requested: boolean;
  /** Both have agreed: how to reach each other. */
  connected?: { email: string } | null;
}
/** An introduction someone has asked for, waiting for this person's answer. */
export interface IntroRequest { id: string; kind: 'member' | 'visitor'; name: string; initials: string; role: string; interests: string[]; note: string; createdAt: string }
export interface PeopleResult {
  optedIn: boolean;
  /** Who is asking: a member, or a visitor. */
  audience: 'member' | 'visitor';
  matches: PersonMatch[];
  /** Introductions waiting for an answer. */
  incoming: IntroRequest[];
  /** Introductions both have agreed to, with how to reach each other. */
  connected: PersonMatch[];
  groups: CosCard[];
  /** Visitors and newcomers who have opted in and arrived in the last 30 days. */
  newcomers: { count: number; seen: boolean; detail: string };
  note: string | null;
}

/* ---------- Split the Bill ---------- */
export const splitInputSchema = z.object({
  title: z.string().trim().min(2).max(120),
  totalMinor: z.number().int().min(100).max(1_000_000_000),
  guests: z.array(z.string().trim().min(1).max(60)).min(2).max(30),
});
export interface Split { id: string; title: string; totalMinor: number; currency: string; guests: { name: string; shareMinor: number; paid: boolean }[]; createdAt: string }

/* ---------- Plans and rates ---------- */
export interface QeraPlan { key: 'essential' | 'plus' | 'elite' | 'enterprise'; name: string; priceMinor: number | null; period: string; features: string[]; includedWith: string; status: 'proposed' | 'approved' | 'active' | 'retired'; approvedAt: string | null; limits?: Record<string, number | boolean> }
export interface FxRate { currency: string; zarPerUnit: number; asOf: string }

/* ---------- Lens ---------- */
export const LENS_MODES = ['menu', 'outfit', 'landmark', 'invitation', 'other'] as const;
export const lensInputSchema = z.object({
  mode: z.enum(LENS_MODES),
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  data: z.string().min(100).max(7_000_000),
  question: z.string().trim().max(300).default(''),
});
export interface LensResult { available: boolean; answer: string; cards: CosCard[] }

/** The member's log: everything QÉRA has done for them. */
export interface QeraActivityItem { id: string; kind: string; text: string; at: string }
