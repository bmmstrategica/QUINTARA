'use client';

/**
 * The Admin & HR dashboard: headcount and its movement, open vacancies and the hiring pipeline, payroll (for HR
 * managers), probation and contracts ending, and every person's tasks and KPIs for the quarter.
 */
import Link from 'next/link';
import { Icon } from '@/components/shell';
import { Loaded, useLoad } from '@/lib/admin';
import { DivisionHeader, initials, Pill, PRIORITY, rand, STAGES, TASK_STATUS, usePeopleAccess } from '@/lib/people';

interface Dashboard {
  period: string; money: boolean; myEmployeeId: string | null;
  kpis: { headcount: number; joiners90: number; leavers90: number; openVacancies: number; payrollMonthlyMinor: number | null; tasksOpen: number; tasksOverdue: number; tasksDone30: number; tasksBlocked: number; kpiAttainment: number | null; contractsPending: number };
  departments: { department: string; headcount: number }[];
  pipeline: Record<string, number>;
  probationEnding: { id: string; name: string; ends: string }[];
  contractsEnding: { id: string; name: string; ends: string }[];
  dueSoon: { id: string; title: string; priority: string; status: string; dueDate: string; employee: string; employeeId: string }[];
  people: { id: string; name: string; title: string; department: string; status: string; openTasks: number; overdue: number; done30: number; kpiAttainment: number | null; kpiCount: number }[];
}

const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);

export default function HrDashboardPage() {
  const state = useLoad((api) => api.call<Dashboard>('GET', '/hr/dashboard'));
  return <Loaded state={state}>{(d) => <Dash d={d} />}</Loaded>;
}

function Dash({ d }: { d: Dashboard }) {
  const access = usePeopleAccess();
  const top = Math.max(1, ...d.departments.map((x) => x.headcount));
  const active = STAGES.filter(([k]) => !['hired', 'rejected', 'withdrawn'].includes(k));
  const pipeTop = Math.max(1, ...active.map(([k]) => d.pipeline[k] ?? 0));
  return (
    <>
      <DivisionHeader division="hr" title="Admin & Human Resources" lede="The people of Quintara: who they are, what they are working on, how they are doing, and who is joining."
        actions={access.hr ? <><Link className="btn ghost sm" href="/hr/recruitment"><Icon name="inbox" />Recruitment</Link><Link className="btn gold sm" href="/hr/people?new=1"><Icon name="plus" />Add a person</Link></> : null} />
      <div className="grid g4 kpis">
        <Link className="kpi" href="/hr/people"><span className="lb"><Icon name="users" />People</span><span className="v">{d.kpis.headcount}</span><span className="d"><b>+{d.kpis.joiners90}</b> joined, {d.kpis.leavers90} left in 90 days</span></Link>
        <Link className="kpi" href="/hr/recruitment"><span className="lb"><Icon name="inbox" />Open positions</span><span className="v">{d.kpis.openVacancies}</span><span className="d">{active.reduce((n, [k]) => n + (d.pipeline[k] ?? 0), 0)} candidates in progress</span></Link>
        <Link className="kpi" href="/hr/performance"><span className="lb"><Icon name="check" />Open tasks</span><span className="v">{d.kpis.tasksOpen}</span><span className="d">{d.kpis.tasksOverdue ? <b className="dn">{d.kpis.tasksOverdue} overdue</b> : 'None overdue'} · {d.kpis.tasksDone30} done in 30 days</span></Link>
        {d.money ? <Link className="kpi" href="/hr/people"><span className="lb"><Icon name="card" />Monthly payroll</span><span className="v fin-v">{rand(d.kpis.payrollMonthlyMinor)}</span><span className="d">Current salaries, before employer costs</span></Link>
          : <Link className="kpi" href="/hr/performance"><span className="lb"><Icon name="chart" />KPI attainment</span><span className="v">{pct(d.kpis.kpiAttainment)}</span><span className="d">{d.period}, weighted</span></Link>}
      </div>

      <div className="grid g21">
        <section className="card" aria-labelledby="hr-people">
          <div className="card-h"><h3 id="hr-people">Tasks and KPIs by person</h3><span className="tag plain">{d.period}</span>{d.money ? <span className="tag plain">KPI attainment {pct(d.kpis.kpiAttainment)}</span> : null}</div>
          {d.people.length ? (
            <div className="tblw" tabIndex={0}><table>
              <thead><tr><th scope="col">Person</th><th className="num" scope="col">Open</th><th className="num" scope="col">Overdue</th><th className="num" scope="col">Done, 30 days</th><th scope="col">KPIs</th></tr></thead>
              <tbody>{d.people.map((p) => (
                <tr key={p.id}>
                  <td><Link className="who plain" href={`/hr/people?open=${p.id}`}><span className="av" aria-hidden="true">{initials(p.name)}</span><span><b>{p.name}{p.id === d.myEmployeeId ? ' (you)' : ''}</b><small>{p.title} · {p.department}</small></span></Link></td>
                  <td className="num">{p.openTasks}</td><td className={`num${p.overdue ? ' neg' : ''}`}>{p.overdue}</td><td className="num">{p.done30}</td>
                  <td>{p.kpiCount ? <span className="kpibar" title={`${pct(p.kpiAttainment)} of target`}><i style={{ width: `${Math.min(100, (p.kpiAttainment ?? 0) / 1.5 * 100)}%` }} className={p.kpiAttainment !== null && p.kpiAttainment < 0.8 ? 'low' : ''} /><b>{pct(p.kpiAttainment)}</b></span> : <span className="muted small">None set</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="empty">No one is on the books yet. {access.hr ? <Link href="/hr/people?new=1">Add the first person</Link> : null}</p>}
        </section>
        <section className="card" aria-labelledby="hr-due">
          <div className="card-h"><h3 id="hr-due">Due this week</h3><Link className="btn ghost sm" href="/hr/performance">All tasks</Link></div>
          {d.dueSoon.length ? (
            <div className="att">{d.dueSoon.map((t) => (
              <Link key={t.id} href={`/hr/performance?employee=${t.employeeId}`}>
                <span className={`ai${t.dueDate < new Date().toISOString().slice(0, 10) ? ' bad' : ''}`}><Icon name="check" /></span>
                <span><b>{t.title}</b><small>{t.employee} · due {t.dueDate} · <Pill map={PRIORITY} value={t.priority} /> <Pill map={TASK_STATUS} value={t.status} /></small></span>
              </Link>
            ))}</div>
          ) : <p className="empty">Nothing due in the next seven days.</p>}
        </section>
      </div>

      <div className="grid g3">
        <section className="card">
          <div className="card-h"><h3>By department</h3></div>
          {d.departments.length ? <div className="hbars">{d.departments.map((x) => <div key={x.department}><span>{x.department}</span><i style={{ width: `${(x.headcount / top) * 100}%` }} /><b>{x.headcount}</b></div>)}</div> : <p className="empty">No one yet.</p>}
        </section>
        <section className="card">
          <div className="card-h"><h3>Hiring pipeline</h3><Link className="btn ghost sm" href="/hr/recruitment">Open</Link></div>
          <div className="hbars">{active.map(([k, l]) => <div key={k}><span>{l}</span><i style={{ width: `${((d.pipeline[k] ?? 0) / pipeTop) * 100}%` }} /><b>{d.pipeline[k] ?? 0}</b></div>)}</div>
          <p className="muted small">{d.pipeline.hired ?? 0} hired from open vacancies.</p>
        </section>
        <section className="card">
          <div className="card-h"><h3>Coming up</h3></div>
          <ul className="fin-controls" style={{ listStyle: 'none', paddingLeft: 0 }}>
            {d.probationEnding.map((p) => <li key={`p${p.id}`}><Link href={`/hr/people?open=${p.id}`}>{p.name}</Link>: probation ends {p.ends}</li>)}
            {d.contractsEnding.map((p) => <li key={`c${p.id}`}><Link href={`/hr/people?open=${p.id}`}>{p.name}</Link>: fixed term ends {p.ends}</li>)}
            {d.kpis.contractsPending ? <li><Link href="/legal?status=draft">{d.kpis.contractsPending} staff contract{d.kpis.contractsPending === 1 ? '' : 's'} to finalise and sign</Link></li> : null}
            {!d.probationEnding.length && !d.contractsEnding.length && !d.kpis.contractsPending ? <li className="muted">Nothing in the next 60 days.</li> : null}
          </ul>
        </section>
      </div>
    </>
  );
}
