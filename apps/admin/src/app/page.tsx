'use client';

/**
 * The Overview, as the approved mockup: a greeting with the way to the desk and to check-in, the four figures that
 * matter most, revenue by month beside what needs attention, then what is coming up beside QÉRA today. Below, a card
 * for each other part of the house: Business, membership and the community, lifestyle, Maison, payments and content.
 * Everything is counted by the API when the page opens (GET /admin/v1/dashboard), each part only for the roles that
 * may see it, and each figure leads to the page where it is handled.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { StaffDashboard } from '@quintara/api-client';
import { fmtAmount as money, Loaded, useAdmin, useCan, useLoad } from '@/lib/admin';
import { Icon, QMark } from '@/components/shell';
import type { IconName } from '@/components/shell';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const pct = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 100) : null);
const ago = (iso: string) => {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 60) return minutes <= 1 ? 'Just now' : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'Yesterday' : `${days} days ago`;
};
/** "R 668k", for the chart's axis and its label. */
const compact = (minor: number, cur: string) => { const v = minor / 100; const sym = cur === 'ZAR' || !cur ? 'R ' : `${cur} `; return v >= 1_000_000 ? `${sym}${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}m` : v >= 1000 ? `${sym}${Math.round(v / 1000)}k` : `${sym}${Math.round(v)}`; };
const today = () => { const d = new Date(); return `${d.toLocaleDateString('en-ZA', { weekday: 'long' })} ${d.getDate()} ${d.toLocaleDateString('en-ZA', { month: 'long' })}`; };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const ATT_ICON: Record<StaffDashboard['attention'][number]['kind'], IconName> = { application: 'inbox', request: 'bell', booking: 'cal', business: 'brief', report: 'shield', payment: 'refresh' };
const FEED_ICON: Record<StaffDashboard['activity'][number]['kind'], IconName> = { business: 'brief', application: 'inbox', booking: 'cal', order: 'box', request: 'bell', report: 'shield', guest: 'users', partner: 'building' };

function Change({ now, before, unit = 'on the 30 days before' }: { now: number; before: number; unit?: string }) {
  const p = pct(now, before);
  if (p === null) return <span className="d">{now ? 'New this period' : 'Nothing yet this period'}</span>;
  return <span className="d"><b className={p < 0 ? 'dn' : ''}>{p > 0 ? '+' : ''}{p}%</b> {unit}</span>;
}

function Kpi({ href, icon, label, value, children }: { href: string; icon: IconName; label: string; value: ReactNode; children?: ReactNode }) {
  return <Link className="kpi" href={href}><span className="lb"><Icon name={icon} />{label}</span><span className="v">{value}</span>{children}</Link>;
}

/** A small figure inside a card. */
function Fig({ href, value, label, detail, alert }: { href: string; value: ReactNode; label: string; detail?: string; alert?: boolean }) {
  return <Link className={`fig${alert ? ' alert' : ''}`} href={href}><b>{value}</b><span>{label}</span>{detail ? <small>{detail}</small> : null}</Link>;
}

export default function OverviewPage() {
  const state = useLoad((api) => api.getDashboard());
  return <Loaded state={state}>{(d) => <Overview d={d} />}</Loaded>;
}

function Overview({ d }: { d: StaffDashboard }) {
  const { market, markets } = useAdmin();
  const canCheckIn = useCan('admin.bookings.manage');
  const cur = d.market.currency;
  const first = d.me.fullName.split(/\s+/)[0];
  const cities = markets.filter((m) => m.isOpen).map((m) => m.name);
  const nothing = !d.business && !d.membership && !d.experiences && !d.concierge && !d.maison && !d.businessHub && !d.community && !d.qera && !d.lifestyle && !d.finance && !d.content;
  const months = d.business?.revenueByMonth ?? [];
  const top = Math.max(1, ...months.map((m) => m.totalMinor));
  const scale = (() => { const raw = top * 1.15, step = 10 ** Math.floor(Math.log10(raw)); return Math.ceil(raw / step) * step; })();

  return (
    <>
      <section className="hello" aria-labelledby="hello-title">
        <div>
          <p className="kick">{today()}</p>
          <h1 id="hello-title">{greeting()}{first ? `, ${first}` : ''}.</h1>
          <p>Here is the house{market ? ` in ${market.name}` : cities.length ? ` across ${cities.join(', ')}` : ''}.{d.qera ? ` QÉRA has talked with ${d.qera.activePeople7} ${d.qera.activePeople7 === 1 ? 'person' : 'people'} this week and handed ${d.qera.escalationsOpen} to the desk.` : ''}</p>
        </div>
        <div className="row">
          {d.concierge ? <Link className="btn gold" href="/concierge"><Icon name="bell" />Open the desk</Link> : null}
          {canCheckIn ? <Link className="btn ghost" href="/check-in"><Icon name="scan" />Check-in</Link> : null}
        </div>
      </section>

      {nothing ? <p className="note">Your role has no figures on this page. Use the menu to reach your work.</p> : null}

      <div className="grid g4 kpis">
        {d.membership ? (
          <Kpi href="/members" icon="users" label="Members" value={d.membership.activeMembers.toLocaleString('en-ZA')}>
            {d.business ? <span className="d"><b>+{d.business.newMembers}</b> in 30 days</span> : <span className="d">{d.membership.renewalsDue30} terms ending in 30 days</span>}
          </Kpi>
        ) : null}
        {d.membership ? (
          <Kpi href="/applications" icon="inbox" label="Applications" value={d.membership.applicationsToReview}>
            <span className="d">{d.membership.awaitingPayment} approved, awaiting payment</span>
          </Kpi>
        ) : null}
        {d.business ? (
          <Kpi href="/insights" icon="cal" label="Bookings, 30 days" value={d.business.bookings}><Change now={d.business.bookings} before={d.business.bookingsPrev} /></Kpi>
        ) : d.experiences ? (
          <Kpi href="/experiences" icon="cal" label="Seats taken" value={`${d.experiences.seatsBooked} / ${d.experiences.seatsTotal}`}><span className="d">{d.experiences.upcoming} upcoming experiences</span></Kpi>
        ) : null}
        {d.business ? (
          <Kpi href="/insights" icon="card" label="Revenue, 30 days" value={money(d.business.revenueMinor, cur)}><Change now={d.business.revenueMinor} before={d.business.revenuePrevMinor} /></Kpi>
        ) : d.maison ? (
          <Kpi href="/orders" icon="bag" label="Maison orders to dispatch" value={d.maison.toProcess + d.maison.preparing}><span className="d">{d.maison.withCourier} with the courier</span></Kpi>
        ) : null}
        {!d.membership && d.concierge ? <Kpi href="/concierge" icon="bell" label="Concierge requests" value={d.concierge.openRequests}><span className="d">{d.concierge.newRequests} new</span></Kpi> : null}
        {!d.membership && d.businessHub ? <Kpi href="/business" icon="brief" label="Opportunities to review" value={d.businessHub.toReview}><span className="d">{d.businessHub.live} live</span></Kpi> : null}
      </div>

      {!nothing ? (
        <div className="grid g21">
          {d.business ? (
            <section className="card" aria-labelledby="rev-title">
              <div className="card-h"><h3 id="rev-title">Revenue by month</h3><span className="tag plain">Experiences, Maison and membership</span></div>
              {months.length ? (
                <div className="bars" role="img" aria-label={`Revenue by month: ${months.map((m) => `${m.label} ${money(m.totalMinor, cur)}`).join(', ')}`}>
                  <div className="bars-axis" aria-hidden="true"><span>{compact(scale, cur)}</span><span>{compact(scale / 2, cur)}</span><span>0</span></div>
                  <div className="bars-plot">
                    {months.map((m, i) => (
                      <div className={`bar${i === months.length - 1 ? ' now' : ''}`} key={m.label} title={`${m.label}: ${money(m.totalMinor, cur)}`}>
                        {i === months.length - 1 ? <b>{compact(m.totalMinor, cur)}</b> : null}
                        <i style={{ height: `${Math.max(1.5, (m.totalMinor / scale) * 100)}%` }} />
                        <small>{m.label.replace(/\s\d{4}$/, '')}</small>
                      </div>
                    ))}
                  </div>
                </div>
              ) : <p className="empty">No payments in these months yet.</p>}
            </section>
          ) : d.experiences ? (
            <ComingUp d={d} />
          ) : <span />}
          <section className="card" aria-labelledby="att-title">
            <div className="card-h"><h3 id="att-title">Needs your attention</h3></div>
            {d.attention.length ? (
              <div className="att">{d.attention.map((x, i) => (
                <Link key={`${x.href}-${i}`} href={x.href}>
                  <span className={`ai${x.kind === 'payment' || x.kind === 'report' ? ' bad' : ''}`}><Icon name={ATT_ICON[x.kind]} /></span>
                  <span><b>{x.title}</b><small>{x.detail}</small></span><Icon name="arrow" />
                </Link>
              ))}</div>
            ) : <p className="empty">Nothing is waiting on you.</p>}
          </section>
        </div>
      ) : null}

      {d.business && d.experiences ? (
        <div className="grid g21">
          <ComingUp d={d} />
          <QeraToday d={d} />
        </div>
      ) : d.qera || d.activity.length ? (
        <div className="grid g21"><QeraToday d={d} /><span /></div>
      ) : null}

      {d.businessHub ? (
        <section className="card" aria-labelledby="biz-title">
          <div className="card-h"><span className="mark"><Icon name="brief" /></span><h3 id="biz-title">Business</h3><Link className="btn ghost sm" href="/business">Open Business</Link></div>
          <div className="figs">
            <Fig href="/business" value={d.businessHub.toReview} label="Opportunities to review" alert={d.businessHub.toReview > 0} detail="Submitted by members, not yet live" />
            <Fig href="/business" value={d.businessHub.live} label="Live opportunities" detail={`${d.businessHub.publishedThisWeek} posted this week`} />
            <Fig href="/business" value={d.businessHub.introductionsWaiting} label="Introductions to arrange" alert={d.businessHub.introductionsWaiting > 0} detail={`${d.businessHub.introductionsMade30} made in 30 days`} />
            <Fig href="/business" value={d.businessHub.enquiriesOpen} label="Relationship manager enquiries" detail={`${d.businessHub.updatesPublished30} updates in 30 days`} />
          </div>
          {d.businessHub.latest.length ? (
            <div className="rows">{d.businessHub.latest.map((l) => (
              <Link key={l.id} href="/business"><span className="ai"><Icon name="brief" /></span><span><b>{l.title}</b><small>{l.kind} · {ago(l.createdAt)}</small></span>
                <span className={`tag ${l.status === 'published' ? 'ok' : l.status === 'pending' ? 'warn' : ''}`}>{({ pending: 'To review', published: 'Live', declined: 'Declined', closed: 'Closed' } as Record<string, string>)[l.status] ?? l.status}</span></Link>
            ))}</div>
          ) : <p className="empty">No member opportunities yet.</p>}
        </section>
      ) : null}

      <div className="grid g2">
        {d.membership ? (
          <Section icon="users" title="Membership" href="/members" more="Members">
            <Fig href="/applications" value={d.membership.applicationsToReview} label="Applications to review" alert={d.membership.applicationsToReview > 0} />
            <Fig href="/members" value={d.membership.activeMembers} label="Active members" detail={d.membership.suspendedMembers ? `${d.membership.suspendedMembers} suspended` : undefined} />
            <Fig href="/applications" value={d.membership.awaitingPayment} label="Approved, awaiting payment" />
            <Fig href="/members" value={d.membership.renewalsDue30} label="Terms ending in 30 days" />
          </Section>
        ) : null}
        {d.community ? (
          <Section icon="users" title="The community" href="/members" more="Members">
            <Fig href="/members" value={d.community.reportsOpen} label="Member reports open" alert={d.community.reportsOpen > 0} />
            <Fig href="/members" value={d.community.guests} label="Guest accounts" detail={`${d.community.newGuests30} new in 30 days`} />
            <Fig href="/members" value={d.community.connectionsMade30} label="Connections made, 30 days" />
            <Fig href="/members" value={d.community.cityInterest} label="Waiting for new cities" />
          </Section>
        ) : null}
        {d.concierge ? (
          <Section icon="bell" title="Concierge" href="/concierge" more="Concierge">
            <Fig href="/concierge" value={d.concierge.newRequests} label="New requests" alert={d.concierge.newRequests > 0} detail={`${d.concierge.openRequests} open in all`} />
            <Fig href="/services" value={d.concierge.openServiceRequests} label="Service requests to arrange" />
            <Fig href="/services" value={d.concierge.partnerBookingsWaiting} label="Partner bookings awaiting an answer" />
          </Section>
        ) : null}
        {d.lifestyle ? (
          <Section icon="building" title="Lifestyle" href="/partners" more="Partners">
            <Fig href="/partners" value={d.lifestyle.partnersLive} label="Partners live" />
            <Fig href="/services" value={d.lifestyle.servicesLive} label="Services live" />
            <Fig href="/partners" value={d.lifestyle.redemptions30} label="Privileges used, 30 days" />
            <Fig href="/services" value={d.lifestyle.partnerBookings30} label="Partner bookings, 30 days" />
          </Section>
        ) : null}
        {d.maison ? (
          <Section icon="box" title="Maison Quintara" href="/orders" more="Orders">
            <Fig href="/orders" value={d.maison.toProcess} label="Paid, to process" alert={d.maison.toProcess > 0} />
            <Fig href="/orders" value={d.maison.preparing} label="Being prepared" />
            <Fig href="/orders" value={d.maison.withCourier} label="With the courier" />
          </Section>
        ) : null}
        {d.finance ? (
          <Section icon="card" title="Payments" href="/payments" more="Payments">
            <Fig href="/payments" value={d.finance.failed30} label="Failed, 30 days" alert={d.finance.failed30 > 0} />
            <Fig href="/payments" value={d.finance.pending} label="Pending" />
            <Fig href="/payments" value={d.finance.refunded30} label="Refunded, 30 days" />
          </Section>
        ) : null}
        {d.content ? (
          <Section icon="image" title="Media and content" href="/announcements" more="Announcements">
            <Fig href="/announcements" value={d.content.announcementsLive} label="Announcements showing" />
            <Fig href="/tv" value={d.content.episodesLive} label="TV episodes live" detail={d.content.comingSoon ? `${d.content.comingSoon} coming soon` : undefined} />
            <Fig href="/tv" value={d.content.tvViewers30} label="Members watching, 30 days" />
          </Section>
        ) : null}
      </div>
      <p className="foot-note">Counted {new Date(d.generatedAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}. Figures are counts and totals; the activity names no member.</p>
    </>
  );
}

function Section({ icon, title, href, more, children }: { icon: IconName; title: string; href: string; more: string; children: ReactNode }) {
  return (
    <section className="card" aria-label={title}>
      <div className="card-h"><span className="mark"><Icon name={icon} /></span><h3>{title}</h3><Link className="btn ghost sm" href={href}>{more}</Link></div>
      <div className="figs">{children}</div>
    </section>
  );
}

/** What is coming up: the next experiences, with their photograph and how full each is. */
function ComingUp({ d }: { d: StaffDashboard }) {
  const e = d.experiences!;
  return (
    <section className="card" aria-labelledby="next-title">
      <div className="card-h"><h3 id="next-title">Coming up</h3><Link className="btn ghost sm" href="/experiences">All experiences</Link></div>
      {e.next.length ? (
        <div className="next">{e.next.map((x) => (
          <Link key={x.id} href={`/experiences/${x.id}`}>
            {x.cover ? <img className="thumb" src={`${API_URL}${x.cover}?w=160`} alt="" /> : <span className="thumb" aria-hidden="true"><Icon name="cal" /></span>}
            <span className="nx"><b>{x.title}</b><small>{new Date(x.startsAt).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}{x.area ? ` · ${x.area}` : ''}</small>
              <span className="cap"><i style={{ width: `${Math.min(100, Math.round((x.seatsTaken / Math.max(1, x.capacity)) * 100))}%` }} /></span></span>
            <span className="num"><b>{x.seatsTaken}/{x.capacity}</b><small>booked</small></span>
          </Link>
        ))}</div>
      ) : <p className="empty">No experiences are published for the coming weeks.</p>}
    </section>
  );
}

/** QÉRA today, and the house's recent activity (nobody named). */
function QeraToday({ d }: { d: StaffDashboard }) {
  return (
    <section className="card" aria-labelledby="qera-title">
      <div className="card-h"><QMark size={36} /><h3 id="qera-title">{d.qera ? 'QÉRA this week' : 'Recent activity'}</h3>{d.qera ? <Link className="btn ghost sm" href="/qera">Control centre</Link> : null}</div>
      {d.qera ? (
        <div className="grid g2 qfigs">
          {([[d.qera.activePeople7, 'People talking to QÉRA'], [d.qera.messages7, 'Messages'], [d.qera.escalationsOpen, 'Handed to the desk'], [d.qera.notHelpful30, 'Rated unhelpful, 30 days']] as const).map(([v, l]) => (
            <div key={l}><b>{v}</b><small>{l}</small></div>
          ))}
        </div>
      ) : null}
      <h4 className="feed-h">{d.qera ? 'Recent activity' : 'The last seven days'}</h4>
      {d.activity.length ? (
        <ul className="feed">{d.activity.slice(0, 8).map((a, i) => (
          <li key={`${a.at}-${i}`}><Icon name={FEED_ICON[a.kind]} /><Link href={a.href}>{a.text}</Link><time dateTime={a.at}>{ago(a.at)}</time></li>
        ))}</ul>
      ) : <p className="muted small">A quiet week: nothing new in the parts of the house you look after.</p>}
    </section>
  );
}
