'use client';

/**
 * QÉRA's home page, the same for everyone (visitors without an account, guests and members): Discover → QÉRA, and
 * /qera for anyone not signed in.
 *
 * Minimal and editorial: generous space, hairlines, one accent. The light view is ivory paper with ink and emerald;
 * the dark view is a deep green-charcoal with ivory and champagne. Only capabilities switched on in the Admin
 * Console appear (read from /v1/qera/features, which answers for visitors too); each appears the moment it is switched
 * on, and the orbit, the ticker and the figures follow. Motion is CSS only and stops for reduced motion.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useMarket, usePermission, useResource, useSession } from '@quintara/app-core';
import { Ic } from './cos';
import { QeraMark } from './qera-lodestar';
import { QeraSubscriptions } from './qera-showcase';

type IcName = Parameters<typeof Ic>[0]['name'];
interface Cap { id: string; on: (f: (k: string) => boolean) => boolean; icon: IcName; title: string; short: string; tag: string; text: string; prompt?: string; featured?: boolean }

const SOCIAL: [string, string][] = [['social_instagram', 'Instagram'], ['social_linkedin', 'LinkedIn'], ['social_tiktok', 'TikTok'], ['social_youtube', 'YouTube'], ['social_x', 'X'], ['social_facebook', 'Facebook'], ['social_pinterest', 'Pinterest']];

/** Every capability, with the switch (or switches) in the Admin Console that decide whether it shows. */
const CAPS: Cap[] = [
  { id: 'brief', on: (f) => f('daily'), icon: 'today', title: 'The Daily Brief', short: 'Daily Brief', tag: 'Every morning', featured: true, prompt: 'What does my day look like?',
    text: 'Your day, in order, before it begins: meetings already briefed, the decisions that need you, the mail that matters and the evening worth keeping.' },
  { id: 'social', on: (f) => f('social_studio'), icon: 'social', title: 'Social Studio', short: 'Social Studio', tag: 'Content, managed', featured: true, prompt: 'Schedule three LinkedIn posts a week for the next month',
    text: 'Your content planned, written in your voice, adapted for every platform and published on schedule. Only what you approve ever goes out.' },
  { id: 'people', on: (f) => f('find_my_people'), icon: 'users', title: 'Find My People', short: 'Find My People', tag: 'Introductions', featured: true, prompt: 'Who should I meet this month?',
    text: 'The founders, investors and creatives worth knowing, chosen against what you are building. Introduced only when both sides say yes.' },
  { id: 'city', on: (f) => f('city_intel'), icon: 'city', title: 'City Intelligence', short: 'City Intelligence', tag: 'Live, verified', featured: true, prompt: 'What changed in the city since this morning?',
    text: 'A living, verified picture of the city: what is open, what changed, what is worth it tonight. Every record names its source.' },
  { id: 'plans', on: (f) => f('concierge') || f('command'), icon: 'plan', title: 'Plans that become bookings', short: 'Plans & bookings', tag: 'From a sentence', prompt: 'Plan a weekend in the Winelands for two',
    text: 'One sentence becomes an itinerary, checked with the house’s partners and booked once you say yes.' },
  { id: 'mail', on: (f) => f('communications') || f('agenda'), icon: 'mail', title: 'Correspondence & calendar', short: 'Correspondence', tag: 'Gmail · Calendar',
    text: 'Urgent mail surfaced, replies drafted for you to send, and every promise you made kept on time.' },
  { id: 'life', on: (f) => f('life_manager'), icon: 'life', title: 'Life Manager', short: 'Life Manager', tag: 'Never miss a date', prompt: 'Remind me to renew my passport in March',
    text: 'Renewals, birthdays, documents and deadlines in one place, each with a reminder before it matters.' },
  { id: 'resolve', on: (f) => f('resolve'), icon: 'resolve', title: 'Resolve', short: 'Resolve', tag: 'Handled',
    text: 'A refund, a lost booking, a difficult supplier: QÉRA takes it to the end and reports back.' },
  { id: 'mood', on: (f) => f('social_studio') && f('social_pinterest'), icon: 'board', title: 'Mood boards from Pinterest', short: 'Mood boards', tag: 'For your events', prompt: 'Create a mood board for my garden wedding',
    text: 'From the ideas you have saved on Pinterest: a palette, themes and styling directions for the occasion.' },
  { id: 'radar', on: (f) => f('radar') || f('autopilot'), icon: 'radar', title: 'Radar & Autopilot', short: 'Radar', tag: 'Watching for you', prompt: 'Watch for a table on Saturday night',
    text: 'The sold-out ticket, the impossible reservation, the price you want: QÉRA watches and tells you the moment it appears.' },
  { id: 'lens', on: (f) => f('lens'), icon: 'lens', title: 'Lens', short: 'Lens', tag: 'Point and ask',
    text: 'Photograph a menu, a label or a landmark; QÉRA reads it and answers.' },
  { id: 'voice', on: (f) => f('voice'), icon: 'mic', title: 'Voice', short: 'Voice', tag: 'Hands free',
    text: 'Speak to QÉRA and hear it answer: plan, ask and approve without typing a word.' },
  { id: 'whatsapp', on: (f) => f('whatsapp'), icon: 'chat', title: 'QÉRA on WhatsApp', short: 'WhatsApp', tag: 'Wherever you are',
    text: 'Message QÉRA on WhatsApp, as you would a person, and it answers, plans and books.' },
  { id: 'curator', on: (f) => f('concierge'), icon: 'shield', title: 'Your Lifestyle Curator', short: 'The Curator', tag: 'A person, when needed',
    text: 'When something needs a human touch, QÉRA hands it to your Curator with everything already explained.' },
];

export function QeraHome() {
  const { session, guest, status } = useSession();
  const signedIn = status === 'ready' && Boolean(session || guest);
  const member = usePermission('directory.view');
  const { markets } = useMarket();
  const flags = useResource((api) => api.qera<{ features: Record<string, boolean> }>('GET', '/features'), [signedIn]);
  const f = (k: string) => Boolean(flags.data?.features[k]);
  const caps = useMemo(() => (flags.data ? CAPS.filter((c) => c.on(f)) : []), [flags.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const platforms = SOCIAL.filter(([k]) => f(k)).map(([, l]) => l);
  const featured = caps.filter((c) => c.featured);
  const rest = caps.filter((c) => !c.featured);
  const prompts = caps.map((c) => c.prompt).filter(Boolean) as string[];
  const inShell = signedIn;

  // The prompt types itself out, one request at a time, from the capabilities that are on.
  const [i, setI] = useState(0);
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (!prompts.length) return;
    const full = prompts[i % prompts.length]!;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setTyped(full); const t = setTimeout(() => setI((n) => n + 1), 3400); return () => clearTimeout(t); }
    if (typed.length < full.length) { const t = setTimeout(() => setTyped(full.slice(0, typed.length + 1)), 32); return () => clearTimeout(t); }
    const t = setTimeout(() => { setTyped(''); setI((n) => n + 1); }, 2400);
    return () => clearTimeout(t);
  }, [typed, i, prompts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const orbit = featured.concat(rest).slice(0, 8);
  return (
    <div className={`qv${inShell ? ' qv-shell' : ''}`}>
      {/* ---------- The opening ---------- */}
      <section className="qv-hero" aria-labelledby="qv-title">
        <div className="qv-hero-in">
          <div className="qv-copy">
            <p className="qv-kick">QÉRA <span>·</span> Chief of Staff, by Quintara</p>
            <h1 id="qv-title">Not an assistant.<br /><em>A Chief of Staff.</em></h1>
            <p className="qv-triad"><span>It knows.</span><span>It manages.</span><span>It delivers.</span></p>
            <p className="qv-lede">It already knows the city, the house and, when you allow it, your diary. Each morning it tells you what matters. All day it gets things done: your social media run, the right people found, a single sentence turned into a confirmed plan. <strong>You stay in command. Nothing moves without your yes.</strong></p>
            <Link href={signedIn ? '/qera/ask' : '/join'} className="qv-prompt" aria-label={signedIn ? 'Ask QÉRA' : 'Ask QÉRA: create a free account to start'}>
              <span className="qv-typed">{typed || ' '}<i aria-hidden="true" /></span>
              <b>Ask QÉRA <span aria-hidden="true">→</span></b>
            </Link>
            <div className="qv-cta">
              {signedIn ? <>
                <Link className="btn" href="/qera">Open your Daily Brief</Link>
                <Link className="btn quiet" href="/qera/ask">Ask QÉRA</Link>
                {!member ? <a className="qv-text" href="#qsx-plans">See the plans</a> : null}
              </> : <>
                <Link className="btn" href="/join">Start free</Link>
                <a className="btn quiet" href="#qsx-plans">See the plans</a>
                <Link className="qv-text" href="/sign-in">Sign in</Link>
              </>}
            </div>
          </div>
          <div className="qv-orbit" aria-hidden="true">
            <span className="qv-ring r1" /><span className="qv-ring r2" />
            <div className="qv-core"><QeraMark size={112} /></div>
            <div className="qv-spin">
              {orbit.map((c, k) => (
                <span key={c.id} className="qv-sat" style={{ ['--a' as string]: `${(360 / orbit.length) * k}deg` }}>
                  <span className="qv-chip">{c.short}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
        {flags.data ? (
          <dl className="qv-facts">
            <div><dt>Capabilities, live today</dt><dd>{caps.length}</dd></div>
            {platforms.length && f('social_studio') ? <div><dt>Social platforms</dt><dd>{platforms.length}</dd></div> : null}
            <div><dt>{markets.length === 1 ? 'City' : 'Cities'}</dt><dd>{Math.max(1, markets.length)}</dd></div>
            <div><dt>Actions without your yes</dt><dd>0</dd></div>
          </dl>
        ) : null}
      </section>

      {/* ---------- What is live ---------- */}
      {caps.length ? (
        <div className="qv-ticker bleed" aria-hidden="true">
          <div className="qv-track">{[...caps, ...caps].map((c, k) => <span key={k}>{c.short}<i>/</i></span>)}</div>
        </div>
      ) : null}

      {/* ---------- Capabilities ---------- */}
      <section id="qv-all" className="qv-sec" aria-labelledby="qv-all-title">
        <header className="qv-sh"><p className="qv-kick">01 <span>·</span> What QÉRA does</p><h2 id="qv-all-title">One intelligence.<br /><em>Every part of your life.</em></h2><p>Each capability shares one memory of you, so each makes the others better, and each works only with your consent.</p></header>
        {flags.status === 'loading' ? <p className="qv-loading">Loading what QÉRA can do…</p> : null}
        <div className="qv-feature">
          {featured.map((c, k) => (
            <article key={c.id} className={`qv-fcard qv-f-${c.id}`}>
              <div className="qv-fcard-t"><span className="qv-n">{String(k + 1).padStart(2, '0')}</span><span className="qv-tag">{c.tag}</span></div>
              <h3>{c.title}</h3>
              <p>{c.text}</p>
              <Visual id={c.id} platforms={platforms} />
            </article>
          ))}
        </div>
        {rest.length ? (
          <ol className="qv-index" start={featured.length + 1}>
            {rest.map((c, k) => (
              <li key={c.id}><span className="qv-n">{String(featured.length + k + 1).padStart(2, '0')}</span><Ic name={c.icon} size={18} /><div><h3>{c.title}</h3><p>{c.text}</p></div><span className="qv-tag">{c.tag}</span></li>
            ))}
          </ol>
        ) : null}
      </section>

      {/* ---------- How it works ---------- */}
      <section className="qv-sec qv-how" aria-labelledby="qv-how-title">
        <header className="qv-sh"><p className="qv-kick">02 <span>·</span> How it works</p><h2 id="qv-how-title">Three steps.<br /><em>Then it simply runs.</em></h2></header>
        <ol>
          <li><b>01</b><h3>{signedIn ? 'Your account is ready' : 'Start free'}</h3><p>QÉRA Essential is free: ask anything about Quintara and receive your Daily Brief.</p></li>
          <li><b>02</b><h3>Connect what you choose</h3><p>Calendar, mail{f('social_studio') ? ', social accounts' : ''}: each only with your consent, disconnected in a tap.</p></li>
          <li><b>03</b><h3>Let QÉRA take it from there</h3><p>With a membership, QÉRA plans, books and follows through, with the Lifestyle Curator behind it.</p></li>
        </ol>
      </section>

      {/* ---------- Principles ---------- */}
      <section className="qv-sec qv-trust" aria-labelledby="qv-trust-title">
        <header className="qv-sh"><p className="qv-kick">03 <span>·</span> Principles</p><h2 id="qv-trust-title">Powerful.<br /><em>Never without your yes.</em></h2></header>
        <div className="qv-rules">
          <div><h3>You approve</h3><p>Nothing is booked, paid, sent or published until you say so.</p></div>
          <div><h3>Private by design</h3><p>Your passwords are never seen; access is encrypted and revocable at any time.</p></div>
          <div><h3>Only what is true</h3><p>Measurements are kept apart from estimates; every city record names its source.</p></div>
          <div><h3>One button to stop</h3><p>An emergency pause stops everything QÉRA is doing for you, at once.</p></div>
        </div>
      </section>

      {member ? null : <QeraSubscriptions signedIn={signedIn} />}
    </div>
  );
}

/** A small, quiet picture of each featured capability. */
function Visual({ id, platforms }: { id: string; platforms: string[] }) {
  if (id === 'brief') return (
    <div className="qv-v qv-brief">
      <div className="h"><b>Good morning, Amara.</b><small>07:00 · Cape Town</small></div>
      <ul><li><time>09:30</time>Board call, briefed<em>In calendar</em></li><li><time>13:00</time>Lunch in the Winelands<em>Confirmed</em></li><li><time>—</time>Flowers for Lindiwe<em className="g">Your decision</em></li></ul>
    </div>
  );
  if (id === 'social') return (
    <div className="qv-v qv-social">
      <div className="cal">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, k) => <span key={k}><small>{d}</small>{k % 3 !== 2 ? <i /> : null}{k % 2 === 0 ? <i /> : null}</span>)}</div>
      {platforms.length ? <p className="plats">{platforms.join('  ·  ')}</p> : null}
    </div>
  );
  if (id === 'people') return (
    <svg className="qv-v qv-people" viewBox="0 0 320 120" role="img" aria-label="People connected through QÉRA">
      {[[50, 30], [160, 16], [270, 34], [90, 100], [230, 102]].map(([x, y], k) => <line key={k} x1="160" y1="62" x2={x} y2={y} />)}
      {[[50, 30], [160, 16], [270, 34], [90, 100], [230, 102]].map(([x, y], k) => <circle key={`c${k}`} cx={x} cy={y} r="9" />)}
      <circle className="you" cx="160" cy="62" r="14" />
    </svg>
  );
  if (id === 'city') return (
    <div className="qv-v qv-city"><span><b>18:00</b>The wind drops on the Atlantic seaboard</span><span><b>20:00</b>A table for four opens in De Waterkant</span><span><b>Fri</b>A new gallery opens in Woodstock · verified</span></div>
  );
  return null;
}

/** The earlier name, kept so nothing that imports it breaks. */
export const QeraVisitor = QeraHome;
