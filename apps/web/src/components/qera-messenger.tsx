'use client';

/**
 * QÉRA as a messenger box over the page, as the redesign mockup draws it: opened from "Ask QÉRA or search" in the
 * header (or ⌘K / Ctrl+K), from the home page's "Ask QÉRA" and from questions typed on the home page, without leaving
 * the page. It is the same conversation as the QÉRA page, with the same actions: QÉRA still asks before it books.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAction, useApi, useMarket, useSession } from '@quintara/app-core';
import { QERA_GUEST_HELP } from '@quintara/domain';
import type { QeraThread } from '@quintara/domain';
import { QeraMark } from './qera-lodestar';

const OPEN = 'qera:open';

/** Opens the messenger, optionally asking a first question. Returns false when there is no messenger on the page. */
export function openQeraMessenger(text?: string) {
  if (typeof window === 'undefined' || !document.getElementById('qera-messenger-root')?.dataset.ready) return false;
  window.dispatchEvent(new CustomEvent(OPEN, { detail: text ?? '' }));
  return true;
}

const hourNow = () => Number(new Intl.DateTimeFormat('en-ZA', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' }).formatToParts(new Date()).find((p) => p.type === 'hour')?.value ?? 12);
const greeting = () => { const h = hourNow(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const clock = (iso?: string) => {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-ZA', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' }).formatToParts(date);
  return `${parts.find((p) => p.type === 'hour')?.value ?? ''}:${parts.find((p) => p.type === 'minute')?.value ?? ''}`;
};

const Svg = ({ children, size = 18 }: { children: React.ReactNode; size?: number }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

export function QeraMessenger() {
  const { session, guest } = useSession();
  const { market } = useMarket();
  const signedIn = Boolean(session || guest);
  const isGuest = !session && Boolean(guest);
  const firstName = (session?.fullName ?? guest?.fullName ?? '').split(' ')[0];
  const city = market?.name ?? 'Cape Town';
  const pathname = usePathname();
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState<QeraThread | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [connected, setConnected] = useState<{ calendar: boolean; whatsapp: boolean; whatsappOffered: boolean } | null>(null);
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [openedAt, setOpenedAt] = useState('');
  const queued = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  // On a phone the on-screen keyboard covers the bottom of the screen: the box keeps its message field above it.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!open || !vv) return;
    const fit = () => setKeyboard(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    fit();
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, [open]);

  const send = useAction((a, message: string) => a.sendQeraMessage(message));
  const decide = useAction((a, id: string, yes: boolean) => (yes ? a.confirmQeraProposal(id) : a.cancelQeraProposal(id)));
  const busy = send.pending || decide.pending;
  const exhausted = Boolean(thread?.usage?.exhausted) || send.error?.code === 'forbidden';

  // What to ask, as the mockup's cards: the question, and what it gives back.
  const ideas: [string, string][] = isGuest
    ? [['What is Quintara?', 'The house in a minute'], ['What experiences are open to guests?', 'Evenings you can book'], ['How does membership work?', 'Applying, and what it includes']]
    : [['Plan me a weekend', 'An itinerary you can keep'], [`What’s on in ${city} this week?`, 'Experiences, in date order'], ['What would you recommend for me?', 'From what QÉRA knows you like'], ['What does my week look like?', 'Your brief, day by day'], ['Show my bookings', 'Everything you have booked']];

  const submit = useCallback(async (message: string) => {
    const trimmed = message.trim();
    if (!trimmed || busy) return;
    setText('');
    setMore(false);
    const next = await send.run(trimmed);
    if (next) setThread(next);
  }, [busy, send]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      opener.current = document.activeElement as HTMLElement | null;
      const q = (event as CustomEvent<string>).detail;
      if (q) queued.current = q;
      setOpenedAt(clock());
      setOpen(true);
    };
    // ⌘K or Ctrl+K, as the header's "Ask QÉRA or search" shows.
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && signedIn) { event.preventDefault(); onOpen(new CustomEvent(OPEN, { detail: '' })); }
    };
    window.addEventListener(OPEN, onOpen);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener(OPEN, onOpen); window.removeEventListener('keydown', onKey); };
  }, [signedIn]);

  // The conversation, and whether the calendar and WhatsApp are connected, are loaded each time the box opens.
  useEffect(() => {
    if (!open || !signedIn) return;
    let live = true;
    setLoadError(false);
    api.getQeraThread().then((t) => { if (live) setThread(t); }).catch(() => { if (live) setLoadError(true); });
    Promise.all([isGuest ? Promise.resolve(null) : api.getCalendar().catch(() => null), api.getWhatsApp().catch(() => null)]).then(([cal, wa]) => {
      if (live) setConnected({ calendar: Boolean(cal?.connection), whatsapp: wa?.status === 'linked', whatsappOffered: true });
    });
    window.setTimeout(() => input.current?.focus({ preventScroll: true }), 60);
    return () => { live = false; };
  }, [open, signedIn, isGuest, api]);

  useEffect(() => {
    if (thread && queued.current) { const q = queued.current; queued.current = null; void submit(q); }
  }, [thread, submit]);

  useEffect(() => { if (open) end.current?.scrollIntoView({ block: 'end' }); }, [open, thread, busy]);

  const close = useCallback(() => { setOpen(false); opener.current?.focus?.(); }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);
  useEffect(() => { setOpen(false); }, [pathname]);

  async function answer(yes: boolean) {
    if (!thread?.pending) return;
    const next = await decide.run(thread.pending.id, yes);
    if (next) setThread(next);
  }

  if (!signedIn) return <span id="qera-messenger-root" hidden />;
  const empty = Boolean(thread && thread.messages.length === 0);
  const showConnect = connected && (isGuest ? connected.whatsappOffered && !connected.whatsapp : !connected.calendar || (connected.whatsappOffered && !connected.whatsapp));
  return (
    <div id="qera-messenger-root" data-ready="1">
      {open ? (
        <section className="qmsg" role="dialog" aria-modal="false" aria-labelledby="qmsg-title" style={{ '--kb': `${keyboard}px` } as React.CSSProperties}>
          <header className="qmsg-h">
            <button type="button" className="qmsg-back" aria-label="Close QÉRA" onClick={close}><Svg size={20}><path d="M15 5l-7 7 7 7" /></Svg></button>
            <span className="qmsg-av"><QeraMark size={44} /><i aria-hidden="true" /></span>
            <Link className="qmsg-t" href={isGuest ? "/qera/ask" : "/qera/ask"} onClick={() => setOpen(false)}>
              <b id="qmsg-title">QÉRA</b><small>{isGuest ? 'The Quintara Intelligence' : 'Your Chief of Staff'} · online</small>
            </Link>
            {isGuest ? null : (
              <Link className="qmsg-shield" href="/qera/memory" aria-label="What QÉRA remembers (opens the page)" title="What QÉRA remembers" onClick={() => setOpen(false)}>
                <Svg size={20}><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z" /><path d="M9 12l2 2 4-4" /></Svg>
              </Link>
            )}
          </header>

          <div className="qmsg-b" role="log" aria-live="polite" aria-label="Conversation with QÉRA">
            <span className="qmsg-day">Today</span>
            <p className="qmsg-note"><Svg size={15}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Svg>
              <span>QÉRA sees only what you can see, never shares members’ details, and asks before it books, buys or sends anything.</span></p>
            {loadError ? <Bubble>QÉRA is not available just now. Please try again shortly.</Bubble> : null}
            {!thread && !loadError ? <Bubble muted>One moment</Bubble> : null}
            {empty ? <Bubble time={openedAt}>{isGuest ? QERA_GUEST_HELP : `${greeting()}${firstName ? `, ${firstName}` : ''}. What shall I arrange?`}</Bubble> : null}
            {empty && showConnect ? (
              <div className="qmsg-connect">
                <p>{isGuest ? 'Link WhatsApp, and talk to QÉRA there too, within the same five hours a day.' : 'Connect your calendar and WhatsApp, and I’ll find times that suit you and confirm plans where you already chat.'}</p>
                <div className="qmsg-cbtns">
                  {isGuest ? null : <Link href="/qera/calendar" onClick={() => setOpen(false)}><Svg size={17}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></Svg>Calendar</Link>}
                  {connected?.whatsappOffered ? <Link href="/qera/whatsapp" onClick={() => setOpen(false)}><Svg size={17}><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-1.8-.9-.8.8c-1-.4-1.8-1.2-2.2-2.2l.8-.8-.9-1.8z" /></Svg>WhatsApp</Link> : null}
                </div>
              </div>
            ) : null}
            {thread?.messages.map((m) => (m.role === 'member'
              ? <p key={m.id} className="qmsg-me">{m.text}<small>{clock(m.sentAt)}</small></p>
              : <Bubble key={m.id} time={clock(m.sentAt)}>{m.text}</Bubble>))}
            {busy ? <Bubble muted>One moment</Bubble> : null}
            {thread?.pending ? (
              <div className="qmsg-confirm" role="group" aria-label="Waiting for your answer">
                <small>Please confirm</small>
                <p>{thread.pending.summary}</p>
                <div>
                  <button type="button" disabled={busy} onClick={() => answer(true)}>Yes, go ahead</button>
                  <button type="button" className="no" disabled={busy} onClick={() => answer(false)}>Not now</button>
                </div>
              </div>
            ) : null}
            {send.error && !exhausted ? <Bubble>{send.error.message}</Bubble> : null}
            {exhausted ? <Bubble>You have used today’s five hours with QÉRA. <Link href="/apply">Apply for membership</Link> to keep talking without a daily limit.</Bubble> : null}
            <div ref={end} />
          </div>

          {exhausted || !(empty || more) ? null : (
            <div className="qmsg-ideas" role="group" aria-label="Try asking">
              {ideas.map(([q, sub]) => <button key={q} type="button" disabled={busy || !thread} onClick={() => void submit(q)}><b>{q}</b><span>{sub}</span></button>)}
            </div>
          )}
          <form className="qmsg-c" onSubmit={(event) => { event.preventDefault(); void submit(text); }}>
            <button type="button" className="qmsg-plus" aria-label={more ? 'Hide suggestions' : 'Show suggestions'} aria-expanded={more || empty} disabled={exhausted} onClick={() => setMore((v) => !v)}>
              <Svg size={20}><path d="M12 5v14M5 12h14" /></Svg>
            </button>
            <input ref={input} aria-label="Message QÉRA" enterKeyHint="send" autoComplete="off" value={text} maxLength={1000} disabled={exhausted} placeholder={isGuest ? 'Ask about Quintara' : 'Message QÉRA'} onChange={(event) => setText(event.target.value)} />
            <button className="qmsg-send" aria-label="Send" disabled={busy || exhausted || !thread || !text.trim()}>
              <Svg size={19}><path d="M21 3L10 14" /><path d="M21 3l-7 18-4-7-7-4z" /></Svg>
            </button>
          </form>
        </section>
      ) : null}
    </div>
  );
}

/** A reply from QÉRA, beside its mark, with the time. */
function Bubble({ children, time, muted = false }: { children: React.ReactNode; time?: string; muted?: boolean }) {
  return (
    <div className={`qmsg-in${muted ? ' muted' : ''}`}>
      <span className="qmsg-mini" aria-hidden="true"><QeraMark size={30} /></span>
      <p>{children}{time ? <small>{time}</small> : null}</p>
    </div>
  );
}
