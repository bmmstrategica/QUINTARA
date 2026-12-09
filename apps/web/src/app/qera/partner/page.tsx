'use client';

/**
 * QÉRA for partners: the Quintara Partner Portal. A partner's own view of what Quintara can tell it from bookings
 * made through Quintara: the requests QÉRA has sent (answered here, and QÉRA tells the member), demand for the next
 * two weeks, quiet slots, campaigns drafted for Quintara's approval, aggregated insights, and a refreshed description.
 * Only for accounts Quintara has invited for that partner.
 */
import { PartnerMembers } from '@/components/partner-members';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { Sh, Status } from '@/components/cos';
import { ActionError, ResourceView } from '@/components/states';

interface Campaign { id: string; goal: string; audience: string; title: string; body: string; status: 'draft' | 'approved' | 'rejected'; createdAt: string }
interface Portal {
  partner: { id: string; name: string; category: string; area: string; offer: string; summary: string; bookable: boolean };
  kpis: { requests90: number; confirmed90: number; confirmRate: number | null; guests90: number; privilegeUses90: number; avgParty: number | null; responseHours: number | null };
  forecast: { date: string; label: string; expected: number; basis: string }[]; forecastNote: string;
  quietSlots: { label: string; detail: string }[];
  inbox: { id: string; member: string; date: string; time: string | null; partySize: number; notes: string; status: string; createdAt: string }[];
  insights: { label: string; value: string }[]; insightsNote: string; crossSell: { label: string; detail: string }[];
  reviews: string; revenue: string; campaigns: Campaign[]; aiAvailable: boolean;
}
const GOALS: [string, string][] = [['fill', 'Fill quieter tables'], ['menu', 'Promote a new menu or offer'], ['private', 'Private dining and events for companies'], ['visitors', 'Welcome international visitors']];
const AUDIENCES: [string, string][] = [['likes', 'Members whose tastes match yours'], ['area', 'Members who book in your area'], ['visitors', 'International visitors this month'], ['all', 'All members in the city']];
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });

export default function PartnerPortalPage() {
  const { session, guest, status } = useSession();
  const signedIn = Boolean(session || guest);
  const mine = useResource((api) => (signedIn ? api.qera<{ partners: { id: string; name: string; category: string }[] }>('GET', '/partner') : Promise.resolve({ partners: [] })), [signedIn]);
  const [id, setId] = useState<string | null>(null);
  // A partner named in the address (?id=, from the Partner Portal) first; otherwise the first one.
  useEffect(() => { if (id || !mine.data?.partners[0]) return; const want = new URLSearchParams(window.location.search).get('id'); setId(mine.data.partners.find((p) => p.id === want)?.id ?? mine.data.partners[0].id); }, [id, mine.data]);
  if (status === 'ready' && !signedIn) return <div className="cos-page"><Sh kick="Quintara Partner Portal" title="QÉRA for partners." /><p className="cos-sm muted">Sign in with the account Quintara invited. <Link href="/sign-in">Sign in</Link></p></div>;
  return (
    <div className="cos-page">
      <ResourceView resource={mine}>{(m) => !m.partners.length ? (
        <>
          <Sh kick="Quintara Partner Portal · QÉRA Intelligence" title="QÉRA for partners." />
          <div className="cos-card"><p>This account has no partner portal yet.</p><p className="cos-sm muted">Quintara invites each partner’s contact by email. Open the link in that email while signed in, and the portal for your business appears here. To be invited, ask your Quintara partnerships contact.</p></div>
        </>
      ) : (
        <>
          {m.partners.length > 1 ? <div className="cos-seg" role="group" aria-label="Partner">{m.partners.map((p) => <button key={p.id} type="button" aria-pressed={id === p.id} onClick={() => setId(p.id)}>{p.name}</button>)}</div> : null}
          {id ? <PortalView key={id} id={id} /> : null}
        </>
      )}</ResourceView>
    </div>
  );
}

function PortalView({ id }: { id: string }) {
  const d = useResource((api) => api.qera<Portal>('GET', `/partner/${id}`), [id]);
  const answer = useAction(async (api, a: { booking: string; answer: 'confirm' | 'decline'; note: string }) => { await api.qera('POST', `/partner/${id}/bookings/${a.booking}`, { answer: a.answer, note: a.note }); return true; });
  const campaign = useAction((api, b: { goal: string; audience: string; detail: string }) => api.qera<Campaign>('POST', `/partner/${id}/campaigns`, b));
  const describe = useAction((api) => api.qera<{ text: string; byModel: boolean }>('POST', `/partner/${id}/description`));
  const [desc, setDesc] = useState<{ text: string; byModel: boolean } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  return (
    <ResourceView resource={d}>{(p) => {
      const max = Math.max(1, ...p.forecast.map((f) => f.expected));
      const busiest = [...p.forecast].sort((a, b) => b.expected - a.expected).filter((f) => f.expected > 0).slice(0, 2);
      return (
        <>
          <Sh kick="Quintara Partner Portal · QÉRA Intelligence" title={p.partner.name}><p>{p.partner.category}{p.partner.area ? ` · ${p.partner.area}` : ''} · the last 90 days through Quintara</p></Sh>
          <div className="cos-stats wide" role="list">
            <div role="listitem"><b>{p.kpis.requests90}</b><span>Booking requests through Quintara</span></div>
            <div role="listitem"><b>{p.kpis.confirmRate === null ? '—' : `${p.kpis.confirmRate}%`}</b><span>Confirmed{p.kpis.responseHours === null ? '' : `, in about ${p.kpis.responseHours} h`}</span></div>
            <div role="listitem"><b>{p.kpis.guests90}</b><span>Guests confirmed{p.kpis.avgParty ? ` · parties of ${p.kpis.avgParty}` : ''}</span></div>
            <div role="listitem"><b>{p.kpis.privilegeUses90}</b><span>Member privileges used</span></div>
          </div>

          <PartnerMembers partnerId={id} />

          <section className="cos-stack" aria-labelledby="pp-inbox">
            <Sh id="pp-inbox" title="Booking assistant"><p>Requests QÉRA has sent you. Reply here; QÉRA tells the member.</p></Sh>
            {p.inbox.length ? <div className="cos-list">{p.inbox.map((b) => (
              <div key={b.id} className="cos-li top">
                <div className="t"><b>{b.member} · {day(b.date)}{b.time ? ` · ${b.time}` : ''} · {b.partySize} {b.partySize === 1 ? 'guest' : 'guests'}</b><span>{b.notes || 'No special requests'}</span></div>
                <div className="cos-row wrap">
                  <button type="button" className="btn green small" disabled={answer.pending} onClick={async () => { if (await answer.run({ booking: b.id, answer: 'confirm', note: '' })) { setDone(`Confirmed. QÉRA tells ${b.member.split(' ')[0]}: “Consider it arranged.”`); d.reload(); } }}>Confirm</button>
                  <button type="button" className="btn quiet small" disabled={answer.pending} onClick={async () => { if (await answer.run({ booking: b.id, answer: 'decline', note: 'Fully booked' })) { setDone(`Declined. The Lifestyle Curator offers ${b.member.split(' ')[0]} an alternative.`); d.reload(); } }}>Fully booked</button>
                </div>
              </div>
            ))}</div> : <p className="cos-note">{p.partner.bookable ? 'Nothing waiting. New requests appear here and in your email.' : 'Your directory entry has no booking email yet, so members cannot request bookings through QÉRA. Ask Quintara to add one.'}</p>}
            {done ? <p className="cos-sm" role="status"><Status s="confirmed" label="Sent" /> {done}</p> : null}
            <ActionError error={answer.error} />
          </section>

          <section className="cos-grid two top">
            <div className="cos-card">
              <div className="cos-row spread"><h3>Demand forecast</h3><span className="cos-sm muted">Next 14 days</span></div>
              <div className="cos-bars" role="img" aria-label={`Expected booking requests per day${busiest.length ? `, busiest ${busiest.map((f) => f.label).join(' and ')}` : ''}`}>
                {p.forecast.map((f) => <div key={f.date} title={f.basis || `${f.expected} expected`}><i className={f.expected >= max * .85 && f.expected > 0 ? 'hi' : ''} style={{ height: `${Math.max(4, (f.expected / max) * 120)}px` }} /><small>{f.label.slice(0, 1)}</small></div>)}
              </div>
              <p className="cos-sm muted">{p.forecastNote}{busiest.length ? ` Busiest: ${busiest.map((f) => f.label).join(' and ')}.` : ''}</p>
            </div>
            <div className="cos-card">
              <h3>Availability optimisation</h3>
              <p className="cos-sm muted">The days Quintara members book you least, and a way to fill them.</p>
              {p.quietSlots.length ? <div className="cos-list">{p.quietSlots.map((q) => (
                <div key={q.label} className="cos-li"><div className="t"><b>{q.label}</b><span>{q.detail}</span></div>
                  <button type="button" className="btn green small" disabled={campaign.pending} onClick={async () => { if (await campaign.run({ goal: 'fill', audience: 'likes', detail: `${q.label}s at ${p.partner.name}` })) d.reload(); }}>Offer to matching members</button></div>
              ))}</div> : <p className="cos-note">Shown once there are enough bookings through Quintara to tell your quiet days.</p>}
            </div>
          </section>

          <section className="cos-grid two top">
            <div className="cos-card">
              <h3>Intelligent campaigns</h3>
              <form className="cos-form" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); if (await campaign.run({ goal: String(f.get('goal')), audience: String(f.get('audience')), detail: String(f.get('detail') ?? '') })) d.reload(); }}>
                <label className="cos-field">Goal<select name="goal">{GOALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label className="cos-field">Audience (aggregated, never individuals)<select name="audience">{AUDIENCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label className="cos-field">Your offer (optional)<input name="detail" maxLength={300} placeholder="Three-course summer menu with a glass of Cap Classique, Tuesdays from 18:00" /></label>
                <button className="btn green small" disabled={campaign.pending}>{campaign.pending ? 'Drafting' : 'Draft a campaign'}</button>
              </form>
              <ActionError error={campaign.error} />
              {p.campaigns.map((c) => (
                <div key={c.id} className="cos-card inset">
                  <span className="eyebrow">{c.status === 'draft' ? 'Draft · for Quintara’s approval before sending' : c.status === 'approved' ? 'Approved by Quintara' : 'Not approved'}</span>
                  <h4>{c.title}</h4><p className="cos-sm">{c.body}</p>
                  <p className="cos-sm muted">{c.goal} · {c.audience} · sent in the app, never by email</p>
                </div>
              ))}
            </div>
            <div className="cos-card">
              <h3>Customer insights</h3>
              <p className="cos-sm muted">{p.insightsNote}</p>
              {p.insights.map((i) => <div key={i.label} className="cos-row spread cos-rule"><span>{i.label}</span><b className="cos-num">{i.value}</b></div>)}
            </div>
          </section>

          <section className="cos-grid two">
            <article className="cos-card"><span className="eyebrow">Review intelligence</span><h4>What guests say</h4><p className="cos-sm muted">{p.reviews}</p></article>
            <article className="cos-card"><span className="eyebrow">Cross-selling</span><h4>A partnership worth making</h4>
              {p.crossSell.length ? p.crossSell.map((c) => <p key={c.label} className="cos-sm"><b>{c.label}</b>: <span className="muted">{c.detail}</span></p>) : <p className="cos-sm muted">No pattern yet: shown once the same members often book another partner or service on the same day as you.</p>}
            </article>
            <article className="cos-card"><span className="eyebrow">Content generation</span><h4>Your description, refreshed</h4>
              <p className="cos-sm muted">A new description for your Quintara page, drafted from your directory entry, for your edit. Send the final text to Quintara to publish.</p>
              <button type="button" className="btn quiet small" disabled={describe.pending} onClick={async () => { const t = await describe.run(); if (t) setDesc(t); }}>{describe.pending ? 'Drafting' : 'See the draft'}</button>
              {desc ? <><textarea className="cos-textarea" rows={5} defaultValue={desc.text} aria-label="Draft description" /><p className="cos-sm muted">{desc.byModel ? 'Drafted by QÉRA. Check it before use.' : 'Built from your directory entry.'}</p></> : null}
              <ActionError error={describe.error} />
            </article>
            <article className="cos-card"><span className="eyebrow">Revenue</span><h4>Through Quintara</h4><p className="cos-sm muted">{p.revenue}</p></article>
          </section>
        </>
      );
    }}</ResourceView>
  );
}
