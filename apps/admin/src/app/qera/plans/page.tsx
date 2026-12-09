'use client';

/**
 * QÉRA plans: the proposed pricing (QÉRA Essential, Plus, Executive and Enterprise), kept proposed until the CEO, an
 * executive administrator or an administrator approves and activates it; and reference exchange rates for visitors.
 */
import Link from 'next/link';
import { useState } from 'react';
import type { FxRate, QeraPlan } from '@quintara/domain';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useCan, useLoad, useRun } from '@/lib/admin';

const STATUS: Record<QeraPlan['status'], [string, string]> = { proposed: ['Proposed', 'gold'], approved: ['Approved, not yet live', 'ok'], active: ['Active', 'ok'], retired: ['Retired', ''] };
const price = (p: QeraPlan) => (p.priceMinor === null ? 'Custom' : p.priceMinor === 0 ? 'Free' : `R ${(p.priceMinor / 100).toLocaleString('en-ZA').replace(/,/g, ' ')}`);

export default function QeraPlansPage() {
  const { api } = useAdmin();
  const manage = useCan('admin.qera.manage');
  const state = useLoad((a) => a.call<{ plans: QeraPlan[]; rates: FxRate[]; canDecide: boolean }>('GET', '/qera/plans'));
  const { run, pending, error } = useRun();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <>
      <div className="ph">
        <div><p className="kick">QÉRA · Your Chief of Staff</p><h1>QÉRA plans and rates</h1><p className="lede">The proposed QÉRA subscriptions, and the reference exchange rates visitors see. Pricing stays proposed, and nothing is charged, until management approves and activates it.</p></div>
        <Link className="btn ghost" href="/qera"><Icon name="spark" />QÉRA control centre</Link>
      </div>
      <Loaded state={state}>{(d) => (
        <>
          {!d.canDecide ? <p className="note"><Icon name="info" /><span>Approving or activating pricing is for the CEO, an executive administrator or an administrator.</span></p> : null}
          <div className="tiers">{d.plans.map((p) => (
            <article key={p.key} className={`tier${p.status === 'active' ? ' feat' : ''}`}>
              <div className="tier-h"><h3>{p.name}</h3><span className={`tag ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span></div>
              <p className="tier-p">{price(p)}{p.priceMinor ? <small>a {p.period}</small> : null}</p>
              <p className="tier-d">{p.includedWith ? `Included with ${p.includedWith}.` : 'Corporate pricing, agreed per company.'}</p>
              <ul className="tier-b">{p.features.map((f) => <li key={f}><Icon name="check" />{f}</li>)}</ul>
              {p.limits && Object.keys(p.limits).length ? <p className="tier-m">{String(p.limits.asksPerDay ?? '–')} questions a day · {String(p.limits.memoryItems ?? '–')} memories · {String(p.limits.emailDays ?? '–')} days of email</p> : null}
              {p.approvedAt ? <p className="tier-m">Decided {new Date(p.approvedAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}</p> : null}
              {editing === p.key ? (
                <form className="form" style={{ gridTemplateColumns: '1fr' }} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const v = String(f.get('price') ?? '').trim(); const n = (k: string) => Number(f.get(k) ?? 0); void run(() => api.call('PATCH', `/qera/plans/${p.key}`, { name: String(f.get('name') ?? ''), priceMinor: v === '' ? null : Math.round(Number(v) * 100), features: String(f.get('features')).split('\n'), limits: { asksPerDay: n('asksPerDay'), memoryItems: n('memoryItems'), connectedAccounts: n('connectedAccounts'), emailDays: n('emailDays'), voice: f.get('voice') === 'on' } }), () => { setEditing(null); state.reload(); }); }}>
                  <label>Name<input name="name" defaultValue={p.name} /></label>
                  <label>Price a month, in rand (empty for custom)<input name="price" inputMode="decimal" defaultValue={p.priceMinor === null ? '' : String(p.priceMinor / 100)} /></label>
                  <label>What it includes, one per line<textarea name="features" rows={4} defaultValue={p.features.join('\n')} /></label>
                  <div className="f2">
                    <label>Questions a day<input name="asksPerDay" type="number" min={0} defaultValue={Number(p.limits?.asksPerDay ?? 0)} /></label>
                    <label>Memory items<input name="memoryItems" type="number" min={0} defaultValue={Number(p.limits?.memoryItems ?? 0)} /></label>
                    <label>Connected accounts<input name="connectedAccounts" type="number" min={0} defaultValue={Number(p.limits?.connectedAccounts ?? 1)} /></label>
                    <label>Days of email read<input name="emailDays" type="number" min={1} max={30} defaultValue={Number(p.limits?.emailDays ?? 2)} /></label>
                  </div>
                  <label className="check"><input type="checkbox" name="voice" defaultChecked={p.limits?.voice !== false} />Voice</label>
                  <div className="row"><button className="btn sm" disabled={pending}>Save</button><button type="button" className="btn ghost sm" onClick={() => setEditing(null)}>Cancel</button></div>
                </form>
              ) : manage ? (
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <button className="btn ghost sm" onClick={() => setEditing(p.key)}><Icon name="edit" />Edit</button>
                  {d.canDecide && p.status === 'proposed' ? <button className="btn sm" disabled={pending} onClick={() => void run(() => api.call('PATCH', `/qera/plans/${p.key}`, { status: 'approved' }), state.reload)}>Approve</button> : null}
                  {d.canDecide && p.status === 'approved' ? <button className="btn sm" disabled={pending} onClick={() => { if (window.confirm(`Activate ${p.name}? It is shown to members as live pricing. Charging needs the payment provider.`)) void run(() => api.call('PATCH', `/qera/plans/${p.key}`, { status: 'active' }), state.reload); }}>Activate</button> : null}
                  {d.canDecide && p.status !== 'proposed' ? <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('PATCH', `/qera/plans/${p.key}`, { status: 'proposed' }), state.reload)}>Back to proposed</button> : null}
                </div>
              ) : null}
            </article>
          ))}</div>
          {error ? <p className="error" role="alert">{error}</p> : null}

          <Subscriptions />

          <section className="card">
            <div className="card-h"><span className="mark"><Icon name="bank" /></span><h3>Reference exchange rates</h3><span className="tag plain">For visitors</span></div>
            <p className="muted small">Visitors can see prices in their own currency for reference. Payment is always in rand. A currency without a rate is not offered. Enter the rand value of one unit and the date you took it.</p>
            {d.rates.length ? <table><thead><tr><th>Currency</th><th className="num">Rand per unit</th><th>As at</th><th /></tr></thead><tbody>{d.rates.map((r) => <tr key={r.currency}><td>{r.currency}</td><td className="num">R {r.zarPerUnit.toFixed(4)}</td><td>{r.asOf}</td><td>{manage ? <button className="btn ghost sm" onClick={() => void run(() => api.call('PUT', '/qera/rates', { currency: r.currency, remove: true }), state.reload)}>Remove</button> : null}</td></tr>)}</tbody></table> : <p className="note">No rates yet: visitors see rand only.</p>}
            {manage ? (
              <form className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => api.call('PUT', '/qera/rates', { currency: f.get('currency'), zarPerUnit: Number(f.get('rate')), asOf: f.get('asOf') }), state.reload); }}>
                <label>Currency<select name="currency">{['GBP', 'EUR', 'USD', 'AED', 'CHF'].map((c) => <option key={c}>{c}</option>)}</select></label>
                <label>Rand per unit<input name="rate" inputMode="decimal" required placeholder="23.40" /></label>
                <label>As at<input name="asOf" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></label>
                <div className="row" style={{ alignSelf: 'end' }}><button className="btn sm" disabled={pending}>Save rate</button></div>
              </form>
            ) : null}
          </section>
        </>
      )}</Loaded>
    </>
  );
}

/** QÉRA plans held on their own, without Quintara membership: complimentary, beta or staff grants. Paid subscriptions arrive with the payment connector. */
function Subscriptions() {
  const { api } = useAdmin();
  const list = useLoad((a) => a.call<{ userId: string; email: string; plan: string; status: string; source: string; startsAt: string; endsAt: string | null; note: string }[]>('GET', '/qera/subscriptions'));
  const { run, pending, error } = useRun();
  return (
    <section className="card">
      <div className="card-h"><span className="mark"><Icon name="users" /></span><h3>QÉRA without membership</h3><span className="tag plain">Granted plans</span></div>
      <p className="muted small">Anyone can use QÉRA Essential for free. Grant Plus or Executive to a person (for a beta, a partner or a guest of the house); paid subscriptions open with the payment connector. A Quintara membership brings its own QÉRA plan; a person gets the higher of the two.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget; void run(() => api.call('POST', '/qera/subscriptions', { email: f.get('email'), plan: f.get('plan'), source: f.get('source'), endsAt: f.get('endsAt') || null, note: f.get('note') }), () => { form.reset(); list.reload(); }); }}>
        <label>Email of the account<input name="email" type="email" required /></label>
        <label>Plan<select name="plan" defaultValue="plus"><option value="plus">QÉRA Plus</option><option value="elite">QÉRA Executive</option><option value="enterprise">QÉRA Enterprise</option><option value="essential">QÉRA Essential</option></select></label>
        <label>Why<select name="source"><option value="complimentary">Complimentary</option><option value="beta">Beta user</option><option value="staff_grant">Staff testing</option></select></label>
        <label>Until (optional)<input name="endsAt" type="date" /></label>
        <label>Note<input name="note" maxLength={200} /></label>
        <div className="row" style={{ alignSelf: 'end' }}><button className="btn sm" disabled={pending}>Grant</button></div>
      </form>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <Loaded state={list}>{(rows) => rows.length ? (
        <div className="tblw"><table><thead><tr><th>Account</th><th>Plan</th><th>Why</th><th>Until</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.userId}><td>{r.email}</td><td>{r.plan === 'elite' ? 'Executive' : r.plan[0]!.toUpperCase() + r.plan.slice(1)}</td><td>{r.source.replace('_', ' ')}</td><td>{r.endsAt ?? '–'}</td><td><span className={`tag ${r.status === 'active' ? 'ok' : ''}`}>{r.status}</span></td>
            <td>{r.status === 'active' ? <button type="button" className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('DELETE', `/qera/subscriptions/${r.userId}`), list.reload)}>End</button> : null}</td></tr>)}</tbody></table></div>
      ) : <p className="muted small">No plans granted yet.</p>}</Loaded>
    </section>
  );
}
