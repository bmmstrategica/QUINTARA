'use client';

/**
 * Partnership Network: the executive dashboard. Registered organisations, applications, conversion, processing time,
 * pipeline by stage, money by category and city, renewals and what needs attention. Estimated pipeline value, contracted
 * value and realised revenue are shown apart and never added together. Exports to PDF, Excel and CSV.
 */
import { useState } from 'react';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad } from '@/lib/admin';
import { Empty, rands } from '@/lib/ops';
import { ApplicationDrawer, OrgLoader, PnHeader, Score, stageTone } from '@/lib/partnerships';
import type { Row } from '@/lib/partnerships';

const yearStart = () => `${new Date().getFullYear()}-01-01`;
const today = () => new Date().toISOString().slice(0, 10);

export default function PartnershipsDashboard() {
  const { api } = useAdmin();
  const [from, setFrom] = useState(yearStart());
  const [to, setTo] = useState(today());
  const [category, setCategory] = useState('');
  const qs = `from=${from}&to=${to}${category ? `&category=${category}` : ''}`;
  const state = useLoad((a) => a.call<Row>('GET', `/partnerships/analytics?${qs}`), [qs]);
  const cats = useLoad((a) => a.call<Row>('GET', '/partnerships/settings'), []);
  const [app, setApp] = useState<string | null>(null);
  const [org, setOrg] = useState<Row | null>(null);
  return (
    <>
      <PnHeader title="Partnerships dashboard" lede="Extraordinary Partnerships. Shared Ambition. Every proposal, from first contact to an active partnership, with what it is worth: estimated, contracted and received."
        actions={<>{(['pdf', 'xlsx', 'csv'] as const).map((f) => <a key={f} className="btn ghost sm" href={api.url(`/partnerships/report.${f}?${qs}`)}><Icon name="download" />{f === 'xlsx' ? 'Excel' : f.toUpperCase()}</a>)}</>} />
      <form className="filter-row" onSubmit={(e) => e.preventDefault()}>
        <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label>Category<select value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{((cats.data?.categories ?? []) as Row[]).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
      </form>
      <Loaded state={state}>{(d) => {
        const k = d.kpis;
        const maxStage = Math.max(1, ...(d.stages as Row[]).map((s) => s.count));
        const maxCat = Math.max(1, ...(d.byCategory as Row[]).map((c) => Math.max(c.pipelineMinor, c.realisedMinor)));
        const maxMonth = Math.max(1, ...(d.monthly as Row[]).map((m) => m.submitted));
        return (
          <>
            <div className="grid g4 kpis">
              <div className="kpi"><span className="lb"><Icon name="building" />Registered organisations</span><span className="v">{k.registeredTotal}</span><span className="d">{k.registeredInPeriod} in the period</span></div>
              <div className="kpi"><span className="lb"><Icon name="inbox" />New applications</span><span className="v">{k.newApplications}</span><span className="d">{k.underAssessment} under assessment now</span></div>
              <div className="kpi"><span className="lb"><Icon name="check" />Approved</span><span className="v">{k.approved}</span><span className="d">{k.active} active · conversion {k.conversionRate === null ? '–' : `${Math.round(k.conversionRate * 100)}%`}</span></div>
              <div className="kpi"><span className="lb"><Icon name="cal" />Average processing</span><span className="v">{k.avgProcessingDays === null ? '–' : `${k.avgProcessingDays}d`}</span><span className="d">submission to decision · QÉRA average {k.avgQeraScore ?? '–'}</span></div>
            </div>
            <div className="grid g3 kpis">
              <div className="kpi pn-money est"><span className="lb"><Icon name="chart" />Estimated pipeline</span><span className="v fin-v">{rands(k.estimatedPipelineMinor)}</span><span className="d">weighted {rands(k.weightedPipelineMinor)} · an estimate, not committed</span></div>
              <div className="kpi pn-money con"><span className="lb"><Icon name="doc" />Contracted value</span><span className="v fin-v">{rands(k.contractedMinor)}</span><span className="d">signed and active agreements</span></div>
              <div className="kpi pn-money real"><span className="lb"><Icon name="trend" />Realised revenue</span><span className="v fin-v">{rands(k.realisedRevenueMinor)}</span><span className="d">received in the period · {rands(k.invoicedOutstandingMinor)} invoiced · {rands(k.settledToPartnersMinor)} settled to partners</span></div>
            </div>

            <div className="grid g2">
              <section className="card">
                <div className="card-h"><h3>Pipeline by stage</h3></div>
                <div className="pn-bars">{(d.stages as Row[]).sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage)).map((s) => <div key={s.stage} className="pn-barrow"><span>{s.label}</span><div className="pn-bar"><span className={stageTone(s.stage)} style={{ width: `${(s.count / maxStage) * 100}%` }} /></div><b>{s.count}</b><small className="muted">{rands(s.valueMinor)}</small></div>)}{!(d.stages as Row[]).length ? <Empty>No applications yet.</Empty> : null}</div>
              </section>
              <section className="card">
                <div className="card-h"><h3>Applications by month</h3><span className="tag plain"><i className="pn-key sub" />submitted <i className="pn-key ok" />approved</span></div>
                <div className="pn-cols" role="img" aria-label="Applications submitted and approved by month">{(d.monthly as Row[]).map((m) => <div key={m.month} title={`${m.month}: ${m.submitted} submitted, ${m.approved} approved`}><div className="pn-colpair"><span className="sub" style={{ height: `${(m.submitted / maxMonth) * 100}%` }} /><span className="ok" style={{ height: `${(m.approved / maxMonth) * 100}%` }} /></div><small>{m.month.slice(5)}</small></div>)}</div>
              </section>
            </div>

            <section className="card">
              <div className="card-h"><h3>By category</h3><span className="tag plain"><i className="pn-key sub" />estimated pipeline <i className="pn-key ok" />realised revenue</span></div>
              <div className="pn-bars">{(d.byCategory as Row[]).map((c) => <div key={c.key} className="pn-barrow wide"><span>{c.name}<small className="muted"> · {c.applications} open</small></span><div><div className="pn-bar thin"><span className="sub" style={{ width: `${(c.pipelineMinor / maxCat) * 100}%` }} /></div><div className="pn-bar thin"><span className="ok" style={{ width: `${(c.realisedMinor / maxCat) * 100}%` }} /></div></div><small className="muted">{rands(c.pipelineMinor)} · {rands(c.realisedMinor)}</small></div>)}</div>
            </section>

            <div className="grid g3">
              <section className="card">
                <div className="card-h"><h3>Needs attention</h3></div>
                {(d.attention as Row[]).length ? <div className="rows">{(d.attention as Row[]).map((a) => <a key={a.id} href="#" onClick={(e) => { e.preventDefault(); setApp(a.id); }}><Score value={a.qeraScore} /><span>{a.orgName}<small className="muted"> · {a.number} · {a.stageLabel}{a.stage === 'submitted' ? ' · new' : a.stage === 'management_approval' ? ' · awaiting decision' : ' · no movement for 14 days'}</small></span></a>)}</div> : <Empty>Nothing waiting.</Empty>}
              </section>
              <section className="card">
                <div className="card-h"><h3>Renewals</h3></div>
                {(d.renewals as Row[]).length ? <div className="rows">{(d.renewals as Row[]).map((r) => <a key={r.id} href="#" onClick={(e) => { e.preventDefault(); setOrg({ id: r.orgId, name: r.orgName, status: 'approved' }); }}><Icon name="refresh" /><span>{r.orgName}<small className={r.due ? 'neg' : 'muted'}> · ends {r.endsOn} ({r.daysLeft} days){r.autoRenew ? ' · auto-renews' : ''}</small></span></a>)}</div> : <Empty>No agreements end soon.</Empty>}
              </section>
              <section className="card">
                <div className="card-h"><h3>Geography</h3></div>
                {(d.geography as Row[]).length ? <div className="tblw"><table><thead><tr><th>Where</th><th className="num">Applications</th><th className="num">Active</th></tr></thead><tbody>{(d.geography as Row[]).map((g) => <tr key={`${g.country}${g.city}`}><td>{g.city || '—'}<small className="muted"> {g.country}</small></td><td className="num">{g.applications}</td><td className="num">{g.active}</td></tr>)}</tbody></table></div> : <Empty>No applications yet.</Empty>}
              </section>
            </div>

            <section className="card">
              <div className="card-h"><h3>Partner performance</h3></div>
              {(d.topPartners as Row[]).length ? <div className="tblw"><table><thead><tr><th>Partner</th><th>City</th><th className="num">Realised</th><th className="num">Member bookings</th><th className="num">Redemptions</th></tr></thead><tbody>{(d.topPartners as Row[]).map((t) => <tr key={t.id} className="click" onClick={() => setOrg({ id: t.id, name: t.name, status: 'approved' })}><td>{t.name}</td><td>{t.city}</td><td className="num">{rands(t.realisedMinor)}</td><td className="num">{t.bookings}</td><td className="num">{t.redemptions}</td></tr>)}</tbody></table></div> : <Empty>No active partners yet.</Empty>}
            </section>
          </>
        );
      }}</Loaded>
      {app ? <ApplicationDrawer id={app} onClose={() => setApp(null)} onChanged={state.reload} openOrg={(id) => { setApp(null); setOrg({ id, name: 'Organisation', status: '' }); }} /> : null}
      {org ? <OrgLoader id={org.id} onClose={() => setOrg(null)} onChanged={state.reload} openApp={(id) => { setOrg(null); setApp(id); }} /> : null}
    </>
  );
}
const ORDER = ['submitted', 'under_review', 'due_diligence', 'discovery_meeting', 'negotiation', 'management_approval', 'contracting', 'active', 'renewal', 'closed', 'rejected', 'withdrawn'];

