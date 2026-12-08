'use client';

/**
 * The Founding Operations Team: who the four are (The Operator, The Dealmaker, The Host, The Innovator), the organigram
 * with reporting lines and decision authority, each position's full job description, the team's corporate documents,
 * and QÉRA's briefing for the person looking.
 */
import { useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { OpsHeader, rands, Status, useOpsAccess } from '@/lib/ops';

interface Profile { personaLine: string; purpose: string[]; responsibilities: { area: string; items: string[] }[]; note: string | null; profile: string[]; kpis: { area: string; measure: string }[]; dashboard: string[]; qera: string[]; approvals: string; recruiting: string; remuneration: string | null; principle: string; department: string; coordinatesThrough: string | null }
interface Position { key: string; title: string; department: string; reportsTo: string | null; dottedTo: string | null; monthlyBudget: number; authority: string[]; escalates: string[]; spendLimit: number | null; isLeadership: boolean; persona: string; pathway: string; status: string; holder: string | null; employeeId: string | null; profile: Profile | null }
interface Org { team: { name: string; motto: string; qera: string; philosophy: string; oversight: string; monthlyGrossMinor: number; annualGrossMinor: number }; departments: { key: string; name: string; purpose: string }[]; positions: Position[] }
interface Briefing { greeting: string; sections: { title: string; items: string[] }[]; oversight: string }

export default function OpsTeamPage() {
  const state = useLoad((api) => api.call<Org>('GET', '/ops/organigram'));
  const docs = useLoad((api) => api.call<{ key: string; title: string }[]>('GET', '/ops/documents'));
  const brief = useLoad((api) => api.call<Briefing>('GET', '/ops/qera/briefing'));
  const { api } = useAdmin();
  const [open, setOpen] = useState<Position | null>(null);
  return (
    <Loaded state={state}>{(org) => {
      const dept = (k: string) => org.departments.find((d) => d.key === k)?.name ?? k;
      const team = org.positions.filter((p) => !p.isLeadership);
      const exec = org.positions.find((p) => p.key === 'executive_management');
      const brand = org.positions.find((p) => p.key === 'brand_creative');
      const by = (k: string) => org.positions.find((p) => p.key === k)!;
      return (
        <>
          <OpsHeader kick="Quintara" title={org.team.name} lede={`${org.team.motto}. ${org.team.philosophy}`} />
          <div className="ops-personas">
            {team.map((p) => (
              <button type="button" key={p.key} className="ops-persona" onClick={() => setOpen(p)}>
                <span className="ops-kick">{p.persona}</span>
                <b>{p.title}</b>
                <small>{p.profile?.personaLine}</small>
                <span className="row"><Status value={p.holder ? 'filled' : p.status} />{p.holder ? <span className="muted small">{p.holder}</span> : null}</span>
                <span className="muted small">Pathway: {p.pathway}</span>
              </button>
            ))}
          </div>
          <div className="ops-qera"><Icon name="spark" /><span><b>QÉRA · Your Chief of Staff.</b> {org.team.qera}</span></div>

          <div className="grid g21">
            <section className="card" aria-labelledby="org-h">
              <div className="card-h"><h3 id="org-h">Organigram</h3><a className="btn ghost sm" href={api.url('/ops/documents/organigram')}><Icon name="download" />PDF</a></div>
              <div className="ops-org">
                <div className="ops-org-row">{exec ? <OrgBox p={exec} dept={dept} onOpen={setOpen} tone="exec" /> : null}{brand ? <OrgBox p={brand} dept={dept} onOpen={setOpen} tone="lead" /> : null}</div>
                <div className="ops-org-row three">{['head_partnerships', 'head_operations', 'technology_manager'].map((k) => <OrgBox key={k} p={by(k)} dept={dept} onOpen={setOpen} tone="lead" />)}</div>
                <div className="ops-org-row"><OrgBox p={by('membership_experiences_manager')} dept={dept} onOpen={setOpen} tone="team" /></div>
              </div>
              <p className="muted small">{org.team.oversight} Dotted lines: day-to-day coordination through the Head of Operations & Administration.</p>
            </section>
            <section className="card" aria-labelledby="brief-h">
              <div className="card-h"><h3 id="brief-h">QÉRA briefing</h3></div>
              <Loaded state={brief}>{(b) => (
                <>
                  <p><b>{b.greeting}</b></p>
                  {b.sections.length ? b.sections.map((s) => <div key={s.title} className="ops-brief"><p className="ops-kick">{s.title}</p><ul>{s.items.map((i) => <li key={i}>{i}</li>)}</ul></div>) : <p className="muted">Nothing for your role today.</p>}
                  <p className="muted small">{b.oversight}</p>
                </>
              )}</Loaded>
            </section>
          </div>

          <div className="grid g2">
            <section className="card">
              <div className="card-h"><h3>Corporate documents</h3><span className="tag plain">Quintara documents, PDF</span></div>
              <Loaded state={docs}>{(list) => <div className="rows">{list.map((d) => <a key={d.key} href={api.url(`/ops/documents/${d.key}`)}><Icon name="doc" /><span>{d.title}</span></a>)}</div>}</Loaded>
            </section>
            <section className="card">
              <div className="card-h"><h3>Payroll budget</h3></div>
              <div className="grid g2 kpis">
                <div className="kpi"><span className="lb"><Icon name="card" />Monthly gross</span><span className="v fin-v">{rands(org.team.monthlyGrossMinor)}</span><span className="d">Four positions at R20,000</span></div>
                <div className="kpi"><span className="lb"><Icon name="chart" />Annual gross</span><span className="v fin-v">{rands(org.team.annualGrossMinor)}</span><span className="d">Before employer UIF and SDL</span></div>
              </div>
              <p className="muted small">PAYE, UIF and SDL are worked out on each payslip; employer cost and the budget against actual are under Payroll.</p>
            </section>
          </div>
          {open ? <PositionDrawer p={open} dept={dept} onClose={() => setOpen(null)} /> : null}
        </>
      );
    }}</Loaded>
  );
}

function OrgBox({ p, dept, onOpen, tone }: { p: Position; dept: (k: string) => string; onOpen: (p: Position) => void; tone: 'exec' | 'lead' | 'team' }) {
  return (
    <button type="button" className={`ops-box ${tone}`} onClick={() => onOpen(p)}>
      {p.persona ? <span className="ops-kick">{p.persona}</span> : null}
      <b>{p.title}</b>
      <small>{dept(p.department)}</small>
      <small>{p.holder ?? (p.isLeadership ? 'Existing leadership' : p.status === 'recruiting' ? 'Recruiting' : 'Vacant')}</small>
    </button>
  );
}

function PositionDrawer({ p, dept, onClose }: { p: Position; dept: (k: string) => string; onClose: () => void }) {
  const { api } = useAdmin();
  const access = useOpsAccess();
  const pr = p.profile;
  const { run, pending, error } = useRun();
  const people = useLoad((a) => (access.hr ? a.call<{ id: string; fullName: string; title: string }[]>('GET', '/hr/employees?status=current') : Promise.resolve([])), [access.hr]);
  return (
    <Drawer kicker={p.persona || dept(p.department)} title={p.title} wide onClose={onClose} footer={!p.isLeadership ? <><a className="btn ghost" href={api.url(`/ops/documents/job-${p.key}`)}><Icon name="download" />Job description and ToR</a><span className="sp" /><button type="button" className="btn" onClick={onClose}>Close</button></> : undefined}>
      <div style={{ display: 'grid', gap: 16 }}>
        <p className="row"><Status value={p.holder ? 'filled' : p.status} />{p.holder ? <b>{p.holder}</b> : null}{p.monthlyBudget ? <span className="tag plain">{rands(p.monthlyBudget)} a month gross</span> : null}{p.pathway ? <span className="tag gold">Pathway: {p.pathway}</span> : null}</p>
        {pr ? (
          <>
            {pr.purpose.map((x) => <p key={x}>{x}</p>)}
            {pr.remuneration ? <p className="muted small"><b>Commission.</b> {pr.remuneration}</p> : null}
            {pr.responsibilities.map((r) => <div key={r.area}><p className="ops-kick">{r.area}</p><ul>{r.items.map((i) => <li key={i}>{i}</li>)}</ul></div>)}
            {pr.note ? <p className="muted"><i>{pr.note}</i></p> : null}
            <div><p className="ops-kick">Key performance indicators</p><div className="tblw"><table><tbody>{pr.kpis.map((k) => <tr key={k.area}><th scope="row">{k.area}</th><td>{k.measure}</td></tr>)}</tbody></table></div></div>
            <div className="f2">
              <div><p className="ops-kick">Dashboard</p><ul>{pr.dashboard.map((i) => <li key={i}>{i}</li>)}</ul></div>
              <div><p className="ops-kick">QÉRA assists with</p><ul>{pr.qera.map((i) => <li key={i}>{i}</li>)}</ul></div>
            </div>
            <p className="muted small">{pr.approvals}</p>
          </>
        ) : null}
        <div className="f2">
          <div><p className="ops-kick">Decides</p><ul>{p.authority.map((i) => <li key={i}>{i}</li>)}</ul>{p.spendLimit ? <p className="muted small">Single commitment limit {rands(p.spendLimit)}</p> : null}</div>
          <div><p className="ops-kick">Escalates</p><ul>{p.escalates.map((i) => <li key={i}>{i}</li>)}</ul></div>
        </div>
        {pr ? <><div><p className="ops-kick">Ideal candidate</p><ul>{pr.profile.map((i) => <li key={i}>{i}</li>)}</ul><p className="muted small">{pr.recruiting}</p></div><p className="ops-principle">{pr.principle}</p></> : null}
        {access.hr && !p.isLeadership ? (
          <form className="row" onSubmit={(ev) => { ev.preventDefault(); const v = String(new FormData(ev.currentTarget).get('employee') ?? ''); void run(() => api.call('PATCH', `/ops/positions/${p.key}`, v === 'recruiting' ? { status: 'recruiting' } : { employeeId: v || null }), onClose); }}>
            <label style={{ flex: 1 }}>Holder<select name="employee" defaultValue={p.employeeId ?? (p.status === 'recruiting' ? 'recruiting' : '')}>
              <option value="">Vacant</option><option value="recruiting">Recruiting</option>
              {(people.data ?? []).map((e) => <option key={e.id} value={e.id}>{e.fullName}: {e.title}</option>)}
            </select></label>
            <button className="btn sm" disabled={pending}>Save</button>
            {error ? <p className="error" role="alert">{error}</p> : null}
          </form>
        ) : null}
      </div>
    </Drawer>
  );
}
