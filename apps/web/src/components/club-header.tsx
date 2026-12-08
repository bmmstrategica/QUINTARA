'use client';

import Link from 'next/link';
import { usePermission, useSession } from '@quintara/app-core';
import { Icon } from '@/components/header';
import { Scene } from '@/components/scene';
import { useExecutiveAccess } from '@/components/menu';

const TABS = [['members', 'Members', '/members'], ['membership', 'Membership', '/membership'], ['meet', 'People to meet', '/members?view=meet'], ['business', 'Business', '/business'], ['messages', 'Messages', '/messages']] as const;

export type ClubTab = (typeof TABS)[number][0] | 'executive';

/** The Club's header, as the mockup: the lounge, the heading, then the four parts of the Club as tabs. */
export function ClubHeader({ active, children }: { active: ClubTab; children?: React.ReactNode }) {
  const executive = useExecutiveAccess();
  return (
    <>
      <section className="cine short bleed top-hero" aria-labelledby="club-title">
        <Scene name="lounge" sizes="100vw" eager />
        <div className="zone-inner">
          <p className="kick">The Club</p>
          <h1 id="club-title">A house of remarkable people.</h1>
          {children}
        </div>
      </section>
      <nav className="chips-row club-tabs" aria-label="The Club">
        {TABS.map(([key, label, href]) => <Link key={key} className={`filter${active === key ? ' on' : ''}`} href={href} aria-current={active === key ? 'page' : undefined}>{label}</Link>)}
        {executive.member ? <Link className={`filter exec-tab${active === 'executive' ? ' on' : ''}`} href="/executive" aria-current={active === 'executive' ? 'page' : undefined}><Icon name="lock" size={13} /> Executive{executive.unread ? <span className="exec-dot" aria-label={`${executive.unread} new`}>{executive.unread}</span> : null}</Link> : null}
      </nav>
    </>
  );
}

const LOCK: Record<ClubTab, [string, string]> = {
  membership: ['Choose your membership', 'Plus, Passport, Private Residency and Quintara Private.'],
  members: ['The Club is for members', 'Browse the directory, request introductions, follow Business opportunities and message members once your membership is approved.'],
  meet: ['The Club is for members', 'QÉRA suggests people worth meeting once your membership is approved, with the reasons in plain words.'],
  business: ['Business is for members', 'Opportunities from Quintara and from members, introductions on request, and a relationship manager once your membership is approved.'],
  messages: ['Messages are for members', 'Members write to the people they are connected with. Contact details stay private until a member chooses to share them.'],
  executive: ['The Club is for members', 'Browse the directory, request introductions, follow Business opportunities and message members once your membership is approved.'],
};

/**
 * For visitors and guests, as the mockup: the Club's header, a card inviting them to apply and, beside it, the shape
 * of the directory blurred. The blurred cards are placeholders, not members: nothing about a member reaches a visitor.
 */
export function ClubLock({ active }: { active: ClubTab }) {
  const { session, guest } = useSession();
  const [title, text] = LOCK[active];
  return (
    <>
      <ClubHeader active={active} />
      <div className="club-lock">
        <div className="lockcard">
          <p className="kick"><Icon name="lock" size={15} /> Members</p>
          <h2>{title}</h2>
          <p className="lede">{text}</p>
          <div className="row"><Link className="btn" href="/membership#choose">Choose your membership</Link>{session || guest ? null : <Link className="btn quiet" href="/sign-in">Sign in</Link>}</div>
        </div>
        <div className="pgrid lock-blur" aria-hidden="true">
          {[0, 1, 2, 3].map((n) => <div className="pcard" key={n}><div className={`portrait tone-${n + 1}`} /><div className="ghost-line" /><div className="ghost-line short" /></div>)}
        </div>
      </div>
    </>
  );
}

/** True when the viewer may use the Club; visitors and guests see `ClubLock` instead. */
export function useClubAccess() {
  const { status } = useSession();
  const member = usePermission('directory.view');
  return { ready: status !== 'loading', member };
}
