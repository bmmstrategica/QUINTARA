'use client';

/**
 * The Innovator's dashboard (Technology & Product Manager): application health, AI and payment performance,
 * incidents, security and support tickets, releases (tested, approved by executive management, then deployed), the
 * product roadmap with hours saved, and technology vendors and spend.
 */
import { moneyText } from '@quintara/domain';
import { useState } from 'react';
import { DraftEditor } from '@/components/ops-draft';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { cents, Empty, formObject, label, OpsHeader, rands, Status, useOpsAccess } from '@/lib/ops';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const SYSTEMS = ['web', 'ios', 'android', 'admin', 'api', 'database', 'qera', 'payments', 'partner_portal', 'maison', 'email', 'other'];

export default function TechnologyPage() {
  const state = useLoad((api) => api.call<Row>('GET', '/ops/technology'));
  const access = useOpsAccess();
  const [edit, setEdit] = useState<null | { kind: 'incident' | 'release' | 'roadmap' | 'vendor'; row?: Row }>(null);
  return (
    <Loaded state={state}>{(d) => (
      <>
        <OpsHeader kick="The Innovator" title="Technology, product and innovation" lede="Technology should never be a limitation to Quintara's ambitions; it should be the foundation that enables its growth, innovation and competitive advantage."
          actions={access.techManage ? <><button type="button" className="btn ghost sm" onClick={() => setEdit({ kind: 'incident' })}><Icon name="bell" />Log an incident</button><button type="button" className="btn gold sm" onClick={() => setEdit({ kind: 'release' })}><Icon name="plus" />New release</button></> : null} />
        <div className="grid g4 kpis">
          <div className="kpi"><span className="lb"><Icon name="check" />Platform</span><span className="v">{d.health.api === 'ok' ? 'Healthy' : 'Check'}</span><span className="d">Database {d.health.databaseMs} ms · email {d.email.failed ?? 0} failed, {d.email.pending ?? 0} queued</span></div>
          <div className="kpi"><span className="lb"><Icon name="spark" />QÉRA, 30 days</span><span className="v">{d.ai.calls ?? 0}</span><span className="d">calls · {d.ai.failed ?? 0} failed · {d.ai.avgLatency ?? 0} ms · US${Number(d.ai.costUsd ?? 0).toFixed(2)}</span></div>
          <div className="kpi"><span className="lb"><Icon name="card" />Payments, 30 days</span><span className="v">{d.payments.successRate === null ? '–' : `${d.payments.successRate}%`}</span><span className="d">{d.payments.paid ?? 0} paid · {d.payments.failed ?? 0} failed · {d.payments.stuck ?? 0} stuck</span></div>
          <div className="kpi"><span className="lb"><Icon name="shield" />Security</span><span className="v">{d.support.openSecurity ?? 0}</span><span className="d">open security items · {(d.security.staff ?? 0) - (d.security.withTwoFactor ?? 0)} staff without two-factor</span></div>
        </div>

        <div className="grid g2">
          <section className="card">
            <div className="card-h"><h3>Incidents and support tickets</h3><span className="tag plain">{d.support.openTickets ?? 0} tickets · resolved in {Number(d.resolution.hours ?? 0).toFixed(1)} h on average</span></div>
            {d.incidents.length ? <div className="rows">{(d.incidents as Row[]).map((i) => <a key={i.id} href="#" onClick={(e) => { e.preventDefault(); setEdit({ kind: 'incident', row: i }); }}><Status value={i.severity} /><span style={{ flex: 1 }}>{i.title}<small className="muted"> · {label(i.kind)} · {label(i.system)} · {i.opened}</small></span><Status value={i.status} /></a>)}</div> : <Empty>Nothing open.</Empty>}
          </section>
          <section className="card">
            <div className="card-h"><h3>Releases</h3><span className="tag plain">Tested · approved · deployed</span></div>
            {d.releases.length ? <div className="rows">{(d.releases as Row[]).map((r) => <a key={r.id} href="#" onClick={(e) => { e.preventDefault(); setEdit({ kind: 'release', row: r }); }}><Icon name="spark" /><span style={{ flex: 1 }}>{r.title}{r.version ? ` ${r.version}` : ''}<small className="muted"> · {label(r.risk)}{r.approvedBy ? ` · approved by ${r.approvedBy}` : ''}</small></span><Status value={r.status} /></a>)}</div> : <Empty>No releases recorded.</Empty>}
          </section>
        </div>

        <div className="grid g21">
          <section className="card">
            <div className="card-h"><h3>Product roadmap</h3><span className="tag plain">{d.hoursSaved} hours saved a month</span>{access.techManage ? <button type="button" className="btn ghost sm" onClick={() => setEdit({ kind: 'roadmap' })}><Icon name="plus" />Add</button> : null}</div>
            {d.roadmap.length ? <div className="tblw"><table><thead><tr><th>Quarter</th><th>Item</th><th>Area</th><th>Status</th></tr></thead><tbody>{(d.roadmap as Row[]).map((r) => <tr key={r.id} onClick={() => setEdit({ kind: 'roadmap', row: r })} style={{ cursor: 'pointer' }}><td>{r.quarter}</td><td>{r.title}{r.impact ? <small className="muted"> · {r.impact}</small> : null}</td><td>{label(r.area)}</td><td><Status value={r.status} /></td></tr>)}</tbody></table></div> : <Empty>The roadmap is empty.</Empty>}
          </section>
          <section className="card">
            <div className="card-h"><h3>Vendors and spend</h3><span className="tag plain">{rands(d.spend.monthlyZar)} a month</span>{access.techManage ? <button type="button" className="btn ghost sm" onClick={() => setEdit({ kind: 'vendor' })}><Icon name="plus" />Add</button> : null}</div>
            <div className="rows">{(d.vendors as Row[]).map((v) => <a key={v.id} href="#" onClick={(e) => { e.preventDefault(); setEdit({ kind: 'vendor', row: v }); }}><Icon name="building" /><span style={{ flex: 1 }}>{v.name}<small className="muted"> · {label(v.category)}{v.renewsOn ? ` · renews ${v.renewsOn}` : ''}</small></span><span className="tag plain">{v.monthlyCost ? moneyText(v.monthlyCost, v.currency) : '–'}</span></a>)}</div>
          </section>
        </div>
        {edit ? <TechDrawer edit={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); state.reload(); }} /> : null}
      </>
    )}</Loaded>
  );
}

function TechDrawer({ edit, onClose, onDone }: { edit: { kind: 'incident' | 'release' | 'roadmap' | 'vendor'; row?: Row }; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const access = useOpsAccess();
  const { run, pending, error } = useRun();
  const [draft, setDraft] = useState<Row | null>(null);
  const r = edit.row ?? {};
  const id = r.id as string | undefined;
  const k = edit.kind;
  const path = { incident: '/ops/incidents', release: '/ops/releases', roadmap: '/ops/roadmap', vendor: '/ops/vendors' }[k];
  const save = (f: Record<string, string>, form: HTMLFormElement) => {
    const checks = (n: string) => [...form.querySelectorAll<HTMLInputElement>(`input[name="${n}"]:checked`)].map((i) => i.value);
    const body = k === 'incident' ? { kind: f.kind, title: f.title, detail: f.detail, system: f.system, severity: f.severity, ...(id ? { status: f.status, rootCause: f.rootCause, resolution: f.resolution } : {}) }
      : k === 'release' ? { title: f.title, version: f.version, notes: f.notes, risk: f.risk, systems: checks('systems'), testsPassed: f.testsPassed === 'on', rollbackPlan: f.rollbackPlan, plannedFor: f.plannedFor || null }
        : k === 'roadmap' ? { title: f.title, area: f.area, quarter: f.quarter, status: f.status, impact: f.impact, hoursSavedMonth: Number(f.hoursSavedMonth || 0) }
          : { name: f.name, category: f.category, monthlyCostMinor: cents(f.monthlyCost) ?? 0, currency: f.currency || 'ZAR', renewsOn: f.renewsOn || null, accountOwner: f.accountOwner, status: f.status, notes: f.notes };
    return api.call(id ? 'PATCH' : 'POST', `${path}${id ? `/${id}` : ''}`, body);
  };
  const move = (action: string) => run(() => api.call('POST', `/ops/releases/${id}/move`, { action }), onDone);
  const editable = k === 'release' ? !id || ['draft', 'awaiting_approval'].includes(r.status) : true;
  return (
    <Drawer kicker="Technology" title={id ? r.title ?? r.name : `New ${k}`} wide onClose={onClose}
      footer={<>
        {k === 'release' && id ? <>
          {r.status === 'draft' && access.techManage ? <button type="button" className="btn ghost" disabled={pending} onClick={() => void move('submit')}>Ask for approval</button> : null}
          {r.status === 'awaiting_approval' && access.approve ? <><button type="button" className="btn ghost" disabled={pending} onClick={() => void move('return')}>Return</button><button type="button" className="btn gold" disabled={pending} onClick={() => void move('approve')}>Approve the release</button></> : null}
          {r.status === 'approved' && access.techManage ? <button type="button" className="btn gold" disabled={pending} onClick={() => void move('deployed')}>Mark deployed</button> : null}
          {r.status === 'deployed' && access.techManage ? <button type="button" className="btn ghost" disabled={pending} onClick={() => void move('rolled_back')}>Rolled back</button> : null}
        </> : null}
        <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Close</button>{access.techManage && editable ? <button className="btn" form="tech" disabled={pending}>Save</button> : null}</>}>
      <form id="tech" style={{ display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); void run(() => save(formObject(e.currentTarget), e.currentTarget), onDone); }}>
        {k === 'vendor' ? <label>Vendor<input name="name" required defaultValue={r.name ?? ''} /></label> : <label>Title<input name="title" required minLength={3} defaultValue={r.title ?? ''} /></label>}
        {k === 'incident' ? (
          <>
            <div className="f2">
              <label>Kind<select name="kind" defaultValue={r.kind ?? 'incident'}>{['incident', 'security', 'support', 'vulnerability'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
              <label>System<select name="system" defaultValue={r.system ?? 'web'}>{SYSTEMS.map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
              <label>Severity<select name="severity" defaultValue={r.severity ?? 'medium'}>{['low', 'medium', 'high', 'critical'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
              {id ? <label>Status<select name="status" defaultValue={r.status}>{['open', 'investigating', 'mitigated', 'resolved', 'closed'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label> : null}
            </div>
            <label>What happened<textarea name="detail" rows={3} defaultValue={r.detail ?? ''} /></label>
            {id ? <><label>Root cause<textarea name="rootCause" rows={2} defaultValue={r.root_cause ?? ''} /></label><label>Resolution<textarea name="resolution" rows={2} defaultValue={r.resolution ?? ''} /></label></> : null}
          </>
        ) : k === 'release' ? (
          <>
            <div className="f2">
              <label>Version<input name="version" defaultValue={r.version ?? ''} /></label>
              <label>Risk<select name="risk" defaultValue={r.risk ?? 'standard'}>{['standard', 'database', 'payments', 'security'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
              <label>Planned for<input name="plannedFor" type="datetime-local" defaultValue={r.plannedFor ? String(r.plannedFor).replace(' ', 'T') : ''} /></label>
            </div>
            <fieldset className="chips"><legend className="muted small">Systems</legend>{SYSTEMS.map((v) => <label key={v} className="check small"><input type="checkbox" name="systems" value={v} defaultChecked={(r.systems ?? []).includes(v)} />{label(v)}</label>)}</fieldset>
            <label>Release notes<textarea name="notes" rows={4} defaultValue={r.notes ?? ''} /></label>
            <label>Rollback plan<textarea name="rollbackPlan" rows={2} defaultValue={r.rollback_plan ?? ''} placeholder="Needed for database, payments and security releases" /></label>
            <label className="check"><input type="checkbox" name="testsPassed" defaultChecked={Boolean(r.testsPassed)} />The tests have passed</label>
            {id ? <p className="row"><Status value={r.status} />{r.requestedBy ? <small className="muted">Requested by {r.requestedBy}</small> : null}</p> : null}
          </>
        ) : k === 'roadmap' ? (
          <div className="f2">
            <label>Quarter<input name="quarter" required pattern="\d{4}-Q[1-4]" placeholder="2027-Q1" defaultValue={r.quarter ?? ''} /></label>
            <label>Area<select name="area" defaultValue={r.area ?? 'product'}>{['product', 'qera', 'payments', 'infrastructure', 'security', 'experiences', 'maison', 'internal'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
            <label>Status<select name="status" defaultValue={r.status ?? 'planned'}>{['idea', 'planned', 'in_progress', 'shipped', 'dropped'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
            <label>Hours saved a month<input name="hoursSavedMonth" type="number" min={0} step="0.5" defaultValue={r.hoursSaved ?? 0} /></label>
            <label style={{ gridColumn: '1 / -1' }}>Impact<input name="impact" defaultValue={r.impact ?? ''} /></label>
          </div>
        ) : (
          <>
            <div className="f2">
              <label>Category<select name="category" defaultValue={r.category ?? 'software'}>{['hosting', 'database', 'ai', 'payments', 'email', 'analytics', 'app_store', 'contractor', 'security', 'software', 'other'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
              <label>Status<select name="status" defaultValue={r.status ?? 'active'}>{['evaluating', 'active', 'ending', 'ended'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
              <label>Monthly cost<input name="monthlyCost" inputMode="decimal" defaultValue={r.monthlyCost ? r.monthlyCost / 100 : ''} /></label>
              <label>Currency<input name="currency" maxLength={3} defaultValue={r.currency ?? 'ZAR'} /></label>
              <label>Renews on<input name="renewsOn" type="date" defaultValue={r.renewsOn ?? ''} /></label>
              <label>Account owner<input name="accountOwner" defaultValue={r.accountOwner ?? 'Quintara'} /></label>
            </div>
            <label>Notes<input name="notes" defaultValue={r.notes ?? ''} /></label>
          </>
        )}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
      {id && (k === 'incident' || k === 'release') && access.techManage ? (
        <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
          <button type="button" className="btn ghost sm" style={{ width: 'fit-content' }} disabled={pending} onClick={() => void run(async () => setDraft(await api.call<Row>('POST', '/ops/qera/drafts', { kind: k === 'incident' ? 'incident_summary' : 'release_notes', ref: `${k}:${id}` })))}><Icon name="spark" />QÉRA {k === 'incident' ? 'incident summary' : 'release notes'}</button>
          {draft ? <DraftEditor draft={draft} onChange={setDraft} /> : null}
        </div>
      ) : null}
    </Drawer>
  );
}
