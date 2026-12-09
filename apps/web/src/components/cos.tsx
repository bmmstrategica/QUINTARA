'use client';

/**
 * QÉRA, Your Chief of Staff, on the web: the shell (a rail on wide screens, tabs on a phone), and the pieces every
 * view shares: status pills that never overstate, cards, the ask bar, QÉRA Voice and QÉRA Lens.
 */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { sceneFor } from '@quintara/design-tokens';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { QERA_BRAND, QERA_NAV } from '@quintara/domain';
import type { CosCard, CosStatus, LensResult } from '@quintara/domain';
import { FadeImg, Photo, mediaUrl } from './media';
import { QeraMark } from './qera-lodestar';
import { useQeraFeatures } from './qera-features';
import { focusStyle, Scene } from './scene';

/* ---------- Icons ---------- */
const P: Record<string, ReactNode> = {
  today: <path d="M12 3c.6 5 3 7.4 8 8-5 .6-7.4 3-8 8-.6-5-3-7.4-8-8 5-.6 7.4-3 8-8z" />,
  chat: <path d="M4 5.5h16v10.5H9l-5 4z" />,
  plan: <><rect x="4" y="5.5" width="16" height="14.5" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  compass: <><circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>,
  radar: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><path d="M12 12 18 6" /></>,
  users: <><circle cx="9" cy="9" r="3.2" /><path d="M3.5 19c.9-3 3-4.5 5.5-4.5s4.6 1.5 5.5 4.5" /><circle cx="16.5" cy="9.5" r="2.6" /><path d="M16 14.6c2.2.1 3.8 1.5 4.5 4.4" /></>,
  user: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c1-3.6 3.8-5.5 7-5.5s6 1.9 7 5.5" /></>,
  mic: <><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" /></>,
  lens: <><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><circle cx="12" cy="12" r="3.5" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  shield: <path d="M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z" />,
  doc: <><path d="M6.5 3.5h7.5l4 4v13h-11.5z" /><path d="M13.5 3.5v4.5h4.5M9.5 12.5h5M9.5 16h5" /></>,
  gift: <><rect x="4" y="9" width="16" height="11" rx="1.5" /><path d="M4 13h16M12 9v11M12 9c-1.5-3.5-5-4-5-1.5S10 9 12 9zm0 0c1.5-3.5 5-4 5-1.5S14 9 12 9z" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  arrow: <path d="M5 12h13m-5-5 5 5-5 5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  social: <><circle cx="6" cy="12" r="2.4" /><circle cx="18" cy="6" r="2.4" /><circle cx="18" cy="18" r="2.4" /><path d="m8.2 10.9 7.6-3.8M8.2 13.1l7.6 3.8" /></>,
  upload: <><path d="M12 15V4m-4.5 4.5L12 4l4.5 4.5" /><path d="M4.5 15v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V15" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  board: <><rect x="4" y="4" width="7" height="9" rx="1.5" /><rect x="13" y="4" width="7" height="5" rx="1.5" /><rect x="13" y="11" width="7" height="9" rx="1.5" /><rect x="4" y="15" width="7" height="5" rx="1.5" /></>,
  pause: <path d="M9 5v14M15 5v14" />,
  chart: <path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3" />,
  city: <><path d="M4 20V9l5-3v14M9 20V4l6 3v13M15 20v-9l5 2v7M3 20h18" /></>,
  life: <><rect x="5" y="4" width="14" height="16" rx="2" /><path d="m8.5 9.5 1.5 1.5 3-3M8.5 15.5h7" /></>,
  resolve: <path d="M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z" />,
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="m4 7 8 6 8-6" /></>,
  speaker: <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></>,
};
export function Ic({ name, size = 20 }: { name: keyof typeof P | string; size?: number }) {
  return <svg className="cos-ic" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{P[name]}</svg>;
}

/* ---------- Status: honest states ---------- */
const STATUS: Record<CosStatus, [string, string]> = {
  confirmed: ['ok', 'Confirmed'], in_calendar: ['ok', 'In your calendar'], bookable: ['ready', 'Bookable now'], on_request: ['wait', 'On request'], suggestion: ['', 'Suggestion'],
  awaiting_you: ['wait', 'Awaiting you'], awaiting_partner: ['wait', 'Awaiting confirmation'], monitoring: ['watch', 'Monitoring'], found: ['ready', 'Found for you'],
  needs_source: ['', 'Needs a connected source'], declined: ['bad', 'Declined'], ready: ['ready', 'Ready for your review'], passed: ['', 'Passed'],
};
export function Status({ s, label }: { s: CosStatus; label?: string }) {
  const [cls, text] = STATUS[s] ?? ['', s];
  return <span className={`cos-st ${cls}`}>{label ?? text}</span>;
}
export function Legend() {
  return <p className="cos-legend"><Status s="confirmed" label="Confirmed or in your calendar" /><Status s="bookable" /><Status s="on_request" /><Status s="suggestion" label="Suggestion only" /></p>;
}

/* ---------- Cards ---------- */
export function CardPicture({ card, tall = false }: { card: CosCard; tall?: boolean }) {
  const scene = sceneFor(card.sceneHint, card.id ?? card.title);
  return (
    <div className={`cos-ph${tall ? ' tall' : ''}`}>
      {card.photo ? <Photo path={card.photo.src} alt="" sizes="(max-width: 700px) 92vw, 30vw" style={focusStyle(card.photo)} />
        : card.imagePath ? <FadeImg src={mediaUrl(card.imagePath)} alt="" loading="lazy" />
          : <Scene name={scene} sizes="(max-width: 700px) 92vw, 30vw" />}
      {card.status === 'bookable' && card.kind === 'experience' ? <span className="cos-badge">Seats open</span> : card.status === 'on_request' ? <span className="cos-badge">On request</span> : null}
    </div>
  );
}
export function Card({ card, children, tall = false }: { card: CosCard; children?: ReactNode; tall?: boolean }) {
  const body = (
    <>
      <CardPicture card={card} tall={tall} />
      <div className="cos-body">
        <h4>{card.title}</h4>
        {card.subtitle ? <p className="cos-sm muted">{card.subtitle}</p> : null}
        {card.when ? <p className="cos-sm">{card.when}</p> : null}
        {card.price ? <p className="cos-price">{card.price}</p> : null}
        {card.perk ? <p className="cos-perk">{card.perk}</p> : null}
        {card.why ? <p className="cos-why"><Ic name="today" size={14} /><span>{card.why}</span></p> : null}
        <div className="cos-row"><Status s={card.status} />{children}</div>
      </div>
    </>
  );
  return <article className="cos-card pad0">{card.href ? <Link href={card.href} className="cos-cardlink">{body}</Link> : body}</article>;
}
export function Cards({ cards, empty }: { cards: CosCard[]; empty?: string }) {
  if (!cards.length) return empty ? <p className="cos-note">{empty}</p> : null;
  return <div className="cos-grid three">{cards.map((c, i) => <Card key={`${c.kind}-${c.id ?? i}`} card={c} />)}</div>;
}

/* ---------- The ask bar: to the conversation, with voice and Lens ---------- */
export function AskBar({ placeholder = QERA_BRAND.ask, onVoice, onLens, label = 'Delegate' }: { placeholder?: string; onVoice?: () => void; onLens?: () => void; label?: string }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  return (
    <form className="cos-ask" onSubmit={(e) => { e.preventDefault(); const t = q.trim(); if (t) router.push(`/qera/ask?ask=${encodeURIComponent(t.slice(0, 300))}`); }}>
      <label className="vh" htmlFor="cos-askq">Ask QÉRA</label>
      <input id="cos-askq" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} autoComplete="off" maxLength={300} />
      {onVoice ? <button type="button" className="ib" onClick={onVoice} aria-label="Speak to QÉRA"><Ic name="mic" /></button> : null}
      {onLens ? <button type="button" className="ib lens" onClick={onLens} aria-label="Show QÉRA a photo"><Ic name="lens" /></button> : null}
      <button className="go" aria-label={label}><span className="gt">{label}</span><span className="ga"><Ic name="arrow" size={18} /></span></button>
    </form>
  );
}

/* ---------- Sheets ---------- */
export function Sheet({ title, kicker, onClose, children, wide = false }: { title: string; kicker?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button:not([data-close])')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="cos-ov" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`cos-sheet${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="cos-row spread"><div>{kicker ? <p className="kick">{kicker}</p> : null}<h3>{title}</h3></div><button type="button" data-close className="cos-x" onClick={onClose} aria-label="Close"><Ic name="close" /></button></div>
        {children}
      </div>
    </div>
  );
}

/* ---------- QÉRA Voice: the browser's own speech recognition and voice; nothing is recorded or kept ---------- */
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const recogniser = (): (new () => Rec) | null => (typeof window === 'undefined' ? null : ((window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition ?? null));
/** Speaks text in QÉRA's voice: calm, refined, British English where the device has it. */
export function speak(text: string, onEnd?: () => void) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) { onEnd?.(); return; }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/QÉRA/g, 'Kera'));
  const voices = window.speechSynthesis.getVoices();
  u.voice = voices.find((v) => /en-GB/i.test(v.lang) && /female|serena|kate|libby|sonia|google uk english female/i.test(v.name)) ?? voices.find((v) => /en-GB/i.test(v.lang)) ?? null;
  u.lang = u.voice?.lang ?? 'en-GB'; u.rate = 0.96; u.pitch = 1;
  if (onEnd) u.onend = onEnd;
  window.speechSynthesis.speak(u);
}
export function VoiceOverlay({ onClose }: { onClose: () => void }) {
  const [heard, setHeard] = useState('How may I elevate your day?');
  const [state, setState] = useState<'listening' | 'thinking' | 'speaking' | 'unsupported' | 'idle'>(recogniser() ? 'listening' : 'unsupported');
  const send = useAction((api, text: string) => api.sendQeraMessage(text));
  const rec = useRef<Rec | null>(null);
  useEffect(() => {
    const R = recogniser();
    if (!R) return;
    const r = new R(); rec.current = r;
    r.lang = 'en-GB'; r.interimResults = true; r.continuous = false;
    let final = '';
    r.onresult = (e) => { const parts = Array.from(e.results); final = parts.map((x) => x[0]?.transcript ?? '').join(' '); setHeard(final); };
    r.onerror = (e) => { setState(e.error === 'not-allowed' ? 'unsupported' : 'idle'); };
    r.onend = () => {
      if (!final.trim()) { setState('idle'); return; }
      setState('thinking');
      void send.run(final.trim()).then((thread) => {
        const reply = thread?.messages.filter((m) => m.role === 'qera').at(-1)?.text ?? 'I could not answer that just now.';
        const pending = thread?.pending ? ` ${thread.pending.summary} ${QERA_BRAND.proceed}` : '';
        setHeard(reply + pending); setState('speaking');
        speak(reply + pending, () => setState('idle'));
      });
    };
    try { r.start(); } catch { setState('idle'); }
    return () => { try { r.stop(); } catch { /* already stopped */ } window.speechSynthesis?.cancel(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const again = () => { setHeard('I am listening.'); setState('listening'); try { rec.current?.start(); } catch { /* busy */ } };
  return (
    <div className="cos-ov voice-wrap" role="dialog" aria-modal="true" aria-label="QÉRA Voice" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cos-voice">
      <button type="button" className="cos-x light" onClick={onClose} aria-label="Stop and close"><Ic name="close" size={22} /></button>
      <div className={`cos-orb ${state}`}><QeraMark size={84} /></div>
      <p className="kick" style={{ color: '#d9c597' }}>QÉRA Voice</p>
      <p className="cos-heard" aria-live="polite">{state === 'unsupported' ? 'Voice needs a browser that supports speech recognition, such as Chrome or Safari, and permission to use the microphone.' : heard}</p>
      <p className="cos-sm" style={{ color: 'rgba(244,240,230,.72)' }}>{state === 'listening' ? 'Listening only while this is open' : state === 'thinking' ? 'One moment' : state === 'speaking' ? 'Speaking' : 'Nothing is recorded or kept'}</p>
      {state === 'idle' ? <button type="button" className="btn small" onClick={again}><Ic name="mic" size={16} /> Speak again</button> : null}
      {send.error ? <p role="alert" className="cos-sm">{send.error.message}</p> : null}
      </div>
    </div>
  );
}

/* ---------- QÉRA Lens ---------- */
const LENS_MODES: [string, string, string][] = [['menu', 'Scan a menu', 'Dishes for your diet and budget'], ['outfit', 'Scan an outfit', 'Similar pieces in Maison Quintara'], ['landmark', 'A landmark', 'What it is, and what is nearby'], ['invitation', 'An invitation', 'The details, ready for your calendar']];
async function shrink(file: File): Promise<{ mime: string; data: string }> {
  // Photographs are made smaller in the browser before they leave it: enough to read, far less to send.
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/jpeg', 0.85);
  return { mime: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) };
}
export function LensSheet({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState('menu');
  const [question, setQuestion] = useState('');
  const look = useAction(async (api, file: File) => api.qera<LensResult>('POST', '/lens', { mode, question, ...(await shrink(file)) }));
  const [seen, setSeen] = useState<LensResult | null>(null);
  return (
    <Sheet title="Show QÉRA a photo" kicker="QÉRA Lens" onClose={onClose} wide>
      <div className="cos-grid two-tight" role="radiogroup" aria-label="What is it?">
        {LENS_MODES.map(([k, t, d]) => <button key={k} type="button" role="radio" aria-checked={mode === k} className={`cos-card cos-choice${mode === k ? ' on' : ''}`} onClick={() => setMode(k)}><b>{t}</b><span className="cos-sm muted">{d}</span></button>)}
      </div>
      <label className="cos-field">Anything to add? (optional)<input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} placeholder="For example: what suits a pescatarian?" /></label>
      <label className="btn green" style={{ cursor: 'pointer' }}><Ic name="lens" size={18} /> {look.pending ? 'Looking' : 'Choose or take a photo'}<input className="vh" type="file" accept="image/*" capture="environment" disabled={look.pending} onChange={(e) => { const f = e.target.files?.[0]; if (f) void look.run(f).then((r) => { if (r) setSeen(r); }); }} /></label>
      {seen ? (
        <div className="cos-stack">
          <div className="cos-qrow"><QeraMark size={28} /><div className="cos-msg q">{seen.answer}</div></div>
          {seen.cards.length ? <Cards cards={seen.cards} /> : null}
        </div>
      ) : null}
      {look.error ? <p role="alert" className="cos-sm">{look.error.message}</p> : null}
      <p className="cos-sm muted">Photographs are used for your request and not kept.</p>
    </Sheet>
  );
}

/* ---------- The shell ---------- */
const PARTNER_NAV: [string, string, string][] = [['/qera/partner', 'QÉRA for partners', 'chart']];
const PAUSED_SCREENS: [string, string[], string][] = [
  ['/qera/radar', ['radar', 'autopilot'], 'Radar and Autopilot'], ['/qera/plan', ['documents'], 'Plans and itineraries'], ['/qera/documents', ['documents'], 'Plans and itineraries'], ['/qera/whatsapp', ['whatsapp'], 'QÉRA on WhatsApp'],
];
function Paused({ label }: { label: string }) {
  return (
    <div className="cos-page"><div className="cos-card cos-stack">
      <p className="kick">Resting for now</p><h2>{label}</h2>
      <p>QÉRA is focusing on what matters most first: your day, your agenda, your email, your assignments, your lifestyle and your city. {label} will return in a later update.</p>
      <div className="cos-row"><Link className="btn small" href="/qera">Today</Link><Link className="btn quiet small" href="/qera/assignments">Assignments</Link></div>
    </div></div>
  );
}

export function CosShell({ children }: { children: ReactNode }) {
  const { session, guest, status } = useSession();
  const path = usePathname();
  const [voice, setVoice] = useState(false);
  const signedIn = Boolean(session || guest);
  const { data: mine, on } = useQeraFeatures();
  const partners = useResource((api) => (signedIn ? api.qera<{ partners: { id: string; name: string }[] }>('GET', '/partner') : Promise.resolve({ partners: [] })), [signedIn]);
  const partnerOf = partners.data?.partners ?? [];
  useEffect(() => { const open = () => setVoice(true); window.addEventListener('qera:voice', open); return () => window.removeEventListener('qera:voice', open); }, []);
  if (status !== 'ready' || (!session && !guest)) return <>{children}</>;
  const member = Boolean(session);
  // The launch navigation, showing only what is switched on for this person. A partner's account sees QÉRA for partners first.
  const nav: [string, string, string][] = [...(partnerOf.length ? PARTNER_NAV : []), ...QERA_NAV.filter((n) => !n.feature || on(n.feature)).map((n): [string, string, string] => [n.href, n.label, n.icon])];
  const at = (href: string) => (href === '/qera' ? path === '/qera' : path.startsWith(href));
  // Screens of capabilities paused for launch say so, rather than failing; they come back when switched on.
  const pausedRoute = PAUSED_SCREENS.find(([prefix, keys]) => path.startsWith(prefix) && keys.every((k) => mine && !on(k)));
  const paused = pausedRoute ? pausedRoute[2] : null;
  const first = (session?.fullName ?? guest?.fullName ?? '').split(' ')[0];
  return (
    <div className="cos">
      <aside className="cos-rail" aria-label="QÉRA">
        <Link href="/qera" className="cos-brand"><QeraMark size={44} /><div><b>QÉRA</b><small>{QERA_BRAND.tagline}</small></div></Link>
        <p className="cos-sm muted">{first ? <>Hello, {first}.<br /></> : null}<span className="dim">{member ? `${session!.tierName} · ${mine?.planName ?? 'QÉRA'} included` : mine?.planName ?? 'QÉRA Essential'}{partnerOf.length ? <><br />Partner Portal · {partnerOf.map((p) => p.name).join(', ')}</> : null}</span></p>
        <nav className="cos-nav" aria-label="QÉRA sections">
          {nav.map(([href, label, icon]) => <Link key={href} href={href} aria-current={at(href) ? 'page' : undefined}><Ic name={icon} /><span>{label}</span></Link>)}
        </nav>
        {on('voice') ? <button type="button" className="btn quiet small" onClick={() => setVoice(true)}><Ic name="mic" size={16} /> Speak to QÉRA</button> : null}
        <div className="cos-foot"><span className="pillars">{QERA_BRAND.pillars}</span><span>{QERA_BRAND.endorsement}</span></div>
      </aside>
      <div className="cos-main">{paused ? <Paused label={paused} /> : children}</div>
      <nav className="cos-tabs" aria-label="QÉRA sections on this screen">
        {nav.map(([href, label, icon]) => <Link key={href} href={href} aria-current={at(href) ? 'page' : undefined}><Ic name={icon} size={16} /><span>{label.replace('City Intelligence', 'City').replace('Find My People', 'People')}</span></Link>)}
        {on('voice') ? <button type="button" onClick={() => setVoice(true)} aria-label="Speak to QÉRA"><Ic name="mic" size={16} /></button> : null}
      </nav>
      {voice ? <VoiceOverlay onClose={() => setVoice(false)} /> : null}
    </div>
  );
}
export const openVoice = () => window.dispatchEvent(new Event('qera:voice'));

/** A section heading in the mockup's style. */
export function Sh({ kick, title, id, children }: { kick?: string; title: string; id?: string; children?: ReactNode }) {
  return <div className="cos-sh"><div>{kick ? <p className="kick">{kick}</p> : null}<h2 id={id}>{title}</h2></div>{children ? <div className="cos-sh-r">{children}</div> : null}</div>;
}
