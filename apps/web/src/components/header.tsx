'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useLive, usePermission, useResource, useSession } from '@quintara/app-core';
import { openQeraMessenger, QeraMessenger } from './qera-messenger';
import { QeraMark } from './qera-lodestar';
import { CityPicker } from './city-picker';
import { Menu, MenuSheet } from './menu';
import { ThemeToggle } from './theme-toggle';
import { CurrencyPicker } from './currency-picker';
import { Emblem, Wordmark } from '@/components/logo';

const icon = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4" /></>,
  messages: <path d="M4 5.5h16v10.5H9l-5 4z" />,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  user: <><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20.5c1.2-3.8 4-5.5 7.5-5.5s6.3 1.7 7.5 5.5" /></>,
  home: <path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z" />,
  compass: <><circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>,
  users: <><circle cx="9" cy="9" r="3.2" /><path d="M3.5 19c.9-3 3-4.5 5.5-4.5s4.6 1.5 5.5 4.5" /><circle cx="16.5" cy="8" r="2.6" /><path d="M16 13.5c2.3 0 4 1.3 4.8 3.8" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" />,
  image: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5" /></>,
  chart: <path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3" />,
  lock: <><rect x="5" y="10.5" width="14" height="9.5" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
  pin: <><path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
};

export function Icon({ name, size = 20 }: { name: keyof typeof icon; size?: number }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{icon[name]}</svg>;
}

function IconLink({ href, label, name, current, unread = 0, className = '' }: { href: string; label: string; name: keyof typeof icon; current: boolean; unread?: number; className?: string }) {
  // With something unread, a dot on the icon, and the count in its name for screen readers.
  const named = unread ? `${label}, ${unread} unread` : label;
  return (
    <Link className={`icon-link ${className}`} href={href} aria-label={named} title={named} aria-current={current ? 'page' : undefined}>
      <Icon name={name} size={19} />
      {unread ? <span className="dot" aria-hidden="true" /> : null}
    </Link>
  );
}

/**
 * Logo on the left; on the right, "Ask QÉRA or search", the account shortcuts, the city, then the five main headings
 * and the half moon for the dark and light looks. Over a full-bleed photograph the bar is see-through until the page
 * scrolls. On phones: logo, city, account and a menu button, with a tab bar at the foot of the screen.
 */
export function Header() {
  const pathname = usePathname();
  const { session, guest, status } = useSession();
  const isMember = usePermission('directory.view');
  const at = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));
  const [solid, setSolid] = useState(false);
  const [sheet, setSheet] = useState(false);

  // Unread messages and notifications, kept current while the page is visible.
  const unread = useResource(async (api) => {
    if (!isMember) return { messages: 0, notifications: 0 };
    const [conversations, notifications] = await Promise.all([api.listConversations(), api.listNotifications()]);
    return { messages: conversations.filter((c) => c.unread).length, notifications: notifications.filter((n) => !n.readAt).length };
  }, [isMember]);
  useLive(unread.refresh, 30000, isMember);
  // Reading a conversation or the notifications clears its dot on the next page, without the dots flickering.
  const { refresh: refreshUnread } = unread;
  useEffect(() => { if (isMember) refreshUnread(); }, [pathname, isMember, refreshUnread]);

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => { setSheet(false); }, [pathname]);
  useEffect(() => {
    if (!sheet) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setSheet(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);

  const account = Boolean(session || guest);
  const visitor = status === 'ready' && !account;
  // Members and guests land on the overview: the member card and profile for members, the guest account for guests.
  const you = isMember || guest ? '/account' : '/sign-in';
  const inYou = ['/account', '/profile', '/bookings', '/notifications'].some((h) => at(h));

  return (
    <>
      <header className={`bar${solid ? ' solid' : ''}`}>
        <Link className="brand" href="/" aria-label="Quintara home"><Emblem /><Wordmark /></Link>
        <Link className="askpill" href={account ? '/qera' : '/search'} aria-label={account ? 'Ask QÉRA or search ⌘K' : 'Search Quintara'}
          onClick={(event) => { if (account && pathname !== '/qera' && openQeraMessenger()) event.preventDefault(); }}>
          <span className="orb" aria-hidden="true" /><span>{account ? 'Ask QÉRA or search' : 'Search Quintara'}</span>{account ? <kbd aria-hidden="true">⌘K</kbd> : null}
        </Link>
        <div className="bar-tools">
          {isMember ? <><IconLink className="hide-phone" href="/messages" label="Messages" name="messages" current={at('/messages')} unread={unread.data?.messages} /><IconLink href="/notifications" label="Notifications" name="bell" current={at('/notifications')} unread={unread.data?.notifications} /><IconLink className="hide-phone" href="/profile" label="Your profile" name="user" current={at('/profile')} /></> : null}
          {!isMember && guest ? <IconLink className="hide-phone" href="/account" label="Your account" name="user" current={at('/account')} /> : null}
          {visitor ? <><Link className="btn quiet small" href="/sign-in">Sign in</Link><Link className="btn small" href="/apply">Apply</Link></> : null}
          <CityPicker />
          <button type="button" className="icon-link menu-open" aria-label="Menu" aria-expanded={sheet} onClick={() => setSheet(true)}><Icon name="menu" /></button>
        </div>
        <Menu />
        <CurrencyPicker className="hide-phone" />
        <ThemeToggle />
      </header>
      {sheet ? (
        <div className="menu-sheet" data-open="true" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="menu-sheet-head">
            <Emblem label="Quintara" />
            <button type="button" className="icon-link" aria-label="Close the menu" autoFocus onClick={() => setSheet(false)}><Icon name="close" /></button>
          </div>
          <MenuSheet onClose={() => setSheet(false)}>
            <div className="menu-sheet-foot">
              {visitor ? <div className="row"><Link className="btn small" href="/apply">Apply</Link><Link className="btn quiet small" href="/sign-in">Sign in</Link></div> : <Link className="btn quiet small" href={you}>{isMember ? 'Your profile' : 'Your account'}</Link>}
              <div className="row"><CurrencyPicker /><ThemeToggle /></div>
            </div>
          </MenuSheet>
        </div>
      ) : null}
      <nav className="tabbar" aria-label="Quick links">
        <Link href="/" aria-current={at('/') ? 'page' : undefined}><Icon name="home" size={22} />Home</Link>
        <Link href="/explore" aria-current={at('/explore') ? 'page' : undefined}><Icon name="compass" size={22} />Explore</Link>
        <Link className="orbtab" href={account ? '/qera' : '/join'} aria-current={at('/qera') ? 'page' : undefined}
          onClick={(event) => { if (account && pathname !== '/qera' && openQeraMessenger()) event.preventDefault(); }}><span className="qtab" aria-hidden="true"><QeraMark size={46} /></span><span className="qtab-label">QÉRA</span></Link>
        <Link href={isMember ? '/members' : '/membership'} aria-current={at('/members') || at('/membership') || at('/apply') ? 'page' : undefined}><Icon name="users" size={22} />Club</Link>
        <Link href={you} aria-current={(account ? inYou : at(you)) ? 'page' : undefined}><Icon name="user" size={22} />You</Link>
      </nav>
      <QeraMessenger />
    </>
  );
}
