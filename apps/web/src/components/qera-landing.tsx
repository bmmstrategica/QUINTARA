'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useAction, useApi, useMarket, useResource, useSession } from '@quintara/app-core';
import { longDay, PARTNER_BOOKING_STATUS_LABEL, QERA_GUEST_HELP } from '@quintara/domain';
import type { BriefLink, QeraMemory, QeraReminder, QeraThread, QeraUsage, WeeklyBrief } from '@quintara/domain';
import { ActionError, ResourceView } from '@/components/states';
import { QeraText } from '@/components/qera-text';
import { useRouter } from 'next/navigation';
import { QeraSubscriptions } from '@/components/qera-showcase';
import { askQera, Capabilities, Connections, InConversation, LIcon, LodestarHero, QeraMark, TheSymbol, Trust } from '@/components/qera-lodestar';

const GUEST_IDEAS = ['What is Quintara?', 'What experiences are open to guests?', 'What services are there?', 'How does membership work?'];
const IDEAS = ['What does my week look like?', 'Remember that I am vegetarian', 'Plan a weekend for me', 'Book the whole plan for 2', 'What would you recommend for me?', 'Remind me to call the florist tomorrow at 10am', 'What services can you arrange?', 'Show my bookings'];

/**
 * QÉRA as the redesign mockup draws it: "The Lodestar". The opening, the working conversation (for members, with the
 * brief, reminders, the day and memory beside it), what QÉRA does, an example conversation, the connections, the
 * symbol, and trust with recent activity.
 */
export function QeraLanding({ embedded = false }: { embedded?: boolean } = {}) {
  const { session, guest, status } = useSession();
  const { market } = useMarket();
  const loaded = useResource((api) => (session || guest ? api.getQeraThread() : Promise.resolve(null)), [Boolean(session || guest)]);
  const router = useRouter();
  const signedIn = Boolean(session || guest);
  const member = Boolean(session);
  const visitor = status === 'ready' && !signedIn;
  // Visitors are invited to make a free guest account first; signed in, a question goes straight to the conversation.
  const onTry = (q: string) => (signedIn ? askQera(q) : router.push('/join'));
  const tries = guest && !member ? ['What is Quintara?', 'What experiences are open to guests?', 'How does membership work?'] : ['Plan me a weekend', `What’s on in ${market?.name ?? 'Cape Town'} this week?`, 'Who should I meet?'];
  return (
    <>
      <LodestarHero
        embedded={embedded}
        tries={tries}
        onTry={onTry}
        actions={visitor ? (
          <><Link className="btn lsx-gold" href="/join"><LIcon name="chat" />Create a guest account</Link><Link className="btn quiet" href="/sign-in">Sign in</Link></>
        ) : (
          <><button type="button" className="btn lsx-gold" onClick={() => askQera()}><LIcon name="chat" />Message QÉRA</button>
            {member ? <Link className="btn quiet" href="/qera/memory">What QÉRA remembers</Link> : <a className="btn quiet" href="#lsx-conn">Connections</a>}</>
        )}
        note={visitor ? <>A free guest account lets you ask QÉRA about Quintara for up to five hours a day. Members talk to QÉRA without a daily limit, and QÉRA books and plans for them. <Link href="/apply">Apply for membership</Link></>
          : guest && !member ? 'As a guest you can ask QÉRA about Quintara, its experiences, services, Maison Quintara and TV, for up to five hours a day. Booking, plans and introductions are for members.' : null}
      />
      {signedIn && !embedded ? (
        <section id="qera-chat" className="qera-chat" aria-labelledby="qera-chat-title">
          <div className="lsx-sh"><p className="kick">{member ? 'Your Chief of Staff' : 'The Quintara Intelligence'}</p><h2 id="qera-chat-title">Your conversation</h2></div>
          {member ? <ChiefOfStaff loaded={loaded} /> : <ResourceView resource={loaded}>{(thread) => (thread ? <Chat initial={thread} guest /> : null)}</ResourceView>}
        </section>
      ) : null}
      <Capabilities onTry={onTry} />
      <InConversation />
      <Connections signedIn={signedIn} member={member} />
      {!member ? <QeraSubscriptions signedIn={signedIn} /> : null}
      <TheSymbol />
      <Trust>{member ? <RecentActivity /> : null}</Trust>
    </>
  );
}

/** For members: QÉRA as Chief of Staff. The conversation, with the week, reminders, the day and memory beside it. */
function ChiefOfStaff({ loaded }: { loaded: ReturnType<typeof useResource<QeraThread | null>> }) {
  const [turn, setTurn] = useState(0);
  return (
    <div className="chief-grid">
      <div><ResourceView resource={loaded}>{(thread) => (thread ? <Chat initial={thread} onTurn={() => setTurn((n) => n + 1)} /> : null)}</ResourceView></div>
      <aside className="stack" aria-label="Your Chief of Staff">
        <BriefPanel version={turn} />
        <RemindersPanel version={turn} />
        <TodayPanel />
        <MemoryPanel version={turn} />
      </aside>
    </div>
  );
}

/** What QÉRA has done for the member, newest first: requests sent to partners (only ever after a yes) and documents. */
function RecentActivity() {
  const activity = useResource(async (api) => {
    const [bookings, documents] = await Promise.all([api.listPartnerBookings().catch(() => []), api.listQeraDocuments().catch(() => [])]);
    return [
      ...bookings.map((b) => ({ id: b.id, at: b.createdAt, text: `Asked ${b.partnerName} for ${b.partySize === 1 ? 'one' : `a table for ${b.partySize}`} on ${longDay(b.date)}${b.time ? ` at ${b.time}` : ''}`, tag: b.status === 'cancelled' || b.status === 'declined' ? PARTNER_BOOKING_STATUS_LABEL[b.status] : 'You confirmed', ok: b.status !== 'cancelled' && b.status !== 'declined' })),
      ...documents.map((d) => ({ id: d.id, at: d.createdAt, text: `Prepared “${d.title}”`, tag: 'Ready to read', ok: true })),
    ].sort((x, y) => y.at.localeCompare(x.at)).slice(0, 6);
  });
  const when = (iso: string) => { const d = new Date(iso); if (Number.isNaN(d.getTime())) return ''; const p = new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' }).formatToParts(d); const g = (t: string) => p.find((x) => x.type === t)?.value ?? ''; return `${g('day')} ${g('month')}, ${g('hour')}:${g('minute')}`; };
  return (
    <div className="lsx-activity">
      <h3>Recent activity</h3>
      {activity.data?.length ? (
        <ul>{activity.data.map((a) => <li key={a.id}><time dateTime={a.at}>{when(a.at)}</time><span>{a.text}</span><span className={`tag${a.ok ? ' positive' : ''}`}>{a.tag}</span></li>)}</ul>
      ) : <p className="muted">{activity.status === 'loading' ? 'Loading' : 'Nothing yet. What QÉRA does for you, once you say yes, is listed here.'}</p>}
    </div>
  );
}

const briefHref = (link: BriefLink | null) => !link ? null : link.kind === 'experience' ? `/experiences/${link.id}` : link.kind === 'service' ? '/lifestyle' : link.kind === 'bookings' ? '/bookings' : link.kind === 'business' ? '/business' : link.kind === 'boutique' ? '/boutique' : link.kind === 'memory' ? '/qera/memory' : null;

function BriefPanel({ version }: { version: number }) {
  const brief = useResource((api) => api.getWeeklyBrief(), [version]);
  return (
    <section className="panel" aria-label="Your week">
      <h3>Your brief</h3>
      <ResourceView resource={brief}>
        {(b: WeeklyBrief) => (
          <>
            <p style={{ margin: '0.4rem 0 1rem' }}>{b.greeting}</p>
            {b.sections.filter((x) => x.items.length).map((x) => (
              <div className="brief-section" key={x.key}>
                <h4>{x.title}</h4>
                {x.items.map((item, i) => {
                  const href = briefHref(item.link);
                  return <div className="panel-item" key={i}><div>{href ? <Link href={href}><strong style={{ fontWeight: 500 }}>{item.title}</strong></Link> : <strong style={{ fontWeight: 500 }}>{item.title}</strong>}<small>{item.detail}</small></div></div>;
                })}
              </div>
            ))}
            <p className="muted" style={{ fontSize: '0.8rem', marginBottom: 0 }}>{b.enabled ? 'QÉRA sends this to you every Monday morning, with reminders of dates and bookings. Switch it off under Profile.' : 'The Monday brief is off. Switch it on under Profile.'}</p>
          </>
        )}
      </ResourceView>
    </section>
  );
}

function RemindersPanel({ version }: { version: number }) {
  const [form, setForm] = useState({ text: '', date: '', time: '09:00' });
  const [added, setAdded] = useState(0);
  const reminders = useResource((api) => api.listReminders(), [version, added]);
  const add = useAction(async (api) => { await api.createReminder(form); return true; });
  const cancel = useAction(async (api, id: string) => { await api.cancelReminder(id); return true; });
  return (
    <section className="panel" aria-label="Reminders">
      <h3>Reminders</h3>
      <ResourceView resource={reminders}>
        {(list: QeraReminder[]) => (
          <>
            {list.filter((r) => r.status === 'scheduled').length === 0 ? <p className="muted" style={{ fontSize: '0.9rem' }}>Nothing to remind you of. Add one here, or tell QÉRA “remind me to … on Friday at 10am”.</p> : null}
            {list.filter((r) => r.status === 'scheduled').map((r) => (
              <div className="panel-item" key={r.id}>
                <div><strong style={{ fontWeight: 500 }}>{r.text}</strong><small>{new Date(r.remindAt).toLocaleString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' })}</small></div>
                <button className="btn quiet small" disabled={cancel.pending} onClick={async () => { if (await cancel.run(r.id)) setAdded((n) => n + 1); }}>Cancel</button>
              </div>
            ))}
          </>
        )}
      </ResourceView>
      <form className="stack" style={{ marginTop: '1rem' }} aria-label="Add a reminder" onSubmit={async (event) => { event.preventDefault(); if (await add.run()) { setForm({ text: '', date: '', time: '09:00' }); setAdded((n) => n + 1); } }}>
        <label>Remind me to<input value={form.text} maxLength={200} onChange={(event) => setForm({ ...form, text: event.target.value })} /></label>
        <div className="field-row">
          <label>Date<input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
          <label>Time<input type="time" value={form.time} onChange={(event) => setForm({ ...form, time: event.target.value })} /></label>
        </div>
        <ActionError error={add.error ?? cancel.error} />
        <div><button className="btn small" disabled={add.pending}>{add.pending ? 'Adding' : 'Add reminder'}</button></div>
      </form>
    </section>
  );
}

/** Today's brief and the member's calendar, from the QÉRA page. */
function TodayPanel() {
  const calendar = useResource((api) => api.getCalendar());
  return (
    <section className="panel" aria-label="Your day">
      <h3>Your day</h3>
      <p className="muted" style={{ fontSize: '0.9rem' }}>QÉRA’s daily brief: your day in order, from your calendar and from Quintara, each morning.{calendar.data ? (calendar.data.connection ? ` Your ${calendar.data.connection.label} is connected.` : ' Connect your calendar to see your own meetings in it.') : ''}</p>
      <div className="row">
        <Link className="btn small" href="/qera/today">Today’s brief</Link>
        <Link className="btn quiet small" href="/qera/calendar">{calendar.data?.connection ? 'Your calendar' : 'Connect a calendar'}</Link>
      </div>
    </section>
  );
}

function MemoryPanel({ version }: { version: number }) {
  const memory = useResource((api) => api.getQeraMemory(), [version]);
  return (
    <section className="panel" aria-label="What QÉRA remembers">
      <h3>What QÉRA remembers</h3>
      <ResourceView resource={memory}>
        {(m: QeraMemory) => (
          <>
            <p className="muted" style={{ fontSize: '0.9rem' }}>{m.items.length ? `${m.items.length} thing${m.items.length > 1 ? 's' : ''}: ${m.items.slice(0, 4).map((i) => i.label).join(', ')}${m.items.length > 4 ? ' and more' : ''}.` : 'Nothing yet. QÉRA remembers only what you tell it to.'}{m.suggestions.length ? ` ${m.suggestions.length} suggestion${m.suggestions.length > 1 ? 's' : ''} waiting.` : ''}</p>
            <Link className="btn quiet small" href="/qera/memory">See and edit</Link>
          </>
        )}
      </ResourceView>
    </section>
  );
}

/** Good morning, afternoon or evening, in Quintara's time (South Africa). */
const greeting = () => { const h = Number(new Intl.DateTimeFormat('en-ZA', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' }).formatToParts(new Date()).find((p) => p.type === 'hour')?.value ?? 12); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };

const hours = (seconds: number) => { const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`; };

/** A guest's time today, counted by the server. The screen sends a heartbeat each minute while it is in view. */
function GuestAllowance({ usage, onUsage }: { usage: QeraUsage; onUsage: (next: QeraUsage) => void }) {
  const api = useApi();
  useEffect(() => {
    if (usage.exhausted) return;
    const beat = () => { if (document.visibilityState === 'visible') api.qeraHeartbeat().then((next) => { if (next) onUsage(next); }).catch(() => undefined); };
    const timer = window.setInterval(beat, 60_000);
    return () => window.clearInterval(timer);
  }, [api, usage.exhausted, onUsage]);
  const left = Math.max(0, usage.limitSeconds - usage.usedSeconds);
  return (
    <div className="notice" role="status" aria-label="Your QÉRA time today" style={{ marginBottom: '1rem' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span>{usage.exhausted ? 'You have used today’s five hours with QÉRA.' : `${hours(left)} of QÉRA left today`}</span>
        <span className="muted" style={{ fontSize: '0.85rem' }}>Resets {new Date(usage.resetsAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' })} {usage.exhausted ? '' : '· guest account'}</span>
      </div>
      <progress max={usage.limitSeconds} value={usage.usedSeconds} aria-label="QÉRA time used today" style={{ width: '100%', marginTop: '0.6rem' }} />
      {usage.exhausted ? (
        <div className="row" style={{ marginTop: '0.8rem' }}>
          <Link className="btn" href="/apply">Apply for membership</Link>
          <span className="muted">Members talk to QÉRA without a daily limit.</span>
        </div>
      ) : null}
    </div>
  );
}

export function Chat({ initial, guest = false, onTurn }: { initial: QeraThread; guest?: boolean; onTurn?: () => void }) {
  const [thread, setThread] = useState(initial);
  const [usage, setUsage] = useState<QeraUsage | null>(initial.usage ?? null);
  useEffect(() => { if (thread.usage) setUsage(thread.usage); }, [thread]);
  const [text, setText] = useState('');
  const send = useAction((api, message: string) => api.sendQeraMessage(message));
  const exhausted = Boolean(usage?.exhausted) || send.error?.code === 'forbidden';
  const decide = useAction((api, id: string, yes: boolean) => (yes ? api.confirmQeraProposal(id) : api.cancelQeraProposal(id)));
  const clear = useAction(async (api) => { await api.clearQeraThread(); return true; });
  const end = useRef<HTMLDivElement>(null);
  // The page opens at the top; only once the conversation moves on is its newest message brought into view.
  useEffect(() => { if (thread !== initial) end.current?.scrollIntoView({ block: 'nearest' }); }, [thread, initial]);
  // What QÉRA has prepared or sent is reloaded whenever the conversation moves on.
  const documents = useResource((api) => (guest ? Promise.resolve([]) : api.listQeraDocuments()), [thread]);
  const bookings = useResource((api) => (guest ? Promise.resolve([]) : api.listPartnerBookings()), [thread]);
  const cancelBooking = useAction(async (api, id: string) => { await api.cancelPartnerBooking(id); return true; });
  const busy = send.pending || decide.pending;
  // A thumbs up or down on a reply, seen only by Quintara to improve QÉRA.
  const rate = useAction(async (api, id: string, helpful: boolean) => { await api.rateQeraReply(id, helpful); return { id, helpful }; });
  async function rateReply(id: string, helpful: boolean) {
    const done = await rate.run(id, helpful);
    if (done) setThread((t) => ({ ...t, messages: t.messages.map((m) => (m.id === done.id ? { ...m, feedback: done.helpful } : m)) }));
  }

  async function submit(message: string) {
    const trimmed = message.trim();
    if (!trimmed || busy) return;
    setText('');
    const next = await send.run(trimmed);
    if (next) { setThread(next); onTurn?.(); }
  }
  // Questions asked from the rest of the page (the opening, "What QÉRA does") arrive here.
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const onAsk = (event: Event) => { const q = (event as CustomEvent<string>).detail; if (typeof q === 'string') void submitRef.current(q); };
    window.addEventListener('qera:ask', onAsk);
    // A question asked elsewhere (the home page's concierge line) arrives once in the address, then leaves it.
    const url = new URL(window.location.href);
    const asked = url.searchParams.get('ask');
    if (asked) {
      url.searchParams.delete('ask');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      void submitRef.current(asked);
    }
    return () => window.removeEventListener('qera:ask', onAsk);
  }, []);
  async function answer(yes: boolean) {
    if (!thread.pending) return;
    const next = await decide.run(thread.pending.id, yes);
    if (next) { setThread(next); onTurn?.(); }
  }

  return (
    <div style={{ maxWidth: '44rem' }}>
      {usage ? <GuestAllowance usage={exhausted ? { ...usage, exhausted: true, usedSeconds: usage.limitSeconds } : usage} onUsage={setUsage} /> : null}
      <div className="thread" role="log" aria-live="polite" aria-label="Conversation with QÉRA" style={{ maxWidth: 'none' }}>
        {thread.messages.length === 0 ? <div className="bubble">{guest ? QERA_GUEST_HELP : `${greeting()}. What would you like me to handle?`}</div> : null}
        {thread.messages.map((m) => (
          <div key={m.id} className={`bubble-row ${m.role === 'member' ? 'mine' : 'qera'}`}>{m.role === 'qera' ? <QeraMark size={28} /> : null}<div className={`bubble ${m.role === 'member' ? 'mine' : ''}`}>
            {m.role === 'qera' ? <QeraText text={m.text} /> : m.text}{m.via === 'whatsapp' ? <small className="via">On WhatsApp</small> : null}
            {m.role === 'qera' ? (
              <span className="rate" role="group" aria-label="Was this helpful?">
                <button type="button" aria-pressed={m.feedback === true} disabled={rate.pending} onClick={() => void rateReply(m.id, true)}>Helpful</button>
                <button type="button" aria-pressed={m.feedback === false} disabled={rate.pending} onClick={() => void rateReply(m.id, false)}>Not helpful</button>
              </span>
            ) : null}
          </div></div>
        ))}
        {busy ? <div className="bubble-row qera"><QeraMark size={28} /><div className="bubble typing" role="status"><span className="vh">QÉRA is writing</span><i /><i /><i /></div></div> : null}
        <div ref={end} />
      </div>
      {thread.pending ? (
        <div className="notice" role="group" aria-label="Waiting for your answer">
          <p style={{ margin: 0 }}>{thread.pending.summary}</p>
          <p className="muted" style={{ margin: '0.4rem 0 0', fontSize: '0.9rem' }}>Shall I proceed? Nothing happens until you say yes.</p>
          <p className="row" style={{ margin: '0.8rem 0 0' }}>
            <button className="btn small" disabled={busy} onClick={() => answer(true)}>Yes, proceed</button>
            <button className="btn quiet small" disabled={busy} onClick={() => answer(false)}>Not now</button>
          </p>
        </div>
      ) : null}
      <ActionError error={exhausted && send.error?.code === 'forbidden' ? null : send.error ?? decide.error ?? clear.error ?? cancelBooking.error} />
      {exhausted ? null : <div className="chips-row qera-ideas" role="group" aria-label="Try asking">{(guest ? GUEST_IDEAS : IDEAS).map((idea) => <button key={idea} type="button" className="filter" disabled={busy} onClick={() => submit(idea)}>{idea}</button>)}</div>}
      <form className="composer qera-composer" onSubmit={(event) => { event.preventDefault(); void submit(text); }}>
        <textarea aria-label="Message QÉRA" rows={1} value={text} maxLength={1000} disabled={exhausted} placeholder={exhausted ? 'Apply for membership to keep talking to QÉRA' : guest ? 'Ask about Quintara' : 'Ask, or delegate something to QÉRA'} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void submit(text); } }} />
         <button type="button" className="mic" aria-label="Speak to QÉRA" onClick={() => window.dispatchEvent(new Event('qera:voice'))}><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" /></svg></button>
        <button className="send" aria-label="Send" disabled={busy || exhausted || !text.trim()}><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg></button>
      </form>
      {documents.data?.length ? (
        <section className="panel" style={{ marginTop: '2rem' }} aria-label="Documents">
          <h3>Documents</h3>
          {documents.data.map((d) => (
            <div className="panel-item" key={d.id}>
              <div><strong style={{ fontWeight: 500 }}>{d.title}</strong><small>Prepared {new Date(d.createdAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' })}</small></div>
              <Link className="btn quiet small" href={`/qera/documents/${d.id}`}>Open</Link>
            </div>
          ))}
        </section>
      ) : null}
      {bookings.data?.length ? (
        <section className="panel" style={{ marginTop: '2rem' }} aria-label="Partner bookings">
          <h3>Bookings with partners</h3>
          {bookings.data.map((b) => (
            <div className="panel-item" key={b.id}>
              <div><strong style={{ fontWeight: 500 }}>{b.partnerName}</strong><small>{longDay(b.date)}{b.time ? ` at ${b.time}` : ''}, for {b.partySize}.{b.partnerNote ? ` ${b.partnerNote}` : ''}</small></div>
              <div className="row">
                <span className={`tag ${b.status === 'confirmed' ? 'positive' : b.status === 'requested' ? 'accent' : ''}`}>{PARTNER_BOOKING_STATUS_LABEL[b.status]}</span>
                {b.status === 'requested' || b.status === 'confirmed' ? <button className="btn quiet small" disabled={cancelBooking.pending} onClick={async () => { if (window.confirm(`Cancel your booking at ${b.partnerName}?`) && (await cancelBooking.run(b.id))) bookings.reload(); }}>Cancel</button> : null}
              </div>
            </div>
          ))}
        </section>
      ) : null}
      <p className="muted" style={{ fontSize: '0.85rem', marginTop: '1rem' }}>
        QÉRA sees only what you can see in Quintara, and never pays for anything: payments are always made by you. {thread.messages.length ? <button className="link" disabled={clear.pending} onClick={async () => { if (window.confirm('Clear this conversation?') && (await clear.run())) setThread({ messages: [], pending: null, usage }); }}>Clear this conversation</button> : null}
      </p>
    </div>
  );
}
