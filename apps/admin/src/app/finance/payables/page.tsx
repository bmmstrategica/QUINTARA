'use client';

/**
 * Receivables, payables and payroll. Invoices to partners and sponsors, and suppliers' bills, are entered here; each
 * posts through a journal that a second person approves, then is settled from a bank account. Payroll is entered as
 * the month's totals (gross, PAYE, UIF, SDL), which post to the ledger and feed the EMP201 report.
 */
import { useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { DIVISIONS, divisionLabel, FinanceHeader, rand, Status, toCents, useFinanceAccess } from '@/lib/finance';
import type { Settings } from '@/lib/finance';

interface Invoice { id: string; kind: 'receivable' | 'payable'; number: string; counterparty: string; issueDate: string; dueDate: string; description: string | null; account: string; accountName: string; division: string; net: number; vat: number; total: number; paid: number; status: string; journalId: string | null; journalStatus: string | null; daysOverdue: number; documents: number }
interface Run { id: string; period: string; payDate: string; headcount: number; gross: number; paye: number; uifEmployee: number; uifEmployer: number; sdl: number; other: number; journalStatus: string | null; journalNumber: string | null }

export default function PayablesPage() {
  const access = useFinanceAccess();
  const [tab, setTab] = useState<'receivable' | 'payable' | 'payroll'>('payable');
  const invoices = useLoad((a) => (tab === 'payroll' ? Promise.resolve([] as Invoice[]) : a.finance<Invoice[]>('GET', `/invoices?kind=${tab}`)), [tab]);
  const payroll = useLoad((a) => (tab === 'payroll' ? a.finance<Run[]>('GET', '/payroll') : Promise.resolve([] as Run[])), [tab]);
  const settings = useLoad((a) => a.finance<Settings>('GET', '/settings'));
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<Invoice | null>(null);
  const { api } = useAdmin();
  const act = useRun();
  return (
    <>
      <FinanceHeader title="Invoices, bills and payroll" lede="What is owed to Quintara and what Quintara owes, with their due dates, and the monthly payroll for SARS."
        actions={access.post ? <button className="btn gold sm" onClick={() => setCreating(true)}><Icon name="plus" />{tab === 'payroll' ? 'Record payroll' : tab === 'receivable' ? 'New invoice' : 'New bill'}</button> : null} />
      <div className="seg" role="group" aria-label="Show"><button aria-pressed={tab === 'payable'} onClick={() => setTab('payable')}>Bills (payables)</button><button aria-pressed={tab === 'receivable'} onClick={() => setTab('receivable')}>Invoices (receivables)</button><button aria-pressed={tab === 'payroll'} onClick={() => setTab('payroll')}>Payroll</button></div>
      {act.error ? <p className="error" role="alert">{act.error}</p> : null}
      {tab !== 'payroll' ? (
        <Loaded state={invoices}>{(list) => {
          const open = list.filter((i) => i.status === 'approved');
          const outstanding = open.reduce((s, i) => s + i.total - i.paid, 0), overdue = open.filter((i) => i.daysOverdue > 0).reduce((s, i) => s + i.total - i.paid, 0);
          return (
            <>
              <div className="stats">
                <div className="stat"><span>{tab === 'payable' ? 'Owed to suppliers' : 'Owed to Quintara'}</span><b>{rand(outstanding, 0)}</b></div>
                <div className="stat"><span>Overdue</span><b>{rand(overdue, 0)}</b></div>
                <div className="stat"><span>Awaiting approval</span><b>{list.filter((i) => i.status === 'draft').length}</b></div>
              </div>
              <div className="tblw" tabIndex={0}><table>
                <thead><tr><th scope="col">Number</th><th scope="col">{tab === 'payable' ? 'Supplier' : 'Customer'}</th><th scope="col">Issued</th><th scope="col">Due</th><th scope="col">Account</th><th className="num" scope="col">Total</th><th className="num" scope="col">Outstanding</th><th scope="col">Status</th><th scope="col" /></tr></thead>
                <tbody>{list.length ? list.map((i) => (
                  <tr key={i.id}>
                    <td><b>{i.number}</b>{i.description ? <small>{i.description}</small> : null}</td><td>{i.counterparty}</td><td>{i.issueDate}</td>
                    <td>{i.dueDate}{i.status === 'approved' && i.daysOverdue > 0 ? <small className="neg">{i.daysOverdue} days overdue</small> : null}</td>
                    <td>{i.account} {i.accountName}<small>{divisionLabel(i.division)}</small></td>
                    <td className="num">{rand(i.total)}{i.vat ? <small>VAT {rand(i.vat)}</small> : null}</td><td className="num">{rand(i.total - i.paid)}</td>
                    <td>{i.status === 'draft' ? <Status value="submitted" /> : <Status value={i.status} />}</td>
                    <td><div className="row">
                      {access.post && i.status === 'approved' ? <button className="btn sm" onClick={() => setPaying(i)}>{i.kind === 'payable' ? 'Pay' : 'Receive'}</button> : null}
                      {access.approve && i.status !== 'void' && i.paid === 0 ? <button className="btn ghost sm" disabled={act.pending} onClick={() => { const reason = window.prompt('Why is this being voided?'); if (reason && reason.trim().length >= 3) void act.run(() => api.finance('POST', `/invoices/${i.id}/void`, { reason }), invoices.reload); }}>Void</button> : null}
                    </div></td>
                  </tr>
                )) : <tr><td colSpan={9} className="muted">Nothing yet.</td></tr>}</tbody>
              </table></div>
              <p className="muted small">A new {tab === 'payable' ? 'bill' : 'invoice'} posts once its journal is approved under Ledger, by someone other than the person who entered it.</p>
            </>
          );
        }}</Loaded>
      ) : (
        <Loaded state={payroll}>{(runs) => (
          <div className="tblw" tabIndex={0}><table>
            <thead><tr><th scope="col">Month</th><th scope="col">Paid</th><th className="num" scope="col">People</th><th className="num" scope="col">Gross</th><th className="num" scope="col">PAYE</th><th className="num" scope="col">UIF</th><th className="num" scope="col">SDL</th><th className="num" scope="col">Net pay</th><th scope="col">Journal</th></tr></thead>
            <tbody>{runs.length ? runs.map((r) => (
              <tr key={r.id}><td><b>{r.period}</b></td><td>{r.payDate}</td><td className="num">{r.headcount}</td><td className="num">{rand(r.gross, 0)}</td><td className="num">{rand(r.paye, 0)}</td><td className="num">{rand(r.uifEmployee + r.uifEmployer, 0)}</td><td className="num">{rand(r.sdl, 0)}</td>
                <td className="num">{rand(r.gross - r.paye - r.uifEmployee - r.other, 0)}</td><td>{r.journalStatus ? <Status value={r.journalStatus} /> : null}{r.journalNumber ? <small>{r.journalNumber}</small> : null}</td></tr>
            )) : <tr><td colSpan={9} className="muted">No payroll recorded yet.</td></tr>}</tbody>
          </table></div>
        )}</Loaded>
      )}
      {creating && settings.data ? (tab === 'payroll'
        ? <PayrollDrawer onClose={() => setCreating(false)} onDone={() => { setCreating(false); payroll.reload(); }} />
        : <InvoiceDrawer kind={tab} settings={settings.data} onClose={() => setCreating(false)} onDone={() => { setCreating(false); invoices.reload(); }} />) : null}
      {paying && settings.data ? <PayDrawer invoice={paying} settings={settings.data} onClose={() => setPaying(null)} onDone={() => { setPaying(null); invoices.reload(); }} /> : null}
    </>
  );
}

function InvoiceDrawer({ kind, settings, onClose, onDone }: { kind: 'receivable' | 'payable'; settings: Settings; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const today = new Date().toISOString().slice(0, 10);
  const due = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const [f, setF] = useState({ number: '', counterparty: '', issueDate: today, dueDate: due, description: '', account: '', division: 'corporate', net: '', vat: '' });
  const vatRegistered = settings.entities[0]?.vat_registered ?? false;
  const accounts = settings.accounts.filter((a) => a.is_active && (kind === 'receivable' ? a.type === 'revenue' : a.type === 'expense' || (a.type === 'asset' && a.subtype === 'fixed_asset')));
  const net = toCents(f.net) ?? 0, vat = toCents(f.vat) ?? 0;
  return (
    <Drawer kicker={kind === 'payable' ? 'A supplier’s bill' : 'An invoice from Quintara'} title={kind === 'payable' ? 'New bill' : 'New invoice'} onClose={onClose} footer={<><span className="muted small">Total {rand(net + vat)}</span><div className="row"><button className="btn ghost sm" onClick={onClose}>Cancel</button>
      <button className="btn gold sm" disabled={pending || !f.number || f.counterparty.length < 2 || !f.account || net <= 0} onClick={() => void run(() => api.finance('POST', '/invoices', { kind, ...f, description: f.description || undefined, net, vat }), onDone)}>Send for approval</button></div></>}>
      <div className="form">
        <label>Number<input value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
        <label>{kind === 'payable' ? 'Supplier' : 'Customer'}<input value={f.counterparty} onChange={(e) => setF({ ...f, counterparty: e.target.value })} /></label>
        <label>Issued<input type="date" value={f.issueDate} onChange={(e) => setF({ ...f, issueDate: e.target.value })} /></label>
        <label>Due<input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></label>
        <label>Account<select value={f.account} onChange={(e) => { const a = settings.accounts.find((x) => x.code === e.target.value); setF({ ...f, account: e.target.value, division: a?.division ?? f.division }); }}><option value="">Choose</option>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></label>
        <label>Division<select value={f.division} onChange={(e) => setF({ ...f, division: e.target.value })}>{DIVISIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Amount before VAT (R)<input inputMode="decimal" value={f.net} onChange={(e) => setF({ ...f, net: e.target.value, vat: vatRegistered && toCents(e.target.value) ? ((toCents(e.target.value)! * 0.15) / 100).toFixed(2) : f.vat })} /></label>
        <label>VAT (R)<input inputMode="decimal" value={f.vat} onChange={(e) => setF({ ...f, vat: e.target.value })} /></label>
      </div>
      <label>Description<input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}

function PayDrawer({ invoice: i, settings, onClose, onDone }: { invoice: Invoice; settings: Settings; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [amount, setAmount] = useState(((i.total - i.paid) / 100).toFixed(2));
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const banks = settings.banks.filter((b) => b.active && b.kind !== 'gateway');
  const [bank, setBank] = useState(banks[0]?.id ?? '');
  return (
    <Drawer kicker={`${i.number} · ${i.counterparty}`} title={i.kind === 'payable' ? 'Pay this bill' : 'Record money received'} onClose={onClose} footer={<><span /><div className="row"><button className="btn ghost sm" onClick={onClose}>Cancel</button>
      <button className="btn gold sm" disabled={pending || !bank || !toCents(amount)} onClick={() => void run(() => api.finance('POST', `/invoices/${i.id}/pay`, { date, amount: toCents(amount), bankAccountId: bank }), onDone)}>Record</button></div></>}>
      {banks.length ? null : <p className="note">Add a bank account under Banking first.</p>}
      <div className="form">
        <label>Amount (R)<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Bank account<select value={bank} onChange={(e) => setBank(e.target.value)}>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}

function PayrollDrawer({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const now = new Date();
  const [f, setF] = useState({ period: now.toISOString().slice(0, 7), payDate: now.toISOString().slice(0, 10), headcount: '', gross: '', paye: '', uifEmployee: '', uifEmployer: '', sdl: '', other: '', division: 'corporate' });
  const c = (k: keyof typeof f) => toCents(f[k]) ?? 0;
  // UIF is 1% each side, capped at the ceiling; SDL 1% of payroll. Suggested from gross; edit to the payroll system's figures.
  const suggest = (gross: string) => { const g = toCents(gross) ?? 0; setF((x) => ({ ...x, gross, sdl: g ? (g / 10000).toFixed(2) : x.sdl })); };
  return (
    <Drawer kicker="Payroll for SARS (EMP201)" title="Record a payroll run" onClose={onClose} footer={<><span className="muted small">Net pay {rand(c('gross') - c('paye') - c('uifEmployee') - c('other'))}</span><div className="row"><button className="btn ghost sm" onClick={onClose}>Cancel</button>
      <button className="btn gold sm" disabled={pending || !c('gross')} onClick={() => void run(() => api.finance('POST', '/payroll', { period: f.period, payDate: f.payDate, headcount: Number(f.headcount) || 0, gross: c('gross'), paye: c('paye'), uifEmployee: c('uifEmployee'), uifEmployer: c('uifEmployer'), sdl: c('sdl'), other: c('other'), division: f.division }), onDone)}>Send for approval</button></div></>}>
      <div className="form">
        <label>Month<input type="month" value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })} /></label>
        <label>Paid on<input type="date" value={f.payDate} onChange={(e) => setF({ ...f, payDate: e.target.value })} /></label>
        <label>People paid<input inputMode="numeric" value={f.headcount} onChange={(e) => setF({ ...f, headcount: e.target.value.replace(/\D/g, '') })} /></label>
        <label>Gross pay (R)<input inputMode="decimal" value={f.gross} onChange={(e) => suggest(e.target.value)} /></label>
        <label>PAYE (R)<input inputMode="decimal" value={f.paye} onChange={(e) => setF({ ...f, paye: e.target.value })} /></label>
        <label>UIF, employees (R)<input inputMode="decimal" value={f.uifEmployee} onChange={(e) => setF({ ...f, uifEmployee: e.target.value })} /></label>
        <label>UIF, employer (R)<input inputMode="decimal" value={f.uifEmployer} onChange={(e) => setF({ ...f, uifEmployer: e.target.value })} /></label>
        <label>SDL (R)<input inputMode="decimal" value={f.sdl} onChange={(e) => setF({ ...f, sdl: e.target.value })} /></label>
        <label>Other deductions (R)<input inputMode="decimal" value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} /></label>
        <label>Division<select value={f.division} onChange={(e) => setF({ ...f, division: e.target.value })}>{DIVISIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <p className="muted small">Enter the totals from the payroll system. Individual payslips stay there; nothing personal is kept here.</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}
