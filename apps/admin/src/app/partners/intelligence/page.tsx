'use client';

/**
 * QÉRA for partners: what Quintara can tell a partner from bookings made through it. Demand forecast, availability
 * optimisation, the booking assistant, customer insights (aggregated, small groups withheld), cross-selling, review
 * and revenue intelligence (said plainly where Quintara does not hold the data), campaigns and descriptions drafted
 * by QÉRA for approval. Read by staff on the partner's behalf, and by the partner in its own Partner Portal.
 */
import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useCan, useLoad, useRun } from '@/lib/admin';

interface Summary { id: string; name: string; category: string; area: string; status: string; requests: number; confirmed: number; privilegeUses: number }
interface Campaign { id: string; goal: string; audience: string; title: string; body: string; status: 'draft' | 'approved' | 'rejected'; createdAt: string }
interface Intel {
  partner: { id: string; name: string; category: string; area: string; offer: string; summary: string; bookable: boolean };
  kpis: { requests90: number; confirmed90: number; confirmRate: number | null; guests90: number; privilegeUses90: number; avgParty: number | null; responseHours: number | null };
  forecast: { date: string; label: string; expected: number; basis: string }[]; forecastNote: string;
  weekdays: { day: string; requests: number }[]; quietSlots: { label: string; detail: string }[];
  inbox: { id: string; member: string; date: string; time: string | null; partySize: number; notes: string; status: string; createdAt: string }[];
  insights: { label: string; value: string }[]; insightsNote: string; crossSell: { label: string; detail: string }[];
  reviews: string; revenue: string; campaigns: Campaign[]; aiAvailable: boolean;
}
const GOALS: [string, string][] = [['fill', 'Fill quieter tables'], ['menu', 'Promote a new menu or offer'], ['private', 'Private dining and events for companies'], ['visitors', 'Welcome international visitors']];
const AUDIENCES: [string, string][] = [['likes', 'Members whose tastes match'], ['area', 'Members who book in this area'], ['visitors', 'International visitors this month'], ['all', 'All members in the city']];

export default function PartnerIntelligencePage() {
  const list = useLoad((a) => a.call<Summary[]>('GET', '/partner-intelligence'));
  const [id, setId] = useState<string | null>(null);
  return (
    <>
      <div className="ph">
        <div><p className="kick">Quintara Partner Portal · QÉRA Intelligence</p><h1>QÉRA for partners</h1><p className="lede">What Quintara can tell each partner from the bookings made through it: demand, quiet times, who books, what pairs well, and campaigns QÉRA drafts for your approval. Figures come only from Quintara&rsquo;s own records.</p></div>
        <Link className="btn ghost" href="/partners"><Icon name="building" />Partners</Link>
      </div>
      <Loaded state={list}>{(rows) => (
        <>
          <div className="seg" role="tablist" aria-label="Partners" style={{ flexWrap: 'wrap' }}>{rows.map((r) => <button key={r.id} role="tab" aria-selected={(id ?? rows[0]?.id) === r.id} aria-pressed={(id ?? rows[0]?.id) === r.id} onClick={() => setId(r.id)}>{r.name}{r.requests ? ` · ${r.requests}` : ''}</button>)}</div>
          {rows.length ? <Detail key={id ?? rows[0]!.id} id={id ?? rows[0]!.id} /> : <p className="note">No partners in this city yet.</p>}
        </>
      )}</Loaded>
    </>
  );
}

function Detail({ id }: { id: string }) {
  const { api } = useAdmin();
  const state = useLoad((a) => a.call<Intel>('GET', `/partner-intelligence/${id}`), [id]);
  const { run, pending, error } = useRun();
  const approve = useCan('admin.content.manage');
  const [desc, setDesc] = useState<{ text: string; byModel: boolean } | null>(null);
  return (
    <Loaded state={state}>{(d) => {
      const max = Math.max(1, ...d.forecast.map((f) => f.expected));
      return (
        <>
          <div className="kpis" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
            <div className="kpi"><span className="lb">Booking requests, 90 days</span><span className="v">{d.kpis.requests90}</span><span className="d">{d.kpis.confirmed90} confirmed</span></div>
            <div className="kpi"><span className="lb">Confirmation rate</span><span className="v">{d.kpis.confirmRate === null ? '—' : `${d.kpis.confirmRate}%`}</span><span className="d">{d.kpis.responseHours === null ? 'No replies yet' : `Replies in about ${d.kpis.responseHours} h`}</span></div>
            <div className="kpi"><span className="lb">Guests confirmed</span><span className="v">{d.kpis.guests90}</span><span className="d">{d.kpis.avgParty ? `Average party ${d.kpis.avgParty}` : 'No bookings yet'}</span></div>
            <div className="kpi"><span className="lb">Privileges used</span><span className="v">{d.kpis.privilegeUses90}</span><span className="d">In 90 days</span></div>
          </div>

          <div className="two">
            <section className="card">
              <div className="card-h"><span className="mark"><Icon name="trend" /></span><h3>Demand forecast</h3><span className="tag plain">Next 14 days</span></div>
              <div className="hbars" role="img" aria-label="Expected booking requests per day">
                {d.forecast.map((f) => <div key={f.date} title={f.basis || undefined}><span>{f.label}</span><i style={{ width: `${(f.expected / max) * 100}%` }} /><b>{f.expected}</b></div>)}
              </div>
              <p className="muted small">{d.forecastNote}</p>
            </section>
            <section className="card">
              <div className="card-h"><span className="mark"><Icon name="cal" /></span><h3>Availability optimisation</h3></div>
              {d.quietSlots.length ? d.quietSlots.map((q) => <div key={q.label} className="row" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: 10 }}><div><b>{q.label}</b><p className="muted small" style={{ margin: 0 }}>{q.detail}</p></div></div>) : <p className="note">Shown once there are enough bookings through Quintara to tell the quiet days.</p>}
              <p className="muted small">Release unfilled slots to members by drafting a “Fill quieter tables” campaign below, or a seat on Last-Minute Access.</p>
            </section>
          </div>

          <section className="card">
            <div className="card-h"><span className="mark"><Icon name="inbox" /></span><h3>Booking assistant</h3><span className="tag plain">{d.inbox.length} waiting</span></div>
            <p className="muted small">Requests QÉRA has sent on members’ behalf. {d.partner.bookable ? `${d.partner.name} replies from the secure link in each email; QÉRA tells the member at once.` : 'This partner has no booking email in the directory, so members cannot request bookings through QÉRA yet.'}</p>
            {d.inbox.length ? <table><thead><tr><th>Member</th><th>When</th><th className="num">Guests</th><th>Notes</th><th>Asked</th></tr></thead><tbody>{d.inbox.map((b) => <tr key={b.id}><td>{b.member}</td><td>{b.date}{b.time ? ` · ${b.time}` : ''}</td><td className="num">{b.partySize}</td><td className="muted">{b.notes || '—'}</td><td>{new Date(b.createdAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })}</td></tr>)}</tbody></table> : <p className="note">Nothing waiting.</p>}
          </section>

          <div className="two">
            <section className="card">
              <div className="card-h"><span className="mark"><Icon name="users" /></span><h3>Customer insights</h3></div>
              {d.insights.length ? d.insights.map((i) => <div key={i.label} className="row" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: 8 }}><span>{i.label}</span><b>{i.value}</b></div>) : null}
              <p className="muted small">{d.insightsNote}</p>
            </section>
            <section className="card">
              <div className="card-h"><span className="mark"><Icon name="spark" /></span><h3>Cross-selling</h3></div>
              {d.crossSell.length ? d.crossSell.map((c) => <div key={c.label} style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}><b>{c.label}</b><p className="muted small" style={{ margin: 0 }}>{c.detail}</p></div>) : <p className="note">No pattern yet: shown once the same members often book another partner or service on the same day.</p>}
            </section>
          </div>

          <div className="two">
            <section className="card"><div className="card-h"><span className="mark"><Icon name="chat" /></span><h3>Review intelligence</h3></div><p className="muted">{d.reviews}</p></section>
            <section className="card"><div className="card-h"><span className="mark"><Icon name="bank" /></span><h3>Revenue analytics</h3></div><p className="muted">{d.revenue}</p></section>
          </div>

          <div className="two">
            <section className="card">
              <div className="card-h"><span className="mark"><Icon name="chat" /></span><h3>Intelligent campaigns</h3><span className="tag plain">{d.aiAvailable ? 'Drafted by QÉRA' : 'From a template'}</span></div>
              <form className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => api.call('POST', `/partner-intelligence/${id}/campaigns`, { goal: f.get('goal'), audience: f.get('audience'), detail: f.get('detail') }), state.reload); }}>
                <label>Goal<select name="goal">{GOALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label>Audience (aggregated, never individuals)<select name="audience">{AUDIENCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label style={{ gridColumn: '1 / -1' }}>The offer (optional)<input name="detail" maxLength={300} placeholder="Three-course summer menu with a glass of Cap Classique, Tuesdays from 18:00" /></label>
                <div className="row"><button className="btn sm" disabled={pending}>Draft a campaign</button></div>
              </form>
              {d.campaigns.map((c) => (
                <div key={c.id} className="card" style={{ background: 'var(--bg)' }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}><span className="muted small">{c.goal} · {c.audience}</span><span className={`tag ${c.status === 'approved' ? 'ok' : c.status === 'rejected' ? 'bad' : 'gold'}`}>{c.status === 'draft' ? 'Draft: needs approval' : c.status === 'approved' ? 'Approved' : 'Rejected'}</span></div>
                  <b>{c.title}</b><p style={{ margin: 0 }}>{c.body}</p>
                  {c.status === 'draft' && approve ? <div className="row"><button className="btn sm" disabled={pending} onClick={() => void run(() => api.call('PATCH', `/partner-intelligence/campaigns/${c.id}`, { status: 'approved' }), state.reload)}>Approve</button><button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('PATCH', `/partner-intelligence/campaigns/${c.id}`, { status: 'rejected' }), state.reload)}>Reject</button></div> : null}
                </div>
              ))}
              <p className="muted small">QÉRA never sends a campaign. An approved one is posted by the content team as an announcement.</p>
            </section>
            <section className="card">
              <div className="card-h"><span className="mark"><Icon name="edit" /></span><h3>Content generation</h3></div>
              <p className="muted small">A description of {d.partner.name} for its page, drafted from its directory entry, for you to edit and paste into the partner.</p>
              <button className="btn ghost sm" disabled={pending} onClick={() => void run(async () => setDesc(await api.call<{ text: string; byModel: boolean }>('POST', `/partner-intelligence/${id}/description`)))}>Draft a description</button>
              {desc ? <><textarea rows={5} defaultValue={desc.text} aria-label="Draft description" /><p className="muted small">{desc.byModel ? 'Drafted by QÉRA from the directory entry. Check it before use.' : 'QÉRA’s AI service is off, so this is built from the directory entry.'}</p></> : null}
            </section>
          </div>
          <PortalAccess id={id} name={d.partner.name} />
          {error ? <p className="error" role="alert">{error}</p> : null}
        </>
      );
    }}</Loaded>
  );
}

interface Access { users: { userId: string; email: string; name: string; since: string }[]; invites: { id: string; email: string; sentAt: string; expiresAt: string }[] }

/** Who may open the Partner Portal for this partner: invited by email, and removable at any time. */
function PortalAccess({ id, name }: { id: string; name: string }) {
  const { api } = useAdmin();
  const state = useLoad((a) => a.call<Access>('GET', `/partner-intelligence/${id}/portal`), [id]);
  const { run, pending, error } = useRun();
  const [sent, setSent] = useState<string | null>(null);
  return (
    <section className="card">
      <div className="card-h"><span className="mark"><Icon name="users" /></span><h3>Partner Portal access</h3><span className="tag plain">QÉRA for partners</span></div>
      <p className="muted small">Invite {name}’s contact by email. The link in the email, opened within 14 days while signed in, gives that account the Partner Portal for {name}: booking requests to answer, demand, and campaigns drafted for Quintara’s approval.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const email = String(new FormData(form).get('email') ?? ''); void run(async () => { await api.call('POST', `/partner-intelligence/${id}/portal/invites`, { email }); setSent(email); form.reset(); }, state.reload); }}>
        <label>Email address<input name="email" type="email" required maxLength={200} placeholder="reservations@partner.co.za" /></label>
        <div className="row"><button className="btn sm" disabled={pending}>Send the invitation</button></div>
      </form>
      {sent ? <p className="note" role="status">Invitation sent to {sent}.</p> : null}
      <Loaded state={state}>{(a) => (
        <>
          {a.users.length ? <table><thead><tr><th>Has access</th><th>Since</th><th /></tr></thead><tbody>{a.users.map((u) => <tr key={u.userId}><td>{u.name ? `${u.name} · ` : ''}{u.email || 'Account deleted'}</td><td>{new Date(u.since).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}</td><td className="num"><button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('DELETE', `/partner-intelligence/${id}/portal/users/${u.userId}`), state.reload)}>Remove</button></td></tr>)}</tbody></table> : <p className="note">No one has access yet.</p>}
          {a.invites.length ? <p className="muted small">Waiting to be opened: {a.invites.map((i) => i.email).join(', ')}.</p> : null}
        </>
      )}</Loaded>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </section>
  );
}
