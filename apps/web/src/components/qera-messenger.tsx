'use client';

/**
 * QÉRA as a messenger box over the page: opened from "Ask QÉRA or search" in the header and from the home page's
 * "Ask QÉRA", without leaving the page. It is the same conversation as the QÉRA page, with the same actions: QÉRA
 * still asks before it books, and the full page (documents, reminders, memory) is one tap away.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAction, useApi, useSession } from '@quintara/app-core';
import { QERA_GUEST_HELP } from '@quintara/domain';
import type { QeraThread } from '@quintara/domain';
import { QeraMark } from './qera-lodestar';

const OPEN = 'qera:open';
const IDEAS = ['What does my week look like?', 'Plan a weekend for me', 'What would you recommend for me?', 'Show my bookings'];
const GUEST_IDEAS = ['What is Quintara?', 'What experiences are open to guests?', 'How does membership work?'];

/** Opens the messenger, optionally asking a first question. Returns false when there is no messenger on the page. */
export function openQeraMessenger(text?: string) {
  if (typeof window === 'undefined' || !document.getElementById('qera-messenger-root')) return false;
  window.dispatchEvent(new CustomEvent(OPEN, { detail: text ?? '' }));
  return true;
}

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-ZA', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' }).formatToParts(new Date()).find((p) => p.type === 'hour')?.value ?? 12);
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

export function QeraMessenger() {
  const { session, guest } = useSession();
  const signedIn = Boolean(session || guest);
  const isGuest = !session && Boolean(guest);
  const pathname = usePathname();
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState<QeraThread | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [text, setText] = useState('');
  const queued = useRef<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  const send = useAction((a, message: string) => a.sendQeraMessage(message));
  const decide = useAction((a, id: string, yes: boolean) => (yes ? a.confirmQeraProposal(id) : a.cancelQeraProposal(id)));
  const busy = send.pending || decide.pending;
  const exhausted = Boolean(thread?.usage?.exhausted) || send.error?.code === 'forbidden';

  const submit = useCallback(async (message: string) => {
    const trimmed = message.trim();
    if (!trimmed || busy) return;
    setText('');
    const next = await send.run(trimmed);
    if (next) setThread(next);
  }, [busy, send]);

  // Opened from anywhere on the page; a question asked on the way is sent once the conversation has loaded.
  useEffect(() => {
    const onOpen = (event: Event) => {
      opener.current = document.activeElement as HTMLElement | null;
      const q = (event as CustomEvent<string>).detail;
      if (q) queued.current = q;
      setOpen(true);
    };
    window.addEventListener(OPEN, onOpen);
    return () => window.removeEventListener(OPEN, onOpen);
  }, []);

  // The conversation is loaded each time the box opens, so it matches the QÉRA page.
  useEffect(() => {
    if (!open || !signedIn) return;
    let live = true;
    setLoadError(false);
    api.getQeraThread().then((t) => { if (live) setThread(t); }).catch(() => { if (live) setLoadError(true); });
    window.setTimeout(() => input.current?.focus({ preventScroll: true }), 50);
    return () => { live = false; };
  }, [open, signedIn, api]);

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
  // Moving to another page closes it.
  useEffect(() => { setOpen(false); }, [pathname]);

  async function answer(yes: boolean) {
    if (!thread?.pending) return;
    const next = await decide.run(thread.pending.id, yes);
    if (next) setThread(next);
  }

  if (!signedIn) return <span id="qera-messenger-root" hidden />;
  return (
    <div id="qera-messenger-root">
      {open ? (
        <section className="qmsg" role="dialog" aria-modal="false" aria-label="QÉRA">
          <header className="qmsg-h">
            <QeraMark size={34} />
            <div className="qmsg-t"><b>QÉRA</b><small>online</small></div>
            <Link className="qmsg-full" href="/qera" onClick={() => setOpen(false)}>Open QÉRA</Link>
            <button type="button" className="qmsg-x" aria-label="Close QÉRA" onClick={close}>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </header>
          <div className="qmsg-b" role="log" aria-live="polite" aria-label="Conversation with QÉRA">
            {loadError ? <p className="lp in">QÉRA is not available just now. Please try again shortly.</p> : null}
            {!thread && !loadError ? <p className="lp in muted">One moment</p> : null}
            {thread && thread.messages.length === 0 ? <p className="lp in">{isGuest ? QERA_GUEST_HELP : `${greeting()}. Ask me about experiences, members, partners or your own plans.`}</p> : null}
            {thread?.messages.map((m) => <p key={m.id} className={`lp ${m.role === 'member' ? 'me' : 'in'}`}>{m.text}</p>)}
            {busy ? <p className="lp in muted" role="status">One moment</p> : null}
            {thread?.pending ? (
              <div className="lp in lp-card" role="group" aria-label="Waiting for your answer">
                <small>Please confirm</small>
                <span className="qmsg-sum">{thread.pending.summary}</span>
                <span className="qmsg-yes">
                  <button type="button" disabled={busy} onClick={() => answer(true)}>Yes, go ahead</button>
                  <button type="button" className="no" disabled={busy} onClick={() => answer(false)}>Not now</button>
                </span>
              </div>
            ) : null}
            {send.error && !exhausted ? <p className="lp in" role="alert">{send.error.message}</p> : null}
            {exhausted ? <p className="lp in">You have used today’s five hours with QÉRA. <Link href="/apply">Apply for membership</Link> to keep talking without a daily limit.</p> : null}
            <div ref={end} />
          </div>
          {exhausted ? null : (
            <div className="qmsg-ideas chips-row" role="group" aria-label="Try asking">
              {(isGuest ? GUEST_IDEAS : IDEAS).map((idea) => <button key={idea} type="button" className="filter" disabled={busy || !thread} onClick={() => void submit(idea)}>{idea}</button>)}
            </div>
          )}
          <form className="qera-composer qmsg-c" onSubmit={(event) => { event.preventDefault(); void submit(text); }}>
            <textarea ref={input} aria-label="Message QÉRA" rows={1} value={text} maxLength={1000} disabled={exhausted} placeholder={isGuest ? 'Ask about Quintara' : 'Ask QÉRA'} onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void submit(text); } }} />
            <button className="send" aria-label="Send" disabled={busy || exhausted || !thread || !text.trim()}>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
            </button>
          </form>
        </section>
      ) : null}
    </div>
  );
}
