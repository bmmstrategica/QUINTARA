'use client';

/**
 * The console's frame, as the approved mockup draws it: a floating heritage-green sidebar (the city, "Search or jump
 * to", the pages in collapsible groups with counts, QÉRA and the person signed in), and a top bar with where you are,
 * search, the light or dark look, what needs attention, and Create. On phones the sidebar slides in from the menu
 * button. Everything here only moves between the console's pages: no page does anything new.
 */
import { ConsoleCurrencyPicker, ConsoleCurrencyProvider } from '@/lib/currency';
import { QERA_MARK_PATH } from '@quintara/design-tokens';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { AdminApi, StaffDashboard, StaffMarket, StaffSession } from '@quintara/api-client';
import { STAFF_ROLE_LABELS, staffCanAny } from '@quintara/domain';
import type { StaffPermission } from '@quintara/domain';
import { THEME_STORAGE_KEY } from '@quintara/design-tokens';
import { Emblem, Wordmark } from '@/components/logo';

/* ---------- Marks (the mockup's own set) ---------- */
export const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z', check: 'M4 12.5 9 17.5 20 6.5', scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10',
  inbox: 'M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z', list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  users: 'M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20M9.5 10.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 20v-1.5a4 4 0 0 0-3-3.9M15.5 3.6a3.5 3.5 0 0 1 0 6.8',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', trend: 'M3 17l6-6 4 4 8-8M15 7h6v6', download: 'M12 4v11M7 10.5l5 5 5-5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3', bank: 'M3 9.5 12 4l9 5.5M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7M3 20h18', star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z',
  card: 'M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5zM3 10h18M7 15h4', refresh: 'M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4',
  cal: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10h16M8.5 3v4M15.5 3v4', bell: 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2.2 2.2 0 0 0 4 0',
  brief: 'M3 8.5A1.5 1.5 0 0 1 4.5 7h15A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5zM8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7M3 13h18', link: 'M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1',
  building: 'M4 21V5.5A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5V21M15 10h3.5A1.5 1.5 0 0 1 20 11.5V21M2 21h20M8 8h3M8 12h3M8 16h3', spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  bag: 'M5 8h14l-1 12.5a1 1 0 0 1-1 .5H7a1 1 0 0 1-1-.5zM9 8V6.5a3 3 0 0 1 6 0V8', box: 'M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9',
  image: 'M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01', play: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM10 9v6l5-3z',
  text: 'M5 6h14M5 10h14M5 14h9M5 18h6', map: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5', shield: 'M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z',
  key: 'M14.5 9.5a4.5 4.5 0 1 1-1.3-3.2M14.5 9.5 21 16v3h-3v-2h-2v-2h-2l-1.2-1.2', act: 'M3 12h4l2.5-7 5 14 2.5-7h4', search: 'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM21 21l-5.2-5.2',
  plus: 'M12 5v14M5 12h14', chev: 'M6 9l6 6 6-6', x: 'M6 6l12 12M18 6 6 18', sun: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z', menu: 'M4 7h16M4 12h16M4 17h16', side: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM9.5 4v16',
  edit: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4', arrow: 'M5 12h14M13 6l6 6-6 6', lock: 'M6 10.5h12a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8.5a1 1 0 0 1 1-1zM8 10.5V7.5a4 4 0 0 1 8 0v3',
  chat: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z', globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z',
  logout: 'M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15M10 16l4-4-4-4M14 12H4', more: 'M5 12h.01M12 12h.01M19 12h.01', info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 7.5h.01',
  doc: 'M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v4h4M8.5 12h7M8.5 16h7', eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  truck: 'M2.5 6.5h11v9h-11zM13.5 9.5h4l3 3v3h-7M6.5 18.5a1.8 1.8 0 1 0 0-.1M17 18.5a1.8 1.8 0 1 0 0-.1', upload: 'M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
} as const;
export type IconName = keyof typeof P;
export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  return <svg className={`icon ${className}`} viewBox="0 0 24 24" aria-hidden="true"><path d={P[name]} /></svg>;
}

/** QÉRA's mark: the green disc with the ring and the star. */
export function QMark({ size = 40 }: { size?: number }) {
  const id = useMemo(() => `qm${Math.random().toString(36).slice(2, 8)}`, []);
  return (
    <svg className="qmark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs><radialGradient id={`${id}b`} cx=".35" cy=".3" r=".95"><stop offset="0" stopColor="#0E4A38" /><stop offset="1" stopColor="#032A20" /></radialGradient></defs>
      <circle cx="32" cy="32" r="32" fill={`url(#${id}b)`} /><circle cx="32" cy="32" r="31.5" fill="none" stroke="#E7D3A6" strokeOpacity=".3" />
      <path d={QERA_MARK_PATH} fill="#fff" transform="translate(12.5 12.5) scale(.39)" />
    </svg>
  );
}

/* ---------- The pages, grouped as the mockup groups them ---------- */
type Badge = 'applications' | 'concierge' | 'orders' | 'renewals' | 'business';
interface NavItem { href: string; label: string; icon: IconName; perms: StaffPermission[]; badge?: Badge }
export const NAV: [group: string, items: NavItem[]][] = [
  ['Today', [
    { href: '/', label: 'Overview', icon: 'home', perms: [] },
    { href: '/check-in', label: 'Check-in', icon: 'scan', perms: ['admin.bookings.manage'] },
  ]],
  ['Membership', [
    { href: '/applications', label: 'Applications', icon: 'inbox', perms: ['admin.applications.review'], badge: 'applications' },
    { href: '/members', label: 'Members', icon: 'users', perms: ['admin.members.manage'] },
    { href: '/questions', label: 'Application questions', icon: 'list', perms: ['admin.applications.review'] },
    { href: '/insights', label: 'Insights', icon: 'chart', perms: ['admin.insights.view'] },
    { href: '/membership', label: 'Membership Centre', icon: 'chart', perms: ['admin.members.manage'] },
    { href: '/membership/catalogue', label: 'Catalogue and prices', icon: 'card', perms: ['admin.members.manage'] },
    { href: '/membership/people', label: 'Memberships and credits', icon: 'users', perms: ['admin.members.manage'] },
    { href: '/membership/campaigns', label: 'Campaigns and affiliates', icon: 'edit', perms: ['admin.members.manage'] },
    { href: '/membership/corporate', label: 'Corporate and partner offers', icon: 'building', perms: ['admin.members.manage'] },
    { href: '/membership/simulator', label: 'Revenue simulator', icon: 'chart', perms: ['admin.members.manage'] },
  ]],
  ['Experiences & lifestyle', [
    { href: '/experiences', label: 'Experiences', icon: 'cal', perms: ['admin.experiences.manage', 'admin.bookings.manage'] },
    { href: '/experiences/packages', label: 'Packages', icon: 'box', perms: ['admin.experiences.manage'] },
    { href: '/concierge', label: 'Concierge', icon: 'bell', perms: ['admin.concierge.manage'], badge: 'concierge' },
    { href: '/business', label: 'Business', icon: 'brief', perms: ['admin.business.manage'], badge: 'business' },
    { href: '/partners', label: 'Partners', icon: 'building', perms: ['admin.providers.manage'] },
    { href: '/services', label: 'Services', icon: 'spark', perms: ['admin.concierge.manage', 'admin.providers.manage'] },
  ]],
  ['Maison Quintara', [
    { href: '/boutique', label: 'Products', icon: 'bag', perms: ['admin.boutique.manage'] },
    { href: '/orders', label: 'Orders', icon: 'box', perms: ['admin.boutique.manage'], badge: 'orders' },
  ]],
  ['Media & content', [
    { href: '/home', label: 'Home page', icon: 'image', perms: ['admin.content.manage'] },
    { href: '/announcements', label: 'Announcements', icon: 'chat', perms: ['admin.content.manage'] },
    { href: '/collections', label: 'Collections', icon: 'list', perms: ['admin.content.manage'] },
    { href: '/tv', label: 'Quintara TV', icon: 'play', perms: ['admin.content.manage'] },
    { href: '/photography', label: 'Photography', icon: 'eye', perms: ['admin.content.manage', 'admin.experiences.manage', 'admin.providers.manage'] },
    { href: '/descriptions', label: 'Descriptions', icon: 'text', perms: ['admin.content.manage'] },
  ]],
  ['Finance', [
    { href: '/finance', label: 'Finance centre', icon: 'trend', perms: ['admin.finance.view'] },
    { href: '/finance/reports', label: 'Financial reports', icon: 'doc', perms: ['admin.finance.view', 'admin.finance.investor'] },
    { href: '/finance/ledger', label: 'Ledger', icon: 'list', perms: ['admin.finance.view'] },
    { href: '/finance/banking', label: 'Banking', icon: 'bank', perms: ['admin.finance.view'] },
    { href: '/finance/payables', label: 'Invoices and payroll', icon: 'brief', perms: ['admin.finance.view'] },
    { href: '/finance/planning', label: 'Planning', icon: 'act', perms: ['admin.finance.view'] },
    { href: '/finance/valuation', label: 'Company valuation', icon: 'trend', perms: ['admin.finance.view', 'admin.finance.investor'] },
    { href: '/finance/governance', label: 'Governance', icon: 'shield', perms: ['admin.finance.view'] },
    { href: '/finance/governance#rates', label: 'Currencies and rates', icon: 'globe', perms: ['admin.finance.view'] },
    { href: '/tiers', label: 'Tiers', icon: 'star', perms: ['admin.finance.manage'] },
    { href: '/payments', label: 'Payments', icon: 'card', perms: ['admin.finance.manage'] },
    { href: '/renewals', label: 'Renewals', icon: 'refresh', perms: ['admin.finance.manage'], badge: 'renewals' },
  ]],
  ['Partnership Network', [
    { href: '/partnerships', label: 'Partnerships dashboard', icon: 'chart', perms: ['admin.partnerships.view', 'admin.partnerships.manage', 'admin.partnerships.approve'] },
    { href: '/partnerships/pipeline', label: 'Applications and pipeline', icon: 'brief', perms: ['admin.partnerships.view', 'admin.partnerships.manage', 'admin.partnerships.approve'] },
    { href: '/partnerships/partners', label: 'Partner database', icon: 'building', perms: ['admin.partnerships.view', 'admin.partnerships.manage', 'admin.partnerships.approve'] },
    { href: '/partnerships/settings', label: 'Categories and assessment', icon: 'key', perms: ['admin.partnerships.view', 'admin.partnerships.manage', 'admin.partnerships.approve'] },
  ]],
  ['Operations Team', [
    { href: '/me', label: 'My workspace', icon: 'home', perms: [] },
    { href: '/ops', label: 'The team and organigram', icon: 'users', perms: ['admin.ops.view', 'admin.hr.view'] },
    { href: '/ops/operations', label: 'Operations', icon: 'chart', perms: ['admin.ops.manage', 'admin.ops.approve'] },
    { href: '/ops/commercial', label: 'Partnerships pipeline', icon: 'brief', perms: ['admin.commercial.manage', 'admin.ops.approve'] },
    { href: '/ops/experiences', label: 'Membership & Experiences', icon: 'cal', perms: ['admin.events.plan', 'admin.ops.approve'] },
    { href: '/ops/technology', label: 'Technology & Product', icon: 'spark', perms: ['admin.tech.manage', 'admin.ops.approve'] },
    { href: '/ops/payroll', label: 'Payroll', icon: 'card', perms: ['admin.payroll.prepare', 'admin.payroll.authorise'] },
    { href: '/ops/workforce', label: 'Leave and appraisals', icon: 'check', perms: [] },
  ]],
  ['Admin & HR', [
    { href: '/hr', label: 'HR dashboard', icon: 'chart', perms: ['admin.hr.view', 'admin.hr.manage'] },
    { href: '/hr/people', label: 'People', icon: 'users', perms: ['admin.hr.view', 'admin.hr.manage'] },
    { href: '/hr/jobs', label: 'Job descriptions', icon: 'doc', perms: ['admin.hr.view', 'admin.hr.manage'] },
    { href: '/hr/recruitment', label: 'Recruitment', icon: 'inbox', perms: ['admin.hr.view', 'admin.hr.manage'] },
    { href: '/hr/performance', label: 'Tasks and KPIs', icon: 'check', perms: ['admin.hr.view', 'admin.hr.manage'] },
  ]],
  ['Legal Affairs', [
    { href: '/legal', label: 'Contracts', icon: 'doc', perms: ['admin.legal.view', 'admin.legal.manage', 'admin.hr.manage'] },
    { href: '/legal/templates', label: 'Contract templates', icon: 'edit', perms: ['admin.legal.view', 'admin.legal.manage'] },
    { href: '/data-room', label: 'Data room', icon: 'lock', perms: ['admin.dataroom.view', 'admin.dataroom.manage'] },
  ]],
  ['Intelligence', [
    { href: '/qera', label: 'QÉRA control centre', icon: 'spark', perms: ['admin.qera.view'] },
    { href: '/qera/plans', label: 'QÉRA plans and rates', icon: 'card', perms: ['admin.qera.view'] },
    { href: '/qera/impact', label: 'QÉRA impact', icon: 'chart', perms: ['admin.qera.view'] },
    { href: '/qera/social', label: 'Social Studio', icon: 'globe', perms: ['admin.qera.view'] },
    { href: '/qera/city', label: 'City Intelligence', icon: 'globe', perms: ['admin.qera.view', 'admin.content.manage'] },
    { href: '/qera/resolve', label: 'Resolve desk', icon: 'check', perms: ['admin.qera.view'] },
    { href: '/qera/platform', label: 'QÉRA feature manager', icon: 'key', perms: ['admin.qera.view'] },
    { href: '/partners/intelligence', label: 'QÉRA for partners', icon: 'chart', perms: ['admin.providers.manage'] },
  ]],
  ['Organisation', [
    { href: '/cities', label: 'Cities', icon: 'globe', perms: ['admin.markets.manage'] },
    { href: '/staff', label: 'Staff accounts', icon: 'key', perms: ['admin.staff.manage'] },
    { href: '/executive', label: 'Executive Group Chat', icon: 'lock', perms: ['admin.staff.manage'] },
    { href: '/audit', label: 'Audit log', icon: 'act', perms: [] },
    { href: '/security', label: 'Your security', icon: 'shield', perms: [] },
  ]],
];
/** Create: each leads to the page where that thing is added. */
const CREATE: [label: string, detail: string, href: string, icon: IconName, perms: StaffPermission[]][] = [
  ['Experience', 'A new evening, retreat or journey', '/experiences', 'cal', ['admin.experiences.manage']],
  ['Announcement', 'News for members and guests', '/announcements', 'chat', ['admin.content.manage']],
  ['Product', 'A piece for Maison Quintara', '/boutique', 'bag', ['admin.boutique.manage']],
  ['Programme or episode', 'For Quintara TV', '/tv', 'play', ['admin.content.manage']],
  ['Business update', 'An opportunity from Quintara', '/business', 'brief', ['admin.business.manage']],
  ['Partner', 'A lifestyle partner and its privileges', '/partners', 'building', ['admin.providers.manage']],
  ['Photograph', 'For an experience, partner or service', '/photography', 'image', ['admin.content.manage', 'admin.experiences.manage', 'admin.providers.manage']],
  ['Staff account', 'Someone new on the team', '/staff', 'key', ['admin.staff.manage']],
];

const allowed = (roles: StaffSession['roles'], perms: StaffPermission[]) => !perms.length || staffCanAny(roles, perms);
const current = (pathname: string, href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'Q';
const read = (key: string) => { try { return window.localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { window.localStorage.setItem(key, value); } catch { /* not remembered */ } };

export function Shell({ api, session, markets, market, setMarket, signOut, children }: {
  api: AdminApi; session: StaffSession; markets: StaffMarket[]; market: StaffMarket | null; setMarket: (slug: string) => void; signOut: () => void; children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const roles = session.roles;
  const nav = useMemo(() => NAV.map(([g, items]) => [g, items.filter((i) => allowed(roles, i.perms))] as const).filter(([, items]) => items.length), [roles]);
  const flat = useMemo(() => nav.flatMap(([g, items]) => items.map((i) => ({ ...i, group: g }))), [nav]);
  const here = useMemo(() => [...flat].sort((a, b) => b.href.length - a.href.length).find((i) => current(pathname, i.href)), [flat, pathname]);

  // The counts beside pages and what needs attention: from the Overview's figures, read again on each page change.
  const [dash, setDash] = useState<StaffDashboard | null>(null);
  useEffect(() => { let off = false; api.getDashboard().then((d) => { if (!off) setDash(d); }, () => undefined); return () => { off = true; }; }, [api, pathname, market?.id]);
  const badge = (b?: Badge) => !b || !dash ? 0
    : b === 'applications' ? dash.membership?.applicationsToReview ?? 0
    : b === 'concierge' ? dash.concierge?.newRequests ?? 0
    : b === 'orders' ? dash.maison?.toProcess ?? 0
    : b === 'renewals' ? dash.finance?.failed30 ?? 0
    : dash.businessHub?.toReview ?? 0;

  // Remembered on this device: the narrow rail, and which groups are folded.
  const [mini, setMini] = useState(false);
  const [shut, setShut] = useState<Record<string, boolean>>({});
  useEffect(() => { setMini(read('quintara.admin.mini') === '1'); try { setShut(JSON.parse(read('quintara.admin.shut') ?? '{}')); } catch { /* none folded */ } }, []);
  const toggleMini = () => { setMini((m) => { write('quintara.admin.mini', m ? '0' : '1'); return !m; }); };
  const toggleGroup = (g: string) => setShut((s) => { const next = { ...s, [g]: !s[g] }; write('quintara.admin.shut', JSON.stringify(next)); return next; });

  const [navOpen, setNavOpen] = useState(false);
  const [pop, setPop] = useState<null | 'city' | 'bell' | 'create' | 'me'>(null);
  const [palette, setPalette] = useState(false);
  useEffect(() => { setNavOpen(false); setPop(null); setPalette(false); }, [pathname]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setPalette(true); }
      if (event.key === 'Escape') { setPop(null); setPalette(false); setNavOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  useEffect(() => { setTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'); }, []);
  const flipTheme = () => { const next = theme === 'dark' ? 'light' : 'dark'; setTheme(next); document.documentElement.setAttribute('data-theme', next); try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* not remembered */ } };

  const open = markets.filter((m) => m.isOpen).length, planned = markets.length - open;
  const me = dash?.me.fullName || 'Staff';
  const role = roles[0] ? STAFF_ROLE_LABELS[roles[0]] : 'Staff';
  const attention = dash?.attention ?? [];
  const creates = CREATE.filter(([, , , , perms]) => allowed(roles, perms));

  return (
    <div className={`console${mini ? ' mini' : ''}${navOpen ? ' navopen' : ''}`}>
      <aside className={`side${mini ? ' mini' : ''}`} aria-label="Console">
        <div className="sb-head">
          <Link className="sb-logo" href="/" aria-label="Quintara Admin console: Overview"><Emblem /><div><Wordmark /><small>Admin console</small></div></Link>
          <button type="button" className="sb-ib" onClick={toggleMini} aria-label={mini ? 'Widen the menu' : 'Narrow the menu'} title={mini ? 'Widen the menu' : 'Narrow the menu'}><Icon name="side" /></button>
          <button type="button" className="sb-ib sb-close" onClick={() => setNavOpen(false)} aria-label="Close the menu"><Icon name="x" /></button>
        </div>
        <div className="sb-tools">
          {markets.length ? (
            <button type="button" className="sb-city" aria-haspopup="menu" aria-expanded={pop === 'city'} onClick={() => setPop(pop === 'city' ? null : 'city')} title="City you are working in">
              <span className="dot" aria-hidden="true">{(market?.name ?? 'Q').charAt(0)}</span>
              <span><b>{market?.name ?? 'Choose a city'}</b><small>{open} open{planned ? ` · ${planned} planned` : ''}</small></span>
              <Icon name="chev" />
            </button>
          ) : null}
          <button type="button" className="sb-search" onClick={() => setPalette(true)}><Icon name="search" /><span>Search or jump to</span><kbd>⌘K</kbd></button>
        </div>
        <nav className="sb-nav" aria-label="Admin">
          {nav.map(([group, items], gi) => (
            <div className={`grp${shut[group] ? ' shut' : ''}${here?.group === group ? ' on' : ''}`} key={group}>
              <button type="button" className="grp-h" aria-expanded={!shut[group]} onClick={() => toggleGroup(group)}>
                <em aria-hidden="true">{String(gi + 1).padStart(2, '0')}</em><span>{group}</span><small aria-label={`${items.length} pages`}>{items.length}</small><Icon name="chev" />
              </button>
              <div className="grp-b">
                {items.map((item) => {
                  const n = badge(item.badge);
                  return (
                    <Link key={item.href} className="nav" href={item.href} aria-current={here?.href === item.href ? 'page' : undefined} title={mini ? item.label : undefined}>
                      <Icon name={item.icon} /><span>{item.label}</span>{n ? <i className="bdg" aria-label={`${n} waiting`}>{n}</i> : null}{n ? <i className="bdg-dot" aria-hidden="true" /> : null}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="sb-foot">
          {allowed(roles, ['admin.qera.view']) ? (
            <Link className="sb-qera" href="/qera" title="QÉRA control centre"><QMark size={38} /><span><b>QÉRA</b><small><i />Online{dash?.qera ? ` · ${dash.qera.activePeople7} ${dash.qera.activePeople7 === 1 ? 'person' : 'people'} this week` : ''}</small></span></Link>
          ) : null}
          <button type="button" className="sb-me" aria-haspopup="menu" aria-expanded={pop === 'me'} onClick={() => setPop(pop === 'me' ? null : 'me')}>
            <span className="av" aria-hidden="true">{initials(me)}</span><span><b>{me}</b><small>{role}</small></span><Icon name="more" />
          </button>
        </div>
      </aside>
      <div className="scrimside" onClick={() => setNavOpen(false)} aria-hidden="true" />

      <ConsoleCurrencyProvider><div className="mainwrap">
        <header className="top">
          <button type="button" className="tb menu-btn" onClick={() => setNavOpen(true)} aria-label="Open the menu"><Icon name="menu" /></button>
          <div className="crumb">{here ? <><small>{here.group}</small><Icon name="arrow" /></> : null}<b>{here?.label ?? 'Admin console'}</b></div>
          <button type="button" className="tb hide-s" onClick={() => setPalette(true)} aria-label="Search or jump to a page"><Icon name="search" /></button>
          <ConsoleCurrencyPicker />
          <button type="button" className="tb" onClick={flipTheme} aria-label={theme === 'dark' ? 'Use the light look' : 'Use the dark look'}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
          <button type="button" className="tb" aria-haspopup="menu" aria-expanded={pop === 'bell'} onClick={() => setPop(pop === 'bell' ? null : 'bell')} aria-label={`Needs attention${attention.length ? `, ${attention.length}` : ''}`}><Icon name="bell" />{attention.length ? <span className="pip" /> : null}</button>
          {creates.length ? <button type="button" className="btn gold create" aria-haspopup="menu" aria-expanded={pop === 'create'} onClick={() => setPop(pop === 'create' ? null : 'create')}><Icon name="plus" /><span>Create</span></button> : null}
        </header>
        <main id="main">{children}</main>
      </div></ConsoleCurrencyProvider>

      {pop ? <div className="pop-scrim" onClick={() => setPop(null)} aria-hidden="true" /> : null}
      {pop === 'city' ? (
        <div className="pop pop-city" role="menu" aria-label="Cities">
          <h5>Working in</h5>
          {markets.map((m) => (
            <button type="button" role="menuitemradio" aria-checked={m.slug === market?.slug} key={m.id} onClick={() => { setMarket(m.slug); setPop(null); }}>
              <span className="dot" aria-hidden="true">{m.name.charAt(0)}</span><span>{m.name}{m.isOpen ? '' : ' (closed)'}</span>
            </button>
          ))}
        </div>
      ) : null}
      {pop === 'bell' ? (
        <div className="pop pop-bell" role="menu" aria-label="Needs attention">
          <h5>Needs attention</h5>
          {attention.length ? attention.slice(0, 8).map((a, i) => (
            <Link key={`${a.href}-${i}`} className="nt" role="menuitem" href={a.href} onClick={() => setPop(null)}><b>{a.title}</b><small>{a.detail}</small></Link>
          )) : <p className="nt"><small>Nothing is waiting on you.</small></p>}
          <hr /><Link className="nt" role="menuitem" href="/" onClick={() => setPop(null)}><small>Open the Overview</small></Link>
        </div>
      ) : null}
      {pop === 'create' ? (
        <div className="pop pop-create" role="menu" aria-label="Create">
          <h5>Create</h5>
          {creates.map(([label, detail, href, icon]) => (
            <button type="button" role="menuitem" key={label} onClick={() => { setPop(null); router.push(href); }}><Icon name={icon} /><span><b>{label}</b><small>{detail}</small></span></button>
          ))}
        </div>
      ) : null}
      {pop === 'me' ? (
        <div className="pop pop-me" role="menu" aria-label="Your account">
          <p className="nt"><b>{me}</b><small>{role}{dash?.me.title ? ` · ${dash.me.title}` : ''}</small></p>
          <hr />
          <button type="button" role="menuitem" onClick={() => { setPop(null); router.push('/security'); }}><Icon name="shield" />Your security</button>
          <button type="button" role="menuitem" onClick={() => { setPop(null); flipTheme(); }}><Icon name={theme === 'dark' ? 'sun' : 'moon'} />{theme === 'dark' ? 'Light look' : 'Dark look'}</button>
          <button type="button" role="menuitem" onClick={() => { setPop(null); signOut(); }}><Icon name="logout" />Sign out</button>
        </div>
      ) : null}
      {palette ? <Palette items={flat} creates={creates} onGo={(href) => { setPalette(false); router.push(href); }} onClose={() => setPalette(false)} /> : null}
    </div>
  );
}

/** "Search or jump to": type a few letters of a page, then Enter. Arrow keys move through the list. */
function Palette({ items, creates, onGo, onClose }: { items: (NavItem & { group: string })[]; creates: typeof CREATE; onGo: (href: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const words = q.trim().toLowerCase();
  const pages = items.filter((i) => !words || `${i.label} ${i.group}`.toLowerCase().includes(words));
  const adds = creates.filter(([label, detail]) => words && `${label} ${detail} new create add`.toLowerCase().includes(words));
  const all = [...pages.map((p) => ({ key: p.href, label: p.label, note: p.group, href: p.href, icon: p.icon })), ...adds.map(([label, detail, href, icon]) => ({ key: `new-${label}`, label: `New ${label.toLowerCase()}`, note: detail, href, icon }))];
  const go = useCallback((i: number) => { const hit = all[i]; if (hit) onGo(hit.href); }, [all, onGo]);
  return (
    <>
      <div className="ovl on" onClick={onClose} aria-hidden="true" />
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search or jump to">
        <input ref={input} value={q} placeholder="Search or jump to a page" aria-label="Search or jump to a page" role="combobox" aria-expanded="true" aria-controls="palette-list"
          onChange={(event) => { setQ(event.target.value); setAt(0); }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') { event.preventDefault(); setAt((n) => Math.min(all.length - 1, n + 1)); }
            if (event.key === 'ArrowUp') { event.preventDefault(); setAt((n) => Math.max(0, n - 1)); }
            if (event.key === 'Enter') { event.preventDefault(); go(at); }
          }} />
        <div className="pl" id="palette-list" role="listbox">
          {all.length ? all.map((r, i) => (
            <button type="button" role="option" aria-selected={i === at} className={i === at ? 'on' : ''} key={r.key} onMouseEnter={() => setAt(i)} onClick={() => go(i)}><Icon name={r.icon} />{r.label}<small>{r.note}</small></button>
          )) : <p className="empty">Nothing matches “{q}”.</p>}
        </div>
      </div>
    </>
  );
}
