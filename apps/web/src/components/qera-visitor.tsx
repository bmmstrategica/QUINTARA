'use client';

/**
 * QÉRA's home page, the same for everyone (visitors without an account, guests and members): Discover → QÉRA, and
 * /qera for anyone not signed in.
 *
 * Immersive and expressive, held together by restraint: a full-screen opening with an oversized QÉRA behind the
 * headline, a light that follows the pointer, the orbit of live capabilities and a prompt that types itself; a day
 * with QÉRA told hour by hour; the capabilities as cards that show themselves working; one large statement of
 * principle; the plans; and a closing call to begin. A slim "Start free" bar follows once the opening is passed.
 *
 * Only capabilities switched on in the Admin Console appear (/v1/qera/features answers for visitors too). The light
 * view (ivory, ink, emerald) and the dark view (emerald night, ivory, champagne) are designed separately. Motion is
 * CSS only, and stops for people who ask for reduced motion.
 */
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMarket, usePermission, useResource, useSession } from '@quintara/app-core';
import { Ic } from './cos';
import { QeraMark } from './qera-lodestar';
import { QeraSubscriptions } from './qera-showcase';

type IcName = Parameters<typeof Ic>[0]['name'];
type F = (k: string) => boolean;
interface Cap { id: string; on: (f: F) => boolean; icon: IcName; title: string; short: string; tag: string; text: string; prompt?: string; size: 'xl' | 'l' | 'm' | 's' }

const SOCIAL: [string, string][] = [['social_instagram', 'Instagram'], ['social_linkedin', 'LinkedIn'], ['social_tiktok', 'TikTok'], ['social_youtube', 'YouTube'], ['social_x', 'X'], ['social_facebook', 'Facebook'], ['social_pinterest', 'Pinterest']];

/** Every capability, with the Admin Console switch (or switches) that decide whether it shows. */
const CAPS: Cap[] = [
  { id: 'brief', on: (f) => f('daily'), icon: 'today', title: 'The Daily Brief', short: 'Daily Brief', tag: 'Every morning', size: 'xl', prompt: 'What does my day look like?',
    text: 'Your day, in order, before it begins: meetings already briefed, the decisions that need you, the mail that matters and the evening worth keeping.' },
  { id: 'social', on: (f) => f('social_studio'), icon: 'social', title: 'Social Studio', short: 'Social Studio', tag: 'Content, managed', size: 'l', prompt: 'Schedule three LinkedIn posts a week for the next month',
    text: 'Planned, written in your voice, adapted for every platform and published on time. Only what you approve goes out.' },
  { id: 'people', on: (f) => f('find_my_people'), icon: 'users', title: 'Find My People', short: 'Find My People', tag: 'Introductions', size: 'l', prompt: 'Who should I meet this month?',
    text: 'The founders, investors and creatives worth knowing, chosen against what you are building. Introduced only when both sides say yes.' },
  { id: 'city', on: (f) => f('city_intel'), icon: 'city', title: 'City Intelligence', short: 'City Intelligence', tag: 'Live, verified', size: 'xl', prompt: 'What changed in the city since this morning?',
    text: 'A living picture of the city: what is open, what changed, what is worth it tonight. Every record verified, every source named.' },
  { id: 'plans', on: (f) => f('concierge') || f('command'), icon: 'plan', title: 'Plans that become bookings', short: 'Plans & bookings', tag: 'From a sentence', size: 'm', prompt: 'Plan a weekend in the Winelands for two',
    text: 'One sentence becomes an itinerary, checked with the house’s partners and booked once you say yes.' },
  { id: 'mail', on: (f) => f('communications') || f('agenda'), icon: 'mail', title: 'Correspondence & calendar', short: 'Correspondence', tag: 'Gmail · Calendar', size: 'm',
    text: 'Urgent mail surfaced, replies drafted for you to send, every promise you made kept on time.' },
  { id: 'life', on: (f) => f('life_manager'), icon: 'life', title: 'Life Manager', short: 'Life Manager', tag: 'Never miss a date', size: 'm', prompt: 'Remind me to renew my passport in March',
    text: 'Renewals, birthdays, documents and deadlines in one place, each with a reminder before it matters.' },
  { id: 'mood', on: (f) => f('social_studio') && f('social_pinterest'), icon: 'board', title: 'Mood boards from Pinterest', short: 'Mood boards', tag: 'For your events', size: 'm', prompt: 'Create a mood board for my garden wedding',
    text: 'From the ideas you saved on Pinterest: a palette, themes and styling directions for the occasion.' },
  { id: 'radar', on: (f) => f('radar') || f('autopilot'), icon: 'radar', title: 'Radar & Autopilot', short: 'Radar', tag: 'Watching for you', size: 'm', prompt: 'Watch for a table on Saturday night',
    text: 'The sold-out ticket, the impossible reservation, the price you want: QÉRA watches and tells you the moment it appears.' },
  { id: 'resolve', on: (f) => f('resolve'), icon: 'resolve', title: 'Resolve', short: 'Resolve', tag: 'Handled', size: 's',
    text: 'A refund, a lost booking, a difficult supplier: taken to the end, reported back.' },
  { id: 'lens', on: (f) => f('lens'), icon: 'lens', title: 'Lens', short: 'Lens', tag: 'Point and ask', size: 's',
    text: 'Photograph a menu, a label or a landmark; QÉRA reads it and answers.' },
  { id: 'voice', on: (f) => f('voice'), icon: 'mic', title: 'Voice', short: 'Voice', tag: 'Hands free', size: 's',
    text: 'Speak, and hear QÉRA answer: plan, ask and approve without typing a word.' },
  { id: 'whatsapp', on: (f) => f('whatsapp'), icon: 'chat', title: 'QÉRA on WhatsApp', short: 'WhatsApp', tag: 'Wherever you are', size: 's',
    text: 'Message QÉRA as you would a person; it answers, plans and books.' },
  { id: 'curator', on: (f) => f('concierge'), icon: 'shield', title: 'Your Lifestyle Curator', short: 'The Curator', tag: 'A person, when needed', size: 's',
    text: 'When something needs a human touch, QÉRA hands it over with everything already explained.' },
];

/** A day with QÉRA: each moment belongs to a capability and shows only when that capability is on. */
const DAY: { at: string; cap: string; title: string; text: string }[] = [
  { at: '06:55', cap: 'brief', title: 'Your brief is waiting', text: 'Two meetings, one decision, and the wind drops by six.' },
  { at: '09:10', cap: 'mail', title: 'The board call, prepared', text: 'Last quarter’s numbers, two open questions and who will be on the line.' },
  { at: '11:30', cap: 'social', title: 'Your post goes live', text: 'Approved last night, adapted for LinkedIn and Instagram, published on time.' },
  { at: '13:00', cap: 'plans', title: 'Lunch, confirmed', text: 'A table for two in the Winelands; the driver leaves at 12:10.' },
  { at: '17:45', cap: 'city', title: 'Something worth it tonight', text: 'A gallery opening in Woodstock, verified an hour ago.' },
  { at: '21:20', cap: 'people', title: 'An introduction, accepted', text: 'The investor you wanted to meet said yes. Thursday, 08:00.' },
];

export function QeraHome() {
  const { session, guest, status } = useSession();
  const signedIn = status === 'ready' && Boolean(session || guest);
  const member = usePermission('directory.view');
  const { markets } = useMarket();
  const flags = useResource((api) => api.qera<{ features: Record<string, boolean> }>('GET', '/features'), [signedIn]);
  const f: F = (k) => Boolean(flags.data?.features[k]);
  const caps = useMemo(() => (flags.data ? CAPS.filter((c) => c.on(f)) : []), [flags.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = new Set(caps.map((c) => c.id));
  const day = DAY.filter((d) => live.has(d.cap));
  const platforms = SOCIAL.filter(([k]) => f(k)).map(([, l]) => l);
  const prompts = caps.map((c) => c.prompt).filter(Boolean) as string[];
  const inShell = signedIn;
  const start = signedIn ? { href: '/qera', label: 'Open your Daily Brief' } : { href: '/join', label: 'Start free' };

  // The prompt types itself out, one request at a time.
  const [i, setI] = useState(0);
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (!prompts.length) return;
    const full = prompts[i % prompts.length]!;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setTyped(full); const t = setTimeout(() => setI((n) => n + 1), 3400); return () => clearTimeout(t); }
    if (typed.length < full.length) { const t = setTimeout(() => setTyped(full.slice(0, typed.length + 1)), 30); return () => clearTimeout(t); }
    const t = setTimeout(() => { setTyped(''); setI((n) => n + 1); }, 2200);
    return () => clearTimeout(t);
  }, [typed, i, prompts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // The light that follows the pointer, and the slim bar once the opening has scrolled away.
  const hero = useRef<HTMLElement>(null);
  const [past, setPast] = useState(false);
  useEffect(() => {
    const el = hero.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setPast(!e!.isIntersecting && e!.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(el); return () => io.disconnect();
  }, []);
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
    e.currentTarget.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
  };

  const orbit = caps.slice(0, 8);
  // Each row of the capability grid fills its twelve columns, whatever is switched on: preferred widths, and the
  // last card of a row stretches to close any gap.
  const spans = useMemo(() => {
    const pref = { xl: 7, l: 5, m: 4, s: 3 } as const;
    const out: number[] = []; let row: number[] = []; let used = 0;
    const close = () => { if (row.length) { out[row[row.length - 1]!]! += 12 - used; } row = []; used = 0; };
    caps.forEach((c, k) => {
      let w = pref[c.size];
      if (used + w > 12) { if (12 - used >= 3 && row.length) { w = 12 - used; } else close(); }
      out[k] = w; row.push(k); used += w;
      if (used >= 12) { row = []; used = 0; }
    });
    close();
    return out;
  }, [caps]);
  return (
    <div className={`qx${inShell ? ' qx-shell' : ''}`}>
      {/* ---------- The opening ---------- */}
      <section ref={hero} className="qx-hero" aria-labelledby="qx-title" onPointerMove={move}>
        <div className="qx-light" aria-hidden="true" />
        <div className="qx-giant" aria-hidden="true">QÉRA</div>
        <div className="qx-hero-in">
          <div className="qx-copy">
            <p className="qx-kick"><span className="qx-live" />Chief of Staff · by Quintara</p>
            <h1 id="qx-title"><span className="l1">Not an assistant.</span><span className="l2">A Chief of Staff.</span></h1>
            <p className="qx-triad"><b>It knows.</b><b>It manages.</b><b>It delivers.</b></p>
            <p className="qx-lede">It already knows the city, the house and, when you allow it, your diary. Each morning it tells you what matters. All day it gets things done: your social media run, the right people found, a single sentence turned into a confirmed plan.</p>
            <p className="qx-command">You stay in command. Nothing moves without your yes.</p>
            <Link href={signedIn ? '/qera/ask' : '/join'} className="qx-prompt" aria-label={signedIn ? 'Ask QÉRA' : 'Ask QÉRA: start free'}>
              <Ic name="chat" size={17} />
              <span className="qx-typed">{typed || ' '}<i aria-hidden="true" /></span>
              <b>Ask <span aria-hidden="true">→</span></b>
            </Link>
            <div className="qx-cta">
              <Link className="qx-btn" href={start.href}>{start.label}<span aria-hidden="true">→</span></Link>
              {!member ? <a className="qx-btn ghost" href="#qsx-plans">See the plans</a> : <Link className="qx-btn ghost" href="/qera/ask">Ask QÉRA</Link>}
            </div>
            {!signedIn ? <p className="qx-assure"><span>Free to start</span><span>No card needed</span><span>Ready in a minute</span></p> : null}
          </div>
          <div className="qx-orbit" aria-hidden="true">
            <span className="qx-ring a" /><span className="qx-ring b" /><span className="qx-ring c" />
            <div className="qx-core"><span className="qx-halo" /><QeraMark size={132} /></div>
            <div className="qx-spin">
              {orbit.map((c, k) => (
                <span key={c.id} className="qx-sat" style={{ ['--a' as string]: `${(360 / Math.max(orbit.length, 1)) * k}deg` }}>
                  <span className="qx-chip"><Ic name={c.icon} size={13} />{c.short}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
        {flags.data ? (
          <dl className="qx-facts">
            <div><dt>Live capabilities</dt><dd>{String(caps.length).padStart(2, '0')}</dd></div>
            {f('social_studio') && platforms.length ? <div><dt>Social platforms</dt><dd>{String(platforms.length).padStart(2, '0')}</dd></div> : null}
            <div><dt>{markets.length === 1 ? 'City' : 'Cities'}</dt><dd>{String(Math.max(1, markets.length)).padStart(2, '0')}</dd></div>
            <div><dt>Actions without your yes</dt><dd>00</dd></div>
          </dl>
        ) : null}
      </section>

      {/* ---------- The band ---------- */}
      {caps.length ? (
        <div className="qx-band" aria-hidden="true">
          <div className="qx-track">{[...caps, ...caps].map((c, k) => <span key={k}>{c.short}<i>✦</i></span>)}</div>
        </div>
      ) : null}

      {/* ---------- A day with QÉRA ---------- */}
      {day.length ? (
        <section className="qx-sec qx-day" aria-labelledby="qx-day-title">
          <header className="qx-sh"><p className="qx-kick">A day with QÉRA</p><h2 id="qx-day-title">You live it.<br /><em>QÉRA runs it.</em></h2></header>
          <ol className="qx-timeline">
            {day.map((d) => (
              <li key={d.at}><time>{d.at}</time><span className="qx-dot" /><div><h3>{d.title}</h3><p>{d.text}</p></div></li>
            ))}
          </ol>
        </section>
      ) : null}

      {/* ---------- Capabilities ---------- */}
      <section className="qx-sec" aria-labelledby="qx-caps-title">
        <header className="qx-sh"><p className="qx-kick">Capabilities · {caps.length} live</p><h2 id="qx-caps-title">One intelligence.<br /><em>Every part of your life.</em></h2><p>They share one memory of you, so each makes the others better. And each works only with your consent.</p></header>
        {flags.status === 'loading' ? <p className="qx-loading">Loading what QÉRA can do…</p> : null}
        <div className="qx-bento">
          {caps.map((c, k) => (
            <article key={c.id} className={`qx-card s-${c.size} qx-c-${c.id}`} style={{ ['--span' as string]: spans[k] }}>
              <div className="qx-card-t"><span className="qx-n">{String(k + 1).padStart(2, '0')}</span><span className="qx-tag">{c.tag}</span></div>
              <h3><Ic name={c.icon} size={19} />{c.title}</h3>
              <p>{c.text}</p>
              <Visual id={c.id} platforms={platforms} />
            </article>
          ))}
        </div>
      </section>

      {/* ---------- The statement ---------- */}
      <section className="qx-statement" aria-labelledby="qx-st-title">
        <p className="qx-kick">The principle</p>
        <h2 id="qx-st-title">Nothing moves<br /><em>without your yes.</em></h2>
        <div className="qx-rules">
          <div><b>01</b><h3>You approve</h3><p>Nothing is booked, paid, sent or published until you say so.</p></div>
          <div><b>02</b><h3>Private by design</h3><p>Your passwords are never seen. Access is encrypted and yours to revoke.</p></div>
          <div><b>03</b><h3>Only what is true</h3><p>Measurements apart from estimates; every record names its source.</p></div>
          <div><b>04</b><h3>One button to stop</h3><p>An emergency pause stops everything QÉRA is doing for you, at once.</p></div>
        </div>
      </section>

      {member ? null : <div className="qx-plans"><QeraSubscriptions signedIn={signedIn} /></div>}

      {/* ---------- The close ---------- */}
      <section className="qx-close" aria-labelledby="qx-close-title">
        <div className="qx-close-mark" aria-hidden="true"><QeraMark size={72} /></div>
        <h2 id="qx-close-title">Your Chief of Staff<br /><em>is ready when you are.</em></h2>
        <p>{signedIn ? 'Ask for anything. QÉRA takes it from there.' : 'Create your free account in a minute. Your first Daily Brief arrives tomorrow morning.'}</p>
        <div className="qx-cta center">
          <Link className="qx-btn" href={start.href}>{start.label}<span aria-hidden="true">→</span></Link>
          {!signedIn ? <Link className="qx-btn ghost" href="/apply">Apply for membership</Link> : null}
        </div>
      </section>

      {/* ---------- The slim bar ---------- */}
      {!member ? (
        <div className={`qx-float${past ? ' on' : ''}`} role="complementary" aria-label="Start with QÉRA">
          <QeraMark size={26} />
          <span>{signedIn ? 'QÉRA is ready for you.' : 'QÉRA Essential is free.'}</span>
          <Link className="qx-btn sm" href={start.href}>{start.label}</Link>
        </div>
      ) : null}
    </div>
  );
}

/** A small picture of each capability at work. */
function Visual({ id, platforms }: { id: string; platforms: string[] }) {
  switch (id) {
    case 'brief': return (
      <div className="qx-v qx-brief">
        <div className="h"><b>Good morning, Amara.</b><small>07:00 · Cape Town</small></div>
        <div className="figs"><span><b>01</b>decision</span><span><b>02</b>meetings</span><span><b>03</b>in hand</span></div>
        <ul><li><time>09:30</time>Board call, briefed<em>In calendar</em></li><li><time>13:00</time>Lunch in the Winelands<em>Confirmed</em></li><li><time>—</time>Flowers for Lindiwe<em className="g">Your decision</em></li></ul>
      </div>
    );
    case 'social': return (
      <div className="qx-v qx-social">
        <div className="cal">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, k) => <span key={k}><small>{d}</small>{k % 3 !== 2 ? <i className={`p${k % 7}`} /> : null}{k % 2 === 0 ? <i className={`p${(k + 3) % 7}`} /> : null}</span>)}</div>
        {platforms.length ? <div className="plats">{platforms.map((p) => <span key={p}>{p}</span>)}</div> : null}
      </div>
    );
    case 'people': return (
      <svg className="qx-v qx-people" viewBox="0 0 320 130" role="img" aria-label="People connected through QÉRA">
        {[[48, 34], [160, 16], [272, 38], [90, 110], [232, 112]].map(([x, y], k) => <line key={k} x1="160" y1="66" x2={x} y2={y} />)}
        {[[48, 34, 'TM'], [160, 16, 'DF'], [272, 38, 'AP'], [90, 110, 'SN'], [232, 112, 'LK']].map(([x, y, t]) => <g key={t as string}><circle cx={x as number} cy={y as number} r="14" /><text x={x as number} y={(y as number) + 4}>{t}</text></g>)}
        <circle className="you" cx="160" cy="66" r="19" /><text className="you" x="160" y="70">You</text>
      </svg>
    );
    case 'city': return (
      <div className="qx-v qx-city">
        <div className="map">{[[18, 32], [40, 58], [62, 28], [78, 66], [30, 76], [55, 46]].map(([x, y], k) => <i key={k} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${k * 0.45}s` }} />)}</div>
        <div className="feed"><span><b>18:00</b>The wind drops on the Atlantic seaboard</span><span><b>20:00</b>A table for four opens, De Waterkant</span><span><b>Fri</b>A new gallery opens in Woodstock · verified</span></div>
      </div>
    );
    case 'plans': return <div className="qx-v qx-rows">{[['Fri 16:00', 'Drive to Franschhoek'], ['Fri 19:30', 'Chef’s table, confirmed'], ['Sat 10:00', 'Cellar tour for two']].map(([t, d]) => <span key={t}><b>{t}</b>{d}</span>)}</div>;
    case 'mail': return <div className="qx-v qx-rows">{[['Urgent', 'Term sheet, revised'], ['Reply', 'Dinner on the 14th?'], ['Promise', 'Send the deck by Friday']].map(([t, d]) => <span key={t}><em>{t}</em>{d}</span>)}</div>;
    case 'life': return <div className="qx-v qx-rows">{[['Mar 02', 'Passport renewal'], ['Apr 14', 'Thandi’s birthday'], ['Done', 'Car licence']].map(([t, d]) => <span key={t} className={t === 'Done' ? 'done' : ''}><b>{t}</b>{d}</span>)}</div>;
    case 'mood': return <div className="qx-v qx-mood">{['#C9A86A', '#E8DCC4', '#5B7F6B', '#2B3A33', '#B86B4B', '#F4F0E6'].map((c) => <i key={c} style={{ background: c }} />)}</div>;
    case 'radar': return <div className="qx-v qx-radar"><span className="sweep" /><i style={{ left: '62%', top: '30%' }} /><i style={{ left: '30%', top: '62%' }} /></div>;
    case 'voice': return <div className="qx-v qx-voice">{Array.from({ length: 22 }, (_, k) => <i key={k} style={{ animationDelay: `${(k % 7) * 0.12}s`, height: `${24 + ((k * 37) % 60)}%` }} />)}</div>;
    default: return null;
  }
}

/** The earlier name, kept so nothing that imports it breaks. */
export const QeraVisitor = QeraHome;
