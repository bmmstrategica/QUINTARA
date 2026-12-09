'use client';

/**
 * Governance: closing and locking months, the company's statutory and tax details (CIPC, SARS, VAT), exchange rates,
 * the cap table and funding rounds, supporting documents (encrypted), and the controls that keep the books honest:
 * the ledger's hash chain, segregation of duties and who may do what.
 */
import { useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { FinanceHeader, rand, Status, toCents, useFinanceAccess } from '@/lib/finance';
import type { Entity, Settings } from '@/lib/finance';

type Tab = 'periods' | 'company' | 'cap' | 'documents' | 'controls';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function GovernancePage() {
  const [tab, setTab] = useState<Tab>('periods');
  return (
    <>
      <FinanceHeader title="Governance" lede="Period close, statutory and tax settings, the cap table, supporting documents and the controls over the books. Aligned with the Companies Act, SARS, POPIA and IFRS for SMEs." />
      <div className="seg" role="group" aria-label="Show">
        {([['periods', 'Periods'], ['company', 'Company and tax'], ['cap', 'Cap table'], ['documents', 'Documents'], ['controls', 'Controls']] as [Tab, string][]).map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'periods' ? <Periods /> : tab === 'company' ? <Company /> : tab === 'cap' ? <CapTable /> : tab === 'documents' ? <Documents /> : <Controls />}
    </>
  );
}

function Periods() {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const state = useLoad((a) => a.finance<{ entityId: string; periods: { period: string; status: string; changed: string | null; by: string | null; posted: number; pending: number; unmatched: number }[] }>('GET', '/periods'));
  const act = useRun();
  const set = (period: string, status: string, message: string) => window.confirm(message) && void act.run(() => api.finance('PUT', `/periods/${period}`, { status, entityId: state.data?.entityId }), state.reload);
  return (
    <Loaded state={state}>{(p) => (
      <section className="card">
        <div className="card-h"><h3>Accounting periods</h3><span className="tag plain">Close a month once reconciled; lock it when the books are final</span></div>
        {act.error ? <p className="error" role="alert">{act.error}</p> : null}
        <div className="tblw" tabIndex={0}><table>
          <thead><tr><th scope="col">Month</th><th scope="col">Status</th><th className="num" scope="col">Journals</th><th className="num" scope="col">Awaiting approval</th><th className="num" scope="col">Bank lines to match</th><th scope="col">Changed</th><th scope="col" /></tr></thead>
          <tbody>{p.periods.map((x) => (
            <tr key={x.period}>
              <td><b>{x.period}</b></td><td><Status value={x.status} /></td><td className="num">{x.posted}</td><td className="num">{x.pending || ''}</td><td className="num">{x.unmatched || ''}</td>
              <td>{x.changed ?? ''}{x.by ? <small>{x.by}</small> : null}</td>
              <td>{access.approve ? <div className="row">
                {x.status === 'open' ? <button className="btn ghost sm" disabled={act.pending} onClick={() => set(x.period, 'closed', `Close ${x.period}? Nothing more can be posted into it until it is reopened.${x.unmatched ? ` ${x.unmatched} bank lines are still to match.` : ''}`)}>Close</button> : null}
                {x.status === 'closed' ? <button className="btn ghost sm" disabled={act.pending} onClick={() => set(x.period, 'open', `Reopen ${x.period}? The reopening is recorded in the audit log.`)}>Reopen</button> : null}
                {x.status === 'closed' ? <button className="btn danger sm" disabled={act.pending} onClick={() => set(x.period, 'locked', `Lock ${x.period}? A locked month can never be reopened: corrections go into a later month.`)}><Icon name="lock" />Lock</button> : null}
              </div> : null}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
    )}</Loaded>
  );
}

function Company() {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const state = useLoad((a) => a.finance<Settings>('GET', '/settings'));
  const [editing, setEditing] = useState<Entity | null>(null);
  const [rate, setRate] = useState({ currency: 'USD', date: new Date().toISOString().slice(0, 10), rate: '', source: 'SARB' });
  const act = useRun();
  return (
    <Loaded state={state}>{(s) => (
      <>
        {s.entities.map((e) => (
          <section className="card" key={e.id}>
            <div className="card-h"><span className="mark"><Icon name="building" /></span><h3>{e.legal_name ?? e.name}</h3><span className="tag plain">{e.code}</span>{access.approve ? <button className="btn ghost sm" onClick={() => setEditing(e)}><Icon name="edit" />Edit</button> : null}</div>
            <dl className="fin-dl">
              <dt>Registration (CIPC)</dt><dd>{e.registration_no ?? <span className="muted">Not set</span>}</dd>
              <dt>Income tax reference</dt><dd>{e.tax_no ?? <span className="muted">Not set</span>}</dd>
              <dt>VAT</dt><dd>{e.vat_registered ? `Registered${e.vat_no ? `, ${e.vat_no}` : ''}, ${e.vat_rate_bp / 100}%` : 'Not registered'}</dd>
              <dt>Corporate income tax</dt><dd>{e.cit_rate_bp / 100}%</dd>
              <dt>Reporting framework</dt><dd>{e.framework}</dd>
              <dt>Financial year end</dt><dd>{MONTHS[e.year_end_month - 1]}</dd>
              <dt>Functional currency</dt><dd>{e.functional_currency}</dd>
              <dt>Cities booked here</dt><dd>{s.markets.filter((m) => m.entityId === e.id || (!m.entityId && e.id === s.entities[0]!.id)).map((m) => m.name).join(', ') || '–'}</dd>
            </dl>
          </section>
        ))}
        <section className="card" id="rates">
          <div className="card-h"><h3>Exchange rates</h3><span className="tag plain">Rand per unit, as published</span>{access.post ? <button className="btn ghost sm" disabled={act.pending} onClick={() => void act.run(() => api.finance('POST', '/rates/ecb'), state.reload)}>Refresh USD and EUR from the ECB</button> : null}</div>
          <p className="note">Quintara works in rand, US dollars and euros. These rates convert figures when someone chooses dollars or euros (the switch at the top of the console, and on the web and mobile apps); converted figures are marked ≈. The ledger, payments and exports stay in their own currency. The ECB rates are read every six hours; a rate entered here for a day is kept.</p>
          <p className="muted small">Payments in other currencies, and QÉRA’s model costs (in US dollars), post at the latest rate on or before their date. A cost waits until a rate exists.</p>
          {s.rates.length ? <div className="tblw" tabIndex={0}><table><thead><tr><th scope="col">Currency</th><th scope="col">Date</th><th className="num" scope="col">Rate</th><th scope="col">Source</th></tr></thead><tbody>{s.rates.map((r) => <tr key={`${r.currency}${r.date}`}><td>{r.currency}</td><td>{r.date}</td><td className="num">{r.rate.toFixed(4)}</td><td>{r.source ?? ''}</td></tr>)}</tbody></table></div> : null}
          {access.post ? (
            <div className="row" style={{ marginTop: 12 }}>
              <input style={{ maxWidth: 90 }} aria-label="Currency" value={rate.currency} maxLength={3} onChange={(e) => setRate({ ...rate, currency: e.target.value.toUpperCase() })} />
              <input style={{ maxWidth: 170 }} type="date" aria-label="Date" value={rate.date} onChange={(e) => setRate({ ...rate, date: e.target.value })} />
              <input style={{ maxWidth: 130 }} aria-label="Rand per unit" placeholder="18.4500" inputMode="decimal" value={rate.rate} onChange={(e) => setRate({ ...rate, rate: e.target.value })} />
              <input style={{ maxWidth: 160 }} aria-label="Source" value={rate.source} onChange={(e) => setRate({ ...rate, source: e.target.value })} />
              <button className="btn ghost sm" disabled={act.pending || !(Number(rate.rate) > 0)} onClick={() => void act.run(() => api.finance('POST', '/rates', { ...rate, rate: Number(rate.rate) }), state.reload)}>Save rate</button>
            </div>
          ) : null}
          {act.error ? <p className="error" role="alert">{act.error}</p> : null}
        </section>
        {editing ? <EntityDrawer entity={editing} markets={s.markets} onClose={() => setEditing(null)} onDone={() => { setEditing(null); state.reload(); }} /> : null}
      </>
    )}</Loaded>
  );
}

function EntityDrawer({ entity: e, markets, onClose, onDone }: { entity: Entity; markets: Settings['markets']; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [f, setF] = useState({ name: e.name, legalName: e.legal_name ?? '', registrationNo: e.registration_no ?? '', taxNo: e.tax_no ?? '', vatNo: e.vat_no ?? '', vatRegistered: e.vat_registered, vatRate: String(e.vat_rate_bp / 100), citRate: String(e.cit_rate_bp / 100), framework: e.framework, yearEndMonth: e.year_end_month });
  return (
    <Drawer kicker="Company and tax" title={e.legal_name ?? e.name} onClose={onClose} footer={<><span /><div className="row"><button className="btn ghost sm" onClick={onClose}>Cancel</button>
      <button className="btn gold sm" disabled={pending} onClick={() => void run(() => api.finance('PUT', `/entities/${e.id}`, { name: f.name, legalName: f.legalName || null, registrationNo: f.registrationNo || null, taxNo: f.taxNo || null, vatNo: f.vatNo || null, vatRegistered: f.vatRegistered, vatRateBp: Math.round(Number(f.vatRate) * 100), citRateBp: Math.round(Number(f.citRate) * 100), framework: f.framework, yearEndMonth: f.yearEndMonth }), onDone)}>Save</button></div></>}>
      <div className="form">
        <label>Trading name<input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} /></label>
        <label>Registered name<input value={f.legalName} onChange={(x) => setF({ ...f, legalName: x.target.value })} placeholder="Quintara (Pty) Ltd" /></label>
        <label>CIPC registration number<input value={f.registrationNo} onChange={(x) => setF({ ...f, registrationNo: x.target.value })} placeholder="2024/123456/07" /></label>
        <label>Income tax reference<input value={f.taxNo} onChange={(x) => setF({ ...f, taxNo: x.target.value })} /></label>
        <label>Framework<select value={f.framework} onChange={(x) => setF({ ...f, framework: x.target.value })}><option>IFRS for SMEs</option><option>IFRS</option></select></label>
        <label>Financial year ends in<select value={f.yearEndMonth} onChange={(x) => setF({ ...f, yearEndMonth: Number(x.target.value) })}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
        <label>Corporate income tax rate (%)<input inputMode="decimal" value={f.citRate} onChange={(x) => setF({ ...f, citRate: x.target.value })} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={f.vatRegistered} onChange={(x) => setF({ ...f, vatRegistered: x.target.checked })} />Registered for VAT</label>
      {f.vatRegistered ? <div className="form">
        <label>VAT number<input value={f.vatNo} onChange={(x) => setF({ ...f, vatNo: x.target.value })} placeholder="4xxxxxxxxx" /></label>
        <label>VAT rate (%)<input inputMode="decimal" value={f.vatRate} onChange={(x) => setF({ ...f, vatRate: x.target.value })} /></label>
      </div> : null}
      <p className="muted small">VAT is split from payments received from the date registration is switched on; earlier payments stay as posted.</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}

interface Cap { classes: { id: string; name: string; parMicro: number; votes: number; preference: number }[]; holders: { id: string; name: string; kind: string; email: string | null }[]; rounds: { id: string; name: string; closedOn: string; instrument: string; preMoney: number | null; useOfFunds: Record<string, number> }[]; issues: { id: string; holder: string; class: string; kind: string; date: string; shares: number; consideration: number; round: string | null; journal: string | null; note: string | null }[] }

function CapTable() {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const state = useLoad((a) => a.finance<Cap>('GET', '/cap-table'));
  const settings = useLoad((a) => a.finance<Settings>('GET', '/settings'));
  const [drawer, setDrawer] = useState<null | 'holder' | 'class' | 'round' | 'issue'>(null);
  const act = useRun();
  const [f, setF] = useState<Record<string, string>>({});
  const v = (k: string) => f[k] ?? '';
  const field = (k: string, label: string, props: Record<string, unknown> = {}) => <label>{label}<input value={v(k)} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} /></label>;
  const close = () => { setDrawer(null); setF({}); };
  const submit = (path: string, body: unknown) => void act.run(() => api.finance('POST', path, body), () => { close(); state.reload(); });
  return (
    <Loaded state={state}>{(c) => {
      const totals = new Map<string, number>();
      for (const i of c.issues) { const sign = i.kind === 'issue' || i.kind === 'transfer_in' ? 1 : i.kind === 'option_grant' ? 0 : -1; totals.set(i.holder, (totals.get(i.holder) ?? 0) + sign * i.shares); }
      const all = [...totals.values()].reduce((s, n) => s + n, 0);
      return (
        <>
          {access.approve ? <div className="row">
            <button className="btn ghost sm" onClick={() => setDrawer('holder')}><Icon name="plus" />Shareholder</button><button className="btn ghost sm" onClick={() => setDrawer('class')}><Icon name="plus" />Share class</button>
            <button className="btn ghost sm" onClick={() => setDrawer('round')}><Icon name="plus" />Funding round</button><button className="btn gold sm" disabled={!c.holders.length || !c.classes.length} onClick={() => setDrawer('issue')}><Icon name="plus" />Record shares</button>
          </div> : null}
          <section className="card">
            <div className="card-h"><h3>Shareholdings</h3><span className="tag plain">{all.toLocaleString('en-ZA')} shares in issue</span></div>
            {totals.size ? <div className="tblw" tabIndex={0}><table><thead><tr><th scope="col">Shareholder</th><th className="num" scope="col">Shares</th><th scope="col">Holding</th></tr></thead>
              <tbody>{[...totals].sort((a, b) => b[1] - a[1]).map(([h, n]) => <tr key={h}><td>{h}</td><td className="num">{n.toLocaleString('en-ZA')}</td><td><span className="cap fin-share"><i style={{ width: `${all ? (n / all) * 100 : 0}%` }} /></span> {all ? ((n / all) * 100).toFixed(2) : '0'}%</td></tr>)}</tbody></table></div> : <p className="empty">No shares recorded yet.</p>}
          </section>
          <section className="card">
            <div className="card-h"><h3>Register of issues and transfers</h3></div>
            {c.issues.length ? <div className="tblw" tabIndex={0}><table><thead><tr><th scope="col">Date</th><th scope="col">Shareholder</th><th scope="col">Class</th><th scope="col">Kind</th><th className="num" scope="col">Shares</th><th className="num" scope="col">Paid</th><th scope="col">Round</th><th scope="col">Journal</th></tr></thead>
              <tbody>{c.issues.map((i) => <tr key={i.id}><td>{i.date}</td><td>{i.holder}</td><td>{i.class}</td><td>{i.kind.replace('_', ' ')}</td><td className="num">{i.shares.toLocaleString('en-ZA')}</td><td className="num">{i.consideration ? rand(i.consideration, 0) : ''}</td><td>{i.round ?? ''}</td><td>{i.journal ?? ''}</td></tr>)}</tbody></table></div> : <p className="empty">Nothing recorded.</p>}
          </section>
          <section className="card">
            <div className="card-h"><h3>Funding rounds</h3></div>
            {c.rounds.length ? <div className="tblw" tabIndex={0}><table><thead><tr><th scope="col">Round</th><th scope="col">Closed</th><th scope="col">Instrument</th><th className="num" scope="col">Pre-money</th><th scope="col">Planned use of funds</th></tr></thead>
              <tbody>{c.rounds.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.closedOn}</td><td>{r.instrument}</td><td className="num">{r.preMoney ? rand(r.preMoney, 0) : ''}</td><td>{Object.entries(r.useOfFunds).map(([k, n]) => `${k} ${rand(n, 0)}`).join(' · ')}</td></tr>)}</tbody></table></div> : <p className="empty">No rounds recorded.</p>}
          </section>
          {act.error && !drawer ? <p className="error" role="alert">{act.error}</p> : null}
          {drawer === 'holder' ? <Drawer kicker="Cap table" title="Add a shareholder" onClose={close} footer={<><span /><button className="btn gold sm" disabled={act.pending || v('name').length < 2} onClick={() => submit('/shareholders', { name: v('name'), kind: v('kind') || 'investor', email: v('email') || undefined })}>Add</button></>}>
            {field('name', 'Name')}<label>Kind<select value={v('kind') || 'investor'} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="founder">Founder</option><option value="investor">Investor</option><option value="employee">Employee</option><option value="trust">Trust</option><option value="other">Other</option></select></label>{field('email', 'Email (optional)')}
            {act.error ? <p className="error" role="alert">{act.error}</p> : null}</Drawer> : null}
          {drawer === 'class' ? <Drawer kicker="Cap table" title="Add a share class" onClose={close} footer={<><span /><button className="btn gold sm" disabled={act.pending || v('name').length < 2} onClick={() => submit('/share-classes', { name: v('name'), parMicro: Math.round(Number(v('par') || 0) * 10000), votes: Number(v('votes') || 1), preference: Number(v('pref') || 1) })}>Add</button></>}>
            {field('name', 'Name (e.g. Ordinary, Preference A)')}{field('par', 'Par value per share (R)', { inputMode: 'decimal', placeholder: '0.0001' })}{field('votes', 'Votes per share', { inputMode: 'numeric' })}{field('pref', 'Liquidation preference (×)', { inputMode: 'decimal' })}
            {act.error ? <p className="error" role="alert">{act.error}</p> : null}</Drawer> : null}
          {drawer === 'round' ? <Drawer kicker="Cap table" title="Add a funding round" onClose={close} footer={<><span /><button className="btn gold sm" disabled={act.pending || v('name').length < 2 || !v('closedOn')} onClick={() => submit('/rounds', { name: v('name'), closedOn: v('closedOn'), instrument: v('instrument') || 'equity', preMoney: toCents(v('preMoney')) ?? undefined,
              useOfFunds: Object.fromEntries(['people', 'marketing', 'technology', 'operations', 'capex'].map((k) => [k, toCents(v(`u_${k}`)) ?? 0]).filter(([, n]) => n)) })}>Add</button></>}>
            <div className="form">{field('name', 'Name (e.g. Seed)')}{field('closedOn', 'Closed on', { type: 'date' })}
              <label>Instrument<select value={v('instrument') || 'equity'} onChange={(e) => setF({ ...f, instrument: e.target.value })}><option value="equity">Equity</option><option value="safe">SAFE</option><option value="convertible">Convertible note</option><option value="loan">Loan</option><option value="grant">Grant</option></select></label>
              {field('preMoney', 'Pre-money valuation (R)', { inputMode: 'decimal' })}</div>
            <p className="fin-cat-h">Planned use of funds (R)</p>
            <div className="form">{field('u_people', 'People')}{field('u_marketing', 'Marketing and acquisition')}{field('u_technology', 'Technology and QÉRA')}{field('u_operations', 'Operations and delivery')}{field('u_capex', 'Equipment and software')}</div>
            {act.error ? <p className="error" role="alert">{act.error}</p> : null}</Drawer> : null}
          {drawer === 'issue' ? <Drawer kicker="Cap table" title="Record shares" onClose={close} footer={<><span /><button className="btn gold sm" disabled={act.pending || !v('holder') || !v('class') || !v('date') || !(Number(v('shares')) > 0)} onClick={() => submit('/share-issues', {
              shareholderId: v('holder'), classId: v('class'), roundId: v('round') || null, kind: v('kind') || 'issue', date: v('date'), shares: Math.round(Number(v('shares'))), consideration: toCents(v('paid')) ?? 0, bankAccountId: v('bank') || null, note: v('note') || undefined })}>Record</button></>}>
            <div className="form">
              <label>Shareholder<select value={v('holder')} onChange={(e) => setF({ ...f, holder: e.target.value })}><option value="">Choose</option>{c.holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
              <label>Class<select value={v('class')} onChange={(e) => setF({ ...f, class: e.target.value })}><option value="">Choose</option>{c.classes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              <label>Kind<select value={v('kind') || 'issue'} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="issue">New issue</option><option value="transfer_in">Transfer in</option><option value="transfer_out">Transfer out</option><option value="buyback">Buy-back</option><option value="option_grant">Option grant</option></select></label>
              <label>Round<select value={v('round')} onChange={(e) => setF({ ...f, round: e.target.value })}><option value="">None</option>{c.rounds.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
              {field('date', 'Date', { type: 'date' })}{field('shares', 'Number of shares', { inputMode: 'numeric' })}{field('paid', 'Amount paid (R)', { inputMode: 'decimal' })}
              <label>Paid into<select value={v('bank')} onChange={(e) => setF({ ...f, bank: e.target.value })}><option value="">Not paid in cash</option>{(settings.data?.banks ?? []).filter((b) => b.kind !== 'gateway').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            </div>
            {field('note', 'Note')}
            <p className="muted small">A new issue paid in cash posts to the bank, share capital (at par) and share premium.</p>
            {act.error ? <p className="error" role="alert">{act.error}</p> : null}</Drawer> : null}
        </>
      );
    }}</Loaded>
  );
}

function Documents() {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const state = useLoad((a) => a.finance<{ id: string; name: string; size: number; category: string; created: string; uploadedBy: string | null; journal: string | null; invoice: string | null; sha256: string }[]>('GET', '/documents'));
  const act = useRun();
  const [category, setCategory] = useState('supporting');
  const upload = (file: File) => void act.run(async () => {
    const data = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] ?? ''); r.onerror = () => reject(new Error('The file could not be read.')); r.readAsDataURL(file); });
    await api.finance('POST', '/documents', { name: file.name, mime: file.type || 'application/pdf', data, category });
  }, state.reload);
  return (
    <section className="card">
      <div className="card-h"><h3>Supporting documents</h3><span className="tag plain">Encrypted at rest; every download is logged</span></div>
      {access.post ? <div className="row">
        <select className="small" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category"><option value="supporting">Supporting</option><option value="statement">Bank statement</option><option value="contract">Contract</option><option value="tax">Tax</option><option value="audit">Audit</option><option value="board">Board</option><option value="other">Other</option></select>
        <label className="btn ghost sm fin-file"><Icon name="upload" />Upload<input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.txt,.xlsx,.xls,.docx" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} /></label>
      </div> : null}
      {act.error ? <p className="error" role="alert">{act.error}</p> : null}
      <Loaded state={state}>{(docs) => docs.length ? (
        <div className="tblw" tabIndex={0}><table><thead><tr><th scope="col">Document</th><th scope="col">Category</th><th scope="col">Linked to</th><th scope="col">Added</th><th scope="col">Fingerprint</th></tr></thead>
          <tbody>{docs.map((d) => <tr key={d.id}><td><a href={api.financeUrl(`/documents/${d.id}`)}><Icon name="doc" /> {d.name}</a><small>{Math.ceil(d.size / 1024)} KB</small></td><td>{d.category}</td><td>{d.journal ?? d.invoice ?? ''}</td><td>{d.created}<small>{d.uploadedBy ?? ''}</small></td><td><code title={d.sha256}>{d.sha256.slice(0, 12)}…</code></td></tr>)}</tbody></table></div>
      ) : <p className="empty">No documents yet.</p>}</Loaded>
    </section>
  );
}

function Controls() {
  const { api } = useAdmin();
  const check = useRun();
  const [result, setResult] = useState<{ ok: boolean; checked: number; brokenAt: string | null; last: string | null } | null>(null);
  return (
    <>
      <section className="card">
        <div className="card-h"><span className="mark"><Icon name="shield" /></span><h3>Ledger integrity</h3>
          <button className="btn ghost sm" disabled={check.pending} onClick={() => void check.run(async () => setResult(await api.finance('GET', '/chain')))}>{check.pending ? 'Checking' : 'Check the chain now'}</button></div>
        <p className="muted">Each posted journal carries a SHA-256 hash of its lines and of the journal before it. Changing anything posted, even directly in the database, breaks the chain from that journal on.</p>
        {result ? <p className={result.ok ? 'note' : 'error'} role="status">{result.ok ? `Intact: ${result.checked} journals checked.` : `Broken at journal ${result.brokenAt}. Investigate before relying on the books.`}</p> : null}
        {check.error ? <p className="error" role="alert">{check.error}</p> : null}
      </section>
      <section className="card">
        <div className="card-h"><h3>Controls in place</h3></div>
        <ul className="fin-controls">
          <li><b>Double entry, enforced by the database.</b> A journal that does not balance cannot be posted.</li>
          <li><b>Immutable once posted.</b> Posted journals and their lines cannot be changed or deleted; mistakes are reversed.</li>
          <li><b>Segregation of duties.</b> A journal, bill or payroll run entered by hand is posted only when someone else approves it; a saved report is approved by someone other than the person who saved it.</li>
          <li><b>Period close.</b> A closed month accepts nothing; a locked month can never be reopened.</li>
          <li><b>Reconciliation.</b> Reports are provisional until their months are closed and every bank line is matched, then reconciled, approved and audited.</li>
          <li><b>Audit trail.</b> Every change, approval, export and document download is in the audit log, itself hash-chained.</li>
          <li><b>Confidentiality (POPIA).</b> Supporting documents are encrypted with AES-256-GCM; bank account numbers are not stored; payroll is kept as totals only.</li>
          <li><b>Record keeping.</b> Keep the books for five years (Tax Administration Act) and seven years (Companies Act s24).</li>
        </ul>
      </section>
      <section className="card">
        <div className="card-h"><h3>Who may do what</h3></div>
        <div className="tblw" tabIndex={0}><table><thead><tr><th scope="col">Role</th><th scope="col">In the Finance Centre</th></tr></thead><tbody>
          <tr><td>Super Administrator, Chief Financial Officer</td><td>Everything: books, approvals, periods, reports, cap table and settings.</td></tr>
          <tr><td>Chief Executive Officer</td><td>Reads everything and approves journals, periods and reports.</td></tr>
          <tr><td>Accountant, Finance Manager</td><td>Keeps the books: journals for approval, banking, bills, invoices, payroll, budgets and documents.</td></tr>
          <tr><td>Board Member, Executive Administrator</td><td>Reads the dashboard and every report.</td></tr>
          <tr><td>Auditor</td><td>Reads everything and signs approved reports off as audited.</td></tr>
          <tr><td>Investor (shareholder)</td><td>Approved investor reports only.</td></tr>
        </tbody></table></div>
        <p className="muted small">Roles are given under Staff accounts.</p>
      </section>
    </>
  );
}
