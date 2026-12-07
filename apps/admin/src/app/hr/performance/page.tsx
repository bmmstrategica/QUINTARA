'use client';

/**
 * Tasks and KPIs: what each person is working on, with priorities and due dates, and the measures they are held to
 * each period with the results recorded against them. Everyone with a console account sees their own tasks here and
 * moves them along; HR managers set tasks and KPIs for everyone.
 */
import { useEffect, useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { DivisionHeader, Pill, PRIORITY, TASK_STATUS, usePeopleAccess, usePeopleOptions } from '@/lib/people';

interface Task { id: string; title: string; description: string; priority: string; status: string; dueDate: string | null; completedAt: string | null; employeeId: string; employee: string; department: string; createdBy: string | null }
interface Kpi { id: string; employeeId: string; employee: string; title: string; department: string; period: string; name: string; target: number; actual: number | null; unit: string; direction: string; weight: number; note: string; updated: string }

const score = (k: Kpi) => (k.actual === null || k.target === 0 ? null : Math.min(1.5, Math.max(0, k.direction === 'lower' ? (k.actual <= 0 ? 1.5 : k.target / k.actual) : k.actual / k.target)));

export default function PerformancePage() {
  const access = usePeopleAccess();
  const [tab, setTab] = useState<'tasks' | 'kpis'>('tasks');
  const [employee, setEmployee] = useState('');
  useEffect(() => { const q = new URLSearchParams(window.location.search); if (q.get('employee')) setEmployee(q.get('employee')!); if (q.get('tab') === 'kpis') setTab('kpis'); }, []);
  const { people } = usePeopleOptions();
  return (
    <>
      <DivisionHeader division="hr" title="Tasks and KPIs" lede="What each person is working on and the measures they are held to. Results are recorded each period; attainment is weighted, and capped at 150% of target." />
      <div className="toolbar" style={{ justifyContent: 'flex-start' }}>
        <div className="seg" role="group" aria-label="Show"><button aria-pressed={tab === 'tasks'} onClick={() => setTab('tasks')}>Tasks</button><button aria-pressed={tab === 'kpis'} onClick={() => setTab('kpis')}>KPIs</button></div>
        {access.hrView ? <select className="small" value={employee} onChange={(e) => setEmployee(e.target.value)} aria-label="Person"><option value="">Everyone</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select> : null}
      </div>
      {tab === 'tasks' ? <Tasks employee={employee} /> : access.hrView ? <Kpis employee={employee} /> : <p className="note">KPIs are kept by Admin & HR.</p>}
    </>
  );
}

function Tasks({ employee }: { employee: string }) {
  const { api } = useAdmin();
  const access = usePeopleAccess();
  const [status, setStatus] = useState<'open' | 'done' | 'all'>('open');
  const mine = !access.hrView;
  const state = useLoad((a) => a.call<Task[]>('GET', `/hr/tasks?status=${status}${mine ? '&mine=1' : employee ? `&employee=${employee}` : ''}`), [status, employee, mine]);
  const act = useRun();
  const [editing, setEditing] = useState<Task | 'new' | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <div className="row">
        <div className="seg" role="group" aria-label="Which tasks"><button aria-pressed={status === 'open'} onClick={() => setStatus('open')}>Open</button><button aria-pressed={status === 'done'} onClick={() => setStatus('done')}>Done</button><button aria-pressed={status === 'all'} onClick={() => setStatus('all')}>All</button></div>
        {access.hr ? <button className="btn gold sm" onClick={() => setEditing('new')}><Icon name="plus" />New task</button> : null}
      </div>
      {act.error ? <p className="error" role="alert">{act.error}</p> : null}
      <Loaded state={state}>{(tasks) => tasks.length ? (
        <div className="ops">{tasks.map((t) => (
          <div key={t.id} className={`op${t.status !== 'done' && t.dueDate && t.dueDate < today ? ' late' : ''}`}>
            <span className="op-i" aria-hidden="true"><Icon name={t.status === 'done' ? 'check' : 'list'} /></span>
            <span className="op-t"><b>{t.title}</b><small>{t.employee} · {t.department}{t.dueDate ? ` · due ${t.dueDate}` : ''}{t.completedAt ? ` · done ${t.completedAt}` : ''}</small>{t.description ? <small>{t.description}</small> : null}</span>
            <Pill map={PRIORITY} value={t.priority} />
            <select className="small" aria-label={`Status of ${t.title}`} value={t.status} disabled={act.pending} onChange={(e) => void act.run(() => api.call('PATCH', `/hr/tasks/${t.id}`, { status: e.target.value }), state.reload)}>{Object.entries(TASK_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
            {access.hr ? <button className="btn ghost sm" onClick={() => setEditing(t)} aria-label={`Edit ${t.title}`}><Icon name="edit" />Edit</button> : null}
          </div>
        ))}</div>
      ) : <p className="note">{mine ? 'You have no tasks here. Tasks are set by Admin & HR.' : 'No tasks.'}</p>}</Loaded>
      {editing ? <TaskDrawer task={editing === 'new' ? null : editing} employee={employee} onClose={() => setEditing(null)} onDone={() => { setEditing(null); state.reload(); }} /> : null}
    </>
  );
}

function TaskDrawer({ task: t, employee, onClose, onDone }: { task: Task | null; employee: string; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const { people } = usePeopleOptions();
  return (
    <Drawer kicker="Task" title={t ? t.title : 'New task'} onClose={onClose} footer={<>
      {t ? <button type="button" className="btn danger" disabled={pending} onClick={() => { if (window.confirm('Delete this task?')) void run(() => api.call('DELETE', `/hr/tasks/${t.id}`), onDone); }}>Delete</button> : null}
      <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="task-form" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>
    </>}>
      <form id="task-form" aria-label="Task" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget), x = (k: string) => String(f.get(k) ?? '').trim();
        const body = { employeeId: x('employeeId'), title: x('title'), description: x('description'), dueDate: x('dueDate') || null, priority: x('priority'), status: x('status') };
        void run(() => (t ? api.call('PATCH', `/hr/tasks/${t.id}`, body) : api.call('POST', '/hr/tasks', body)), onDone);
      }}>
        <label>For<select name="employeeId" required defaultValue={t?.employeeId ?? employee}><option value="">Choose a person</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}, {p.title}</option>)}</select></label>
        <label>Task<input name="title" required minLength={2} maxLength={160} defaultValue={t?.title} /></label>
        <label>Detail<textarea name="description" rows={3} maxLength={2000} defaultValue={t?.description} /></label>
        <div className="form">
          <label>Due<input name="dueDate" type="date" defaultValue={t?.dueDate ?? ''} /></label>
          <label>Priority<select name="priority" defaultValue={t?.priority ?? 'normal'}>{Object.entries(PRIORITY).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Status<select name="status" defaultValue={t?.status ?? 'todo'}>{Object.entries(TASK_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}

function Kpis({ employee }: { employee: string }) {
  const { api } = useAdmin();
  const access = usePeopleAccess();
  const [period, setPeriod] = useState('');
  const state = useLoad((a) => a.call<{ period: string; periods: string[]; kpis: Kpi[] }>('GET', `/hr/kpis?${period ? `period=${period}&` : ''}${employee ? `employee=${employee}` : ''}`), [period, employee]);
  const act = useRun();
  const [adding, setAdding] = useState(false);
  return (
    <Loaded state={state}>{(d) => {
      const byPerson = new Map<string, Kpi[]>();
      for (const k of d.kpis) byPerson.set(k.employeeId, [...(byPerson.get(k.employeeId) ?? []), k]);
      return (
        <>
          <div className="row">
            <label className="check">Period<select value={d.period} onChange={(e) => setPeriod(e.target.value)}>{d.periods.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
            {access.hr ? <button className="btn gold sm" onClick={() => setAdding(true)}><Icon name="plus" />Set a KPI</button> : null}
          </div>
          {act.error ? <p className="error" role="alert">{act.error}</p> : null}
          {byPerson.size ? [...byPerson].map(([id, ks]) => {
            const scored = ks.filter((k) => score(k) !== null);
            const w = scored.reduce((s, k) => s + k.weight, 0);
            const att = w ? scored.reduce((s, k) => s + score(k)! * k.weight, 0) / w : null;
            return (
              <section key={id} className="card">
                <div className="card-h"><h3>{ks[0]!.employee}</h3><span className="tag plain">{ks[0]!.title}</span>{att !== null ? <span className={`tag ${att >= 1 ? 'ok' : att >= 0.8 ? 'gold' : 'bad'}`}>{Math.round(att * 100)}% attainment</span> : <span className="tag">Not yet measured</span>}</div>
                <div className="tblw" tabIndex={0}><table>
                  <thead><tr><th>KPI</th><th className="num">Target</th><th className="num">Actual</th><th>Attainment</th><th className="num">Weight</th>{access.hr ? <th /> : null}</tr></thead>
                  <tbody>{ks.map((k) => {
                    const s = score(k);
                    return (
                      <tr key={k.id}>
                        <td>{k.name}<small>{k.direction === 'lower' ? 'Lower is better' : 'Higher is better'}{k.note ? ` · ${k.note}` : ''}</small></td>
                        <td className="num">{k.target}{k.unit}</td>
                        <td className="num">{access.hr ? <input aria-label={`Actual for ${k.name}`} inputMode="decimal" defaultValue={k.actual ?? ''} style={{ width: 100, textAlign: 'right' }} onBlur={(e) => { const v = e.target.value.trim() === '' ? null : Number(e.target.value); if (v !== k.actual && (v === null || Number.isFinite(v))) void act.run(() => api.call('PATCH', `/hr/kpis/${k.id}`, { actual: v }), state.reload); }} /> : `${k.actual ?? '—'}${k.actual !== null ? k.unit : ''}`}</td>
                        <td>{s === null ? <span className="muted small">Not yet</span> : <span className="kpibar"><i style={{ width: `${(s / 1.5) * 100}%` }} className={s < 0.8 ? 'low' : ''} /><b>{Math.round(s * 100)}%</b></span>}</td>
                        <td className="num">{k.weight}</td>
                        {access.hr ? <td><button className="btn ghost sm" disabled={act.pending} onClick={() => { if (window.confirm(`Remove the KPI “${k.name}”?`)) void act.run(() => api.call('DELETE', `/hr/kpis/${k.id}`), state.reload); }}>Remove</button></td> : null}
                      </tr>
                    );
                  })}</tbody>
                </table></div>
              </section>
            );
          }) : <p className="note">No KPIs set for {d.period}.</p>}
          {adding ? <KpiDrawer period={d.period} employee={employee} onClose={() => setAdding(false)} onDone={() => { setAdding(false); state.reload(); }} /> : null}
        </>
      );
    }}</Loaded>
  );
}

function KpiDrawer({ period, employee, onClose, onDone }: { period: string; employee: string; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const { people } = usePeopleOptions();
  return (
    <Drawer kicker="KPI" title="Set a KPI" onClose={onClose} footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="kpi-form" disabled={pending}>{pending ? 'Saving' : 'Save'}</button></>}>
      <form id="kpi-form" aria-label="KPI" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget), x = (k: string) => String(f.get(k) ?? '').trim();
        void run(() => api.call('POST', '/hr/kpis', { employeeId: x('employeeId'), period: x('period'), name: x('name'), target: Number(x('target')), actual: x('actual') === '' ? null : Number(x('actual')), unit: x('unit'), direction: x('direction'), weight: Number(x('weight') || 1), note: x('note') }), onDone);
      }}>
        <label>For<select name="employeeId" required defaultValue={employee}><option value="">Choose a person</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}, {p.title}</option>)}</select></label>
        <label>Measure<input name="name" required minLength={2} maxLength={120} placeholder="Member satisfaction score" /></label>
        <div className="form">
          <label>Period<input name="period" required defaultValue={period} placeholder="2026-Q4" /></label>
          <label>Target<input name="target" inputMode="decimal" required /></label>
          <label>Actual so far<input name="actual" inputMode="decimal" /></label>
          <label>Unit<input name="unit" maxLength={20} placeholder="%" /></label>
          <label>Better when<select name="direction" defaultValue="higher"><option value="higher">Higher</option><option value="lower">Lower</option></select></label>
          <label>Weight (1 to 10)<input name="weight" type="number" min={1} max={10} defaultValue={1} /></label>
        </div>
        <label>Note<input name="note" maxLength={400} /></label>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
