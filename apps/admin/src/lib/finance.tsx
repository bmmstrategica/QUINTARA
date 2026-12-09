'use client';

/**
 * Shared pieces of the Finance Centre: the shapes the API returns, amounts in rand, the period picker, the
 * centre's own tabs, and the status of a set of figures (provisional, reconciled, approved, audited).
 */
import { shown, symbolOf } from './currency';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { staffCan } from '@quintara/domain';
import { Icon } from '@/components/shell';
import type { IconName } from '@/components/shell';
import { useAdmin } from '@/lib/admin';

export type Basis = 'provisional' | 'reconciled' | 'approved' | 'audited';
export type Format = 'text' | 'money' | 'pct' | 'count' | 'ratio' | 'months' | 'date';
export interface Column { label: string; format: Format }
export type Cell = string | number | null;
export interface Row { cells: Cell[]; style?: 'head' | 'sub' | 'total' | 'grand' | 'muted'; indent?: number }
export interface Table { title?: string; columns: Column[]; rows: Row[]; note?: string }
export interface Kpi { label: string; value: number | null; format: Format; note?: string }
export interface Report { kind: string; title: string; category: string; entity: string; from: string; to: string; periodLabel: string; basis: Basis; generatedAt: string; kpis: Kpi[]; tables: Table[]; notes: string[]; id?: string; status?: string; version?: number; sha256?: string }
export interface Account { id: string; code: string; name: string; type: string; subtype: string; division: string | null; cash_flow: string | null; is_active: boolean; is_system: boolean; tax_deductible: boolean }
export interface Entity { id: string; code: string; name: string; legal_name: string | null; registration_no: string | null; tax_no: string | null; vat_no: string | null; vat_registered: boolean; vat_rate_bp: number; cit_rate_bp: number; functional_currency: string; framework: string; year_end_month: number }
export interface Settings { entities: Entity[]; accounts: Account[]; banks: { id: string; entityId: string; name: string; institution: string | null; mask: string | null; currency: string; kind: string; glCode: string; active: boolean }[]; rates: { currency: string; date: string; rate: number; source: string | null }[]; markets: { id: string; name: string; currency: string; entityId: string | null }[]; divisions: { key: string; label: string }[] }

export const DIVISIONS: [string, string][] = [['membership', 'Memberships'], ['experiences', 'Experiences'], ['boutique', 'Maison Quintara'], ['qera', 'QÉRA'], ['concierge', 'Concierge'], ['partnerships', 'Partnerships'], ['corporate', 'Corporate']];
export const divisionLabel = (key: string) => DIVISIONS.find(([k]) => k === key)?.[1] ?? key;

/* ---------- Amounts ---------- */

/** R 12 345.67, negatives in brackets as accountants write them. */
export function rand(minor: number | null | undefined, decimals = 2): string {
  if (minor === null || minor === undefined) return '–';
  const d = shown(minor), sym = `${d.approx ? '≈ ' : ''}${symbolOf(d.currency)}`;
  const s = (Math.abs(d.minor) / 100).toLocaleString('en-ZA', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return d.minor < 0 ? `(${sym} ${s})` : `${sym} ${s}`;
}
/** R 1.2m, R 640k: for figures at a glance. */
export function compact(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return '–';
  const d = shown(minor), R = `${d.approx ? '≈ ' : ''}${symbolOf(d.currency)}`;
  const v = Math.abs(d.minor) / 100, sign = d.minor < 0 ? '-' : '';
  if (v >= 1_000_000) return `${sign}${R} ${(v / 1_000_000).toFixed(v >= 10_000_000 ? 1 : 2).replace(/\.?0+$/, '')}m`;
  if (v >= 10_000) return `${sign}${R} ${Math.round(v / 1000)}k`;
  return `${sign}${R} ${v.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`;
}
export const pct = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? '–' : `${(v * 100).toFixed(digits)}%`);
export function show(value: Cell, format: Format): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string') return value;
  switch (format) {
    case 'money': { const d = shown(value), s = `${d.approx ? `≈ ${symbolOf(d.currency)} ` : ''}${(Math.abs(d.minor) / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; return d.minor < 0 ? `(${s})` : s; }
    case 'pct': return pct(value);
    case 'count': return Math.round(value).toLocaleString('en-ZA');
    case 'ratio': return value.toFixed(2);
    case 'months': return `${value.toFixed(1)} months`;
    default: return String(value);
  }
}
export const kpiValue = (k: Kpi) => (k.value === null ? (k.note ?? '–') : k.format === 'money' ? rand(k.value, 0) : show(k.value, k.format));
/** Rand typed by a person ("12 500,50" or "12500.50") in cents. */
export function toCents(text: string): number | null {
  const t = text.trim().replace(/[R\s ]/g, '');
  if (!t) return null;
  const n = Number(/,\d{1,2}$/.test(t) && !t.includes('.') ? t.replace(',', '.') : t.replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
export const centsText = (minor: number) => (minor / 100).toFixed(2);

/* ---------- Status ---------- */

const BASIS: Record<string, [string, string]> = {
  provisional: ['Provisional', 'warn'], reconciled: ['Reconciled', 'gold'], approved: ['Approved', 'ok'], audited: ['Audited', 'ok'], superseded: ['Superseded', ''],
  draft: ['Draft', ''], submitted: ['Awaiting approval', 'warn'], posted: ['Posted', 'ok'], rejected: ['Returned', 'bad'], open: ['Open', ''], closed: ['Closed', 'gold'], locked: ['Locked', 'ok'],
  unmatched: ['To match', 'warn'], matched: ['Matched', 'ok'], excluded: ['Excluded', ''], paid: ['Paid', 'ok'], void: ['Void', ''],
};
export function Status({ value }: { value: string }) {
  const [label, tone] = BASIS[value] ?? [value, ''];
  return <span className={`tag ${tone}`}>{label}</span>;
}

/* ---------- Who may do what ---------- */

export function useFinanceAccess() {
  const { session } = useAdmin();
  return useMemo(() => ({
    view: staffCan(session.roles, 'admin.finance.view'), post: staffCan(session.roles, 'admin.finance.post'), approve: staffCan(session.roles, 'admin.finance.approve'),
    audit: staffCan(session.roles, 'admin.finance.audit'), investor: staffCan(session.roles, 'admin.finance.investor'),
  }), [session.roles]);
}

/* ---------- Periods ---------- */

const iso = (d: Date) => d.toISOString().slice(0, 10);
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const monthEnd = (y: number, m: number) => iso(new Date(Date.UTC(y, m + 1, 0)));
export type Preset = 'mtd' | 'last_month' | 'qtd' | 'last_quarter' | 'ytd' | 'last_year' | 'ttm' | 'custom';
export const PRESETS: [Preset, string][] = [['mtd', 'This month'], ['last_month', 'Last month'], ['qtd', 'This quarter'], ['last_quarter', 'Last quarter'], ['ytd', 'Financial year to date'], ['last_year', 'Last financial year'], ['ttm', 'Last 12 months'], ['custom', 'Custom']];

/** The dates of a preset period. The financial year starts the month after `yearEndMonth` (February, as most South African companies). */
export function presetRange(p: Preset, yearEndMonth = 2): { from: string; to: string } {
  const t = todayIso();
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)) - 1;
  const fyStartMonth = yearEndMonth % 12; // 0-based month after the year end
  const fyYear = m >= fyStartMonth ? y : y - 1;
  switch (p) {
    case 'mtd': return { from: `${t.slice(0, 7)}-01`, to: t };
    case 'last_month': { const d = new Date(Date.UTC(y, m - 1, 1)); return { from: iso(d), to: monthEnd(d.getUTCFullYear(), d.getUTCMonth()) }; }
    case 'qtd': { const q = Math.floor(m / 3) * 3; return { from: iso(new Date(Date.UTC(y, q, 1))), to: t }; }
    case 'last_quarter': { const q = Math.floor(m / 3) * 3 - 3; const d = new Date(Date.UTC(y, q, 1)); return { from: iso(d), to: monthEnd(d.getUTCFullYear(), d.getUTCMonth() + 2) }; }
    case 'ytd': return { from: iso(new Date(Date.UTC(fyYear, fyStartMonth, 1))), to: t };
    case 'last_year': return { from: iso(new Date(Date.UTC(fyYear - 1, fyStartMonth, 1))), to: iso(new Date(Date.UTC(fyYear, fyStartMonth, 0))) };
    case 'ttm': return { from: iso(new Date(Date.UTC(y, m - 11, 1))), to: t };
    default: return { from: `${t.slice(0, 7)}-01`, to: t };
  }
}

export function usePeriod(initial: Preset = 'ytd') {
  const [preset, setPreset] = useState<Preset>(initial);
  const [custom, setCustom] = useState(() => presetRange('mtd'));
  const range = preset === 'custom' ? custom : presetRange(preset);
  return { preset, setPreset, range, custom, setCustom };
}

export function PeriodPicker({ period, label = 'Period' }: { period: ReturnType<typeof usePeriod>; label?: string }) {
  return (
    <div className="row fin-period">
      <label>{label}<select value={period.preset} onChange={(e) => period.setPreset(e.target.value as Preset)}>{PRESETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {period.preset === 'custom' ? (
        <>
          <label>From<input type="date" value={period.custom.from} max={period.custom.to} onChange={(e) => period.setCustom({ ...period.custom, from: e.target.value })} /></label>
          <label>To<input type="date" value={period.custom.to} min={period.custom.from} onChange={(e) => period.setCustom({ ...period.custom, to: e.target.value })} /></label>
        </>
      ) : <span className="muted small fin-dates">{period.range.from} to {period.range.to}</span>}
    </div>
  );
}

/* ---------- The centre's tabs ---------- */

const TABS: [href: string, label: string, icon: IconName, need: 'view' | 'investor'][] = [
  ['/finance', 'Dashboard', 'chart', 'view'], ['/finance/reports', 'Reports', 'doc', 'investor'], ['/finance/ledger', 'Ledger', 'list', 'view'], ['/finance/banking', 'Banking', 'card', 'view'],
  ['/finance/payables', 'Invoices, bills and payroll', 'brief', 'view'], ['/finance/planning', 'Planning', 'act', 'view'], ['/finance/valuation', 'Valuation', 'trend', 'investor'], ['/finance/governance', 'Governance', 'shield', 'view'],
];

export function FinanceHeader({ title, lede, actions }: { title: string; lede: string; actions?: ReactNode }) {
  const pathname = usePathname();
  const access = useFinanceAccess();
  const tabs = TABS.filter(([, , , need]) => (need === 'view' ? access.view : access.view || access.investor));
  return (
    <>
      <div className="fin-head">
        <div><p className="kick">Finance &amp; Financial Intelligence</p><h1>{title}</h1><p className="lede">{lede}</p></div>
        {actions ? <div className="row">{actions}</div> : null}
      </div>
      {tabs.length > 1 ? (
        <nav className="fin-tabs" aria-label="Finance Centre">
          {tabs.map(([href, label, icon]) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}><Icon name={icon} />{label}</Link>)}
        </nav>
      ) : null}
    </>
  );
}

/* ---------- A report's tables, as the exports draw them ---------- */

export function ReportTables({ report }: { report: Report }) {
  return (
    <>
      {report.kpis.length ? (
        <div className="fin-kpis">{report.kpis.map((k) => <div key={k.label} className="fin-kpi"><span>{k.label}</span><b>{kpiValue(k)}</b>{k.note && k.value !== null ? <small>{k.note}</small> : null}</div>)}</div>
      ) : null}
      {report.tables.map((t, i) => (
        <section key={`${t.title}-${i}`} className="fin-table">
          {t.title ? <h3>{t.title}</h3> : null}
          <div className="tblw" tabIndex={0}>
            <table>
              <thead><tr>{t.columns.map((c, j) => <th key={j} className={j > 0 && c.format !== 'text' ? 'num' : ''} scope="col">{c.label}</th>)}</tr></thead>
              <tbody>{t.rows.length ? t.rows.map((r, j) => (
                <tr key={j} className={r.style ? `r-${r.style}` : undefined}>
                  {r.cells.map((v, k) => {
                    const f = t.columns[k]?.format ?? 'text';
                    const num = k > 0 && f !== 'text' && typeof v !== 'string';
                    return <td key={k} className={`${num ? 'num' : ''}${num && typeof v === 'number' && v < 0 && f === 'money' ? ' neg' : ''}`} style={k === 0 && r.indent ? { paddingLeft: 18 + r.indent * 18 } : undefined}>{show(v, f)}</td>;
                  })}
                </tr>
              )) : <tr><td colSpan={t.columns.length} className="muted">Nothing for this period.</td></tr>}</tbody>
            </table>
          </div>
          {t.note ? <p className="muted small">{t.note}</p> : null}
        </section>
      ))}
      {report.notes.length ? <div className="fin-notes">{report.notes.map((n, i) => <p key={i}>{n}</p>)}</div> : null}
    </>
  );
}

/** A file to download from the API with the staff cookie: a plain link, so the browser saves it. */
export function Download({ href, children, className = 'btn ghost sm' }: { href: string; children: ReactNode; className?: string }) {
  return <a className={className} href={href} download><Icon name="download" />{children}</a>;
}
