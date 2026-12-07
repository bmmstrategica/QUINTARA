'use client';

/**
 * People: everyone who works for Quintara, with their role, manager, type of appointment and status. Open a person
 * for their details, salary history (HR managers only), tasks, KPIs, contracts and files. Adding a person drafts
 * their contract of employment from Legal Affairs' template.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { COMPANY_DEPARTMENTS } from '@quintara/domain';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import type { Employee, Job } from '@/lib/people';
import { CONTRACT_STATUS, DivisionHeader, usePeopleOptions, EMP_STATUS, EMPLOYMENT, fileToBase64, initials, Pill, PRIORITY, rand, TASK_STATUS, toCents, today, usePeopleAccess } from '@/lib/people';

interface Detail extends Employee {
  salaries: { id: string; amountMinor: number; period: string; effectiveFrom: string; reason: string; by: string | null }[];
  tasks: { id: string; title: string; priority: string; status: string; dueDate: string | null }[];
  kpis: { id: string; period: string; name: string; target: number; actual: number | null; unit: string; direction: string }[];
  contracts: { id: string; number: string; title: string; status: string; signedOn: string | null }[];
  documents: { id: string; title: string; fileName: string; created: string }[];
  reports: { id: string; fullName: string; title: string }[];
}
const PERIOD: Record<string, string> = { month: 'a month', year: 'a year', hour: 'an hour' };

export default function PeoplePage() {
  const access = usePeopleAccess();
  const [show, setShow] = useState<'current' | 'all' | 'terminated'>('current');
  const [dept, setDept] = useState('');
  const [search, setSearch] = useState('');
  const state = useLoad((api) => api.call<Employee[]>('GET', `/hr/employees?status=${show}`), [show]);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => { const q = new URLSearchParams(window.location.search); if (q.get('open')) setOpen(q.get('open')); if (q.get('new') && access.hr) setAdding(true); }, [access.hr]);
  return (
    <>
      <DivisionHeader division="hr" title="People" lede="Everyone who works for Quintara. Open a person for their record, salary, tasks, KPIs, contracts and files."
        actions={access.hr ? <button className="btn gold sm" onClick={() => setAdding(true)}><Icon name="plus" />Add a person</button> : null} />
      <Loaded state={state}>{(list) => {
        const depts = [...new Set(list.map((e) => e.department))].sort();
        const words = search.trim().toLowerCase();
        const shown = list.filter((e) => (!dept || e.department === dept) && (!words || `${e.fullName} ${e.title} ${e.email} ${e.employeeNumber}`.toLowerCase().includes(words)));
        return (
          <>
            <div className="toolbar" style={{ justifyContent: 'flex-start' }}>
              <div className="seg" role="group" aria-label="Show"><button aria-pressed={show === 'current'} onClick={() => setShow('current')}>Current</button><button aria-pressed={show === 'terminated'} onClick={() => setShow('terminated')}>Left</button><button aria-pressed={show === 'all'} onClick={() => setShow('all')}>Everyone</button></div>
              <select className="small" value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department"><option value="">Every department</option>{depts.map((d) => <option key={d} value={d}>{d}</option>)}</select>
              <label className="search"><Icon name="search" /><input type="search" placeholder="Search people" aria-label="Search people" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
            </div>
            {shown.length ? (
              <div className="scroll" tabIndex={0}><table>
                <thead><tr><th>Person</th><th>Department</th><th>Appointment</th><th>Started</th><th>Reports to</th>{access.hr ? <th className="num">Salary</th> : null}<th>Status</th></tr></thead>
                <tbody>{shown.map((e) => (
                  <tr key={e.id} className="click" tabIndex={0} aria-label={`Open ${e.fullName}`} onClick={() => setOpen(e.id)} onKeyDown={(k) => { if (k.key === 'Enter') setOpen(e.id); }}>
                    <td><span className="who"><span className="av" aria-hidden="true">{initials(e.fullName)}</span><span><b>{e.fullName}</b><small>{e.title} · {e.employeeNumber}</small></span></span></td>
                    <td>{e.department}</td><td>{EMPLOYMENT[e.employmentType]}{e.endDate ? <small>until {e.endDate}</small> : null}</td><td style={{ whiteSpace: 'nowrap' }}>{e.startDate}</td><td>{e.manager ?? '—'}</td>
                    {access.hr ? <td className="num">{e.salary ? `${rand(e.salary.amountMinor)} ${PERIOD[e.salary.period] ?? ''}` : '—'}</td> : null}
                    <td><Pill map={EMP_STATUS} value={e.status} />{e.openTasks ? <small>{e.openTasks} open task{e.openTasks === 1 ? '' : 's'}</small> : null}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <p className="note">{list.length ? 'No one matches.' : 'No one is on the books yet.'}</p>}
          </>
        );
      }}</Loaded>
      {open ? <PersonDrawer id={open} onClose={() => setOpen(null)} onChanged={state.reload} /> : null}
      {adding ? <AddPerson onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); state.reload(); setOpen(id); }} /> : null}
    </>
  );
}

function PersonFields({ e, jobs, people, withSalary }: { e?: Partial<Employee>; jobs: Job[]; people: Employee[]; withSalary: boolean }) {
  const [type, setType] = useState(e?.employmentType ?? 'permanent');
  return (
    <>
      <div className="form">
        <label>Full name<input name="fullName" required minLength={2} maxLength={120} defaultValue={e?.fullName} /></label>
        <label>Email<input name="email" type="email" required defaultValue={e?.email} /></label>
        <label>Phone<input name="phone" maxLength={40} defaultValue={e?.phone} /></label>
        <label>ID or passport number<input name="idNumber" maxLength={30} placeholder={e?.idNumber ? 'Unchanged unless you type a new one' : ''} autoComplete="off" /></label>
      </div>
      <label>Home address<input name="address" maxLength={300} defaultValue={e?.address} /></label>
      <div className="form">
        <label>Job description<select name="jobId" defaultValue={e?.jobId ?? ''}><option value="">None</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title} ({j.department})</option>)}</select></label>
        <label>Position title<input name="title" required minLength={2} maxLength={120} defaultValue={e?.title} /></label>
        <label>Department<select name="department" defaultValue={e?.department ?? COMPANY_DEPARTMENTS[0]}>{COMPANY_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
        <label>Reports to<select name="managerId" defaultValue={e?.managerId ?? ''}><option value="">No one</option>{people.filter((p) => p.id !== e?.id).map((p) => <option key={p.id} value={p.id}>{p.fullName}, {p.title}</option>)}</select></label>
        <label>Appointment<select name="employmentType" value={type} onChange={(x) => setType(x.target.value)}>{Object.entries(EMPLOYMENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Start date<input name="startDate" type="date" required defaultValue={e?.startDate ?? today()} /></label>
        {type === 'fixed_term' || type === 'intern' || e?.endDate ? <label>End date<input name="endDate" type="date" required={type === 'fixed_term' || type === 'intern'} defaultValue={e?.endDate ?? ''} /></label> : null}
        <label>Probation (months)<input name="probationMonths" type="number" min={0} max={12} defaultValue={e?.probationMonths ?? 3} /></label>
        <label>Hours a week<input name="hoursPerWeek" type="number" min={1} max={45} defaultValue={e?.hoursPerWeek ?? 45} /></label>
        <label>Annual leave (days)<input name="leaveDays" type="number" min={0} max={60} defaultValue={e?.leaveDays ?? 15} /></label>
        <label>Place of work<input name="workLocation" maxLength={160} defaultValue={e?.workLocation} placeholder="Quintara House, Cape Town" /></label>
      </div>
      {withSalary ? (
        <div className="form">
          <label>Starting salary (R)<input name="salary" inputMode="decimal" placeholder="45000" /></label>
          <label>Paid<select name="salaryPeriod" defaultValue="month"><option value="month">Monthly</option><option value="year">Annually</option><option value="hour">Hourly</option></select></label>
        </div>
      ) : null}
    </>
  );
}

function readPerson(f: FormData) {
  const t = (k: string) => String(f.get(k) ?? '').trim();
  return {
    fullName: t('fullName'), email: t('email'), phone: t('phone'), address: t('address'), ...(t('idNumber') ? { idNumber: t('idNumber') } : {}), jobId: t('jobId') || null, title: t('title'),
    department: t('department'), managerId: t('managerId') || null, employmentType: t('employmentType'), startDate: t('startDate'), endDate: t('endDate') || null,
    probationMonths: Number(t('probationMonths') || 3), hoursPerWeek: Number(t('hoursPerWeek') || 45), leaveDays: Number(t('leaveDays') || 15), workLocation: t('workLocation'),
  };
}

function AddPerson({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const { jobs, people } = usePeopleOptions();
  const [contract, setContract] = useState(true);
  return (
    <Drawer kicker="Admin & HR" title="Add a person" wide onClose={onClose} footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="add-person" disabled={pending}>{pending ? 'Adding' : 'Add'}</button></>}>
      <form id="add-person" aria-label="Add a person" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget), salary = toCents(String(f.get('salary') ?? ''));
        void run(async () => { const r = await api.call<{ id: string }>('POST', '/hr/employees', { ...readPerson(f), generateContract: contract, ...(salary ? { salary: { amountMinor: salary, period: String(f.get('salaryPeriod')) } } : {}) }); onDone(r.id); });
      }}>
        <PersonFields jobs={jobs} people={people} withSalary />
        <label className="check"><input type="checkbox" checked={contract} onChange={(e) => setContract(e.target.checked)} />Draft their contract of employment now, from the template for their appointment</label>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}

function PersonDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { api } = useAdmin();
  const access = usePeopleAccess();
  const state = useLoad((a) => a.call<Detail>('GET', `/hr/employees/${id}`), [id]);
  const { jobs, people } = usePeopleOptions();
  const act = useRun();
  const [tab, setTab] = useState<'record' | 'salary' | 'work' | 'files'>('record');
  const done = () => { state.reload(); onChanged(); };
  const p = state.data;
  const footer = p && access.hr && p.status !== 'terminated' ? (
    <>
      <button type="button" className="btn danger" disabled={act.pending} onClick={() => {
        const reason = window.prompt(`Record that ${p.fullName} is leaving. The reason (resignation, end of contract, dismissal after a fair process):`);
        if (!reason || reason.trim().length < 3) return;
        const date = window.prompt('Last day of employment (YYYY-MM-DD):', today());
        if (date) void act.run(() => api.call('POST', `/hr/employees/${id}/terminate`, { date, reason }), done);
      }}>Record leaving</button>
      <span className="sp" />
      {tab === 'record' ? <button className="btn" form={`person-${id}`} disabled={act.pending}>{act.pending ? 'Saving' : 'Save changes'}</button> : null}
    </>
  ) : undefined;
  return (
    <Drawer kicker={p ? `${p.employeeNumber} · ${p.department}` : 'Person'} title={p?.fullName ?? 'Person'} wide onClose={onClose} footer={footer}>
      <Loaded state={state}>{(p) => (
        <>
          <div className="person-h">
            <span className="av lg" aria-hidden="true">{initials(p.fullName)}</span>
            <div><b>{p.title}</b><small>{EMPLOYMENT[p.employmentType]} · since {p.startDate}{p.endDate ? ` until ${p.endDate}` : ''}{p.manager ? ` · reports to ${p.manager}` : ''}</small></div>
            <Pill map={EMP_STATUS} value={p.status} />
          </div>
          <div className="seg" role="group" aria-label="Show">
            <button aria-pressed={tab === 'record'} onClick={() => setTab('record')}>Record</button>
            {access.hr ? <button aria-pressed={tab === 'salary'} onClick={() => setTab('salary')}>Salary</button> : null}
            <button aria-pressed={tab === 'work'} onClick={() => setTab('work')}>Tasks and KPIs</button>
            <button aria-pressed={tab === 'files'} onClick={() => setTab('files')}>Contracts and files</button>
          </div>
          {tab === 'record' ? (access.hr && p.status !== 'terminated' ? (
            <form id={`person-${id}`} aria-label={`Edit ${p.fullName}`} style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => { ev.preventDefault(); void act.run(() => api.call('PATCH', `/hr/employees/${id}`, { ...readPerson(new FormData(ev.currentTarget)), status: String(new FormData(ev.currentTarget).get('status')) }), done); }}>
              <PersonFields e={p} jobs={jobs} people={people} withSalary={false} />
              <label>Status<select name="status" defaultValue={p.status}><option value="onboarding">Onboarding</option><option value="active">Active</option><option value="on_leave">On leave</option><option value="notice">Serving notice</option></select></label>
              <p className="muted small">ID number on file: {p.idNumber || 'none'}. {p.userId ? 'Linked to their console account.' : 'No console account.'}</p>
            </form>
          ) : (
            <dl className="fin-dl">
              <dt>Email</dt><dd>{p.email}</dd><dt>Phone</dt><dd>{p.phone || '—'}</dd><dt>Department</dt><dd>{p.department}</dd><dt>Place of work</dt><dd>{p.workLocation || '—'}</dd>
              <dt>Hours</dt><dd>{p.hoursPerWeek} a week</dd><dt>Leave</dt><dd>{p.leaveDays} days a year</dd>{p.terminatedOn ? <><dt>Left</dt><dd>{p.terminatedOn}: {p.terminationReason}</dd></> : null}
              {p.reports.length ? <><dt>Team</dt><dd>{p.reports.map((r) => r.fullName).join(', ')}</dd></> : null}
            </dl>
          )) : null}
          {tab === 'salary' && access.hr ? <Salary p={p} onChanged={done} /> : null}
          {tab === 'work' ? (
            <>
              <p className="fin-cat-h">Open tasks</p>
              {p.tasks.filter((t) => t.status !== 'done').length ? <ul className="tasklist">{p.tasks.filter((t) => t.status !== 'done').map((t) => <li key={t.id}><b>{t.title}</b><span>{t.dueDate ? `due ${t.dueDate}` : 'no date'}</span><Pill map={PRIORITY} value={t.priority} /><Pill map={TASK_STATUS} value={t.status} /></li>)}</ul> : <p className="muted small">None.</p>}
              <p className="fin-cat-h">KPIs</p>
              {p.kpis.length ? <div className="tblw" tabIndex={0}><table><thead><tr><th>Period</th><th>KPI</th><th className="num">Target</th><th className="num">Actual</th></tr></thead><tbody>{p.kpis.map((k) => <tr key={k.id}><td>{k.period}</td><td>{k.name}{k.direction === 'lower' ? <small>Lower is better</small> : null}</td><td className="num">{k.target}{k.unit}</td><td className="num">{k.actual ?? '—'}{k.actual !== null ? k.unit : ''}</td></tr>)}</tbody></table></div> : <p className="muted small">None set.</p>}
              <Link className="btn ghost sm" href={`/hr/performance?employee=${p.id}`}>Manage tasks and KPIs</Link>
            </>
          ) : null}
          {tab === 'files' ? <Files p={p} onChanged={done} /> : null}
          {act.error ? <p className="error" role="alert">{act.error}</p> : null}
        </>
      )}</Loaded>
    </Drawer>
  );
}

function Salary({ p, onChanged }: { p: Detail; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [amount, setAmount] = useState('');
  const [period, setPeriod] = useState('month');
  const [from, setFrom] = useState(today());
  const [reason, setReason] = useState('');
  return (
    <>
      <p className="muted small">Salaries are seen only by HR managers. A change is added from its date; the history is kept.</p>
      {p.salaries.length ? <div className="tblw" tabIndex={0}><table><thead><tr><th>From</th><th className="num">Amount</th><th>Reason</th><th>Recorded by</th></tr></thead><tbody>{p.salaries.map((s) => <tr key={s.id}><td>{s.effectiveFrom}</td><td className="num">{rand(s.amountMinor)} {PERIOD[s.period]}</td><td>{s.reason}</td><td>{s.by ?? ''}</td></tr>)}</tbody></table></div> : <p className="note">No salary recorded yet.</p>}
      {p.status !== 'terminated' ? (
        <div className="form">
          <label>New salary (R)<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label>Paid<select value={period} onChange={(e) => setPeriod(e.target.value)}><option value="month">Monthly</option><option value="year">Annually</option><option value="hour">Hourly</option></select></label>
          <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>Reason<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Annual review" /></label>
          <div><button className="btn sm" disabled={pending || !toCents(amount)} onClick={() => void run(() => api.call('POST', `/hr/employees/${p.id}/salary`, { amountMinor: toCents(amount), period, effectiveFrom: from, reason }), () => { setAmount(''); setReason(''); onChanged(); })}>Record the change</button></div>
        </div>
      ) : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </>
  );
}

function Files({ p, onChanged }: { p: Detail; onChanged: () => void }) {
  const { api } = useAdmin();
  const access = usePeopleAccess();
  const { run, pending, error } = useRun();
  const [title, setTitle] = useState('');
  const kind = useMemo(() => ({ permanent: 'employment_permanent', part_time: 'employment_permanent', fixed_term: 'employment_fixed_term', intern: 'internship', contractor: 'contractor' } as Record<string, string>)[p.employmentType] ?? 'employment_permanent', [p.employmentType]);
  return (
    <>
      <p className="fin-cat-h">Contracts</p>
      {p.contracts.length ? <ul className="tasklist">{p.contracts.map((c) => <li key={c.id}><Link href={`/legal?open=${c.id}`}><b>{c.number}</b> {c.title}</Link><Pill map={CONTRACT_STATUS} value={c.status} />{c.signedOn ? <span>signed {c.signedOn}</span> : null}</li>)}</ul> : <p className="muted small">None yet.</p>}
      {access.hr && p.status !== 'terminated' ? <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('POST', '/legal/contracts', { kind, counterpartyType: 'employee', employeeId: p.id, startDate: p.startDate, endDate: p.endDate }), onChanged)}><Icon name="doc" />Draft a contract of employment</button> : null}
      {access.hr ? (
        <>
          <p className="fin-cat-h">Files (encrypted; HR only)</p>
          {p.documents.length ? <ul className="tasklist">{p.documents.map((d) => <li key={d.id}><a href={api.url(`/data-room/documents/${d.id}`)}><Icon name="doc" /> {d.title}</a><span>{d.fileName} · {d.created}</span></li>)}</ul> : <p className="muted small">None.</p>}
          <div className="row">
            <input style={{ maxWidth: 240 }} placeholder="What it is (ID copy, CV, certificate)" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="File title" />
            <label className="btn ghost sm fin-file"><Icon name="upload" />Upload<input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.txt" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(async () => { await api.call('POST', '/data-room/documents', { category: 'hr', title: title || f.name, fileName: f.name, mime: f.type || 'application/pdf', data: await fileToBase64(f), employeeId: p.id, confidentiality: 'restricted' }); setTitle(''); }, onChanged); }} /></label>
          </div>
        </>
      ) : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </>
  );
}
