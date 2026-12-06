'use client';

/**
 * The financial dashboard: revenue, profitability, EBITDA, cash, burn and runway, subscription figures and unit
 * economics, month by month and division by division. Every figure is read from the general ledger (kept up to date
 * from payments, refunds, QÉRA's costs, bank lines and journals) and from the membership records; none is typed in.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon } from '@/components/shell';
import type { IconName } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { compact, FinanceHeader, pct, rand, Status, useFinanceAccess } from '@/lib/finance';

interface Dashboard {
  asAt: string; entity: string; basis: string; yearStart: string;
  kpis: Record<'revenueMtd' | 'revenueLastMonth' | 'revenueYtd' | 'revenueTtm' | 'ebitdaMtd' | 'ebitdaYtd' | 'ebitdaTtm' | 'netProfitYtd' | 'opexMtd' | 'opexYtd' | 'cash' | 'burn' | 'mrr' | 'arr' | 'activeMembers' | 'deferredRevenue' | 'receivables' | 'payables' | 'workingCapital', number>
    & Record<'growthMoM' | 'growthYoY' | 'grossMargin' | 'runwayMonths' | 'cac' | 'ltv' | 'ltvToCac', number | null>;
  monthly: { period: string; revenue: number; costs: number; ebitda: number; cash: number }[];
  divisions: { division: string; label: string; revenueTtm: number; revenueMtd: number; growth: number | null; grossMargin: number | null; contribution: number }[];
  attention: { approvals: number; unmatched: number; draftInvoices: number; overdueReceivables: number; overduePayables: number; periodsToClose: number; held: { ref: string; reason: string }[] };
}

const month = (p: string) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-ZA', { month: 'short', timeZone: 'UTC' });

function Kpi({ icon, label, value, children, href }: { icon: IconName; label: string; value: ReactNode; children?: ReactNode; href: string }) {
  return <Link className="kpi" href={href}><span className="lb"><Icon name={icon} />{label}</span><span className="v fin-v">{value}</span>{children}</Link>;
}
function Delta({ value, label }: { value: number | null; label: string }) {
  if (value === null) return <span className="d">{label}</span>;
  return <span className="d"><b className={value < 0 ? 'dn' : ''}>{value > 0 ? '+' : ''}{(value * 100).toFixed(1)}%</b> {label}</span>;
}

export default function FinanceDashboardPage() {
  const access = useFinanceAccess();
  const state = useLoad((api) => (access.view ? api.finance<Dashboard>('GET', '/dashboard') : Promise.reject(Object.assign(new Error('forbidden'), { code: 'forbidden' }))), [access.view]);
  if (!access.view && access.investor) {
    return (
      <>
        <FinanceHeader title="Finance Centre" lede="Investor reporting." />
        <p className="note">Your access is to approved investor reports. <Link href="/finance/reports">Open the reports</Link>.</p>
      </>
    );
  }
  return <Loaded state={state}>{(d) => <Dash d={d} reload={state.reload} />}</Loaded>;
}

function Dash({ d, reload }: { d: Dashboard; reload: () => void }) {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const sync = useRun();
  const k = d.kpis;
  const top = Math.max(1, ...d.monthly.flatMap((m) => [m.revenue, m.costs]));
  const cashTop = Math.max(1, ...d.monthly.map((m) => Math.abs(m.cash)));
  const cashMin = Math.min(0, ...d.monthly.map((m) => m.cash));
  const span = cashTop - cashMin || 1;
  const points = d.monthly.map((m, i) => `${(i / Math.max(1, d.monthly.length - 1)) * 100},${100 - ((m.cash - cashMin) / span) * 100}`).join(' ');
  const totalTtm = d.divisions.reduce((s, x) => s + Math.max(0, x.revenueTtm), 0);
  const a = d.attention;
  const items: { href: string; icon: IconName; title: string; detail: string; bad?: boolean }[] = [
    ...(a.approvals ? [{ href: '/finance/ledger?status=submitted', icon: 'check' as IconName, title: `${a.approvals} journal${a.approvals === 1 ? '' : 's'} awaiting approval`, detail: 'Entered by the accountant, waiting for a second person' }] : []),
    ...(a.unmatched ? [{ href: '/finance/banking', icon: 'card' as IconName, title: `${a.unmatched} bank line${a.unmatched === 1 ? '' : 's'} to reconcile`, detail: 'Match or categorise them so the books agree with the bank' }] : []),
    ...(a.overdueReceivables ? [{ href: '/finance/payables', icon: 'inbox' as IconName, title: `${a.overdueReceivables} invoice${a.overdueReceivables === 1 ? '' : 's'} overdue`, detail: 'Money owed to Quintara past its due date', bad: true }] : []),
    ...(a.overduePayables ? [{ href: '/finance/payables', icon: 'brief' as IconName, title: `${a.overduePayables} bill${a.overduePayables === 1 ? '' : 's'} overdue`, detail: 'Suppliers past their due date', bad: true }] : []),
    ...(a.periodsToClose ? [{ href: '/finance/governance', icon: 'lock' as IconName, title: `${a.periodsToClose} past month${a.periodsToClose === 1 ? '' : 's'} still open`, detail: 'Close each month once it is reconciled' }] : []),
    ...a.held.slice(0, 3).map((h) => ({ href: '/finance/governance', icon: 'info' as IconName, title: 'Waiting to post', detail: h.reason, bad: true })),
  ];
  return (
    <>
      <FinanceHeader title="Finance Centre" lede={`${d.entity}. Figures to ${d.asAt}, from the general ledger, in rand.`}
        actions={<>
          <Status value={d.basis} />
          {access.post ? <button className="btn ghost sm" disabled={sync.pending} onClick={() => void sync.run(() => api.finance('POST', '/sync'), reload)}><Icon name="refresh" />{sync.pending ? 'Bringing up to date' : 'Bring up to date'}</button> : null}
          <Link className="btn gold sm" href="/finance/reports"><Icon name="doc" />Reports</Link>
        </>} />
      {sync.error ? <p className="error" role="alert">{sync.error}</p> : null}

      <div className="grid g4 kpis">
        <Kpi href="/finance/reports?kind=income_statement" icon="trend" label="Revenue, this month" value={compact(k.revenueMtd)}><Delta value={k.growthMoM} label="on last month" /></Kpi>
        <Kpi href="/finance/reports?kind=ebitda" icon="chart" label="EBITDA, year to date" value={compact(k.ebitdaYtd)}><span className="d">Net profit {compact(k.netProfitYtd)}</span></Kpi>
        <Kpi href="/finance/reports?kind=cash_position" icon="card" label="Cash" value={compact(k.cash)}><span className="d">{k.burn ? `Burn ${compact(k.burn)} a month` : 'Not burning cash'}</span></Kpi>
        <Kpi href="/finance/reports?kind=runway" icon="act" label="Runway" value={k.runwayMonths === null ? '∞' : `${k.runwayMonths.toFixed(1)} mo`}><span className="d">{k.runwayMonths === null ? 'Cash generative over 3 months' : 'At the last 3 months’ burn'}</span></Kpi>
      </div>

      <div className="grid g21">
        <section className="card" aria-labelledby="fin-rev">
          <div className="card-h"><h3 id="fin-rev">Revenue and costs by month</h3><span className="tag plain">Last 12 months</span></div>
          <div className="fin-bars" role="img" aria-label={`Revenue and costs by month: ${d.monthly.map((m) => `${month(m.period)} revenue ${rand(m.revenue, 0)}, costs ${rand(m.costs, 0)}`).join('; ')}`}>
            {d.monthly.map((m) => (
              <div key={m.period} className="fb" title={`${month(m.period)}: revenue ${rand(m.revenue, 0)}, costs ${rand(m.costs, 0)}, EBITDA ${rand(m.ebitda, 0)}`}>
                <div className="pair"><i className="rev" style={{ height: `${Math.max(1, (Math.max(0, m.revenue) / top) * 100)}%` }} /><i className="cost" style={{ height: `${Math.max(1, (Math.max(0, m.costs) / top) * 100)}%` }} /></div>
                <small>{month(m.period)}</small>
              </div>
            ))}
          </div>
          <p className="fin-legend"><span><i className="rev" />Net revenue</span><span><i className="cost" />Cost of sales and operating costs</span><span>Twelve months: revenue {compact(k.revenueTtm)}, EBITDA {compact(k.ebitdaTtm)}{k.growthYoY !== null ? `, ${k.growthYoY >= 0 ? '+' : ''}${(k.growthYoY * 100).toFixed(1)}% on the year before` : ''}</span></p>
        </section>
        <section className="card" aria-labelledby="fin-att">
          <div className="card-h"><h3 id="fin-att">Needs attention</h3></div>
          {items.length ? (
            <div className="att">{items.map((x, i) => (
              <Link key={i} href={x.href}><span className={`ai${x.bad ? ' bad' : ''}`}><Icon name={x.icon} /></span><span><b>{x.title}</b><small>{x.detail}</small></span><Icon name="arrow" /></Link>
            ))}</div>
          ) : <p className="empty">The books are up to date.</p>}
        </section>
      </div>

      <div className="grid g3">
        <section className="card">
          <div className="card-h"><h3>Subscriptions</h3></div>
          <div className="fin-mini">
            <div><b>{compact(k.mrr)}</b><span>MRR</span></div><div><b>{compact(k.arr)}</b><span>ARR</span></div>
            <div><b>{k.activeMembers.toLocaleString('en-ZA')}</b><span>Active members</span></div><div><b>{compact(k.deferredRevenue)}</b><span>Paid in advance</span></div>
          </div>
        </section>
        <section className="card">
          <div className="card-h"><h3>Unit economics</h3></div>
          <div className="fin-mini">
            <div><b>{k.cac === null ? '–' : compact(k.cac)}</b><span>CAC</span></div><div><b>{k.ltv === null ? '–' : compact(k.ltv)}</b><span>LTV</span></div>
            <div><b>{k.ltvToCac === null ? '–' : `${k.ltvToCac.toFixed(1)}×`}</b><span>LTV to CAC</span></div><div><b>{pct(k.grossMargin)}</b><span>Gross margin</span></div>
          </div>
        </section>
        <section className="card">
          <div className="card-h"><h3>Cash</h3><span className="tag plain">12 months</span></div>
          <svg className="fin-line" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Cash at each month end: ${d.monthly.map((m) => `${month(m.period)} ${rand(m.cash, 0)}`).join(', ')}`}>
            <polyline points={points} fill="none" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="fin-mini two"><div><b>{compact(k.workingCapital)}</b><span>Working capital</span></div><div><b>{compact(k.opexMtd)}</b><span>Operating costs, this month</span></div></div>
        </section>
      </div>

      <section className="card" aria-labelledby="fin-div">
        <div className="card-h"><h3 id="fin-div">By division</h3><span className="tag plain">Last 12 months</span><Link className="btn ghost sm" href="/finance/reports?kind=divisional_pl">Divisional profitability</Link></div>
        <div className="tblw" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Division</th><th className="num" scope="col">Revenue, 12 months</th><th scope="col">Share</th><th className="num" scope="col">This month</th><th className="num" scope="col">Growth</th><th className="num" scope="col">Gross margin</th><th className="num" scope="col">Contribution</th></tr></thead>
            <tbody>{d.divisions.map((x) => (
              <tr key={x.division}>
                <td>{x.label}</td><td className="num">{rand(x.revenueTtm, 0)}</td>
                <td><span className="cap fin-share"><i style={{ width: `${totalTtm ? Math.max(0, (x.revenueTtm / totalTtm) * 100) : 0}%` }} /></span></td>
                <td className="num">{rand(x.revenueMtd, 0)}</td><td className="num">{pct(x.growth)}</td><td className="num">{pct(x.grossMargin)}</td><td className={`num${x.contribution < 0 ? ' neg' : ''}`}>{rand(x.contribution, 0)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      <p className="foot-note">Revenue is recognised as Quintara delivers (memberships over their term, experiences on the day). {d.basis === 'provisional' ? 'This month is provisional until it is reconciled and closed.' : ''}</p>
    </>
  );
}
