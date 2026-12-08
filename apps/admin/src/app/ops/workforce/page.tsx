'use client';

/**
 * Leave, attendance, onboarding and offboarding, and appraisals. HR sees everyone; a line manager sees and decides for
 * their direct reports; everyone else sees their own (the server decides which).
 */
import { useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Empty, formObject, label, OpsHeader, Status, useOpsAccess } from '@/lib/ops';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ATT: Record<string, string> = { office: 'O', remote: 'R', event: 'E', leave: 'L', sick: 'S', absent: 'A', public_holiday: 'H' };

export default function WorkforcePage() {
  const leave = useLoad((api) => api.call<Row[]>('GET', '/hr/leave'));
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const att = useLoad((api) => api.call<Row>('GET', `/hr/attendance?month=${month}`), [month]);
  const access = useOpsAccess();
  const life = useLoad((api) => (access.hrView || access.manage ? api.call<Row[]>('GET', '/hr/lifecycle') : Promise.resolve([])), [access.hrView, access.manage]);
  const appraisals = useLoad((api) => api.call<Row[]>('GET', '/hr/appraisals'));
  const people = useLoad((api) => (access.hrView ? api.call<Row[]>('GET', '/hr/employees?status=current') : Promise.resolve([])), [access.hrView]);
  const { api } = useAdmin();
  const act = useRun();
  const [appraise, setAppraise] = useState<Row | null>(null);
  const days = (() => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y!, m!, 0)).getUTCDate(); })();
  const groups = (life.data ?? []).reduce<Record<string, Row[]>>((g, i) => { (g[`${i.name} · ${label(i.kind)}`] ??= []).push(i); return g; }, {});
  return (
    <>
      <OpsHeader kick="Admin & Human Resources" title="Leave, attendance and appraisals" lede="Leave is decided by the line manager or HR; appraisals are written by the manager, acknowledged by the employee and finalised by HR." />
      {act.error ? <p className="error" role="alert">{act.error}</p> : null}
      <div className="grid g2">
        <section className="card">
          <div className="card-h"><h3>Leave</h3></div>
          <Loaded state={leave}>{(list) => list.length ? (
            <div className="rows">{list.map((l) => (
              <div key={l.id} className="row">
                <span style={{ flex: 1 }}><b>{l.name}</b><small className="muted"> · {label(l.kind)} · {l.startsOn} to {l.endsOn} · {l.days} day(s){l.reason ? ` · ${l.reason}` : ''}{l.decidedBy ? ` · ${l.decidedBy}` : ''}</small></span>
                <Status value={l.status} />
                {l.status === 'pending' && !l.own ? <><button type="button" className="btn ghost sm" disabled={act.pending} onClick={() => void act.run(() => api.call('POST', `/hr/leave/${l.id}/decision`, { decision: 'declined', note: prompt('Reason') ?? '' }), leave.reload)}>Decline</button><button type="button" className="btn sm" disabled={act.pending} onClick={() => void act.run(() => api.call('POST', `/hr/leave/${l.id}/decision`, { decision: 'approved' }), () => { leave.reload(); att.reload(); })}>Approve</button></> : null}
              </div>
            ))}</div>
          ) : <Empty>No leave requests.</Empty>}</Loaded>
        </section>
        <section className="card">
          <div className="card-h"><h3>Appraisals</h3>{people.data?.length || access.hr ? <button type="button" className="btn ghost sm" onClick={() => setAppraise({})}><Icon name="plus" />Write one</button> : null}</div>
          <Loaded state={appraisals}>{(list) => list.length ? (
            <div className="rows">{list.map((a) => <a key={a.id} href="#" onClick={(e) => { e.preventDefault(); setAppraise(a); }}><span style={{ flex: 1 }}><b>{a.name}</b><small className="muted"> · {a.period}{a.rating ? ` · rated ${a.rating}/5` : ''}{a.kpiScore !== null ? ` · KPIs ${a.kpiScore}%` : ''}</small></span><Status value={a.status} /></a>)}</div>
          ) : <Empty>No appraisals yet.</Empty>}</Loaded>
        </section>
      </div>

      <section className="card">
        <div className="card-h"><h3>Attendance</h3><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" /><span className="muted small">O office · R remote · E event · L leave · S sick · A absent · H public holiday</span></div>
        <Loaded state={att}>{(a) => a.people.length ? (
          <div className="tblw"><table className="ops-att"><thead><tr><th>Person</th>{Array.from({ length: days }, (_, i) => <th key={i} className="num">{i + 1}</th>)}</tr></thead>
            <tbody>{(a.people as Row[]).map((p) => (
              <tr key={p.id}><td><b>{p.name}</b></td>{Array.from({ length: days }, (_, i) => {
                const day = `${month}-${String(i + 1).padStart(2, '0')}`;
                const rec = (p.days as Row[]).find((d) => d.day === day);
                return <td key={day} className={`num att-${rec?.status ?? ''}`}><button type="button" className="ops-att-b" title={rec ? label(rec.status) : 'Record'} onClick={() => { const v = prompt('office, remote, event, leave, sick, absent or public_holiday', rec?.status ?? 'office'); if (v) void act.run(() => api.call('PUT', '/hr/attendance', { employeeId: p.id, day, status: v.trim() }), att.reload); }}>{rec ? ATT[rec.status] : '·'}</button></td>;
              })}</tr>
            ))}</tbody></table></div>
        ) : <Empty>No one to show.</Empty>}</Loaded>
      </section>

      {access.hrView || access.manage ? (
        <section className="card">
          <div className="card-h"><h3>Onboarding and offboarding</h3>
            {access.hr || access.manage ? <form className="row" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void act.run(() => api.call('POST', `/hr/employees/${f.employee}/lifecycle`, { kind: f.kind }), life.reload); }}>
              <select name="employee" className="small" required defaultValue=""><option value="" disabled>Person</option>{(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select>
              <select name="kind" className="small"><option value="onboarding">Onboarding</option><option value="offboarding">Offboarding</option></select>
              <button className="btn ghost sm" disabled={act.pending}>Start the checklist</button>
            </form> : null}
          </div>
          {Object.keys(groups).length ? <div className="grid g2">{Object.entries(groups).map(([k, items]) => (
            <div key={k} className="ops-brief"><p className="ops-kick">{k} · {items.filter((i) => i.doneOn).length}/{items.length}</p>
              {items.map((i) => <label key={i.id} className="check small"><input type="checkbox" checked={Boolean(i.doneOn)} onChange={(e) => void act.run(() => api.call('PATCH', `/hr/lifecycle/${i.id}`, { done: e.target.checked }), life.reload)} /><span>{i.step}<small className="muted"> · {label(i.owner)}{i.dueOn ? ` · by ${i.dueOn}` : ''}</small></span></label>)}
            </div>
          ))}</div> : <Empty>No checklists under way.</Empty>}
        </section>
      ) : null}
      {appraise ? <AppraisalDrawer a={appraise} people={people.data ?? []} onClose={() => setAppraise(null)} onDone={() => { setAppraise(null); appraisals.reload(); }} /> : null}
    </>
  );
}

function AppraisalDrawer({ a, people, onClose, onDone }: { a: Row; people: Row[]; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const access = useOpsAccess();
  const { run, pending, error } = useRun();
  const editable = !a.id || ['draft', 'shared'].includes(a.status);
  return (
    <Drawer kicker="Appraisal" title={a.name ?? 'New appraisal'} wide onClose={onClose}
      footer={<>{a.id && a.status === 'draft' ? <button type="button" className="btn ghost" disabled={pending} onClick={() => void run(() => api.call('POST', `/hr/appraisals/${a.id}/move`, { action: 'share' }), onDone)}>Share with the employee</button> : null}
        {a.id && a.status === 'acknowledged' && access.hr ? <button type="button" className="btn gold" disabled={pending} onClick={() => void run(() => api.call('POST', `/hr/appraisals/${a.id}/move`, { action: 'finalise' }), onDone)}>Finalise</button> : null}
        <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Close</button>{editable && !a.own ? <button className="btn" form="appraisal" disabled={pending}>Save</button> : null}</>}>
      <form id="appraisal" style={{ display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void run(() => api.call('POST', '/hr/appraisals', { employeeId: a.employeeId ?? f.employeeId, period: a.period ?? f.period, rating: f.rating ? Number(f.rating) : null, strengths: f.strengths, development: f.development, objectives: f.objectives }), onDone); }}>
        {a.id ? <p className="row"><Status value={a.status} /><span className="tag plain">{a.period}</span>{a.kpiScore !== null ? <span className="tag gold">KPI attainment {a.kpiScore}%</span> : null}{a.reviewer ? <small className="muted">by {a.reviewer}</small> : null}</p> : (
          <div className="f2">
            <label>Employee<select name="employeeId" required defaultValue="">{<option value="" disabled>Choose</option>}{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select></label>
            <label>Period<input name="period" required placeholder="2027-H1, 2027-FY or 2027-PROBATION" /></label>
          </div>
        )}
        <label>Rating (1–5)<select name="rating" defaultValue={a.rating ?? ''} disabled={!editable}><option value="">Not yet</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        <label>Strengths<textarea name="strengths" rows={3} defaultValue={a.strengths ?? ''} disabled={!editable} /></label>
        <label>Development<textarea name="development" rows={3} defaultValue={a.development ?? ''} disabled={!editable} /></label>
        <label>Objectives for the next period<textarea name="objectives" rows={3} defaultValue={a.objectives ?? ''} disabled={!editable} /></label>
        {a.employeeComment ? <p className="ops-brief"><b>The employee's comment.</b> {a.employeeComment}</p> : null}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
