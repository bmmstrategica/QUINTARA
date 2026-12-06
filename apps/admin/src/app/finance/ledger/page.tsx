'use client';

/**
 * The general ledger: every journal, automatic or entered by hand, with its lines, who entered and approved it, and
 * its place in the hash chain. Journals entered here wait for a second person to approve them; a posted journal is
 * never edited, only reversed. The chart of accounts is kept here too.
 */
import { useEffect, useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { centsText, DIVISIONS, divisionLabel, FinanceHeader, rand, Status, toCents, useFinanceAccess } from '@/lib/finance';
import type { Settings } from '@/lib/finance';

interface JournalRow { id: string; number: string | null; date: string; description: string; source: string; status: string; amount: number; createdBy: string | null; approvedBy: string | null; reversedById: string | null; reversesId: string | null; documents: number; entity: string }
interface Journal extends Omit<JournalRow, 'documents'> {
  hash: string | null; rejectedReason: string | null; createdById: string | null; postedAt: string | null; createdAt: string;
  lines: { lineNo: number; account: string; accountName: string; division: string; description: string | null; debit: number; credit: number; currency: string; txnMinor: number | null; fxRate: number | null; taxCode: string | null; counterparty: string | null }[];
  documents: { id: string; name: string; size: number; created: string }[];
}
const SOURCES: Record<string, string> = { payment: 'Payment', refund: 'Refund', recognition: 'Revenue recognised', qera_cost: 'QÉRA costs', bank: 'Bank', invoice: 'Invoice or bill', invoice_payment: 'Settlement', payroll: 'Payroll', equity: 'Shares', manual: 'Manual', reversal: 'Reversal', opening: 'Opening balances', tax: 'Tax' };

export default function LedgerPage() {
  const { session } = useAdmin();
  const access = useFinanceAccess();
  const [tab, setTab] = useState<'journals' | 'accounts'>('journals');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => { const s = new URLSearchParams(window.location.search).get('status'); if (s) setStatus(s); }, []);
  const q = new URLSearchParams({ ...(status ? { status } : {}), ...(source ? { source } : {}), ...(search.trim() ? { search: search.trim() } : {}), limit: '100' }).toString();
  const list = useLoad((a) => a.finance<{ journals: JournalRow[]; total: number }>('GET', `/journals?${q}`), [q]);
  const settings = useLoad((a) => a.finance<Settings>('GET', '/settings'));
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <FinanceHeader title="Ledger" lede="Every journal in the general ledger. Automatic journals come from payments, refunds, revenue recognition, QÉRA's costs and the bank; journals entered by hand need a second person's approval."
        actions={access.post ? <button className="btn gold sm" onClick={() => setCreating(true)}><Icon name="plus" />New journal</button> : null} />
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Show"><button aria-pressed={tab === 'journals'} onClick={() => setTab('journals')}>Journals</button><button aria-pressed={tab === 'accounts'} onClick={() => setTab('accounts')}>Chart of accounts</button></div>
        {tab === 'journals' ? (
          <div className="row">
            <input type="search" placeholder="Search description or number" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search journals" />
            <select className="small" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Every status</option><option value="submitted">Awaiting approval</option><option value="posted">Posted</option><option value="draft">Drafts</option><option value="rejected">Returned</option></select>
            <select className="small" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source"><option value="">Every source</option>{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </div>
        ) : null}
      </div>
      {tab === 'journals' ? (
        <Loaded state={list}>{(l) => (
          <>
            <div className="tblw" tabIndex={0}><table>
              <thead><tr><th scope="col">Journal</th><th scope="col">Date</th><th scope="col">Description</th><th scope="col">Source</th><th className="num" scope="col">Amount</th><th scope="col">Status</th><th scope="col">Entered and approved</th></tr></thead>
              <tbody>{l.journals.length ? l.journals.map((j) => (
                <tr key={j.id} className="clickable" tabIndex={0} onClick={() => setOpen(j.id)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(j.id); }}>
                  <td><b>{j.number ?? 'Draft'}</b>{j.reversedById ? <small>Reversed</small> : null}</td><td>{j.date}</td><td>{j.description}{j.documents ? <small><Icon name="doc" /> {j.documents} document{j.documents === 1 ? '' : 's'}</small> : null}</td>
                  <td>{SOURCES[j.source] ?? j.source}</td><td className="num">{rand(j.amount)}</td><td><Status value={j.status} /></td>
                  <td>{j.createdBy ?? <span className="muted">Automatic</span>}{j.approvedBy ? <small>Approved by {j.approvedBy}</small> : null}</td>
                </tr>
              )) : <tr><td colSpan={7} className="muted">No journals match.</td></tr>}</tbody>
            </table></div>
            <p className="muted small">Showing {l.journals.length} of {l.total}.</p>
          </>
        )}</Loaded>
      ) : (
        <Loaded state={settings}>{(s) => <Accounts s={s} reload={settings.reload} />}</Loaded>
      )}
      {open ? <JournalDrawer id={open} me={session.userId} onClose={() => setOpen(null)} onChange={list.reload} /> : null}
      {creating && settings.data ? <NewJournal settings={settings.data} onClose={() => setCreating(false)} onDone={() => { setCreating(false); list.reload(); }} /> : null}
    </>
  );
}

function JournalDrawer({ id, me, onClose, onChange }: { id: string; me: string; onClose: () => void; onChange: () => void }) {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const state = useLoad((a) => a.finance<Journal>('GET', `/journals/${id}`), [id]);
  const act = useRun();
  const [reason, setReason] = useState('');
  const done = () => { state.reload(); onChange(); };
  const upload = (file: File) => void act.run(async () => {
    const data = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] ?? ''); r.onerror = () => reject(new Error('The file could not be read.')); r.readAsDataURL(file); });
    await api.finance('POST', '/documents', { name: file.name, mime: file.type || 'application/pdf', data, journalId: id, category: 'supporting' });
  }, done);
  const j = state.data;
  const footer = j ? (
    <>
      {access.approve && j.status === 'posted' && !j.reversedById && j.source !== 'reversal' ? <button className="btn danger sm" disabled={act.pending || reason.trim().length < 3} onClick={() => window.confirm('Post a reversing journal dated today? The original stays in the ledger.') && void act.run(() => api.finance('POST', `/journals/${id}/reverse`, { reason }), done)}>Reverse</button> : <span />}
      <div className="row">
        {access.post && ['draft', 'rejected'].includes(j.status) && j.source === 'manual' ? <button className="btn ghost sm" disabled={act.pending} onClick={() => window.confirm('Delete this draft?') && void act.run(() => api.finance('DELETE', `/journals/${id}`), () => { onChange(); onClose(); })}>Delete draft</button> : null}
        {access.post && ['draft', 'rejected'].includes(j.status) ? <button className="btn sm" disabled={act.pending} onClick={() => void act.run(() => api.finance('POST', `/journals/${id}/submit`), done)}>Send for approval</button> : null}
        {access.approve && j.status === 'submitted' ? <button className="btn ghost sm" disabled={act.pending || reason.trim().length < 3} onClick={() => void act.run(() => api.finance('POST', `/journals/${id}/reject`, { reason }), done)}>Return</button> : null}
        {access.approve && j.status === 'submitted' ? <button className="btn gold sm" disabled={act.pending || j.createdById === me} title={j.createdById === me ? 'Someone else must approve a journal you entered' : undefined} onClick={() => void act.run(() => api.finance('POST', `/journals/${id}/approve`), done)}>Approve and post</button> : null}
      </div>
    </>
  ) : undefined;
  return (
    <Drawer kicker={j ? `${SOURCES[j.source] ?? j.source} journal` : 'Journal'} title={j ? `${j.number ?? 'Draft'}: ${j.description}` : 'Journal'} onClose={onClose} footer={footer} wide>
      <Loaded state={state}>{(j) => (
        <>
          <div className="row"><Status value={j.status} /><span className="muted small">{j.date} · {j.entity}</span>{j.reversesId ? <span className="tag plain">Reverses another journal</span> : null}{j.reversedById ? <span className="tag warn">Reversed</span> : null}</div>
          {j.rejectedReason ? <p className="note">Returned: {j.rejectedReason}</p> : null}
          <div className="tblw" tabIndex={0}><table>
            <thead><tr><th scope="col">Account</th><th scope="col">Division</th><th className="num" scope="col">Debit</th><th className="num" scope="col">Credit</th></tr></thead>
            <tbody>
              {j.lines.map((l) => (
                <tr key={l.lineNo}><td><b>{l.account}</b> {l.accountName}{l.description || l.counterparty ? <small>{[l.description, l.counterparty].filter(Boolean).join(' · ')}</small> : null}{l.currency !== 'ZAR' && l.txnMinor !== null ? <small>{l.currency} {(l.txnMinor / 100).toFixed(2)} at {l.fxRate}</small> : null}{l.taxCode ? <small>VAT: {l.taxCode}</small> : null}</td>
                  <td>{divisionLabel(l.division)}</td><td className="num">{l.debit ? rand(l.debit) : ''}</td><td className="num">{l.credit ? rand(l.credit) : ''}</td></tr>
              ))}
              <tr className="r-total"><td>Total</td><td /><td className="num">{rand(j.lines.reduce((s, l) => s + l.debit, 0))}</td><td className="num">{rand(j.lines.reduce((s, l) => s + l.credit, 0))}</td></tr>
            </tbody>
          </table></div>
          <dl className="fin-dl">
            <dt>Entered</dt><dd>{j.createdBy ?? 'Automatically, from Quintara’s records'} · {j.createdAt.slice(0, 16).replace('T', ' ')}</dd>
            {j.approvedBy ? <><dt>Approved</dt><dd>{j.approvedBy}</dd></> : null}
            {j.postedAt ? <><dt>Posted</dt><dd>{j.postedAt.slice(0, 16).replace('T', ' ')} UTC</dd></> : null}
            {j.hash ? <><dt>Chain hash</dt><dd><code>{j.hash}</code></dd></> : null}
          </dl>
          <div>
            <p className="fin-cat-h">Supporting documents</p>
            {j.documents.length ? <ul className="fin-docs">{j.documents.map((d) => <li key={d.id}><a href={api.financeUrl(`/documents/${d.id}`)}><Icon name="doc" />{d.name}</a> <small className="muted">{Math.ceil(d.size / 1024)} KB · {d.created}</small></li>)}</ul> : <p className="muted small">None attached.</p>}
            {access.post ? <label className="small">Attach a document (PDF, image or spreadsheet, up to 10 MB; stored encrypted)<input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.txt,.xlsx,.xls,.docx" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} /></label> : null}
          </div>
          {(access.approve && (j.status === 'submitted' || (j.status === 'posted' && !j.reversedById))) ? <label>Reason (for returning or reversing)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why" /></label> : null}
          {act.error ? <p className="error" role="alert">{act.error}</p> : null}
        </>
      )}</Loaded>
    </Drawer>
  );
}

interface LineDraft { account: string; division: string; debit: string; credit: string; description: string; taxCode: string }
const emptyLine = (): LineDraft => ({ account: '', division: 'corporate', debit: '', credit: '', description: '', taxCode: '' });

function NewJournal({ settings, onClose, onDone }: { settings: Settings; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [entityId, setEntityId] = useState(settings.entities[0]?.id ?? '');
  const [lines, setLines] = useState<LineDraft[]>([emptyLine(), emptyLine()]);
  const set = (i: number, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const dr = lines.reduce((s, l) => s + (toCents(l.debit) ?? 0), 0), cr = lines.reduce((s, l) => s + (toCents(l.credit) ?? 0), 0);
  const balanced = dr === cr && dr > 0;
  const accounts = settings.accounts.filter((a) => a.is_active);
  const submit = (send: boolean) => void run(() => api.finance('POST', '/journals', {
    entityId, date, description, submit: send,
    lines: lines.filter((l) => l.account && (toCents(l.debit) || toCents(l.credit))).map((l) => ({ account: l.account, division: l.division, debit: toCents(l.debit) ?? undefined, credit: toCents(l.credit) ?? undefined, description: l.description || undefined, taxCode: l.taxCode || undefined })),
  }), onDone);
  return (
    <Drawer kicker="A journal entered by hand" title="New journal" onClose={onClose} wide footer={<>
      <span className={`tag ${balanced ? 'ok' : 'warn'}`}>{balanced ? 'Balanced' : `Out by ${rand(dr - cr)}`}</span>
      <div className="row"><button className="btn ghost sm" onClick={onClose}>Cancel</button><button className="btn ghost sm" disabled={pending || !balanced || description.trim().length < 3} onClick={() => submit(false)}>Save as draft</button><button className="btn gold sm" disabled={pending || !balanced || description.trim().length < 3} onClick={() => submit(true)}>Send for approval</button></div>
    </>}>
      <div className="form">
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        {settings.entities.length > 1 ? <label>Company<select value={entityId} onChange={(e) => setEntityId(e.target.value)}>{settings.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label> : null}
      </div>
      <label>Description<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this journal records" /></label>
      <div className="fin-lines">
        <div className="fin-line head" aria-hidden="true"><span>Account</span><span>Division</span><span>Debit</span><span>Credit</span><span>VAT</span><span /></div>
        {lines.map((l, i) => (
          <div className="fin-line" key={i}>
            <select aria-label={`Line ${i + 1} account`} value={l.account} onChange={(e) => { const a = accounts.find((x) => x.code === e.target.value); set(i, { account: e.target.value, division: a?.division ?? l.division }); }}><option value="">Choose</option>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select>
            <select aria-label={`Line ${i + 1} division`} value={l.division} onChange={(e) => set(i, { division: e.target.value })}>{DIVISIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <input aria-label={`Line ${i + 1} debit`} inputMode="decimal" value={l.debit} onChange={(e) => set(i, { debit: e.target.value, credit: e.target.value ? '' : l.credit })} placeholder="0.00" />
            <input aria-label={`Line ${i + 1} credit`} inputMode="decimal" value={l.credit} onChange={(e) => set(i, { credit: e.target.value, debit: e.target.value ? '' : l.debit })} placeholder="0.00" />
            <select aria-label={`Line ${i + 1} VAT`} value={l.taxCode} onChange={(e) => set(i, { taxCode: e.target.value })}><option value="">None</option><option value="std">Standard</option><option value="zero">Zero</option><option value="exempt">Exempt</option></select>
            <button type="button" className="tb" aria-label={`Remove line ${i + 1}`} disabled={lines.length <= 2} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Icon name="x" /></button>
            <input className="wide" aria-label={`Line ${i + 1} note`} value={l.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="Line note (optional)" />
          </div>
        ))}
        <div className="row"><button type="button" className="btn ghost sm" onClick={() => setLines((ls) => [...ls, emptyLine()])}><Icon name="plus" />Add a line</button>
          {!balanced && dr !== cr ? <button type="button" className="btn ghost sm" onClick={() => { const diff = dr - cr; setLines((ls) => [...ls, { ...emptyLine(), ...(diff > 0 ? { credit: centsText(diff) } : { debit: centsText(-diff) }) }]); }}>Add the balancing line</button> : null}</div>
        <p className="muted small">Debits {rand(dr)} · Credits {rand(cr)}. Amounts in rand. A journal posts only when a second person approves it, into an open month.</p>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}

function Accounts({ s, reload }: { s: Settings; reload: () => void }) {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const act = useRun();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', type: 'expense', subtype: 'opex_admin', division: '' });
  const SUB: Record<string, string[]> = {
    asset: ['cash', 'receivable', 'current_asset', 'tax', 'inventory', 'fixed_asset', 'accumulated_depreciation'], liability: ['payable', 'current_liability', 'tax', 'payroll', 'deferred_revenue', 'borrowing'],
    equity: ['share_capital', 'share_premium', 'retained_earnings', 'dividends', 'reserve'], revenue: ['operating_revenue', 'contra_revenue', 'other_income', 'finance_income'],
    expense: ['cost_of_sales', 'opex_people', 'opex_marketing', 'opex_technology', 'opex_premises', 'opex_admin', 'depreciation', 'finance_cost', 'income_tax'],
  };
  return (
    <>
      {access.approve ? <div className="row"><button className="btn ghost sm" onClick={() => setAdding(true)}><Icon name="plus" />Add an account</button></div> : null}
      <div className="tblw" tabIndex={0}><table>
        <thead><tr><th scope="col">Code</th><th scope="col">Account</th><th scope="col">Type</th><th scope="col">Class</th><th scope="col">Division</th><th scope="col">Status</th>{access.approve ? <th scope="col" /> : null}</tr></thead>
        <tbody>{s.accounts.map((a) => (
          <tr key={a.code}><td><b>{a.code}</b></td><td>{a.name}{a.is_system ? <small>Used by the automatic journals</small> : null}</td><td>{a.type}</td><td>{a.subtype.replace(/_/g, ' ')}</td><td>{a.division ? divisionLabel(a.division) : ''}</td>
            <td>{a.is_active ? <span className="tag ok">Active</span> : <span className="tag">Closed</span>}</td>
            {access.approve ? <td>{!a.is_system ? <button className="btn ghost sm" disabled={act.pending} onClick={() => void act.run(() => api.finance('PATCH', `/accounts/${a.code}`, { active: !a.is_active }), reload)}>{a.is_active ? 'Close' : 'Reopen'}</button> : null}</td> : null}</tr>
        ))}</tbody>
      </table></div>
      {act.error ? <p className="error" role="alert">{act.error}</p> : null}
      {adding ? (
        <Drawer kicker="Chart of accounts" title="Add an account" onClose={() => setAdding(false)} footer={<><span /><div className="row"><button className="btn ghost sm" onClick={() => setAdding(false)}>Cancel</button>
          <button className="btn gold sm" disabled={act.pending || !/^\d{4}$/.test(form.code) || form.name.trim().length < 2} onClick={() => void act.run(() => api.finance('POST', '/accounts', { ...form, division: form.division || null }), () => { setAdding(false); reload(); })}>Add</button></div></>}>
          <div className="form">
            <label>Code (four digits)<input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></label>
            <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label>Type<select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value, subtype: SUB[e.target.value]![0]! })}>{Object.keys(SUB).map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
            <label>Class<select value={form.subtype} onChange={(e) => setForm({ ...form, subtype: e.target.value })}>{SUB[form.type]!.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}</select></label>
            <label>Division<select value={form.division} onChange={(e) => setForm({ ...form, division: e.target.value })}><option value="">None</option>{DIVISIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          {act.error ? <p className="error" role="alert">{act.error}</p> : null}
        </Drawer>
      ) : null}
    </>
  );
}
