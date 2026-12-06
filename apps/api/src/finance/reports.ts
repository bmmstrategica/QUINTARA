/**
 * The reporting engine. Every report is built from the posted ledger (and, for commercial figures, from Quintara's
 * own membership and booking records) into one shape, a Report, which the console previews and the exporters turn
 * into PDF, Excel and CSV. Nothing is typed in: a report shows what the books hold for the period asked.
 */
import { createHash } from 'node:crypto';
import type { Queryable } from '../db.ts';
import { HttpError } from '../errors.ts';
import { addMonths, DIVISION_LABELS, DIVISIONS, lastDay, loadAccounts, today } from './ledger.ts';
import type { Division } from './ledger.ts';
import {
  addDays, BEGINNING, book, Book, cashFlow, comparative, dayBefore, daysBetween, memberMonths, OPEX_GROUPS, periodsBetween, pnl, position, volumes, yearStart,
} from './data.ts';
import type { Pnl, Position, Range, Scope } from './data.ts';

export type Format = 'text' | 'money' | 'pct' | 'count' | 'ratio' | 'months' | 'date';
export interface Column { label: string; format: Format }
export type Cell = string | number | null;
export interface Row { cells: Cell[]; style?: 'head' | 'sub' | 'total' | 'grand' | 'muted'; indent?: number }
export interface Table { title?: string; columns: Column[]; rows: Row[]; note?: string }
export interface Kpi { label: string; value: number | null; format: Format; note?: string }
export type Basis = 'provisional' | 'reconciled' | 'approved' | 'audited';

export interface Report {
  kind: string; title: string; category: Category; entity: string; from: string; to: string; periodLabel: string;
  currency: 'ZAR'; basis: Basis; generatedAt: string; kpis: Kpi[]; tables: Table[]; notes: string[];
}

export const CATEGORIES = {
  statements: 'Financial statements', management: 'Management accounts', investor: 'Investor reporting', planning: 'Planning and forecasting',
  bookkeeping: 'Bookkeeping', tax: 'Tax and compliance', treasury: 'Treasury', commercial: 'Commercial intelligence',
} as const;
export type Category = keyof typeof CATEGORIES;

export interface Params { from: string; to: string; compare: 'none' | 'prior_period' | 'prior_year'; scenario?: string | null; account?: string | null }
type Builder = (q: Queryable, scope: Scope, p: Params) => Promise<Omit<Report, 'kind' | 'title' | 'category' | 'entity' | 'from' | 'to' | 'periodLabel' | 'currency' | 'basis' | 'generatedAt'>>;

/* ---------- Helpers ---------- */

const money = (label: string): Column => ({ label, format: 'money' });
const text = (label: string): Column => ({ label, format: 'text' });
const pct = (label: string): Column => ({ label, format: 'pct' });
const count = (label: string): Column => ({ label, format: 'count' });
const ratio = (a: number, b: number): number | null => (b ? a / b : null);
const sumOf = (xs: number[]) => xs.reduce((s, n) => s + n, 0);
const monthLabel = (period: string) => new Date(`${period}-01T00:00:00Z`).toLocaleDateString('en-ZA', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateLabel = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function ranges(p: Params): Range[] {
  const current = { from: p.from, to: p.to, label: 'This period' };
  return p.compare === 'none' ? [current] : [current, comparative(current, p.compare)];
}
const rangeColumns = (rs: Range[]) => rs.map((r) => money(rs.length === 1 ? 'Amount' : `${r.label} (${r.from} to ${r.to})`));
const withChange = (rs: Range[]) => rs.length > 1 ? [pct('Change')] : [];
const change = (values: number[]) => values.length > 1 ? [values[1] ? (values[0]! - values[1]!) / Math.abs(values[1]!) : null] : [];

function line(label: string, values: number[], style?: Row['style'], indent = 0, withPct = false): Row {
  return { cells: [label, ...values, ...(withPct ? change(values) : [])], style, indent };
}

async function pnls(q: Queryable, scope: Scope, rs: Range[], division?: Division): Promise<Pnl[]> {
  return Promise.all(rs.map(async (r) => pnl(await book(q, scope, r.from, r.to), division)));
}

function incomeTable(ps: Pnl[], rs: Range[], title?: string): Table {
  const c = rs.length > 1;
  const v = (f: (p: Pnl) => number) => ps.map(f);
  return {
    title, columns: [text('Line item'), ...rangeColumns(rs), ...withChange(rs)],
    rows: [
      line('Revenue', v((p) => p.revenue), undefined, 0, c),
      line('Less refunds and discounts', v((p) => -p.refunds), 'muted', 1, c),
      line('Net revenue', v((p) => p.netRevenue), 'sub', 0, c),
      line('Cost of sales', v((p) => -p.costOfSales), undefined, 0, c),
      line('Gross profit', v((p) => p.grossProfit), 'sub', 0, c),
      line('Other income', v((p) => p.otherIncome), undefined, 0, c),
      ...OPEX_GROUPS.map(([s, label]) => line(label, v((p) => -(p.opexBy[s] ?? 0)), undefined, 1, c)),
      line('Operating expenses', v((p) => -p.opex), 'sub', 0, c),
      line('EBITDA', v((p) => p.ebitda), 'total', 0, c),
      line('Depreciation and amortisation', v((p) => -p.depreciation), undefined, 0, c),
      line('Operating profit (EBIT)', v((p) => p.ebit), 'sub', 0, c),
      line('Finance income', v((p) => p.financeIncome), undefined, 0, c),
      line('Finance costs', v((p) => -p.financeCost), undefined, 0, c),
      line('Profit before tax', v((p) => p.profitBeforeTax), 'sub', 0, c),
      line('Income tax', v((p) => -p.tax), undefined, 0, c),
      line('Profit (loss) for the period', v((p) => p.netProfit), 'grand', 0, c),
    ],
  };
}

/* ---------- Financial statements ---------- */

const incomeStatement: Builder = async (q, scope, p) => {
  const rs = ranges(p);
  const ps = await pnls(q, scope, rs);
  const cur = ps[0]!;
  return {
    kpis: [
      { label: 'Net revenue', value: cur.netRevenue, format: 'money' }, { label: 'Gross margin', value: ratio(cur.grossProfit, cur.netRevenue), format: 'pct' },
      { label: 'EBITDA', value: cur.ebitda, format: 'money' }, { label: 'Net profit', value: cur.netProfit, format: 'money' },
    ],
    tables: [incomeTable(ps, rs, 'Statement of profit or loss')],
    notes: ['Revenue is recognised as Quintara delivers: memberships over their term, experiences on the day, Maison Quintara and services when paid.'],
  };
};

function positionRows(ps: Position[]): Row[] {
  const v = (f: (x: Position) => number) => ps.map(f);
  return [
    { cells: ['Assets', ...ps.map(() => null)], style: 'head' },
    line('Cash and cash equivalents', v((x) => x.cash), undefined, 1),
    line('Trade receivables', v((x) => x.receivables), undefined, 1),
    line('Prepayments and other receivables', v((x) => x.otherCurrent), undefined, 1),
    line('VAT receivable (input tax)', v((x) => x.vatInput), undefined, 1),
    line('Inventory', v((x) => x.inventory), undefined, 1),
    line('Current assets', v((x) => x.currentAssets), 'sub'),
    line('Property, equipment and intangible assets', v((x) => x.fixedAssets), undefined, 1),
    line('Non-current assets', v((x) => x.nonCurrentAssets), 'sub'),
    line('Total assets', v((x) => x.totalAssets), 'grand'),
    { cells: ['Liabilities', ...ps.map(() => null)], style: 'head' },
    line('Trade payables', v((x) => x.payables), undefined, 1),
    line('Accrued expenses', v((x) => x.accruals), undefined, 1),
    line('VAT and income tax', v((x) => x.taxes), undefined, 1),
    line('Payroll liabilities', v((x) => x.payroll), undefined, 1),
    line('Deferred revenue', v((x) => x.deferredRevenue), undefined, 1),
    line('Member deposits held', v((x) => x.deposits), undefined, 1),
    line('Other current liabilities', v((x) => x.otherCurrentLiabilities), undefined, 1),
    line('Current liabilities', v((x) => x.currentLiabilities), 'sub'),
    line('Borrowings and shareholder loans', v((x) => x.borrowings), undefined, 1),
    line('Total liabilities', v((x) => x.totalLiabilities), 'total'),
    { cells: ['Equity', ...ps.map(() => null)], style: 'head' },
    line('Share capital', v((x) => x.shareCapital), undefined, 1),
    line('Share premium', v((x) => x.sharePremium), undefined, 1),
    line('Reserves', v((x) => x.reserves), undefined, 1),
    line('Retained earnings', v((x) => x.retainedEarnings), undefined, 1),
    line('Profit for the year to date', v((x) => x.currentYearProfit), undefined, 1),
    line('Dividends', v((x) => -x.dividends), undefined, 1),
    line('Total equity', v((x) => x.totalEquity), 'total'),
    line('Total equity and liabilities', v((x) => x.totalEquity + x.totalLiabilities), 'grand'),
  ];
}

const balanceSheet: Builder = async (q, scope, p) => {
  const rs = ranges(p);
  const ps = await Promise.all(rs.map((r) => position(q, scope, r.to)));
  const cur = ps[0]!;
  const out = cur.totalAssets - cur.totalLiabilities - cur.totalEquity;
  return {
    kpis: [
      { label: 'Total assets', value: cur.totalAssets, format: 'money' }, { label: 'Net assets', value: cur.totalEquity, format: 'money' },
      { label: 'Cash', value: cur.cash, format: 'money' }, { label: 'Current ratio', value: ratio(cur.currentAssets, cur.currentLiabilities), format: 'ratio' },
    ],
    tables: [{ title: `Statement of financial position at ${dateLabel(p.to)}`, columns: [text('Line item'), ...rs.map((r) => money(rs.length === 1 ? 'Amount' : `At ${r.to}`))], rows: positionRows(ps) }],
    notes: [out === 0 ? 'The statement balances: assets equal liabilities plus equity.' : `Out of balance by ${(out / 100).toFixed(2)}: investigate before relying on it.`],
  };
};

const cashFlowStatement: Builder = async (q, scope, p) => {
  const rs = ranges(p);
  const cfs = await Promise.all(rs.map((r) => cashFlow(q, scope, r)));
  const labels = [...new Set(cfs.flatMap((c) => c.workingCapital.map((w) => w.label)))];
  const inv = [...new Set(cfs.flatMap((c) => c.investing.map((w) => w.label)))];
  const fin = [...new Set(cfs.flatMap((c) => c.financing.map((w) => w.label)))];
  const pick = (xs: { label: string; amount: number }[], l: string) => xs.find((x) => x.label === l)?.amount ?? 0;
  const head = (l: string): Row => ({ cells: [l, ...rs.map(() => null)], style: 'head' });
  return {
    kpis: [
      { label: 'Cash from operations', value: cfs[0]!.operating, format: 'money' }, { label: 'Net change in cash', value: cfs[0]!.netChange, format: 'money' },
      { label: 'Closing cash', value: cfs[0]!.closing, format: 'money' },
    ],
    tables: [{
      title: 'Statement of cash flows (indirect method)', columns: [text('Line item'), ...rangeColumns(rs)],
      rows: [
        head('Operating activities'),
        line('Profit (loss) for the period', cfs.map((c) => c.netProfit), undefined, 1),
        line('Add back: depreciation and amortisation', cfs.map((c) => c.depreciation), undefined, 1),
        ...labels.map((l) => line(`Change in ${l.toLowerCase()}`, cfs.map((c) => pick(c.workingCapital, l)), undefined, 1)),
        line('Net cash from operating activities', cfs.map((c) => c.operating), 'sub'),
        head('Investing activities'),
        ...inv.map((l) => line(l, cfs.map((c) => pick(c.investing, l)), undefined, 1)),
        line('Net cash from investing activities', cfs.map((c) => c.investingTotal), 'sub'),
        head('Financing activities'),
        ...fin.map((l) => line(l, cfs.map((c) => pick(c.financing, l)), undefined, 1)),
        line('Net cash from financing activities', cfs.map((c) => c.financingTotal), 'sub'),
        line('Net change in cash', cfs.map((c) => c.netChange), 'total'),
        line('Cash at the beginning of the period', cfs.map((c) => c.opening)),
        line('Cash at the end of the period', cfs.map((c) => c.closing), 'grand'),
      ],
    }],
    notes: ['Cash includes bank, petty cash and card payments held by the payment gateway awaiting settlement.'],
  };
};

const changesInEquity: Builder = async (q, scope, p) => {
  const open = await position(q, scope, dayBefore(p.from));
  const close = await position(q, scope, p.to);
  const b = await book(q, scope, p.from, p.to);
  const profit = pnl(b).netProfit;
  const issued = (code: string) => b.code(code);
  const cols = [text('Movement'), money('Share capital'), money('Share premium'), money('Reserves'), money('Retained earnings'), money('Total')];
  const row = (label: string, sc: number, sp: number, rv: number, re: number, style?: Row['style']): Row => ({ cells: [label, sc, sp, rv, re, sc + sp + rv + re], style });
  const reOpen = open.retainedEarnings + open.currentYearProfit - open.dividends;
  const reClose = close.retainedEarnings + close.currentYearProfit - close.dividends;
  const dividends = -b.subtype('dividends');
  return {
    kpis: [{ label: 'Equity at the start', value: open.totalEquity, format: 'money' }, { label: 'Equity at the end', value: close.totalEquity, format: 'money' }],
    tables: [{
      title: 'Statement of changes in equity', columns: cols,
      rows: [
        row(`Balance at ${dateLabel(dayBefore(p.from))}`, open.shareCapital, open.sharePremium, open.reserves, reOpen, 'sub'),
        row('Profit (loss) for the period', 0, 0, 0, profit),
        row('Shares issued', issued('3000'), issued('3100'), 0, 0),
        row('Dividends declared', 0, 0, 0, -dividends),
        row('Other movements in reserves', 0, 0, b.subtype('reserve'), b.subtype('retained_earnings')),
        row(`Balance at ${dateLabel(p.to)}`, close.shareCapital, close.sharePremium, close.reserves, reClose, 'grand'),
      ],
    }],
    notes: [],
  };
};

const notesToStatements: Builder = async (q, scope, p) => {
  const b = await book(q, scope, p.from, p.to);
  const pos = await position(q, scope, p.to);
  const e = scope.entity;
  const shares = await capTableRows(q, scope, p.to);
  const byDiv = DIVISIONS.map((d) => ({ d, amount: pnl(b, d).netRevenue })).filter((x) => x.amount !== 0);
  const ppe = await book(q, scope, BEGINNING, p.to);
  return {
    kpis: [],
    tables: [
      { title: 'Note 3. Revenue by division', columns: [text('Division'), money('Net revenue')], rows: [...byDiv.map((x) => ({ cells: [DIVISION_LABELS[x.d], x.amount] }) as Row), { cells: ['Total', sumOf(byDiv.map((x) => x.amount))], style: 'total' }] },
      { title: 'Note 4. Property, equipment and intangible assets', columns: [text('Item'), money('Amount')], rows: [
        { cells: ['Cost', ppe.subtype('fixed_asset')] }, { cells: ['Accumulated depreciation and amortisation', ppe.subtype('accumulated_depreciation')] }, { cells: ['Carrying amount', pos.fixedAssets], style: 'total' }] },
      { title: 'Note 5. Trade and other receivables', columns: [text('Item'), money('Amount')], rows: [
        { cells: ['Trade receivables', pos.receivables] }, { cells: ['Prepayments and other receivables', pos.otherCurrent] }, { cells: ['VAT receivable', pos.vatInput] }, { cells: ['Total', pos.receivables + pos.otherCurrent + pos.vatInput], style: 'total' }] },
      { title: 'Note 6. Deferred revenue', columns: [text('Item'), money('Amount')], rows: [
        { cells: ['Memberships paid in advance', ppe.code('2300')] }, { cells: ['Experiences paid for, still to come', ppe.code('2310')] }, { cells: ['Total', pos.deferredRevenue], style: 'total' }] },
      { title: 'Note 7. Trade and other payables', columns: [text('Item'), money('Amount')], rows: [
        { cells: ['Trade payables', pos.payables] }, { cells: ['Accrued expenses', pos.accruals] }, { cells: ['VAT and income tax', pos.taxes] }, { cells: ['Payroll liabilities', pos.payroll] }, { cells: ['Total', pos.payables + pos.accruals + pos.taxes + pos.payroll], style: 'total' }] },
      { title: 'Note 8. Share capital', columns: [text('Shareholder'), text('Class'), count('Shares'), pct('Holding')], rows: shares.rows.map((r) => ({ cells: [r.name, r.className, r.shares, r.pct] })) },
      { title: 'Note 9. Taxation', columns: [text('Item'), money('Amount')], rows: [{ cells: ['Income tax expense for the period', pnl(b).tax] }, { cells: ['Income tax payable at the end of the period', ppe.code('2280')] }] },
    ],
    notes: [
      `1. Reporting entity. ${e.legal_name ?? e.name}${e.registration_no ? `, registration ${e.registration_no}` : ''}, a company incorporated in South Africa under the Companies Act 71 of 2008.`,
      `2. Basis of preparation. Prepared under ${e.framework} on the accrual basis and the going concern assumption, in South African rand (ZAR), rounded to the nearest cent. Foreign currency transactions are translated at the rate on the transaction date.`,
      '2.1 Revenue (IFRS 15 / Section 23). Membership fees are recognised evenly over the membership term; experience tickets and deposits when the experience takes place; Maison Quintara sales, concierge and partner services when the service is delivered and paid. Amounts received in advance are deferred revenue. Refunds reduce revenue, or deferred revenue for what had not yet been delivered.',
      `2.2 VAT. ${e.vat_registered ? `The company is registered for VAT${e.vat_no ? ` (${e.vat_no})` : ''}; revenue is shown excluding VAT at ${(e.vat_rate_bp / 100).toFixed(0)}%.` : 'The company is not registered for VAT; amounts include no output tax.'}`,
      `2.3 Income tax. Current tax at the corporate rate of ${(e.cit_rate_bp / 100).toFixed(0)}% on taxable income, after any assessed loss brought forward.`,
      `10. Going concern. Cash at ${dateLabel(p.to)} was R ${(pos.cash / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2 })}. Management reviews the cash runway monthly in the treasury report.`,
    ],
  };
};

/* ---------- Management accounts ---------- */

const divisionalPl: Builder = async (q, scope, p) => {
  const b = await book(q, scope, p.from, p.to);
  const rows = DIVISIONS.map((d) => ({ d, x: pnl(b, d) }));
  const total = pnl(b);
  return {
    kpis: rows.filter((r) => r.d !== 'corporate' && r.x.netRevenue).slice(0, 4).map((r) => ({ label: `${DIVISION_LABELS[r.d]} contribution`, value: r.x.ebitda, format: 'money' as Format })),
    tables: [{
      title: 'Profitability by division', columns: [text('Division'), money('Net revenue'), money('Cost of sales'), money('Gross profit'), pct('Gross margin'), money('Direct operating costs'), money('Contribution (EBITDA)'), pct('Share of revenue')],
      rows: [
        ...rows.map((r) => ({ cells: [DIVISION_LABELS[r.d], r.x.netRevenue, -r.x.costOfSales, r.x.grossProfit, ratio(r.x.grossProfit, r.x.netRevenue), -(r.x.opex - r.x.otherIncome), r.x.ebitda, ratio(r.x.netRevenue, total.netRevenue)] }) as Row),
        { cells: ['Group', total.netRevenue, -total.costOfSales, total.grossProfit, ratio(total.grossProfit, total.netRevenue), -(total.opex - total.otherIncome), total.ebitda, 1], style: 'grand' },
      ],
    }],
    notes: ['Costs carry the division they were booked to; costs not attributed to a division are shown under Corporate.'],
  };
};

async function analysis(q: Queryable, scope: Scope, p: Params, kind: 'revenue' | 'expense'): Promise<{ kpis: Kpi[]; tables: Table[]; notes: string[] }> {
  const rs = ranges(p);
  const books = await Promise.all(rs.map((r) => book(q, scope, r.from, r.to)));
  const filter = kind === 'revenue' ? (a: { type: string }) => a.type === 'revenue' : (a: { type: string }) => a.type === 'expense';
  const codes = [...new Set(books.flatMap((b) => b.byAccount(filter).map((x) => x.account.code)))].sort();
  const accounts = books[0]!.accounts;
  const months = periodsBetween(p.from, p.to);
  const monthly = months.map((m) => books[0]!.period(m));
  const totals = books.map((b) => sumOf(b.byAccount(filter).map((x) => x.amount)));
  return {
    kpis: [{ label: kind === 'revenue' ? 'Total revenue' : 'Total expenditure', value: totals[0]!, format: 'money' }, ...(rs.length > 1 ? [{ label: 'Change', value: totals[1] ? (totals[0]! - totals[1]!) / Math.abs(totals[1]!) : null, format: 'pct' as Format }] : [])],
    tables: [
      { title: `${kind === 'revenue' ? 'Revenue' : 'Expenditure'} by account`, columns: [text('Account'), ...rangeColumns(rs), ...withChange(rs), pct('Share')],
        rows: [...codes.map((c) => { const vs = books.map((b) => b.code(c)); return { cells: [`${c} ${accounts.get(c)!.name}`, ...vs, ...change(vs), ratio(vs[0]!, totals[0]!)] } as Row; }),
          { cells: ['Total', ...totals, ...change(totals), 1], style: 'grand' }] },
      { title: 'By division', columns: [text('Division'), money('Amount'), pct('Share')],
        rows: DIVISIONS.map((d) => { const v = books[0]!.sum((a, m) => filter(a) && m.division === d); return { cells: [DIVISION_LABELS[d], v, ratio(v, totals[0]!)] } as Row; }).filter((r) => r.cells[1] !== 0) },
      ...(months.length > 1 && months.length <= 24 ? [{ title: 'By month', columns: [text('Month'), money('Amount')], rows: months.map((m, i) => ({ cells: [monthLabel(m), sumOf(monthly[i]!.byAccount(filter).map((x) => x.amount))] }) as Row) }] : []),
    ],
    notes: [],
  };
}

const ebitdaReport: Builder = async (q, scope, p) => {
  const months = periodsBetween(p.from, p.to);
  const b = await book(q, scope, p.from, p.to);
  const ps = months.map((m) => pnl(b.period(m)));
  const total = pnl(b);
  return {
    kpis: [{ label: 'EBITDA', value: total.ebitda, format: 'money' }, { label: 'EBITDA margin', value: ratio(total.ebitda, total.netRevenue), format: 'pct' }],
    tables: [
      { title: 'EBITDA bridge', columns: [text('Line item'), money('Amount')], rows: [
        { cells: ['Profit (loss) for the period', total.netProfit] }, { cells: ['Add: income tax', total.tax] }, { cells: ['Add: finance costs', total.financeCost] },
        { cells: ['Less: finance income', -total.financeIncome] }, { cells: ['Add: depreciation and amortisation', total.depreciation] }, { cells: ['EBITDA', total.ebitda], style: 'grand' }] },
      { title: 'EBITDA by month', columns: [text('Month'), money('Net revenue'), money('Gross profit'), money('Operating expenses'), money('EBITDA'), pct('Margin')],
        rows: months.map((m, i) => ({ cells: [monthLabel(m), ps[i]!.netRevenue, ps[i]!.grossProfit, -ps[i]!.opex, ps[i]!.ebitda, ratio(ps[i]!.ebitda, ps[i]!.netRevenue)] }) as Row) },
      { title: 'EBITDA by division', columns: [text('Division'), money('EBITDA'), pct('Margin')],
        rows: DIVISIONS.map((d) => { const x = pnl(b, d); return { cells: [DIVISION_LABELS[d], x.ebitda, ratio(x.ebitda, x.netRevenue)] } as Row; }) },
    ],
    notes: [],
  };
};

async function budgetLines(q: Queryable, scope: Scope, from: string, to: string) {
  return q.query<{ code: string; division: string; period: string; amount: string }>(
    `SELECT a.code, b.division, b.period, sum(b.amount_minor)::text AS amount FROM fin_budgets b JOIN fin_accounts a ON a.id = b.account_id
      WHERE b.period BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR b.entity_id = $3::uuid) GROUP BY a.code, b.division, b.period`, [from.slice(0, 7), to.slice(0, 7), scope.entityId]);
}

const budgetVariance: Builder = async (q, scope, p) => {
  const b = await book(q, scope, p.from, p.to);
  const budget = await budgetLines(q, scope, p.from, p.to);
  const accounts = b.accounts;
  const codes = [...new Set([...budget.map((x) => x.code), ...b.byAccount((a) => a.type === 'revenue' || a.type === 'expense').map((x) => x.account.code)])].sort();
  const rows = codes.map((c) => {
    const actual = b.code(c), planned = sumOf(budget.filter((x) => x.code === c).map((x) => Number(x.amount)));
    const a = accounts.get(c)!;
    // Favourable: more revenue than planned, or less cost.
    const variance = a.type === 'revenue' ? actual - planned : planned - actual;
    return { c, a, actual, planned, variance };
  });
  const part = (type: string) => rows.filter((r) => r.a.type === type);
  const tot = (xs: typeof rows) => [sumOf(xs.map((r) => r.actual)), sumOf(xs.map((r) => r.planned))] as const;
  const [ra, rb] = tot(part('revenue')), [ea, eb] = tot(part('expense'));
  const toRow = (r: (typeof rows)[number]): Row => ({ cells: [`${r.c} ${r.a.name}`, r.actual, r.planned, r.variance, r.planned ? r.variance / Math.abs(r.planned) : null], indent: 1 });
  return {
    kpis: [
      { label: 'Revenue against budget', value: ra - rb, format: 'money' }, { label: 'Costs against budget', value: eb - ea, format: 'money' },
      { label: 'Result against budget', value: (ra - ea) - (rb - eb), format: 'money' },
    ],
    tables: [{
      title: 'Actual against budget', columns: [text('Account'), money('Actual'), money('Budget'), money('Variance (favourable +)'), pct('Variance')],
      rows: [
        { cells: ['Revenue', null, null, null, null], style: 'head' }, ...part('revenue').map(toRow), { cells: ['Total revenue', ra, rb, ra - rb, rb ? (ra - rb) / Math.abs(rb) : null], style: 'sub' },
        { cells: ['Expenses', null, null, null, null], style: 'head' }, ...part('expense').map(toRow), { cells: ['Total expenses', ea, eb, eb - ea, eb ? (eb - ea) / Math.abs(eb) : null], style: 'sub' },
        { cells: ['Net result', ra - ea, rb - eb, (ra - ea) - (rb - eb), null], style: 'grand' },
      ],
    }],
    notes: budget.length ? [] : ['No budget has been set for this period yet: set one under Planning.'],
  };
};

/* ---------- Investor reporting ---------- */

async function capTableRows(q: Queryable, scope: Scope, at: string) {
  const rows = await q.query<{ name: string; kind: string; class_name: string; shares: string; options: string; invested: string }>(
    `SELECT s.name, s.kind, c.name AS class_name,
            sum(CASE WHEN i.kind IN ('issue', 'transfer_in') THEN i.shares WHEN i.kind IN ('transfer_out', 'buyback') THEN -i.shares ELSE 0 END)::text AS shares,
            sum(CASE WHEN i.kind = 'option_grant' THEN i.shares ELSE 0 END)::text AS options,
            sum(CASE WHEN i.kind = 'issue' THEN i.consideration_minor ELSE 0 END)::text AS invested
       FROM fin_share_issues i JOIN fin_shareholders s ON s.id = i.shareholder_id JOIN fin_share_classes c ON c.id = i.class_id
      WHERE i.date <= $1::date AND ($2::uuid IS NULL OR i.entity_id = $2::uuid)
      GROUP BY s.name, s.kind, c.name ORDER BY 4 DESC`, [at, scope.entityId]);
  const total = sumOf(rows.map((r) => Number(r.shares)));
  const diluted = total + sumOf(rows.map((r) => Number(r.options)));
  return {
    total, diluted,
    rows: rows.map((r) => ({ name: r.name, kind: r.kind, className: r.class_name, shares: Number(r.shares), options: Number(r.options), invested: Number(r.invested), pct: ratio(Number(r.shares), total), diluted: ratio(Number(r.shares) + Number(r.options), diluted) })),
  };
}

const capTable: Builder = async (q, scope, p) => {
  const t = await capTableRows(q, scope, p.to);
  return {
    kpis: [{ label: 'Shares in issue', value: t.total, format: 'count' }, { label: 'Fully diluted', value: t.diluted, format: 'count' }, { label: 'Shareholders', value: new Set(t.rows.map((r) => r.name)).size, format: 'count' }],
    tables: [{ title: `Capitalisation table at ${dateLabel(p.to)}`, columns: [text('Shareholder'), text('Type'), text('Class'), count('Shares'), count('Options'), pct('Holding'), pct('Fully diluted'), money('Invested')],
      rows: [...t.rows.map((r) => ({ cells: [r.name, r.kind, r.className, r.shares, r.options, r.pct, r.diluted, r.invested] }) as Row),
        { cells: ['Total', null, null, t.total, t.diluted - t.total, t.total ? 1 : null, t.diluted ? 1 : null, sumOf(t.rows.map((r) => r.invested))], style: 'grand' }] }],
    notes: t.rows.length ? [] : ['No shareholdings are recorded yet: add them under Governance, Cap table.'],
  };
};

const shareholderEquity: Builder = async (q, scope, p) => {
  const ce = await changesInEquity(q, scope, p);
  const ct = await capTable(q, scope, p);
  const pos = await position(q, scope, p.to);
  const t = await capTableRows(q, scope, p.to);
  return {
    kpis: [{ label: 'Total equity', value: pos.totalEquity, format: 'money' }, { label: 'Net asset value per share', value: t.total ? Math.round(pos.totalEquity / t.total) : null, format: 'money' }],
    tables: [...ce.tables, ...ct.tables], notes: [...ce.notes, ...ct.notes],
  };
};

const USE_CATEGORIES: { key: string; label: string; match: (subtype: string, cf: string | null) => boolean }[] = [
  { key: 'people', label: 'People', match: (s) => s === 'opex_people' },
  { key: 'marketing', label: 'Marketing and member acquisition', match: (s) => s === 'opex_marketing' },
  { key: 'technology', label: 'Technology and QÉRA', match: (s) => s === 'opex_technology' },
  { key: 'operations', label: 'Operations and delivery', match: (s) => s === 'cost_of_sales' || s === 'opex_premises' || s === 'opex_admin' },
  { key: 'capex', label: 'Equipment and software (capital)', match: (_s, cf) => cf === 'investing' },
];

const capitalDeployment: Builder = async (q, scope, p) => {
  const rounds = await q.query<{ id: string; name: string; closed_on: string; instrument: string; use_of_funds: Record<string, number> }>(
    `SELECT id, name, to_char(closed_on, 'YYYY-MM-DD') AS closed_on, instrument, use_of_funds FROM fin_funding_rounds WHERE ($1::uuid IS NULL OR entity_id = $1::uuid) AND closed_on <= $2::date ORDER BY closed_on`, [scope.entityId, p.to]);
  const raisedRows = await q.query<{ round_id: string; n: string }>(`SELECT round_id, sum(consideration_minor)::text AS n FROM fin_share_issues WHERE round_id IS NOT NULL AND kind = 'issue' GROUP BY round_id`);
  const raised = new Map(raisedRows.map((r) => [r.round_id, Number(r.n)]));
  const tables: Table[] = [];
  let totalRaised = 0, totalSpent = 0;
  for (const r of rounds) {
    const b = await book(q, scope, r.closed_on, p.to);
    const spent = (match: (s: string, cf: string | null) => boolean) => b.sum((a) => (a.type === 'expense' || (a.type === 'asset' && a.cash_flow === 'investing')) && match(a.subtype, a.cash_flow));
    const rows = USE_CATEGORIES.map((c) => { const planned = Number(r.use_of_funds?.[c.key] ?? 0), actual = spent(c.match); return { cells: [c.label, planned, actual, planned - actual, ratio(actual, planned)] } as Row; });
    const planned = sumOf(USE_CATEGORIES.map((c) => Number(r.use_of_funds?.[c.key] ?? 0))), actual = sumOf(rows.map((x) => x.cells[2] as number));
    totalRaised += raised.get(r.id) ?? 0; totalSpent += actual;
    tables.push({ title: `${r.name} (${r.instrument}, closed ${dateLabel(r.closed_on)}): raised R ${((raised.get(r.id) ?? 0) / 100).toLocaleString('en-ZA')}`,
      columns: [text('Use of funds'), money('Planned'), money('Deployed'), money('Remaining'), pct('Deployed')], rows: [...rows, { cells: ['Total', planned, actual, planned - actual, ratio(actual, planned)], style: 'grand' }] });
  }
  return {
    kpis: [{ label: 'Capital raised', value: totalRaised, format: 'money' }, { label: 'Deployed (spend since each close)', value: totalSpent, format: 'money' }],
    tables, notes: rounds.length ? ['Deployed is the spending booked in the ledger since each round closed, by kind of cost; later rounds overlap earlier ones.'] : ['No funding rounds are recorded yet: add them under Governance, Cap table.'],
  };
};

/* ---------- Commercial intelligence ---------- */

async function commercial(q: Queryable, scope: Scope, from: string, to: string) {
  const months = periodsBetween(from, to);
  const b = await book(q, scope, `${months[0]}-01`, to);
  const mm = await memberMonths(q, months);
  const series = months.map((m, i) => {
    const pb = b.period(m);
    const mrr = pnl(pb, 'membership').netRevenue;
    const rev = pnl(pb).netRevenue;
    const startActive = i > 0 ? mm[i - 1]!.active : Math.max(0, mm[i]!.active - mm[i]!.joined + mm[i]!.left);
    return { period: m, active: mm[i]!.active, joined: mm[i]!.joined, left: mm[i]!.left, mrr, arr: mrr * 12, revenue: rev, arpu: ratio(rev, mm[i]!.active), churn: ratio(mm[i]!.left, startActive) };
  });
  const whole = pnl(b);
  const marketing = b.subtype('opex_marketing');
  const joined = sumOf(series.map((s) => s.joined));
  const cac = joined && marketing > 0 ? Math.round(marketing / joined) : null;
  const avgActive = series.length ? sumOf(series.map((s) => s.active)) / series.length : 0;
  const arpuMonthly = avgActive && series.length ? whole.netRevenue / series.length / avgActive : null;
  const grossMargin = ratio(whole.grossProfit, whole.netRevenue);
  const churns = series.map((s) => s.churn).filter((c): c is number => c !== null);
  const churn = churns.length ? sumOf(churns) / churns.length : null;
  const ltv = arpuMonthly !== null && grossMargin !== null && churn ? Math.round(arpuMonthly * grossMargin / churn) : null;
  const payback = cac !== null && arpuMonthly && grossMargin ? cac / (arpuMonthly * grossMargin) : null;
  return { series, cac, arpuMonthly, grossMargin, churn, ltv, payback, marketing, joined, whole, book: b };
}

const subscriptionMetrics: Builder = async (q, scope, p) => {
  const c = await commercial(q, scope, p.from, p.to);
  const last = c.series.at(-1);
  return {
    kpis: [
      { label: 'MRR', value: last?.mrr ?? null, format: 'money', note: 'Membership revenue recognised in the last month' }, { label: 'ARR', value: last?.arr ?? null, format: 'money' },
      { label: 'Active members', value: last?.active ?? null, format: 'count' }, { label: 'Monthly churn (average)', value: c.churn, format: 'pct' },
    ],
    tables: [{ title: 'Subscription metrics by month', columns: [text('Month'), count('Active members'), count('Joined'), count('Left'), pct('Churn'), money('MRR'), money('ARR'), money('Revenue per member')],
      rows: c.series.map((s) => ({ cells: [monthLabel(s.period), s.active, s.joined, s.left, s.churn, s.mrr, s.arr, s.arpu === null ? null : Math.round(s.arpu)] }) as Row) }],
    notes: ['MRR is membership revenue recognised in the month (from the ledger); members are counted from the membership records.'],
  };
};

const unitEconomics: Builder = async (q, scope, p) => {
  const c = await commercial(q, scope, p.from, p.to);
  return {
    kpis: [
      { label: 'CAC', value: c.cac, format: 'money' }, { label: 'LTV', value: c.ltv, format: 'money' },
      { label: 'LTV to CAC', value: c.ltv !== null && c.cac ? c.ltv / c.cac : null, format: 'ratio' }, { label: 'CAC payback', value: c.payback, format: 'months' },
    ],
    tables: [
      { title: 'Unit economics', columns: [text('Measure'), text('Value'), text('How it is worked out')], rows: [
        { cells: ['Marketing and acquisition spend', fmtMoney(c.marketing), 'Marketing and member acquisition accounts in the period'] },
        { cells: ['New members', String(c.joined), 'Members who joined in the period'] },
        { cells: ['Customer acquisition cost (CAC)', c.cac === null ? (c.joined ? 'No acquisition spend booked' : 'No new members') : fmtMoney(c.cac), 'Spend divided by new members'] },
        { cells: ['Revenue per member per month (ARPU)', c.arpuMonthly === null ? 'n/a' : fmtMoney(Math.round(c.arpuMonthly)), 'Net revenue per month divided by average active members'] },
        { cells: ['Gross margin', c.grossMargin === null ? 'n/a' : `${(c.grossMargin * 100).toFixed(1)}%`, 'Gross profit divided by net revenue'] },
        { cells: ['Monthly churn', c.churn === null ? 'n/a' : `${(c.churn * 100).toFixed(2)}%`, 'Members leaving divided by members at the start of each month'] },
        { cells: ['Lifetime value (LTV)', c.ltv === null ? 'Not yet measurable (no churn recorded)' : fmtMoney(c.ltv), 'ARPU times gross margin divided by churn'] },
        { cells: ['CAC payback', c.payback === null ? 'n/a' : `${c.payback.toFixed(1)} months`, 'CAC divided by monthly gross profit per member'] },
      ] },
      { title: 'Contribution by division', columns: [text('Division'), money('Net revenue'), pct('Gross margin'), money('Contribution')],
        rows: DIVISIONS.map((d) => { const x = pnl(c.book, d); return { cells: [DIVISION_LABELS[d], x.netRevenue, ratio(x.grossProfit, x.netRevenue), x.ebitda] } as Row; }) },
    ],
    notes: [],
  };
};

const divisionPerformance: Builder = async (q, scope, p) => {
  const cur = await book(q, scope, p.from, p.to);
  const prior = comparative({ from: p.from, to: p.to, label: '' }, p.compare === 'prior_year' ? 'prior_year' : 'prior_period');
  const prev = await book(q, scope, prior.from, prior.to);
  const vol = await volumes(q, p.from, p.to);
  const total = pnl(cur).netRevenue;
  return {
    kpis: DIVISIONS.filter((d) => d !== 'corporate').slice(0, 4).map((d) => ({ label: DIVISION_LABELS[d], value: pnl(cur, d).netRevenue, format: 'money' as Format })),
    tables: [{ title: 'Performance by division', columns: [text('Division'), money('Net revenue'), money(`${prior.label}`), pct('Growth'), pct('Share'), pct('Gross margin'), money('Contribution'), text('Activity')],
      rows: DIVISIONS.map((d) => {
        const x = pnl(cur, d), y = pnl(prev, d);
        return { cells: [DIVISION_LABELS[d], x.netRevenue, y.netRevenue, y.netRevenue ? (x.netRevenue - y.netRevenue) / Math.abs(y.netRevenue) : null, ratio(x.netRevenue, total), ratio(x.grossProfit, x.netRevenue), x.ebitda, vol[d].map((v) => `${v.label}: ${v.value}`).join('; ')] } as Row;
      }) }],
    notes: [],
  };
};

/* ---------- Treasury ---------- */

async function burn(q: Queryable, scope: Scope, to: string, months = 3) {
  const end = to.slice(0, 7);
  const from = addMonths(end, -(months - 1));
  const b = await book(q, scope, `${from}-01`, to);
  // Net cash out of operations and investment per month (financing excluded): the rate cash is used up.
  const series = periodsBetween(`${from}-01`, to).map((m) => {
    const pb = b.period(m);
    let financing = 0;
    for (const r of pb.rows) { const a = pb.accounts.get(r.code)!; if (a.cash_flow === 'financing') financing += r.cr - r.dr; }
    return { period: m, net: pb.subtype('cash') - financing };
  });
  const avg = series.length ? sumOf(series.map((s) => s.net)) / series.length : 0;
  return { series, monthlyBurn: avg < 0 ? Math.round(-avg) : 0, netMonthly: Math.round(avg) };
}

const cashPosition: Builder = async (q, scope, p) => {
  const all = await book(q, scope, BEGINNING, p.to);
  const cashAccounts = all.byAccount((a) => a.subtype === 'cash');
  const banks = await q.query<{ name: string; kind: string; code: string; statement: string | null; unmatched: string }>(
    `SELECT b.name, b.kind, a.code,
            (SELECT COALESCE(sum(amount_minor), 0)::text FROM fin_bank_lines l WHERE l.bank_account_id = b.id AND l.date <= $1::date) AS statement,
            (SELECT count(*)::text FROM fin_bank_lines l WHERE l.bank_account_id = b.id AND l.status = 'unmatched' AND l.date <= $1::date) AS unmatched
       FROM fin_bank_accounts b JOIN fin_accounts a ON a.id = b.gl_account_id WHERE ($2::uuid IS NULL OR b.entity_id = $2::uuid) ORDER BY b.name`, [p.to, scope.entityId]);
  const months = periodsBetween(addMonths(p.to.slice(0, 7), -11) + '-01', p.to);
  const monthEnds = await Promise.all(months.map(async (m) => ({ m, cash: (await book(q, scope, BEGINNING, m === p.to.slice(0, 7) ? p.to : lastDay(m))).subtype('cash') })));
  const total = sumOf(cashAccounts.map((x) => x.amount));
  return {
    kpis: [{ label: 'Cash and equivalents', value: total, format: 'money' }],
    tables: [
      { title: `Cash by account at ${dateLabel(p.to)}`, columns: [text('Account'), money('Book balance')], rows: [...cashAccounts.map((x) => ({ cells: [`${x.account.code} ${x.account.name}`, x.amount] }) as Row), { cells: ['Total', total], style: 'grand' }] },
      { title: 'Bank and gateway statements', columns: [text('Account'), text('Kind'), money('Statement movements to date'), count('Lines to reconcile')], rows: banks.map((b) => ({ cells: [b.name, b.kind, Number(b.statement), Number(b.unmatched)] }) as Row) },
      { title: 'Cash at each month end', columns: [text('Month'), money('Cash')], rows: monthEnds.map((x) => ({ cells: [monthLabel(x.m), x.cash] }) as Row) },
    ],
    notes: [],
  };
};

const runway: Builder = async (q, scope, p) => {
  const pos = await position(q, scope, p.to);
  const b3 = await burn(q, scope, p.to, 3), b6 = await burn(q, scope, p.to, 6);
  const months = b3.monthlyBurn ? pos.cash / b3.monthlyBurn : null;
  const zero = months !== null ? addDays(p.to, Math.floor(months * 30.44)) : null;
  return {
    kpis: [
      { label: 'Cash', value: pos.cash, format: 'money' }, { label: 'Monthly net burn (3-month average)', value: b3.monthlyBurn, format: 'money' },
      { label: 'Runway', value: months, format: 'months', note: months === null ? 'Cash generative: no burn' : undefined },
    ],
    tables: [
      { title: 'Net cash movement by month (excluding financing)', columns: [text('Month'), money('Net cash in (out)')], rows: b6.series.map((s) => ({ cells: [monthLabel(s.period), s.net] }) as Row) },
      { title: 'Runway', columns: [text('Measure'), text('Value')], rows: [
        { cells: ['Average monthly net burn, last 3 months', fmtMoney(b3.monthlyBurn)] }, { cells: ['Average monthly net burn, last 6 months', fmtMoney(b6.monthlyBurn)] },
        { cells: ['Runway at the 3-month rate', months === null ? 'Not burning cash' : `${months.toFixed(1)} months`] },
        { cells: ['Cash would run out around', zero ? dateLabel(zero) : 'n/a'] },
      ] },
    ],
    notes: ['Burn is the net cash used by operations and investment; money raised or borrowed is left out.'],
  };
};

const workingCapital: Builder = async (q, scope, p) => {
  const pos = await position(q, scope, p.to);
  const start = addDays(p.to, -89);
  const b = await book(q, scope, start, p.to);
  const x = pnl(b);
  const purchases = x.costOfSales + x.opex;
  const dso = x.netRevenue ? (pos.receivables / x.netRevenue) * 90 : null;
  const dpo = purchases ? (pos.payables / purchases) * 90 : null;
  return {
    kpis: [
      { label: 'Working capital', value: pos.currentAssets - pos.currentLiabilities, format: 'money' }, { label: 'Current ratio', value: ratio(pos.currentAssets, pos.currentLiabilities), format: 'ratio' },
      { label: 'Quick ratio', value: ratio(pos.cash + pos.receivables, pos.currentLiabilities), format: 'ratio' },
    ],
    tables: [{ title: `Working capital at ${dateLabel(p.to)}`, columns: [text('Item'), money('Amount')], rows: [
      { cells: ['Current assets', pos.currentAssets], style: 'sub' }, { cells: ['Cash', pos.cash], indent: 1 }, { cells: ['Receivables', pos.receivables], indent: 1 }, { cells: ['Other current assets', pos.currentAssets - pos.cash - pos.receivables], indent: 1 },
      { cells: ['Current liabilities', pos.currentLiabilities], style: 'sub' }, { cells: ['Payables and accruals', pos.payables + pos.accruals], indent: 1 }, { cells: ['Deferred revenue', pos.deferredRevenue], indent: 1 }, { cells: ['Taxes and payroll', pos.taxes + pos.payroll], indent: 1 }, { cells: ['Other', pos.deposits + pos.otherCurrentLiabilities], indent: 1 },
      { cells: ['Working capital', pos.currentAssets - pos.currentLiabilities], style: 'grand' },
    ] }, { title: 'Days (last 90 days)', columns: [text('Measure'), { label: 'Days', format: 'ratio' }], rows: [{ cells: ['Days sales outstanding', dso] }, { cells: ['Days payables outstanding', dpo] }] }],
    notes: ['Deferred revenue is money already received for what Quintara is still to deliver: a liability, but not one paid out in cash.'],
  };
};

const financing: Builder = async (q, scope, p) => {
  const all = await book(q, scope, BEGINNING, p.to);
  const period = await book(q, scope, p.from, p.to);
  const items = all.byAccount((a) => a.cash_flow === 'financing' || a.subtype === 'finance_cost' || a.subtype === 'finance_income');
  const rounds = await q.query<{ name: string; closed_on: string; instrument: string; raised: string }>(
    `SELECT r.name, to_char(r.closed_on, 'YYYY-MM-DD') AS closed_on, r.instrument, COALESCE((SELECT sum(consideration_minor) FROM fin_share_issues i WHERE i.round_id = r.id AND i.kind = 'issue'), 0)::text AS raised
       FROM fin_funding_rounds r WHERE ($1::uuid IS NULL OR r.entity_id = $1::uuid) ORDER BY r.closed_on`, [scope.entityId]);
  return {
    kpis: [{ label: 'Borrowings', value: all.subtype('borrowing'), format: 'money' }, { label: 'Equity raised', value: all.subtype(['share_capital', 'share_premium']), format: 'money' }, { label: 'Interest paid in the period', value: period.code('7100'), format: 'money' }],
    tables: [
      { title: `Financing balances at ${dateLabel(p.to)}`, columns: [text('Account'), money('Balance'), money('Movement in the period')], rows: items.map((x) => ({ cells: [`${x.account.code} ${x.account.name}`, x.amount, period.code(x.account.code)] }) as Row) },
      { title: 'Funding rounds', columns: [text('Round'), text('Closed'), text('Instrument'), money('Raised')], rows: rounds.map((r) => ({ cells: [r.name, r.closed_on, r.instrument, Number(r.raised)] }) as Row) },
    ],
    notes: [],
  };
};

/* ---------- Bookkeeping ---------- */

const trialBalance: Builder = async (q, scope, p) => {
  const opening = await book(q, scope, BEGINNING, dayBefore(p.from));
  const period = await book(q, scope, p.from, p.to);
  const accounts = period.accounts;
  const codes = [...new Set([...opening.rows, ...period.rows].map((r) => r.code))].sort();
  let tdr = 0, tcr = 0, pdr = 0, pcr = 0;
  const rows: Row[] = codes.map((c) => {
    const o = opening.rows.filter((r) => r.code === c), m = period.rows.filter((r) => r.code === c);
    const odr = sumOf(o.map((r) => r.dr)), ocr = sumOf(o.map((r) => r.cr)), mdr = sumOf(m.map((r) => r.dr)), mcr = sumOf(m.map((r) => r.cr));
    const close = odr + mdr - ocr - mcr;
    tdr += Math.max(close, 0); tcr += Math.max(-close, 0); pdr += mdr; pcr += mcr;
    return { cells: [c, accounts.get(c)!.name, odr - ocr, mdr, mcr, close > 0 ? close : 0, close < 0 ? -close : 0] };
  });
  return {
    kpis: [{ label: 'Debits', value: tdr, format: 'money' }, { label: 'Credits', value: tcr, format: 'money' }, { label: 'Difference', value: tdr - tcr, format: 'money' }],
    tables: [{ title: `Trial balance at ${dateLabel(p.to)}`, columns: [text('Code'), text('Account'), money('Opening (Dr +)'), money('Debits'), money('Credits'), money('Closing debit'), money('Closing credit')],
      rows: [...rows, { cells: ['', 'Total', null, pdr, pcr, tdr, tcr], style: 'grand' }] }],
    notes: [tdr === tcr ? 'The trial balance balances.' : 'The trial balance does not balance: this should never happen and must be investigated.'],
  };
};

const generalLedger: Builder = async (q, scope, p) => {
  const lines = await q.query<{ code: string; name: string; date: string; number: string; description: string; line: string | null; division: string; dr: string; cr: string; source: string }>(
    `SELECT a.code, a.name, to_char(j.date, 'YYYY-MM-DD') AS date, j.number, j.description, l.description AS line, l.division, l.debit_minor::text AS dr, l.credit_minor::text AS cr, j.source
       FROM fin_lines l JOIN fin_journals j ON j.id = l.journal_id AND j.status = 'posted' JOIN fin_accounts a ON a.id = l.account_id
      WHERE j.date BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR j.entity_id = $3::uuid) AND ($4::text IS NULL OR a.code = $4)
      ORDER BY a.code, j.date, j.seq, l.line_no LIMIT 20000`, [p.from, p.to, scope.entityId, p.account ?? null]);
  const opening = await book(q, scope, BEGINNING, dayBefore(p.from));
  const tables: Table[] = [];
  const codes = [...new Set(lines.map((l) => l.code))];
  for (const c of codes) {
    const own = lines.filter((l) => l.code === c);
    const o = opening.rows.filter((r) => r.code === c);
    let bal = sumOf(o.map((r) => r.dr - r.cr));
    const rows: Row[] = [{ cells: ['', '', 'Opening balance', '', null, null, bal], style: 'muted' }];
    for (const l of own) { bal += Number(l.dr) - Number(l.cr); rows.push({ cells: [l.date, l.number, l.line ? `${l.description}: ${l.line}` : l.description, DIVISION_LABELS[l.division as Division] ?? l.division, Number(l.dr) || null, Number(l.cr) || null, bal] }); }
    rows.push({ cells: ['', '', 'Closing balance', '', sumOf(own.map((l) => Number(l.dr))), sumOf(own.map((l) => Number(l.cr))), bal], style: 'total' });
    tables.push({ title: `${c} ${own[0]!.name}`, columns: [{ label: 'Date', format: 'date' }, text('Journal'), text('Description'), text('Division'), money('Debit'), money('Credit'), money('Balance (Dr +)')], rows });
  }
  return { kpis: [{ label: 'Lines', value: lines.length, format: 'count' }, { label: 'Accounts', value: codes.length, format: 'count' }], tables, notes: lines.length === 20000 ? ['Limited to the first 20 000 lines: narrow the period or choose an account.'] : [] };
};

const chartOfAccounts: Builder = async (q) => {
  const accounts = [...(await loadAccounts(q)).values()];
  return {
    kpis: [{ label: 'Accounts', value: accounts.length, format: 'count' }],
    tables: [{ title: 'Chart of accounts', columns: [text('Code'), text('Account'), text('Type'), text('Class'), text('Division'), text('Cash flow'), text('Status')],
      rows: accounts.map((a) => ({ cells: [a.code, a.name, a.type, a.subtype.replace(/_/g, ' '), a.division ? DIVISION_LABELS[a.division] : '', a.cash_flow ?? '', a.is_active ? 'Active' : 'Closed'] }) as Row) }],
    notes: [],
  };
};

const journalRegister: Builder = async (q, scope, p) => {
  const rows = await q.query<{ number: string; date: string; source: string; description: string; status: string; amount: string; created: string | null; approved: string | null; hash: string | null; reverses: string | null }>(
    `SELECT j.number, to_char(j.date, 'YYYY-MM-DD') AS date, j.source, j.description, j.status, (SELECT sum(debit_minor) FROM fin_lines WHERE journal_id = j.id)::text AS amount,
            (SELECT COALESCE(full_name, u.email) FROM users u LEFT JOIN staff_accounts s ON s.user_id = u.id WHERE u.id = j.created_by) AS created,
            (SELECT COALESCE(full_name, u.email) FROM users u LEFT JOIN staff_accounts s ON s.user_id = u.id WHERE u.id = j.approved_by) AS approved,
            j.hash, (SELECT number FROM fin_journals r WHERE r.id = j.reverses_id) AS reverses
       FROM fin_journals j WHERE j.status = 'posted' AND j.date BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR j.entity_id = $3::uuid) ORDER BY j.seq LIMIT 20000`, [p.from, p.to, scope.entityId]);
  const bySource = new Map<string, number>();
  for (const r of rows) bySource.set(r.source, (bySource.get(r.source) ?? 0) + 1);
  return {
    kpis: [{ label: 'Journals posted', value: rows.length, format: 'count' }, { label: 'Manual journals', value: bySource.get('manual') ?? 0, format: 'count' }, { label: 'Reversals', value: bySource.get('reversal') ?? 0, format: 'count' }],
    tables: [{ title: 'Journal register', columns: [text('Journal'), { label: 'Date', format: 'date' }, text('Source'), text('Description'), money('Amount'), text('Entered by'), text('Approved by'), text('Reverses'), text('Chain hash')],
      rows: rows.map((r) => ({ cells: [r.number, r.date, r.source, r.description, Number(r.amount), r.created ?? 'Automatic', r.approved ?? (r.created ? '' : 'Automatic'), r.reverses ?? '', r.hash?.slice(0, 16) ?? ''] }) as Row) }],
    notes: [],
  };
};

async function aging(q: Queryable, scope: Scope, p: Params, kind: 'receivable' | 'payable'): Promise<Awaited<ReturnType<Builder>>> {
  const rows = await q.query<{ number: string; counterparty: string; issue: string; due: string; total: string; paid: string; age: number; status: string }>(
    `SELECT number, counterparty, to_char(issue_date, 'YYYY-MM-DD') AS issue, to_char(due_date, 'YYYY-MM-DD') AS due, (net_minor + vat_minor)::text AS total, paid_minor::text AS paid,
            ($1::date - due_date) AS age, status
       FROM fin_invoices WHERE kind = $2 AND status IN ('approved', 'paid') AND issue_date <= $1::date AND ($3::uuid IS NULL OR entity_id = $3::uuid) ORDER BY due_date`, [p.to, kind, scope.entityId]);
  const open = rows.map((r) => ({ ...r, open: Number(r.total) - Number(r.paid) })).filter((r) => r.open > 0);
  const bucket = (age: number) => age <= 0 ? 0 : age <= 30 ? 1 : age <= 60 ? 2 : age <= 90 ? 3 : 4;
  const totals = [0, 0, 0, 0, 0];
  for (const r of open) totals[bucket(r.age)]! += r.open;
  const ledger = (await book(q, scope, BEGINNING, p.to)).subtype(kind === 'receivable' ? 'receivable' : 'payable');
  const gateway = kind === 'receivable' ? (await book(q, scope, BEGINNING, p.to)).code('1100') : 0;
  return {
    kpis: [{ label: kind === 'receivable' ? 'Owed to Quintara' : 'Owed by Quintara', value: sumOf(totals), format: 'money' as Format }, { label: 'Over 30 days', value: totals[2]! + totals[3]! + totals[4]!, format: 'money' as Format },
      ...(kind === 'receivable' ? [{ label: 'Card payments awaiting settlement', value: gateway, format: 'money' as Format }] : [])],
    tables: [
      { title: 'Aging', columns: [text('Bucket'), money('Amount')], rows: [['Not yet due', 0], ['1 to 30 days', 1], ['31 to 60 days', 2], ['61 to 90 days', 3], ['Over 90 days', 4]].map(([l, i]) => ({ cells: [l as string, totals[i as number]!] }) as Row).concat([{ cells: ['Total', sumOf(totals)], style: 'grand' }]) },
      { title: kind === 'receivable' ? 'Open invoices' : 'Open bills', columns: [text('Number'), text(kind === 'receivable' ? 'Customer' : 'Supplier'), { label: 'Issued', format: 'date' }, { label: 'Due', format: 'date' }, money('Total'), money('Paid'), money('Outstanding'), count('Days overdue')],
        rows: open.map((r) => ({ cells: [r.number, r.counterparty, r.issue, r.due, Number(r.total), Number(r.paid), r.open, Math.max(0, r.age)] }) as Row) },
    ],
    notes: [`The ${kind === 'receivable' ? 'trade receivables' : 'trade payables'} account in the ledger stands at R ${(ledger / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2 })}${ledger === sumOf(totals) ? ', agreeing with the open items.' : '; any difference is from journals posted directly to the account.'}`],
  };
}

const bankReconciliation: Builder = async (q, scope, p) => {
  const banks = await q.query<{ id: string; name: string; code: string }>(`SELECT b.id, b.name, a.code FROM fin_bank_accounts b JOIN fin_accounts a ON a.id = b.gl_account_id WHERE ($1::uuid IS NULL OR b.entity_id = $1::uuid) AND b.is_active ORDER BY b.name`, [scope.entityId]);
  const all = await book(q, scope, BEGINNING, p.to);
  const tables: Table[] = [];
  let unmatchedTotal = 0;
  for (const b of banks) {
    const statement = Number((await q.query<{ n: string }>(`SELECT COALESCE(sum(amount_minor), 0)::text AS n FROM fin_bank_lines WHERE bank_account_id = $1 AND date <= $2::date AND status <> 'excluded'`, [b.id, p.to]))[0]!.n);
    const unmatched = await q.query<{ date: string; description: string; amount: string }>(`SELECT to_char(date, 'YYYY-MM-DD') AS date, description, amount_minor::text AS amount FROM fin_bank_lines WHERE bank_account_id = $1 AND date <= $2::date AND status = 'unmatched' ORDER BY date`, [b.id, p.to]);
    // Ledger entries on the account no statement line has been matched to.
    const unpresented = await q.query<{ date: string; number: string; description: string; amount: string }>(
      `SELECT to_char(j.date, 'YYYY-MM-DD') AS date, j.number, j.description, (l.debit_minor - l.credit_minor)::text AS amount
         FROM fin_lines l JOIN fin_journals j ON j.id = l.journal_id AND j.status = 'posted' JOIN fin_accounts a ON a.id = l.account_id
        WHERE a.code = $1 AND j.date <= $2::date AND ($3::uuid IS NULL OR j.entity_id = $3::uuid) AND NOT EXISTS (SELECT 1 FROM fin_bank_lines x WHERE x.journal_id = j.id)
        ORDER BY j.date LIMIT 500`, [b.code, p.to, scope.entityId]);
    const book_ = all.code(b.code);
    const u = sumOf(unmatched.map((x) => Number(x.amount))), up = sumOf(unpresented.map((x) => Number(x.amount)));
    unmatchedTotal += unmatched.length;
    tables.push({ title: `${b.name} (${b.code}) at ${dateLabel(p.to)}`, columns: [text('Item'), money('Amount')], rows: [
      { cells: ['Balance per statement lines', statement], style: 'sub' },
      { cells: [`Add: ledger entries not on the statement (${unpresented.length})`, up] },
      { cells: [`Less: statement lines not yet in the ledger (${unmatched.length})`, -u] },
      { cells: ['Reconciled balance', statement + up - u], style: 'total' },
      { cells: ['Balance per ledger', book_], style: 'sub' },
      { cells: ['Difference', statement + up - u - book_], style: 'grand' },
    ] });
    if (unmatched.length) tables.push({ title: `${b.name}: statement lines to match`, columns: [{ label: 'Date', format: 'date' }, text('Description'), money('Amount')], rows: unmatched.map((x) => ({ cells: [x.date, x.description, Number(x.amount)] }) as Row) });
  }
  return { kpis: [{ label: 'Accounts', value: banks.length, format: 'count' }, { label: 'Statement lines to match', value: unmatchedTotal, format: 'count' }], tables, notes: ['A statement line is matched when it is linked to the journal that records it; a difference of nil means the account is reconciled.'] };
};

/* ---------- Tax and compliance ---------- */

const vat201: Builder = async (q, scope, p) => {
  const b = await book(q, scope, p.from, p.to);
  const lines = await q.query<{ kind: string; code: string; n: string }>(
    `SELECT l.tax_code AS kind, a.type AS code, sum(CASE WHEN a.type IN ('revenue', 'liability') THEN l.credit_minor - l.debit_minor ELSE l.debit_minor - l.credit_minor END)::text AS n
       FROM fin_lines l JOIN fin_journals j ON j.id = l.journal_id AND j.status = 'posted' JOIN fin_accounts a ON a.id = l.account_id
      WHERE l.tax_code IS NOT NULL AND a.subtype <> 'tax' AND j.date BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR j.entity_id = $3::uuid) GROUP BY 1, 2`, [p.from, p.to, scope.entityId]);
  const supplies = (kind: string) => sumOf(lines.filter((l) => l.kind === kind && (l.code === 'revenue' || l.code === 'liability')).map((l) => Number(l.n)));
  const purchases = (kind: string) => sumOf(lines.filter((l) => l.kind === kind && (l.code === 'expense' || l.code === 'asset')).map((l) => Number(l.n)));
  const output = b.code('2200'), input = b.code('1250');
  const e = scope.entity;
  return {
    kpis: [{ label: 'Output tax', value: output, format: 'money' }, { label: 'Input tax', value: input, format: 'money' }, { label: output - input >= 0 ? 'VAT payable' : 'VAT refundable', value: Math.abs(output - input), format: 'money' }],
    tables: [{ title: `VAT201 return workings, ${p.from} to ${p.to}`, columns: [text('Field'), text('Description'), money('Value (excl. VAT)'), money('VAT')], rows: [
      { cells: ['1 / 4', `Standard-rated supplies (${(e.vat_rate_bp / 100).toFixed(0)}%)`, supplies('std'), output] },
      { cells: ['2', 'Zero-rated supplies', supplies('zero'), 0] },
      { cells: ['3', 'Exempt and non-supplies', supplies('exempt'), 0] },
      { cells: ['13', 'Total output tax', null, output], style: 'sub' },
      { cells: ['15', 'Input tax: goods and services (standard-rated purchases)', purchases('std'), input] },
      { cells: ['19', 'Total input tax', null, input], style: 'sub' },
      { cells: ['20', output - input >= 0 ? 'VAT payable to SARS' : 'VAT refundable by SARS', null, output - input], style: 'grand' },
    ] }],
    notes: [e.vat_registered ? `VAT number ${e.vat_no ?? '(not set)'}. Check these workings against the source documents before filing on SARS eFiling. Payment is due by the 25th of the month after the period (last business day for eFiling).` : 'The company is not registered for VAT. Registration is compulsory once taxable supplies exceed R1 million in any 12 months.'],
  };
};

const corporateTax: Builder = async (q, scope, p) => {
  const e = scope.entity;
  const fyStart = yearStart(p.to, e.year_end_month);
  const b = await book(q, scope, fyStart, p.to);
  const x = pnl(b);
  const nonDeductible = b.sum((a) => a.type === 'expense' && !a.tax_deductible && a.subtype !== 'income_tax');
  // The assessed loss carried forward: each earlier year's taxable result, in order.
  const first = (await q.query<{ d: string | null }>(`SELECT to_char(min(date), 'YYYY-MM-DD') AS d FROM fin_journals WHERE status = 'posted'`))[0]?.d;
  let lossBf = 0;
  if (first && first < fyStart) {
    for (let y = yearStart(first, e.year_end_month); y < fyStart; y = `${Number(y.slice(0, 4)) + 1}${y.slice(4)}`) {
      const yb = await book(q, scope, y, dayBefore(`${Number(y.slice(0, 4)) + 1}${y.slice(4)}`));
      const yx = pnl(yb);
      const taxable = yx.profitBeforeTax + yb.sum((a) => a.type === 'expense' && !a.tax_deductible && a.subtype !== 'income_tax');
      lossBf = Math.max(0, lossBf - taxable);
    }
  }
  const taxableBefore = x.profitBeforeTax + nonDeductible;
  const used = Math.min(lossBf, Math.max(0, taxableBefore));
  const taxable = taxableBefore - used;
  const tax = Math.max(0, Math.round(taxable * e.cit_rate_bp / 10000));
  const lossCf = lossBf - used + Math.max(0, -taxableBefore);
  const paid = sumOf(b.rows.filter((r) => r.code === '2280').map((r) => r.dr));
  return {
    kpis: [{ label: 'Taxable income', value: taxable, format: 'money' }, { label: 'Estimated tax', value: tax, format: 'money' }, { label: 'Assessed loss carried forward', value: lossCf, format: 'money' }],
    tables: [{ title: `Income tax computation, year from ${fyStart} to ${p.to}`, columns: [text('Item'), money('Amount')], rows: [
      { cells: ['Profit before tax per the accounts', x.profitBeforeTax] },
      { cells: ['Add: expenses not deductible (entertainment and similar)', nonDeductible] },
      { cells: ['Taxable income before assessed loss', taxableBefore], style: 'sub' },
      { cells: ['Less: assessed loss brought forward (used)', -used] },
      { cells: ['Taxable income', taxable], style: 'sub' },
      { cells: [`Normal tax at ${(e.cit_rate_bp / 100).toFixed(0)}%`, tax], style: 'total' },
      { cells: ['Tax paid to SARS in the year (provisional payments)', paid] },
      { cells: ['Balance due (refundable)', tax - paid], style: 'grand' },
      { cells: ['First provisional payment (IRP6), half the estimate', Math.round(tax / 2)], style: 'muted' },
    ] }],
    notes: [`Tax reference ${e.tax_no ?? '(not set)'}. A working computation for the ITR14 and IRP6 returns; capital allowances, deferred tax and adjustments for exempt income are for the tax practitioner to confirm.`],
  };
};

const payrollReport: Builder = async (q, scope, p) => {
  const runs = await q.query<{ period: string; pay_date: string; headcount: number; gross: string; paye: string; uife: string; uifr: string; sdl: string; other: string }>(
    `SELECT period, to_char(pay_date, 'YYYY-MM-DD') AS pay_date, headcount, gross_minor::text AS gross, paye_minor::text AS paye, uif_employee_minor::text AS uife, uif_employer_minor::text AS uifr, sdl_minor::text AS sdl, other_deductions_minor::text AS other
       FROM fin_payroll_runs WHERE period BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR entity_id = $3::uuid) ORDER BY period`, [p.from.slice(0, 7), p.to.slice(0, 7), scope.entityId]);
  const n = (s: string) => Number(s);
  const due = (period: string) => `${addMonths(period, 1)}-07`;
  return {
    kpis: [{ label: 'Gross pay', value: sumOf(runs.map((r) => n(r.gross))), format: 'money' }, { label: 'Due to SARS (EMP201)', value: sumOf(runs.map((r) => n(r.paye) + n(r.uife) + n(r.uifr) + n(r.sdl))), format: 'money' }],
    tables: [
      { title: 'EMP201 monthly declarations', columns: [text('Month'), { label: 'Due by', format: 'date' }, money('PAYE'), money('UIF (employee + employer)'), money('SDL'), money('Total due to SARS')],
        rows: runs.map((r) => ({ cells: [monthLabel(r.period), due(r.period), n(r.paye), n(r.uife) + n(r.uifr), n(r.sdl), n(r.paye) + n(r.uife) + n(r.uifr) + n(r.sdl)] }) as Row) },
      { title: 'Payroll summary', columns: [text('Month'), count('Headcount'), money('Gross pay'), money('Deductions'), money('Net pay'), money('Employer cost')],
        rows: runs.map((r) => { const ded = n(r.paye) + n(r.uife) + n(r.other); return { cells: [monthLabel(r.period), r.headcount, n(r.gross), ded, n(r.gross) - ded, n(r.gross) + n(r.uifr) + n(r.sdl)] } as Row; }) },
    ],
    notes: ['EMP201 is due by the 7th of the following month. Individual payslips and IRP5 certificates stay in the payroll system; only the totals are booked here.'],
  };
};

const auditFile: Builder = async (q, scope, p) => {
  const e = scope.entity;
  const periods = await q.query<{ period: string; status: string; changed_at: string; who: string | null }>(
    `SELECT period, status, to_char(changed_at, 'YYYY-MM-DD HH24:MI') AS changed_at, (SELECT full_name FROM staff_accounts s WHERE s.user_id = fp.changed_by) AS who FROM fin_periods fp WHERE period BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR entity_id = $3::uuid) ORDER BY period`, [p.from.slice(0, 7), p.to.slice(0, 7), scope.entityId]);
  const manual = await q.query<{ number: string; date: string; description: string; created: string | null; approved: string | null; same: boolean; amount: string }>(
    `SELECT j.number, to_char(j.date, 'YYYY-MM-DD') AS date, j.description, (SELECT full_name FROM staff_accounts WHERE user_id = j.created_by) AS created, (SELECT full_name FROM staff_accounts WHERE user_id = j.approved_by) AS approved,
            j.created_by = j.approved_by AS same, (SELECT sum(debit_minor) FROM fin_lines WHERE journal_id = j.id)::text AS amount
       FROM fin_journals j WHERE j.status = 'posted' AND j.source IN ('manual', 'reversal', 'opening', 'tax') AND j.date BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR j.entity_id = $3::uuid) ORDER BY j.seq`, [p.from, p.to, scope.entityId]);
  const chain = await verifyChain(q);
  const docs = await q.query<{ name: string; category: string; created: string; sha256: string }>(`SELECT name, category, to_char(created_at, 'YYYY-MM-DD') AS created, sha256 FROM fin_documents WHERE created_at::date BETWEEN $1::date AND $2::date ORDER BY created_at`, [p.from, p.to]);
  const reports = await q.query<{ kind: string; version: number; status: string; from: string; to: string; sha256: string }>(`SELECT kind, version, status, to_char(period_from, 'YYYY-MM-DD') AS "from", to_char(period_to, 'YYYY-MM-DD') AS "to", sha256 FROM fin_reports WHERE period_to BETWEEN $1::date AND $2::date ORDER BY generated_at`, [p.from, p.to]);
  const tb = await trialBalance(q, scope, p);
  return {
    kpis: [{ label: 'Ledger chain', value: chain.ok ? 1 : 0, format: 'count', note: chain.ok ? `Intact: ${chain.checked} journals checked` : `Broken at ${chain.brokenAt}` }, { label: 'Manual journals', value: manual.length, format: 'count' }, { label: 'Supporting documents', value: docs.length, format: 'count' }],
    tables: [
      { title: 'Entity', columns: [text('Item'), text('Detail')], rows: [
        ['Name', e.legal_name ?? e.name], ['Registration (CIPC)', e.registration_no ?? 'Not set'], ['Income tax reference', e.tax_no ?? 'Not set'], ['VAT number', e.vat_registered ? e.vat_no ?? 'Not set' : 'Not registered'],
        ['Reporting framework', e.framework], ['Financial year end', new Date(Date.UTC(2000, e.year_end_month - 1, 1)).toLocaleDateString('en-ZA', { month: 'long', timeZone: 'UTC' })],
        ['Ledger hash chain', chain.ok ? `Intact (${chain.checked} journals; latest ${chain.last?.slice(0, 16) ?? 'none'})` : `BROKEN at journal ${chain.brokenAt}`]].map((c) => ({ cells: c }) as Row) },
      { title: 'Accounting periods', columns: [text('Period'), text('Status'), text('Changed'), text('By')], rows: periods.map((r) => ({ cells: [r.period, r.status, r.changed_at, r.who ?? ''] }) as Row) },
      { title: 'Manual journals, reversals and adjustments', columns: [text('Journal'), { label: 'Date', format: 'date' }, text('Description'), money('Amount'), text('Entered by'), text('Approved by'), text('Segregation')],
        rows: manual.map((r) => ({ cells: [r.number, r.date, r.description, Number(r.amount), r.created ?? '', r.approved ?? '', r.same ? 'Same person' : 'Separate'] }) as Row) },
      ...tb.tables,
      { title: 'Saved reports', columns: [text('Report'), text('Version'), text('Status'), text('Period'), text('SHA-256')], rows: reports.map((r) => ({ cells: [r.kind, String(r.version), r.status, `${r.from} to ${r.to}`, r.sha256.slice(0, 24)] }) as Row) },
      { title: 'Supporting documents', columns: [text('Document'), text('Category'), { label: 'Added', format: 'date' }, text('SHA-256')], rows: docs.map((d) => ({ cells: [d.name, d.category, d.created, d.sha256.slice(0, 24)] }) as Row) },
    ],
    notes: ['Records must be kept for five years (Tax Administration Act, s29) and seven years (Companies Act, s24). Personal information in these records is processed under POPIA for accounting and legal obligations only.'],
  };
};

/** Recomputes every posted journal's hash from its lines and the one before it. */
export async function verifyChain(q: Queryable): Promise<{ ok: boolean; checked: number; brokenAt: string | null; last: string | null }> {
  const rows = await q.query<{ number: string; prev_hash: string; hash: string; computed: string }>(`
    SELECT j.number, j.prev_hash, j.hash,
           encode(sha256(convert_to(concat_ws('|', j.prev_hash, j.seq, j.entity_id, j.date, j.description, j.source, COALESCE(j.source_ref, ''), COALESCE(j.reverses_id::text, ''),
             (SELECT string_agg(concat_ws(':', l.line_no, a.code, l.division, l.debit_minor, l.credit_minor, l.currency, COALESCE(l.txn_minor::text, '')), ';' ORDER BY l.line_no)
                FROM fin_lines l JOIN fin_accounts a ON a.id = l.account_id WHERE l.journal_id = j.id)), 'UTF8')), 'hex') AS computed
      FROM fin_journals j WHERE j.seq IS NOT NULL ORDER BY j.seq`);
  let prev = '';
  for (const r of rows) {
    if (r.prev_hash !== prev || r.hash !== r.computed) return { ok: false, checked: rows.length, brokenAt: r.number, last: null };
    prev = r.hash;
  }
  return { ok: true, checked: rows.length, brokenAt: null, last: prev || null };
}

/* ---------- Planning ---------- */

export interface Assumptions {
  /** Yearly revenue growth by division for years 1 to 5 (0.4 = 40%). */
  revenueGrowth: Partial<Record<Division, number[]>>;
  /** Cost of sales as a share of revenue by division; the last twelve months' actual where not given. */
  costOfSalesShare?: Partial<Record<Division, number>>;
  /** Yearly growth in operating expenses. */
  opexGrowth: number[];
  /** Capital spending each year, in rand cents. */
  capex: number[];
  /** Money raised each year (equity or loans), in rand cents. */
  funding: number[];
  depreciationYears: number;
}

export const STARTING_SCENARIOS: { name: string; kind: 'base' | 'upside' | 'downside'; assumptions: Assumptions }[] = (() => {
  const flat = (g: number[]) => Object.fromEntries(DIVISIONS.filter((d) => d !== 'corporate').map((d) => [d, g]));
  return [
    { name: 'Base case', kind: 'base', assumptions: { revenueGrowth: flat([0.35, 0.3, 0.25, 0.2, 0.15]), opexGrowth: [0.15, 0.12, 0.1, 0.08, 0.08], capex: [0, 0, 0, 0, 0], funding: [0, 0, 0, 0, 0], depreciationYears: 5 } },
    { name: 'Upside', kind: 'upside', assumptions: { revenueGrowth: flat([0.6, 0.45, 0.35, 0.25, 0.2]), opexGrowth: [0.2, 0.15, 0.12, 0.1, 0.1], capex: [0, 0, 0, 0, 0], funding: [0, 0, 0, 0, 0], depreciationYears: 5 } },
    { name: 'Downside', kind: 'downside', assumptions: { revenueGrowth: flat([0.1, 0.08, 0.06, 0.05, 0.05]), opexGrowth: [0.1, 0.08, 0.06, 0.05, 0.05], capex: [0, 0, 0, 0, 0], funding: [0, 0, 0, 0, 0], depreciationYears: 5 } },
  ];
})();

export async function scenarios(q: Queryable) {
  return q.query<{ id: string; name: string; kind: string; assumptions: Assumptions; updated_at: string }>(`SELECT id, name, kind, assumptions, to_char(updated_at, 'YYYY-MM-DD HH24:MI') AS updated_at FROM fin_scenarios ORDER BY CASE kind WHEN 'base' THEN 0 WHEN 'upside' THEN 1 WHEN 'downside' THEN 2 ELSE 3 END, name`);
}

export interface ForecastYear { year: number; revenue: number; byDivision: Record<string, number>; costOfSales: number; grossProfit: number; opex: number; ebitda: number; depreciation: number; tax: number; netProfit: number; capex: number; funding: number; cashFlow: number; closingCash: number }

export async function forecast(q: Queryable, scope: Scope, asAt: string, a: Assumptions) {
  const from = addDays(asAt, -364);
  const b = await book(q, scope, from, asAt);
  const cash = (await position(q, scope, asAt)).cash;
  const base = Object.fromEntries(DIVISIONS.map((d) => [d, pnl(b, d)])) as Record<Division, Pnl>;
  const total = pnl(b);
  let rev = Object.fromEntries(DIVISIONS.map((d) => [d, base[d].netRevenue])) as Record<Division, number>;
  let opex = total.opex - total.otherIncome;
  let closing = cash, assets = 0, loss = 0;
  const years: ForecastYear[] = [];
  for (let y = 0; y < 5; y++) {
    rev = Object.fromEntries(DIVISIONS.map((d) => [d, Math.round(rev[d] * (1 + (a.revenueGrowth[d]?.[y] ?? 0)))])) as Record<Division, number>;
    const revenue = sumOf(Object.values(rev));
    const cos = Math.round(sumOf(DIVISIONS.map((d) => rev[d] * (a.costOfSalesShare?.[d] ?? (base[d].netRevenue ? base[d].costOfSales / base[d].netRevenue : 0)))));
    opex = Math.round(opex * (1 + (a.opexGrowth[y] ?? 0)));
    const ebitda = revenue - cos - opex;
    assets += a.capex[y] ?? 0;
    const depreciation = Math.round(assets / Math.max(1, a.depreciationYears));
    const pbt = ebitda - depreciation;
    const usable = Math.min(loss, Math.max(0, pbt));
    loss = loss - usable + Math.max(0, -pbt);
    const tax = Math.max(0, Math.round((pbt - usable) * scope.entity.cit_rate_bp / 10000));
    const cashFlow = ebitda - tax - (a.capex[y] ?? 0) + (a.funding[y] ?? 0);
    closing += cashFlow;
    years.push({ year: y + 1, revenue, byDivision: { ...rev }, costOfSales: cos, grossProfit: revenue - cos, opex, ebitda, depreciation, tax, netProfit: pbt - tax, capex: a.capex[y] ?? 0, funding: a.funding[y] ?? 0, cashFlow, closingCash: closing });
  }
  return { baseRevenue: total.netRevenue, baseEbitda: total.ebitda, openingCash: cash, years, minCash: Math.min(cash, ...years.map((y) => y.closingCash)) };
}

async function chosenScenario(q: Queryable, id?: string | null) {
  const all = await scenarios(q);
  const s = (id ? all.find((x) => x.id === id) : all.find((x) => x.kind === 'base')) ?? all[0];
  return s ?? { id: '', name: STARTING_SCENARIOS[0]!.name, kind: 'base', assumptions: STARTING_SCENARIOS[0]!.assumptions, updated_at: '' };
}

const forecastReport: Builder = async (q, scope, p) => {
  const s = await chosenScenario(q, p.scenario);
  const f = await forecast(q, scope, p.to, s.assumptions);
  const yr = (label: string, pick: (y: ForecastYear) => number, style?: Row['style']): Row => ({ cells: [label, ...f.years.map(pick)], style });
  const cols = [text('Line item'), ...f.years.map((y) => money(`Year ${y.year}`))];
  return {
    kpis: [{ label: 'Revenue, year 5', value: f.years[4]!.revenue, format: 'money' }, { label: 'EBITDA, year 5', value: f.years[4]!.ebitda, format: 'money' }, { label: 'Lowest cash', value: f.minCash, format: 'money' }],
    tables: [
      { title: `Five-year forecast: ${s.name}`, columns: cols, rows: [
        ...DIVISIONS.filter((d) => f.years.some((y) => y.byDivision[d])).map((d) => yr(DIVISION_LABELS[d], (y) => y.byDivision[d] ?? 0)),
        yr('Revenue', (y) => y.revenue, 'sub'), yr('Cost of sales', (y) => -y.costOfSales), yr('Gross profit', (y) => y.grossProfit, 'sub'), yr('Operating expenses', (y) => -y.opex),
        yr('EBITDA', (y) => y.ebitda, 'total'), yr('Depreciation', (y) => -y.depreciation), yr('Tax', (y) => -y.tax), yr('Net profit', (y) => y.netProfit, 'grand'),
      ] },
      { title: 'Cash', columns: cols, rows: [yr('EBITDA', (y) => y.ebitda), yr('Tax paid', (y) => -y.tax), yr('Capital spending', (y) => -y.capex), yr('Funding raised', (y) => y.funding), yr('Net cash flow', (y) => y.cashFlow, 'sub'), yr('Closing cash', (y) => y.closingCash, 'grand')] },
      { title: 'Assumptions', columns: [text('Assumption'), ...f.years.map((y) => pct(`Year ${y.year}`))], rows: [
        ...Object.entries(s.assumptions.revenueGrowth).map(([d, g]) => ({ cells: [`Revenue growth: ${DIVISION_LABELS[d as Division]}`, ...(g ?? []).slice(0, 5)] }) as Row),
        { cells: ['Operating expense growth', ...s.assumptions.opexGrowth.slice(0, 5)] },
      ] },
    ],
    notes: [`Starts from the last twelve months of actual results to ${dateLabel(p.to)} (net revenue R ${(f.baseRevenue / 100).toLocaleString('en-ZA')}, EBITDA R ${(f.baseEbitda / 100).toLocaleString('en-ZA')}) and cash of R ${(f.openingCash / 100).toLocaleString('en-ZA')}. Cost of sales keeps each division's actual share of revenue unless the scenario sets one.`],
  };
};

const scenarioComparison: Builder = async (q, scope, p) => {
  const all = await scenarios(q);
  const list = all.length ? all : STARTING_SCENARIOS.map((s) => ({ ...s, id: '', updated_at: '' }));
  const results = await Promise.all(list.map(async (s) => ({ s, f: await forecast(q, scope, p.to, s.assumptions) })));
  return {
    kpis: [],
    tables: [{ title: 'Scenarios over five years', columns: [text('Scenario'), money('Revenue, year 1'), money('Revenue, year 5'), money('EBITDA, year 5'), money('Cumulative net profit'), money('Lowest cash'), money('Cash, year 5')],
      rows: results.map(({ s, f }) => ({ cells: [s.name, f.years[0]!.revenue, f.years[4]!.revenue, f.years[4]!.ebitda, sumOf(f.years.map((y) => y.netProfit)), f.minCash, f.years[4]!.closingCash] }) as Row) }],
    notes: all.length ? [] : ['These are the starting scenarios: review and save your own assumptions under Planning.'],
  };
};

const cashProjection: Builder = async (q, scope, p) => {
  const s = await chosenScenario(q, p.scenario);
  const from = addDays(p.to, -364);
  const b = await book(q, scope, from, p.to);
  const x = pnl(b);
  const start = (await position(q, scope, p.to)).cash;
  const months = Array.from({ length: 12 }, (_, i) => addMonths(p.to.slice(0, 7), i + 1));
  const invoices = await q.query<{ kind: string; period: string; n: string }>(`SELECT kind, to_char(due_date, 'YYYY-MM') AS period, sum(net_minor + vat_minor - paid_minor)::text AS n FROM fin_invoices WHERE status = 'approved' AND ($1::uuid IS NULL OR entity_id = $1::uuid) GROUP BY 1, 2`, [scope.entityId]);
  const growth = (d: Division) => Math.pow(1 + (s.assumptions.revenueGrowth[d]?.[0] ?? 0), 1 / 12) - 1;
  const opexG = Math.pow(1 + (s.assumptions.opexGrowth[0] ?? 0), 1 / 12) - 1;
  let cash = start;
  const rows: Row[] = months.map((m, i) => {
    const revenue = Math.round(sumOf(DIVISIONS.map((d) => (pnl(b, d).netRevenue / 12) * Math.pow(1 + growth(d), i + 1))));
    const costs = Math.round(((x.costOfSales + x.opex - x.otherIncome) / 12) * Math.pow(1 + opexG, i + 1));
    const ar = Number(invoices.find((v) => v.kind === 'receivable' && v.period === m)?.n ?? 0), ap = Number(invoices.find((v) => v.kind === 'payable' && v.period === m)?.n ?? 0);
    const capex = Math.round((s.assumptions.capex[0] ?? 0) / 12), funding = i === 0 ? s.assumptions.funding[0] ?? 0 : 0;
    const net = revenue - costs + ar - ap - capex + funding;
    cash += net;
    return { cells: [monthLabel(m), revenue, -costs, ar, -ap, -capex + funding, net, cash] };
  });
  return {
    kpis: [{ label: 'Opening cash', value: start, format: 'money' }, { label: 'Cash in 12 months', value: cash, format: 'money' }],
    tables: [{ title: `Cash flow projection, next 12 months (${s.name})`, columns: [text('Month'), money('Receipts from trading'), money('Running costs'), money('Invoices due in'), money('Bills due out'), money('Capital and funding'), money('Net cash flow'), money('Closing cash')], rows }],
    notes: ['Trading receipts and costs run on from the last twelve months at the scenario\'s first-year rates; invoices and bills are added on their due dates.'],
  };
};

const budgetReport: Builder = async (q, scope, p) => {
  const lines = await budgetLines(q, scope, p.from, p.to);
  const accounts = await loadAccounts(q);
  const months = periodsBetween(p.from, p.to).slice(0, 24);
  const codes = [...new Set(lines.map((l) => l.code))].sort();
  return {
    kpis: [{ label: 'Budgeted revenue', value: sumOf(lines.filter((l) => accounts.get(l.code)!.type === 'revenue').map((l) => Number(l.amount))), format: 'money' }, { label: 'Budgeted costs', value: sumOf(lines.filter((l) => accounts.get(l.code)!.type === 'expense').map((l) => Number(l.amount))), format: 'money' }],
    tables: [{ title: 'Budget by account and month', columns: [text('Account'), ...months.map((m) => money(monthLabel(m))), money('Total')],
      rows: codes.map((c) => { const vs = months.map((m) => sumOf(lines.filter((l) => l.code === c && l.period === m).map((l) => Number(l.amount)))); return { cells: [`${c} ${accounts.get(c)!.name}`, ...vs, sumOf(vs)] } as Row; }) }],
    notes: lines.length ? [] : ['No budget has been set for this period yet.'],
  };
};

/* ---------- Investor report ---------- */

const investorReport: Builder = async (q, scope, p) => {
  const rs = [{ from: p.from, to: p.to, label: 'This period' }, comparative({ from: p.from, to: p.to, label: '' }, p.compare === 'prior_year' ? 'prior_year' : 'prior_period')];
  const ps = await pnls(q, scope, rs);
  const pos = await position(q, scope, p.to);
  const br = await burn(q, scope, p.to, 3);
  const c = await commercial(q, scope, p.from, p.to);
  const div = await divisionalPl(q, scope, p);
  const cap = await capTable(q, scope, p);
  const dep = await capitalDeployment(q, scope, p);
  const growth = ps[1]!.netRevenue ? (ps[0]!.netRevenue - ps[1]!.netRevenue) / Math.abs(ps[1]!.netRevenue) : null;
  const last = c.series.at(-1);
  return {
    kpis: [
      { label: 'Net revenue', value: ps[0]!.netRevenue, format: 'money' }, { label: 'Revenue growth', value: growth, format: 'pct' },
      { label: 'EBITDA', value: ps[0]!.ebitda, format: 'money' }, { label: 'Cash', value: pos.cash, format: 'money' },
      { label: 'Runway', value: br.monthlyBurn ? pos.cash / br.monthlyBurn : null, format: 'months' }, { label: 'ARR', value: last?.arr ?? null, format: 'money' },
      { label: 'Active members', value: last?.active ?? null, format: 'count' }, { label: 'LTV to CAC', value: c.ltv !== null && c.cac ? c.ltv / c.cac : null, format: 'ratio' },
    ],
    tables: [incomeTable(ps, rs, 'Results'), ...div.tables, ...cap.tables, ...dep.tables],
    notes: [
      `Highlights: net revenue ${growth === null ? 'is the first recorded' : `${growth >= 0 ? 'grew' : 'fell'} ${(Math.abs(growth) * 100).toFixed(1)}% on the prior period`}; EBITDA was R ${(ps[0]!.ebitda / 100).toLocaleString('en-ZA')}; cash at the end of the period was R ${(pos.cash / 100).toLocaleString('en-ZA')}.`,
      'Prepared from the general ledger. Figures are unaudited unless this report is marked audited.',
    ],
  };
};

/* ---------- The catalogue ---------- */

export interface ReportDef { kind: string; title: string; category: Category; summary: string; build: Builder; periodic?: boolean }

export const REPORTS: ReportDef[] = [
  { kind: 'income_statement', title: 'Income statement', category: 'statements', summary: 'Profit or loss for the period, with comparatives.', build: incomeStatement },
  { kind: 'balance_sheet', title: 'Balance sheet', category: 'statements', summary: 'Assets, liabilities and equity at the end of the period.', build: balanceSheet },
  { kind: 'cash_flow', title: 'Cash flow statement', category: 'statements', summary: 'Cash from operations, investment and financing (indirect method).', build: cashFlowStatement },
  { kind: 'changes_in_equity', title: 'Statement of changes in equity', category: 'statements', summary: 'Share capital, reserves and retained earnings.', build: changesInEquity },
  { kind: 'notes', title: 'Notes to the financial statements', category: 'statements', summary: 'Accounting policies and supporting notes.', build: notesToStatements },
  { kind: 'divisional_pl', title: 'Divisional profitability', category: 'management', summary: 'Revenue, margin and contribution for each division.', build: divisionalPl },
  { kind: 'revenue_analysis', title: 'Revenue analysis', category: 'management', summary: 'Revenue by account, division and month.', build: (q, s, p) => analysis(q, s, p, 'revenue') },
  { kind: 'expense_analysis', title: 'Expenditure analysis', category: 'management', summary: 'Costs by account, division and month.', build: (q, s, p) => analysis(q, s, p, 'expense') },
  { kind: 'ebitda', title: 'EBITDA', category: 'management', summary: 'The EBITDA bridge, by month and by division.', build: ebitdaReport },
  { kind: 'budget_variance', title: 'Budget variance', category: 'management', summary: 'Actual against budget by account.', build: budgetVariance },
  { kind: 'investor_report', title: 'Investor report', category: 'investor', summary: 'Quarterly or annual: results, KPIs, divisions, cap table and use of funds.', build: investorReport },
  { kind: 'shareholder_equity', title: 'Shareholder equity', category: 'investor', summary: 'Equity movements and shareholdings.', build: shareholderEquity },
  { kind: 'cap_table', title: 'Cap table', category: 'investor', summary: 'Shareholdings, options and fully diluted ownership.', build: capTable },
  { kind: 'capital_deployment', title: 'Capital deployment', category: 'investor', summary: 'How money raised has been used against plan.', build: capitalDeployment },
  { kind: 'forecast', title: 'Five-year forecast', category: 'planning', summary: 'Profit and cash over five years from the chosen scenario.', build: forecastReport },
  { kind: 'budget', title: 'Budget', category: 'planning', summary: 'The budget by account and month.', build: budgetReport },
  { kind: 'cash_projection', title: 'Cash flow projection', category: 'planning', summary: 'The next twelve months of cash.', build: cashProjection },
  { kind: 'scenarios', title: 'Scenario analysis', category: 'planning', summary: 'Base, upside and downside side by side.', build: scenarioComparison },
  { kind: 'general_ledger', title: 'General ledger', category: 'bookkeeping', summary: 'Every posted line, by account, with running balances.', build: generalLedger },
  { kind: 'trial_balance', title: 'Trial balance', category: 'bookkeeping', summary: 'Opening, movements and closing balance of every account.', build: trialBalance },
  { kind: 'chart_of_accounts', title: 'Chart of accounts', category: 'bookkeeping', summary: 'Every account and how it is classified.', build: chartOfAccounts },
  { kind: 'journal_register', title: 'Journal register', category: 'bookkeeping', summary: 'Every journal posted, who entered and approved it.', build: journalRegister },
  { kind: 'receivables', title: 'Accounts receivable', category: 'bookkeeping', summary: 'Open invoices with aging.', build: (q, s, p) => aging(q, s, p, 'receivable') },
  { kind: 'payables', title: 'Accounts payable', category: 'bookkeeping', summary: 'Open bills with aging.', build: (q, s, p) => aging(q, s, p, 'payable') },
  { kind: 'bank_reconciliation', title: 'Bank reconciliations', category: 'bookkeeping', summary: 'Statement against ledger for every bank and gateway account.', build: bankReconciliation },
  { kind: 'vat201', title: 'VAT201 workings', category: 'tax', summary: 'Output and input tax for the VAT period.', build: vat201 },
  { kind: 'corporate_tax', title: 'Corporate income tax', category: 'tax', summary: 'Tax computation, assessed loss and provisional tax.', build: corporateTax },
  { kind: 'payroll', title: 'Payroll and EMP201', category: 'tax', summary: 'PAYE, UIF and SDL due to SARS, month by month.', build: payrollReport },
  { kind: 'audit_file', title: 'Audit documentation', category: 'tax', summary: 'Periods, manual journals, controls, chain check and documents.', build: auditFile },
  { kind: 'cash_position', title: 'Cash position', category: 'treasury', summary: 'Cash by account and month end.', build: cashPosition },
  { kind: 'runway', title: 'Cash runway', category: 'treasury', summary: 'Burn rate and how long cash lasts.', build: runway },
  { kind: 'working_capital', title: 'Working capital', category: 'treasury', summary: 'Current assets and liabilities, ratios and days.', build: workingCapital },
  { kind: 'financing', title: 'Financing', category: 'treasury', summary: 'Borrowings, equity raised and funding rounds.', build: financing },
  { kind: 'subscription_metrics', title: 'Subscription metrics', category: 'commercial', summary: 'Members, churn, MRR and ARR by month.', build: subscriptionMetrics },
  { kind: 'unit_economics', title: 'Unit economics', category: 'commercial', summary: 'CAC, LTV, payback and contribution.', build: unitEconomics },
  { kind: 'division_performance', title: 'Division performance', category: 'commercial', summary: 'Growth, share, margin and activity by division.', build: divisionPerformance },
];

/** Reconciled once every month in the range is closed and every statement line to its end is matched. */
export async function basisOf(q: Queryable, scope: Scope, from: string, to: string): Promise<Basis> {
  const months = periodsBetween(from, to);
  const closed = Number((await q.query<{ n: string }>(`SELECT count(DISTINCT period)::text AS n FROM fin_periods WHERE status IN ('closed', 'locked') AND period = ANY($1::text[]) AND ($2::uuid IS NULL OR entity_id = $2::uuid)`, [months, scope.entityId]))[0]!.n);
  if (closed < months.length) return 'provisional';
  const open = Number((await q.query<{ n: string }>(`SELECT count(*)::text AS n FROM fin_bank_lines l JOIN fin_bank_accounts b ON b.id = l.bank_account_id WHERE l.status = 'unmatched' AND l.date <= $1::date AND ($2::uuid IS NULL OR b.entity_id = $2::uuid)`, [to, scope.entityId]))[0]!.n);
  return open ? 'provisional' : 'reconciled';
}

export function periodLabel(from: string, to: string): string {
  if (from.slice(0, 7) === to.slice(0, 7) && from.endsWith('-01') && to === lastDay(to.slice(0, 7))) return monthLabel(from.slice(0, 7));
  return `${dateLabel(from)} to ${dateLabel(to)}`;
}

export async function buildReport(q: Queryable, scope: Scope, kind: string, p: Params): Promise<Report> {
  const def = REPORTS.find((r) => r.kind === kind);
  if (!def) throw new HttpError(404, 'There is no such report.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.from) || !/^\d{4}-\d{2}-\d{2}$/.test(p.to) || p.from > p.to) throw new HttpError(400, 'Choose a period: a start date on or before the end date.');
  if (daysBetween(p.from, p.to) > 366 * 6) throw new HttpError(400, 'Choose a period of six years or less.');
  const body = await def.build(q, scope, p);
  return { kind, title: def.title, category: def.category, entity: scope.label, from: p.from, to: p.to, periodLabel: periodLabel(p.from, p.to), currency: 'ZAR', basis: await basisOf(q, scope, p.from, p.to), generatedAt: new Date().toISOString(), ...body };
}

export const hashReport = (r: Report) => createHash('sha256').update(JSON.stringify({ ...r, generatedAt: undefined })).digest('hex');

export function fmtMoney(minor: number | null): string {
  if (minor === null) return '';
  const s = (Math.abs(minor) / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return minor < 0 ? `(R ${s})` : `R ${s}`;
}

export { today };
