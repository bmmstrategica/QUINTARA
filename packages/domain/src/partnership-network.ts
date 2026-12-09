/**
 * The Quintara Partnership Network: the B2B counterpart of the Members Club. "Extraordinary Partnerships. Shared
 * Ambition." Businesses, brands and institutions propose and manage partnerships with Quintara; Quintara assesses,
 * decides and contracts. Registration is never approval: only authorised management approves a partnership.
 *
 * This file holds the shapes shared by the API and the apps: categories (managed in the Admin Console), the pipeline
 * stages, commercial arrangements, the onboarding schemas and QÉRA's assessment framework (configurable weights; an
 * indicative alignment score out of 100 with its reasons, never a decision).
 */
import { z } from 'zod';

export const PN_BRAND = { name: 'Quintara Partnership Network', tagline: 'Extraordinary Partnerships. Shared Ambition.', cta: 'Become a Partner', signIn: 'Partner Sign In' } as const;

export interface PnCategory { key: string; name: string; description: string; valueProposition: string; opportunities: string[]; active: boolean; position: number }

/** The categories as seeded; management edits, adds, activates and deactivates them in the Admin Console. */
export const PN_DEFAULT_CATEGORIES: readonly Omit<PnCategory, 'active' | 'position'>[] = [
  { key: 'lifestyle_hospitality', name: 'Lifestyle & Hospitality Partnerships', description: 'Hotels, restaurants, private estates, wellness and lifestyle brands welcoming Quintara members.', valueProposition: 'A discerning, high-spending membership that books, returns and recommends.', opportunities: ['Member privileges and preferential rates', 'Bookings through QÉRA and the concierge', 'Signature dinners and stays'] },
  { key: 'experiences_sponsorships', name: 'Experiences & Sponsorships', description: 'Presence at Quintara Experiences: sponsorship, product placement and co-created evenings.', valueProposition: 'Intimate access to founders, executives and tastemakers, in settings they remember.', opportunities: ['Signature experience sponsorship', 'Product and hospitality partnerships', 'Co-hosted experiences'] },
  { key: 'maison_retail', name: 'Maison Quintara & Retail Partnerships', description: 'Fashion, design and retail collaborations with Maison Quintara.', valueProposition: 'A curated luxury retail platform and a membership that buys.', opportunities: ['Capsule collaborations', 'Pop-ups and retail activations', 'Wholesale and distribution'] },
  { key: 'corporate_institutional', name: 'Corporate & Institutional Partnerships', description: 'Corporate memberships, institutional collaborations and executive programmes.', valueProposition: 'A private network for your leaders, clients and guests.', opportunities: ['Corporate memberships', 'Client hospitality', 'Executive and leadership programmes'] },
  { key: 'technology_innovation', name: 'Technology & Innovation Partnerships', description: 'Technology, AI and fintech collaborations with QÉRA and Quintara Payments.', valueProposition: 'An AI Chief of Staff and a premium audience for considered innovation.', opportunities: ['Integrations with QÉRA', 'Payments and fintech', 'Pilot programmes with members'] },
  { key: 'strategic_international', name: 'Strategic & International Expansion Partnerships', description: 'Alliances for Quintara’s expansion across South Africa and internationally.', valueProposition: 'A growing luxury ecosystem entering Johannesburg, Durban, London, Paris, Dubai and beyond.', opportunities: ['Market-entry alliances', 'Licensing', 'Joint ventures'] },
  { key: 'member_benefits', name: 'Member Benefits & Exclusive Privileges', description: 'Exclusive privileges, access and offers for Quintara members.', valueProposition: 'Visibility with members who value quality and act on recommendations.', opportunities: ['Exclusive privileges', 'Early access and allocations', 'Featured placement in the app'] },
  { key: 'other_commercial', name: 'Other Commercial Collaborations', description: 'Any other collaboration that creates value for Quintara and its members.', valueProposition: 'An open door for ideas that fit.', opportunities: ['Tell us your idea'] },
];

/** The pipeline, in order. "Rejected" and "Withdrawn" close an application outside the main flow. */
export const PN_STAGES = ['draft', 'submitted', 'under_review', 'due_diligence', 'discovery_meeting', 'negotiation', 'management_approval', 'contracting', 'active', 'renewal', 'closed'] as const;
export type PnStage = (typeof PN_STAGES)[number] | 'rejected' | 'withdrawn';
export const PN_STAGE_LABEL: Record<PnStage, string> = {
  draft: 'Draft', submitted: 'Submitted', under_review: 'Under review', due_diligence: 'Due diligence', discovery_meeting: 'Discovery meeting', negotiation: 'Negotiation',
  management_approval: 'Management approval', contracting: 'Contracting', active: 'Active partnership', renewal: 'Renewal', closed: 'Closed', rejected: 'Not progressed', withdrawn: 'Withdrawn',
};
/** What the applicant sees of each stage (internal stages are described plainly, without internal detail). */
export const PN_STAGE_FOR_PARTNER: Record<PnStage, string> = {
  draft: 'Draft: not yet submitted', submitted: 'Received by Quintara', under_review: 'Under review', due_diligence: 'Under review', discovery_meeting: 'Discovery meeting',
  negotiation: 'In discussion', management_approval: 'With Quintara’s management', contracting: 'Agreement in preparation', active: 'Active partnership', renewal: 'Renewal', closed: 'Closed',
  rejected: 'Not progressed', withdrawn: 'Withdrawn',
};

/** The commercial arrangements management can configure for each approved partnership. */
export const PN_COMMERCIAL_KINDS = ['booking_commission', 'referral_fee', 'sponsorship', 'marketplace_commission', 'corporate_membership', 'brand_activation', 'featured_placement', 'licensing', 'revenue_share', 'joint_venture'] as const;
export type PnCommercialKind = (typeof PN_COMMERCIAL_KINDS)[number];
export const PN_COMMERCIAL_LABEL: Record<PnCommercialKind, string> = {
  booking_commission: 'Booking commission', referral_fee: 'Referral fee', sponsorship: 'Sponsorship agreement', marketplace_commission: 'Marketplace sales commission',
  corporate_membership: 'Corporate membership', brand_activation: 'Brand activation', featured_placement: 'Featured partner placement', licensing: 'Licensing agreement',
  revenue_share: 'Revenue-sharing arrangement', joint_venture: 'Strategic joint venture',
};

/* ---------- Onboarding ---------- */

const text = (max: number) => z.string().trim().max(max);
export const pnOrganisationSchema = z.object({
  name: z.string().trim().min(2, 'The company’s name').max(160),
  description: text(3000).default(''),
  industry: text(80).default(''),
  registrationNo: text(60).default(''),
  vatNo: text(40).default(''),
  country: text(80).default('South Africa'),
  city: text(80).default(''),
  markets: z.array(z.string().trim().min(2).max(60)).max(20).default([]),
  website: z.string().trim().max(300).refine((v) => !v || /^https?:\/\/[^\s]+\.[^\s]+$/i.test(v), 'A full web address, starting https://').default(''),
  socials: z.record(z.string().max(30), z.string().trim().max(300)).default({}),
  repName: z.string().trim().min(2, 'Who represents the company').max(120),
  repTitle: text(120).default(''),
  repEmail: z.email('A valid email address'),
  repPhone: text(40).default(''),
});
export type PnOrganisationInput = z.infer<typeof pnOrganisationSchema>;

export const pnProposalSchema = z.object({
  title: z.string().trim().min(3, 'A short title for the proposal').max(160),
  categories: z.array(z.string().max(60)).min(1, 'Choose at least one category').max(8),
  reasons: text(3000).default(''),
  proposal: text(6000).default(''),
  valueForMembers: text(3000).default(''),
  expectations: text(3000).default(''),
  commercialStructure: text(3000).default(''),
  budgetMinor: z.number().int().min(0).max(1e13).nullable().default(null),
  startOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  outcomes: text(3000).default(''),
});
export type PnProposalInput = z.infer<typeof pnProposalSchema>;
/** What must be present before a proposal can be submitted (a draft can be saved with less). */
export const PN_REQUIRED_FOR_SUBMIT: (keyof PnProposalInput)[] = ['reasons', 'proposal', 'valueForMembers', 'commercialStructure', 'outcomes'];

export const PN_DOCUMENT_KINDS = ['company_profile', 'proposal', 'pitch_deck', 'registration', 'financials', 'logo', 'other', 'agreement'] as const;
export type PnDocumentKind = (typeof PN_DOCUMENT_KINDS)[number];
export const PN_DOCUMENT_LABEL: Record<PnDocumentKind, string> = { company_profile: 'Company profile', proposal: 'Partnership proposal', pitch_deck: 'Pitch deck', registration: 'Business registration', financials: 'Financial statements', logo: 'Logo', other: 'Other', agreement: 'Agreement' };

/* ---------- QÉRA's assessment ---------- */

export const PN_CRITERIA = ['brand', 'member_value', 'revenue', 'strategic', 'scalability', 'feasibility'] as const;
export type PnCriterion = (typeof PN_CRITERIA)[number];
export const PN_CRITERION_LABEL: Record<PnCriterion, string> = { brand: 'Brand alignment', member_value: 'Member value', revenue: 'Revenue potential', strategic: 'Strategic relevance', scalability: 'Scalability', feasibility: 'Operational feasibility' };
export const PN_DEFAULT_WEIGHTS: Record<PnCriterion, number> = { brand: 25, member_value: 25, revenue: 20, strategic: 15, scalability: 10, feasibility: 5 };

export interface PnAssessment {
  score: number;
  band: 'strong' | 'promising' | 'developing' | 'weak';
  criteria: { key: PnCriterion; label: string; weight: number; score: number; points: number; evidence: string[] }[];
  summary: string;
  opportunities: string[];
  missing: string[];
  risks: string[];
  nextSteps: string[];
  brief: string;
  weights: Record<PnCriterion, number>;
  assessedAt: string;
  disclaimer: string;
}

export interface PnAssessInput {
  org: { name: string; description: string; industry: string; registrationNo: string; country: string; city: string; markets: string[]; website: string; socials: Record<string, string>; repName: string; repTitle: string };
  proposal: PnProposalInput;
  documents: { kind: string }[];
  quintaraCities: string[];
  categoryNames: Record<string, string>;
}

const LUXURY = /\b(luxury|premium|bespoke|curated|exclusive|five[- ]star|5[- ]star|boutique|heritage|artisan|craft|private|fine dining|michelin|haute|couture|award[- ]winning|refined|discerning|ultra|signature|estate|villa|yacht|gallery)\b/gi;
const MEMBER = /\b(exclusive|privilege|member[s]?[- ]only|preferential|complimentary|upgrade|priority|early access|private (?:access|viewing|dining|tasting)|discount|% off|invitation|reserved|allocation|concierge)\b/gi;
const MONEY = /\b(commission|revenue|fee|sponsor(?:ship)?|licen[cs]e|royalt(?:y|ies)|margin|share|budget|contract value|per annum|per year|annual|minimum guarantee|retainer)\b/gi;
const INTL = /\b(london|paris|dubai|monaco|new york|los angeles|barcelona|milan|geneva|zurich|singapore|hong kong|lagos|nairobi|mauritius|international|global|worldwide)\b/gi;
const RISK = /\b(guarantee(?:d)? returns?|crypto|forex|mlm|network marketing|gambling|betting|vape|tobacco|firearm|payday|loan shark|get rich)\b/gi;
const uniq = (m: RegExpMatchArray | null) => [...new Set((m ?? []).map((x) => x.toLowerCase()))];
const clamp = (n: number) => Math.max(0, Math.min(10, Math.round(n * 10) / 10));
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const R = (minor: number) => `R ${(minor / 100).toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`;

/**
 * QÉRA's indicative assessment: each criterion scored 0–10 from evidence in the application, weighted (the weights are
 * configurable), giving an alignment score out of 100. Transparent and repeatable: every point is tied to something the
 * applicant wrote or provided. It informs management; it never decides.
 */
export function assessPartnership(input: PnAssessInput, weights: Record<PnCriterion, number> = PN_DEFAULT_WEIGHTS, now = new Date()): PnAssessment {
  const { org, proposal: p, documents } = input;
  const all = [org.description, p.reasons, p.proposal, p.valueForMembers, p.expectations, p.commercialStructure, p.outcomes].join(' ');
  const ev: Record<PnCriterion, string[]> = { brand: [], member_value: [], revenue: [], strategic: [], scalability: [], feasibility: [] };
  const sc: Record<PnCriterion, number> = { brand: 0, member_value: 0, revenue: 0, strategic: 0, scalability: 0, feasibility: 0 };

  // Brand alignment: the language of quality, a real web presence, and a description worth reading.
  const lux = uniq(all.match(LUXURY));
  sc.brand += Math.min(5, lux.length * 1.25); if (lux.length) ev.brand.push(`Positioning language: ${lux.slice(0, 6).join(', ')}.`);
  if (org.website) { sc.brand += 2; ev.brand.push(`Website: ${org.website}.`); }
  if (Object.values(org.socials).filter(Boolean).length) { sc.brand += 1; ev.brand.push(`Social presence: ${Object.keys(org.socials).filter((k) => org.socials[k]).join(', ')}.`); }
  if (words(org.description) >= 40) { sc.brand += 2; ev.brand.push('A substantive company description.'); } else if (words(org.description) >= 15) sc.brand += 1;

  // Member value: something concrete for members.
  const mem = uniq(`${p.valueForMembers} ${p.proposal}`.match(MEMBER));
  sc.member_value += Math.min(5, mem.length * 1.25); if (mem.length) ev.member_value.push(`Offers members: ${mem.slice(0, 6).join(', ')}.`);
  if (words(p.valueForMembers) >= 40) { sc.member_value += 3; ev.member_value.push('A detailed value proposition for members.'); } else if (words(p.valueForMembers) >= 15) { sc.member_value += 1.5; ev.member_value.push('A short value proposition for members.'); }
  if (p.categories.includes('member_benefits')) { sc.member_value += 2; ev.member_value.push('Applies as a member benefits partner.'); }

  // Revenue potential: a commercial structure and money on the table.
  const money = uniq(`${p.commercialStructure} ${p.proposal}`.match(MONEY));
  sc.revenue += Math.min(4, money.length * 1); if (money.length) ev.revenue.push(`Commercial terms mentioned: ${money.slice(0, 6).join(', ')}.`);
  if (p.budgetMinor) { const b = p.budgetMinor; sc.revenue += b >= 100_000_000 ? 5 : b >= 25_000_000 ? 4 : b >= 5_000_000 ? 3 : 1.5; ev.revenue.push(`Indicative budget ${R(b)}.`); }
  if (/%|percent/i.test(p.commercialStructure)) { sc.revenue += 1; ev.revenue.push('A percentage-based arrangement is proposed.'); }

  // Strategic relevance: Quintara's cities, its expansion markets and its priority categories.
  const cities = input.quintaraCities.map((c) => c.toLowerCase());
  const here = [org.city, ...org.markets].filter((m) => cities.some((c) => m.toLowerCase().includes(c)));
  if (here.length) { sc.strategic += 4; ev.strategic.push(`Present where Quintara operates: ${[...new Set(here)].join(', ')}.`); }
  const intl = uniq(`${all} ${org.markets.join(' ')} ${org.country}`.match(INTL));
  if (intl.length) { sc.strategic += Math.min(3, intl.length); ev.strategic.push(`International reach: ${intl.slice(0, 5).join(', ')}.`); }
  const priority = ['lifestyle_hospitality', 'experiences_sponsorships', 'member_benefits', 'corporate_institutional', 'strategic_international'];
  const pri = p.categories.filter((c) => priority.includes(c));
  if (pri.length) { sc.strategic += Math.min(3, pri.length * 1.5); ev.strategic.push(`Priority categories: ${pri.map((c) => input.categoryNames[c] ?? c).join(', ')}.`); }

  // Scalability: across markets and categories.
  const marketCount = new Set([org.city, ...org.markets].filter(Boolean).map((m) => m.toLowerCase())).size;
  sc.scalability += Math.min(6, marketCount * 1.5); if (marketCount > 1) ev.scalability.push(`Operates in ${marketCount} markets.`);
  if (p.categories.length > 1) { sc.scalability += Math.min(2, p.categories.length - 1); ev.scalability.push(`Spans ${p.categories.length} categories.`); }
  if (/\b(national|nationwide|every city|all (?:our )?(?:locations|branches|properties)|group|portfolio|chain)\b/i.test(all)) { sc.scalability += 2; ev.scalability.push('Describes a group, portfolio or national footprint.'); }

  // Operational feasibility: registered, documented, timed and with a named representative.
  if (org.registrationNo) { sc.feasibility += 3; ev.feasibility.push(`Registration number given (${org.registrationNo}).`); }
  const docKinds = new Set(documents.map((d) => d.kind));
  sc.feasibility += Math.min(4, docKinds.size * 1.5); if (docKinds.size) ev.feasibility.push(`Documents provided: ${[...docKinds].join(', ')}.`);
  if (p.startOn) { const days = (Date.parse(p.startOn) - now.getTime()) / 86_400_000; if (days >= 21) { sc.feasibility += 2; ev.feasibility.push(`Starts ${p.startOn}: time to prepare.`); } else ev.feasibility.push(`Starts ${p.startOn}: a short lead time.`); }
  if (org.repTitle) { sc.feasibility += 1; ev.feasibility.push(`Represented by ${org.repName}, ${org.repTitle}.`); }

  const criteria = PN_CRITERIA.map((k) => { const s = clamp(sc[k]); return { key: k, label: PN_CRITERION_LABEL[k], weight: weights[k], score: s, points: Math.round((s / 10) * weights[k] * 10) / 10, evidence: ev[k].length ? ev[k] : ['Nothing in the application speaks to this yet.'] }; });
  const totalWeight = PN_CRITERIA.reduce((s, k) => s + weights[k], 0) || 100;
  const score = Math.round(criteria.reduce((s, c) => s + c.points, 0) * (100 / totalWeight));
  const band: PnAssessment['band'] = score >= 75 ? 'strong' : score >= 55 ? 'promising' : score >= 35 ? 'developing' : 'weak';

  const missing: string[] = [];
  if (!org.website) missing.push('A website.');
  if (!org.registrationNo) missing.push('Business registration details.');
  if (!docKinds.has('company_profile')) missing.push('A company profile.');
  if (!docKinds.has('proposal') && !docKinds.has('pitch_deck')) missing.push('A written proposal or pitch deck.');
  if (!p.commercialStructure) missing.push('A proposed commercial structure.');
  if (!p.valueForMembers || words(p.valueForMembers) < 15) missing.push('A clear value proposition for members.');
  if (!p.budgetMinor && p.categories.some((c) => ['experiences_sponsorships', 'strategic_international', 'corporate_institutional'].includes(c))) missing.push('An indicative budget.');
  if (!p.outcomes) missing.push('Expected outcomes and success indicators.');

  const risks: string[] = [];
  const flagged = uniq(all.match(RISK));
  if (flagged.length) risks.push(`Sensitive or restricted sectors mentioned: ${flagged.join(', ')}. Check against Quintara’s brand and compliance standards.`);
  if (!org.registrationNo) risks.push('The company’s registration is unverified.');
  if (p.startOn && (Date.parse(p.startOn) - now.getTime()) / 86_400_000 < 14) risks.push('The proposed start leaves little time for due diligence and contracting.');
  if (/\bexclusiv(e|ity)\b/i.test(p.expectations)) risks.push('The applicant expects exclusivity: weigh it against Quintara’s other partners.');
  if (sc.member_value < 3) risks.push('Little evident value for members.');

  const opportunities = [
    ...(p.categories.includes('experiences_sponsorships') ? ['Sponsorship of a signature Quintara Experience.'] : []),
    ...(p.categories.includes('member_benefits') || mem.length ? ['A member privilege, redeemable through the app and verified at the partner.'] : []),
    ...(p.categories.includes('lifestyle_hospitality') ? ['Bookings through QÉRA and the concierge, on a booking commission.'] : []),
    ...(p.categories.includes('maison_retail') ? ['A Maison Quintara collaboration or pop-up.'] : []),
    ...(p.categories.includes('corporate_institutional') ? ['Corporate memberships for the organisation’s leaders and clients.'] : []),
    ...(intl.length ? ['A foothold for Quintara’s international expansion.'] : []),
    ...(p.categories.includes('technology_innovation') ? ['An integration with QÉRA or Quintara Payments, after technical review.'] : []),
  ];
  const nextSteps = score >= 75 && missing.length <= 1 ? ['Assign a relationship manager and arrange a discovery meeting.', 'Begin due diligence: registration, references and brand fit.', 'Prepare indicative commercial terms for negotiation.']
    : score >= 55 ? [...(missing.length ? [`Request the missing information: ${missing.slice(0, 3).join(' ')}`] : []), 'Move to due diligence once complete.', 'Consider a discovery meeting.']
      : score >= 35 ? ['Request more information before investing time.', ...(missing.length ? [missing.slice(0, 3).join(' ')] : [])]
        : ['Thank the applicant; the fit is not evident at present. Keep on file.'];
  const top = [...criteria].sort((a, b) => b.points / b.weight - a.points / a.weight);
  const summary = `${org.name}${org.industry ? ` (${org.industry}${org.city ? `, ${org.city}` : ''})` : ''} proposes “${p.title}” under ${p.categories.map((c) => input.categoryNames[c] ?? c).join(', ')}. Strongest on ${top[0]!.label.toLowerCase()}${top[1] ? ` and ${top[1].label.toLowerCase()}` : ''}; weakest on ${top[top.length - 1]!.label.toLowerCase()}.`;
  const brief = [
    `Executive partnership brief: ${org.name}`,
    `Indicative alignment ${score}/100 (${band}).`,
    summary,
    p.budgetMinor ? `Indicative budget ${R(p.budgetMinor)}${p.startOn ? `, starting ${p.startOn}` : ''}.` : '',
    opportunities.length ? `Opportunities: ${opportunities.join(' ')}` : '',
    risks.length ? `Risks: ${risks.join(' ')}` : 'No material risks evident from the application.',
    missing.length ? `Missing: ${missing.join(' ')}` : 'The application is complete.',
    `Recommended next steps: ${nextSteps.join(' ')}`,
  ].filter(Boolean).join('\n');
  return { score, band, criteria, summary, opportunities, missing, risks, nextSteps, brief, weights, assessedAt: now.toISOString(), disclaimer: 'An indicative assessment by QÉRA from the application alone. It is not a decision: authorised management decides every partnership.' };
}
