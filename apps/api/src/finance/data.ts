/**
 * Reading the ledger: balances and movements by account, division and month, for a company or the group.
 * Every report and the dashboard are built from these, so they always agree with the general ledger.
 */
import type { Queryable } from '../db.ts';
import { HttpError } from '../errors.ts';
import { addMonths, DIVISIONS, lastDay, loadAccounts, loadEntities, today, ZONE } from './ledger.ts';
import type { Account, Division, Entity } from './ledger.ts';

export interface Scope {
  /** Null: the group, consolidated (intercompany balances eliminated). */
  entityId: string | null;
  label: string;
  /** The company whose settings (VAT, tax rate, year end) apply; the first company for the group. */
  entity: Entity;
  entities: Entity[];
}

export async function resolveScope(q: Queryable, entity: unknown): Promise<Scope> {
  const entities = await loadEntities(q);
  if (!entities.length) throw new HttpError(409, 'No company is set up in the Finance Centre.');
  if (!entity || entity === 'group') {
    return { entityId: entities.length === 1 ? entities[0]!.id : null, label: entities.length === 1 ? (entities[0]!.legal_name ?? entities[0]!.name) : 'Quintara Group (consolidated)', entity: entities[0]!, entities };
  }
  const found = entities.find((e) => e.id === entity || e.code === entity);
  if (!found) throw new HttpError(404, 'There is no such company.');
  return { entityId: found.id, label: found.legal_name ?? found.name, entity: found, entities };
}

export interface Range { from: string; to: string; label: string }

export interface Movement { code: string; division: Division; period: string; dr: number; cr: number }

/** The posted lines between two dates (inclusive), summed by account, division and month. */
export async function movements(q: Queryable, scope: Scope, from: string, to: string): Promise<Movement[]> {
  const rows = await q.query<{ code: string; division: Division; period: string; dr: string; cr: string }>(
    `SELECT a.code, l.division, j.period, sum(l.debit_minor)::text AS dr, sum(l.credit_minor)::text AS cr
       FROM fin_lines l JOIN fin_journals j ON j.id = l.journal_id AND j.status = 'posted' JOIN fin_accounts a ON a.id = l.account_id
      WHERE j.date >= $1::date AND j.date <= $2::date AND ($3::uuid IS NULL OR j.entity_id = $3::uuid) AND ($3::uuid IS NOT NULL OR NOT a.is_intercompany)
      GROUP BY a.code, l.division, j.period`, [from, to, scope.entityId]);
  return rows.map((r) => ({ code: r.code, division: r.division, period: r.period, dr: Number(r.dr), cr: Number(r.cr) }));
}

/** A set of movements with the chart, to ask questions of. */
export class Book {
  readonly accounts: Map<string, Account>;
  readonly rows: Movement[];
  constructor(accounts: Map<string, Account>, rows: Movement[]) { this.accounts = accounts; this.rows = rows; }

  /** The amount on its natural side: debit for assets and expenses, credit for the rest. */
  static natural(account: Account, dr: number, cr: number) { return account.type === 'asset' || account.type === 'expense' ? dr - cr : cr - dr; }

  sum(filter: (a: Account, m: Movement) => boolean): number {
    let n = 0;
    for (const m of this.rows) { const a = this.accounts.get(m.code)!; if (filter(a, m)) n += Book.natural(a, m.dr, m.cr); }
    return n;
  }
  /** Revenue is natural (credit) positive; contra revenue reduces it. */
  code(code: string, division?: Division) { return this.sum((a, m) => a.code === code && (!division || m.division === division)); }
  subtype(subtype: string | string[], division?: Division) {
    const set = Array.isArray(subtype) ? subtype : [subtype];
    return this.sum((a, m) => set.includes(a.subtype) && (!division || m.division === division));
  }
  type(type: Account['type'], division?: Division) { return this.sum((a, m) => a.type === type && (!division || m.division === division)); }
  byAccount(filter: (a: Account) => boolean): { account: Account; amount: number; dr: number; cr: number }[] {
    const map = new Map<string, { dr: number; cr: number }>();
    for (const m of this.rows) {
      const a = this.accounts.get(m.code)!;
      if (!filter(a)) continue;
      const t = map.get(m.code) ?? { dr: 0, cr: 0 };
      t.dr += m.dr; t.cr += m.cr; map.set(m.code, t);
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b)).map(([code, t]) => { const account = this.accounts.get(code)!; return { account, amount: Book.natural(account, t.dr, t.cr), dr: t.dr, cr: t.cr }; });
  }
  period(period: string) { return new Book(this.accounts, this.rows.filter((m) => m.period === period)); }
  between(fromPeriod: string, toPeriod: string) { return new Book(this.accounts, this.rows.filter((m) => m.period >= fromPeriod && m.period <= toPeriod)); }
}

export async function book(q: Queryable, scope: Scope, from: string, to: string): Promise<Book> {
  return new Book(await loadAccounts(q), await movements(q, scope, from, to));
}

export const BEGINNING = '1900-01-01';
export const dayBefore = (date: string) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
export const addDays = (date: string, n: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
export function periodsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let p = from.slice(0, 7); p <= to.slice(0, 7) && out.length < 600; p = addMonths(p, 1)) out.push(p);
  return out;
}

/** The first day of the financial year that contains `date`. */
export function yearStart(date: string, yearEndMonth: number): string {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const startMonth = (yearEndMonth % 12) + 1;
  const year = m >= startMonth ? y : y - 1;
  return `${startMonth === 1 ? year : year}-${String(startMonth).padStart(2, '0')}-01`;
}

/** The same length of time just before, or a year before. */
export function comparative(range: Range, kind: 'prior_period' | 'prior_year'): Range {
  if (kind === 'prior_year') {
    const shift = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`.replace(/-02-29$/, '-02-28');
    return { from: shift(range.from), to: shift(range.to), label: 'Prior year' };
  }
  const days = daysBetween(range.from, range.to);
  // Whole months compare with the same number of whole months before.
  if (range.from.endsWith('-01') && range.to === lastDay(range.to.slice(0, 7))) {
    const months = periodsBetween(range.from, range.to).length;
    const start = addMonths(range.from.slice(0, 7), -months);
    return { from: `${start}-01`, to: lastDay(addMonths(start, months - 1)), label: 'Prior period' };
  }
  return { from: addDays(range.from, -days), to: dayBefore(range.from), label: 'Prior period' };
}

/* ---------- The income statement in its parts ---------- */

export const OPEX_GROUPS: [string, string][] = [
  ['opex_people', 'Staff costs'], ['opex_marketing', 'Marketing and member acquisition'], ['opex_technology', 'Technology and QÉRA'],
  ['opex_premises', 'Premises'], ['opex_admin', 'Administration'],
];

export interface Pnl {
  revenue: number; refunds: number; netRevenue: number; costOfSales: number; grossProfit: number; otherIncome: number;
  opex: number; opexBy: Record<string, number>; ebitda: number; depreciation: number; ebit: number; financeIncome: number; financeCost: number;
  profitBeforeTax: number; tax: number; netProfit: number;
}
export function pnl(b: Book, division?: Division): Pnl {
  const revenue = b.subtype('operating_revenue', division);
  const refunds = -b.subtype('contra_revenue', division); // positive number reducing revenue
  const netRevenue = revenue - refunds;
  const costOfSales = b.subtype('cost_of_sales', division);
  const grossProfit = netRevenue - costOfSales;
  const otherIncome = b.subtype('other_income', division);
  const opexBy = Object.fromEntries(OPEX_GROUPS.map(([s]) => [s, b.subtype(s, division)]));
  const opex = Object.values(opexBy).reduce((s, n) => s + n, 0);
  const ebitda = grossProfit + otherIncome - opex;
  const depreciation = b.subtype('depreciation', division);
  const ebit = ebitda - depreciation;
  const financeIncome = b.subtype('finance_income', division);
  const financeCost = b.subtype('finance_cost', division);
  const profitBeforeTax = ebit + financeIncome - financeCost;
  const tax = b.subtype('income_tax', division);
  return { revenue, refunds, netRevenue, costOfSales, grossProfit, otherIncome, opex, opexBy, ebitda, depreciation, ebit, financeIncome, financeCost, profitBeforeTax, tax, netProfit: profitBeforeTax - tax };
}

/* ---------- Positions at a date ---------- */

export interface Position {
  cash: number; receivables: number; otherCurrent: number; inventory: number; vatInput: number; currentAssets: number;
  fixedAssets: number; nonCurrentAssets: number; totalAssets: number;
  payables: number; accruals: number; taxes: number; payroll: number; deferredRevenue: number; deposits: number; otherCurrentLiabilities: number; currentLiabilities: number;
  borrowings: number; totalLiabilities: number;
  shareCapital: number; sharePremium: number; reserves: number; retainedEarnings: number; currentYearProfit: number; dividends: number; totalEquity: number;
}

/** The balance sheet at the end of `date`, with this year's profit shown apart from earlier years'. */
export async function position(q: Queryable, scope: Scope, date: string): Promise<Position> {
  const all = await book(q, scope, BEGINNING, date);
  const start = yearStart(date, scope.entity.year_end_month);
  const thisYear = new Book(all.accounts, all.rows.filter((m) => m.period >= start.slice(0, 7)));
  const priorYears = new Book(all.accounts, all.rows.filter((m) => m.period < start.slice(0, 7)));
  const cash = all.subtype('cash');
  const receivables = all.subtype('receivable');
  const inventory = all.subtype('inventory');
  const vatInput = all.code('1250');
  const otherCurrent = all.sum((a) => a.type === 'asset' && a.subtype === 'current_asset');
  const currentAssets = cash + receivables + inventory + vatInput + otherCurrent;
  const fixedAssets = all.subtype(['fixed_asset', 'accumulated_depreciation']);
  const nonCurrentAssets = fixedAssets;
  const payables = all.subtype('payable');
  const accruals = all.code('2100');
  const taxes = all.sum((a) => a.type === 'liability' && a.subtype === 'tax');
  const payroll = all.subtype('payroll');
  const deferredRevenue = all.subtype('deferred_revenue');
  const deposits = all.code('2400');
  const otherCurrentLiabilities = all.sum((a) => a.type === 'liability' && a.subtype === 'current_liability' && !['2100', '2400'].includes(a.code));
  const currentLiabilities = payables + accruals + taxes + payroll + deferredRevenue + deposits + otherCurrentLiabilities;
  const borrowings = all.subtype('borrowing');
  const shareCapital = all.subtype('share_capital');
  const sharePremium = all.subtype('share_premium');
  const reserves = all.subtype('reserve');
  const dividends = -all.subtype('dividends');
  const currentYearProfit = pnl(thisYear).netProfit;
  const retainedEarnings = all.subtype('retained_earnings') + pnl(priorYears).netProfit;
  const totalEquity = shareCapital + sharePremium + reserves + retainedEarnings + currentYearProfit - dividends;
  return {
    cash, receivables, otherCurrent, inventory, vatInput, currentAssets, fixedAssets, nonCurrentAssets, totalAssets: currentAssets + nonCurrentAssets,
    payables, accruals, taxes, payroll, deferredRevenue, deposits, otherCurrentLiabilities, currentLiabilities, borrowings, totalLiabilities: currentLiabilities + borrowings,
    shareCapital, sharePremium, reserves, retainedEarnings, currentYearProfit, dividends, totalEquity,
  };
}

/* ---------- Cash flow (indirect) ---------- */

export interface CashFlow {
  netProfit: number; depreciation: number; workingCapital: { label: string; amount: number }[]; operating: number;
  investing: { label: string; amount: number }[]; investingTotal: number; financing: { label: string; amount: number }[]; financingTotal: number;
  netChange: number; opening: number; closing: number;
}
export async function cashFlow(q: Queryable, scope: Scope, range: Range): Promise<CashFlow> {
  const b = await book(q, scope, range.from, range.to);
  const opening = (await book(q, scope, BEGINNING, dayBefore(range.from))).subtype('cash');
  const p = pnl(b);
  // A change in an account's balance is cash's opposite: more owed to us is less cash, more we owe is more cash.
  const cashEffect = (filter: (a: Account) => boolean) => {
    let n = 0;
    for (const m of b.rows) { const a = b.accounts.get(m.code)!; if (filter(a)) n += m.cr - m.dr; }
    return n;
  };
  const wc = (label: string, f: (a: Account) => boolean) => ({ label, amount: cashEffect((a) => a.cash_flow === 'operating' && a.type !== 'revenue' && a.type !== 'expense' && a.subtype !== 'accumulated_depreciation' && f(a)) });
  const workingCapital = [
    wc('Receivables and prepayments', (a) => ['receivable', 'current_asset'].includes(a.subtype)),
    wc('Inventory', (a) => a.subtype === 'inventory'),
    wc('Payables and accruals', (a) => a.subtype === 'payable' || (a.type === 'liability' && a.subtype === 'current_liability')),
    wc('Deferred revenue', (a) => a.subtype === 'deferred_revenue'),
    wc('VAT and taxes', (a) => a.subtype === 'tax'),
    wc('Payroll liabilities', (a) => a.subtype === 'payroll'),
    wc('Translation reserve', (a) => a.subtype === 'reserve' && a.cash_flow === 'operating'),
  ].filter((x) => x.amount !== 0);
  const depreciation = cashEffect((a) => a.subtype === 'accumulated_depreciation');
  const operating = p.netProfit + depreciation + workingCapital.reduce((s, x) => s + x.amount, 0);
  const investing = [{ label: 'Property, equipment and software bought', amount: cashEffect((a) => a.cash_flow === 'investing') }].filter((x) => x.amount !== 0);
  const financing = [
    { label: 'Shares issued', amount: cashEffect((a) => ['share_capital', 'share_premium'].includes(a.subtype)) },
    { label: 'Borrowings and shareholder loans', amount: cashEffect((a) => a.subtype === 'borrowing') },
    { label: 'Dividends paid', amount: cashEffect((a) => a.subtype === 'dividends') },
    { label: 'Opening balances and other equity', amount: cashEffect((a) => a.cash_flow === 'financing' && a.subtype === 'reserve') },
  ].filter((x) => x.amount !== 0);
  const investingTotal = investing.reduce((s, x) => s + x.amount, 0), financingTotal = financing.reduce((s, x) => s + x.amount, 0);
  const netChange = b.subtype('cash');
  return { netProfit: p.netProfit, depreciation, workingCapital, operating, investing, investingTotal, financing, financingTotal, netChange, opening, closing: opening + netChange };
}

/* ---------- Members and subscriptions (from the membership records) ---------- */

export interface MemberMonth { period: string; active: number; joined: number; left: number }
export async function memberMonths(q: Queryable, periods: string[]): Promise<MemberMonth[]> {
  if (!periods.length) return [];
  const rows = await q.query<{ period: string; active: string; joined: string; left: string }>(`
    SELECT p AS period,
      (SELECT count(*) FROM members m WHERE (m.joined_at AT TIME ZONE '${ZONE}')::date <= (to_date(p, 'YYYY-MM') + interval '1 month' - interval '1 day')::date
         AND (m.status IN ('active', 'paused') OR (m.term_ends_at IS NOT NULL AND (m.term_ends_at AT TIME ZONE '${ZONE}')::date > (to_date(p, 'YYYY-MM') + interval '1 month' - interval '1 day')::date)))::text AS active,
      (SELECT count(*) FROM members m WHERE to_char(m.joined_at AT TIME ZONE '${ZONE}', 'YYYY-MM') = p)::text AS joined,
      (SELECT count(*) FROM members m WHERE m.status IN ('lapsed', 'resigned', 'suspended') AND m.term_ends_at IS NOT NULL AND to_char(m.term_ends_at AT TIME ZONE '${ZONE}', 'YYYY-MM') = p)::text AS left
    FROM unnest($1::text[]) AS p ORDER BY p`, [periods]);
  return rows.map((r) => ({ period: r.period, active: Number(r.active), joined: Number(r.joined), left: Number(r.left) }));
}

/** Operating volumes by division in a range, from the operational records (not the ledger). */
export async function volumes(q: Queryable, from: string, to: string): Promise<Record<Division, { label: string; value: number }[]>> {
  const one = async (sql: string) => Number((await q.query<{ n: string }>(sql, [from, to]))[0]?.n ?? 0);
  const at = (col: string) => `(${col} AT TIME ZONE '${ZONE}')::date BETWEEN $1::date AND $2::date`;
  return {
    membership: [{ label: 'Members joined', value: await one(`SELECT count(*)::text AS n FROM members WHERE ${at('joined_at')}`) }],
    experiences: [{ label: 'Bookings confirmed', value: await one(`SELECT count(*)::text AS n FROM experience_bookings WHERE status IN ('confirmed', 'checked_in', 'attended') AND ${at('created_at')}`) }],
    boutique: [{ label: 'Orders paid', value: await one(`SELECT count(*)::text AS n FROM orders WHERE status IN ('paid', 'preparing', 'dispatched', 'delivered') AND ${at('created_at')}`) }],
    qera: [{ label: 'Model calls', value: await one(`SELECT count(*)::text AS n FROM qera_model_calls WHERE ${at('created_at')}`) }],
    concierge: [{ label: 'Service requests', value: await one(`SELECT count(*)::text AS n FROM service_requests WHERE ${at('created_at')}`) }],
    partnerships: [{ label: 'Partner bookings', value: await one(`SELECT count(*)::text AS n FROM partner_bookings WHERE ${at('created_at')}`) }],
    corporate: [],
  };
}

export { DIVISIONS, today, lastDay, addMonths };
