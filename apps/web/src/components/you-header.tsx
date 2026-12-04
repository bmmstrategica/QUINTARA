'use client';

import Link from 'next/link';
import { useResource, useSession } from '@quintara/app-core';
import { Emblem, Wordmark } from '@/components/logo';

type YouTab = 'overview' | 'bookings' | 'orders' | 'saved' | 'notifications' | 'privacy' | 'settings';

/** The account area ("You"), as the mockup: the tier and name, then its parts as tabs. Guests see the parts open to them. */
export function YouHeader({ active }: { active: YouTab }) {
  const { session, guest } = useSession();
  const unread = useResource((api) => (session ? api.listNotifications().then((list) => list.filter((n) => !n.readAt).length) : Promise.resolve(0)), [Boolean(session)]);
  const tabs: [YouTab, string, string][] = session
    ? [['overview', 'Overview', '/account'], ['bookings', 'Bookings', '/bookings'], ['orders', 'Orders', '/boutique#orders'], ['saved', 'Saved', '/boutique?saved=1#shop'], ['notifications', 'Notifications', '/notifications'], ['privacy', 'Privacy and QÉRA', '/qera/memory'], ['settings', 'Settings', '/profile']]
    : [['overview', 'Overview', '/account'], ['bookings', 'Bookings', '/bookings'], ['orders', 'Orders', '/boutique#orders']];
  return (
    <div className="you-head">
      <p className="kick">{session ? session.tierName : guest ? 'Guest' : 'Your account'}</p>
      <h1>{session?.fullName ?? (guest ? 'Your account' : 'Your account')}</h1>
      <nav className="chips-row you-tabs" aria-label="Your account">
        {tabs.map(([key, label, href]) => (
          <Link key={key} className={`filter${active === key ? ' on' : ''}`} href={href} aria-current={active === key ? 'page' : undefined}>
            {label}{key === 'notifications' && unread.data ? <span className="count">{unread.data}</span> : null}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** The member card: the house mark, the tier, the name and number. */
export function MemberCard() {
  const { session } = useSession();
  if (!session) return null;
  return (
    <div className="card mcard" role="img" aria-label={`Quintara member card, ${session.fullName}, ${session.tierName}`}>
      <div className="row" style={{ justifyContent: 'space-between' }}><span className="mc-logo"><Emblem className="mc-emblem" /><Wordmark className="card-wordmark" /></span><span className="mc-tier">{session.tierName}</span></div>
      <div>
        <h2>{session.fullName}</h2>
        <div className="small">{session.memberNumber} · Member since {new Date(session.memberSince).toLocaleDateString('en-ZA', { year: 'numeric' })}</div>
      </div>
      <span className="mc-watermark" aria-hidden="true"><Emblem /></span>
    </div>
  );
}
