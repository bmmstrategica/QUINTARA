'use client';

import Link from 'next/link';
import { useMarket, usePermission } from '@quintara/app-core';
import { Emblem, Wordmark } from '@/components/logo';

const svg = (d: React.ReactNode) => <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;

/** Quintara's social accounts, as on quintaralifestyle.com, in the same order. */
const SOCIAL: [name: string, href: string, icon: React.ReactNode][] = [
  ['Instagram', 'https://www.instagram.com/quintaraofficial/', svg(<><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r=".9" fill="currentColor" stroke="none" /></>)],
  ['Facebook', 'https://www.facebook.com/profile.php?id=61580712517600', svg(<path d="M14.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8.9v3h2.6V21" />)],
  ['LinkedIn', 'https://www.linkedin.com/company/quintara-official/', svg(<><rect x="3.5" y="3.5" width="17" height="17" rx="2.5" /><path d="M8 10.5V16M8 7.8v.1M11.5 16v-5.5M11.5 13c0-1.5 1-2.6 2.3-2.6s2.2.9 2.2 2.6V16" /></>)],
  ['TikTok', 'https://www.tiktok.com/@quintaraofficial', svg(<path d="M14 3.5v11.2a3.3 3.3 0 1 1-3.3-3.3M14 3.5c.4 2.5 2.1 4.1 4.6 4.3" />)],
];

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
            <ul className="foot-social" aria-label="Quintara on social media">
              {SOCIAL.map(([name, href, icon]) => (
                <li key={name}><a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Quintara on ${name} (opens in a new tab)`} title={name}>{icon}</a></li>
              ))}
            </ul>
          </div>
          <div><h4>Discover</h4><ul><li><Link href="/">Home</Link></li><li><Link href="/experiences">Experiences</Link></li><li><Link href="/search">Search</Link></li><li><Link href="/tv">Quintara TV</Link></li><li><Link href="/partnerships">Partnerships</Link></li></ul></div>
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
