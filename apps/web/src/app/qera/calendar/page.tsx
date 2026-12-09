'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { CALENDAR_PROVIDER_HELP, CALENDAR_PROVIDER_LABEL, CALENDAR_PROVIDERS, formatDateTime } from '@quintara/domain';
import type { CalendarProvider, CalendarState } from '@quintara/domain';
import { ActionError, ResourceView } from '@/components/states';
import { Ic, Sh } from '@/components/cos';
import { GoogleConnect } from '@/components/qera-launch';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Agenda { connection: { configured: boolean; connected: boolean; calendar: boolean; error: string | null }; events: Row[]; conflicts: { a: string; b: string; at: string }[]; prep: Row[]; requests: Row[] }
const at = (iso: string) => new Date(iso).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** QÉRA Agenda: the week ahead from Google Calendar (or a calendar address), clashes, meeting preparation, and meetings QÉRA proposes for approval. */
export default function AgendaPage() {
  const { session } = useSession();
  const agenda = useResource((api) => api.qera<Agenda>('GET', '/agenda'));
  return (
    <div className="cos-page">
      <Sh kick="QÉRA Agenda" title="Your week"><p>Meetings, clashes and preparation. A meeting QÉRA suggests is added to your calendar only when you approve it.</p></Sh>
      <ResourceView resource={agenda}>{(a) => <AgendaView a={a} reload={agenda.reload} />}</ResourceView>
      {session ? <details className="cos-card"><summary>Or connect a calendar by its private address (Apple, Outlook or Google)</summary><AddressCalendar /></details> : null}
    </div>
  );
}

function AgendaView({ a, reload }: { a: Agenda; reload: () => void }) {
  const propose = useAction(async (api, body: Row) => { await api.qera('POST', '/agenda/requests', body); return true; });
  const decide = useAction(async (api, id: string, decision: string) => { await api.qera('POST', `/agenda/requests/${id}`, { decision }); return true; });
  const [open, setOpen] = useState(false);
  const days = [...new Set(a.events.map((e) => new Date(e.startsAt).toDateString()))];
  return (
    <>
      {!a.connection.calendar ? <div className="cos-card cos-list"><GoogleConnect /></div> : null}
      {a.conflicts.length ? <div className="cos-banner warn"><Ic name="plan" size={18} /><span>{a.conflicts.map((c) => `${c.a} overlaps ${c.b} (${at(c.at)})`).join('; ')}</span></div> : null}
      {a.prep.length ? (
        <section className="cos-card"><h3>Prepared for you</h3>
          {a.prep.map((p) => <div key={p.id} className="td-prep" style={{ marginBottom: 10 }}><p className="kick">{at(p.startsAt)}{p.location ? ` · ${p.location}` : ''}</p><b>{p.title}</b>
            {p.attendees.length ? <span className="cos-sm">With {p.attendees.join(', ')}</span> : null}
            {p.recentEmails.length ? <span className="cos-sm muted">Recent emails: {p.recentEmails.join(' · ')}</span> : null}
            {p.remembered.length ? <span className="cos-sm muted">You asked me to remember: {p.remembered.join(' · ')}</span> : null}
            {p.openTasks.length ? <span className="cos-sm muted">Open: {p.openTasks.join(' · ')}</span> : null}</div>)}
        </section>
      ) : null}
      {a.requests.length ? <section className="cos-card"><h3>Waiting for your yes</h3>{a.requests.map((r) => <div key={r.id} className="as-item"><Ic name="plan" /><div><b>{r.title}</b><small>{at(r.startsAt)}{r.attendees.length ? ` · invites ${r.attendees.join(', ')}` : ''}{r.conflicts ? ` · clashes with ${r.conflicts}` : ''}</small></div>
        <div className="cos-row"><button type="button" className="btn small" disabled={decide.pending} onClick={async () => { if (await decide.run(r.id, 'approve')) reload(); }}>Add to calendar</button><button type="button" className="btn quiet small" onClick={async () => { if (await decide.run(r.id, 'cancel')) reload(); }}>No</button></div></div>)}</section> : null}
      <section className="cos-card">
        <div className="cos-row spread"><h3>The next seven days</h3><button type="button" className="btn quiet small" onClick={() => setOpen(!open)}><Ic name="plus" size={16} /> Schedule a meeting</button></div>
        {open ? (
          <form className="cos-stack" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const start = new Date(String(f.get('start'))); const end = new Date(start.getTime() + Number(f.get('minutes')) * 60_000);
            if (await propose.run({ title: String(f.get('title')), startsAt: start.toISOString(), endsAt: end.toISOString(), location: String(f.get('location') ?? ''), attendees: String(f.get('attendees') ?? '').split(/[,\s]+/).filter(Boolean) })) { setOpen(false); reload(); } }}>
            <label className="cos-field">What<input name="title" required maxLength={200} /></label>
            <div className="cos-row wrap"><label className="cos-field">When<input name="start" type="datetime-local" required /></label><label className="cos-field">How long<select name="minutes" defaultValue="60"><option value="30">30 minutes</option><option value="60">An hour</option><option value="90">90 minutes</option><option value="120">Two hours</option></select></label></div>
            <label className="cos-field">Where<input name="location" maxLength={200} /></label>
            <label className="cos-field">Invite (emails)<input name="attendees" placeholder="name@company.com, …" /></label>
            <button className="btn small" disabled={propose.pending}>Propose; I approve next</button>
          </form>
        ) : null}
        <ActionError error={propose.error ?? decide.error} />
        {days.length ? days.map((d) => <div key={d}><p className="kick">{new Date(d).toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          {a.events.filter((e) => new Date(e.startsAt).toDateString() === d).map((e) => <div key={e.id} className="as-item"><span className="cos-sm muted" style={{ width: 52 }}>{e.allDay ? 'All day' : new Date(e.startsAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}</span><div><b>{e.title}</b><small>{[e.location, e.attendees.length ? `${e.attendees.length} invited` : ''].filter(Boolean).join(' · ')}</small></div><span /></div>)}</div>)
          : <p className="cos-sm muted">{a.connection.calendar ? 'Nothing in the next seven days.' : 'Connect your calendar to see your week here.'}</p>}
      </section>
    </>
  );
}

/** Connecting a calendar by its private address (the earlier way, kept for Apple and Outlook). */
function AddressCalendar() {
  const state = useResource((api) => api.getCalendar());
  return (
    <>
      <div className="head"><div>
        <h2>Your calendar</h2>
        <p className="lede">Connect your calendar and QÉRA puts your own meetings beside what Quintara has arranged, so your daily brief shows the day as it really is. It is your choice, and you can disconnect at any time.</p>
      </div></div>
      <ResourceView resource={state}>{(current) => (current.connection ? <Connected state={current} onChanged={state.reload} /> : <Connect onConnected={state.reload} />)}</ResourceView>
    </>
  );
}

function Connect({ onConnected }: { onConnected: () => void }) {
  const [provider, setProvider] = useState<CalendarProvider>('google');
  const [address, setAddress] = useState('');
  const [showTitles, setShowTitles] = useState(true);
  const [consent, setConsent] = useState(false);
  const connect = useAction((api) => api.connectCalendar({ provider, address, showTitles, consent: consent as true }));
  return (
    <div className="split">
      <form className="stack" onSubmit={async (event) => { event.preventDefault(); if (await connect.run()) onConnected(); }} noValidate>
        <fieldset>
          <legend>Where is your calendar?</legend>
          <div className="checks" role="radiogroup">
            {CALENDAR_PROVIDERS.map((p) => <label className="check" key={p}><input type="radio" name="provider" checked={provider === p} onChange={() => setProvider(p)} /> {CALENDAR_PROVIDER_LABEL[p]}</label>)}
          </div>
        </fieldset>
        <p className="muted" style={{ margin: 0 }}>{CALENDAR_PROVIDER_HELP[provider]}</p>
        {provider === 'sample' ? null : (
          <label>Private calendar address
            <input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="https://… or webcal://…" autoComplete="off" spellCheck={false} aria-invalid={connect.error?.fields?.address ? true : undefined} />
            {connect.error?.fields?.address ? <span className="field-error" role="alert">{connect.error.fields.address}</span> : null}
          </label>
        )}
        <label className="check"><input type="checkbox" checked={showTitles} onChange={(event) => setShowTitles(event.target.checked)} /> Let QÉRA see what my meetings are. Untick to share only the times you are busy.</label>
        <label className="check"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> I agree that QÉRA reads this calendar to prepare my daily brief.</label>
        {connect.error?.fields?.consent ? <span className="field-error" role="alert">Please agree to let QÉRA read your calendar.</span> : null}
        <ActionError error={connect.error?.code === 'validation' ? null : connect.error} />
        <div><button className="btn" disabled={connect.pending}>{connect.pending ? 'Connecting' : 'Connect calendar'}</button></div>
      </form>
      <div className="stack">
        <h3>How your calendar is kept</h3>
        <ul className="plain-list">
          <li>The address is stored encrypted and never shown again, to you or anyone else.</li>
          <li>QÉRA reads only the next seven days: the time, the title and the place. Nothing else.</li>
          <li>Nothing from your calendar is shared with partners, the concierge desk or other members.</li>
          <li>Disconnecting deletes the address and every event at once. Your calendar is in your data download.</li>
        </ul>
      </div>
    </div>
  );
}

function Connected({ state, onChanged }: { state: CalendarState; onChanged: () => void }) {
  const c = state.connection!;
  const titles = useAction((api, show: boolean) => api.updateCalendar({ showTitles: show }));
  const sync = useAction((api) => api.syncCalendar());
  const disconnect = useAction(async (api) => { await api.disconnectCalendar(); return true; });
  const days = new Map<string, typeof state.events>();
  for (const e of state.events) { const d = formatDateTime(e.startsAt, 'Africa/Johannesburg').long; days.set(d, [...(days.get(d) ?? []), e]); }
  return (
    <div className="split">
      <div className="stack" style={{ alignContent: 'start' }}>
        <section className="panel" aria-label="Connection">
          <h3>{c.label}</h3>
          <p className="muted" style={{ margin: 0 }}>Connected {new Date(c.connectedAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' })}{c.syncedAt ? `. Updated ${new Date(c.syncedAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}` : ''}.</p>
          {c.syncError ? <p className="notice" role="status">{c.syncError}</p> : null}
          <label className="check"><input type="checkbox" checked={c.showTitles} disabled={titles.pending} onChange={async (event) => { if (await titles.run(event.target.checked)) onChanged(); }} /> Let QÉRA see what my meetings are</label>
          <ActionError error={titles.error ?? sync.error ?? disconnect.error} />
          <div className="row">
            <button className="btn quiet small" disabled={sync.pending} onClick={async () => { if (await sync.run()) onChanged(); }}>{sync.pending ? 'Updating' : 'Update now'}</button>
            <button className="btn quiet small" disabled={disconnect.pending} onClick={async () => { if (window.confirm('Disconnect your calendar? QÉRA deletes the address and every event at once.') && (await disconnect.run())) onChanged(); }}>Disconnect</button>
          </div>
        </section>
        <p><Link href="/qera/today">See today’s brief</Link></p>
      </div>
      <section aria-label="The coming week">
        <h3>The coming week, as QÉRA sees it</h3>
        {state.events.length === 0 ? <p className="muted">Nothing in the next seven days.</p> : [...days].map(([day, events]) => (
          <div key={day} className="cal-day">
            <h4>{day}</h4>
            {events.map((e) => <div key={e.id} className="panel-item"><div><strong style={{ fontWeight: 500 }}>{e.title || 'Busy'}</strong><small>{e.allDay ? 'All day' : `${formatDateTime(e.startsAt, 'Africa/Johannesburg').time}${e.endsAt ? ` to ${formatDateTime(e.endsAt, 'Africa/Johannesburg').time}` : ''}`}{e.location ? `. ${e.location}` : ''}</small></div></div>)}
          </div>
        ))}
      </section>
    </div>
  );
}
