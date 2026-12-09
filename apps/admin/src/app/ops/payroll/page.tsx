'use client';

/**
 * Payroll: each month prepared from current salaries (and commission on revenue received), with PAYE, UIF and SDL
 * worked out under the confirmed SARS tables; gross pay, deductions, net pay and employer cost shown apart; authorised
 * by a second person before anyone is paid, then recorded in the Finance Centre. Payslips, the payroll summary
 * (EMP201) and the departmental cost report download as Quintara documents. The staffing budget sits alongside.
 */
import { moneyText } from '@quintara/domain';
import { useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Empty, formObject, OpsHeader, rands, rands2, Status, useOpsAccess } from '@/lib/ops';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default function PayrollPage() {
  const batches = useLoad((api) => api.call<Row[]>('GET', '/hr/payroll/batches'));
  const budget = useLoad((api) => api.call<Row | null>('GET', '/hr/payroll/budget'));
  const years = useLoad((api) => api.call<Row[]>('GET', '/hr/payroll/tax-years'));
  const access = useOpsAccess();
  const { api } = useAdmin();
  const act = useRun();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const reload = () => { batches.reload(); budget.reload(); years.reload(); };
  return (
    <>
      <OpsHeader kick="Admin & Human Resources" title="Payroll" lede="Prepared by one person, authorised by another, then paid. PAYE, UIF and SDL under South African law; every run recorded in the Finance Centre."
        actions={<><a className="btn ghost sm" href={api.url('/hr/payroll/department-costs.pdf')}><Icon name="download" />Departmental cost report</a><a className="btn ghost sm" href={api.url('/ops/documents/budget')}><Icon name="doc" />Staffing budget</a>{access.prepare ? <button type="button" className="btn gold sm" onClick={() => setAdding(true)}><Icon name="plus" />Prepare a payroll</button> : null}</>} />
      <Loaded state={budget}>{(b) => b ? (
        <div className="grid g4 kpis">
          <div className="kpi"><span className="lb"><Icon name="card" />Monthly gross budget</span><span className="v fin-v">{rands(b.plan.monthly.grossMinor)}</span><span className="d">Net to employees {rands(b.plan.monthly.netMinor)}</span></div>
          <div className="kpi"><span className="lb"><Icon name="chart" />Monthly employer cost</span><span className="v fin-v">{rands(b.plan.monthly.employerCostMinor)}</span><span className="d">PAYE {rands2(b.plan.monthly.payeMinor)} · UIF {rands2(b.plan.monthly.uifEmployeeMinor + b.plan.monthly.uifEmployerMinor)} · SDL {rands2(b.plan.monthly.sdlMinor)}</span></div>
          <div className="kpi"><span className="lb"><Icon name="trend" />Annual budget</span><span className="v fin-v">{rands(b.plan.annual.grossMinor)}</span><span className="d">Employer cost {rands(b.plan.annual.employerCostMinor)}</span></div>
          <div className="kpi"><span className="lb"><Icon name="check" />Paid this tax year</span><span className="v fin-v">{rands(b.actual.gross)}</span><span className="d">{b.actual.months} month(s) · employer cost {rands(b.actual.employerCost)} · {b.taxYear}</span></div>
        </div>
      ) : null}</Loaded>
      {act.error ? <p className="error" role="alert">{act.error}</p> : null}
      <div className="grid g21">
        <section className="card">
          <div className="card-h"><h3>Payroll runs</h3></div>
          <Loaded state={batches}>{(list) => list.length ? (
            <div className="tblw"><table><thead><tr><th>Month</th><th>Status</th><th className="num">People</th><th className="num">Gross</th><th className="num">Net pay</th><th className="num">Employer cost</th></tr></thead>
              <tbody>{list.map((x) => <tr key={x.id} onClick={() => setOpen(x.id)} style={{ cursor: 'pointer' }}><td><b>{x.period}</b><small className="muted"> · pays {x.payDate}</small></td><td><Status value={x.status} /></td><td className="num">{x.headcount}</td><td className="num">{rands(x.gross)}</td><td className="num">{rands(x.net)}</td><td className="num">{rands(x.employerCost)}</td></tr>)}</tbody></table></div>
          ) : <Empty>No payroll prepared yet.</Empty>}</Loaded>
        </section>
        <section className="card">
          <div className="card-h"><h3>Tax tables</h3></div>
          <Loaded state={years}>{(list) => (
            <div className="rows">{list.map((y) => (
              <div key={y.yearLabel} className="ops-brief">
                <p className="row"><b>{y.yearLabel}</b>{y.verified ? <span className="tag ok">Confirmed {y.verifiedAt}{y.verifiedBy ? ` by ${y.verifiedBy}` : ''}</span> : <span className="tag warn">To confirm</span>}</p>
                <small className="muted">{y.startsOn} to {y.endsOn} · primary rebate {moneyText(y.table.rebates.primary * 100)} · UIF {y.table.uifRatePct}% to {rands(y.table.uifCeilingMonthlyMinor)} a month · SDL {y.table.sdlRatePct}%{y.table.coidaRatePct ? ` · COIDA ${y.table.coidaRatePct}%` : ''}</small>
                {y.note ? <p className="muted small">{y.note}</p> : null}
                <details><summary className="small">Brackets</summary><table><tbody>{y.table.brackets.map((br: Row, i: number) => <tr key={i}><td>{br.upTo ? `to ${moneyText(br.upTo * 100)}` : 'above'}</td><td className="num">{moneyText(br.base * 100)} + {br.rate}%</td></tr>)}</tbody></table></details>
                {!y.verified && access.authorise ? <button type="button" className="btn sm" disabled={act.pending} onClick={() => void act.run(() => api.call('POST', `/hr/payroll/tax-years/${y.yearLabel}/verify`), reload)}>I have checked these against SARS</button> : null}
              </div>
            ))}</div>
          )}</Loaded>
        </section>
      </div>
      {adding ? <NewBatch onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); reload(); setOpen(id); }} /> : null}
      {open ? <BatchDrawer id={open} onClose={() => setOpen(null)} onChanged={reload} /> : null}
    </>
  );
}

function NewBatch({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const month = new Date().toISOString().slice(0, 7);
  return (
    <Drawer kicker="Payroll" title="Prepare a payroll" onClose={onClose} footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="new-pay" disabled={pending}>{pending ? 'Calculating' : 'Prepare'}</button></>}>
      <form id="new-pay" style={{ display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void run(async () => onDone((await api.call<{ id: string }>('POST', '/hr/payroll/batches', { period: f.period, payDate: f.payDate, note: f.note })).id)); }}>
        <div className="f2"><label>Month<input name="period" type="month" required defaultValue={month} /></label><label>Pay date<input name="payDate" type="date" required defaultValue={`${month}-25`} /></label></div>
        <label>Note<input name="note" /></label>
        <p className="muted small">Everyone employed that month with a salary is included, with commission on revenue received under an approved plan. You can recalculate while it is a draft.</p>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}

function BatchDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const state = useLoad((api) => api.call<Row>('GET', `/hr/payroll/batches/${id}`), [id]);
  const { api, session } = useAdmin();
  const access = useOpsAccess();
  const { run, pending, error } = useRun();
  const done = () => { state.reload(); onChanged(); };
  const go = (path: string, body?: unknown) => run(() => api.call('POST', `/hr/payroll/batches/${id}/${path}`, body), done);
  return (
    <Drawer kicker="Payroll" title={state.data ? `Payroll ${state.data.period}` : 'Payroll'} wide onClose={onClose}
      footer={state.data ? <>
        <a className="btn ghost" href={api.url(`/hr/payroll/batches/${id}/summary.pdf`)}><Icon name="download" />Summary (EMP201)</a>
        <span className="sp" />
        {state.data.status === 'draft' && access.prepare ? <><button type="button" className="btn ghost" disabled={pending} onClick={() => void go('recalculate')}>Recalculate</button><button type="button" className="btn ghost" disabled={pending} onClick={() => { if (confirm('Cancel this payroll?')) void run(() => api.call('DELETE', `/hr/payroll/batches/${id}`), () => { onChanged(); onClose(); }); }}>Cancel</button><button type="button" className="btn" disabled={pending} onClick={() => void go('submit')}>Submit for authorisation</button></> : null}
        {state.data.status === 'submitted' && access.authorise ? <><button type="button" className="btn ghost" disabled={pending} onClick={() => { const reason = prompt('What needs correcting?'); if (reason) void go('return', { reason }); }}>Return</button><button type="button" className="btn gold" disabled={pending || state.data.preparedById === session.userId} title={state.data.preparedById === session.userId ? 'You prepared this payroll' : undefined} onClick={() => void go('authorise')}>Authorise</button></> : null}
        {state.data.status === 'authorised' && access.authorise ? <button type="button" className="btn gold" disabled={pending} onClick={() => void go('paid', { paidOn: new Date().toISOString().slice(0, 10) })}>Mark as paid</button> : null}
      </> : undefined}>
      <Loaded state={state}>{(b) => (
        <div style={{ display: 'grid', gap: 16 }}>
          <p className="row"><Status value={b.status} /><span className="tag plain">Pays {b.payDate}</span><span className="tag plain">Tax year {b.taxYear}</span>{b.preparedBy ? <span className="tag plain">Prepared by {b.preparedBy}</span> : null}{b.authorisedBy ? <span className="tag ok">Authorised by {b.authorisedBy}</span> : null}{b.financeRunId ? <span className="tag ok">In the Finance Centre</span> : null}</p>
          {b.note ? <p className="muted small">{b.note}</p> : null}
          <div className="tblw"><table>
            <thead><tr><th>Employee</th><th className="num">Gross</th><th className="num">PAYE</th><th className="num">UIF</th><th className="num">Net pay</th><th className="num">Employer UIF + SDL</th><th className="num">Employer cost</th><th /></tr></thead>
            <tbody>{(b.slips as Row[]).map((s) => <tr key={s.id}><td><b>{s.name}</b><small className="muted"> · {s.title}{s.commission ? ` · commission ${rands(s.commission)}` : ''}</small></td><td className="num">{rands2(s.gross)}</td><td className="num">{rands2(s.paye)}</td><td className="num">{rands2(s.uifEmployee)}</td><td className="num"><b>{rands2(s.net)}</b></td><td className="num">{rands2(s.uifEmployer + s.sdl)}</td><td className="num">{rands2(s.employerCost)}</td>
              <td><a className="btn ghost sm" href={api.url(`/hr/payroll/payslips/${s.id}/pdf`)} aria-label={`Payslip for ${s.name}`}><Icon name="download" /></a></td></tr>)}
              <tr className="tot"><td><b>Total</b></td><td className="num"><b>{rands2(b.gross)}</b></td><td className="num">{rands2(b.paye)}</td><td className="num">{rands2(b.uifEmployee)}</td><td className="num"><b>{rands2(b.net)}</b></td><td className="num">{rands2(b.uifEmployer + b.sdl)}</td><td className="num"><b>{rands2(b.employerCost)}</b></td><td /></tr>
            </tbody>
          </table></div>
          <div className="f2">
            <div className="ops-brief"><p className="ops-kick">Due to SARS (EMP201) by the 7th</p><p>PAYE {rands2(b.paye)} · UIF {rands2(b.uifEmployee + b.uifEmployer)} · SDL {rands2(b.sdl)}</p><b>{rands2(b.paye + b.uifEmployee + b.uifEmployer + b.sdl)}</b></div>
            <div className="ops-brief"><p className="ops-kick">By department</p>{(b.byDepartment as Row[]).map((d) => <p key={d.department} className="small">{d.department}: {rands(d.gross)} gross, {rands(d.employerCost)} cost</p>)}</div>
          </div>
          {error ? <p className="error" role="alert">{error}</p> : null}
        </div>
      )}</Loaded>
    </Drawer>
  );
}
