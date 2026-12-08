'use client';

/**
 * QÉRA Resolve: a real-world problem, coordinated to completion. QÉRA matches verified providers, the Lifestyle
 * Curator gathers quotes, the member approves, and each stage is shown as it truly stands. Emergencies go straight to
 * the emergency services.
 */
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { CASE_STAGES, CASE_STATUS_LABEL, formatMoney, RESOLVE_SCENARIOS, SCENARIO_COPY } from '@quintara/domain';
import type { ResolveCase, ResolveScenario } from '@quintara/domain';
import { SafetyCard } from '@/components/city';
import { Sh } from '@/components/cos';
import { ActionError, ResourceView } from '@/components/states';

const CLASS: Record<string, string> = { quotes_ready: 'wait', approved: 'ready', scheduled: 'ok', in_progress: 'ok', completed: 'ok', cancelled: 'bad', escalated: 'wait', finding_providers: 'watch', new: '' };

function Tracker({ c }: { c: ResolveCase }) {
  const at = c.status === 'escalated' ? 1 : c.status === 'in_progress' ? 4 : CASE_STAGES.indexOf(c.status);
  return <>
    <div className="res-track" aria-hidden="true">{CASE_STAGES.map((s, i) => <span key={s} className={i <= at ? 'on' : ''} />)}</div>
    <div className="res-track-l" aria-hidden="true">{['Received', 'Providers', 'Quotes', 'Approved', 'Scheduled', 'Done'].map((s) => <span key={s}>{s}</span>)}</div>
  </>;
}

function CaseCard({ c, open, reload }: { c: ResolveCase; open: boolean; reload: () => void }) {
  const act = useAction(async (api, body: Record<string, unknown>) => { await api.qera('POST', `/resolve/${c.id}`, body); return true; });
  const [rating, setRating] = useState(5), [note, setNote] = useState('');
  const go = async (body: Record<string, unknown>) => { if (await act.run(body)) reload(); };
  return (
    <div className="cos-card" id={c.id} style={open ? { borderColor: 'var(--q-accent)' } : undefined}>
      <div className="cos-row" style={{ justifyContent: 'space-between' }}><p className="kick">{SCENARIO_COPY[c.scenario].title}{c.area ? ` · ${c.area}` : ''}</p><span className={`cos-st ${CLASS[c.status] ?? ''}`}>{CASE_STATUS_LABEL[c.status]}</span></div>
      <h3>{c.title}</h3>
      {c.status !== 'cancelled' ? <Tracker c={c} /> : null}
      {c.matches.length && ['new', 'finding_providers'].includes(c.status) ? <p className="cos-sm">Verified providers found: {c.matches.map((m) => `${m.name}${m.rating ? ` (${m.rating}★)` : ''}`).join(', ')}. Your Lifestyle Curator is asking for quotes.</p> : null}
      {c.provider ? <p className="cos-sm">Provider: <b>{c.provider.name}</b>{c.provider.phone && ['approved', 'scheduled', 'in_progress'].includes(c.status) ? <> · <a href={`tel:${c.provider.phone.replace(/\s/g, '')}`}>{c.provider.phone}</a></> : null}</p> : null}
      {c.scheduledFor ? <p className="cos-sm">Booked for {new Date(c.scheduledFor).toLocaleString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.</p> : null}
      {c.quotes.length ? <div className="cos-list">{c.quotes.map((q) => (
        <div key={q.id} className="cos-li top"><div className="t"><b>{q.providerName}{q.verified ? ' · verified' : ''}</b><span>{q.amountMinor !== null ? formatMoney(q.amountMinor, q.currency) : 'Price on inspection'}{q.available ? ` · ${q.available}` : ''}</span>{q.notes ? <span>{q.notes}</span> : null}</div>
          {q.status === 'received' && c.status === 'quotes_ready' ? <button className="btn small" disabled={act.pending} onClick={() => void go({ action: 'accept', quoteId: q.id })}>Approve</button> : <span className="cos-st">{q.status}</span>}
        </div>))}</div> : null}
      {['approved', 'scheduled', 'in_progress', 'escalated'].includes(c.status) ? (
        <form className="cos-row" onSubmit={(e) => { e.preventDefault(); void go({ action: 'complete', rating, note }); }}>
          <label className="cos-field inline">How was it?<select value={rating} onChange={(e) => setRating(Number(e.target.value))}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} ★</option>)}</select></label>
          <label className="cos-field inline">Note<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
          <button className="btn quiet small" disabled={act.pending}>It is done</button>
        </form>
      ) : null}
      <details><summary className="cos-sm">History</summary><ul className="cos-ul">{c.events.map((e) => <li key={e.id}>{new Date(e.createdAt).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}: {e.note}</li>)}</ul></details>
      {!['completed', 'cancelled'].includes(c.status) ? <button className="link cos-sm" disabled={act.pending} onClick={() => void go({ action: 'cancel' })}>Cancel this request</button> : null}
      <ActionError error={act.error} />
    </div>
  );
}

function Resolve() {
  const { session, guest, status } = useSession();
  const focus = useSearchParams().get('case');
  const signedIn = Boolean(session || guest);
  const [scenario, setScenario] = useState<ResolveScenario>('household_repair');
  const [title, setTitle] = useState(''), [details, setDetails] = useState(''), [area, setArea] = useState(''), [urgency, setUrgency] = useState('routine');
  const [emergency, setEmergency] = useState(false);
  const cases = useResource((api) => (signedIn ? api.qera<ResolveCase[]>('GET', '/resolve') : Promise.resolve([])), [signedIn]);
  const open = useAction(async (api) => api.qera<{ emergency: boolean }>('POST', '/resolve', { scenario, title, details, area, urgency }));
  if (status === 'ready' && !signedIn) return <div className="cos-page"><Sh kick="QÉRA Resolve" title="Consider it handled." /><SafetyCard /><p className="cos-sm muted">Sign in, or create a free guest account if you are visiting, to have QÉRA coordinate a repair, a disruption or a lost document.</p><p className="cos-row"><Link className="btn small" href="/sign-in">Sign in</Link><Link className="btn quiet small" href="/join">Visiting? Join as a guest</Link></p></div>;
  return (
    <div className="cos-page">
      <Sh kick="QÉRA Resolve" title="Tell me what has happened. I will coordinate it to completion." />
      {emergency ? <div className="emergency" role="alert"><h3>This sounds like an emergency. Call for help now.</h3><SafetyCard /><p className="cos-sm">Once you are safe, I can help with everything that follows.</p><button className="btn quiet small" onClick={() => setEmergency(false)}>Close</button></div> : null}
      <div className="cos-grid two top">
        <div className="cos-card">
          <h3>New request</h3>
          <form className="cos-form" onSubmit={async (e) => { e.preventDefault(); const r = await open.run(); if (r?.emergency) setEmergency(true); else if (r) { setTitle(''); setDetails(''); cases.reload(); } }}>
            <label className="cos-field">What kind of problem<select value={scenario} onChange={(e) => setScenario(e.target.value as ResolveScenario)}>{RESOLVE_SCENARIOS.map((s) => <option key={s} value={s}>{SCENARIO_COPY[s].title}</option>)}</select></label>
            <p className="cos-sm muted">{SCENARIO_COPY[scenario].guidance}</p>
            <label className="cos-field">In a sentence<input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} maxLength={160} placeholder="The geyser is leaking through the ceiling" /></label>
            <label className="cos-field">Details<textarea rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={3000} placeholder="Where, when it started, access, anything the provider should know" /></label>
            <div className="cos-grid two">
              <label className="cos-field">Area<input value={area} onChange={(e) => setArea(e.target.value)} maxLength={80} placeholder="Sea Point" /></label>
              <label className="cos-field">How soon<select value={urgency} onChange={(e) => setUrgency(e.target.value)}><option value="routine">This week is fine</option><option value="soon">In the next day</option><option value="urgent">Now</option></select></label>
            </div>
            <button className="btn" disabled={open.pending || title.trim().length < 3}>Resolve this</button>
            <ActionError error={open.error} />
          </form>
        </div>
        <SafetyCard />
      </div>
      <Sh kick="Resolution dashboard" title="Your requests" />
      <ResourceView resource={cases} isEmpty={(r) => r.length === 0} empty={<p className="cos-note">No requests yet.</p>}>
        {(list) => <div className="cos-grid two top">{list.map((c) => <CaseCard key={c.id} c={c} open={c.id === focus} reload={cases.reload} />)}</div>}
      </ResourceView>
    </div>
  );
}

export default function ResolvePage() { return <Suspense fallback={null}><Resolve /></Suspense>; }
