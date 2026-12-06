'use client';

/**
 * Banking and reconciliation. Each bank and card-gateway account shows its ledger balance beside its statement.
 * Statements are imported as CSV (any South African bank's export: date, description, amount or money in and out);
 * a line imported twice is recognised and skipped. Lines are matched to the ledger automatically by amount and date,
 * categorised by rules, or posted to the account chosen here, with VAT where it applies.
 */
import { useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { DIVISIONS, FinanceHeader, rand, Status, useFinanceAccess } from '@/lib/finance';
import type { Settings } from '@/lib/finance';

interface Banking {
  accounts: { id: string; name: string; kind: string; institution: string | null; mask: string | null; currency: string; code: string; glName: string; book: number; statement: number; unmatched: number; lastDate: string | null }[];
  account: string | null;
  lines: { id: string; date: string; description: string; reference: string | null; amount: number; balance: number | null; status: string; journalId: string | null; journalNumber: string | null }[];
  rules: { id: string; pattern: string; account: string; accountName: string; division: string; taxCode: string | null }[];
}

export default function BankingPage() {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const [chosen, setChosen] = useState<string | null>(null);
  const [status, setStatus] = useState('unmatched');
  const state = useLoad((a) => a.finance<Banking>('GET', `/banking?status=${status}${chosen ? `&account=${chosen}` : ''}`), [chosen, status]);
  const settings = useLoad((a) => a.finance<Settings>('GET', '/settings'));
  const act = useRun();
  const [result, setResult] = useState<string | null>(null);
  const [posting, setPosting] = useState<Banking['lines'][number] | null>(null);
  const [adding, setAdding] = useState(false);
  const [rule, setRule] = useState({ pattern: '', account: '', division: 'corporate', taxCode: '' });

  const importFile = (accountId: string, file: File) => void act.run(async () => {
    const csv = await file.text();
    const r = await api.finance<{ read: number; added: number; duplicates: number; matched: number; categorised: number }>('POST', `/bank-accounts/${accountId}/import`, { csv });
    setResult(`${r.read} lines read: ${r.added} new${r.duplicates ? `, ${r.duplicates} already imported` : ''}; ${r.matched} matched to the ledger, ${r.categorised} categorised by your rules.`);
  }, state.reload);

  return (
    <>
      <FinanceHeader title="Banking" lede="Bank and card-gateway accounts against the ledger. Import statements, match and categorise each line, and keep every account reconciled."
        actions={access.approve ? <button className="btn ghost sm" onClick={() => setAdding(true)}><Icon name="plus" />Add a bank account</button> : null} />
      <Loaded state={state}>{(b) => {
        const current = b.accounts.find((x) => x.id === b.account);
        return (
          <>
            <div className="grid fin-banks">
              {b.accounts.map((x) => (
                <button key={x.id} type="button" className={`card fin-bank${x.id === b.account ? ' on' : ''}`} aria-pressed={x.id === b.account} onClick={() => setChosen(x.id)}>
                  <span className="muted small">{x.kind === 'gateway' ? 'Card gateway' : x.institution ?? 'Bank'} {x.mask ?? ''} · {x.code}</span>
                  <b>{x.name}</b>
                  <span className="fin-bank-figs"><span><small>Ledger</small>{rand(x.book, 0)}</span><span><small>Statement lines</small>{rand(x.statement, 0)}</span></span>
                  {x.unmatched ? <span className="tag warn">{x.unmatched} to reconcile</span> : x.lastDate ? <span className="tag ok">Reconciled to {x.lastDate}</span> : <span className="tag">No statement imported yet</span>}
                </button>
              ))}
            </div>
            {current ? (
              <section className="card">
                <div className="card-h">
                  <h3>{current.name}</h3>
                  <div className="seg" role="group" aria-label="Lines to show">{[['unmatched', 'To reconcile'], ['matched', 'Matched'], ['excluded', 'Excluded'], ['all', 'All']].map(([k, l]) => <button key={k} aria-pressed={status === k} onClick={() => setStatus(k!)}>{l}</button>)}</div>
                </div>
                {access.post ? (
                  <div className="row">
                    <label className="btn ghost sm fin-file"><Icon name="upload" />Import a statement (CSV)<input type="file" accept=".csv,text/csv,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(current.id, f); e.target.value = ''; }} /></label>
                    <button className="btn ghost sm" disabled={act.pending} onClick={() => void act.run(async () => { const r = await api.finance<{ matched: number; categorised: number }>('POST', `/bank-accounts/${current.id}/auto-match`); setResult(`${r.matched} matched, ${r.categorised} categorised.`); }, state.reload)}><Icon name="refresh" />Match automatically</button>
                  </div>
                ) : null}
                {result ? <p className="note" role="status">{result}</p> : null}
                {act.error ? <p className="error" role="alert">{act.error}</p> : null}
                <div className="tblw" tabIndex={0}><table>
                  <thead><tr><th scope="col">Date</th><th scope="col">Description</th><th className="num" scope="col">Amount</th><th scope="col">Status</th><th scope="col" /></tr></thead>
                  <tbody>{b.lines.length ? b.lines.map((l) => (
                    <tr key={l.id}>
                      <td>{l.date}</td><td>{l.description}{l.reference ? <small>{l.reference}</small> : null}</td>
                      <td className={`num${l.amount < 0 ? ' neg' : ''}`}>{rand(l.amount)}</td>
                      <td><Status value={l.status} />{l.journalNumber ? <small>{l.journalNumber}</small> : null}</td>
                      <td>{access.post ? <div className="row">
                        {l.status === 'unmatched' ? <button className="btn sm" onClick={() => setPosting(l)}>Categorise</button> : null}
                        {l.status === 'unmatched' ? <button className="btn ghost sm" disabled={act.pending} onClick={() => void act.run(() => api.finance('POST', `/bank-lines/${l.id}/status`, { status: 'excluded' }), state.reload)}>Exclude</button> : null}
                        {l.status !== 'unmatched' ? <button className="btn ghost sm" disabled={act.pending} onClick={() => window.confirm(l.status === 'matched' ? 'Unmatch this line? Any journal posted from it stays in the ledger: reverse it there if it was wrong.' : 'Bring this line back to reconcile?') && void act.run(() => api.finance('POST', `/bank-lines/${l.id}/status`, { status: 'unmatched' }), state.reload)}>{l.status === 'matched' ? 'Unmatch' : 'Restore'}</button> : null}
                      </div> : null}</td>
                    </tr>
                  )) : <tr><td colSpan={5} className="muted">{status === 'unmatched' ? 'Every line is reconciled.' : 'No lines.'}</td></tr>}</tbody>
                </table></div>
              </section>
            ) : <p className="note">Add a bank account to import its statements.</p>}

            <section className="card">
              <div className="card-h"><h3>Rules</h3><span className="tag plain">Applied to new statement lines</span></div>
              {b.rules.length ? <div className="tblw" tabIndex={0}><table><thead><tr><th scope="col">When the description contains</th><th scope="col">Post to</th><th scope="col">Division</th><th scope="col">VAT</th><th scope="col" /></tr></thead>
                <tbody>{b.rules.map((r) => <tr key={r.id}><td>{r.pattern}</td><td>{r.account} {r.accountName}</td><td>{r.division}</td><td>{r.taxCode ?? ''}</td><td>{access.post ? <button className="btn ghost sm" onClick={() => void act.run(() => api.finance('DELETE', `/bank-rules/${r.id}`), state.reload)}>Remove</button> : null}</td></tr>)}</tbody></table></div> : <p className="muted small">No rules yet. Tick “remember” when categorising a line, or add one here.</p>}
              {access.post && settings.data ? (
                <div className="row" style={{ marginTop: 12 }}>
                  <input style={{ maxWidth: 220, padding: '7px 12px', borderRadius: 999, fontSize: 13.5 }} placeholder="Text, e.g. AWS" value={rule.pattern} onChange={(e) => setRule({ ...rule, pattern: e.target.value })} aria-label="Rule text" />
                  <select className="small" value={rule.account} onChange={(e) => setRule({ ...rule, account: e.target.value })} aria-label="Rule account"><option value="">Account</option>{settings.data.accounts.filter((a) => a.is_active && a.subtype !== 'cash').map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select>
                  <select className="small" value={rule.division} onChange={(e) => setRule({ ...rule, division: e.target.value })} aria-label="Rule division">{DIVISIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  <select className="small" value={rule.taxCode} onChange={(e) => setRule({ ...rule, taxCode: e.target.value })} aria-label="Rule VAT"><option value="">No VAT</option><option value="std">Standard VAT</option></select>
                  <button className="btn ghost sm" disabled={rule.pattern.trim().length < 3 || !rule.account} onClick={() => void act.run(() => api.finance('POST', '/bank-rules', { ...rule, taxCode: rule.taxCode || null }), () => { setRule({ pattern: '', account: '', division: 'corporate', taxCode: '' }); state.reload(); })}>Add rule</button>
                </div>
              ) : null}
            </section>
          </>
        );
      }}</Loaded>
      {posting && settings.data ? <PostLine line={posting} settings={settings.data} onClose={() => setPosting(null)} onDone={() => { setPosting(null); state.reload(); }} /> : null}
      {adding ? <AddBank onClose={() => setAdding(false)} onDone={() => { setAdding(false); state.reload(); }} /> : null}
    </>
  );
}

function PostLine({ line, settings, onClose, onDone }: { line: Banking['lines'][number]; settings: Settings; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const inflow = line.amount > 0;
  const options = settings.accounts.filter((a) => a.is_active && a.subtype !== 'cash' && (inflow ? true : a.type !== 'revenue' || a.subtype === 'contra_revenue'));
  const [account, setAccount] = useState('');
  const [division, setDivision] = useState('corporate');
  const [taxCode, setTaxCode] = useState('');
  const [description, setDescription] = useState(line.description);
  const [remember, setRemember] = useState(false);
  return (
    <Drawer kicker={`${line.date} · ${rand(line.amount)}`} title={line.description} onClose={onClose} footer={<><span /><div className="row"><button className="btn ghost sm" onClick={onClose}>Cancel</button>
      <button className="btn gold sm" disabled={pending || !account} onClick={() => void run(() => api.finance('POST', `/bank-lines/${line.id}/post`, { account, division, taxCode: taxCode || undefined, description, remember }), onDone)}>Post and match</button></div></>}>
      <p className="muted small">{inflow ? 'Money in' : 'Money out'}: posted to the bank account and the account you choose, then matched to this line.</p>
      <label>{inflow ? 'Received for' : 'Paid for'}<select value={account} onChange={(e) => { setAccount(e.target.value); const a = settings.accounts.find((x) => x.code === e.target.value); if (a?.division) setDivision(a.division); }}><option value="">Choose an account</option>{options.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></label>
      <div className="form">
        <label>Division<select value={division} onChange={(e) => setDivision(e.target.value)}>{DIVISIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>VAT<select value={taxCode} onChange={(e) => setTaxCode(e.target.value)}><option value="">No VAT</option><option value="std">Standard rate (VAT inclusive)</option><option value="zero">Zero-rated</option><option value="exempt">Exempt</option></select></label>
      </div>
      <label>Description<input value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Remember: post lines like this the same way</label>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}

function AddBank({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [f, setF] = useState({ name: '', institution: '', mask: '', kind: 'bank', glCode: '1000', currency: 'ZAR' });
  return (
    <Drawer kicker="Banking" title="Add a bank account" onClose={onClose} footer={<><span /><div className="row"><button className="btn ghost sm" onClick={onClose}>Cancel</button>
      <button className="btn gold sm" disabled={pending || f.name.trim().length < 2} onClick={() => void run(() => api.finance('POST', '/bank-accounts', { ...f, institution: f.institution || undefined, mask: f.mask || undefined }), onDone)}>Add</button></div></>}>
      <div className="form">
        <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="FNB Business Cheque" /></label>
        <label>Bank<input value={f.institution} onChange={(e) => setF({ ...f, institution: e.target.value })} placeholder="FNB, Standard Bank, Nedbank, Absa, Investec" /></label>
        <label>Last digits<input value={f.mask} onChange={(e) => setF({ ...f, mask: e.target.value })} placeholder="••4821" /></label>
        <label>Kind<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="bank">Bank account</option><option value="gateway">Card gateway</option><option value="card">Company card</option><option value="cash">Cash</option></select></label>
        <label>Ledger account<select value={f.glCode} onChange={(e) => setF({ ...f, glCode: e.target.value })}><option value="1000">1000 Bank: current account</option><option value="1010">1010 Bank: call account</option><option value="1050">1050 Petty cash</option><option value="1100">1100 Payment gateway clearing</option></select></label>
        <label>Currency<input value={f.currency} maxLength={3} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} /></label>
      </div>
      <p className="muted small">Account numbers are not stored: only the last digits, to tell accounts apart.</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}
