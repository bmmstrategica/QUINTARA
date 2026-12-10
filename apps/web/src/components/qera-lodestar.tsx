'use client';

/**
 * QÉRA as the approved mockup draws it. The symbol (the ring and its orbit, white on deep green), the
 * opening, what QÉRA does, an example conversation, the connections, the story of the symbol and the trust promises.
 * The working conversation itself stays in app/qera/page.tsx; these sections ask it questions through `askQera`.
 */
import { useQeraFeatures } from './qera-features';
import Link from 'next/link';
import { useId } from 'react';
import { CONCIERGE_SPECIALIST, SECTION_DEFAULTS } from '@quintara/domain';
import { QERA_MARK_PATH, QERA_MARK_VIEWBOX } from '@quintara/design-tokens';
import { useSection } from '@/components/section-copy';
import { useResource } from '@quintara/app-core';
import { openQeraMessenger } from './qera-messenger';

/** Sends a question to the conversation on the QÉRA page (if one is open) and brings it into view. */
export function askQera(text?: string) {
  const chat = document.getElementById('qera-chat');
  chat?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (text) window.dispatchEvent(new CustomEvent('qera:ask', { detail: text }));
  else window.setTimeout(() => chat?.querySelector('textarea')?.focus({ preventScroll: true }), 400);
}

/** From another page: opens the QÉRA conversation with the question asked. Visitors are first invited to make a free guest account. */
export function askQeraElsewhere(router: { push: (href: string) => void }, text: string, signedIn: boolean) {
  // Signed in, the question opens QÉRA's messenger box over the page; the full page is the fallback.
  if (signedIn && openQeraMessenger(text.slice(0, 300))) return;
  router.push(signedIn ? `/qera/ask?ask=${encodeURIComponent(text.slice(0, 300))}` : '/join');
}

/** QÉRA's symbol (2026): a ring crossed by a sweeping orbit, white on deep green. */
/**
 * QÉRA's mark: the ring and its orbit. On a deep-green disc by default (the app icon, the chat button, avatars);
 * `bare` draws the mark alone in the current colour.
 */
export function QeraMark({ size = 40, className = '', bare = false }: { size?: number; className?: string; bare?: boolean }) {
  const id = useId().replace(/:/g, '');
  if (bare) return <svg className={`qmark bare ${className}`.trim()} width={size} height={size} viewBox={QERA_MARK_VIEWBOX} aria-hidden="true" focusable="false"><path d={QERA_MARK_PATH} fill="currentColor" /></svg>;
  return (
    <svg className={`qmark ${className}`.trim()} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs><radialGradient id={`${id}b`} cx=".35" cy=".3" r=".95"><stop offset="0" stopColor="#0E4A38" /><stop offset="1" stopColor="#032A20" /></radialGradient></defs>
      <circle cx="32" cy="32" r="32" fill={`url(#${id}b)`} />
      <path d={QERA_MARK_PATH} fill="#fff" transform="translate(12.5 12.5) scale(.39)" />
    </svg>
  );
}

/** The QÉRA lockup: the mark, the name and "Your Chief of Staff" between two rules, as the master artwork. */
export function QeraLogo({ className = '', tagline = true }: { className?: string; tagline?: boolean }) {
  return (
    <span className={`qlogo ${className}`.trim()} role="img" aria-label="QÉRA, Your Chief of Staff">
      <QeraMark bare size={64} className="qlogo-mark" />
      <span className="qlogo-name" aria-hidden="true">QÉRA</span>
      {tagline ? <span className="qlogo-tag" aria-hidden="true"><i />Your Chief of Staff<i /></span> : null}
    </span>
  );
}

const PATHS = {
  spark: <path d="M12 3c.6 5 3 7.4 8 8-5 .6-7.4 3-8 8-.6-5-3-7.4-8-8 5-.6 7.4-3 8-8z" />,
  cal: <><rect x="4" y="5.5" width="16" height="14.5" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  users: <><circle cx="9" cy="9" r="3.2" /><path d="M3.5 19c.9-3 3-4.5 5.5-4.5s4.6 1.5 5.5 4.5" /><circle cx="16.5" cy="9.5" r="2.6" /><path d="M16 14.6c2.2.1 3.8 1.5 4.5 4.4" /></>,
  bag: <><path d="M5 8h14l-1.2 12H6.2z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></>,
  chat: <path d="M4 5.5h16v10.5H9l-5 4z" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  shield: <path d="M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z" />,
  lock: <><rect x="5" y="10.5" width="14" height="9.5" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
  doc: <><path d="M6.5 3.5h7.5l4 4v13h-11.5z" /><path d="M13.5 3.5v4.5h4.5M9.5 12.5h5M9.5 16h5" /></>,
  arrow: <path d="M5 12h13m-5-5 5 5-5 5" />,
  whatsapp: <><path d="M4.5 19.5 5.6 16A7.8 7.8 0 1 1 8.4 18.6z" /><path d="M9.3 8.6c.3 2.9 2.6 5.4 5.9 6.2l1.1-1.4-1.9-1-1 .7c-.9-.4-1.8-1.3-2.3-2.3l.7-1-1-1.9z" /></>,
} as const;
export type LodestarIconName = keyof typeof PATHS;
export function LIcon({ name, size = 20 }: { name: LodestarIconName; size?: number }) {
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{PATHS[name]}</svg>;
}

const DEFAULT_LEDE = 'QÉRA is your Chief of Staff: one private conversation that knows the season’s experiences, our partners, Maison Quintara and what you’ve asked it to remember. It recommends, plans and books, and always asks before acting.';

/** The opening. `actions` are the buttons for who is looking (members, guests, visitors). */
export function LodestarHero({ actions, tries, onTry, note, embedded = false }: { actions: React.ReactNode; tries: string[]; onTry: (q: string) => void; note?: React.ReactNode; embedded?: boolean }) {
  // Staff can rewrite QÉRA's description in the console (Section wording); until they do, the mockup's line is shown.
  const copy = useSection('qera');
  const lede = copy.updatedAt && copy.description !== SECTION_DEFAULTS.qera.description ? copy.description : DEFAULT_LEDE;
  return (
    <section className={`lsx-hero bleed${embedded ? ' lsx-embedded' : ' top-hero'}`} aria-labelledby="qera-title">
      <div className="lsx-stars" aria-hidden="true" />
      <div className="lsx-in">
        <div className="lsx-sym" aria-hidden="true"><span className="halo h1" /><span className="halo h2" /><span className="halo h3" /><QeraMark size={168} /></div>
        <p className="kick">QÉRA</p>
        {embedded ? <h2 id="qera-title" className="lsx-h">Your Chief of Staff,<br />in Quintara.</h2> : <h1 id="qera-title">Your Chief of Staff,<br />in Quintara.</h1>}
        <p className="lede">{lede}</p>
        <div className="row lsx-cta">{actions}</div>
        <div className="lsx-try" role="group" aria-label="Try asking">{tries.map((q) => <button key={q} type="button" onClick={() => onTry(q)}>“{q}”</button>)}</div>
        {note ? <div className="lsx-note">{note}</div> : null}
      </div>
    </section>
  );
}

const CAPABILITIES: [LodestarIconName, string, string, string][] = [
  ['spark', 'Plans', 'Evenings, weekends and trips, laid out as an itinerary you keep.', 'Plan me a weekend'],
  ['cal', 'Books', 'Experiences and partners, with your confirmation every time.', 'Dinner somewhere special tonight'],
  ['users', 'Introduces', 'Members worth meeting, only with both sides’ permission.', 'Who should I meet?'],
  ['bag', 'Shops', 'Gifts and pieces from Maison Quintara, wrapped and delivered.', 'A gift under R 3 000'],
  ['chat', 'Hands over', `To ${CONCIERGE_SPECIALIST.name}, your Curator, when a person is needed.`, 'Something unusual for an anniversary'],
];

export function Capabilities({ onTry }: { onTry: (q: string) => void }) {
  return (
    <section className="band lsx-sec" aria-labelledby="lsx-does">
      <div className="lsx-sh"><p className="kick">What QÉRA does</p><h2 id="lsx-does">One conversation, every part of the house.</h2></div>
      <div className="lsx-caps">
        {CAPABILITIES.map(([icon, title, text, q], n) => (
          <button key={title} type="button" className="lsx-cap" onClick={() => onTry(q)}>
            <span className="num" aria-hidden="true">0{n + 1}</span>
            <span className="cico"><LIcon name={icon} /></span>
            <h3>{title}</h3>
            <p>{text}</p>
            <span className="try">Try “{q}” <LIcon name="arrow" size={16} /></span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function InConversation() {
  return (
    <section className="band lsx-sec" aria-labelledby="lsx-convo">
      <div className="lsx-convo">
        <div>
          <p className="kick">In conversation</p>
          <h2 id="lsx-convo">As easy as messaging someone who knows everyone.</h2>
          <p className="lede">Ask in your own words. QÉRA answers with sources you can open, and every booking, purchase or message waits for your yes.</p>
          <ul className="lsx-ticks">
            <li><LIcon name="check" />Replies in seconds, day or night</li>
            <li><LIcon name="check" />Cites the experiences and partners it suggests</li>
            <li><LIcon name="check" />Hands over to {CONCIERGE_SPECIALIST.name} when a person is better</li>
          </ul>
        </div>
        <figure className="lsx-phone">
          <div className="lp-h" aria-hidden="true"><QeraMark size={34} /><div><b>QÉRA</b><small>online</small></div></div>
          <div className="lp-b" aria-hidden="true">
            <p className="lp me">Dinner for two on Saturday, somewhere with a view.</p>
            <p className="lp in">Saffron House in Bo-Kaap holds a window table for members at 19:30, with a welcome course. Your calendar shows you’re free. Shall I ask them?</p>
            <div className="lp in lp-card"><small>Please confirm</small><b>Ask Saffron House</b><span>Saturday · 19:30 · Two</span><i>Send the request</i></div>
            <p className="lp me">Yes, please.</p>
            <p className="lp in">Done. It’s in your calendar, and I’ll send the confirmation to your WhatsApp.</p>
          </div>
          <figcaption className="vh">An example conversation: a member asks for dinner on Saturday, QÉRA suggests Saffron House and asks before sending the request.</figcaption>
        </figure>
      </div>
    </section>
  );
}

type Perm = [title: string, text: string];
function ConnectionCard({ kind, connected, who, perms, href, action }: { kind: 'cal' | 'wa'; connected: boolean; who: string | null; perms: Perm[]; href: string; action: string }) {
  const isCal = kind === 'cal';
  return (
    <article className={`conn${connected ? ' on' : ''}`} aria-labelledby={`conn-${kind}`}>
      <div className="conn-h">
        <span className={`cico conn-ico ${kind}`}><LIcon name={isCal ? 'cal' : 'whatsapp'} /></span>
        <div><h3 id={`conn-${kind}`}>{isCal ? 'Calendar' : 'WhatsApp'}</h3><p className="small muted">{isCal ? 'Google, Apple iCloud or Microsoft Outlook' : 'Message QÉRA where you already chat'}</p></div>
        <span className={`tag${connected ? ' positive' : ''}`}>{connected ? 'Connected' : 'Not connected'}</span>
      </div>
      {connected && who ? <p className="conn-who">{who}</p> : null}
      <ul className="conn-l">{perms.map(([t, d]) => <li key={t}><LIcon name="check" /><span><b>{t}</b><small>{d}</small></span></li>)}</ul>
      <div className="row"><Link className={`btn small${connected ? ' quiet' : ''}`} href={href}>{action}</Link></div>
    </article>
  );
}

/** Calendar and WhatsApp, as they are for this account. Visitors are asked to sign in first. */
export function Connections({ signedIn, member }: { signedIn: boolean; member: boolean }) {
  const calendar = useResource((api) => (member ? api.getCalendar().catch(() => null) : Promise.resolve(null)), [member]);
  const whatsapp = useResource((api) => (signedIn ? api.getWhatsApp().catch(() => null) : Promise.resolve(null)), [signedIn]);
  void member;
  const cal = calendar.data?.connection ?? null;
  const wa = whatsapp.data ?? null;
  const waLinked = wa?.status === 'linked';
  const { on } = useQeraFeatures();
  const since = (iso: string | null | undefined) => (iso ? ` · since ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : '');
  return (
    <section className="band lsx-sec" id="lsx-conn" aria-labelledby="lsx-conn-title">
      <div className="lsx-sh"><p className="kick">Connections</p><h2 id="lsx-conn-title">Bring QÉRA into your day.</h2><p className="lede">Connect only what you want. You choose what QÉRA may do with each, and you can change it or disconnect at any time.</p></div>
      <div className="lsx-conns">
        <ConnectionCard kind="cal" connected={Boolean(cal)} who={cal ? `${cal.label}${since(cal.connectedAt)}` : null}
          perms={[['See when you’re free', 'Busy and free times only, never event details'], ['Add your Quintara plans', 'Bookings, tickets and itineraries you confirm']]}
          href={signedIn ? '/qera/profile#connections' : '/sign-in'} action={!signedIn ? 'Sign in to connect' : cal ? 'Manage' : 'Connect Google Calendar'} />
        {/* WhatsApp is paused for launch; its card returns when it is switched on in the Admin Console. */}
        {on('whatsapp') ? <ConnectionCard kind="wa" connected={waLinked} who={waLinked && wa?.numberMasked ? `Number ending ${wa.numberMasked.slice(-4)}` : null}
          perms={[['Chat with QÉRA on WhatsApp', 'It still asks before it books, buys or sends'], ['Confirmations and reminders', 'From Quintara’s verified business account']]}
          href={signedIn ? '/qera/whatsapp' : '/sign-in'} action={!signedIn ? 'Sign in to connect' : waLinked ? 'Manage' : 'Connect WhatsApp'} /> : null}
      </div>
      <p className="secure"><LIcon name="shield" /><span>Quintara keeps an access token, never your passwords. Nothing is shared with members or partners, and every change is recorded in your activity below.</span></p>
    </section>
  );
}

export function TheSymbol() {
  return (
    <section className="lsx-anat bleed" aria-labelledby="lsx-symbol">
      <div className="lsx-anat-in">
        <div className="lsx-big"><QeraLogo /></div>
        <div>
          <p className="kick">About the symbol</p>
          <h2 id="lsx-symbol">The Orbit</h2>
          <p className="lede">QÉRA’s symbol is a world and the path around it: your life, and the Chief of Staff who keeps it moving, quietly and always within reach.</p>
          <ol className="lsx-parts">
            <li><span>01</span><div><b>The ring</b><small>Your world, and the house around it. Everything QÉRA suggests comes from within Quintara’s circle of members and partners.</small></div></li>
            <li><span>02</span><div><b>The orbit</b><small>QÉRA at work: planning, booking, introducing and following up, so your day keeps its course.</small></div></li>
            <li><span>03</span><div><b>The Q</b><small>Where the orbit crosses the ring, the Q of Quintara and QÉRA completes the mark.</small></div></li>
          </ol>
        </div>
      </div>
    </section>
  );
}

const TRUST: [LodestarIconName, string, string][] = [
  ['shield', 'Permissions', 'QÉRA can only use what your account can use.'],
  ['check', 'Confirms', 'Every booking, purchase and message waits for your yes.'],
  ['lock', 'Private', 'It never shares members’ details or contact information.'],
  ['doc', 'Recorded', 'Every action is logged where you can see it.'],
];

export function Trust({ children }: { children?: React.ReactNode }) {
  return (
    <section className="band lsx-sec" aria-labelledby="lsx-trust">
      <div className="lsx-sh"><p className="kick">Trust</p><h2 id="lsx-trust">Powerful, and on a short leash.</h2></div>
      <div className="lsx-trust">{TRUST.map(([icon, title, text]) => <div key={title}><LIcon name={icon} /><b>{title}</b><small>{text}</small></div>)}</div>
      {children}
    </section>
  );
}
