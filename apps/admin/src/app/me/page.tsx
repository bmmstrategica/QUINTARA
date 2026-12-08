'use client';

/**
 * My workspace: what one employee sees of their own employment and nothing of anyone else's: their position and job
 * description, tasks and KPIs, leave, payslips, appraisals and onboarding; their team's leave to decide if they manage
 * one; QÉRA's briefing for their role, and their QÉRA drafts.
 */
import Link from 'next/link';
import { useState } from 'react';
import { DraftEditor } from '@/components/ops-draft';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Empty, formObject, label, OpsHeader, rands2, Status } from '@/lib/ops';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default function WorkspacePage() {
  const state = useLoad((api) => api.call<Row>('GET', '/me/workspace'));
  const brief = useLoad((api) => api.call<Row>('GET', '/ops/qera/briefing'));
  const drafts = useLoad((api) => api.call<Row[]>('GET', '/ops/qera/drafts'));
  const { api } = useAdmin();
  const act = useRun();
  const [comment, setComment] = useState('');
  const [openDraft, setOpenDraft] = useState<Row | null>(null);
  return (
    <Loaded state={state}>{(w) => {
      const e = w.employee;
      return (
        <>
          <OpsHeader kick={w.position?.persona || 'My workspace'} title={e ? e.name : 'My workspace'} lede={e ? `${e.title} · ${e.department}${e.manager ? ` · reports to ${e.manager}` : ''} · ${e.number}` : 'Your console account is not linked to an employee record yet. HR links it when they add you under People with the same email address.'} />
          {act.error ? <p className="error" role="alert">{act.error}</p> : null}
          <div className="grid g21">
            <section className="card">
              <div className="card-h"><h3>QÉRA · your briefing</h3></div>
              <Loaded state={brief}>{(b) => (
                <>
                  <p><b>{b.greeting}</b></p>
                  {(b.sections as Row[]).map((s) => <div key={s.title} className="ops-brief"><p className="ops-kick">{s.title}</p><ul>{(s.items as string[]).map((i) => <li key={i}>{i}</li>)}</ul></div>)}
                  <p className="muted small">{b.oversight}</p>
                </>
              )}</Loaded>
            </section>
            <section className="card">
              <div className="card-h"><h3>Your QÉRA drafts</h3></div>
              <Loaded state={drafts}>{(list) => list.length ? <div className="rows">{list.map((d) => <a key={d.id} href="#" onClick={(ev) => { ev.preventDefault(); setOpenDraft(d); }}><Icon name="spark" /><span style={{ flex: 1 }}>{d.title}<small className="muted"> · {d.created}</small></span><Status value={d.status} /></a>)}</div> : <Empty>None yet.</Empty>}</Loaded>
              {openDraft ? <DraftEditor draft={openDraft} onChange={(d) => { setOpenDraft(d); drafts.reload(); }} /> : null}
            </section>
          </div>
          {e ? (
            <>
              <div className="grid g2">
                <section className="card">
                  <div className="card-h"><h3>Your tasks</h3></div>
                  {w.tasks.length ? <div className="rows">{(w.tasks as Row[]).map((t) => <div key={t.id} className="row"><span style={{ flex: 1 }}><b>{t.title}</b><small className="muted">{t.dueDate ? ` · due ${t.dueDate}` : ''} · {label(t.priority)}</small></span>
                    <select className="small" value={t.status} onChange={(ev) => void act.run(() => api.call('PATCH', `/me/tasks/${t.id}`, { status: ev.target.value }), state.reload)}>{['todo', 'in_progress', 'blocked', 'done'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></div>)}</div> : <Empty>Nothing open.</Empty>}
                  {w.kpis.length ? <div className="tblw"><table><thead><tr><th>KPI</th><th>Period</th><th className="num">Target</th><th className="num">Actual</th></tr></thead><tbody>{(w.kpis as Row[]).map((k) => <tr key={k.id}><td>{k.name}</td><td>{k.period}</td><td className="num">{k.target}{k.unit ? ` ${k.unit}` : ''}</td><td className="num">{k.actual ?? '–'}</td></tr>)}</tbody></table></div> : null}
                </section>
                <section className="card">
                  <div className="card-h"><h3>Leave</h3>{w.leaveBalance ? <span className="tag gold">{w.leaveBalance.remaining} of {w.leaveBalance.entitled} annual days left{w.leaveBalance.pending ? ` · ${w.leaveBalance.pending} pending` : ''}</span> : null}</div>
                  <form className="row" onSubmit={(ev) => { ev.preventDefault(); const f = formObject(ev.currentTarget); const form = ev.currentTarget; void act.run(() => api.call('POST', '/hr/leave', { kind: f.kind, startsOn: f.startsOn, endsOn: f.endsOn, days: Number(f.days), reason: f.reason }), () => { form.reset(); state.reload(); }); }}>
                    <select name="kind" className="small">{['annual', 'sick', 'family', 'study', 'parental', 'maternity', 'unpaid'].map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
                    <input name="startsOn" type="date" required aria-label="From" /><input name="endsOn" type="date" required aria-label="To" />
                    <input name="days" type="number" min={0.5} step={0.5} required placeholder="Days" style={{ width: 80 }} />
                    <input name="reason" placeholder="Reason (optional)" style={{ flex: 1, minWidth: 140 }} />
                    <button className="btn sm" disabled={act.pending}>Request</button>
                  </form>
                  <div className="rows">{(w.leave as Row[]).map((l) => <div key={l.id} className="row"><span style={{ flex: 1 }}>{label(l.kind)} · {l.startsOn} to {l.endsOn} · {l.days} day(s){l.decisionNote ? <small className="muted"> · {l.decisionNote}</small> : null}</span><Status value={l.status} />{l.status === 'pending' ? <button type="button" className="btn ghost sm" onClick={() => void act.run(() => api.call('POST', `/hr/leave/${l.id}/cancel`), state.reload)}>Withdraw</button> : null}</div>)}</div>
                </section>
              </div>
              <div className="grid g3">
                <section className="card">
                  <div className="card-h"><h3>Payslips</h3></div>
                  {w.payslips.length ? <div className="rows">{(w.payslips as Row[]).map((p) => <a key={p.id} href={api.url(`/hr/payroll/payslips/${p.id}/pdf`)}><Icon name="download" /><span style={{ flex: 1 }}>{p.period}<small className="muted"> · paid {p.payDate}</small></span><span className="tag plain">{rands2(p.net)} net</span></a>)}</div> : <Empty>No payslips yet.</Empty>}
                </section>
                <section className="card">
                  <div className="card-h"><h3>Appraisals</h3></div>
                  {w.appraisals.length ? (w.appraisals as Row[]).map((a) => (
                    <div key={a.id} className="ops-brief">
                      <p className="row"><b>{a.period}</b><Status value={a.status} />{a.rating ? <span className="tag gold">{a.rating}/5</span> : null}</p>
                      {a.strengths ? <p className="small"><b>Strengths.</b> {a.strengths}</p> : null}
                      {a.development ? <p className="small"><b>Development.</b> {a.development}</p> : null}
                      {a.objectives ? <p className="small"><b>Objectives.</b> {a.objectives}</p> : null}
                      {a.status === 'shared' ? <div className="row"><input value={comment} onChange={(ev) => setComment(ev.target.value)} placeholder="Your comment" style={{ flex: 1 }} /><button type="button" className="btn sm" onClick={() => void act.run(() => api.call('POST', `/hr/appraisals/${a.id}/move`, { action: 'acknowledge', comment }), state.reload)}>Acknowledge</button></div> : a.employeeComment ? <p className="muted small">You said: {a.employeeComment}</p> : null}
                    </div>
                  )) : <Empty>None yet.</Empty>}
                </section>
                <section className="card">
                  <div className="card-h"><h3>Onboarding</h3></div>
                  {w.onboarding.length ? (w.onboarding as Row[]).map((o) => <label key={o.id} className="check small"><input type="checkbox" checked={Boolean(o.doneOn)} disabled={o.owner !== 'employee'} onChange={(ev) => void act.run(() => api.call('PATCH', `/hr/lifecycle/${o.id}`, { done: ev.target.checked }), state.reload)} /><span>{o.step}<small className="muted"> · {label(o.owner)}</small></span></label>) : <Empty>Nothing outstanding.</Empty>}
                </section>
              </div>
              {w.team.length ? (
                <section className="card">
                  <div className="card-h"><h3>Your team</h3><Link className="btn ghost sm" href="/ops/workforce">Leave and appraisals</Link></div>
                  <p className="row">{(w.team as Row[]).map((t) => <span key={t.id} className="tag plain">{t.name} · {t.title}</span>)}</p>
                  {w.teamLeave.length ? <div className="rows">{(w.teamLeave as Row[]).map((l) => <div key={l.id} className="row"><span style={{ flex: 1 }}>{l.name} · {label(l.kind)} · {l.startsOn} to {l.endsOn} · {l.days} day(s)</span>
                    <button type="button" className="btn ghost sm" onClick={() => void act.run(() => api.call('POST', `/hr/leave/${l.id}/decision`, { decision: 'declined' }), state.reload)}>Decline</button><button type="button" className="btn sm" onClick={() => void act.run(() => api.call('POST', `/hr/leave/${l.id}/decision`, { decision: 'approved' }), state.reload)}>Approve</button></div>)}</div> : <p className="muted small">No leave waiting for you.</p>}
                </section>
              ) : null}
              {w.job ? (
                <section className="card">
                  <div className="card-h"><h3>Your job description</h3>{w.position?.key && w.position.key !== 'executive_management' && w.position.key !== 'brand_creative' ? <a className="btn ghost sm" href={api.url(`/ops/documents/job-${w.position.key}`)}><Icon name="download" />PDF</a> : null}</div>
                  <p>{w.job.purpose}</p>
                  <details><summary>Responsibilities and KPIs</summary><ul>{(w.job.responsibilities as string[]).map((r) => <li key={r}>{r}</li>)}</ul><p className="ops-kick">KPIs</p><ul>{(w.job.kpis as string[]).map((r) => <li key={r}>{r}</li>)}</ul></details>
                  {w.position ? <div className="f2"><div><p className="ops-kick">You decide</p><ul>{(w.position.authority as string[]).map((x) => <li key={x}>{x}</li>)}</ul></div><div><p className="ops-kick">You escalate</p><ul>{(w.position.escalates as string[]).map((x) => <li key={x}>{x}</li>)}</ul></div></div> : null}
                </section>
              ) : null}
            </>
          ) : null}
        </>
      );
    }}</Loaded>
  );
}
