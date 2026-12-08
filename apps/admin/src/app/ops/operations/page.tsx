'use client';

/**
 * The Operator's dashboard (Head of Operations & Administration): financial performance, departmental activity,
 * people, procurement, Maison Quintara inventory, Experiences' finances, corporate documentation, risks, strategic
 * milestones, procedures, and everything waiting on an executive decision.
 */
import { useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Go, Empty, formObject, label, OpsHeader, rands, Status, useOpsAccess } from '@/lib/ops';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Dash { month: string; revenue: Row[]; bills: Row; departments: Row[]; people: Row; inventory: Row & { low: Row[] }; experiences: Row[]; documents: Row[]; contracts: Row; risks: Row[]; milestones: Row[]; payroll: Row | null;
  approvals: { payroll: Row[]; releases: Row[]; commissionPlans: Row[]; agreements: Row[]; experienceBudgets: Row[] }; payrollBudget: { monthlyGross: number; annualGross: number } }

const HORIZON: Record<string, string> = { year_1: 'Year 1', year_2: 'Year 2', year_3: 'Year 3', year_4: 'Year 4', year_5: 'Year 5' };

export default function OperatorPage() {
  const state = useLoad((api) => api.call<Dash>('GET', '/ops/operations'));
  const procedures = useLoad((api) => api.call<Row[]>('GET', '/ops/procedures'));
  const access = useOpsAccess();
  const { api } = useAdmin();
  const act = useRun();
  const [edit, setEdit] = useState<null | { kind: 'risk' | 'milestone' | 'procedure'; row?: Row }>(null);
  const [report, setReport] = useState<Row | null>(null);
  const reload = () => { state.reload(); procedures.reload(); };
  return (
    <Loaded state={state}>{(d) => {
      const revenue = d.revenue.reduce((s, r) => s + Number(r.amount), 0);
      const waiting = d.approvals.payroll.length + d.approvals.releases.length + d.approvals.commissionPlans.length + d.approvals.agreements.length + d.approvals.experienceBudgets.length;
      return (
        <>
          <OpsHeader kick="The Operator" title="Operations" lede="Every division at a glance: money in and out, people, procurement, Maison Quintara, Experiences, documents, risks and the milestones of the five-year plan."
            actions={<button type="button" className="btn gold sm" disabled={act.pending} onClick={() => void act.run(async () => setReport(await api.call<Row>('POST', '/ops/qera/drafts', { kind: 'management_report' })))}><Icon name="spark" />QÉRA management report</button>} />
          {act.error ? <p className="error" role="alert">{act.error}</p> : null}
          <div className="grid g4 kpis">
            <Go perms={['admin.finance.view']} className="kpi" href="/finance"><span className="lb"><Icon name="trend" />Revenue this month</span><span className="v fin-v">{rands(revenue)}</span><span className="d">{d.revenue.map((r) => `${label(r.purpose)} ${rands(r.amount)}`).join(' · ') || 'Nothing received yet'}</span></Go>
            <Go perms={['admin.finance.view']} className="kpi" href="/finance/payables"><span className="lb"><Icon name="brief" />Procurement</span><span className="v">{d.bills.awaitingApproval ?? 0}</span><span className="d">bills awaiting approval · {d.bills.dueSoon ?? 0} due in 14 days · {rands(d.bills.approvedUnpaid)} approved unpaid</span></Go>
            <Go perms={['admin.payroll.prepare', 'admin.payroll.authorise']} className="kpi" href="/ops/payroll"><span className="lb"><Icon name="card" />Payroll</span><span className="v fin-v">{rands(d.payroll?.employerCost ?? 0)}</span><span className="d">{d.payroll ? `${d.payroll.period}: ${label(d.payroll.status)}` : 'Not yet prepared'} · budget {rands(d.payrollBudget.monthlyGross)} gross</span></Go>
            <div className="kpi"><span className="lb"><Icon name="check" />Waiting on executive approval</span><span className="v">{waiting}</span><span className="d">Payroll, releases, budgets, commission and agreements</span></div>
          </div>

          <div className="grid g21">
            <section className="card">
              <div className="card-h"><h3>Departments</h3><Go perms={['admin.hr.view', 'admin.hr.manage']} className="btn ghost sm" href="/hr/performance">Tasks and KPIs</Go></div>
              <div className="tblw"><table><thead><tr><th>Department</th><th className="num">People</th><th className="num">Open tasks</th><th className="num">Overdue</th></tr></thead>
                <tbody>{d.departments.map((x) => <tr key={x.key}><td>{x.name}</td><td className="num">{x.headcount}</td><td className="num">{x.openTasks}</td><td className={`num${x.overdue ? ' neg' : ''}`}>{x.overdue}</td></tr>)}</tbody></table></div>
              <p className="muted small">{d.people.current ?? 0} people · {d.people.onboarding ?? 0} onboarding · {d.people.onLeave ?? 0} on leave · {d.people.pendingLeave ?? 0} leave request(s) pending</p>
            </section>
            <section className="card">
              <div className="card-h"><h3>Approvals</h3></div>
              {waiting ? (
                <div className="rows">
                  {d.approvals.payroll.map((x) => <Go perms={['admin.payroll.prepare', 'admin.payroll.authorise']} key={x.id} href="/ops/payroll"><Icon name="card" /><span>Payroll {x.title}</span></Go>)}
                  {d.approvals.experienceBudgets.map((x) => <Go perms={['admin.events.plan', 'admin.ops.approve']} key={x.id} href={`/ops/experiences?open=${x.id}`}><Icon name="cal" /><span>Budget: {x.title}</span></Go>)}
                  {d.approvals.agreements.map((x) => <Go perms={['admin.commercial.manage', 'admin.ops.approve']} key={x.id} href={`/ops/commercial?open=${x.id}`}><Icon name="brief" /><span>Agreement: {x.title}</span></Go>)}
                  {d.approvals.commissionPlans.map((x) => <Go perms={['admin.commercial.manage', 'admin.ops.approve']} key={x.id} href="/ops/commercial"><Icon name="chart" /><span>{x.title}</span></Go>)}
                  {d.approvals.releases.map((x) => <Go perms={['admin.tech.manage', 'admin.ops.approve']} key={x.id} href="/ops/technology"><Icon name="spark" /><span>Release: {x.title}</span></Go>)}
                </div>
              ) : <Empty>Nothing waiting.</Empty>}
            </section>
          </div>

          <div className="grid g2">
            <section className="card">
              <div className="card-h"><h3>Quintara Experiences: governance</h3><Go perms={['admin.events.plan', 'admin.ops.approve']} className="btn ghost sm" href="/ops/experiences">Plans</Go></div>
              {d.experiences.length ? <div className="tblw"><table><thead><tr><th>Experience</th><th>Stage</th><th className="num">Budget</th><th className="num">Committed</th><th className="num">Tickets</th></tr></thead>
                <tbody>{d.experiences.map((x) => <tr key={x.id}><td><Go perms={['admin.events.plan', 'admin.ops.approve']} href={`/ops/experiences?open=${x.id}`}>{x.title}</Go><small className="muted"> {x.date}</small></td><td><Status value={x.stage} />{x.budget > 0 && !x.budgetApproved ? <span className="tag warn">Budget to approve</span> : null}</td>
                  <td className="num">{rands(x.budget)}</td><td className={`num${x.committed > x.budget && x.budget ? ' neg' : ''}`}>{rands(x.committed)}</td><td className="num">{rands(x.ticketRevenue)}</td></tr>)}</tbody></table></div> : <Empty>No experiences in the window.</Empty>}
            </section>
            <section className="card">
              <div className="card-h"><h3>Maison Quintara</h3><Go perms={['admin.boutique.manage']} className="btn ghost sm" href="/orders">Orders</Go></div>
              <p className="row"><span className="tag plain">{rands(d.inventory.salesThisMonth)} sales this month</span><span className="tag gold">{d.inventory.toDispatch ?? 0} to dispatch</span><span className="tag plain">{d.inventory.inTransit ?? 0} in transit</span></p>
              {d.inventory.low.length ? <div className="rows">{d.inventory.low.map((p) => <Go perms={['admin.boutique.manage']} key={p.id} href="/boutique"><Icon name="bag" /><span>{p.title}</span><span className={`tag ${p.stock ? 'warn' : 'bad'}`}>{p.stock} in stock</span></Go>)}</div> : <Empty>Stock is healthy.</Empty>}
            </section>
          </div>

          <div className="grid g2">
            <section className="card">
              <div className="card-h"><h3>Risk register</h3>{access.operator ? <button type="button" className="btn ghost sm" onClick={() => setEdit({ kind: 'risk' })}><Icon name="plus" />Add a risk</button> : null}</div>
              {d.risks.length ? <div className="tblw"><table><thead><tr><th>Risk</th><th className="num">Score</th><th>Status</th></tr></thead>
                <tbody>{d.risks.map((r) => <tr key={r.id} onClick={() => setEdit({ kind: 'risk', row: r })} style={{ cursor: 'pointer' }}><td><b>{r.title}</b><small className="muted"> {label(r.category)}{r.mitigation ? ` · ${r.mitigation}` : ''}</small></td>
                  <td className={`num${r.score >= 15 ? ' neg' : ''}`}>{r.score}</td><td><Status value={r.status} /></td></tr>)}</tbody></table></div> : <Empty>No open risks recorded.</Empty>}
            </section>
            <section className="card">
              <div className="card-h"><h3>Strategic milestones</h3>{access.operator ? <button type="button" className="btn ghost sm" onClick={() => setEdit({ kind: 'milestone' })}><Icon name="plus" />Add</button> : null}</div>
              <div className="rows">{d.milestones.map((m) => <a key={m.id} href="#" onClick={(e) => { e.preventDefault(); setEdit({ kind: 'milestone', row: m }); }}><span className="tag plain">{HORIZON[m.horizon]}</span><span style={{ flex: 1 }}>{m.title}{m.dueOn ? <small className="muted"> · {m.dueOn}</small> : null}</span><Status value={m.status} /></a>)}</div>
            </section>
          </div>

          <div className="grid g2">
            <section className="card">
              <div className="card-h"><h3>Corporate documentation</h3><Go perms={['admin.dataroom.view', 'admin.dataroom.manage']} className="btn ghost sm" href="/data-room">Data room</Go></div>
              <p className="row"><span className="tag plain">{d.contracts.drafting ?? 0} contracts in drafting</span><span className="tag warn">{d.contracts.awaitingSignature ?? 0} awaiting signature</span></p>
              {d.documents.length ? <div className="rows">{d.documents.map((x) => <Go perms={['admin.dataroom.view', 'admin.dataroom.manage']} key={x.id} href="/data-room"><Icon name="doc" /><span>{x.title}</span><span className="tag warn">Expires {x.expiry}</span></Go>)}</div> : <Empty>Nothing expires in the next 60 days.</Empty>}
            </section>
            <section className="card">
              <div className="card-h"><h3>Standard operating procedures</h3>{access.operator ? <button type="button" className="btn ghost sm" onClick={() => setEdit({ kind: 'procedure' })}><Icon name="plus" />Write one</button> : null}</div>
              <Loaded state={procedures}>{(list) => list.length ? <div className="rows">{list.map((p) => <a key={p.id} href="#" onClick={(e) => { e.preventDefault(); setEdit({ kind: 'procedure', row: p }); }}><Icon name="list" /><span style={{ flex: 1 }}>{p.title}<small className="muted"> · {p.departmentName} · v{p.version}</small></span><Status value={p.status} /></a>)}</div> : <Empty>No procedures yet.</Empty>}</Loaded>
            </section>
          </div>
          {edit ? <EditDrawer edit={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} /> : null}
          {report ? <Drawer kicker="QÉRA · Draft for you to review" title={report.title} wide onClose={() => setReport(null)}><pre className="ops-draft">{report.body}</pre><p className="muted small">A draft from the records: check it, add your commentary, and share it with executive management. It is saved in My workspace.</p></Drawer> : null}
        </>
      );
    }}</Loaded>
  );
}

function EditDrawer({ edit, onClose, onDone }: { edit: { kind: 'risk' | 'milestone' | 'procedure'; row?: Row }; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const access = useOpsAccess();
  const { run, pending, error } = useRun();
  const r = edit.row ?? {};
  const id = r.id as string | undefined;
  const title = edit.kind === 'risk' ? 'Risk' : edit.kind === 'milestone' ? 'Milestone' : 'Procedure';
  const save = (f: HTMLFormElement) => {
    const o = formObject(f);
    if (edit.kind === 'risk') return api.call(id ? 'PATCH' : 'POST', `/ops/risks${id ? `/${id}` : ''}`, { title: o.title, category: o.category, likelihood: Number(o.likelihood), impact: Number(o.impact), mitigation: o.mitigation, ownerPosition: o.ownerPosition || null, status: o.status, reviewOn: o.reviewOn || null });
    if (edit.kind === 'milestone') return api.call(id ? 'PATCH' : 'POST', `/ops/milestones${id ? `/${id}` : ''}`, { title: o.title, horizon: o.horizon, department: o.department || null, dueOn: o.dueOn || null, status: o.status, note: o.note });
    return api.call(id ? 'PATCH' : 'POST', `/ops/procedures${id ? `/${id}` : ''}`, { title: o.title, department: o.department, body: o.body });
  };
  const DEPTS = [['operations', 'Operations & Corporate Administration'], ['partnerships', 'Commercial & Strategic Partnerships'], ['membership_experiences', 'Membership & Experiences'], ['technology', 'Technology, Product & Innovation'], ['brand_creative', 'Brand & Creative'], ['executive', 'Executive Management']];
  return (
    <Drawer kicker="Operations" title={id ? `${title}: ${r.title}` : `New ${title.toLowerCase()}`} onClose={onClose}
      footer={<>{edit.kind === 'procedure' && id && r.status === 'draft' && access.approve ? <button type="button" className="btn ghost" disabled={pending} onClick={() => void run(() => api.call('POST', `/ops/procedures/${id}/approve`), onDone)}>Approve</button> : null}<span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="ops-edit" disabled={pending || !access.operator}>Save</button></>}>
      <form id="ops-edit" style={{ display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); void run(() => save(e.currentTarget), onDone); }}>
        <label>Title<input name="title" required minLength={3} defaultValue={r.title ?? ''} /></label>
        {edit.kind === 'risk' ? (
          <>
            <div className="f2">
              <label>Category<select name="category" defaultValue={r.category ?? 'operational'}>{['financial', 'operational', 'compliance', 'reputational', 'technology', 'people', 'event', 'supplier'].map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></label>
              <label>Status<select name="status" defaultValue={r.status ?? 'open'}>{['open', 'mitigating', 'accepted', 'closed'].map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></label>
              <label>Likelihood (1–5)<input name="likelihood" type="number" min={1} max={5} required defaultValue={r.likelihood ?? 3} /></label>
              <label>Impact (1–5)<input name="impact" type="number" min={1} max={5} required defaultValue={r.impact ?? 3} /></label>
              <label>Owner<select name="ownerPosition" defaultValue={r.owner ?? ''}><option value="">Unassigned</option>{[['head_operations', 'Head of Operations'], ['head_partnerships', 'Head of Partnerships'], ['membership_experiences_manager', 'Membership & Experiences'], ['technology_manager', 'Technology & Product'], ['executive_management', 'Executive management']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label>Review on<input name="reviewOn" type="date" defaultValue={r.reviewOn ?? ''} /></label>
            </div>
            <label>Mitigation<textarea name="mitigation" rows={3} defaultValue={r.mitigation ?? ''} /></label>
          </>
        ) : edit.kind === 'milestone' ? (
          <>
            <div className="f2">
              <label>Horizon<select name="horizon" defaultValue={r.horizon ?? 'year_1'}>{Object.entries(HORIZON).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label>Status<select name="status" defaultValue={r.status ?? 'planned'}>{['planned', 'on_track', 'at_risk', 'done', 'deferred'].map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></label>
              <label>Department<select name="department" defaultValue={r.department ?? ''}><option value="">Company-wide</option>{DEPTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label>Due<input name="dueOn" type="date" defaultValue={r.dueOn ?? ''} /></label>
            </div>
            <label>Note<textarea name="note" rows={3} defaultValue={r.note ?? ''} /></label>
          </>
        ) : (
          <>
            <label>Department<select name="department" defaultValue={r.department ?? 'operations'}>{DEPTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Procedure<textarea name="body" rows={14} defaultValue={r.body ?? ''} /></label>
            {id ? <p className="muted small">Version {r.version} · <Status value={r.status} />{r.approvedBy ? ` approved by ${r.approvedBy}` : ''}. Changing an approved procedure makes a new draft for approval.</p> : null}
          </>
        )}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
