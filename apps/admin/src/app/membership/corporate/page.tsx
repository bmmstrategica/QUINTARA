'use client';

/** Corporate accounts (enquiries to active agreements, seats and billing) and partner offers awaiting approval. */
import { formatMoney, MEMBERSHIP_CATEGORY_COPY } from '@quintara/domain';
import type { CorporateAccount, MembershipProduct, PartnerOffer } from '@quintara/domain';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

export default function CorporatePage() {
  const { api } = useAdmin();
  const list = useLoad((a) => a.call<CorporateAccount[]>('GET', '/membership/corporate'), []);
  const products = useLoad((a) => a.call<{ products: MembershipProduct[] }>('GET', '/membership/products'), []);
  const offers = useLoad((a) => a.call<PartnerOffer[]>('GET', '/membership/partner-offers'), []);
  const { run, pending, error } = useRun();
  return (
    <>
      <div className="ph"><div><p className="kick">Membership</p><h1>Corporate and partners</h1><p className="lede">Company enquiries, agreements, seats and central billing; and the offers partners propose for members.</p></div></div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <Loaded state={list}>{(accounts) => accounts.length ? <>{accounts.map((a) => (
        <section key={a.id} className="card">
          <div className="card-h"><h3>{a.name}</h3><span className="tag plain">{a.status}</span><span className="muted small">{a.billingEmail} · {a.seatsUsed}/{a.seats} seats{a.priceMinor !== null ? ` · ${formatMoney(a.priceMinor, a.currency)} a seat` : ''}</span></div>
          {a.notes ? <p className="small muted">{a.notes}</p> : null}
          <form className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const price = String(f.get('price') ?? ''); void run(() => api.call('PATCH', `/membership/corporate/${a.id}`, { status: f.get('status'), productId: f.get('product') || null, seats: Number(f.get('seats')), priceMinor: price ? Math.round(Number(price) * 100) : null }), list.reload); }}>
            <label>Status<select name="status" defaultValue={a.status}><option value="enquiry">Enquiry</option><option value="proposed">Proposed</option><option value="active">Active (management)</option><option value="suspended">Suspended</option><option value="closed">Closed</option></select></label>
            <Loaded state={products}>{({ products: ps }) => <label>Membership<select name="product" defaultValue={a.productId ?? ''}><option value="">Choose</option>{ps.filter((p) => ['passport', 'plus', 'corporate', 'private_residency'].includes(p.category)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}</Loaded>
            <label>Seats<input name="seats" type="number" min={0} defaultValue={a.seats} /></label>
            <label>Negotiated price a seat (R)<input name="price" inputMode="decimal" defaultValue={a.priceMinor === null ? '' : a.priceMinor / 100} /></label>
            <div className="row"><button className="btn ghost sm" disabled={pending}>Save</button></div>
          </form>
          {a.status === 'active' ? <form className="row" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); void run(() => api.call('POST', `/membership/corporate/${a.id}/seats`, { email: f.get('email'), name: f.get('name') }).then(() => form.reset()), list.reload); }}>
            <input name="name" placeholder="Employee’s name" /><input name="email" type="email" placeholder="Their email" required /><button className="btn sm" disabled={pending}>Give a seat</button>
          </form> : null}
          {a.seatList.length ? <ul className="small muted">{a.seatList.map((s) => <li key={s.email}>{s.name || s.email} · {s.email} · {new Date(s.assignedAt).toLocaleDateString('en-ZA')}</li>)}</ul> : null}
        </section>
      ))}</> : <section className="card"><p className="note">No corporate enquiries yet. They arrive from the Corporate page in the app.</p></section>}</Loaded>
      <section className="card">
        <div className="card-h"><h3>Partner offers for members</h3></div>
        <Loaded state={offers}>{(rows) => rows.length ? <table><tbody>{rows.map((o) => <tr key={o.id}><td>{o.title}<div className="muted small">{o.partnerName} · {o.categories.map((c) => MEMBERSHIP_CATEGORY_COPY[c].name).join(', ')} · {o.redemptions} used</div></td><td>{o.status}</td>
          <td className="num">{o.status !== 'active' ? <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/membership/partner-offers/${o.id}`, { status: 'active' }), offers.reload)}>Approve</button> : <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/membership/partner-offers/${o.id}`, { status: 'paused' }), offers.reload)}>Pause</button>}
            {o.status === 'pending' ? <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/membership/partner-offers/${o.id}`, { status: 'declined' }), offers.reload)}>Decline</button> : null}</td></tr>)}</tbody></table> : <p className="note">Partners propose offers from their Partner Portal.</p>}</Loaded>
      </section>
    </>
  );
}
