'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { usePermission, useSession } from '@quintara/app-core';
import { openQeraMessenger } from '@/components/qera-messenger';

const Svg = ({ children }: { children: ReactNode }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);
const icons = {
  experiences: <Svg><rect x="3.5" y="5" width="17" height="15" rx="1.5" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /><path d="m12 12.3.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z" /></Svg>,
  partners: <Svg><path d="M3 12.5 7 8.5l3 1.5 2.5-2 4.5 1 4 3.5" /><path d="m7 8.5-4 4 5 5 1.5-1.5M21 12.5l-6 5.5-1.5-1.5M10 15l2 2M12 13l2.5 2.5" /></Svg>,
  services: <Svg><path d="M4 17h16M6 17a6 6 0 0 1 12 0" /><path d="M12 8.5V7M10.5 7h3M3 20h18" /></Svg>,
  maison: <Svg><path d="M5.5 8h13l-1 12.5h-11z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></Svg>,
  tv: <Svg><rect x="3" y="5.5" width="18" height="12.5" rx="1.5" /><path d="M8.5 21h7M10.5 9.2v5.6l4.6-2.8z" /></Svg>,
  membership: <Svg><rect x="3" y="6" width="18" height="12.5" rx="2" /><path d="M3 10h18" /><circle cx="8" cy="14.5" r="1.6" /><path d="M12 14.5h5" /></Svg>,
  qera: <Svg><path d="M12 3.5l1.9 6.6 6.6 1.9-6.6 1.9L12 20.5l-1.9-6.6L3.5 12l6.6-1.9z" /></Svg>,
};

/**
 * Explore, the phone's second tab, as the mockup's phone menu draws it: a grid of tiles, one for each part of the house
 * (Membership, Experiences, Partners, Services, Maison, Quintara TV and QÉRA). A tile someone cannot use yet leads to the way in, never to
 * private pages.
 */
export default function ExplorePage() {
  const { session, guest } = useSession();
  const isMember = usePermission('directory.view');
  const account = Boolean(session || guest);
  const tiles: { key: keyof typeof icons; label: string; note: string; href: string; locked?: boolean; qera?: boolean }[] = [
    { key: 'membership', label: 'Membership', note: isMember ? 'Your card, benefits and credits' : 'Plus, Passport, Residency and Private', href: isMember ? '/membership/mine' : '/membership' },
    { key: 'experiences', label: 'Experiences', note: 'Signature evenings, retreats and journeys', href: '/experiences' },
    { key: 'partners', label: 'Partners', note: isMember ? 'Privileges at the places we trust' : 'Privileges for members', href: isMember ? '/lifestyle?show=partner' : '/membership#choose', locked: !isMember },
    { key: 'services', label: 'Services', note: 'Chefs, drivers, stylists and more', href: '/lifestyle?show=service' },
    { key: 'maison', label: 'Maison', note: 'Maison Quintara, the house’s boutique', href: '/boutique' },
    { key: 'tv', label: 'Quintara TV', note: 'Films from inside the club', href: '/tv' },
    { key: 'qera', label: 'QÉRA - Your Chief of Staff', note: account ? 'Ask anything, any hour' : 'Free with a guest account', href: account ? '/qera' : '/join', qera: account },
  ];
  return (
    <div className="explore-page">
      <p className="kick">Explore</p>
      <h1>The house, in one place.</h1>
      <p className="lede">{isMember ? 'Everything in your membership.' : 'Open to guests. Membership opens the rest.'}</p>
      <nav className="explore-grid" aria-label="Explore Quintara">
        {tiles.map((t) => (
          <Link key={t.key} className="explore-tile" href={t.href}
            onClick={t.qera ? (event) => { if (openQeraMessenger()) event.preventDefault(); } : undefined}>
            <span className="explore-ic">{icons[t.key]}</span>
            <b>{t.label}{t.locked ? <span className="vh"> (for members)</span> : null}</b>
            <small>{t.note}</small>
          </Link>
        ))}
      </nav>
    </div>
  );
}
