'use client';

/**
 * QÉRA's home page, the same for everyone (visitors without an account, guests and members): Discover → QÉRA, and
 * /qera for anyone not signed in. Immersive and modern: an
 * orbital opening with QÉRA's capabilities circling its mark and a live prompt, a ticker, a bento of every capability
 * (each with a small working picture of itself), how it works, the principles it keeps, then the subscriptions and
 * memberships with their prices.
 *
 * Motion is CSS only and stops for people who ask their system for reduced motion.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePermission, useSession } from '@quintara/app-core';
import { Ic } from './cos';
import { QeraMark } from './qera-lodestar';
import { QeraSubscriptions } from './qera-showcase';

const PROMPTS = [
  'Plan a weekend in the Winelands for two',
  'Schedule three LinkedIn posts a week for the next month',
  'Who should I meet at Friday’s evening?',
  'Watch for a table at the Pot Luck Club on Saturday',
  'Create a mood board for my garden wedding',
  'What changed in the city since this morning?',
  'Remind me to renew my passport in March',
];

const ORBIT: [string, string][] = [
  ['Daily Brief', 'today'], ['Social Studio', 'social'], ['Find My People', 'users'], ['City Intelligence', 'city'],
  ['Radar', 'radar'], ['Lens', 'lens'], ['Life Manager', 'life'], ['Correspondence', 'mail'],
];

const TICKER = ['Daily Brief', 'Social Studio', 'Find My People', 'City Intelligence', 'Radar & Autopilot', 'Plans that become bookings', 'Correspondence', 'Google Calendar', 'Life Manager', 'Lens', 'Resolve', 'Mood boards from Pinterest', 'Voice', 'WhatsApp', 'Maison Quintara', 'Introductions'];

type IcName = Parameters<typeof Ic>[0]['name'];

export function QeraHome() {
  const { session, guest, status } = useSession();
  const signedIn = status === 'ready' && Boolean(session || guest);
  const member = usePermission('directory.view');
  const inShell = signedIn; // Signed in, the page sits inside QÉRA's own frame (the rail beside it).
  const [i, setI] = useState(0);
  const [typed, setTyped] = useState('');
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const full = PROMPTS[i % PROMPTS.length]!;
    if (reduce) { setTyped(full); const t = setTimeout(() => setI((n) => n + 1), 3200); return () => clearTimeout(t); }
    if (typed.length < full.length) { const t = setTimeout(() => setTyped(full.slice(0, typed.length + 1)), 34); return () => clearTimeout(t); }
    const t = setTimeout(() => { setTyped(''); setI((n) => n + 1); }, 2200);
    return () => clearTimeout(t);
  }, [typed, i]);

  return (
    <div className={`qv${inShell ? ' qv-shell' : ''}`}>
      {/* ---------- The opening ---------- */}
      <section className={`qv-hero${inShell ? '' : ' bleed top-hero'}`} aria-labelledby="qv-title">
        <div className="qv-grid-bg" aria-hidden="true" />
        <div className="qv-hero-in">
          <div className="qv-copy">
            <p className="qv-kick"><span className="qv-dot" />QÉRA · The Quintara Intelligence</p>
            <h1 id="qv-title">Not an assistant.<br /><em>A Chief of Staff.</em></h1>
            <p className="qv-lede">One private intelligence that knows the city, the house and, with your permission, your diary. It briefs you every morning, runs your social media, finds the people worth meeting, and turns a sentence into a confirmed plan. Never without your yes.</p>
            <Link href={signedIn ? '/qera/ask' : '/join'} className="qv-prompt" aria-label={signedIn ? 'Ask QÉRA' : 'Ask QÉRA: create a free account to start'}>
              <Ic name="chat" size={18} />
              <span className="qv-typed">{typed}<i aria-hidden="true" /></span>
              <b>Ask <span aria-hidden="true">→</span></b>
            </Link>
            <div className="qv-cta">
              {signedIn ? <>
                <Link className="btn lsx-gold" href="/qera">Open your Daily Brief</Link>
                <Link className="btn quiet qv-ghost" href="/qera/ask">Ask QÉRA</Link>
                {!member ? <a className="qv-signin" href="#qsx-plans">See the plans</a> : null}
              </> : <>
                <Link className="btn lsx-gold" href="/join">Create a free account</Link>
                <a className="btn quiet qv-ghost" href="#qsx-plans">See the plans</a>
                <Link className="qv-signin" href="/sign-in">Sign in</Link>
              </>}
            </div>
            <dl className="qv-facts">
              <div><dt>Capabilities</dt><dd>14</dd></div>
              <div><dt>Social platforms</dt><dd>7</dd></div>
              <div><dt>Cities</dt><dd>3</dd></div>
              <div><dt>Actions without your yes</dt><dd>0</dd></div>
            </dl>
          </div>
          <div className="qv-orbit" aria-hidden="true">
            <span className="qv-ring r1" /><span className="qv-ring r2" /><span className="qv-ring r3" />
            <div className="qv-core"><span className="qv-glow" /><QeraMark size={150} /></div>
            <div className="qv-spin">
              {ORBIT.map(([label, icon], k) => (
                <span key={label} className="qv-sat" style={{ ['--a' as string]: `${(360 / ORBIT.length) * k}deg` }}>
                  <span className="qv-chip"><Ic name={icon as IcName} size={14} />{label}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
        <a className="qv-scroll" href="#qv-all" aria-label="See everything QÉRA does"><span /></a>
      </section>

      {/* ---------- The ticker ---------- */}
      <div className="qv-ticker bleed" aria-hidden="true">
        <div className="qv-track">{[...TICKER, ...TICKER].map((t, k) => <span key={k}>{t}<i>✦</i></span>)}</div>
      </div>

      {/* ---------- Every capability ---------- */}
      <section id="qv-all" className="qv-sec" aria-labelledby="qv-all-title">
        <header className="qv-sh"><p className="qv-kick">01 · Capabilities</p><h2 id="qv-all-title">One intelligence.<br /><em>Every part of your life.</em></h2><p>Fourteen capabilities that share one memory of you, so each makes the others better. Each works only with your consent.</p></header>
        <div className="qv-bento">
          <Card n="01" icon="today" title="The Daily Brief" span="w7" tag="Every morning" text="Your day in order before it starts: meetings already briefed, decisions waiting for you, mail that matters, and the evening worth keeping. As a page, a voice note or a branded PDF.">
            <div className="qv-ui qv-brief">
              <div className="h"><b>Good morning, Amara.</b><small>Wed · Cape Town · 07:00</small></div>
              <div className="figs"><span><b>01</b>decision</span><span><b>02</b>meetings</span><span><b>03</b>in hand</span></div>
              <ul><li><time>09:30</time>Board call, briefed<em>In calendar</em></li><li><time>13:00</time>Lunch in the Winelands<em>Confirmed</em></li><li><time>—</time>Flowers for Lindiwe<em className="g">Your decision</em></li></ul>
            </div>
          </Card>
          <Card n="02" icon="social" title="Social Studio" span="w5" tag="Content management" text="Your content, planned and published: QÉRA writes in your brand’s voice, adapts it for each platform, schedules it and publishes only what you approve.">
            <div className="qv-ui qv-social">
              <div className="cal">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, k) => <span key={k}><small>{d}</small>{[0, 1, 2].filter((x) => (k + x) % 3 !== 1).map((x) => <i key={x} className={`p${(k + x) % 7}`} />)}</span>)}</div>
              <div className="plats">{['Instagram', 'LinkedIn', 'TikTok', 'YouTube', 'X', 'Facebook', 'Pinterest'].map((p, k) => <span key={p} className={`p${k}`}>{p}</span>)}</div>
            </div>
          </Card>
          <Card n="03" icon="users" title="Find My People" span="w5" tag="Introductions" text="Founders, investors and creatives worth knowing, chosen against what you are building. Introductions happen only when both sides agree; contact details stay private.">
            <svg className="qv-ui qv-people" viewBox="0 0 320 150" role="img" aria-label="People connected through QÉRA">
              {[[60, 40], [160, 30], [260, 50], [90, 115], [220, 120]].map(([x, y], k) => <line key={`l${k}`} x1="160" y1="80" x2={x} y2={y} />)}
              {[[60, 40, 'TM'], [160, 30, 'DF'], [260, 50, 'AP'], [90, 115, 'SN'], [220, 120, 'LK']].map(([x, y, t]) => <g key={t as string}><circle cx={x as number} cy={y as number} r="17" /><text x={x as number} y={(y as number) + 4}>{t}</text></g>)}
              <circle className="you" cx="160" cy="80" r="21" /><text className="you" x="160" y="84">You</text>
            </svg>
          </Card>
          <Card n="04" icon="city" title="City Intelligence" span="w7" tag="Live, verified" text="A living picture of Cape Town, Johannesburg and Durban: what is open, what changed, what is worth it tonight. Every record verified, every source named, refreshed through the day.">
            <div className="qv-ui qv-city">
              <div className="map">{[[18, 30], [42, 58], [63, 26], [77, 64], [30, 74], [55, 45]].map(([x, y], k) => <i key={k} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${k * 0.4}s` }} />)}</div>
              <div className="feed"><span><b>18:00</b>Wind drops on the Atlantic seaboard</span><span><b>20:00</b>A table for four opens, De Waterkant</span><span><b>Fri</b>New gallery opening, Woodstock · verified</span></div>
            </div>
          </Card>
          <Card n="05" icon="radar" title="Radar & Autopilot" span="w4" tag="Watching for you" text="The sold-out ticket, the impossible reservation, the price you want: QÉRA watches and tells you the moment it appears.">
            <div className="qv-ui qv-radar"><span className="sweep" /><i style={{ left: '62%', top: '30%' }} /><i style={{ left: '28%', top: '62%' }} /></div>
          </Card>
          <Card n="06" icon="mail" title="Correspondence & calendar" span="w4" tag="Gmail · Google Calendar" text="Urgent mail surfaced, replies drafted for you to send, and every promise you made kept on time.">
            <div className="qv-ui qv-inbox"><span><em className="u">Urgent</em>Term sheet, revised</span><span><em className="r">Reply</em>Dinner on the 14th?</span><span><em className="p">Promise</em>Send the deck by Friday</span></div>
          </Card>
          <Card n="07" icon="life" title="Life Manager" span="w4" tag="Never miss a date" text="Renewals, birthdays, documents and deadlines in one place, each with a reminder before it matters.">
            <div className="qv-ui qv-life"><span><b>Mar 02</b>Passport renewal</span><span><b>Apr 14</b>Thandi’s birthday</span><span className="done"><b>Done</b>Car licence</span></div>
          </Card>
          <Card n="08" icon="plan" title="Plans that become bookings" span="w6" tag="From a sentence" text="“A weekend in the Winelands for two.” QÉRA lays out the itinerary, checks availability with the house’s partners and books it all, once you say yes.">
            <div className="qv-ui qv-plan">{[['Fri 16:00', 'Drive to Franschhoek'], ['Fri 19:30', 'Chef’s table, confirmed'], ['Sat 10:00', 'Cellar tour for two'], ['Sun 12:00', 'Long lunch, then home']].map(([t, d]) => <span key={t}><b>{t}</b>{d}</span>)}</div>
          </Card>
          <Card n="09" icon="lens" title="Lens" span="w3" tag="Point and ask" text="Photograph a menu, a label or a landmark; QÉRA reads it and answers.">
            <div className="qv-ui qv-lens"><span className="vf" /><small>Menu · 3 pairings found</small></div>
          </Card>
          <Card n="10" icon="resolve" title="Resolve" span="w3" tag="Handled" text="A refund, a lost booking, a problem with a supplier: QÉRA takes it to the end and reports back.">
            <div className="qv-ui qv-resolve"><span>Opened</span><span>With partner</span><span className="ok">Resolved</span></div>
          </Card>
          <Card n="11" icon="board" title="Mood boards from Pinterest" span="w6" tag="For your events" text="Connect your Pinterest and ask for a mood board: QÉRA reads the ideas you have saved and builds a palette, themes and styling directions for the occasion.">
            <div className="qv-ui qv-mood">{['#C9A86A', '#E8DCC4', '#5B7F6B', '#2B3A33', '#B86B4B', '#F4F0E6'].map((c) => <i key={c} style={{ background: c }} />)}<small>Garden wedding · late summer · candlelit</small></div>
          </Card>
          <Card n="12" icon="mic" title="Voice & WhatsApp" span="w6" tag="Wherever you are" text="Speak to QÉRA in the app, or message it on WhatsApp: plan, ask and approve without opening anything.">
            <div className="qv-ui qv-voice">{Array.from({ length: 28 }, (_, k) => <i key={k} style={{ animationDelay: `${(k % 7) * 0.12}s`, height: `${20 + ((k * 37) % 60)}%` }} />)}</div>
          </Card>
          <Card n="13" icon="gift" title="Maison Quintara" span="w6" tag="Gifts and pieces" text="Gifts chosen against the person and the occasion, from makers the house knows by name, wrapped and delivered." />
          <Card n="14" icon="shield" title="Introductions to the Curator" span="w6" tag="A person, when needed" text="When something needs a human touch, QÉRA hands it to your Lifestyle Curator with everything already explained." />
        </div>
      </section>

      {/* ---------- How it works ---------- */}
      <section className="qv-sec qv-how" aria-labelledby="qv-how-title">
        <header className="qv-sh"><p className="qv-kick">02 · How it works</p><h2 id="qv-how-title">Three steps.<br /><em>Then it simply runs.</em></h2></header>
        <ol>
          <li><b>01</b><h3>{signedIn ? 'Your account is ready' : 'Create a free account'}</h3><p>QÉRA Essential is free: ask anything about Quintara and receive your Daily Brief.</p></li>
          <li><b>02</b><h3>Connect what you choose</h3><p>Calendar, mail, social accounts, Pinterest: each one only with your consent, disconnected in a tap.</p></li>
          <li><b>03</b><h3>Let QÉRA take it from there</h3><p>With a membership, QÉRA plans, books, publishes and follows through, with the Lifestyle Curator behind it.</p></li>
        </ol>
      </section>

      {/* ---------- Principles ---------- */}
      <section className="qv-sec qv-trust bleed" aria-labelledby="qv-trust-title">
        <div className="qv-trust-in">
          <header className="qv-sh"><p className="qv-kick">03 · Principles</p><h2 id="qv-trust-title">Powerful.<br /><em>And never without your yes.</em></h2></header>
          <div className="qv-rules">
            <div><Ic name="check" size={20} /><h3>You approve</h3><p>Nothing is booked, paid, sent or published until you say so.</p></div>
            <div><Ic name="shield" size={20} /><h3>Private by design</h3><p>Your passwords are never seen; access is encrypted and can be revoked at any time.</p></div>
            <div><Ic name="confirmed" size={20} /><h3>Only what is true</h3><p>Measured figures are kept apart from estimates; every city record names its source.</p></div>
            <div><Ic name="pause" size={20} /><h3>One button to stop</h3><p>An emergency pause stops everything QÉRA is doing for you, at once.</p></div>
          </div>
        </div>
      </section>

      {/* ---------- Subscriptions and memberships ---------- */}
      {member ? null : <QeraSubscriptions signedIn={signedIn} />}
    </div>
  );
}

function Card({ n, icon, title, text, span, tag, children }: { n: string; icon: string; title: string; text: string; span: string; tag: string; children?: React.ReactNode }) {
  return (
    <article className={`qv-card ${span}`}>
      <div className="qv-card-h"><span className="qv-n">{n}</span><span className="qv-tag">{tag}</span></div>
      <h3><Ic name={icon as IcName} size={20} />{title}</h3>
      <p>{text}</p>
      {children}
    </article>
  );
}

/** The earlier name, kept so nothing that imports it breaks. */
export const QeraVisitor = QeraHome;
