/**
 * The Quintara membership ecosystem: Access, Plus, Passport, Private Residency, Private (Emerald, Platinum, Obsidian)
 * and Corporate, with the Charter Members designation as an honour rather than a product.
 *
 * "Democratising access without compromising exclusivity."
 *
 * Rules that the API enforces, whatever a screen shows:
 *  - Every price, credit, benefit, commission and incentive is a management parameter. Products start as drafts; only
 *    a product approved by management and made active can be sold, and only while its sales release is on.
 *  - Paying never admits anyone to Private or Private Residency: those need an approved application or invitation.
 *  - Passport never renews by itself. Plus renews only when the member has explicitly turned renewal on.
 *  - Lifestyle credits are promotional: not cash, not transferable, not withdrawable, and they expire.
 *  - When a paid membership ends, the person keeps their account and history and is back on Quintara Access.
 */
import { z } from 'zod';

/* ---------- Categories ---------- */

export const MEMBERSHIP_CATEGORIES = ['access', 'plus', 'passport', 'private_residency', 'private', 'corporate'] as const;
export type MembershipCategory = (typeof MEMBERSHIP_CATEGORIES)[number];
export const MEMBERSHIP_CATEGORY_COPY: Record<MembershipCategory, { name: string; line: string; audience: string }> = {
  access: { name: 'Quintara Access', line: 'Discover the ecosystem.', audience: 'Everyone: residents, visitors and future members. Complimentary.' },
  plus: { name: 'Quintara Plus', line: 'Elevate your everyday lifestyle.', audience: 'Residents, young professionals and entrepreneurs.' },
  passport: { name: 'Quintara Passport', line: 'Belong wherever life takes you.', audience: 'International visitors, digital nomads, expatriates and business travellers.' },
  private_residency: { name: 'Quintara Private Residency', line: 'Experience extraordinary living during your stay.', audience: 'Executives, entrepreneurs and seasonal residents, by application or invitation.' },
  private: { name: 'Quintara Private', line: 'Belong to something extraordinary.', audience: 'The private members’ club, by application and invitation.' },
  corporate: { name: 'Quintara Corporate', line: 'Your people, looked after in every city.', audience: 'Companies, delegations and visiting executives.' },
};
export const PRIVATE_TIERS = ['emerald', 'platinum', 'obsidian'] as const;
export type PrivateTier = (typeof PRIVATE_TIERS)[number];
export const PRIVATE_TIER_NAME: Record<PrivateTier, string> = { emerald: 'Quintara Emerald', platinum: 'Quintara Platinum', obsidian: 'Quintara Obsidian' };

export type Billing = 'free' | 'month' | 'year' | 'prepaid';
export type MembershipAdmission = 'open' | 'application' | 'invitation' | 'approval';
export const MEMBERSHIP_ADMISSION_LABEL: Record<MembershipAdmission, string> = { open: 'Open to everyone', application: 'By application', invitation: 'By invitation only', approval: 'Subject to approval' };
export type ProductStatus = 'draft' | 'approved' | 'active' | 'retired';
export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = { draft: 'Draft (not on sale)', approved: 'Approved, not yet on sale', active: 'On sale', retired: 'Retired' };

/* ---------- Entitlements ---------- */

/** What a membership can give. The engine on the server decides, from the person's memberships, what they have now. */
export const ENTITLEMENT_KEYS = [
  'qera_basic', 'qera_enhanced', 'qera_advanced', 'city_intel', 'boutique', 'public_events', 'member_experiences', 'signature_experiences',
  'partner_offers', 'partner_preferential', 'priority_reservations', 'itineraries', 'fitness_wellness', 'coworking', 'concierge_human',
  'concierge_dedicated', 'arrival_assistance', 'airport_transfers', 'accommodation_help', 'relocation', 'household_coordination',
  'networking', 'founder_introductions', 'guest_privileges', 'private_community', 'executive_assistance', 'travel_arrangements',
  'estate_privileges', 'lifestyle_credits',
] as const;
export type EntitlementKey = (typeof ENTITLEMENT_KEYS)[number];
export const ENTITLEMENT_LABEL: Record<EntitlementKey, string> = {
  qera_basic: 'QÉRA essentials', qera_enhanced: 'Enhanced QÉRA, Your Chief of Staff', qera_advanced: 'Advanced QÉRA assistance', city_intel: 'City intelligence',
  boutique: 'Maison Quintara', public_events: 'Public events and experiences', member_experiences: 'Selected member experiences', signature_experiences: 'Quintara Signature Experiences',
  partner_offers: 'Selected partner offers', partner_preferential: 'Preferential partner privileges', priority_reservations: 'Priority reservations', itineraries: 'Personalised itineraries',
  fitness_wellness: 'Fitness and wellness privileges', coworking: 'Coworking privileges', concierge_human: 'Human concierge', concierge_dedicated: 'Dedicated concierge relationship',
  arrival_assistance: 'Personalised arrival assistance', airport_transfers: 'Airport transfer coordination', accommodation_help: 'Accommodation discovery and assistance',
  relocation: 'Relocation assistance', household_coordination: 'Household service coordination', networking: 'Professional networking', founder_introductions: 'Founder and investor introductions',
  guest_privileges: 'Guest privileges', private_community: 'The private members’ community', executive_assistance: 'Executive assistance', travel_arrangements: 'Personalised travel arrangements',
  estate_privileges: 'Future Quintara Estate privileges (subject to terms)', lifestyle_credits: 'Lifestyle credits',
};
export const ENTITLEMENT_TYPES = ['unlimited', 'allowance', 'complimentary', 'preferential', 'percent', 'fixed', 'priority', 'invitation', 'guest', 'pay_per_use'] as const;
export type EntitlementType = (typeof ENTITLEMENT_TYPES)[number];
export interface EntitlementRule { type: EntitlementType; /** Uses per period, for an allowance. */ limit?: number; period?: 'month' | 'term'; /** Percent or minor units, by type. */ value?: number; /** Only in these markets (slugs). */ markets?: string[] }
export type EntitlementMap = Partial<Record<EntitlementKey, EntitlementRule>>;
export interface Entitlement extends EntitlementRule { key: EntitlementKey; label: string; from: string; used?: number; remaining?: number | null; until: string | null }

/* ---------- Products ---------- */

export interface GroupRules { couple: number | null; family: number | null; extraAdult: number | null; maxDependants: number }
export const DEFAULT_GROUP_RULES: GroupRules = { couple: 1.6, family: 2.2, extraAdult: 0.6, maxDependants: 2 };

export interface MembershipProduct {
  id: string; marketId: string; key: string; category: MembershipCategory; tier: PrivateTier | null; name: string; line: string; description: string;
  billing: Billing; durationDays: number | null; priceMinor: number | null; currency: string; creditsMinor: number; creditDays: number;
  admission: MembershipAdmission; group: GroupRules | null; benefits: string[]; entitlements: EntitlementMap; status: ProductStatus; position: number;
  version: number; effectiveFrom: string | null; approvedAt: string | null; approvedBy: string | null; updatedAt: string;
  /** For Private tiers: the club tier (membership_tiers) used by the application and approval process. */
  tierId: string | null;
}
const BASE: EntitlementMap = { qera_basic: { type: 'unlimited' }, city_intel: { type: 'unlimited' }, boutique: { type: 'unlimited' }, public_events: { type: 'unlimited' }, partner_offers: { type: 'unlimited' } };
const PLUS: EntitlementMap = { ...BASE, qera_enhanced: { type: 'unlimited' }, itineraries: { type: 'unlimited' }, partner_preferential: { type: 'preferential' }, priority_reservations: { type: 'allowance', limit: 4, period: 'month' }, fitness_wellness: { type: 'preferential' }, coworking: { type: 'preferential' }, member_experiences: { type: 'invitation' }, concierge_human: { type: 'allowance', limit: 3, period: 'month' }, household_coordination: { type: 'unlimited' } };
const PASSPORT: EntitlementMap = { ...PLUS, arrival_assistance: { type: 'complimentary' }, airport_transfers: { type: 'unlimited' }, accommodation_help: { type: 'unlimited' }, relocation: { type: 'unlimited' }, networking: { type: 'invitation' }, lifestyle_credits: { type: 'fixed' }, concierge_human: { type: 'allowance', limit: 5, period: 'term' } };
const RESIDENCY: EntitlementMap = { ...PASSPORT, qera_advanced: { type: 'unlimited' }, signature_experiences: { type: 'invitation' }, concierge_human: { type: 'unlimited' }, travel_arrangements: { type: 'unlimited' }, executive_assistance: { type: 'unlimited' }, guest_privileges: { type: 'guest', limit: 1 } };
const EMERALD: EntitlementMap = { ...PLUS, qera_advanced: { type: 'unlimited' }, private_community: { type: 'unlimited' }, signature_experiences: { type: 'unlimited' }, concierge_human: { type: 'unlimited' }, founder_introductions: { type: 'invitation' }, networking: { type: 'unlimited' }, estate_privileges: { type: 'invitation' } };
const PLATINUM: EntitlementMap = { ...EMERALD, priority_reservations: { type: 'priority' }, founder_introductions: { type: 'unlimited' }, guest_privileges: { type: 'guest', limit: 2 }, travel_arrangements: { type: 'unlimited' }, executive_assistance: { type: 'unlimited' } };
const OBSIDIAN: EntitlementMap = { ...PLATINUM, concierge_dedicated: { type: 'unlimited' }, guest_privileges: { type: 'guest', limit: 4 } };

/** The proposed catalogue, from the Membership Upgrade brief. Created as drafts: nothing is on sale until approved. */
export const PROPOSED_PRODUCTS: Omit<MembershipProduct, 'id' | 'marketId' | 'status' | 'version' | 'effectiveFrom' | 'approvedAt' | 'approvedBy' | 'updatedAt' | 'tierId' | 'currency'>[] = [
  { key: 'access', category: 'access', tier: null, name: 'Quintara Access', line: 'Your gateway to the Quintara ecosystem.', description: 'Discovery, public events, Maison Quintara, selected reservations, essential QÉRA and public city intelligence.', billing: 'free', durationDays: null, priceMinor: 0, creditsMinor: 0, creditDays: 0, admission: 'open', group: null, benefits: ['Quintara lifestyle discovery', 'Restaurants, destinations and service providers', 'Public events and experiences', 'Maison Quintara', 'Selected reservations and service bookings', 'Essential QÉRA', 'Public city intelligence', 'Selected partner offers'], entitlements: BASE, position: 0 },
  { key: 'plus-monthly', category: 'plus', tier: null, name: 'Quintara Plus, monthly', line: 'Elevate your everyday lifestyle.', description: 'Everything in Access, with enhanced QÉRA, preferential partner benefits and human concierge.', billing: 'month', durationDays: 30, priceMinor: 49900, creditsMinor: 0, creditDays: 0, admission: 'open', group: DEFAULT_GROUP_RULES, benefits: ['All of Quintara Access', 'Enhanced QÉRA, Your Chief of Staff', 'Personalised recommendations and itineraries', 'Preferential partner benefits', 'Selected priority reservations', 'Fitness, wellness and coworking privileges', 'Selected member experiences', 'Preferential human concierge'], entitlements: PLUS, position: 10 },
  { key: 'plus-annual', category: 'plus', tier: null, name: 'Quintara Plus, annual', line: 'Elevate your everyday lifestyle.', description: 'Quintara Plus for a year, for the price of ten months.', billing: 'year', durationDays: 365, priceMinor: 499000, creditsMinor: 0, creditDays: 0, admission: 'open', group: DEFAULT_GROUP_RULES, benefits: ['Everything in Plus, monthly', 'Two months complimentary'], entitlements: PLUS, position: 11 },
  ...([['explorer', 'Passport Explorer', 7, 75000, 10000], ['voyager', 'Passport Voyager', 14, 125000, 20000], ['nomad', 'Passport Nomad', 30, 195000, 35000], ['resident', 'Passport Resident', 90, 495000, 75000], ['seasonal', 'Passport Seasonal', 180, 895000, 150000]] as const).map(([k, name, days, price, credits], i) => ({
    key: `passport-${k}`, category: 'passport' as const, tier: null, name, line: 'Belong wherever life takes you.', description: `${days} days of Quintara, prepaid, from the day you choose. Includes R ${credits / 100} in lifestyle credits.`,
    billing: 'prepaid' as const, durationDays: days, priceMinor: price, creditsMinor: credits, creditDays: days, admission: 'open' as const, group: DEFAULT_GROUP_RULES,
    benefits: ['Enhanced QÉRA before and during your stay', 'Personalised arrival assistance', 'Airport transfer coordination', 'Accommodation discovery', 'Intelligent itineraries', 'Preferential restaurant reservations', 'Partner, fitness and coworking privileges', 'Professional networking', `R ${credits / 100} lifestyle credits`],
    entitlements: PASSPORT, position: 20 + i,
  })),
  ...([['short', 'Private Residency, Short Stay', 14, 500000], ['monthly', 'Private Residency, Monthly', 30, 850000], ['quarterly', 'Private Residency, Quarterly', 90, 1500000], ['seasonal', 'Private Residency, Seasonal', 180, 2250000]] as const).map(([k, name, days, price], i) => ({
    key: `residency-${k}`, category: 'private_residency' as const, tier: null, name, line: 'Experience extraordinary living during your stay.', description: `${days} days of selected private privileges, by application or invitation. Not the permanent private community.`,
    billing: 'prepaid' as const, durationDays: days, priceMinor: price, creditsMinor: 0, creditDays: 0, admission: 'approval' as const, group: DEFAULT_GROUP_RULES,
    benefits: ['Selected private membership privileges', 'Personalised concierge', 'Advanced QÉRA', 'Executive hospitality', 'Selected signature experiences', 'Selected private networking', 'Travel and lifestyle coordination', 'Selected guest privileges'],
    entitlements: RESIDENCY, position: 40 + i,
  })),
  { key: 'private-emerald', category: 'private', tier: 'emerald', name: 'Quintara Emerald', line: 'Belong to something extraordinary.', description: 'The private members’ community, Signature Experiences and advanced QÉRA.', billing: 'year', durationDays: 365, priceMinor: 3000000, creditsMinor: 0, creditDays: 0, admission: 'application', group: DEFAULT_GROUP_RULES, benefits: ['The private membership community', 'Quintara Signature Experiences', 'Advanced QÉRA assistance', 'Preferential partner privileges', 'Personalised concierge', 'Selected founder and executive networking', 'Private membership credentials', 'Future Quintara Estate privileges, subject to terms'], entitlements: EMERALD, position: 60 },
  { key: 'private-platinum', category: 'private', tier: 'platinum', name: 'Quintara Platinum', line: 'Belong to something extraordinary.', description: 'Everything in Emerald, with enhanced concierge, priority access and introductions.', billing: 'year', durationDays: 365, priceMinor: 5000000, creditsMinor: 0, creditDays: 0, admission: 'application', group: DEFAULT_GROUP_RULES, benefits: ['All Emerald benefits', 'Enhanced personal concierge', 'Priority Signature Experience access', 'Enhanced founder and investor introductions', 'Selected guest privileges', 'Bespoke lifestyle coordination', 'Personalised travel arrangements', 'Enhanced executive assistance'], entitlements: PLATINUM, position: 61 },
  { key: 'private-obsidian', category: 'private', tier: 'obsidian', name: 'Quintara Obsidian', line: 'Belong to something extraordinary.', description: 'By invitation only. Everything in Platinum, with a dedicated concierge relationship.', billing: 'year', durationDays: 365, priceMinor: 10000000, creditsMinor: 0, creditDays: 0, admission: 'invitation', group: DEFAULT_GROUP_RULES, benefits: ['All Platinum benefits', 'Dedicated concierge relationship', 'Bespoke private experiences', 'Priority executive and business hospitality', 'Intimate member gatherings', 'Enhanced guest privileges', 'Highest Quintara Estate privileges'], entitlements: OBSIDIAN, position: 62 },
  { key: 'corporate', category: 'corporate', tier: null, name: 'Quintara Corporate', line: 'Your people, looked after in every city.', description: 'Corporate Passport and Private arrangements, seats, central billing and reporting. Negotiated per company.', billing: 'prepaid', durationDays: null, priceMinor: null, creditsMinor: 0, creditDays: 0, admission: 'approval', group: null, benefits: ['Corporate Passport packages', 'Employee and executive memberships', 'Visiting executive programmes', 'Centralised billing', 'Seat allocation and reporting'], entitlements: PASSPORT, position: 80 },
];

export const membershipProductInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  line: z.string().trim().max(160).default(''),
  description: z.string().trim().max(1000).default(''),
  billing: z.enum(['free', 'month', 'year', 'prepaid']),
  durationDays: z.number().int().min(1).max(3650).nullable(),
  priceMinor: z.number().int().min(0).max(1_000_000_000).nullable(),
  creditsMinor: z.number().int().min(0).max(100_000_000).default(0),
  creditDays: z.number().int().min(0).max(3650).default(0),
  admission: z.enum(['open', 'application', 'invitation', 'approval']),
  group: z.object({ couple: z.number().min(1).max(5).nullable(), family: z.number().min(1).max(8).nullable(), extraAdult: z.number().min(0).max(2).nullable(), maxDependants: z.number().int().min(0).max(6) }).nullable(),
  benefits: z.array(z.string().trim().min(2).max(160)).max(30),
  entitlements: z.partialRecord(z.enum(ENTITLEMENT_KEYS), z.object({ type: z.enum(ENTITLEMENT_TYPES), limit: z.number().int().min(0).max(1000).optional(), period: z.enum(['month', 'term']).optional(), value: z.number().min(0).max(100_000_000).optional(), markets: z.array(z.string()).optional() })),
  effectiveFrom: z.iso.datetime({ offset: true }).nullable().default(null),
  note: z.string().trim().max(300).default(''),
});

/* ---------- Memberships people hold ---------- */

export const HELD_STATUSES = ['registered', 'application_submitted', 'under_review', 'interview_scheduled', 'approved', 'awaiting_payment', 'scheduled', 'active', 'complimentary', 'expiring', 'expired', 'suspended', 'cancelled', 'rejected'] as const;
export type HeldStatus = (typeof HELD_STATUSES)[number];
export const HELD_STATUS_LABEL: Record<HeldStatus, string> = {
  registered: 'Registered', application_submitted: 'Application submitted', under_review: 'Under review', interview_scheduled: 'Interview scheduled', approved: 'Approved',
  awaiting_payment: 'Awaiting payment', scheduled: 'Scheduled for activation', active: 'Active', complimentary: 'Complimentary', expiring: 'Expiring soon', expired: 'Expired',
  suspended: 'Suspended', cancelled: 'Cancelled', rejected: 'Not approved',
};
export type GroupKind = 'individual' | 'couple' | 'family';
export interface GroupHolder { id: string; email: string; name: string; role: 'primary' | 'partner' | 'adult' | 'dependant'; birthYear: number | null; claimed: boolean; consent: boolean }
export interface HeldMembership {
  id: string; productId: string; productKey: string; productName: string; category: MembershipCategory; tier: PrivateTier | null;
  status: HeldStatus; startsAt: string | null; endsAt: string | null; autoRenew: boolean; group: GroupKind; holders: GroupHolder[];
  paidMinor: number; currency: string; credentialNo: string; source: 'purchase' | 'charter' | 'admin' | 'corporate' | 'conversion' | 'club';
  destination: string; arrivalDate: string | null; departureDate: string | null; createdAt: string; extendsId: string | null;
}

/** The digital membership card. The QR carries a signed token a partner can verify; it holds no personal details. */
export interface MembershipCard {
  name: string; photo: string | null; credentialNo: string; category: MembershipCategory | 'charter'; categoryName: string; tierName: string;
  status: HeldStatus; startsAt: string | null; endsAt: string | null; qrToken: string; charter: boolean; charterNo: string | null;
}
/** What a partner sees when they scan: enough to verify, and nothing more. */
export interface CredentialCheck { valid: boolean; reason?: string; displayName?: string; categoryName?: string; tierName?: string; status?: HeldStatus; validUntil?: string | null; offers?: { id: string; title: string; detail: string }[]; creditsMinor?: number }

/** Everything the server decided this person may use now. */
export interface EntitlementSet {
  category: MembershipCategory; categoryName: string; tierName: string; charter: boolean; qeraPlan: 'essential' | 'plus' | 'elite' | 'enterprise';
  memberships: HeldMembership[]; entitlements: Entitlement[]; creditsMinor: number; currency: string; expiresAt: string | null;
  upgrades: { key: string; name: string; why: string }[];
}

/* ---------- Group pricing, quotes and changes ---------- */

export interface QuoteInput { productId: string; group: GroupKind; extraAdults: number; startDate: string; code?: string; extendsId?: string; upgradeFromId?: string }
export interface Quote {
  productId: string; productName: string; currency: string; baseMinor: number; groupMinor: number; extraAdultsMinor: number; discountMinor: number; discountLabel: string | null;
  creditFromPreviousMinor: number; totalMinor: number; creditsMinor: number; startsAt: string; endsAt: string | null; lines: { label: string; minor: number }[]; notes: string[];
}
/** The price for a group: the individual price times the group multiplier, plus a share for each additional adult. */
export function groupPrice(base: number, group: GroupKind, extraAdults: number, rules: GroupRules | null): { groupMinor: number; extraMinor: number } {
  const mult = group === 'couple' ? rules?.couple : group === 'family' ? rules?.family : 1;
  if (mult === null || mult === undefined) throw new Error(group === 'individual' ? 'Not available' : `A ${group} membership is not available for this package.`);
  const extra = extraAdults > 0 ? (rules?.extraAdult ?? null) : 0;
  if (extra === null) throw new Error('Additional adults are not available for this package.');
  return { groupMinor: Math.round(base * mult), extraMinor: Math.round(base * extra * extraAdults) };
}
export const quoteInputSchema = z.object({
  productId: z.string().uuid(), group: z.enum(['individual', 'couple', 'family']).default('individual'), extraAdults: z.number().int().min(0).max(6).default(0),
  startDate: z.iso.date(), code: z.string().trim().max(40).optional(), extendsId: z.string().uuid().optional(), upgradeFromId: z.string().uuid().optional(),
  arrivalDate: z.iso.date().optional(), departureDate: z.iso.date().optional(), destination: z.string().trim().max(80).default(''),
  holders: z.array(z.object({ email: z.email(), name: z.string().trim().min(2).max(120), role: z.enum(['partner', 'adult', 'dependant']), birthYear: z.number().int().min(1900).max(2100).nullable().default(null), consent: z.boolean().default(false) })).max(8).default([]),
  autoRenew: z.boolean().default(false), affiliate: z.string().trim().max(40).optional(),
});

/* ---------- Recommendation ---------- */

export const discoverySchema = z.object({
  living: z.enum(['resident', 'visiting']),
  days: z.number().int().min(1).max(3650).nullable().default(null),
  purpose: z.enum(['leisure', 'business', 'remote_work', 'relocation']).default('leisure'),
  companions: z.enum(['alone', 'couple', 'family']).default('alone'),
  interests: z.array(z.string().max(40)).max(12).default([]),
  concierge: z.enum(['light', 'regular', 'extensive']).default('regular'),
  budget: z.enum(['essential', 'comfortable', 'premium']).default('comfortable'),
  privateInterest: z.boolean().default(false),
});
export type Discovery = z.infer<typeof discoverySchema>;
export interface Recommendation { key: string; group: GroupKind; reasons: string[]; alternatives: string[] }
/** Recommends a package from the answers. Pure and explainable; the person can always choose another. */
export function recommendMembership(a: Discovery): Recommendation {
  const group: GroupKind = a.companions === 'couple' ? 'couple' : a.companions === 'family' ? 'family' : 'individual';
  const reasons: string[] = [];
  if (a.living === 'resident') {
    if (a.privateInterest || a.budget === 'premium') { reasons.push('You live here and are interested in the private club.'); return { key: a.concierge === 'extensive' ? 'private-platinum' : 'private-emerald', group, reasons, alternatives: ['plus-annual', 'plus-monthly'] }; }
    if (a.budget === 'essential' && a.concierge === 'light') { reasons.push('Quintara Access is complimentary and covers discovery, events and essential QÉRA.'); return { key: 'access', group: 'individual', reasons, alternatives: ['plus-monthly'] }; }
    reasons.push('You live in Cape Town: Plus adds enhanced QÉRA, partner benefits and human concierge to everyday life.');
    return { key: 'plus-annual', group, reasons, alternatives: ['plus-monthly', 'private-emerald'] };
  }
  const d = a.days ?? 7;
  if ((a.privateInterest || a.budget === 'premium') && a.concierge === 'extensive' && d >= 10) {
    reasons.push(`A ${d}-day stay with extensive personal assistance suits Private Residency (subject to approval).`);
    const key = d <= 20 ? 'residency-short' : d <= 45 ? 'residency-monthly' : d <= 120 ? 'residency-quarterly' : 'residency-seasonal';
    return { key, group, reasons, alternatives: [passportFor(d)] };
  }
  const key = passportFor(d);
  reasons.push(`Your stay is ${d} ${d === 1 ? 'day' : 'days'}: ${key.replace('passport-', 'Passport ').replace(/^./, (c) => c.toUpperCase())} covers it${d > 180 ? '; extend it as you go' : ''}.`);
  if (a.purpose === 'remote_work') reasons.push('It includes coworking privileges and Work Anywhere.');
  if (a.purpose === 'relocation') reasons.push('It includes relocation assistance and QÉRA Landing.');
  if (a.purpose === 'business') reasons.push('It includes airport transfers and professional networking.');
  if (group !== 'individual') reasons.push(`A ${group} membership gives each of you your own credentials.`);
  return { key, group, reasons, alternatives: a.privateInterest ? ['residency-monthly'] : [] };
}
const passportFor = (d: number) => (d <= 7 ? 'passport-explorer' : d <= 14 ? 'passport-voyager' : d <= 30 ? 'passport-nomad' : d <= 90 ? 'passport-resident' : 'passport-seasonal');

/* ---------- Lifestyle credits ---------- */

export const CREDIT_KINDS = ['issue', 'promotion', 'partner', 'redeem', 'expire', 'reverse', 'adjust'] as const;
export type CreditKind = (typeof CREDIT_KINDS)[number];
export interface CreditEntry { id: string; kind: CreditKind; amountMinor: number; currency: string; note: string; reference: string; expiresAt: string | null; createdAt: string; partner: string | null }
export interface Wallet { balanceMinor: number; currency: string; expiringSoonMinor: number; nextExpiry: string | null; entries: CreditEntry[]; terms: string }
export const CREDIT_TERMS = 'Lifestyle credits are promotional. They are not cash, cannot be transferred, withdrawn or exchanged for money, and expire on the date shown. They can be used for eligible Quintara experiences, concierge services, Maison Quintara and participating partners.';

/* ---------- Campaigns, affiliates, corporate and partner offers ---------- */

export const CAMPAIGN_KINDS = ['percent_off', 'fixed_off', 'extra_credits', 'extra_days', 'upgrade_credit'] as const;
export interface Campaign { id: string; name: string; code: string | null; kind: (typeof CAMPAIGN_KINDS)[number]; value: number; categories: MembershipCategory[]; productKeys: string[]; startsAt: string | null; endsAt: string | null; maxUses: number | null; uses: number; status: ProductStatus; partnerFunded: boolean; affiliateId: string | null; approvedAt: string | null }
export const campaignInputSchema = z.object({
  name: z.string().trim().min(2).max(120), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, 'Letters, numbers and dashes').nullable().default(null),
  kind: z.enum(CAMPAIGN_KINDS), value: z.number().min(0).max(100_000_000), categories: z.array(z.enum(MEMBERSHIP_CATEGORIES)).max(6).default([]), productKeys: z.array(z.string().max(60)).max(20).default([]),
  startsAt: z.iso.datetime({ offset: true }).nullable().default(null), endsAt: z.iso.datetime({ offset: true }).nullable().default(null), maxUses: z.number().int().min(1).max(1_000_000).nullable().default(null),
  partnerFunded: z.boolean().default(false), affiliateId: z.string().uuid().nullable().default(null),
});
export const AFFILIATE_KINDS = ['hotel', 'villa', 'travel_agency', 'airline', 'relocation', 'coworking', 'property', 'corporate_travel', 'creator', 'university', 'other'] as const;
export interface Affiliate { id: string; name: string; kind: (typeof AFFILIATE_KINDS)[number]; code: string; email: string; commissionType: 'percent' | 'fixed'; commissionValue: number; status: 'draft' | 'active' | 'suspended'; link: string; sales: number; revenueMinor: number; commissionMinor: number; outstandingMinor: number }
export const affiliateInputSchema = z.object({
  name: z.string().trim().min(2).max(120), kind: z.enum(AFFILIATE_KINDS), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/), email: z.email().or(z.literal('')).default(''),
  commissionType: z.enum(['percent', 'fixed']), commissionValue: z.number().min(0).max(10_000_000),
});
export interface CorporateAccount { id: string; name: string; billingEmail: string; productId: string | null; productName: string | null; seats: number; seatsUsed: number; priceMinor: number | null; currency: string; status: 'enquiry' | 'proposed' | 'active' | 'suspended' | 'closed'; notes: string; createdAt: string; seatList: { email: string; name: string; membershipId: string | null; assignedAt: string }[] }
export const corporateEnquirySchema = z.object({ company: z.string().trim().min(2).max(160), name: z.string().trim().min(2).max(120), email: z.email(), people: z.number().int().min(1).max(10_000), needs: z.string().trim().max(2000).default('') });
export interface PartnerOffer { id: string; partnerId: string; partnerName: string; title: string; detail: string; categories: MembershipCategory[]; benefit: 'percent' | 'fixed' | 'complimentary' | 'preferential_rate'; value: number | null; usageLimit: number | null; startsAt: string | null; endsAt: string | null; status: 'pending' | 'active' | 'paused' | 'declined'; redemptions: number }
export const partnerOfferSchema = z.object({
  title: z.string().trim().min(3).max(120), detail: z.string().trim().max(600).default(''), categories: z.array(z.enum(MEMBERSHIP_CATEGORIES)).min(1).max(6),
  benefit: z.enum(['percent', 'fixed', 'complimentary', 'preferential_rate']), value: z.number().min(0).max(100_000_000).nullable().default(null), usageLimit: z.number().int().min(1).max(1000).nullable().default(null),
  startsAt: z.iso.datetime({ offset: true }).nullable().default(null), endsAt: z.iso.datetime({ offset: true }).nullable().default(null),
});

/* ---------- The console: dashboard and simulator ---------- */

export interface MembershipDashboard {
  registeredUsers: number; activeMemberships: number; complimentary: number; paying: number; byCategory: Record<string, number>; byTier: Record<string, number>;
  activePassports: number; upcomingArrivals: { name: string; product: string; arrival: string }[]; activeResidency: number; charterMembers: number; corporateAccounts: number;
  applications: { open: number; approved: number; rejected: number; approvalRate: number | null }; expiringIn30: number; renewals30: number; conversions: number; cancellations30: number;
  revenue: { last30Minor: number; yearMinor: number; byCategory: Record<string, number>; currency: string }; retention: number | null;
  international: { byPackage: { name: string; count: number; revenueMinor: number }[]; extensionRate: number | null; conversionToAnnual: number; averageDays: number | null; channels: { name: string; count: number }[]; countries: { name: string; count: number }[] };
  catalogue: { draft: number; approved: number; active: number };
}

export interface SimInputs {
  months: number;
  lines: { name: string; category: MembershipCategory; priceMinor: number; billing: Billing; durationDays: number; newPerMonth: number; renewalRate: number; cancelRate: number; seasonality: number[]; discountPct: number; creditsMinor: number; creditRedemption: number; commissionPct: number; conciergeCostMinor: number }[];
}
export interface SimMonth { month: number; grossMinor: number; netMinor: number; mrrMinor: number; activeMembers: number; byCategory: Record<string, number>; costsMinor: number }
export interface SimResult { months: SimMonth[]; grossMinor: number; netMinor: number; arrMinor: number; marginPct: number | null; byCategory: Record<string, number> }
/**
 * Projects membership revenue month by month. A forecast from the inputs given, never actual results: recurring lines
 * renew at their renewal rate and lose their cancellation rate; prepaid lines are sold and end. Costs are the credits
 * redeemed, partner commissions and concierge servicing.
 */
export function simulateRevenue(input: SimInputs): SimResult {
  const months: SimMonth[] = [];
  const active = input.lines.map(() => 0);
  for (let m = 0; m < Math.min(Math.max(input.months, 1), 60); m++) {
    const row: SimMonth = { month: m + 1, grossMinor: 0, netMinor: 0, mrrMinor: 0, activeMembers: 0, byCategory: {}, costsMinor: 0 };
    input.lines.forEach((l, i) => {
      const season = l.seasonality.length === 12 ? l.seasonality[m % 12]! : 1;
      const sold = Math.max(0, Math.round(l.newPerMonth * season));
      const price = Math.round(l.priceMinor * (1 - l.discountPct / 100));
      let gross = 0;
      if (l.billing === 'month') {
        active[i] = Math.round(active[i]! * (1 - l.cancelRate / 100)) + sold;
        gross = active[i]! * price; row.mrrMinor += active[i]! * price;
      } else if (l.billing === 'year') {
        const renewing = m >= 12 ? Math.round(input.lines[i]!.newPerMonth * (l.seasonality.length === 12 ? l.seasonality[(m - 12) % 12]! : 1) * l.renewalRate / 100) : 0;
        gross = (sold + renewing) * price; active[i] = Math.round(active[i]! * (1 - l.cancelRate / 1200)) + sold;
        row.mrrMinor += Math.round(active[i]! * price / 12);
      } else if (l.billing === 'prepaid') {
        gross = sold * price; active[i] = sold * Math.max(1, Math.round(l.durationDays / 30));
      }
      const costs = Math.round(sold * l.creditsMinor * l.creditRedemption / 100) + Math.round(gross * l.commissionPct / 100) + (active[i]! * l.conciergeCostMinor);
      row.grossMinor += gross; row.costsMinor += costs; row.netMinor += gross - costs; row.activeMembers += active[i]!;
      row.byCategory[l.category] = (row.byCategory[l.category] ?? 0) + gross;
    });
    months.push(row);
  }
  const sum = (f: (r: SimMonth) => number) => months.reduce((a, r) => a + f(r), 0);
  const byCategory: Record<string, number> = {};
  for (const r of months) for (const [k, v] of Object.entries(r.byCategory)) byCategory[k] = (byCategory[k] ?? 0) + v;
  const gross = sum((r) => r.grossMinor), net = sum((r) => r.netMinor);
  return { months, grossMinor: gross, netMinor: net, arrMinor: (months.at(-1)?.mrrMinor ?? 0) * 12, marginPct: gross ? Math.round((net / gross) * 1000) / 10 : null, byCategory };
}

/** The membership categories as the QÉRA plan they bring (existing QÉRA plans and prices are unchanged). */
export const CATEGORY_QERA_PLAN: Record<MembershipCategory, 'essential' | 'plus' | 'elite' | 'enterprise'> = { access: 'essential', plus: 'plus', passport: 'plus', private_residency: 'elite', private: 'elite', corporate: 'enterprise' };
export const CATEGORY_RANK: Record<MembershipCategory, number> = { access: 0, plus: 1, passport: 2, corporate: 3, private_residency: 4, private: 5 };
