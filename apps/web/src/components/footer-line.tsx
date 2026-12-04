'use client';

import Link from 'next/link';
import { useMarket, usePermission } from '@quintara/app-core';
import { Emblem, Wordmark } from '@/components/logo';

/** The foot of every page: the house in a line, the main pages by heading, and the legal line. */
export function Footer() {
  const { market, markets } = useMarket();
  const isMember = usePermission('directory.view');
  const cities = markets.map((m) => m.name);
  const where = cities.length > 1 ? `${cities.slice(0, -1).join(', ')} and ${cities[cities.length - 1]}` : market?.name;
  return (
    <footer className="foot">
      <div className="foot-inner">
        <div className="cols">
          <div>
            <div className="lockup"><Emblem /><Wordmark label="Quintara" /></div>
            <p>A private membership for founders, investors, creatives and executives{where ? `, in ${where}` : ''}.</p>
          </div>
          <div><h4>Discover</h4><ul><li><Link href="/">Home</Link></li><li><Link href="/experiences">Experiences</Link></li><li><Link href="/search">Search</Link></li><li><Link href="/tv">Quintara TV</Link></li></ul></div>
          <div><h4>The Club</h4><ul>{isMember ? <><li><Link href="/members">Members</Link></li><li><Link href="/business">Business</Link></li><li><Link href="/messages">Messages</Link></li></> : <><li><Link href="/membership">Membership</Link></li><li><Link href="/apply">Apply for membership</Link></li><li><Link href="/join">Guest account</Link></li><li><Link href="/sign-in">Sign in</Link></li></>}</ul></div>
          <div><h4>Lifestyle</h4><ul><li><Link href="/lifestyle">Partners and services</Link></li><li><Link href="/lifestyle#curator">Lifestyle Curator</Link></li>{isMember ? <li><Link href="/concierge">Concierge</Link></li> : null}<li><Link href="/boutique">Maison Quintara</Link></li></ul></div>
        </div>
        <div className="legal"><span>© {new Date().getFullYear()} Quintara. Personal information is processed under POPIA.</span><FooterLine /></div>
      </div>
    </footer>
  );
}

export function FooterLine() {
  const { market } = useMarket();
  return <span>A private membership.{market ? ` ${market.name}.` : ''}</span>;
}
