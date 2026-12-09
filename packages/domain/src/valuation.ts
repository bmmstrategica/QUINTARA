/**
 * Quintara's company valuation engine.
 *
 * One pure function, `valueCompany(baseline, assumptions)`, turns a baseline (the last twelve months, read from the
 * general ledger, the membership records, the partnership network and the cap table, or an illustrative set of figures
 * when the ledger is too young to value) and a set of assumptions (management's and the market's) into:
 *
 *  - a five-year forecast, division by division (membership subscriptions, experiences, QÉRA and the technology
 *    platforms, Maison Quintara, concierge, strategic partnerships), with EBITDA and free cash flow;
 *  - five valuations: discounted cash flow, comparable companies, revenue and EBITDA multiples, sum of the parts and
 *    the venture capital method, each with its own low-to-high range;
 *  - a weighted enterprise value with a confidence range, the bridge to equity, the value of a share and of each holding;
 *  - a financial health score (0–100), investor attractiveness and the Rule of 40;
 *  - the value at the end of each forecast year.
 *
 * The same code runs in the Admin Console (so a slider recalculates instantly) and in the API (so a saved snapshot,
 * a report and an approval all rest on exactly the figures the person saw).
 *
 * Double counting is avoided by construction: central (corporate) costs are counted once, either deducted from group
 * EBITDA or allocated across the divisions in the sum of the parts, never both; revenue one division charges another
 * (internal recharges) is eliminated before any division is valued; and cash is added once, in the equity bridge.
 *
 * Amounts are in rand (not cents). Rates are fractions (0.12 is 12%).
 */
import { shownMajor } from './index.ts';

export const VALUATION_DIVISIONS = ['membership', 'experiences', 'qera', 'boutique', 'concierge', 'partnerships'] as const;
export type ValuationDivision = (typeof VALUATION_DIVISIONS)[number];
export const VALUATION_DIVISION_LABELS: Record<ValuationDivision, string> = {
  membership: 'Membership subscriptions', experiences: 'Luxury experiences', qera: 'QÉRA & technology platforms',
  boutique: 'Maison Quintara', concierge: 'Concierge & lifestyle services', partnerships: 'Strategic partnerships',
};
/** Revenue that recurs by contract: subscriptions, platform plans and partnership retainers. */
const RECURRING: Record<ValuationDivision, number> = { membership: 1, experiences: 0, qera: 0.85, boutique: 0, concierge: 0.3, partnerships: 0.8 };

export const VALUATION_METHODS = ['dcf', 'comparables', 'multiples', 'sotp', 'vc'] as const;
export type ValuationMethod = (typeof VALUATION_METHODS)[number];
export const VALUATION_METHOD_LABELS: Record<ValuationMethod, string> = {
  dcf: 'Discounted cash flow', comparables: 'Comparable companies', multiples: 'Revenue & EBITDA multiples', sotp: 'Sum of the parts', vc: 'Venture capital method',
};

export const VALUATION_SCENARIOS = ['bear', 'base', 'bull'] as const;
export type ValuationScenario = (typeof VALUATION_SCENARIOS)[number];
export const VALUATION_SCENARIO_LABELS: Record<ValuationScenario, string> = { bear: 'Bear case', base: 'Base case', bull: 'Bull case' };

/** Where a figure comes from; every figure the console shows carries one. */
export type ValuationSource = 'actual' | 'illustrative' | 'assumption' | 'market' | 'derived';
export const VALUATION_SOURCE_LABELS: Record<ValuationSource, string> = {
  actual: 'Actual · ledger and records', illustrative: 'Illustrative · not actual results', assumption: 'Management assumption', market: 'Market data · illustrative, to be refreshed', derived: 'Calculated by the model',
};

type ByDivision<T> = Record<ValuationDivision, T>;
const byDivision = <T>(f: (d: ValuationDivision) => T): ByDivision<T> => Object.fromEntries(VALUATION_DIVISIONS.map((d) => [d, f(d)])) as ByDivision<T>;

/* ---------- The baseline: the last twelve months ---------- */

export interface ValuationBaseline {
  source: 'actual' | 'illustrative';
  asAt: string;
  /** Net revenue in the last twelve months, by division (rand). */
  revenue: ByDivision<number>;
  /** Division EBITDA before central costs, as a share of its revenue. */
  contributionMargin: ByDivision<number>;
  grossMargin: ByDivision<number>;
  /** Revenue no division claims (corporate), and central costs (rand, positive). */
  otherRevenue: number;
  centralCosts: number;
  /** Revenue one division charged another, included above and eliminated before valuing (rand). */
  intercompany: number;
  /** Net revenue in the twelve months before, for growth. */
  priorRevenue: number;
  cash: number;
  debt: number;
  /** Liabilities that behave like debt: taxes overdue, shareholder loans, provisions (rand). */
  debtLike: number;
  members: number;
  newMembers: number;
  churnedMembers: number;
  /** Membership revenue per member per year (rand). */
  arpm: number;
  /** Cost to acquire a member (rand), or null when unknown. */
  cac: number | null;
  /** Share of members actively using QÉRA (0–1). */
  platformAdoption: number;
  partnerships: number;
  /** Average annual value of a partnership contract (rand). */
  partnershipValue: number;
  sharesOutstanding: number;
  optionPool: number;
  holders: { name: string; kind: string; shares: number }[];
  capitalRaised: number;
  /** Which figures came from the books, and which were filled in. */
  notes: string[];
}

/** Illustrative figures for Quintara: realistic for a young South African luxury members' platform, and never actual. */
export const ILLUSTRATIVE_BASELINE: ValuationBaseline = {
  source: 'illustrative', asAt: '',
  revenue: { membership: 16_800_000, experiences: 9_400_000, qera: 3_100_000, boutique: 4_200_000, concierge: 2_600_000, partnerships: 2_500_000 },
  contributionMargin: { membership: 0.46, experiences: 0.14, qera: 0.18, boutique: 0.10, concierge: 0.12, partnerships: 0.70 },
  grossMargin: { membership: 0.82, experiences: 0.38, qera: 0.72, boutique: 0.52, concierge: 0.45, partnerships: 0.90 },
  otherRevenue: 0, centralCosts: 11_500_000, intercompany: 400_000, priorRevenue: 27_900_000,
  cash: 14_200_000, debt: 3_000_000, debtLike: 600_000,
  members: 1_150, newMembers: 420, churnedMembers: 175, arpm: 14_600, cac: 6_800, platformAdoption: 0.45,
  partnerships: 18, partnershipValue: 139_000,
  sharesOutstanding: 9_200_000, optionPool: 800_000,
  holders: [
    { name: 'Founders', kind: 'founder', shares: 6_100_000 }, { name: 'Seed investors', kind: 'investor', shares: 2_350_000 },
    { name: 'Strategic partners', kind: 'investor', shares: 450_000 }, { name: 'Employees (issued)', kind: 'employee', shares: 300_000 },
  ],
  capitalRaised: 22_000_000,
  notes: ['Illustrative figures for Quintara, prepared to demonstrate the model. They are not actual results and must not be presented as such.'],
};

/* ---------- Assumptions ---------- */

export interface ValuationAssumptions {
  // Growth, acquisition and engagement
  revenueGrowth: number; growthFade: number;
  memberAcquisition: number; acquisitionGrowth: number; retention: number; arpmGrowth: number;
  platformAdoption: number; engagementUplift: number;
  partnershipGrowth: number; partnershipValueGrowth: number;
  // Profitability and costs
  marginExpansion: number; opexAdjustment: number; centralCostGrowth: number;
  capexShare: number; daShare: number; nwcShare: number; taxRate: number;
  // Capital
  newCapital: number; newDebt: number;
  // Market
  inflation: number; riskFreeRate: number; equityRiskPremium: number; beta: number; countryRisk: number; sizePremium: number;
  costOfDebt: number; targetDebtRatio: number; terminalGrowth: number;
  revenueMultiple: number; ebitdaMultiple: number; marketSentiment: number; privateDiscount: number;
  divisionMultiples: ByDivision<number>;
  // Venture capital method
  targetIrr: number; exitMultiple: number; dilution: number;
  weights: Record<ValuationMethod, number>;
}

const DIV_MULTIPLES: ByDivision<number> = { membership: 3.0, experiences: 1.6, qera: 6.0, boutique: 1.8, concierge: 1.3, partnerships: 3.5 };

export const VALUATION_PRESETS: Record<ValuationScenario, ValuationAssumptions> = {
  base: {
    revenueGrowth: 0.34, growthFade: 0.74, memberAcquisition: 1.1, acquisitionGrowth: 0.12, retention: 0.84, arpmGrowth: 0.07,
    platformAdoption: 0.5, engagementUplift: 0.05, partnershipGrowth: 0.18, partnershipValueGrowth: 0.08,
    marginExpansion: 0.08, opexAdjustment: 0, centralCostGrowth: 0.06, capexShare: 0.04, daShare: 0.03, nwcShare: 0.02, taxRate: 0.27,
    newCapital: 0, newDebt: 0,
    inflation: 0.045, riskFreeRate: 0.102, equityRiskPremium: 0.06, beta: 1.25, countryRisk: 0.028, sizePremium: 0.04,
    costOfDebt: 0.125, targetDebtRatio: 0.1, terminalGrowth: 0.055,
    revenueMultiple: 2.6, ebitdaMultiple: 14, marketSentiment: 1, privateDiscount: 0.25, divisionMultiples: { ...DIV_MULTIPLES },
    targetIrr: 0.35, exitMultiple: 3, dilution: 0.15,
    weights: { dcf: 0.3, comparables: 0.2, multiples: 0.15, sotp: 0.2, vc: 0.15 },
  },
  bear: {
    revenueGrowth: 0.16, growthFade: 0.68, memberAcquisition: 0.8, acquisitionGrowth: 0.04, retention: 0.76, arpmGrowth: 0.04,
    platformAdoption: 0.35, engagementUplift: 0.02, partnershipGrowth: 0.06, partnershipValueGrowth: 0.04,
    marginExpansion: 0.03, opexAdjustment: 0.05, centralCostGrowth: 0.08, capexShare: 0.05, daShare: 0.03, nwcShare: 0.03, taxRate: 0.27,
    newCapital: 0, newDebt: 0,
    inflation: 0.065, riskFreeRate: 0.118, equityRiskPremium: 0.07, beta: 1.4, countryRisk: 0.038, sizePremium: 0.05,
    costOfDebt: 0.145, targetDebtRatio: 0.1, terminalGrowth: 0.05,
    revenueMultiple: 1.7, ebitdaMultiple: 10, marketSentiment: 0.8, privateDiscount: 0.32, divisionMultiples: { membership: 2.1, experiences: 1.1, qera: 3.8, boutique: 1.2, concierge: 0.9, partnerships: 2.4 },
    targetIrr: 0.4, exitMultiple: 2, dilution: 0.2,
    weights: { dcf: 0.3, comparables: 0.2, multiples: 0.15, sotp: 0.2, vc: 0.15 },
  },
  bull: {
    revenueGrowth: 0.52, growthFade: 0.8, memberAcquisition: 1.45, acquisitionGrowth: 0.2, retention: 0.89, arpmGrowth: 0.1,
    platformAdoption: 0.68, engagementUplift: 0.09, partnershipGrowth: 0.3, partnershipValueGrowth: 0.12,
    marginExpansion: 0.13, opexAdjustment: -0.03, centralCostGrowth: 0.05, capexShare: 0.04, daShare: 0.03, nwcShare: 0.015, taxRate: 0.27,
    newCapital: 0, newDebt: 0,
    inflation: 0.04, riskFreeRate: 0.095, equityRiskPremium: 0.055, beta: 1.15, countryRisk: 0.024, sizePremium: 0.035,
    costOfDebt: 0.115, targetDebtRatio: 0.1, terminalGrowth: 0.06,
    revenueMultiple: 3.6, ebitdaMultiple: 18, marketSentiment: 1.15, privateDiscount: 0.2, divisionMultiples: { membership: 3.9, experiences: 2.1, qera: 8.5, boutique: 2.4, concierge: 1.7, partnerships: 4.6 },
    targetIrr: 0.3, exitMultiple: 4, dilution: 0.12,
    weights: { dcf: 0.3, comparables: 0.2, multiples: 0.15, sotp: 0.2, vc: 0.15 },
  },
};

/** Listed peer groups and their trading multiples. Illustrative: refresh from a market data provider before relying on them. */
export const PEER_GROUPS: { name: string; examples: string; evRevenue: number; evEbitda: number }[] = [
  { name: "Global private members' clubs", examples: 'Listed members-only hospitality groups', evRevenue: 2.4, evEbitda: 16 },
  { name: 'Luxury hospitality & experiences', examples: 'Luxury hotel and experience operators', evRevenue: 3.1, evEbitda: 14 },
  { name: 'Luxury goods & retail', examples: 'Luxury fashion houses and retailers', evRevenue: 3.6, evEbitda: 15 },
  { name: 'Vertical SaaS & AI platforms', examples: 'Subscription software with AI assistants', evRevenue: 6.5, evEbitda: 28 },
  { name: 'Experience & travel marketplaces', examples: 'Online experience and travel platforms', evRevenue: 4.2, evEbitda: 19 },
  { name: 'Lifestyle & concierge services', examples: 'Concierge and lifestyle management firms', evRevenue: 1.4, evEbitda: 10 },
  { name: 'Emerging-market consumer internet', examples: 'African and EM consumer platforms', evRevenue: 2.2, evEbitda: 13 },
];

/** The ranges the console's sliders move within. [min, max, step, format] */
export const ASSUMPTION_LIMITS: Partial<Record<keyof ValuationAssumptions, [number, number, number, 'pct' | 'x' | 'num' | 'rand']>> = {
  revenueGrowth: [-0.2, 1, 0.01, 'pct'], growthFade: [0.4, 0.95, 0.01, 'num'], memberAcquisition: [0.2, 3, 0.05, 'x'], acquisitionGrowth: [-0.2, 0.6, 0.01, 'pct'],
  retention: [0.5, 0.98, 0.01, 'pct'], arpmGrowth: [-0.1, 0.3, 0.005, 'pct'], platformAdoption: [0.05, 0.95, 0.01, 'pct'], engagementUplift: [0, 0.2, 0.005, 'pct'],
  partnershipGrowth: [-0.2, 0.8, 0.01, 'pct'], partnershipValueGrowth: [-0.1, 0.4, 0.01, 'pct'],
  marginExpansion: [-0.1, 0.25, 0.005, 'pct'], opexAdjustment: [-0.3, 0.3, 0.01, 'pct'], centralCostGrowth: [-0.1, 0.3, 0.005, 'pct'],
  capexShare: [0, 0.15, 0.005, 'pct'], daShare: [0, 0.12, 0.005, 'pct'], nwcShare: [-0.1, 0.15, 0.005, 'pct'], taxRate: [0, 0.4, 0.01, 'pct'],
  newCapital: [0, 200_000_000, 1_000_000, 'rand'], newDebt: [0, 100_000_000, 500_000, 'rand'],
  inflation: [0, 0.15, 0.0025, 'pct'], riskFreeRate: [0.03, 0.18, 0.0025, 'pct'], equityRiskPremium: [0.03, 0.1, 0.0025, 'pct'], beta: [0.6, 2.2, 0.05, 'num'],
  countryRisk: [0, 0.08, 0.0025, 'pct'], sizePremium: [0, 0.08, 0.0025, 'pct'], costOfDebt: [0.05, 0.25, 0.0025, 'pct'], targetDebtRatio: [0, 0.6, 0.01, 'pct'],
  terminalGrowth: [0, 0.09, 0.0025, 'pct'], revenueMultiple: [0.5, 10, 0.1, 'x'], ebitdaMultiple: [4, 35, 0.5, 'x'], marketSentiment: [0.5, 1.5, 0.01, 'x'],
  privateDiscount: [0, 0.5, 0.01, 'pct'], targetIrr: [0.15, 0.7, 0.01, 'pct'], exitMultiple: [0.5, 10, 0.1, 'x'], dilution: [0, 0.5, 0.01, 'pct'],
};

/** Each assumption's plain-English name and where it comes from. */
export const ASSUMPTION_INFO: Record<Exclude<keyof ValuationAssumptions, 'divisionMultiples' | 'weights'>, { label: string; group: string; source: ValuationSource }> = {
  revenueGrowth: { label: 'Revenue growth, year 1', group: 'Growth & acquisition', source: 'assumption' },
  growthFade: { label: 'Growth persistence (fade)', group: 'Growth & acquisition', source: 'assumption' },
  memberAcquisition: { label: 'Member acquisition vs last year', group: 'Growth & acquisition', source: 'assumption' },
  acquisitionGrowth: { label: 'Acquisition growth a year', group: 'Growth & acquisition', source: 'assumption' },
  retention: { label: 'Member retention', group: 'Retention & engagement', source: 'assumption' },
  arpmGrowth: { label: 'Revenue per member growth', group: 'Retention & engagement', source: 'assumption' },
  platformAdoption: { label: 'QÉRA platform adoption', group: 'Retention & engagement', source: 'assumption' },
  engagementUplift: { label: 'Cross-sell uplift from engagement', group: 'Retention & engagement', source: 'assumption' },
  partnershipGrowth: { label: 'Partnership contracts growth', group: 'Growth & acquisition', source: 'assumption' },
  partnershipValueGrowth: { label: 'Partnership contract value growth', group: 'Growth & acquisition', source: 'assumption' },
  marginExpansion: { label: 'Margin expansion by year 5', group: 'Profitability & costs', source: 'assumption' },
  opexAdjustment: { label: 'Central cost change now', group: 'Profitability & costs', source: 'assumption' },
  centralCostGrowth: { label: 'Central cost growth (real)', group: 'Profitability & costs', source: 'assumption' },
  capexShare: { label: 'Capital expenditure, % revenue', group: 'Profitability & costs', source: 'assumption' },
  daShare: { label: 'Depreciation, % revenue', group: 'Profitability & costs', source: 'assumption' },
  nwcShare: { label: 'Working capital, % of revenue growth', group: 'Profitability & costs', source: 'assumption' },
  taxRate: { label: 'Corporate tax rate', group: 'Profitability & costs', source: 'market' },
  newCapital: { label: 'New equity raised', group: 'Capital structure', source: 'assumption' },
  newDebt: { label: 'New debt drawn', group: 'Capital structure', source: 'assumption' },
  inflation: { label: 'Inflation (CPI)', group: 'Market & rates', source: 'market' },
  riskFreeRate: { label: 'Risk-free rate (SA 10-year)', group: 'Market & rates', source: 'market' },
  equityRiskPremium: { label: 'Equity risk premium', group: 'Market & rates', source: 'market' },
  beta: { label: 'Beta', group: 'Market & rates', source: 'market' },
  countryRisk: { label: 'Country risk premium', group: 'Market & rates', source: 'market' },
  sizePremium: { label: 'Size & stage premium', group: 'Market & rates', source: 'assumption' },
  costOfDebt: { label: 'Cost of debt', group: 'Market & rates', source: 'market' },
  targetDebtRatio: { label: 'Target debt / capital', group: 'Capital structure', source: 'assumption' },
  terminalGrowth: { label: 'Terminal growth', group: 'Market & rates', source: 'assumption' },
  revenueMultiple: { label: 'Sector EV / forward revenue', group: 'Multiples & sentiment', source: 'market' },
  ebitdaMultiple: { label: 'Sector EV / forward EBITDA', group: 'Multiples & sentiment', source: 'market' },
  marketSentiment: { label: 'Market sentiment', group: 'Multiples & sentiment', source: 'assumption' },
  privateDiscount: { label: 'Private company discount', group: 'Multiples & sentiment', source: 'assumption' },
  targetIrr: { label: 'Investor target return (VC)', group: 'Multiples & sentiment', source: 'assumption' },
  exitMultiple: { label: 'Exit EV / revenue (VC)', group: 'Multiples & sentiment', source: 'assumption' },
  dilution: { label: 'Future dilution (VC)', group: 'Multiples & sentiment', source: 'assumption' },
};
export const ASSUMPTION_GROUPS = ['Growth & acquisition', 'Retention & engagement', 'Profitability & costs', 'Capital structure', 'Market & rates', 'Multiples & sentiment'] as const;

/* ---------- Results ---------- */

export interface ForecastYear {
  year: number;
  revenue: ByDivision<number>; otherRevenue: number; intercompany: number; totalRevenue: number; growth: number;
  contribution: ByDivision<number>; centralCosts: number; ebitda: number; ebitdaMargin: number;
  depreciation: number; ebit: number; tax: number; capex: number; workingCapital: number; fcf: number;
  members: number; newMembers: number; arpm: number; partnerships: number;
  cash: number; enterpriseValue: number;
}
export interface MethodResult { method: ValuationMethod; label: string; value: number; low: number; high: number; weight: number; usable: boolean; detail: string[] }
export interface SotpLine { division: ValuationDivision; label: string; revenue: number; allocatedCosts: number; margin: number; multiple: number; quality: number; value: number }
export interface HealthPart { key: string; label: string; score: number; weight: number; value: string }
export interface ValuationResult {
  source: 'actual' | 'illustrative';
  forecast: ForecastYear[];
  ttm: { revenue: number; ebitda: number; ebitdaMargin: number; growth: number; mrr: number; arr: number; recurringShare: number; grossMargin: number; contribution: ByDivision<number>; revenueByDivision: ByDivision<number> };
  wacc: number; costOfEquity: number;
  methods: MethodResult[];
  sotp: SotpLine[];
  dcf: { pvForecast: number; pvTerminal: number; terminalValue: number; exitCrossCheck: number; terminalShare: number };
  enterpriseValue: number; low: number; high: number; confidence: 'High' | 'Moderate' | 'Low'; dispersion: number;
  equity: { enterpriseValue: number; cash: number; newCapital: number; debt: number; debtLike: number; equityValue: number };
  shares: { outstanding: number; optionPool: number; newShares: number; fullyDiluted: number; pricePerShare: number; preMoney: number; postMoney: number };
  ownership: { name: string; kind: string; shares: number; stake: number; value: number }[];
  health: { score: number; label: string; parts: HealthPart[] };
  investor: { score: number; label: string; ruleOf40: number; nrr: number; ltvToCac: number | null; paybackMonths: number | null; positioning: string };
}

/* ---------- The engine ---------- */

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const lin = (x: number, x0: number, x1: number) => clamp((x - x0) / (x1 - x0), 0, 1);
const sum = (xs: number[]) => xs.reduce((s, n) => s + n, 0);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length / 2; return s.length ? (s.length % 2 ? s[Math.floor(m)]! : (s[m - 1]! + s[m]!) / 2) : 0; };
const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); if (!s.length) return 0; const i = (s.length - 1) * q; const lo = Math.floor(i); return s[lo]! + (s[Math.min(lo + 1, s.length - 1)]! - s[lo]!) * (i - lo); };
const ttmRevenue = (b: ValuationBaseline) => sum(VALUATION_DIVISIONS.map((d) => b.revenue[d])) + b.otherRevenue - b.intercompany;

export function costOfCapital(a: ValuationAssumptions) {
  const costOfEquity = a.riskFreeRate + a.beta * a.equityRiskPremium + a.countryRisk + a.sizePremium;
  const wacc = (1 - a.targetDebtRatio) * costOfEquity + a.targetDebtRatio * a.costOfDebt * (1 - a.taxRate);
  return { costOfEquity, wacc };
}

/** Six years of projections (the sixth only to value year five forward). */
function project(b: ValuationBaseline, a: ValuationAssumptions): ForecastYear[] {
  const years: ForecastYear[] = [];
  const rev0 = ttmRevenue(b);
  const icShare = rev0 > 0 ? b.intercompany / (rev0 + b.intercompany) : 0;
  let prevRev = { ...b.revenue }, prevOther = b.otherRevenue, prevTotal = rev0;
  let members = b.members, newMembers = b.newMembers * a.memberAcquisition, partnerships = b.partnerships, partnershipValue = b.partnershipValue;
  let central = b.centralCosts * (1 + a.opexAdjustment);
  let cash = b.cash + a.newCapital + a.newDebt, nol = 0;
  const debt = b.debt + a.newDebt;
  for (let t = 1; t <= 6; t++) {
    const g = a.terminalGrowth + (a.revenueGrowth - a.terminalGrowth) * a.growthFade ** (t - 1);
    const uplift = a.engagementUplift * a.platformAdoption;
    const startMembers = members;
    if (t > 1) newMembers *= 1 + a.acquisitionGrowth;
    members = members * a.retention + newMembers;
    const arpm = b.arpm * (1 + a.arpmGrowth) ** t;
    const rev = {} as ByDivision<number>;
    rev.membership = b.members > 0 && b.arpm > 0 ? ((startMembers + members) / 2) * arpm : prevRev.membership * (1 + g);
    rev.experiences = prevRev.experiences * (1 + g + uplift);
    rev.concierge = prevRev.concierge * (1 + g + uplift * 0.8);
    rev.boutique = prevRev.boutique * (1 + g + uplift * 0.6);
    // Adoption above (or below) today's moves QÉRA's revenue over two years, then growth carries on from there.
    const ramp = (n: number) => (b.platformAdoption > 0 ? 1 + (a.platformAdoption / b.platformAdoption - 1) * Math.min(1, n / 2) : 1);
    rev.qera = prevRev.qera * (1 + g) * (ramp(t) / ramp(t - 1));
    if (b.partnerships > 0 && b.partnershipValue > 0) {
      partnerships *= 1 + a.partnershipGrowth; partnershipValue *= 1 + a.partnershipValueGrowth;
      rev.partnerships = partnerships * partnershipValue;
    } else rev.partnerships = prevRev.partnerships * (1 + g);
    const otherRevenue = prevOther * (1 + g);
    const gross = sum(VALUATION_DIVISIONS.map((d) => rev[d])) + otherRevenue;
    const intercompany = gross * icShare;
    const totalRevenue = gross - intercompany;
    const expand = a.marginExpansion * Math.min(1, t / 5);
    const contribution = byDivision((d) => rev[d] * (b.contributionMargin[d] + expand));
    central *= 1 + a.inflation + a.centralCostGrowth;
    // A recharge is revenue to one division and an equal cost to another, so it nets out of group EBITDA by itself.
    const ebitda = sum(VALUATION_DIVISIONS.map((d) => contribution[d])) + otherRevenue - central;
    const depreciation = totalRevenue * a.daShare;
    const ebit = ebitda - depreciation;
    // Losses carried forward shelter later profits from tax.
    let taxable = ebit;
    if (taxable < 0) { nol += -taxable; taxable = 0; } else { const used = Math.min(nol, taxable); nol -= used; taxable -= used; }
    const tax = taxable * a.taxRate;
    const capex = totalRevenue * a.capexShare;
    const workingCapital = (totalRevenue - prevTotal) * a.nwcShare;
    const fcf = ebitda - tax - capex - workingCapital;
    cash += fcf - debt * a.costOfDebt * (1 - a.taxRate);
    years.push({
      year: t, revenue: rev, otherRevenue, intercompany, totalRevenue, growth: prevTotal ? totalRevenue / prevTotal - 1 : 0,
      contribution, centralCosts: central, ebitda, ebitdaMargin: totalRevenue ? ebitda / totalRevenue : 0, depreciation, ebit, tax, capex, workingCapital, fcf,
      members, newMembers, arpm, partnerships, cash, enterpriseValue: 0,
    });
    prevRev = rev; prevOther = otherRevenue; prevTotal = totalRevenue;
  }
  return years;
}

/** The forward-multiples value of a year's figures: what the market would pay for next year's revenue and EBITDA. */
function forwardValue(revenue: number, ebitda: number, a: ValuationAssumptions) {
  const byRevenue = revenue * a.revenueMultiple;
  const value = ebitda > 0 ? 0.6 * byRevenue + 0.4 * ebitda * a.ebitdaMultiple : byRevenue;
  return value * a.marketSentiment * (1 - a.privateDiscount);
}

export function valueCompany(b: ValuationBaseline, a: ValuationAssumptions): ValuationResult {
  const years = project(b, a);
  const forecast = years.slice(0, 5);
  const y1 = years[0]!, y5 = years[4]!, y6 = years[5]!;
  const rev0 = ttmRevenue(b);
  const contribution0 = byDivision((d) => b.revenue[d] * b.contributionMargin[d]);
  const ebitda0 = sum(VALUATION_DIVISIONS.map((d) => contribution0[d])) + b.otherRevenue - b.centralCosts;
  const { costOfEquity, wacc } = costOfCapital(a);
  const debt = b.debt + a.newDebt;

  // 1. Discounted cash flow: five years of free cash flow, and a Gordon growth terminal value.
  const dcfAt = (w: number, g: number) => {
    const spread = Math.max(0.02, w - g);
    const pv = sum(forecast.map((y) => y.fcf / (1 + w) ** y.year));
    const tv = Math.max(0, y5.fcf * (1 + g) / spread);
    const pvTv = tv / (1 + w) ** 5;
    return { pv, tv, pvTv, ev: pv + pvTv };
  };
  const d0 = dcfAt(wacc, a.terminalGrowth);
  const dLow = dcfAt(wacc + 0.015, a.terminalGrowth - 0.0075).ev, dHigh = dcfAt(Math.max(a.terminalGrowth + 0.025, wacc - 0.015), a.terminalGrowth + 0.0075).ev;
  const exitCrossCheck = (y5.ebitda > 0 ? y5.ebitda * a.ebitdaMultiple : y5.totalRevenue * a.revenueMultiple) / (1 + wacc) ** 5;

  // 2. Comparable companies: the peers' trading multiples on the last twelve months.
  const peerValues = PEER_GROUPS.map((p) => {
    const r = rev0 * p.evRevenue, e = ebitda0 > 0 ? ebitda0 * p.evEbitda : null;
    return (e === null ? r : 0.5 * r + 0.5 * e) * a.marketSentiment * (1 - a.privateDiscount);
  });
  const comps = median(peerValues);

  // 3. Multiples: the sector's forward multiples on next year's revenue and EBITDA.
  const multiples = forwardValue(y1.totalRevenue, y1.ebitda, a);

  // 4. Sum of the parts: each division on its own multiple, central costs allocated (not deducted again), internal revenue removed.
  const extRevenue = byDivision((d) => y1.revenue[d] * (1 - (y1.intercompany / Math.max(1, y1.totalRevenue + y1.intercompany))));
  const extTotal = sum(VALUATION_DIVISIONS.map((d) => extRevenue[d])) || 1;
  const BENCH: ByDivision<number> = { membership: 0.25, experiences: 0.08, qera: 0.15, boutique: 0.08, concierge: 0.08, partnerships: 0.45 };
  const sotp: SotpLine[] = VALUATION_DIVISIONS.map((d) => {
    const allocatedCosts = y1.centralCosts * (extRevenue[d] / extTotal);
    const margin = extRevenue[d] ? (y1.contribution[d] - allocatedCosts) / extRevenue[d] : 0;
    const quality = clamp(1 + 1.5 * (margin - BENCH[d]), 0.5, 1.5);
    const multiple = a.divisionMultiples[d];
    return { division: d, label: VALUATION_DIVISION_LABELS[d], revenue: extRevenue[d], allocatedCosts, margin, multiple, quality, value: extRevenue[d] * multiple * quality * a.marketSentiment * (1 - a.privateDiscount) };
  });
  const sotpTotal = sum(sotp.map((s) => s.value));

  // 5. Venture capital method: the exit value in year five, discounted at the investor's target return, after dilution.
  const vcAt = (irr: number) => {
    const exit = y5.totalRevenue * a.exitMultiple * a.marketSentiment;
    const postMoney = exit / (1 + irr) ** 5 * (1 - a.dilution);
    // New money adds the same to the post-money value and to cash, so it leaves enterprise value unchanged.
    return postMoney - (b.cash + a.newDebt) + debt;
  };
  const vc = vcAt(a.targetIrr);

  const raw: Omit<MethodResult, 'weight' | 'usable'>[] = [
    { method: 'dcf', label: VALUATION_METHOD_LABELS.dcf, value: d0.ev, low: Math.min(dLow, dHigh), high: Math.max(dLow, dHigh), detail: [`WACC ${(wacc * 100).toFixed(1)}%, terminal growth ${(a.terminalGrowth * 100).toFixed(1)}%`, `Terminal value is ${d0.ev > 0 ? Math.round(d0.pvTv / d0.ev * 100) : 0}% of the value`] },
    { method: 'comparables', label: VALUATION_METHOD_LABELS.comparables, value: comps, low: quantile(peerValues, 0.25), high: quantile(peerValues, 0.75), detail: [`Median of ${PEER_GROUPS.length} peer groups on trailing figures`, `${Math.round(a.privateDiscount * 100)}% private company discount`] },
    { method: 'multiples', label: VALUATION_METHOD_LABELS.multiples, value: multiples, low: multiples * 0.85, high: multiples * 1.15, detail: [`${a.revenueMultiple.toFixed(1)}× forward revenue${y1.ebitda > 0 ? `, ${a.ebitdaMultiple.toFixed(1)}× forward EBITDA` : ' (EBITDA not yet positive)'}`] },
    { method: 'sotp', label: VALUATION_METHOD_LABELS.sotp, value: sotpTotal, low: sotpTotal * 0.85, high: sotpTotal * 1.15, detail: ['Six divisions on their own multiples', 'Central costs allocated once; internal revenue eliminated'] },
    { method: 'vc', label: VALUATION_METHOD_LABELS.vc, value: vc, low: Math.min(vcAt(a.targetIrr + 0.05), vcAt(a.targetIrr - 0.05)), high: Math.max(vcAt(a.targetIrr + 0.05), vcAt(a.targetIrr - 0.05)), detail: [`${a.exitMultiple.toFixed(1)}× year-five revenue, ${Math.round(a.targetIrr * 100)}% target return, ${Math.round(a.dilution * 100)}% dilution`] },
  ];
  const usable = raw.map((m) => ({ ...m, usable: Number.isFinite(m.value) && m.value > 0 }));
  const wSum = sum(usable.filter((m) => m.usable).map((m) => a.weights[m.method])) || 1;
  const methods: MethodResult[] = usable.map((m) => ({ ...m, weight: m.usable ? a.weights[m.method] / wSum : 0 }));
  const enterpriseValue = sum(methods.map((m) => m.value * m.weight));
  const values = methods.filter((m) => m.usable).map((m) => m.value);
  const mean = values.length ? sum(values) / values.length : 0;
  const dispersion = mean ? Math.sqrt(sum(values.map((v) => (v - mean) ** 2)) / values.length) / mean : 1;
  const widen = b.source === 'illustrative' ? 1.1 : 1;
  const low = sum(methods.map((m) => m.low * m.weight)) / widen;
  const high = sum(methods.map((m) => m.high * m.weight)) * widen;
  const confidence: ValuationResult['confidence'] = dispersion < 0.25 ? 'High' : dispersion < 0.5 ? 'Moderate' : 'Low';

  // The bridge to equity: cash added once; debt and debt-like items taken off.
  const cash = b.cash + a.newDebt;
  const equityValue = enterpriseValue + cash + a.newCapital - debt - b.debtLike;
  const preMoney = equityValue - a.newCapital;
  const existing = b.sharesOutstanding + b.optionPool;
  const pricePerShare = existing > 0 && preMoney > 0 ? preMoney / existing : 0;
  const newShares = pricePerShare > 0 ? a.newCapital / pricePerShare : 0;
  const fullyDiluted = existing + newShares;
  const ownership = [
    ...b.holders.map((h) => ({ name: h.name, kind: h.kind, shares: h.shares })),
    ...(b.optionPool ? [{ name: 'Option pool (unissued)', kind: 'pool', shares: b.optionPool }] : []),
    ...(newShares ? [{ name: 'New investors (this round)', kind: 'investor', shares: newShares }] : []),
  ].map((h) => ({ ...h, stake: fullyDiluted ? h.shares / fullyDiluted : 0, value: h.shares * pricePerShare }));

  // Forecast values at each year end.
  // Forecast values at each year end: today's weighted estimate, carried forward as the forward-multiples value grows.
  const fv0 = multiples;
  years.forEach((y, i) => {
    const next = years[i + 1] ?? { totalRevenue: y.totalRevenue * (1 + a.terminalGrowth), ebitda: y.ebitda * (1 + a.terminalGrowth) };
    const fv = forwardValue(next.totalRevenue, next.ebitda, a);
    y.enterpriseValue = fv0 > 0 ? enterpriseValue * (fv / fv0) : fv;
  });
  void y6;

  // Health and investor attractiveness.
  // Health reads today's position and the year ahead together, so new capital, new debt and the plan all count.
  const growth = b.priorRevenue > 0 ? rev0 / b.priorRevenue - 1 : y1.growth;
  const margin0 = rev0 ? ebitda0 / rev0 : 0;
  const healthGrowth = (growth + y1.growth) / 2, healthMargin = (margin0 + y1.ebitdaMargin) / 2;
  const capex0 = rev0 * a.capexShare;
  const monthlyBurn = Math.max(0, (capex0 - ebitda0) / 12, -y1.fcf / 12);
  const liquid = b.cash + a.newCapital + a.newDebt;
  const runway = monthlyBurn > 0 ? liquid / monthlyBurn : 60;
  const churnRate = b.members ? b.churnedMembers / b.members : 1 - a.retention;
  const retention = b.members ? (1 - churnRate + a.retention) / 2 : a.retention;
  const ltv = churnRate > 0 ? b.arpm * b.grossMargin.membership / churnRate : null;
  const ltvToCac = ltv !== null && b.cac ? ltv / b.cac : null;
  const paybackMonths = b.cac && b.arpm ? b.cac / (b.arpm * b.grossMargin.membership / 12) : null;
  const leverageBase = Math.max(ebitda0, y1.ebitda);
  const leverage = leverageBase > 0 ? (debt + b.debtLike - liquid) / leverageBase : (debt + b.debtLike) > liquid ? 6 : 0;
  const parts: HealthPart[] = [
    { key: 'growth', label: 'Revenue growth (trailing and next year)', weight: 0.2, score: lin(healthGrowth, 0, 0.5), value: `${(healthGrowth * 100).toFixed(1)}%` },
    { key: 'profitability', label: 'EBITDA margin (trailing and next year)', weight: 0.2, score: lin(healthMargin, -0.2, 0.25), value: `${(healthMargin * 100).toFixed(1)}%` },
    { key: 'liquidity', label: 'Cash runway', weight: 0.2, score: lin(runway, 6, 24), value: runway >= 60 ? 'Self-funding' : `${runway.toFixed(0)} months` },
    { key: 'leverage', label: 'Net debt / EBITDA', weight: 0.1, score: 1 - lin(leverage, 0, 4), value: leverage <= 0 ? 'Net cash' : leverageBase > 0 ? `${leverage.toFixed(1)}×` : 'Net debt, no EBITDA' },
    { key: 'retention', label: 'Member retention', weight: 0.15, score: lin(retention, 0.65, 0.92), value: `${(retention * 100).toFixed(0)}%` },
    { key: 'unit', label: 'LTV / CAC', weight: 0.15, score: ltvToCac === null ? 0.5 : lin(ltvToCac, 1, 5), value: ltvToCac === null ? 'Not measured' : `${ltvToCac.toFixed(1)}×` },
  ];
  const healthScore = Math.round(sum(parts.map((p) => p.score * p.weight)) * 100);
  const healthLabel = healthScore >= 80 ? 'Excellent' : healthScore >= 65 ? 'Strong' : healthScore >= 50 ? 'Sound' : healthScore >= 35 ? 'Watch' : 'Fragile';
  const recurringShare = rev0 ? sum(VALUATION_DIVISIONS.map((d) => b.revenue[d] * RECURRING[d])) / rev0 : 0;
  const ruleOf40 = (growth + margin0) * 100;
  const nrr = a.retention * (1 + a.arpmGrowth);
  const invScore = Math.round(100 * (0.35 * lin(ruleOf40, 0, 60) + 0.2 * recurringShare + 0.2 * lin(nrr, 0.75, 1.1) + 0.1 * lin(rev0, 5_000_000, 150_000_000) + 0.15 * healthScore / 100));
  const invLabel = invScore >= 75 ? 'Highly attractive' : invScore >= 60 ? 'Attractive' : invScore >= 45 ? 'Investable' : invScore >= 30 ? 'Developing' : 'Early';
  const lead = [...VALUATION_DIVISIONS].sort((x, y) => b.revenue[y] - b.revenue[x]);
  const positioning = `A ${recurringShare >= 0.5 ? 'recurring-revenue' : 'transaction-led'} luxury members' platform, led by ${VALUATION_DIVISION_LABELS[lead[0]!].toLowerCase()} and ${VALUATION_DIVISION_LABELS[lead[1]!].toLowerCase()}, ${ruleOf40 >= 40 ? 'above' : 'below'} the Rule of 40 at ${ruleOf40.toFixed(0)}.`;
  const grossMargin = rev0 ? sum(VALUATION_DIVISIONS.map((d) => b.revenue[d] * b.grossMargin[d])) / rev0 : 0;

  return {
    source: b.source, forecast,
    ttm: { revenue: rev0, ebitda: ebitda0, ebitdaMargin: margin0, growth, mrr: b.revenue.membership / 12, arr: (b.revenue.membership + b.revenue.qera * RECURRING.qera + b.revenue.partnerships * RECURRING.partnerships), recurringShare, grossMargin, contribution: contribution0, revenueByDivision: { ...b.revenue } },
    wacc, costOfEquity, methods, sotp,
    dcf: { pvForecast: d0.pv, pvTerminal: d0.pvTv, terminalValue: d0.tv, exitCrossCheck, terminalShare: d0.ev > 0 ? d0.pvTv / d0.ev : 0 },
    enterpriseValue, low, high, confidence, dispersion,
    equity: { enterpriseValue, cash, newCapital: a.newCapital, debt, debtLike: b.debtLike, equityValue },
    shares: { outstanding: b.sharesOutstanding, optionPool: b.optionPool, newShares, fullyDiluted, pricePerShare, preMoney, postMoney: equityValue },
    ownership,
    health: { score: healthScore, label: healthLabel, parts },
    investor: { score: invScore, label: invLabel, ruleOf40, nrr, ltvToCac, paybackMonths, positioning },
  };
}

/** The indicative value of a trailing twelve months on the forward-multiples method: for the valuation history. */
export function indicativeValue(ttmRevenue: number, ttmEbitda: number, a: ValuationAssumptions): number {
  const g = a.revenueGrowth;
  return forwardValue(ttmRevenue * (1 + g), ttmEbitda > 0 ? ttmEbitda * (1 + g) : ttmEbitda, a);
}

/* ---------- Sensitivity ---------- */

export interface Grid { rowLabel: string; colLabel: string; rows: number[]; cols: number[]; values: number[][] }
export function sensitivity(b: ValuationBaseline, a: ValuationAssumptions): { dcf: Grid; operating: Grid; tornado: { key: string; label: string; low: number; high: number; range: string }[] } {
  const r0 = valueCompany(b, a);
  const forecast = r0.forecast;
  const waccs = [-0.02, -0.01, 0, 0.01, 0.02].map((d) => r0.wacc + d);
  const gs = [-0.01, -0.005, 0, 0.005, 0.01].map((d) => a.terminalGrowth + d);
  const dcf: Grid = {
    rowLabel: 'WACC', colLabel: 'Terminal growth', rows: waccs, cols: gs,
    values: waccs.map((w) => gs.map((g) => {
      const pv = sum(forecast.map((y) => y.fcf / (1 + w) ** y.year));
      return pv + Math.max(0, forecast[4]!.fcf * (1 + g) / Math.max(0.02, w - g)) / (1 + w) ** 5;
    })),
  };
  const growths = [-0.1, -0.05, 0, 0.05, 0.1].map((d) => a.revenueGrowth + d);
  const margins = [-0.04, -0.02, 0, 0.02, 0.04].map((d) => a.marginExpansion + d);
  const operating: Grid = { rowLabel: 'Revenue growth, year 1', colLabel: 'Margin expansion by year 5', rows: growths, cols: margins, values: growths.map((g) => margins.map((m) => valueCompany(b, { ...a, revenueGrowth: g, marginExpansion: m }).enterpriseValue)) };
  const swings: [keyof ValuationAssumptions, number, string][] = [
    ['revenueGrowth', 0.1, '±10 pp'], ['retention', 0.05, '±5 pp'], ['marginExpansion', 0.03, '±3 pp'], ['riskFreeRate', 0.015, '±1.5 pp'],
    ['revenueMultiple', 0.6, '±0.6×'], ['marketSentiment', 0.15, '±15%'], ['privateDiscount', 0.08, '±8 pp'], ['platformAdoption', 0.15, '±15 pp'],
    ['centralCostGrowth', 0.04, '±4 pp'], ['targetIrr', 0.05, '±5 pp'],
  ];
  const tornado = swings.map(([key, d, range]) => {
    const lo = valueCompany(b, { ...a, [key]: (a[key] as number) - d }).enterpriseValue;
    const hi = valueCompany(b, { ...a, [key]: (a[key] as number) + d }).enterpriseValue;
    return { key, label: ASSUMPTION_INFO[key as keyof typeof ASSUMPTION_INFO]?.label ?? key, low: Math.min(lo, hi), high: Math.max(lo, hi), range };
  }).sort((x, y) => (y.high - y.low) - (x.high - x.low));
  return { dcf, operating, tornado };
}

/* ---------- What moved the value: the bridge between two sets of assumptions ---------- */

export interface BridgeStep { group: string; delta: number }
export function valuationBridge(b: ValuationBaseline, from: ValuationAssumptions, to: ValuationAssumptions): { start: number; end: number; steps: BridgeStep[] } {
  let current: ValuationAssumptions = { ...from, divisionMultiples: { ...from.divisionMultiples }, weights: { ...from.weights } };
  const start = valueCompany(b, current).enterpriseValue;
  let prev = start;
  const steps: BridgeStep[] = [];
  const groups: [string, (keyof ValuationAssumptions)[]][] = [
    ...ASSUMPTION_GROUPS.map((g) => [g, (Object.keys(ASSUMPTION_INFO) as (keyof typeof ASSUMPTION_INFO)[]).filter((k) => ASSUMPTION_INFO[k].group === g)] as [string, (keyof ValuationAssumptions)[]]),
    ['Division multiples', ['divisionMultiples']], ['Method weights', ['weights']],
  ];
  for (const [group, keys] of groups) {
    const next = { ...current } as Record<string, unknown>;
    for (const k of keys) next[k] = to[k];
    current = next as unknown as ValuationAssumptions;
    const v = valueCompany(b, current).enterpriseValue;
    if (Math.abs(v - prev) > 1) steps.push({ group, delta: v - prev });
    prev = v;
  }
  return { start, end: prev, steps };
}

/* ---------- QÉRA Financial Intelligence ---------- */

export interface ValuationInsight {
  headline: string;
  summary: string;
  drivers: { label: string; detail: string; direction: 'up' | 'down' | 'neutral' }[];
  risks: { level: 'high' | 'medium' | 'low'; title: string; detail: string }[];
  actions: { title: string; detail: string; uplift: number }[];
}

const randText = (n: number) => { const d = shownMajor(n), v = Math.abs(d.value), c = d.symbol; const s = v >= 1e9 ? `${c} ${(v / 1e9).toFixed(2)}bn` : v >= 1e6 ? `${c} ${(v / 1e6).toFixed(1)}m` : `${c} ${Math.round(v / 1000)}k`; return d.value < 0 ? `−${s}` : s; };

/**
 * QÉRA's reading of a valuation: what is driving it, what could hurt it, and the measures that would add most to it,
 * each costed by running the model again with the measure in place. When a comparison is given (the base case, or the
 * last approved snapshot), the movement is explained step by step.
 */
export function valuationIntelligence(b: ValuationBaseline, a: ValuationAssumptions, compare?: { label: string; assumptions: ValuationAssumptions; baseline?: ValuationBaseline }): ValuationInsight {
  const r = valueCompany(b, a);
  const drivers: ValuationInsight['drivers'] = [];
  let summary = '';
  if (compare) {
    const before = valueCompany(compare.baseline ?? b, compare.assumptions).enterpriseValue;
    const bridge = valuationBridge(b, compare.assumptions, a);
    const dataDelta = compare.baseline && compare.baseline !== b ? bridge.start - before : 0;
    const moves = [...bridge.steps, ...(Math.abs(dataDelta) > 1 ? [{ group: 'Updated actual results', delta: dataDelta }] : [])].sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
    const change = r.enterpriseValue - before;
    summary = `Against the ${compare.label}, the estimated enterprise value is ${change >= 0 ? 'up' : 'down'} ${randText(Math.abs(change))} (${before ? ((change / before) * 100).toFixed(1) : '0'}%).`;
    for (const m of moves.slice(0, 4)) drivers.push({ label: m.group, detail: `${m.delta >= 0 ? 'Added' : 'Took off'} ${randText(Math.abs(m.delta))}.`, direction: m.delta > 0 ? 'up' : 'down' });
  }
  const top = [...r.methods].filter((m) => m.usable).sort((x, y) => y.value * y.weight - x.value * x.weight)[0];
  const leadDiv = [...r.sotp].sort((x, y) => y.value - x.value)[0]!;
  const sotpTotal = sum(r.sotp.map((s) => s.value)) || 1;
  drivers.push({ label: leadDiv.label, detail: `${Math.round(leadDiv.value / sotpTotal * 100)}% of the sum of the parts, at ${leadDiv.multiple.toFixed(1)}× revenue.`, direction: 'up' });
  if (r.ttm.recurringShare >= 0.5) drivers.push({ label: 'Recurring revenue', detail: `${Math.round(r.ttm.recurringShare * 100)}% of revenue recurs by contract, which supports a premium multiple.`, direction: 'up' });
  drivers.push({ label: 'Cost of capital', detail: `A WACC of ${(r.wacc * 100).toFixed(1)}% (cost of equity ${(r.costOfEquity * 100).toFixed(1)}%) weighs on the cash-flow value.`, direction: r.wacc > 0.2 ? 'down' : 'neutral' });

  const risks: ValuationInsight['risks'] = [];
  if (r.dcf.terminalShare > 0.75) risks.push({ level: 'medium', title: 'Value rests on the long term', detail: `${Math.round(r.dcf.terminalShare * 100)}% of the DCF value lies beyond year five; small changes in terminal growth or WACC move it sharply.` });
  if (r.confidence === 'Low') risks.push({ level: 'high', title: 'The methods disagree', detail: `The five methods differ by ${Math.round(r.dispersion * 100)}% around their mean. Treat the point estimate with care and present the range.` });
  const runway = r.health.parts.find((p) => p.key === 'liquidity')!;
  if (runway.score < 0.5) risks.push({ level: runway.score < 0.25 ? 'high' : 'medium', title: 'Cash runway', detail: `Runway of ${runway.value}. Fund-raising from a position of need lowers the price investors pay.` });
  const ret = r.health.parts.find((p) => p.key === 'retention')!;
  if (ret.score < 0.5) risks.push({ level: 'medium', title: 'Member retention', detail: `Retention of ${ret.value} is below what investors expect of a premium membership (85% and above).` });
  if (r.ttm.ebitdaMargin < 0) risks.push({ level: 'medium', title: 'Not yet profitable', detail: 'EBITDA is negative on the last twelve months, so EBITDA-based methods carry less weight and the value leans on revenue multiples.' });
  const conc = leadDiv.value / sotpTotal;
  if (conc > 0.5) risks.push({ level: 'low', title: 'Concentration', detail: `${leadDiv.label} carries ${Math.round(conc * 100)}% of the value; the other divisions should grow into their share.` });
  if (b.source === 'illustrative') risks.push({ level: 'high', title: 'Illustrative figures', detail: 'This valuation runs on illustrative figures, not the ledger. It demonstrates the model and must not be relied on or shared as Quintara’s value.' });
  if (a.marketSentiment > 1.1) risks.push({ level: 'low', title: 'Market sentiment above normal', detail: 'Multiples are lifted by sentiment; a correction would take value off without any change in the business.' });

  const tries: [string, string, Partial<ValuationAssumptions>][] = [
    ['Lift member retention by 3 points', 'Concierge-led renewals, a members’ anniversary programme and QÉRA nudges before a membership lapses.', { retention: Math.min(0.98, a.retention + 0.03) }],
    ['Hold central costs 5% lower', 'Consolidate tools and suppliers, and automate finance and operations with QÉRA for the team.', { opexAdjustment: a.opexAdjustment - 0.05 }],
    ['Widen margins by 2 points', 'Raise experience pricing for non-members, renegotiate partner commissions and favour higher-margin Maison pieces.', { marginExpansion: a.marginExpansion + 0.02 }],
    ['Raise QÉRA adoption by 10 points', 'Make QÉRA the default way members book and ask; it lifts platform revenue and cross-sells experiences.', { platformAdoption: Math.min(0.95, a.platformAdoption + 0.1) }],
    ['Grow partnership contracts 10 points faster', 'Convert the Partnership Network pipeline into retained, annual partnership agreements.', { partnershipGrowth: a.partnershipGrowth + 0.1 }],
    ['Accelerate member acquisition by 20%', 'Corporate memberships and affiliate campaigns at a CAC below one year of member gross profit.', { memberAcquisition: a.memberAcquisition * 1.2 }],
    ['Raise revenue per member by 3 points a year', 'Tier upgrades, Plus and Passport add-ons and members-only Maison releases.', { arpmGrowth: a.arpmGrowth + 0.03 }],
  ];
  const actions = tries.map(([title, detail, change]) => ({ title, detail, uplift: valueCompany(b, { ...a, ...change }).enterpriseValue - r.enterpriseValue }))
    .filter((x) => x.uplift > 0).sort((x, y) => y.uplift - x.uplift).slice(0, 5);

  const headline = `Estimated enterprise value ${randText(r.enterpriseValue)}, within ${randText(r.low)} to ${randText(r.high)} (${r.confidence.toLowerCase()} confidence).`;
  if (!summary) summary = `${top ? `${top.label} carries the most weight. ` : ''}Financial health scores ${r.health.score} (${r.health.label.toLowerCase()}); investors would read Quintara as ${r.investor.label.toLowerCase()}.`;
  else summary += ` Financial health scores ${r.health.score} (${r.health.label.toLowerCase()}).`;
  return { headline, summary, drivers, risks, actions };
}

/** Merges saved assumptions over a scenario's preset, so a new field always has a value. */
export function resolveAssumptions(scenario: ValuationScenario, saved?: Partial<ValuationAssumptions> | null): ValuationAssumptions {
  const p = VALUATION_PRESETS[scenario];
  return { ...p, ...(saved ?? {}), divisionMultiples: { ...p.divisionMultiples, ...(saved?.divisionMultiples ?? {}) }, weights: { ...p.weights, ...(saved?.weights ?? {}) } };
}
