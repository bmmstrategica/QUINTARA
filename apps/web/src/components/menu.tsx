'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { usePermission, useResource, useSession } from '@quintara/app-core';
import { DIVISION_SCENE } from '@quintara/design-tokens';
import { Scene as ScenePhoto } from './scene';
import type { Scene } from '@quintara/design-tokens';

/**
 * The web app's main menu: five headings at the top right, after the location icon.
 * Each heading opens a panel with its sub-headings (pages) and, below them, shortcuts to the filters on those
 * pages (experiences by type, members by type, and so on), beside a photograph of that part of the house. On phones
 * the same headings open from the menu sheet. Each page shows its own filters as a row of chips.
 *
 * Access mirrors the pages: 'all' is open to visitors, 'account' needs a member or guest account,
 * 'member' needs membership. A filter someone cannot use shows a lock and leads to sign-up,
 * never to the page, so nothing private is shown by the menu.
 */
type Access = 'all' | 'account' | 'member';
type Item = { label: string; path: string; query?: Record<string, string>; hash?: string; access?: Access };
/** A set of filters on one page, shown in the heading's panel as shortcuts. The page shows the same filters itself. */
type FilterSet = { title: string; items: Item[] };
export type Group = { title: string; summary: string; items: Item[]; filters: FilterSet[]; owns: string[] };

function groups(experienceTypes: string[], productTypes: string[], executive = false): Group[] {
  return [
    {
      title: 'Discover', summary: 'Experiences, QÉRA and everything new',
      items: [{ label: 'Home', path: '/' }, { label: 'Experiences', path: '/experiences' }, { label: 'QÉRA', path: '/qera', access: 'account' }, { label: 'Search', path: '/search' }],
      filters: experienceTypes.length ? [{ title: 'Experiences by type', items: experienceTypes.map((t) => ({ label: t, path: '/experiences', query: { category: t } })) }] : [],
      owns: ['/experiences', '/qera', '/search'],
    },
    {
      title: 'The Club', summary: 'Members, introductions and Business',
      items: [
        { label: 'Members', path: '/members', access: 'member' },
        { label: 'Membership', path: '/membership' },
        { label: 'People to meet', path: '/members', query: { view: 'meet' }, access: 'member' },
        { label: 'Messages', path: '/messages', access: 'member' },
        { label: 'Business', path: '/business', access: 'member' },
        // Only for those the Super Administrator has added; nobody else is told it exists.
        ...(executive ? [{ label: 'Executive Group', path: '/executive', access: 'account' as const }] : []),
        { label: 'Notifications', path: '/notifications', access: 'member' },
        { label: 'Your profile', path: '/profile', access: 'member' },
      ],
      filters: [],
      owns: ['/members', '/messages', '/business', '/executive', '/notifications', '/profile', '/account', '/apply', '/membership'],
    },
    {
      title: 'Lifestyle', summary: 'Partners, services and your Curator',
      items: [
        { label: 'Partners and services', path: '/lifestyle' },
        { label: 'Lifestyle Curator', path: '/lifestyle', hash: 'curator' },
        { label: 'Your codes', path: '/lifestyle', hash: 'codes', access: 'member' },
        { label: 'Concierge', path: '/concierge', access: 'member' },
        { label: 'Bookings', path: '/bookings', access: 'member' },
      ],
      filters: [{ title: 'Show', items: [{ label: 'Partners', path: '/lifestyle', query: { show: 'partner' } }, { label: 'Services', path: '/lifestyle', query: { show: 'service' } }] }],
      owns: ['/lifestyle', '/concierge', '/bookings', '/partner-booking'],
    },
    {
      title: 'Partnerships', summary: 'The Quintara Partnership Network',
      items: [
        { label: 'Quintara Partnership Network', path: '/partnerships' },
        { label: 'Become a Partner', path: '/partnerships/apply' },
        { label: 'Partner Portal', path: '/partnerships/portal' },
      ],
      filters: [],
      owns: ['/partnerships'],
    },
    {
      title: 'Media', summary: 'Quintara TV: films from inside the club',
      items: [{ label: 'Quintara TV', path: '/tv' }],
      filters: [{ title: 'Episodes', items: [
        { label: 'Continue watching', path: '/tv', query: { show: 'continue' }, access: 'account' },
        { label: 'New to you', path: '/tv', query: { show: 'new' } },
        { label: 'Watched', path: '/tv', query: { show: 'watched' }, access: 'account' },
      ] }],
      owns: ['/tv'],
    },
    {
      title: 'Fashion', summary: 'Maison Quintara, the house’s own boutique',
      items: [{ label: 'Maison Quintara', path: '/boutique' }, { label: 'Your orders', path: '/boutique', hash: 'orders', access: 'account' }],
      filters: [{ title: 'Pieces by type', items: [...productTypes.map((c) => ({ label: c, path: '/boutique', query: { category: c } })), { label: 'Wishlist', path: '/boutique', query: { saved: '1' }, access: 'member' as Access }] }],
      owns: ['/boutique'],
    },
  ];
}

const hrefOf = (i: Item) => `${i.path}${i.query ? `?${new URLSearchParams(i.query)}` : ''}${i.hash ? `#${i.hash}` : ''}`;
const under = (pathname: string, path: string) => (path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`));

function currentGroup(all: Group[], pathname: string) {
  return all.find((g) => g.items.some((i) => i.path === pathname)) ?? all.find((g) => g.owns.some((p) => under(pathname, p)));
}

/** A filter is current when its page is open with its own settings, and the page's plain item when no sibling filter is set. */
function isOn(item: Item, pathname: string, params: URLSearchParams | null) {
  if (item.hash || pathname !== item.path) return false;
  return Object.entries(item.query ?? {}).every(([k, v]) => params?.get(k) === v);
}

function useAccess() {
  const { session, guest } = useSession();
  const isMember = usePermission('directory.view');
  return (access: Access = 'all') => access === 'all' || (access === 'account' ? Boolean(session || guest) : isMember);
}

const Lock = () => <svg className="lock" aria-hidden="true" viewBox="0 0 24 24" width="11" height="11"><rect x="5" y="11" width="14" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>;

/** The panels open on hover or keyboard focus; after a choice, focus leaves so the panel closes on the new page. */
const close = (event: React.MouseEvent<HTMLAnchorElement>) => event.currentTarget.blur();

/** Where a locked item leads instead: joining as a guest, or applying for membership. */
function lockedHref(item: Item, signedIn: boolean) {
  return item.access === 'account' && !signedIn ? '/join' : '/apply';
}

function Filter({ item, pathname, params, onPick = close }: { item: Item; pathname: string; params: URLSearchParams | null; onPick?: (event: React.MouseEvent<HTMLAnchorElement>) => void }) {
  const allowed = useAccess();
  const { session, guest } = useSession();
  if (!allowed(item.access)) {
    // Locked: lead to joining, never to the page.
    return <Link className="filter locked" href={lockedHref(item, Boolean(session || guest))} onClick={onPick} title={item.access === 'account' ? 'For members and guests' : 'For members'}>{item.label}<Lock /><span className="vh"> (for {item.access === 'account' ? 'members and guests' : 'members'})</span></Link>;
  }
  const on = isOn(item, pathname, params);
  return <Link className={`filter${on ? ' on' : ''}`} href={hrefOf(item)} aria-current={on ? 'page' : undefined} onClick={onPick}>{item.label}</Link>;
}

/** A heading's pages as a list; a locked page shows a lock and leads to joining. */
export function PageLinks({ group, pathname, params, onPick = close }: { group: Group; pathname: string; params: URLSearchParams | null; onPick?: (event: React.MouseEvent<HTMLAnchorElement>) => void }) {
  const allowed = useAccess();
  const { session, guest } = useSession();
  return (
    <ul className="menu-links">
      {group.items.map((i) => {
        if (!allowed(i.access)) return <li key={hrefOf(i)}><Link className="locked" href={lockedHref(i, Boolean(session || guest))} onClick={onPick}>{i.label}<Lock /><span className="vh"> (for {i.access === 'account' ? 'members and guests' : 'members'})</span></Link></li>;
        const on = isOn(i, pathname, params);
        return <li key={hrefOf(i)}><Link href={hrefOf(i)} aria-current={on ? 'page' : undefined} onClick={onPick}>{i.label}</Link></li>;
      })}
    </ul>
  );
}

/** A heading's filter shortcuts (experiences by type, members by type, and so on). */
export function FilterSets({ group, pathname, params, onPick = close }: { group: Group; pathname: string; params: URLSearchParams | null; onPick?: (event: React.MouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <>
      {group.filters.filter((set) => set.items.length).map((set) => (
        <div className="menu-filters" key={set.title}>
          <span className="menu-filters-title">{set.title}</span>
          <div className="filters">{set.items.map((i) => <Filter key={hrefOf(i)} item={i} pathname={pathname} params={params} onPick={onPick} />)}</div>
        </div>
      ))}
    </>
  );
}

/** The five headings with what is published, for the bar and for the phone's menu sheet. */
export function useMenuGroups() {
  const pathname = usePathname();
  // The types come from what is published, so new ones appear in the menu as the team adds them.
  const products = useResource((api) => api.listProducts());
  const experiences = useResource((api) => api.listExperiences());
  const types = <T,>(list: T[] | undefined, of: (x: T) => string) => [...new Set((list ?? []).map(of))].sort();
  const executive = useExecutiveAccess();
  const all = groups(types(experiences.data, (e) => e.category), types(products.data, (p) => p.category), executive.member);
  return { all, current: currentGroup(all, pathname), pathname };
}

export const GROUP_SCENE: Record<string, Scene> = { Discover: DIVISION_SCENE.discover, 'The Club': DIVISION_SCENE.club, Lifestyle: DIVISION_SCENE.lifestyle, Media: DIVISION_SCENE.media, Fashion: DIVISION_SCENE.fashion };

function MenuView({ params }: { params: URLSearchParams | null }) {
  const { all, current, pathname } = useMenuGroups();
  const allowed = useAccess();
  return (
    <nav className="menu" aria-label="Main">
      {all.map((g) => {
        const first = g.items.find((i) => allowed(i.access)) ?? g.items[0]!;
        return (
          <div className={`menu-group${current === g ? ' current' : ''}`} key={g.title}>
            <Link className="menu-heading" onClick={close} href={allowed(first.access) ? hrefOf(first) : '/apply'} aria-current={current === g ? 'true' : undefined} aria-haspopup="true">
              {g.title}<svg aria-hidden="true" viewBox="0 0 10 6" width="9" height="6"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
            </Link>
            <div className="menu-panel" aria-label={`${g.title} filters`}>
              <div>
                <div className="menu-panel-head"><strong>{g.title}</strong><span>{g.summary}</span></div>
                <PageLinks group={g} pathname={pathname} params={params} />
                <FilterSets group={g} pathname={pathname} params={params} />
              </div>
              <div className="menu-photo"><ScenePhoto name={GROUP_SCENE[g.title]!} sizes="320px" /></div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function MenuWithQuery() {
  return <MenuView params={useSearchParams()} />;
}

/** The query string is read inside Suspense, so pages can still be prerendered. */
export function Menu() {
  return <Suspense fallback={<MenuView params={null} />}><MenuWithQuery /></Suspense>;
}

function SheetView({ params, onClose, children }: { params: URLSearchParams | null; onClose: () => void; children?: React.ReactNode }) {
  const { all, pathname } = useMenuGroups();
  return (
    <>
      {all.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h2>{g.title}</h2>
          <p>{g.summary}</p>
          <PageLinks group={g} pathname={pathname} params={params} onPick={onClose} />
          <FilterSets group={g} pathname={pathname} params={params} onPick={onClose} />
        </section>
      ))}
      {children}
    </>
  );
}
function SheetWithQuery(props: { onClose: () => void; children?: React.ReactNode }) {
  return <SheetView params={useSearchParams()} {...props} />;
}

/** Phones: the five headings, their pages and filters, in a sheet over the page. */
export function MenuSheet({ onClose, children }: { onClose: () => void; children?: React.ReactNode }) {
  return <Suspense fallback={<SheetView params={null} onClose={onClose}>{children}</SheetView>}><SheetWithQuery onClose={onClose}>{children}</SheetWithQuery></Suspense>;
}

/** Whether someone may open an item, for the phone's tab bar. */
export { useAccess };

/** Whether the signed-in person is in the Executive Group (the Super Administrator adds them in the console). */
export function useExecutiveAccess(): { member: boolean; unread: number } {
  const { session, guest } = useSession();
  const signedIn = Boolean(session || guest);
  const r = useResource((api) => (signedIn ? api.call<{ member: boolean; unread: number }>('GET', '/v1/executive/access') : Promise.resolve({ member: false, unread: 0 })), [signedIn]);
  return r.status === 'ready' ? r.data : { member: false, unread: 0 };
}
