'use client';

/**
 * People and their memberships: search, the full record (memberships, history, payments, credits, entitlements,
 * Charter), and the applications for Private Residency. Grants, credit adjustments and Charter are recorded and audited.
 */
import { useState } from 'react';
import { formatMoney, HELD_STATUS_LABEL } from '@quintara/domain';
import type { EntitlementSet, HeldMembership, MembershipProduct, Wallet } from '@quintara/domain';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

interface Record_ { user: { id: string; email: string; name: string; since: string }; memberships: HeldMembership[]; events: { kind: string; note: string; at: string; product: string }[]; payments: { purpose: string; amountMinor: number; currency: string; status: string; at: string }[]; wallet: Wallet; entitlements: EntitlementSet; charter: { charterNo: string; since: string } | null; conversion: { eligible: boolean; amountMinor: number; currency: string; active: boolean; why: string } }
const d = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function Person({ id }: { id: string }) {
  const { api } = useAdmin();
  const rec = useLoad((a) => a.call<Record_>('GET', `/membership/people/${id}`), [id]);
  const { run, pending, error } = useRun();
  return <Loaded state={rec}>{(r) => (
    <section className="card">
      <div className="card-h"><h3>{r.user.name || r.user.email}</h3><span className="muted small">{r.user.email} · since {d(r.user.since)}</span>{r.charter ? <span className="tag gold">Charter {r.charter.charterNo}</span> : null}</div>
      <p className="small">{r.entitlements.tierName} · {r.entitlements.entitlements.length} entitlements · credits {formatMoney(r.wallet.balanceMinor, r.wallet.currency)}{r.conversion.eligible ? ` · conversion credit ${formatMoney(r.conversion.amountMinor, r.conversion.currency)}${r.conversion.active ? '' : ' (incentive not active)'}` : ''}</p>
      <table><thead><tr><th>Membership</th><th>Status</th><th>Term</th><th /></tr></thead><tbody>{r.memberships.map((m) => (
        <tr key={m.id}><td>{m.productName}<div className="muted small">{m.credentialNo} · {m.source}{m.group !== 'individual' ? ` · ${m.group}` : ''}</div></td><td>{HELD_STATUS_LABEL[m.status]}</td><td>{d(m.startsAt)} – {d(m.endsAt)}</td>
          <td className="num"><select aria-label="Change status" value="" disabled={pending} onChange={(e) => { const note = window.prompt('Note (shown in the history, and to the member where relevant)') ?? ''; void run(() => api.call('POST', `/membership/memberships/${m.id}/status`, { status: e.target.value, note }), rec.reload); }}>
            <option value="">Change…</option><option value="under_review">Under review</option><option value="interview_scheduled">Interview scheduled</option><option value="approved">Approve</option><option value="rejected">Decline</option><option value="suspended">Suspend</option><option value="active">Reinstate</option><option value="cancelled">Cancel</option></select></td></tr>
      ))}</tbody></table>
      <div className="two">
        <form className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => api.call('POST', `/membership/people/${id}/credits`, { kind: f.get('kind'), amountMinor: Math.round(Number(f.get('amount')) * 100), note: f.get('note') }), rec.reload); }}>
          <label>Credits<select name="kind"><option value="promotion">Add promotional credit</option><option value="redeem">Redeem (used)</option><option value="adjust">Adjust (+/−)</option></select></label>
          <label>Amount ({r.wallet.currency})<input name="amount" inputMode="decimal" required /></label>
          <label style={{ gridColumn: '1 / -1' }}>Reason<input name="note" required minLength={3} /></label>
          <div className="row"><button className="btn ghost sm" disabled={pending}>Record</button></div>
        </form>
        <div className="stack">
          <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/membership/people/${id}/charter`, { grant: !r.charter, note: r.charter ? '' : window.prompt('Why is this person a Charter Member?') ?? '' }), rec.reload)}>{r.charter ? 'Remove Charter designation' : 'Designate as Charter Member'}</button>
          <ul className="small muted">{r.wallet.entries.slice(0, 6).map((x) => <li key={x.id}>{d(x.createdAt)} · {x.kind} · {formatMoney(x.amountMinor, x.currency)} · {x.note}</li>)}</ul>
        </div>
      </div>
      <details><summary className="small">History and payments</summary>
        <ul className="small muted">{r.events.map((e, i) => <li key={i}>{d(e.at)} · {e.product} · {e.kind}{e.note ? `: ${e.note}` : ''}</li>)}</ul>
        <ul className="small muted">{r.payments.map((p, i) => <li key={i}>{d(p.at)} · {p.purpose} · {formatMoney(p.amountMinor, p.currency)} · {p.status}</li>)}</ul>
      </details>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </section>
  )}</Loaded>;
}

export default function PeoplePage() {
  const { api } = useAdmin();
  const [q, setQ] = useState(''), [open, setOpen] = useState<string | null>(null);
  const people = useLoad((a) => a.call<{ id: string; email: string; name: string; membership: string; charter: boolean }[]>('GET', `/membership/people?q=${encodeURIComponent(q)}`), [q]);
  const apps = useLoad((a) => a.call<{ id: string; userId: string; status: string; product: string; email: string; name: string; arrivalDate: string | null; departureDate: string | null; note: string }[]>('GET', '/membership/applications'), []);
  const products = useLoad((a) => a.call<{ products: MembershipProduct[] }>('GET', '/membership/products'), []);
  const { run, pending, error } = useRun();
  return (
    <>
      <div className="ph"><div><p className="kick">Membership</p><h1>People</h1><p className="lede">Every person’s memberships, credits and history. Private membership itself is admitted under Applications.</p></div></div>
      <section className="card">
        <div className="card-h"><h3>Private Residency applications</h3></div>
        <Loaded state={apps}>{(rows) => rows.length ? <table><tbody>{rows.map((a) => <tr key={a.id}><td>{a.name || a.email}<div className="muted small">{a.email}</div></td><td>{a.product}<div className="muted small">{a.arrivalDate} – {a.departureDate}</div></td><td className="small">{a.note}</td><td>{HELD_STATUS_LABEL[a.status as keyof typeof HELD_STATUS_LABEL]}</td><td><button className="btn ghost sm" onClick={() => setOpen(a.userId)}>Open</button></td></tr>)}</tbody></table> : <p className="note">No applications waiting.</p>}</Loaded>
      </section>
      <section className="card">
        <div className="card-h"><h3>Give a membership</h3></div>
        <Loaded state={products}>{({ products: ps }) => (
          <form className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => api.call('POST', '/membership/grants', { email: f.get('email'), productId: f.get('product'), days: Number(f.get('days')) || undefined, note: f.get('note'), status: f.get('mode') }), () => { people.reload(); apps.reload(); }); }}>
            <label>Email<input name="email" type="email" required /></label>
            <label>Membership<select name="product">{ps.filter((p) => !['access', 'private', 'corporate'].includes(p.category)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>As<select name="mode"><option value="complimentary">Complimentary (management)</option><option value="approved">Approved, to be paid</option></select></label>
            <label>Days<input name="days" inputMode="numeric" placeholder="Package term" /></label>
            <label style={{ gridColumn: '1 / -1' }}>Note<input name="note" /></label>
            <div className="row"><button className="btn sm" disabled={pending}>Give</button></div>
          </form>
        )}</Loaded>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </section>
      <section className="card">
        <div className="card-h"><h3>Find someone</h3><input placeholder="Name or email" onKeyDown={(e) => { if (e.key === 'Enter') setQ((e.target as HTMLInputElement).value); }} /></div>
        <Loaded state={people}>{(rows) => <table><tbody>{rows.map((p) => <tr key={p.id}><td>{p.name || '—'}<div className="muted small">{p.email}</div></td><td>{p.membership}{p.charter ? ' · Charter' : ''}</td><td className="num"><button className="btn ghost sm" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Close' : 'Open'}</button></td></tr>)}</tbody></table>}</Loaded>
      </section>
      {open ? <Person id={open} /> : null}
    </>
  );
}
