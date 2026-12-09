'use client';

/**
 * The launch pieces shared by QÉRA's screens: which capabilities are on for this person, connecting Google (Gmail and
 * Calendar) with explicit consent, and the Daily Brief's Communications and Agenda panels.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { Ic, Sheet } from './cos';
import { ActionError } from './states';

export type { QeraFeatures } from './qera-features';
export { useQeraFeatures } from './qera-features';
export interface GoogleState { configured: boolean; connected: boolean; email: string | null; gmail: boolean; calendar: boolean; gmailSyncedAt: string | null; calendarSyncedAt: string | null; error: string | null }

/** Connecting Google: the person chooses Gmail, Calendar or both, and agrees to what QÉRA will read and do. */
export function GoogleConnect({ compact = false }: { compact?: boolean }) {
  const state = useResource((api) => api.qera<GoogleState>('GET', '/google'));
  const [asking, setAsking] = useState(false);
  const disconnect = useAction(async (api) => { await api.qera('DELETE', '/google'); return true; });
  const sync = useAction(async (api) => { await api.qera('POST', '/google/sync', {}); return true; });
  const g = state.data;
  if (!g) return null;
  return (
    <div className={`cos-li${compact ? '' : ' g-connect'}`}>
      <div className="t">
        <b>Google: Gmail and Calendar</b>
        <span>{g.connected ? `Connected as ${g.email}${g.gmail ? ' · Gmail' : ''}${g.calendar ? ' · Calendar' : ''}${g.error ? `. ${g.error}` : ''}` : g.configured ? 'Your day, your meetings and what needs a reply, in your Daily Brief.' : 'Coming soon: connect Gmail and Google Calendar.'}</span>
      </div>
      {g.connected ? (
        <div className="cos-row">
          <button type="button" className="btn quiet small" disabled={sync.pending} onClick={async () => { if (await sync.run()) state.reload(); }}>Refresh</button>
          <button type="button" className="btn quiet small" disabled={disconnect.pending} onClick={async () => { if (window.confirm('Disconnect Google? QÉRA forgets what it read from Gmail and Calendar.') && await disconnect.run()) state.reload(); }}>Disconnect</button>
        </div>
      ) : g.configured ? <button type="button" className="btn small" onClick={() => setAsking(true)}>Connect</button> : <span className="cos-sm muted">Soon</span>}
      <ActionError error={disconnect.error ?? sync.error} />
      {asking ? <ConsentSheet onClose={() => setAsking(false)} /> : null}
    </div>
  );
}

function ConsentSheet({ onClose }: { onClose: () => void }) {
  const [gmail, setGmail] = useState(true);
  const [calendar, setCalendar] = useState(true);
  const [agree, setAgree] = useState(false);
  const go = useAction(async (api) => { const r = await api.qera<{ url: string }>('POST', '/google/connect', { gmail, calendar, consent: true }); window.location.assign(r.url); return true; });
  return (
    <Sheet title="Connect Google" onClose={onClose}>
      <div className="cos-stack">
        <p>Choose what QÉRA may use. You can disconnect at any time, and QÉRA then forgets what it read.</p>
        <label className="cos-check"><input type="checkbox" checked={gmail} onChange={(e) => setGmail(e.target.checked)} /><span><b>Gmail.</b> QÉRA reads who wrote, the subject and Gmail’s short preview of recent emails (never the full message) to tell you what is urgent, what needs a reply and what was promised. It drafts replies; a draft reaches your Gmail only when you approve it, and you send it yourself. QÉRA never sends email.</span></label>
        <label className="cos-check"><input type="checkbox" checked={calendar} onChange={(e) => setCalendar(e.target.checked)} /><span><b>Google Calendar.</b> QÉRA reads the next week of your calendar to brief you, spot clashes and prepare you for meetings. A meeting it suggests is added only when you approve it.</span></label>
        <label className="cos-check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>I agree to QÉRA using the above as described, under Quintara’s privacy policy (POPIA).</span></label>
        <ActionError error={go.error} />
        <div className="cos-row"><button type="button" className="btn" disabled={!agree || (!gmail && !calendar) || go.pending} onClick={() => void go.run()}>Continue to Google</button><button type="button" className="btn quiet" onClick={onClose}>Not now</button></div>
      </div>
    </Sheet>
  );
}

export interface BriefExtras {
  communications: { connected: boolean; urgent: { id: string; from: string; subject: string; snippet: string }[]; needsReply: number; commitments: { id: string; text: string; from: string; followUpOn: string | null }[] } | null;
  conflicts: { a: string; b: string; at: string }[];
  nextMeeting: { title: string; at: string; attendees: string[]; recentEmails: string[]; remembered: string[]; openTasks: string[] } | null;
  google: { configured: boolean; connected: boolean; gmail: boolean; calendar: boolean };
  features: Record<string, boolean>;
  planName: string;
}

/** The Daily Brief's Communications panel. */
export function CommsPanel({ x }: { x: BriefExtras }) {
  const c = x.communications;
  if (!c) return null;
  return (
    <div className="td-panel span-6" id="td-comms">
      <div className="td-ph"><h3>Communications</h3>{c.connected ? <span className="td-pill">{c.needsReply} to reply</span> : null}<Link className="cos-link" href="/qera/inbox">Open inbox</Link></div>
      {!c.connected ? (
        <div className="td-empty2"><Ic name="mail" /><b>Connect Gmail</b><span>See what is urgent, what needs a reply and what you promised, every morning.</span>{x.google.configured ? <Link className="cos-link" href="/qera/profile#connections">Connect Google</Link> : <span className="cos-sm muted">Coming soon</span>}</div>
      ) : (
        <>
          {c.urgent.length ? <ul className="td-pri">{c.urgent.map((u) => <li key={u.id}><span className="td-flag awaiting_you" aria-hidden="true" /><div><b>{u.subject || '(no subject)'}</b><span>{u.from} · {u.snippet}</span></div><Link href={`/qera/inbox#${encodeURIComponent(u.id)}`} aria-label={`Open: ${u.subject}`}><Ic name="arrow" size={16} /></Link></li>)}</ul> : <p className="cos-sm muted">Nothing urgent in your inbox.</p>}
          {c.commitments.length ? <><p className="kick">Commitments</p><ul className="td-pri">{c.commitments.map((m, i) => <li key={`${m.id}${i}`}><span className="td-flag suggestion" aria-hidden="true" /><div><b>{m.text}</b><span>{m.from}{m.followUpOn ? ` · by ${m.followUpOn}` : ''}</span></div></li>)}</ul></> : null}
        </>
      )}
    </div>
  );
}

/** The Daily Brief's Agenda panel: clashes, and the next meeting prepared. */
export function AgendaPanel({ x }: { x: BriefExtras }) {
  if (!x.features.agenda) return null;
  const m = x.nextMeeting;
  return (
    <div className="td-panel span-6" id="td-agenda">
      <div className="td-ph"><h3>Agenda</h3><Link className="cos-link" href="/qera/calendar">Open agenda</Link></div>
      {x.conflicts.length ? <div className="cos-banner warn"><Ic name="plan" size={18} /><span>{x.conflicts.map((c) => `${c.a} overlaps ${c.b}`).join('; ')}. Shall I suggest a new time?</span></div> : null}
      {m ? (
        <div className="td-prep">
          <p className="kick">Next meeting · {m.at}</p>
          <b>{m.title}</b>
          {m.attendees.length ? <span className="cos-sm">With {m.attendees.slice(0, 4).join(', ')}{m.attendees.length > 4 ? ` and ${m.attendees.length - 4} more` : ''}</span> : null}
          {m.recentEmails.length ? <span className="cos-sm muted">Recent emails: {m.recentEmails.join(' · ')}</span> : null}
          {m.remembered.length ? <span className="cos-sm muted">You asked me to remember: {m.remembered.join(' · ')}</span> : null}
          {m.openTasks.length ? <span className="cos-sm muted">Open: {m.openTasks.join(' · ')}</span> : null}
        </div>
      ) : x.google.calendar ? <p className="cos-sm muted">No more meetings today.</p> : (
        <div className="td-empty2"><Ic name="plan" /><b>Connect your calendar</b><span>Your meetings, clashes and preparation, each morning.</span><Link className="cos-link" href={x.google.configured ? '/qera/profile#connections' : '/qera/calendar'}>Connect</Link></div>
      )}
    </div>
  );
}
