/**
 * The admin console's Overview: the figures and the work waiting, for the city staff are working in.
 *
 * - Every number is counted from the database when the page is opened; nothing is stored or typed in.
 * - Each section is included only for staff whose role may see it (the same permissions as the pages it links to),
 *   so the Overview never shows a figure its viewer could not find elsewhere in the console.
 * - Counts and totals only: no member is named.
 * - Business figures (revenue, members joining, bookings, orders over the last 30 days against the 30 before) come from
 *   Insights (`insightsFor`), so the Overview and Insights always agree.
 */
import { staffCan, staffCanAny } from '@quintara/domain';
import { requireAnyStaff } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Queryable } from './db.ts';
import { insightsFor } from './insights.ts';
import { photosFor } from './photography.ts';

export interface Dashboard {
  market: { name: string; currency: string };
  /** The member of staff looking, for the greeting. */
  me: { fullName: string; title: string };
  /** Last 30 days against the 30 before (Insights' figures). */
  business: null | {
    revenueMinor: number; revenuePrevMinor: number; activeMembers: number; newMembers: number; newMembersPrev: number;
    bookings: number; bookingsPrev: number; orders: number; ordersPrev: number;
    revenueBySource: { label: string; totalMinor: number }[];
    /** Revenue received in each of the last six months, oldest first (Insights' figures). */
    revenueByMonth: { label: string; totalMinor: number }[];
  };
  membership: null | { activeMembers: number; suspendedMembers: number; applicationsToReview: number; awaitingPayment: number; renewalsDue30: number };
  experiences: null | {
    upcoming: number; full: number; seatsBooked: number; seatsTotal: number; awaitingDecision: number;
    next: { id: string; title: string; startsAt: string; seatsTaken: number; capacity: number; area: string; cover: string | null }[];
  };
  concierge: null | { openRequests: number; newRequests: number; openServiceRequests: number; partnerBookingsWaiting: number };
  maison: null | { toProcess: number; preparing: number; withCourier: number };
  /** Business: opportunities members publish, introductions, the relationship manager and the house's updates. */
  businessHub: null | {
    toReview: number; live: number; publishedThisWeek: number; submitted30: number;
    introductionsWaiting: number; introductionsMade30: number; enquiriesOpen: number; updatesPublished30: number;
    latest: { id: string; title: string; kind: string; status: string; createdAt: string }[];
  };
  /** The community: guests, connections between members, safety reports, interest in cities to come. */
  community: null | { guests: number; newGuests30: number; connectionsMade30: number; reportsOpen: number; cityInterest: number };
  /** QÉRA: how much it is used, what it hands to people, and how it is rated. */
  qera: null | { activePeople7: number; messages7: number; whatsappShare7: number; escalationsOpen: number; actionsConfirmed30: number; notHelpful30: number };
  /** Lifestyle: partners, privileges used and bookings sent to partners. */
  lifestyle: null | { partnersLive: number; redemptions30: number; partnerBookings30: number; servicesLive: number };
  /** Money that needs a look: failed and pending payments. */
  finance: null | { failed30: number; pending: number; refunded30: number };
  /** What members and visitors see now: announcements, Quintara TV, what is coming soon. */
  content: null | { announcementsLive: number; episodesLive: number; comingSoon: number; tvViewers30: number };
  /** The last seven days across the house, newest first, each kind only for the roles that look after it. No member is named. */
  activity: { kind: 'business' | 'application' | 'booking' | 'order' | 'request' | 'report' | 'guest' | 'partner'; text: string; at: string; href: string }[];
  /** What is waiting on someone, for this person's role: applications, desk requests and bookings, oldest first. */
  attention: { kind: 'application' | 'request' | 'booking' | 'business' | 'report' | 'payment'; title: string; detail: string; href: string }[];
  generatedAt: string;
}

const num = async (db: Queryable, sql: string, params: unknown[]) => Number((await db.query<{ n: string | number | null }>(sql, params))[0]?.n ?? 0);

export async function getDashboard(db: Queryable, ctx: RequestContext): Promise<Dashboard> {
  requireAnyStaff(ctx);
  const roles = ctx.staffRoles, m = ctx.marketId, P = [m];
  const market = (await db.query<{ name: string; currency_code: string }>('SELECT name, currency_code FROM markets WHERE id = $1', P))[0];

  let business: Dashboard['business'] = null;
  if (staffCan(roles, 'admin.insights.view')) {
    const { headline: h, revenueBySource } = await insightsFor(db, m, '30d');
    const year = await insightsFor(db, m, '12m');
    const revenueByMonth = year.revenueSeries.slice(-6).map((b) => ({ label: b.label, totalMinor: Object.values(b.bySource).reduce((a, n) => a + n, 0) }));
    business = {
      revenueMinor: h.revenueMinor, revenuePrevMinor: h.revenuePrevMinor, activeMembers: h.activeMembers, newMembers: h.newMembers, newMembersPrev: h.newMembersPrev,
      bookings: h.bookings, bookingsPrev: h.bookingsPrev, orders: h.orders, ordersPrev: h.ordersPrev,
      revenueBySource: revenueBySource.filter((s) => s.totalMinor > 0).map((s) => ({ label: s.label, totalMinor: s.totalMinor })),
      revenueByMonth,
    };
  }

  let membership: Dashboard['membership'] = null;
  if (staffCanAny(roles, ['admin.applications.review', 'admin.members.manage'])) {
    const [active, suspended, toReview, awaitingPayment, due] = await Promise.all([
      num(db, `SELECT count(*) AS n FROM members WHERE home_market_id = $1 AND status = 'active'`, P),
      num(db, `SELECT count(*) AS n FROM members WHERE home_market_id = $1 AND status = 'suspended'`, P),
      num(db, `SELECT count(*) AS n FROM membership_applications WHERE market_id = $1 AND status IN ('submitted', 'under_review', 'interview')`, P),
      num(db, `SELECT count(*) AS n FROM membership_applications WHERE market_id = $1 AND status IN ('approved', 'payment_pending')`, P),
      num(db, `SELECT count(*) AS n FROM members WHERE home_market_id = $1 AND status = 'active' AND term_ends_at BETWEEN now() AND now() + interval '30 days'`, P),
    ]);
    membership = { activeMembers: active, suspendedMembers: suspended, applicationsToReview: toReview, awaitingPayment, renewalsDue30: due };
  }

  let experiences: Dashboard['experiences'] = null;
  if (staffCanAny(roles, ['admin.experiences.manage', 'admin.bookings.manage'])) {
    const rows = await db.query<{ id: string; title: string; starts_at: string; capacity: number; taken: string; area: string }>(`
      -- Seats taken as the Experiences pages count them (experiences.ts): held seats, confirmed, and unexpired payment holds.
      SELECT e.id, e.title, e.starts_at, e.capacity, e.area,
             e.seats_held + COALESCE((SELECT sum(b.seats) FROM experience_bookings b WHERE b.experience_id = e.id AND (b.status = 'confirmed' OR (b.status = 'awaiting_payment' AND b.payment_due_at > now()))), 0) AS taken
        FROM experiences e
       WHERE e.market_id = $1 AND e.status = 'published' AND e.starts_at > now()
       ORDER BY e.starts_at`, P);
    const awaiting = await num(db, `
      SELECT count(*) AS n FROM experience_bookings b JOIN experiences e ON e.id = b.experience_id
       WHERE e.market_id = $1 AND e.starts_at > now() AND b.status IN ('applied', 'waitlisted')`, P);
    const taken = rows.map((r) => Number(r.taken));
    const covers = await photosFor(db, 'experience', rows.slice(0, 5).map((r) => r.id));
    experiences = {
      upcoming: rows.length,
      full: rows.filter((r, i) => taken[i]! >= r.capacity).length,
      seatsBooked: taken.reduce((a, b) => a + b, 0),
      seatsTotal: rows.reduce((a, r) => a + r.capacity, 0),
      awaitingDecision: awaiting,
      next: rows.slice(0, 5).map((r, i) => ({ id: r.id, title: r.title, startsAt: new Date(r.starts_at).toISOString(), seatsTaken: taken[i]!, capacity: r.capacity, area: r.area ?? '', cover: covers.get(r.id)?.[0]?.src ?? null })),
    };
  }

  let concierge: Dashboard['concierge'] = null;
  if (staffCan(roles, 'admin.concierge.manage')) {
    const [open, fresh, services, partners] = await Promise.all([
      num(db, `SELECT count(*) AS n FROM concierge_requests WHERE market_id = $1 AND status NOT IN ('completed', 'cancelled')`, P),
      num(db, `SELECT count(*) AS n FROM concierge_requests WHERE market_id = $1 AND status = 'requested'`, P),
      num(db, `SELECT count(*) AS n FROM service_requests WHERE market_id = $1 AND status IN ('requested', 'in_progress')`, P),
      num(db, `SELECT count(*) AS n FROM partner_bookings WHERE market_id = $1 AND status = 'requested'`, P),
    ]);
    concierge = { openRequests: open, newRequests: fresh, openServiceRequests: services, partnerBookingsWaiting: partners };
  }

  let maison: Dashboard['maison'] = null;
  if (staffCan(roles, 'admin.boutique.manage')) {
    const [paid, preparing, dispatched] = await Promise.all(['paid', 'preparing', 'dispatched'].map((status) =>
      num(db, `SELECT count(*) AS n FROM orders WHERE market_id = $1 AND status = $2`, [m, status])));
    maison = { toProcess: paid!, preparing: preparing!, withCourier: dispatched! };
  }

  const KIND: Record<string, string> = { capital: 'Capital', partnership: 'Partnership', collaboration: 'Collaboration', advisory: 'Advisory' };
  let businessHub: Dashboard['businessHub'] = null;
  if (staffCan(roles, 'admin.business.manage')) {
    const [toReview, live, week, submitted, waiting, made, enquiries, updates] = await Promise.all([
      num(db, `SELECT count(*) AS n FROM business_listings WHERE market_id = $1 AND status = 'pending'`, P),
      num(db, `SELECT count(*) AS n FROM business_listings WHERE market_id = $1 AND status = 'published'`, P),
      num(db, `SELECT count(*) AS n FROM business_listings WHERE market_id = $1 AND status = 'published' AND updated_at > now() - interval '7 days'`, P),
      num(db, `SELECT count(*) AS n FROM business_listings WHERE market_id = $1 AND created_at > now() - interval '30 days'`, P),
      num(db, `SELECT count(*) AS n FROM introductions i JOIN members r ON r.id = i.requester_id WHERE r.home_market_id = $1 AND i.status IN ('requested', 'offered')`, P),
      num(db, `SELECT count(*) AS n FROM introductions i JOIN members r ON r.id = i.requester_id WHERE r.home_market_id = $1 AND i.status = 'accepted' AND i.updated_at > now() - interval '30 days'`, P),
      num(db, `SELECT count(*) AS n FROM rm_enquiries WHERE market_id = $1 AND status = 'open'`, P),
      num(db, `SELECT count(*) AS n FROM business_updates WHERE market_id = $1 AND status = 'published' AND created_at > now() - interval '30 days'`, P),
    ]);
    const latest = (await db.query<{ id: string; title: string; kind: string; status: string; created_at: string }>(
      `SELECT id, title, kind, status, created_at FROM business_listings WHERE market_id = $1 ORDER BY created_at DESC LIMIT 5`, P))
      .map((r) => ({ id: r.id, title: r.title, kind: KIND[r.kind] ?? r.kind, status: r.status, createdAt: new Date(r.created_at).toISOString() }));
    businessHub = { toReview, live, publishedThisWeek: week, submitted30: submitted, introductionsWaiting: waiting, introductionsMade30: made, enquiriesOpen: enquiries, updatesPublished30: updates, latest };
  }

  let community: Dashboard['community'] = null;
  if (staffCan(roles, 'admin.members.manage')) {
    const [guests, newGuests, connections, reports, interest] = await Promise.all([
      num(db, `SELECT count(*) AS n FROM guest_accounts WHERE market_id = $1`, P),
      num(db, `SELECT count(*) AS n FROM guest_accounts WHERE market_id = $1 AND created_at > now() - interval '30 days'`, P),
      num(db, `SELECT count(*) AS n FROM connections c JOIN members r ON r.id = c.requester_id WHERE r.home_market_id = $1 AND c.status = 'connected' AND c.updated_at > now() - interval '30 days'`, P),
      num(db, `SELECT count(*) AS n FROM member_reports x JOIN members r ON r.id = x.reported_id WHERE r.home_market_id = $1 AND x.status = 'open'`, P),
      num(db, `SELECT count(*) AS n FROM upcoming_city_interest`, []),
    ]);
    community = { guests, newGuests30: newGuests, connectionsMade30: connections, reportsOpen: reports, cityInterest: interest };
  }

  let qera: Dashboard['qera'] = null;
  if (staffCan(roles, 'admin.qera.view')) {
    const week = (await db.query<{ people: string; messages: string; whatsapp: string }>(
      `SELECT count(DISTINCT user_id) AS people, count(*) AS messages, count(*) FILTER (WHERE channel = 'whatsapp') AS whatsapp
         FROM qera_messages WHERE role = 'member' AND created_at > now() - interval '7 days'`, []))[0];
    const [escalations, actions, unhelpful] = await Promise.all([
      num(db, `SELECT count(*) AS n FROM concierge_requests WHERE market_id = $1 AND source = 'qera' AND status NOT IN ('completed', 'cancelled')`, P),
      num(db, `SELECT count(*) AS n FROM qera_proposals WHERE status = 'confirmed' AND created_at > now() - interval '30 days'`, []),
      num(db, `SELECT count(*) AS n FROM qera_feedback WHERE NOT helpful AND created_at > now() - interval '30 days'`, []),
    ]);
    const messages = Number(week?.messages ?? 0);
    qera = { activePeople7: Number(week?.people ?? 0), messages7: messages, whatsappShare7: messages ? Math.round((Number(week?.whatsapp ?? 0) / messages) * 100) : 0, escalationsOpen: escalations, actionsConfirmed30: actions, notHelpful30: unhelpful };
  }

  let lifestyle: Dashboard['lifestyle'] = null;
  if (staffCan(roles, 'admin.providers.manage')) {
    const [partners, redemptions, bookings, services] = await Promise.all([
      num(db, `SELECT count(*) AS n FROM partners WHERE market_id = $1 AND status = 'published'`, P),
      num(db, `SELECT count(*) AS n FROM privilege_redemptions r JOIN privileges v ON v.id = r.privilege_id JOIN partners p ON p.id = v.partner_id WHERE p.market_id = $1 AND r.redeemed_at > now() - interval '30 days'`, P),
      num(db, `SELECT count(*) AS n FROM partner_bookings WHERE market_id = $1 AND created_at > now() - interval '30 days'`, P),
      num(db, `SELECT count(*) AS n FROM lifestyle_services WHERE market_id = $1 AND status = 'published'`, P),
    ]);
    lifestyle = { partnersLive: partners, redemptions30: redemptions, partnerBookings30: bookings, servicesLive: services };
  }

  let finance: Dashboard['finance'] = null;
  if (staffCan(roles, 'admin.finance.manage')) {
    const [failed, pending, refunded] = await Promise.all([
      num(db, `SELECT count(*) AS n FROM payments WHERE market_id = $1 AND status = 'failed' AND created_at > now() - interval '30 days'`, P),
      num(db, `SELECT count(*) AS n FROM payments WHERE market_id = $1 AND status = 'pending'`, P),
      num(db, `SELECT count(*) AS n FROM payments WHERE market_id = $1 AND status = 'refunded' AND updated_at > now() - interval '30 days'`, P),
    ]);
    finance = { failed30: failed, pending, refunded30: refunded };
  }

  let content: Dashboard['content'] = null;
  if (staffCan(roles, 'admin.content.manage')) {
    const [announcementsLive, episodes, soon, viewers] = await Promise.all([
      num(db, `SELECT count(*) AS n FROM announcements WHERE (market_id = $1 OR market_id IS NULL) AND is_published AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now())`, P),
      num(db, `SELECT count(*) AS n FROM tv_episodes e JOIN tv_series s ON s.id = e.series_id WHERE s.market_id = $1 AND e.status = 'published' AND s.status = 'published'`, P),
      num(db, `SELECT (SELECT count(*) FROM tv_series WHERE market_id = $1 AND coming_soon) + (SELECT count(*) FROM tv_episodes e JOIN tv_series s ON s.id = e.series_id WHERE s.market_id = $1 AND e.coming_soon) AS n`, P),
      num(db, `SELECT count(DISTINCT g.member_id) AS n FROM tv_progress g JOIN tv_episodes e ON e.id = g.episode_id JOIN tv_series s ON s.id = e.series_id WHERE s.market_id = $1 AND g.updated_at > now() - interval '30 days'`, P),
    ]);
    content = { announcementsLive, episodesLive: episodes, comingSoon: soon, tvViewers30: viewers };
  }

  // The last seven days across the house. Each kind only for the roles that look after it; nobody is named.
  const activity: Dashboard['activity'] = [];
  const recent = async (kind: Dashboard['activity'][number]['kind'], sql: string, text: (r: Record<string, string>) => string, href: (r: Record<string, string>) => string) => {
    for (const r of await db.query<Record<string, string>>(sql, P)) activity.push({ kind, text: text(r), at: new Date(r.at!).toISOString(), href: href(r) });
  };
  const WEEK = `> now() - interval '7 days'`;
  const jobs: Promise<void>[] = [];
  if (staffCan(roles, 'admin.business.manage')) {
    jobs.push(recent('business', `SELECT title, kind, status, created_at AS at FROM business_listings WHERE market_id = $1 AND created_at ${WEEK} ORDER BY created_at DESC LIMIT 8`,
      (r) => `${r.status === 'pending' ? 'A member submitted an opportunity for review' : 'A member opportunity was posted'}: ${r.title} (${KIND[r.kind!] ?? r.kind})`, () => '/business'));
    jobs.push(recent('business', `SELECT i.created_at AS at FROM introductions i JOIN members r ON r.id = i.requester_id WHERE r.home_market_id = $1 AND i.created_at ${WEEK} ORDER BY i.created_at DESC LIMIT 5`,
      () => 'A member asked for an introduction', () => '/business'));
  }
  if (staffCan(roles, 'admin.applications.review')) {
    jobs.push(recent('application', `SELECT submitted_at AS at FROM membership_applications WHERE market_id = $1 AND submitted_at ${WEEK} ORDER BY submitted_at DESC LIMIT 6`,
      () => 'A membership application was submitted', () => '/applications'));
  }
  if (staffCan(roles, 'admin.bookings.manage')) {
    jobs.push(recent('booking', `SELECT e.id, e.title, b.seats, b.created_at AS at FROM experience_bookings b JOIN experiences e ON e.id = b.experience_id WHERE e.market_id = $1 AND b.created_at ${WEEK} ORDER BY b.created_at DESC LIMIT 6`,
      (r) => `${r.seats} seat${r.seats === '1' ? '' : 's'} booked for ${r.title}`, (r) => `/experiences/${r.id}`));
  }
  if (staffCan(roles, 'admin.boutique.manage')) {
    jobs.push(recent('order', `SELECT order_number, created_at AS at FROM orders WHERE market_id = $1 AND status NOT IN ('awaiting_payment', 'cancelled') AND created_at ${WEEK} ORDER BY created_at DESC LIMIT 6`,
      (r) => `Maison order ${r.order_number} placed`, () => '/orders'));
  }
  if (staffCan(roles, 'admin.concierge.manage')) {
    jobs.push(recent('request', `SELECT id, subject, source, created_at AS at FROM concierge_requests WHERE market_id = $1 AND created_at ${WEEK} ORDER BY created_at DESC LIMIT 6`,
      (r) => `${r.source === 'qera' ? 'QÉRA handed the desk a request' : 'A concierge request came in'}: ${r.subject}`, (r) => `/concierge/${r.id}`));
    jobs.push(recent('partner', `SELECT b.created_at AS at, p.name FROM partner_bookings b JOIN partners p ON p.id = b.partner_id WHERE b.market_id = $1 AND b.created_at ${WEEK} ORDER BY b.created_at DESC LIMIT 5`,
      (r) => `A booking was sent to ${r.name}`, () => '/services'));
  }
  if (staffCan(roles, 'admin.members.manage')) {
    jobs.push(recent('report', `SELECT x.created_at AS at FROM member_reports x JOIN members r ON r.id = x.reported_id WHERE r.home_market_id = $1 AND x.created_at ${WEEK} ORDER BY x.created_at DESC LIMIT 5`,
      () => 'A member reported another member', () => '/members'));
    jobs.push(recent('guest', `SELECT created_at AS at FROM guest_accounts WHERE market_id = $1 AND created_at ${WEEK} ORDER BY created_at DESC LIMIT 5`,
      () => 'A guest account was created', () => '/members'));
  }
  await Promise.all(jobs);
  activity.sort((a, b) => b.at.localeCompare(a.at));
  activity.splice(15);

  // Needs attention: each kind only for the roles that act on it.
  const attention: Dashboard['attention'] = [];
  if (staffCan(roles, 'admin.applications.review')) {
    for (const a of await db.query<{ name: string | null; status: string }>(
      `SELECT data->>'fullName' AS name, status FROM membership_applications WHERE market_id = $1 AND status IN ('submitted', 'under_review', 'interview') ORDER BY submitted_at NULLS LAST, created_at LIMIT 6`, P)) {
      attention.push({ kind: 'application', title: a.name || 'An applicant', detail: `Application, ${({ submitted: 'submitted', under_review: 'under review', interview: 'interview' } as Record<string, string>)[a.status] ?? a.status}`, href: '/applications' });
    }
  }
  if (staffCan(roles, 'admin.concierge.manage')) {
    for (const r of await db.query<{ id: string; subject: string; name: string; status: string }>(
      `SELECT r.id, r.subject, p.full_name AS name, r.status FROM concierge_requests r JOIN members m ON m.id = r.member_id JOIN profiles p ON p.user_id = m.user_id
        WHERE r.market_id = $1 AND r.status IN ('requested', 'reviewing') ORDER BY r.created_at LIMIT 6`, P)) {
      attention.push({ kind: 'request', title: r.subject, detail: `${r.name}. ${r.status === 'requested' ? 'Requested' : 'Reviewing'}`, href: `/concierge/${r.id}` });
    }
  }
  if (staffCan(roles, 'admin.bookings.manage')) {
    for (const b of await db.query<{ experience_id: string; title: string; name: string; status: string }>(
      `SELECT e.id AS experience_id, e.title, p.full_name AS name, b.status FROM experience_bookings b JOIN experiences e ON e.id = b.experience_id
         JOIN members m ON m.id = b.member_id JOIN profiles p ON p.user_id = m.user_id
        WHERE e.market_id = $1 AND e.starts_at > now() AND b.status IN ('applied', 'waitlisted') ORDER BY b.created_at LIMIT 6`, P)) {
      attention.push({ kind: 'booking', title: b.title, detail: `${b.name}, ${b.status === 'applied' ? 'applied' : 'on the waiting list'}`, href: `/experiences/${b.experience_id}` });
    }
  }
  if (staffCan(roles, 'admin.business.manage')) {
    for (const l of await db.query<{ title: string; kind: string }>(`SELECT title, kind FROM business_listings WHERE market_id = $1 AND status = 'pending' ORDER BY created_at LIMIT 6`, P)) {
      attention.push({ kind: 'business', title: l.title, detail: `${KIND[l.kind] ?? l.kind} opportunity, waiting for review before members see it`, href: '/business' });
    }
    const waiting = businessHub?.introductionsWaiting ?? 0;
    if (waiting) attention.push({ kind: 'business', title: `${waiting} introduction${waiting === 1 ? '' : 's'} to arrange`, detail: 'Requested by members, not yet made', href: '/business' });
  }
  if (community?.reportsOpen) attention.push({ kind: 'report', title: `${community.reportsOpen} member report${community.reportsOpen === 1 ? '' : 's'} to look at`, detail: 'Raised by members about another member', href: '/members' });
  if (finance?.failed30) attention.push({ kind: 'payment', title: `${finance.failed30} failed payment${finance.failed30 === 1 ? '' : 's'} in 30 days`, detail: 'Check them in Payments', href: '/payments' });
  const meRow = ctx.userId ? (await db.query<{ full_name: string; title: string }>('SELECT full_name, title FROM staff_accounts WHERE user_id = $1', [ctx.userId]))[0] : undefined;
  const me = { fullName: meRow?.full_name ?? '', title: meRow?.title ?? '' };
  return { market: { name: market?.name ?? '', currency: market?.currency_code.trim() ?? '' }, me, business, membership, experiences, concierge, maison, businessHub, community, qera, lifestyle, finance, content, activity, attention, generatedAt: new Date().toISOString() };
}
