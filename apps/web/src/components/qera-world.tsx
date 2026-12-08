'use client';

/**
 * The world of QÉRA, for guests and for visitors to the app: an immersive opening under a living night sky, with the
 * Lodestar at its centre and the four things QÉRA does in orbit; the constellation of what it can do; a conversation
 * that plays itself; a day in the city guided by QÉRA; and then, for guests, their own conversation and their stay,
 * or, for visitors, the ways in. Everything moves gently, and nothing moves for those who ask for reduced motion.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import type { LifestyleProfile, MomentResult, ProfileSettings, QeraThread } from '@quintara/domain';
import type { Scene as SceneName } from '@quintara/design-tokens';
import { Cards, LensSheet } from './cos';
import { askQera, LIcon, QeraMark, TheSymbol, Trust } from './qera-lodestar';
import { Chat } from './qera-landing';
import { Scene } from './scene';
import { ActionError, ResourceView } from './states';

type Audience = 'visitor' | 'guest';
const FIRST_QUESTION = 'qera-first-question';
const PROMPTS = ['Plan my first day in Cape Town', 'Where should I watch the sunset tonight?', 'Something unforgettable for two this Saturday', 'What is Quintara?', 'A wine farm worth the drive', 'Who could I meet while I am here?'];

/** Shows its children's reveal animation once the element scrolls into view. */
function useInView<T extends HTMLElement>(threshold = 0.25) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, seen] as const;
}

export function QeraWorld({ audience }: { audience: Audience }) {
  const router = useRouter();
  const { guest } = useSession();
  const first = guest?.fullName.split(' ')[0];
  const isGuest = audience === 'guest';
  // A visitor's question is kept for after they create their free account, then asked for them.
  const ask = (q: string) => {
    const t = q.trim().slice(0, 300);
    if (!t) return;
    if (isGuest) askQera(t);
    else { try { window.sessionStorage.setItem(FIRST_QUESTION, t); } catch { /* private mode */ } router.push('/join'); }
  };
  return (
    <div className={`qw qw-${audience}`}>
      <Hero audience={audience} first={first} onAsk={ask} />
      {isGuest ? <GuestConversation /> : null}
      <Constellation onAsk={ask} />
      <Demo />
      <DayInTheCity onAsk={ask} />
      {isGuest ? <YourStay /> : <WaysIn />}
      <TheSymbol />
      <Trust />
    </div>
  );
}

/* ---------- The opening: a night sky, the Lodestar in orbit, and a question ---------- */

function Hero({ audience, first, onAsk }: { audience: Audience; first?: string; onAsk: (q: string) => void }) {
  const [q, setQ] = useState('');
  const [hint, setHint] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setHint((n) => (n + 1) % PROMPTS.length), 3200); return () => window.clearInterval(t); }, []);
  const words = ['Step', 'into', 'the', 'world', 'of', 'QÉRA.'];
  return (
    <section className={`qw-hero${audience === 'visitor' ? ' top-hero' : ''}`} aria-labelledby="qw-title">
      <div className="qw-sky" aria-hidden="true">
        <span className="qw-stars s1" /><span className="qw-stars s2" /><span className="qw-stars s3" />
        <span className="qw-nebula n1" /><span className="qw-nebula n2" /><span className="qw-nebula n3" />
        <span className="qw-shoot" /><span className="qw-shoot two" />
        <span className="qw-horizon" />
      </div>
      <div className="qw-core">
        <div className="qw-orbit" aria-hidden="true">
          <span className="qw-ring r1"><i className="qw-planet" /></span>
          <span className="qw-ring r2"><i className="qw-planet" /></span>
          <span className="qw-ring r3"><i className="qw-planet" /></span>
          <span className="qw-ring r4"><i className="qw-planet" /></span>
          <span className="qw-aura" />
          <span className="qw-mark"><QeraMark size={132} /></span>
        </div>
        <p className="qw-kick">{audience === 'guest' ? `Welcome${first ? `, ${first}` : ''} · QÉRA, the Quintara Intelligence` : 'QÉRA · The Quintara Intelligence'}</p>
        <h1 id="qw-title" className="qw-title">{words.map((w, i) => <span key={w} style={{ '--i': i } as React.CSSProperties}>{w}</span>)}</h1>
        <p className="qw-lede">A guiding star for the city: one private conversation that knows Quintara’s experiences, its partners and Maison, searches the wider world for you, and always asks before it acts.</p>
        <form className="qw-ask" onSubmit={(e) => { e.preventDefault(); onAsk(q); setQ(''); }}>
          <label className="vh" htmlFor="qw-q">Ask QÉRA</label>
          <span className="qw-ask-mark" aria-hidden="true"><QeraMark size={34} /></span>
          <input id="qw-q" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} autoComplete="off" placeholder={`“${PROMPTS[hint]}”`} />
          <button className="qw-go" aria-label={audience === 'guest' ? 'Ask QÉRA' : 'Ask QÉRA: create a free guest account first'}><span>Ask</span><LIcon name="arrow" size={18} /></button>
        </form>
        <div className="qw-chips" role="group" aria-label="Try asking">
          {PROMPTS.slice(0, 4).map((p) => <button key={p} type="button" onClick={() => onAsk(p)}>{p}</button>)}
        </div>
        {audience === 'visitor' ? (
          <div className="qw-cta">
            <Link className="btn lsx-gold" href="/join"><LIcon name="chat" />Begin with a free guest account</Link>
            <Link className="btn quiet" href="/sign-in">Sign in</Link>
          </div>
        ) : null}
        <p className="qw-fine">{audience === 'guest' ? 'Guests talk to QÉRA for up to five hours a day. Members have no limit, and QÉRA books and plans for them.' : 'Free for guests, up to five hours a day. No card needed.'}</p>
      </div>
      <a className="qw-scroll" href="#qw-constellation" aria-label="Explore the world of QÉRA"><span /></a>
    </section>
  );
}

/* ---------- The constellation: what QÉRA does, as stars joined by light ---------- */

const STARS: { key: string; title: string; line: string; text: string; ask: string; x: number; y: number; icon: Parameters<typeof LIcon>[0]['name'] }[] = [
  { key: 'plan', title: 'Plans', line: 'Your days, laid out', text: 'A morning, a weekend or a week, built from what is open and what you love, kept as a plan you can follow.', ask: 'Plan a perfect day for me in Cape Town', x: 14, y: 62, icon: 'spark' },
  { key: 'discover', title: 'Discovers', line: 'Within Quintara, and beyond', text: 'Quintara’s own experiences and partners first, then the best of the wider city from the web, always kept apart.', ask: 'What is worth doing this weekend?', x: 34, y: 22, icon: 'search' },
  { key: 'book', title: 'Books', line: 'With your yes, every time', text: 'Tables, seats and services through Quintara’s partners. Nothing is booked or paid until you say so.', ask: 'Dinner somewhere with a view on Saturday', x: 55, y: 58, icon: 'cal' },
  { key: 'meet', title: 'Introduces', line: 'People worth meeting', text: 'Members and fellow newcomers who share your interests, when both of you agree.', ask: 'Who could I meet while I am here?', x: 74, y: 18, icon: 'users' },
  { key: 'style', title: 'Styles', line: 'Maison Quintara', text: 'Pieces from the Maison for the occasion, a gift to be remembered, or what to wear tonight.', ask: 'A gift under R 3 000', x: 88, y: 56, icon: 'bag' },
];

function Constellation({ onAsk }: { onAsk: (q: string) => void }) {
  const [ref, seen] = useInView<HTMLElement>(0.2);
  const [active, setActive] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => { if (held || !seen) return; const t = window.setInterval(() => setActive((n) => (n + 1) % STARS.length), 4200); return () => window.clearInterval(t); }, [held, seen]);
  const s = STARS[active]!;
  return (
    <section ref={ref} id="qw-constellation" className={`qw-sec qw-const${seen ? ' in' : ''}`} aria-labelledby="qw-const-t">
      <div className="qw-sh"><p className="qw-eyebrow">The constellation</p><h2 id="qw-const-t">Five lights, one guide.</h2><p>Everything QÉRA does, joined in one conversation. Choose a star.</p></div>
      <div className="qw-map">
        <svg className="qw-lines" viewBox="0 0 100 80" preserveAspectRatio="none" aria-hidden="true">
          {STARS.slice(1).map((b, i) => { const a = STARS[i]!; return <line key={b.key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} style={{ '--d': `${i * 0.35}s` } as React.CSSProperties} />; })}
        </svg>
        {STARS.map((st, i) => (
          <button key={st.key} type="button" className={`qw-star${i === active ? ' on' : ''}`} style={{ left: `${st.x}%`, top: `${(st.y / 80) * 100}%`, '--d': `${i * 0.25}s` } as React.CSSProperties}
            aria-pressed={i === active} onClick={() => { setActive(i); setHeld(true); }}>
            <span className="qw-star-dot" aria-hidden="true"><LIcon name={st.icon} size={18} /></span>
            <span className="qw-star-name">{st.title}</span>
          </button>
        ))}
      </div>
      <div className="qw-star-card" aria-live="polite">
        <span className="qw-eyebrow">{s.line}</span>
        <h3>QÉRA {s.title.toLowerCase()}.</h3>
        <p>{s.text}</p>
        <button type="button" className="qw-try" onClick={() => onAsk(s.ask)}>Try “{s.ask}” <LIcon name="arrow" size={16} /></button>
      </div>
    </section>
  );
}

/* ---------- A conversation that plays itself ---------- */

type Step = { who: 'me' | 'qera'; kind?: 'within' | 'proposal' | 'done' };
const SCRIPT: Step[] = [{ who: 'me' }, { who: 'qera', kind: 'within' }, { who: 'me' }, { who: 'qera', kind: 'proposal' }, { who: 'qera', kind: 'done' }];

function Demo() {
  const [ref, seen] = useInView<HTMLElement>(0.35);
  const [shown, setShown] = useState(0);
  const [typing, setTyping] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!seen) return;
    setShown(0);
    const timers: number[] = [];
    let at = 400;
    SCRIPT.forEach((step, i) => {
      if (step.who === 'qera') { timers.push(window.setTimeout(() => setTyping(true), at)); at += 1300; }
      timers.push(window.setTimeout(() => { setTyping(false); setShown(i + 1); }, at));
      at += step.who === 'me' ? 1100 : 1700;
    });
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [seen, run]);
  return (
    <section ref={ref} className="qw-sec qw-demo" aria-labelledby="qw-demo-t">
      <div className="qw-demo-copy">
        <p className="qw-eyebrow">In conversation</p>
        <h2 id="qw-demo-t">Like messaging someone who knows everyone.</h2>
        <p>Ask in your own words. QÉRA answers with what Quintara can arrange, shows you the best of the wider city apart from it, and waits for your yes before anything is booked.</p>
        <ul className="qw-ticks">
          <li><LIcon name="check" />Within Quintara: bookable through QÉRA</li>
          <li><LIcon name="check" />Beyond Quintara: found on the web, for you to explore</li>
          <li><LIcon name="check" />Nothing booked or paid without your yes</li>
        </ul>
        <button type="button" className="btn quiet small" onClick={() => setRun((n) => n + 1)}>Play it again</button>
      </div>
      <figure className="qw-phone">
        <div className="qw-phone-h" aria-hidden="true"><QeraMark size={34} /><div><b>QÉRA</b><small>{typing ? 'writing…' : 'online'}</small></div></div>
        <div className="qw-phone-b" aria-hidden="true">
          {shown > 0 ? <p className="qw-b me">Something unforgettable for two this Saturday?</p> : null}
          {shown > 1 ? <div className="qw-b in">
            <span className="qw-sec-h within">◆ Within Quintara · bookable through me</span>
            <span className="qw-line">Costa Convivio, a Winelands retreat · 4 seats left</span>
            <span className="qw-line">Saffron House · a window table at 19:30</span>
            <span className="qw-sec-h beyond">↗ Beyond Quintara · from the web</span>
            <span className="qw-line web">Kirstenbosch sunset concert · sanbi.org</span>
          </div> : null}
          {shown > 2 ? <p className="qw-b me">Costa Convivio, please.</p> : null}
          {shown > 3 ? <div className="qw-b in qw-prop"><small>Please confirm</small><b>Two seats at Costa Convivio</b><span>Saturday · 08:30 · transport included</span><i>Yes, proceed</i></div> : null}
          {shown > 4 ? <p className="qw-b in">Consider it arranged. It is in your plans, and I will remind you on Friday.</p> : null}
          {typing ? <p className="qw-b in qw-typing"><i /><i /><i /></p> : null}
        </div>
        <figcaption className="vh">An example: QÉRA suggests experiences within Quintara and a concert found on the web, then reserves two seats after the person confirms.</figcaption>
      </figure>
    </section>
  );
}

/* ---------- A day in the city, guided by QÉRA ---------- */

const DAY: [string, SceneName, string, string, string][] = [
  ['06:10', 'cape-town', 'Sunrise on Lion’s Head', '“Leave at 05:20; the wind drops by six. I have packed the route into your plan.”', 'A sunrise hike tomorrow'],
  ['10:30', 'winelands', 'The Winelands', '“Three cellars in Franschhoek, and lunch among the vines. Your driver-guide is waiting.”', 'A wine farm worth the drive'],
  ['15:00', 'atlantic-air', 'From the air', '“The sky is clear over the Twelve Apostles. Shall I hold two seats on the helicopter?”', 'A helicopter flight this afternoon'],
  ['19:30', 'dinner', 'Dinner, with a view', '“A window table at Saffron House, with a welcome course for you both.”', 'Dinner somewhere with a view'],
  ['22:00', 'aura', 'After dark', '“Jazz in the Penthouse Sessions, and a car home at midnight.”', 'Where should we go after dinner?'],
];

function DayInTheCity({ onAsk }: { onAsk: (q: string) => void }) {
  const [ref, seen] = useInView<HTMLElement>(0.15);
  return (
    <section ref={ref} className={`qw-sec qw-day${seen ? ' in' : ''}`} aria-labelledby="qw-day-t">
      <div className="qw-sh"><p className="qw-eyebrow">A day, guided</p><h2 id="qw-day-t">From first light to the last song.</h2><p>One day in Cape Town with QÉRA beside you. Tap a moment to ask for it.</p></div>
      <div className="qw-strip" role="list">
        {DAY.map(([time, scene, title, line, q], i) => (
          <button key={time} type="button" role="listitem" className="qw-moment" style={{ '--d': `${i * 0.12}s` } as React.CSSProperties} onClick={() => onAsk(q)}>
            <span className="qw-moment-ph"><Scene name={scene} sizes="(max-width: 760px) 80vw, 320px" /></span>
            <span className="qw-moment-body">
              <time>{time}</time>
              <b>{title}</b>
              <span>{line}</span>
              <em>Ask for this <LIcon name="arrow" size={14} /></em>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ---------- Guests: their own conversation, in the world ---------- */

function GuestConversation() {
  const thread = useResource((api) => api.getQeraThread());
  // A question asked before the account was made is asked now.
  useEffect(() => {
    if (thread.status !== 'ready') return;
    let q: string | null = null;
    try { q = window.sessionStorage.getItem(FIRST_QUESTION); window.sessionStorage.removeItem(FIRST_QUESTION); } catch { q = null; }
    if (q) window.setTimeout(() => askQera(q!), 400);
  }, [thread.status]);
  return (
    <section id="qera-chat" className="qw-sec qw-convo" aria-labelledby="qw-convo-t">
      <div className="qw-sh"><p className="qw-eyebrow">Your conversation</p><h2 id="qw-convo-t">Ask anything. QÉRA is listening.</h2></div>
      <div className="qw-glass">
        <ResourceView resource={thread}>{(t: QeraThread) => <Chat initial={t} guest />}</ResourceView>
      </div>
    </section>
  );
}

const LANGS: [ProfileSettings['language'], string][] = [['en', 'English'], ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español'], ['pt', 'Português']];

/** Guests: their stay, currency and language, what is on, and the numbers to know. */
function YourStay() {
  const profile = useResource((api) => api.qera<LifestyleProfile>('GET', '/profile'));
  const pulse = useResource((api) => api.qera<MomentResult>('GET', '/moments/move'));
  const save = useAction(async (api, patch: Partial<ProfileSettings>) => { await api.qera('PUT', '/profile/settings', patch); return true; });
  const [lens, setLens] = useState(false);
  const s = profile.data?.settings, rates = profile.data?.rates ?? [];
  const set = async (patch: Partial<ProfileSettings>) => { if (await save.run(patch)) profile.reload(); };
  const rate = rates.find((r) => r.currency === s?.currency);
  return (
    <section className="qw-sec qw-stay" aria-labelledby="qw-stay-t">
      <div className="qw-sh"><p className="qw-eyebrow">Your stay</p><h2 id="qw-stay-t">Cape Town, arranged around you.</h2></div>
      <div className="qw-stay-grid">
        <article className="qw-glass qw-card">
          <span className="qw-eyebrow">When you are here</span>
          <h3>{s?.arrivalDate ? `Arriving ${new Date(`${s.arrivalDate}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}` : 'Tell QÉRA your dates'}</h3>
          <form className="qw-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void set({ arrivalDate: String(f.get('a') || '') || null, departureDate: String(f.get('d') || '') || null, stayArea: String(f.get('area') ?? '') }); }}>
            <label>Arriving<input type="date" name="a" defaultValue={s?.arrivalDate ?? ''} /></label>
            <label>Leaving<input type="date" name="d" defaultValue={s?.departureDate ?? ''} /></label>
            <label className="wide">Staying in<input name="area" defaultValue={s?.stayArea ?? ''} placeholder="Sea Point, Camps Bay, the Waterfront…" maxLength={80} /></label>
            <button className="btn small lsx-gold" disabled={save.pending}>Save my stay</button>
          </form>
          <ActionError error={save.error} />
        </article>
        <article className="qw-glass qw-card">
          <span className="qw-eyebrow">Your language and currency</span>
          <div className="qw-seg" role="group" aria-label="Language">{LANGS.map(([k, label]) => <button key={k} type="button" aria-pressed={(s?.language ?? 'en') === k} onClick={() => void set({ language: k })}>{label}</button>)}</div>
          <div className="qw-seg" role="group" aria-label="Currency">{['ZAR', ...rates.map((r) => r.currency)].map((c) => <button key={c} type="button" aria-pressed={(s?.currency ?? 'ZAR') === c} onClick={() => void set({ currency: c as ProfileSettings['currency'] })}>{c}</button>)}</div>
          <p className="qw-small">{s?.currency && s.currency !== 'ZAR' && rate ? `For reference: R ${rate.zarPerUnit.toFixed(2)} to one ${rate.currency}, as at ${rate.asOf}. You pay in rand.` : 'Prices are shown in rand; choose your currency to see them for reference.'}</p>
          <button type="button" className="btn quiet small" onClick={() => setLens(true)}><LIcon name="search" size={16} />Show QÉRA a photo</button>
        </article>
        <article className="qw-glass qw-card">
          <span className="qw-eyebrow">Good to know</span>
          <ul className="qw-list"><li>Tipping: 10 to 15% in restaurants</li><li>After dark: a chauffeur or ride-hailing</li><li>The wind decides the mountain: check before you go</li></ul>
          <dl className="qw-sos"><div><dt>Police</dt><dd>10111</dd></div><div><dt>Ambulance</dt><dd>10177</dd></div><div><dt>Any mobile</dt><dd>112</dd></div></dl>
          <div className="qw-links"><Link href="/qera/people">Find my people</Link><Link href="/qera/plan?kind=24h">24 hours in Cape Town</Link><Link href="/experiences">Packages for visitors</Link></div>
        </article>
      </div>
      <div className="qw-pulse">
        <div className="qw-sh small"><p className="qw-eyebrow">QÉRA Pulse</p><h3>What’s on, open to guests</h3></div>
        <Cards cards={pulse.data?.cards ?? []} empty={pulse.status === 'loading' ? 'Loading' : 'Nothing open to guests this week. Ask QÉRA what members are up to.'} />
      </div>
      {lens ? <LensSheet onClose={() => setLens(false)} /> : null}
    </section>
  );
}

/* ---------- Visitors: the ways in ---------- */

function WaysIn() {
  const [ref, seen] = useInView<HTMLElement>(0.2);
  return (
    <section ref={ref} className={`qw-sec qw-ways${seen ? ' in' : ''}`} aria-labelledby="qw-ways-t">
      <div className="qw-sh"><p className="qw-eyebrow">Your way in</p><h2 id="qw-ways-t">Three doors to the same star.</h2></div>
      <div className="qw-doors">
        <article className="qw-door guest" style={{ '--d': '0s' } as React.CSSProperties}>
          <span className="qw-eyebrow">Guest · free</span>
          <h3>Talk to QÉRA today</h3>
          <p>Up to five hours a day: ask about Cape Town, Quintara’s experiences open to guests, its services and the Maison, and plan your stay.</p>
          <Link className="btn lsx-gold" href="/join">Create a free account</Link>
        </article>
        <article className="qw-door member" style={{ '--d': '.12s' } as React.CSSProperties}>
          <span className="qw-eyebrow">Member</span>
          <h3>Your Chief of Staff</h3>
          <p>No daily limit. QÉRA plans, books partners and experiences, remembers what matters, briefs you each morning and introduces you to people worth meeting.</p>
          <Link className="btn quiet" href="/apply">Apply for membership</Link>
        </article>
        <article className="qw-door partner" style={{ '--d': '.24s' } as React.CSSProperties}>
          <span className="qw-eyebrow">Partner</span>
          <h3>QÉRA for partners</h3>
          <p>Booking requests from members, demand for the next two weeks and campaigns drafted for Quintara’s approval, in the Partner Portal.</p>
          <Link className="btn quiet" href="/lifestyle?show=partner">See our partners</Link>
        </article>
      </div>
    </section>
  );
}
