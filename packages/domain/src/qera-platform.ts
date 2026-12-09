/**
 * The QÉRA platform: the Cape Town Intelligence Engine (city records with their source, verification and freshness,
 * joined in a knowledge graph), personas, the Life Manager, QÉRA Resolve, QÉRA Command, Visitor Passes, feature flags
 * and entitlements by plan. Shared by the API, the web app and the console.
 *
 * The rules that matter most:
 *  - Every time-sensitive record carries its source, its verification status and when it was last updated. A record
 *    past its freshness window is "stale" and is said to be so; an unverified record is never presented as fact.
 *  - Arrangements move through proposed → pending → approved → confirmed → completed, and each step is set only when
 *    it has actually happened. Nothing is said to be booked, paid or done that was not.
 *  - Emergency and safety information is open to everyone, whatever their plan, signed in or not.
 */
import { z } from 'zod';

/* ---------- The twelve domains of City Intelligence ---------- */
export const CITY_DOMAINS = ['dining', 'mobility', 'city_services', 'wellness', 'weather', 'events', 'property', 'business', 'community', 'safety', 'shopping', 'travel'] as const;
export type CityDomain = (typeof CITY_DOMAINS)[number];
export const CITY_DOMAIN_LABEL: Record<CityDomain, string> = {
  dining: 'Dining', mobility: 'Mobility', city_services: 'City Services', wellness: 'Wellness', weather: 'Weather', events: 'Events',
  property: 'Property', business: 'Business', community: 'Community', safety: 'Safety', shopping: 'Shopping', travel: 'Travel',
};
export const CITY_DOMAIN_LINE: Record<CityDomain, string> = {
  dining: 'Restaurants, menus, hours and reservations', mobility: 'Traffic, road closures, MyCiTi and the airport', city_services: 'Water, electricity, refuse and municipal notices',
  wellness: 'Gyms, spas, clinics and wellbeing', weather: 'Wind, beaches and what the day allows', events: 'Festivals, exhibitions, sport and entertainment',
  property: 'Neighbourhoods, accommodation and living', business: 'Coworking, conferences and professional life', community: 'People, groups and local life',
  safety: 'Official alerts, emergency contacts and guidance', shopping: 'Markets, boutiques and essentials', travel: 'Attractions, tours and getting around',
};

export const CITY_KINDS = ['notice', 'weather', 'place', 'restaurant', 'event', 'provider', 'workspace', 'accommodation', 'attraction', 'neighbourhood', 'guidance', 'emergency', 'transport'] as const;
export type CityKind = (typeof CITY_KINDS)[number];
export const CITY_KIND_LABEL: Record<CityKind, string> = {
  notice: 'Notice', weather: 'Weather', place: 'Place', restaurant: 'Restaurant', event: 'Event', provider: 'Service provider', workspace: 'Workspace',
  accommodation: 'Accommodation', attraction: 'Attraction', neighbourhood: 'Neighbourhood', guidance: 'Guidance', emergency: 'Emergency contact', transport: 'Transport',
};
/** Categories of notices and of household and personal service providers. */
export const NOTICE_CATEGORIES = ['water', 'electricity', 'load_shedding', 'refuse', 'traffic', 'road_closure', 'public_transport', 'airport', 'safety', 'weather', 'beach', 'municipal'] as const;
export const PROVIDER_CATEGORIES = ['plumber', 'electrician', 'handyman', 'locksmith', 'housekeeping', 'laundry', 'groceries', 'private_chef', 'gardening', 'pool', 'pest_control', 'courier', 'roadside', 'vehicle_service', 'medical', 'dentist', 'pharmacy', 'connectivity', 'legal', 'tax', 'immigration', 'relocation', 'moving', 'fitness', 'childcare'] as const;
export const CATEGORY_LABEL: Record<string, string> = {
  water: 'Water', electricity: 'Electricity', load_shedding: 'Load-shedding', refuse: 'Refuse collection', traffic: 'Traffic', road_closure: 'Road closure', public_transport: 'Public transport',
  airport: 'Airport', safety: 'Safety', weather: 'Weather', beach: 'Beaches', municipal: 'Municipal notice',
  plumber: 'Plumber', electrician: 'Electrician', handyman: 'Handyman', locksmith: 'Locksmith', housekeeping: 'Housekeeping', laundry: 'Laundry', groceries: 'Groceries',
  private_chef: 'Private chef', gardening: 'Gardening', pool: 'Pool care', pest_control: 'Pest control', courier: 'Courier', roadside: 'Roadside assistance',
  vehicle_service: 'Vehicle servicing', medical: 'Doctor', dentist: 'Dentist', pharmacy: 'Pharmacy', connectivity: 'Internet and eSIM', legal: 'Legal', tax: 'Tax',
  immigration: 'Immigration', relocation: 'Relocation', moving: 'Moving', fitness: 'Fitness', childcare: 'Childcare',
};

export type Verification = 'unverified' | 'verified' | 'disputed' | 'retired';
/** How current a record is: verified and within its window; stale (verified once, now past it); or unverified. */
export type Freshness = 'current' | 'stale' | 'unverified' | 'expired';
export const FRESHNESS_LABEL: Record<Freshness, string> = { current: 'Verified', stale: 'Needs re-checking', unverified: 'Not yet verified', expired: 'Ended' };

export interface CityEntity {
  id: string;
  domain: CityDomain;
  kind: CityKind;
  category: string;
  name: string;
  summary: string;
  body: string;
  attributes: Record<string, unknown>;
  area: string;
  lat: number | null; lng: number | null;
  tags: string[];
  phone: string; email: string; website: string; address: string;
  partnerId: string | null;
  severity: 'info' | 'advisory' | 'warning' | 'critical';
  audience: 'everyone' | 'members';
  source: { key: string; name: string; url: string; trusted: boolean };
  verification: Verification;
  verifiedAt: string | null;
  freshnessDays: number;
  validFrom: string | null; validUntil: string | null;
  updatedAt: string;
  /** Computed from verification, the freshness window and validity. */
  freshness: Freshness;
  /** Related records from the knowledge graph (names only, for context). */
  related?: { id: string; name: string; kind: CityKind; relation: string }[];
  /** For service providers: how they have done on QÉRA Resolve requests. */
  reliability?: { completed: number; rating: number | null } | null;
}

export function freshnessOf(e: { verification: Verification; verifiedAt: string | null; updatedAt: string; freshnessDays: number; validUntil: string | null }, now = Date.now()): Freshness {
  if (e.validUntil && Date.parse(e.validUntil) < now) return 'expired';
  if (e.verification !== 'verified' || !e.verifiedAt) return 'unverified';
  const checked = Math.max(Date.parse(e.verifiedAt), Date.parse(e.updatedAt) || 0);
  return now - checked > e.freshnessDays * 86_400_000 ? 'stale' : 'current';
}

const optionalUrl = z.union([z.literal(''), z.url().max(300)]).default('');
export const cityEntityInputSchema = z.object({
  domain: z.enum(CITY_DOMAINS),
  kind: z.enum(CITY_KINDS),
  category: z.string().trim().max(40).default(''),
  name: z.string().trim().min(2, 'Name it').max(160),
  summary: z.string().trim().max(600).default(''),
  body: z.string().trim().max(6000).default(''),
  attributes: z.record(z.string(), z.unknown()).default({}),
  area: z.string().trim().max(80).default(''),
  lat: z.number().min(-90).max(90).nullable().default(null),
  lng: z.number().min(-180).max(180).nullable().default(null),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  phone: z.string().trim().max(40).default(''),
  email: z.union([z.literal(''), z.email().max(200)]).default(''),
  website: optionalUrl,
  address: z.string().trim().max(300).default(''),
  partnerId: z.uuid().nullable().default(null),
  severity: z.enum(['info', 'advisory', 'warning', 'critical']).default('info'),
  audience: z.enum(['everyone', 'members']).default('everyone'),
  sourceName: z.string().trim().min(2, 'Say where this comes from').max(120).default('Quintara'),
  sourceUrl: z.union([z.literal(''), z.url().max(500)]).default(''),
  freshnessDays: z.number().int().min(1).max(3650).default(90),
  validFrom: z.iso.datetime({ offset: true }).nullable().default(null),
  validUntil: z.iso.datetime({ offset: true }).nullable().default(null),
  verify: z.boolean().default(false),
});
export type CityEntityInput = z.input<typeof cityEntityInputSchema>;

export interface CitySource { key: string; name: string; kind: 'api' | 'feed' | 'manual' | 'partner'; url: string; trusted: boolean; status: 'active' | 'not_configured' | 'pending_agreement' | 'paused' | 'error'; everyMinutes: number; lastRunAt: string | null; lastOkAt: string | null; lastError: string; records: number; notes: string }
export const SOURCE_STATUS_LABEL: Record<CitySource['status'], string> = { active: 'Live', not_configured: 'Needs configuring', pending_agreement: 'Needs an agreement', paused: 'Paused', error: 'Failing' };

/** What the weather means for the day, worked out from the forecast (never stated as an official warning). */
export interface Outdoors { beach: 'good' | 'fair' | 'poor'; hiking: 'good' | 'fair' | 'poor'; cableway: 'likely_open' | 'check' | 'likely_closed'; reasons: string[] }
export function outdoorsFrom(w: { temperatureC: number; windKmh: number; gustKmh: number; precipitationMm: number; rainChance?: number | null }): Outdoors {
  const reasons: string[] = [];
  const wet = w.precipitationMm > 0.3 || (w.rainChance ?? 0) >= 60;
  if (wet) reasons.push('Rain is expected');
  if (w.gustKmh >= 50) reasons.push(`Gusts up to ${Math.round(w.gustKmh)} km/h`);
  else if (w.windKmh >= 30) reasons.push(`A strong wind of ${Math.round(w.windKmh)} km/h`);
  if (w.temperatureC < 18) reasons.push(`Cool, ${Math.round(w.temperatureC)}°C`);
  const beach = wet || w.windKmh >= 35 || w.temperatureC < 18 ? 'poor' : w.windKmh >= 22 || w.temperatureC < 22 ? 'fair' : 'good';
  const hiking = wet || w.gustKmh >= 60 ? 'poor' : w.gustKmh >= 40 ? 'fair' : 'good';
  const cableway = w.gustKmh >= 55 || wet ? 'likely_closed' : w.gustKmh >= 40 ? 'check' : 'likely_open';
  return { beach, hiking, cableway, reasons };
}

/* ---------- Personas ---------- */
export const PERSONAS = ['resident', 'visitor', 'nomad'] as const;
export type Persona = (typeof PERSONAS)[number];
export const PERSONA_COPY: Record<Persona, { title: string; line: string; focus: string }> = {
  resident: { title: 'Cape Town Resident', line: 'Your life, organised.', focus: 'Household, neighbourhood, personal administration and everyday life.' },
  visitor: { title: 'International Visitor', line: 'Experience Cape Town effortlessly.', focus: 'Arrival, itineraries, dining, transport and the city at its best.' },
  nomad: { title: 'Digital Nomad', line: 'Make Cape Town your home.', focus: 'Accommodation, workspaces, professional life and settling in.' },
};
export const personaSchema = z.object({ persona: z.enum(PERSONAS), homeArea: z.string().trim().max(80).default('') });

/* ---------- The Life Manager ---------- */
export const LIFE_KINDS = ['task', 'renewal', 'appointment', 'household', 'routine', 'travel', 'admin', 'journey', 'landing'] as const;
export type LifeKind = (typeof LIFE_KINDS)[number];
export const LIFE_KIND_LABEL: Record<LifeKind, string> = { task: 'Task', renewal: 'Renewal', appointment: 'Appointment', household: 'Household', routine: 'Routine', travel: 'Travel', admin: 'Administration', journey: 'Journey', landing: 'Landing' };
export const RECURRENCES = ['none', 'weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly'] as const;
export type Recurrence = (typeof RECURRENCES)[number];
export const RECUR_LABEL: Record<Recurrence, string> = { none: 'Once', weekly: 'Every week', fortnightly: 'Every two weeks', monthly: 'Every month', quarterly: 'Every three months', yearly: 'Every year' };
export interface LifeItem {
  id: string; kind: LifeKind; title: string; notes: string; category: string;
  dueAt: string | null; recur: Recurrence; remindDays: number;
  status: 'open' | 'done' | 'skipped' | 'archived'; doneAt: string | null;
  source: 'member' | 'qera' | 'programme'; programme: 'journey' | 'landing' | null; stepKey: string | null;
  createdAt: string;
  /** Computed: overdue, due today, this week, later, or no date. */
  when: 'overdue' | 'today' | 'week' | 'later' | 'undated' | 'done';
}
export const lifeItemSchema = z.object({
  kind: z.enum(LIFE_KINDS).default('task'),
  title: z.string().trim().min(2, 'What is it?').max(160),
  notes: z.string().trim().max(1000).default(''),
  category: z.string().trim().max(40).default(''),
  dueAt: z.iso.datetime({ offset: true }).nullable().default(null),
  recur: z.enum(RECURRENCES).default('none'),
  remindDays: z.number().int().min(0).max(90).default(1),
});
export const lifeItemUpdateSchema = z.object({
  status: z.enum(['open', 'done', 'skipped', 'archived']).optional(),
  title: z.string().trim().min(2).max(160).optional(),
  notes: z.string().trim().max(1000).optional(),
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
  recur: z.enum(RECURRENCES).optional(),
  minutesSaved: z.number().int().min(0).max(6000).optional(),
});
/** Ready-made responsibilities for personal administration and the home. */
export const LIFE_TEMPLATES: { key: string; kind: LifeKind; title: string; category: string; recur: Recurrence; remindDays: number }[] = [
  { key: 'vehicle-service', kind: 'admin', title: 'Vehicle service', category: 'vehicle', recur: 'yearly', remindDays: 14 },
  { key: 'licence-disc', kind: 'renewal', title: 'Vehicle licence disc renewal', category: 'vehicle', recur: 'yearly', remindDays: 21 },
  { key: 'drivers-licence', kind: 'renewal', title: 'Driving licence card renewal', category: 'licence', recur: 'none', remindDays: 60 },
  { key: 'insurance', kind: 'renewal', title: 'Insurance renewal', category: 'insurance', recur: 'yearly', remindDays: 30 },
  { key: 'subscription', kind: 'renewal', title: 'Subscription renewal', category: 'subscription', recur: 'monthly', remindDays: 3 },
  { key: 'housekeeping', kind: 'household', title: 'Housekeeping', category: 'housekeeping', recur: 'weekly', remindDays: 1 },
  { key: 'groceries', kind: 'household', title: 'Grocery delivery', category: 'groceries', recur: 'weekly', remindDays: 1 },
  { key: 'pool', kind: 'household', title: 'Pool service', category: 'pool', recur: 'fortnightly', remindDays: 1 },
  { key: 'geyser', kind: 'household', title: 'Geyser and plumbing check', category: 'plumber', recur: 'yearly', remindDays: 14 },
  { key: 'smoke', kind: 'household', title: 'Test smoke alarms and the security system', category: 'safety', recur: 'quarterly', remindDays: 3 },
];

/** QÉRA Journey: before arrival, on arrival, the stay and departure, timed from the stay's dates. */
export const JOURNEY_STEPS: { key: string; title: string; notes: string; offsetDays: number; from: 'arrival' | 'departure' }[] = [
  { key: 'entry', title: 'Check entry requirements for South Africa', notes: 'Visa rules, passport validity (30 days beyond departure, two blank pages) and any health requirements. Check the official Department of Home Affairs guidance.', offsetDays: -30, from: 'arrival' },
  { key: 'stay', title: 'Confirm where you are staying', notes: 'Accommodation booked, with the address shared with QÉRA so it can plan around it.', offsetDays: -21, from: 'arrival' },
  { key: 'itinerary', title: 'Plan your days', notes: 'Ask QÉRA for a plan around your interests, kept as a document you can follow.', offsetDays: -14, from: 'arrival' },
  { key: 'reservations', title: 'Make the reservations that book out', notes: 'Popular restaurants, Robben Island and the Table Mountain cableway book out in summer.', offsetDays: -10, from: 'arrival' },
  { key: 'transfer', title: 'Arrange the airport transfer', notes: 'A chauffeur who meets you at arrivals; ask QÉRA to request one.', offsetDays: -5, from: 'arrival' },
  { key: 'currency', title: 'Sort out money', notes: 'Cards are widely accepted; carry a little cash for tips and car guards. QÉRA shows prices in your currency for reference.', offsetDays: -3, from: 'arrival' },
  { key: 'esim', title: 'Get connected: eSIM or local SIM', notes: 'An eSIM before you fly, or a local SIM at the airport (bring your passport for RICA registration).', offsetDays: -2, from: 'arrival' },
  { key: 'arrive', title: 'Arrive and check in', notes: 'QÉRA tracks your transfer and your check-in time.', offsetDays: 0, from: 'arrival' },
  { key: 'orientation', title: 'Your first evening: get your bearings', notes: 'A short orientation: the neighbourhood, getting around after dark, and the numbers to know.', offsetDays: 0, from: 'arrival' },
  { key: 'checkout', title: 'Check out and settle anything outstanding', notes: 'Bills, returns and anything QÉRA is still arranging.', offsetDays: -1, from: 'departure' },
  { key: 'departure-transfer', title: 'Transfer to the airport', notes: 'Leave three hours before an international flight.', offsetDays: 0, from: 'departure' },
  { key: 'summary', title: 'Your trip, remembered', notes: 'QÉRA keeps a summary of where you went and what you loved, for next time.', offsetDays: 1, from: 'departure' },
];

/** QÉRA Landing: a 30-day programme to settle into Cape Town. */
export const LANDING_STEPS: { key: string; day: number; title: string; notes: string }[] = [
  { key: 'neighbourhood', day: 1, title: 'Choose your neighbourhood', notes: 'Compare Sea Point, Gardens, Woodstock, Observatory, Green Point and the Southern Suburbs for commute, cost and feel. Ask QÉRA to compare.' },
  { key: 'connectivity', day: 2, title: 'Get connected', notes: 'A local SIM or eSIM (RICA needs your passport and proof of address) and fibre at home; check backup power for load-shedding.' },
  { key: 'workspace', day: 3, title: 'Find your workspace', notes: 'Use Work Anywhere to compare coworking spaces by Wi-Fi, backup power and price.' },
  { key: 'accommodation', day: 5, title: 'Secure a furnished apartment or coliving', notes: 'Short lets first, then a lease once you know the area. Never pay a deposit before viewing or a verified agent.' },
  { key: 'banking', day: 7, title: 'Banking and payments', notes: 'What you can do as a non-resident, and the documents banks ask for.' },
  { key: 'fitness', day: 8, title: 'Fitness and wellbeing', notes: 'A gym, a running route and a doctor you can call.' },
  { key: 'immigration', day: 10, title: 'Check your visa and the remote-work rules', notes: 'Read the official guidance on visas and the remote work visa; QÉRA refers you to a qualified immigration practitioner for advice.' },
  { key: 'tax', day: 12, title: 'Understand your tax position', notes: 'General information only; QÉRA refers you to a registered tax practitioner for advice on your circumstances.' },
  { key: 'network', day: 14, title: 'Meet people', notes: 'Business events, founder communities and members who welcome newcomers, in Find my people.' },
  { key: 'household', day: 18, title: 'Set up your household routine', notes: 'Housekeeping, laundry and grocery delivery, as recurring arrangements.' },
  { key: 'transport', day: 21, title: 'Getting around', notes: 'MyCiTi, ride-hailing, renting or buying a car, and parking near your workspace.' },
  { key: 'review', day: 30, title: 'Your first month, reviewed', notes: 'What is working, what to change, and the routines QÉRA keeps for you from here.' },
];

/* ---------- QÉRA Resolve ---------- */
export const RESOLVE_SCENARIOS = ['household_repair', 'urgent_repair', 'travel_disruption', 'lost_passport', 'vehicle_breakdown', 'connectivity', 'reservation_cancelled', 'accommodation', 'medical', 'courier', 'household_service', 'workspace', 'other'] as const;
export type ResolveScenario = (typeof RESOLVE_SCENARIOS)[number];
export const SCENARIO_COPY: Record<ResolveScenario, { title: string; provider: string | null; guidance: string }> = {
  household_repair: { title: 'Household maintenance', provider: 'handyman', guidance: 'Describe what needs fixing and where; photos help the provider quote.' },
  urgent_repair: { title: 'Urgent repair (burst geyser, leak, no power)', provider: 'plumber', guidance: 'If water is flooding, close the main stopcock; for an electrical fault, switch off at the board. Then we find someone now.' },
  travel_disruption: { title: 'Flight cancelled or delayed', provider: null, guidance: 'Keep your booking reference. Your airline must offer rebooking; we check alternatives and rearrange transfers and reservations.' },
  lost_passport: { title: 'Lost or stolen passport', provider: null, guidance: 'Report it at the nearest police station (SAPS) for a case number, then contact your embassy or consulate for an emergency travel document.' },
  vehicle_breakdown: { title: 'Vehicle breakdown', provider: 'roadside', guidance: 'Stay with the vehicle if it is safe; on a highway, move behind the barrier. Call your insurer’s roadside line if you have one.' },
  connectivity: { title: 'Internet or connectivity down', provider: 'connectivity', guidance: 'Check your provider’s status page and whether it is load-shedding; we find a workspace with backup power meanwhile.' },
  reservation_cancelled: { title: 'A reservation was cancelled', provider: null, guidance: 'We find an alternative of the same standard, at the same time if we can.' },
  accommodation: { title: 'A problem with your accommodation', provider: null, guidance: 'Tell your host first in writing; we help you escalate, or find somewhere else.' },
  medical: { title: 'A doctor or medical appointment (not an emergency)', provider: 'medical', guidance: 'For anything serious, call 10177 or 112 now. Otherwise we find a verified practice that can see you.' },
  courier: { title: 'An urgent delivery or courier', provider: 'courier', guidance: 'Tell us what, from where and by when.' },
  household_service: { title: 'Arrange a household service', provider: 'housekeeping', guidance: 'Housekeeping, laundry, groceries or a private chef, once or on a schedule.' },
  workspace: { title: 'Book a workspace', provider: null, guidance: 'Tell us when, where and what you need: calls, quiet, backup power.' },
  other: { title: 'Something else', provider: null, guidance: 'Describe it; your Lifestyle Curator takes it from here.' },
};
export const CASE_STATUSES = ['new', 'finding_providers', 'quotes_ready', 'approved', 'scheduled', 'in_progress', 'completed', 'cancelled', 'escalated'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  new: 'Received', finding_providers: 'Finding providers', quotes_ready: 'Quotes ready for you', approved: 'You approved', scheduled: 'Scheduled',
  in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled', escalated: 'With your Lifestyle Curator',
};
/** The tracker's stages, in order. */
export const CASE_STAGES: CaseStatus[] = ['new', 'finding_providers', 'quotes_ready', 'approved', 'scheduled', 'completed'];
export interface CaseQuote { id: string; providerId: string | null; providerName: string; amountMinor: number | null; currency: string; available: string; notes: string; status: 'requested' | 'received' | 'accepted' | 'declined' | 'withdrawn'; verified: boolean }
export interface CaseEvent { id: string; actor: 'member' | 'staff' | 'qera' | 'provider'; status: string | null; note: string; createdAt: string }
export interface ResolveCase {
  id: string; scenario: ResolveScenario; title: string; details: string; area: string; urgency: 'routine' | 'soon' | 'urgent';
  status: CaseStatus; scheduledFor: string | null; completedAt: string | null; rating: number | null; createdAt: string; updatedAt: string;
  provider: { id: string; name: string; phone: string } | null;
  quotes: CaseQuote[]; events: CaseEvent[];
  /** Verified providers QÉRA found for this request (shown before quotes arrive). */
  matches: { id: string; name: string; area: string; rating: number | null }[];
  /** For staff only. */
  member?: { name: string; email: string };
}
export const caseInputSchema = z.object({
  scenario: z.enum(RESOLVE_SCENARIOS),
  title: z.string().trim().min(3, 'Say what has happened').max(160),
  details: z.string().trim().max(3000).default(''),
  area: z.string().trim().max(80).default(''),
  urgency: z.enum(['routine', 'soon', 'urgent']).default('routine'),
});

/**
 * Words that mean someone may be in danger now. QÉRA answers these at once with the emergency numbers, before any
 * conversation about arranging anything.
 */
const EMERGENCY = /\b(emergency(?! (plumber|electrician|locksmith|repair|dentist|vet|services? (number|contact)))|ambulance|heart attack|can'?t breathe|cannot breathe|not breathing|unconscious|bleeding badly|bleeding heavily|overdose|having a stroke|seizure|choking|suicid|kill myself|on fire|house is burning|fire in (my|the|our)|smoke everywhere|break-?in|breaking in|intruder|being robbed|robbed at|hijack|been attacked|being attacked|assaulted|gunpoint|has a gun|stabbed|drowning|shark attack|lost on the mountain|stuck on the mountain|raped|kidnap)/i;
export const isEmergency = (text: string) => EMERGENCY.test(text);
/** The official numbers, kept in the city records (Safety) and here as the fallback that is always there. */
export const EMERGENCY_NUMBERS: { name: string; number: string; when: string }[] = [
  { name: 'Any emergency, from a mobile', number: '112', when: 'Free from any mobile phone, even without airtime' },
  { name: 'Police (SAPS)', number: '10111', when: 'Crime in progress, break-ins, hijacking' },
  { name: 'Ambulance', number: '10177', when: 'Medical emergencies' },
  { name: 'City of Cape Town emergency', number: '107 (landline) or 021 480 7700 (mobile)', when: 'Fire, rescue and all City emergencies' },
  { name: 'Sea rescue (NSRI)', number: '087 094 9774', when: 'Emergencies at sea or on the coast' },
  { name: 'Mountain rescue (Wilderness Search and Rescue)', number: '021 937 0300', when: 'Lost or injured on Table Mountain or the mountains' },
];
export const EMERGENCY_REPLY = `This sounds like an emergency. Please call for help now: 112 from any mobile, 10111 for the police, 10177 for an ambulance, or the City of Cape Town on 107 from a landline or 021 480 7700 from a mobile. For the sea, NSRI 087 094 9774; on the mountain, 021 937 0300. Once you are safe, I can help with everything that follows.`;

/* ---------- QÉRA Command ---------- */
export const STEP_STATUSES = ['proposed', 'pending', 'approved', 'confirmed', 'completed', 'declined', 'cancelled'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];
export const STEP_STATUS_LABEL: Record<StepStatus, string> = { proposed: 'Proposed', pending: 'Pending with the provider', approved: 'Approved by you', confirmed: 'Confirmed', completed: 'Completed', declined: 'Declined', cancelled: 'Cancelled' };
export interface CommandStep { id: string; position: number; kind: 'transfer' | 'accommodation' | 'dining' | 'experience' | 'weather' | 'itinerary' | 'other'; title: string; detail: string; status: StepStatus; link: { type: string; id: string } | null }
export interface QeraCommand { id: string; instruction: string; title: string; startsOn: string | null; partySize: number; status: 'proposed' | 'approved' | 'in_progress' | 'completed' | 'cancelled'; steps: CommandStep[]; createdAt: string }
export const commandInputSchema = z.object({
  instruction: z.string().trim().min(5).max(1000),
  startsOn: z.iso.date().nullable().default(null),
  partySize: z.number().int().min(1).max(50).default(2),
  arrivingFrom: z.string().trim().max(80).default(''),
});

/* ---------- Visitor Pass ---------- */
export const PASS_DAYS = [1, 3, 7, 14, 30] as const;
export interface PassProduct { id: string; days: number; name: string; priceMinor: number | null; currency: string; inclusions: string[]; status: 'proposed' | 'approved' | 'active' | 'retired'; approvedAt: string | null }
export interface VisitorPass { id: string; productName: string; days: number; startsAt: string; endsAt: string; status: 'pending' | 'active' | 'expired' | 'cancelled' }
export const passProductSchema = z.object({
  name: z.string().trim().min(2).max(80),
  priceMinor: z.number().int().min(0).max(100_000_000).nullable(),
  inclusions: z.array(z.string().trim().min(2).max(160)).max(20),
  status: z.enum(['proposed', 'approved', 'active', 'retired']),
});

/* ---------- Feature flags and entitlements ---------- */
export const QERA_FEATURES = ['city_intel', 'onboarding', 'life_manager', 'daily', 'journey', 'landing', 'work_anywhere', 'resolve', 'command', 'visitor_pass', 'membership_catalogue', 'plus_sales', 'passport_sales', 'residency_sales', 'lifestyle_credits', 'affiliates',
  // The launch capabilities (see qera-launch.ts) and those paused for launch.
  'agenda', 'communications', 'delegate', 'memory', 'concierge', 'voice', 'lifestyle', 'find_my_people', 'documents', 'web_research', 'lens', 'autopilot', 'radar', 'splits', 'whatsapp'] as const;
/** Releases that are not QÉRA capabilities but sales channels: not part of any plan's entitlements. */
const CHANNELS = ['membership_catalogue', 'plus_sales', 'passport_sales', 'residency_sales', 'lifestyle_credits', 'affiliates'] as const;
export type QeraFeature = (typeof QERA_FEATURES)[number];
export interface FeatureFlag { key: QeraFeature; enabled: boolean; audience: 'everyone' | 'members' | 'staff'; note: string; updatedAt: string }

/**
 * What each QÉRA plan includes, aligned with Quintara Access (Essential), Plus and Private (Elite). Existing plans and
 * prices are unchanged; this only says which of the new capabilities each one opens. Safety is open to all.
 */
export type PlanKey = 'essential' | 'plus' | 'elite' | 'enterprise';
const LAUNCH_CORE: QeraFeature[] = ['daily', 'agenda', 'communications', 'delegate', 'memory', 'concierge', 'voice', 'lifestyle', 'find_my_people', 'city_intel', 'onboarding', 'life_manager', 'resolve', 'visitor_pass'];
const PAUSED: QeraFeature[] = ['documents', 'web_research', 'lens', 'autopilot', 'radar', 'splits', 'whatsapp', 'journey', 'landing', 'work_anywhere'];
/**
 * The default entitlements by plan (the Admin Console's per-feature tiers take precedence once set). Every plan has
 * the launch capabilities; Plus and Executive add multi-step instructions and higher limits.
 */
export const ENTITLEMENTS: Record<PlanKey, QeraFeature[]> = {
  essential: [...LAUNCH_CORE, ...PAUSED, ...CHANNELS],
  plus: [...LAUNCH_CORE, 'command', ...PAUSED, ...CHANNELS],
  elite: [...LAUNCH_CORE, 'command', ...PAUSED, ...CHANNELS],
  enterprise: [...LAUNCH_CORE, 'command', ...PAUSED, ...CHANNELS],
};
/** Limits that differ by plan, rather than whole features. */
export const PLAN_LIMITS: Record<PlanKey, { openCases: number; lifeItems: number; priority: boolean }> = {
  essential: { openCases: 2, lifeItems: 40, priority: false },
  plus: { openCases: 6, lifeItems: 300, priority: false },
  elite: { openCases: 20, lifeItems: 1000, priority: true },
  enterprise: { openCases: 50, lifeItems: 5000, priority: true },
};

/* ---------- QÉRA Daily and the Life Manager overview ---------- */
export interface CityToday {
  weather: { summary: string; temperatureC: number; windKmh: number; gustKmh: number; outdoors: Outdoors; source: string; updatedAt: string } | null;
  notices: CityEntity[];
  area: string;
}
export interface LifeOverview {
  persona: Persona | null; homeArea: string; plan: PlanKey;
  overdue: LifeItem[]; today: LifeItem[]; week: LifeItem[]; later: LifeItem[]; undated: LifeItem[]; done: LifeItem[];
  cases: ResolveCase[]; commands: QeraCommand[];
  programmes: { journey: { started: boolean; total: number; done: number }; landing: { started: boolean; total: number; done: number } };
  limits: { openCases: number; lifeItems: number; priority: boolean };
}

/* ---------- Analytics for the console ---------- */
export interface QeraImpact {
  period: { from: string; to: string };
  activeUsers: number;
  /** The primary indicator: real-world responsibilities completed, per active user. */
  completedPerActiveUser: number;
  completed: { bookings: number; partnerBookings: number; serviceRequests: number; cases: number; lifeItems: number; commandSteps: number; total: number };
  taskCompletionRate: number | null;
  minutesSaved: { estimated: number; reported: number };
  satisfaction: { caseRating: number | null; replyHelpful: number | null; responses: number };
  providers: { verified: number; integratedPartners: number; withOutcomes: number; reliability: { name: string; completed: number; rating: number | null }[] };
  failed: { requests: number; resolutionRate: number | null };
  unauthorisedTransactions: number;
  city: { records: number; verified: number; stale: number; unverified: number; sourcesLive: number; sourcesTotal: number };
  conversations: number;
}
