'use client';

/**
 * The Overview: everything going on at Quintara in the city being worked in, counted by the API when the page is
 * opened (GET /admin/v1/dashboard). What needs someone first, then the last seven days as they happened, then a card
 * for each part of the house: business, membership, experiences, concierge, lifestyle, Maison, QÉRA, the community,
 * money and content. Each part appears only for the roles that may see it, and links to where the work is done.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { StaffDashboard } from '@quintara/api-client';
import { fmtAmount as money, fmtDate, Loaded, useAdmin, useLoad } from '@/lib/admin';

/** "Up 12% on the 30 days before", or a plain word when there is nothing to compare with. */
const change = (now: number, before: number) => {
  if (!before) return now ? 'New this period' : 'No change';
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? 'Level with the 30 days before' : `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% on the 30 days before`;
};
const ago = (iso: string) => {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 60) return minutes <= 1 ? 'Just now' : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'Yesterday' : `${days} days ago`;
};
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };

const ICON: Record<string, string> = {
  application: 'M12 12.1a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2ZM5 20c.4-3.9 3.2-6.4 7-6.4s6.6 2.5 7 6.4',
  request: 'M4 17h16M6 17a6 6 0 0 1 12 0M12 8V6.5M10 6.5h4',
  booking: 'M4 5.5h16v14.5H4zM4 10h16M8.5 3.5v4M15.5 3.5v4',
  business: 'M4 8h16v11H4zM9 8V5.5h6V8M4 13h16',
  report: 'M12 4 3 20h18zM12 10v4.5M12 17.2v.3',
  payment: 'M3.5 6.5h17v11h-17zM3.5 10h17M7 14.5h4',
  order: 'M5.5 8h13l-1 12.5h-11zM9 8V6.5a3 3 0 0 1 6 0V8',
  guest: 'M12 12.1a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2ZM5 20c.4-3.9 3.2-6.4 7-6.4M17 15v6M14 18h6',
  partner: 'M3 12.5 7 8.5l3 1.5 2.5-2 4.5 1 4 3.5M7 8.5l-4 4 5 5 1.5-1.5M21 12.5l-6 5.5',
  qera: 'M12 3.5l1.9 6.6 6.6 1.9-6.6 1.9L12 20.5l-1.9-6.6L3.5 12l6.6-1.9z',
  money: 'M4 18V9M10 18V5M16 18v-7M21 20H3',
  members: 'M9 11.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM3.5 19c.9-3 3-4.5 5.5-4.5s4.6 1.5 5.5 4.5M16.5 10.5a2.6 2.6 0 1 0 0-5.2M16 13.5c2.3 0 4 1.3 4.8 3.8',
  content: 'M4 5h16v14H4zM4 15l4.5-4.5 4 4 2.5-2.5L20 17',
  lifestyle: 'M4 17h16M6 17a6 6 0 0 1 12 0M12 8V6.5M10 6.5h4',
};
const Ic = ({ name }: { name: string }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[name] ?? ICON.qera} /></svg>;

/** One figure: big number, what it counts, and (optionally) a line of context. Leads to the page where it is handled. */
function Fig({ href, value, label, detail, alert }: { href: string; value: string | number; label: string; detail?: string; alert?: boolean }) {
  return <Link className={`fig${alert ? ' alert' : ''}`} href={href}><b>{value}</b><span>{label}</span>{detail ? <small>{detail}</small> : null}</Link>;
}

/** A part of the house: its mark, its name, a link to its page, and its figures. */
function Card({ icon, title, href, linkLabel, children, wide }: { icon: string; title: string; href: string; linkLabel: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`ov-card${wide ? ' wide' : ''}`} aria-label={title}>
      <header><span className="mark"><Ic name={icon} /></span><h2>{title}</h2><Link className="more" href={href}>{linkLabel} <span aria-hidden="true">→</span></Link></header>
      {children}
    </section>
  );
}

export default function OverviewPage() {
  const state = useLoad((api) => api.getDashboard());
  const { market } = useAdmin();
  return (
    <>
      <div className="ov-head">
        <div>
          <p className="kick">{greeting()}</p>
          <h1>Today at Quintara</h1>
          <p className="lede">Everything happening in {market?.name ?? 'the city you are working in'}, as it stands now. What you do here appears in the member apps straight away.</p>
        </div>
        <p className="ov-date">{new Date().toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
      </div>
      <Loaded state={state}>{(d) => <Overview d={d} />}</Loaded>
    </>
  );
}

function Overview({ d }: { d: StaffDashboard }) {
  const cur = d.market.currency;
  const nothing = !d.business && !d.membership && !d.experiences && !d.concierge && !d.maison && !d.businessHub && !d.community && !d.qera && !d.lifestyle && !d.finance && !d.content;
  // The headline row: what is waiting, then the house's size and money. Each only for the roles it concerns.
  const top: [href: string, value: string | number, label: string, alert?: boolean][] = [
    ...(d.membership ? [['/applications', d.membership.applicationsToReview, 'Applications to review', d.membership.applicationsToReview > 0] as const] : []),
    ...(d.businessHub ? [['/business', d.businessHub.toReview, 'Opportunities to review', d.businessHub.toReview > 0] as const] : []),
    ...(d.concierge ? [['/concierge', d.concierge.openRequests, 'Requests with the desk', d.concierge.newRequests > 0] as const] : []),
    ...(d.experiences ? [['/experiences', d.experiences.awaitingDecision, 'Bookings to decide', d.experiences.awaitingDecision > 0] as const] : []),
    ...(d.maison ? [['/orders', d.maison.toProcess + d.maison.preparing, 'Orders to dispatch', d.maison.toProcess > 0] as const] : []),
    ...(d.membership ? [['/members', d.membership.activeMembers, 'Active members'] as const] : []),
    ...(d.business ? [['/insights', money(d.business.revenueMinor, cur), 'Received, last 30 days'] as const] : []),
  ].map((x) => [...x] as [string, string | number, string, boolean?]);

  return (
    <>
      {top.length ? <div className="ov-top">{top.map(([href, value, label, alert]) => <Fig key={label} href={href} value={value} label={label} alert={alert} />)}</div> : null}

      {!nothing ? (
        <div className="ov-split">
          <section className="ov-card attention" aria-labelledby="attention-title">
            <header><span className="mark"><Ic name="report" /></span><h2 id="attention-title">Needs attention</h2>{d.attention.length ? <span className="chip gold">{d.attention.length}</span> : null}</header>
            {d.attention.length ? (
              <ul className="ov-list">{d.attention.map((x, i) => (
                <li key={`${x.href}-${i}`}><Link href={x.href}><span className="lead"><Ic name={x.kind} /></span><span className="txt"><b>{x.title}</b><span>{x.detail}</span></span><span className="go" aria-hidden="true">→</span></Link></li>
              ))}</ul>
            ) : <p className="ov-empty">Nothing is waiting on you. Well done.</p>}
          </section>
          <section className="ov-card" aria-labelledby="activity-title">
            <header><span className="mark"><Ic name="qera" /></span><h2 id="activity-title">The last seven days</h2></header>
            {d.activity.length ? (
              <ol className="ov-feed">{d.activity.map((a, i) => (
                <li key={`${a.at}-${i}`}><span className={`dot k-${a.kind}`} aria-hidden="true"><Ic name={a.kind} /></span><Link href={a.href}>{a.text}</Link><time dateTime={a.at}>{ago(a.at)}</time></li>
              ))}</ol>
            ) : <p className="ov-empty">A quiet week: nothing new in the parts of the house you look after.</p>}
          </section>
        </div>
      ) : null}

      <div className="ov-grid">
        {d.businessHub ? (
          <Card icon="business" title="Business" href="/business" linkLabel="Open Business" wide>
            <div className="figs">
              <Fig href="/business" value={d.businessHub.toReview} label="Opportunities to review" alert={d.businessHub.toReview > 0} detail="Submitted by members, not yet live" />
              <Fig href="/business" value={d.businessHub.live} label="Live opportunities" detail={`${d.businessHub.publishedThisWeek} posted this week`} />
              <Fig href="/business" value={d.businessHub.introductionsWaiting} label="Introductions to arrange" alert={d.businessHub.introductionsWaiting > 0} detail={`${d.businessHub.introductionsMade30} made in 30 days`} />
              <Fig href="/business" value={d.businessHub.enquiriesOpen} label="Relationship manager enquiries" detail={`${d.businessHub.updatesPublished30} updates published in 30 days`} />
            </div>
            {d.businessHub.latest.length ? (
              <ul className="ov-rows">{d.businessHub.latest.map((l) => (
                <li key={l.id}><Link href="/business"><b>{l.title}</b><span className="chip">{l.kind}</span><span className={`chip ${l.status === 'published' ? 'ok' : l.status === 'pending' ? 'gold' : ''}`}>{({ pending: 'To review', published: 'Live', declined: 'Declined', closed: 'Closed' } as Record<string, string>)[l.status] ?? l.status}</span><small>{ago(l.createdAt)}</small></Link></li>
              ))}</ul>
            ) : <p className="ov-empty">No member opportunities yet.</p>}
          </Card>
        ) : null}

        {d.business ? (
          <Card icon="money" title={`The last 30 days in ${d.market.name}`} href="/insights" linkLabel="Insights" wide>
            <div className="figs">
              <Fig href="/insights" value={money(d.business.revenueMinor, cur)} label="Revenue received" detail={change(d.business.revenueMinor, d.business.revenuePrevMinor)} />
              <Fig href="/insights" value={d.business.newMembers} label="Members joined" detail={change(d.business.newMembers, d.business.newMembersPrev)} />
              <Fig href="/insights" value={d.business.bookings} label="Experience bookings" detail={change(d.business.bookings, d.business.bookingsPrev)} />
              <Fig href="/insights" value={d.business.orders} label="Maison orders" detail={change(d.business.orders, d.business.ordersPrev)} />
            </div>
            {d.business.revenueBySource.length ? (
              <div className="ov-bars" role="list" aria-label="Revenue by source">
                {d.business.revenueBySource.map((s) => {
                  const total = d.business!.revenueBySource.reduce((a, b) => a + b.totalMinor, 0) || 1;
                  return <div key={s.label} role="listitem"><span>{s.label}</span><i style={{ width: `${Math.max(2, Math.round((s.totalMinor / total) * 100))}%` }} /><b>{money(s.totalMinor, cur)}</b></div>;
                })}
              </div>
            ) : <p className="ov-empty">No payments were received in these 30 days.</p>}
          </Card>
        ) : null}

        {d.membership ? (
          <Card icon="members" title="Membership" href="/members" linkLabel="Members">
            <div className="figs">
              <Fig href="/applications" value={d.membership.applicationsToReview} label="Applications to review" alert={d.membership.applicationsToReview > 0} />
              <Fig href="/members" value={d.membership.activeMembers} label="Active members" detail={d.membership.suspendedMembers ? `${d.membership.suspendedMembers} suspended` : undefined} />
              <Fig href="/applications" value={d.membership.awaitingPayment} label="Approved, awaiting payment" />
              <Fig href="/members" value={d.membership.renewalsDue30} label="Terms ending in 30 days" />
            </div>
          </Card>
        ) : null}

        {d.community ? (
          <Card icon="guest" title="The community" href="/members" linkLabel="Members">
            <div className="figs">
              <Fig href="/members" value={d.community.reportsOpen} label="Member reports open" alert={d.community.reportsOpen > 0} />
              <Fig href="/members" value={d.community.guests} label="Guest accounts" detail={`${d.community.newGuests30} new in 30 days`} />
              <Fig href="/members" value={d.community.connectionsMade30} label="Connections made, 30 days" />
              <Fig href="/members" value={d.community.cityInterest} label="Interested in cities to come" />
            </div>
          </Card>
        ) : null}

        {d.experiences ? (
          <Card icon="booking" title="Experiences" href="/experiences" linkLabel="Experiences" wide>
            <div className="figs">
              <Fig href="/experiences" value={d.experiences.upcoming} label="Upcoming" />
              <Fig href="/experiences" value={`${d.experiences.seatsBooked} / ${d.experiences.seatsTotal}`} label="Seats taken" />
              <Fig href="/experiences" value={d.experiences.full} label="Full" />
              <Fig href="/experiences" value={d.experiences.awaitingDecision} label="Bookings to decide" alert={d.experiences.awaitingDecision > 0} detail="Applied or on the waiting list" />
            </div>
            {d.experiences.next.length ? (
              <ul className="ov-rows">{d.experiences.next.map((e) => (
                <li key={e.id}><Link href={`/experiences/${e.id}`}><b>{e.title}</b><small>{fmtDate(e.startsAt)}</small><span className="meter" aria-label={`${e.seatsTaken} of ${e.capacity} seats`}><i style={{ width: `${Math.min(100, Math.round((e.seatsTaken / Math.max(1, e.capacity)) * 100))}%` }} /></span><small>{e.seatsTaken} of {e.capacity}</small></Link></li>
              ))}</ul>
            ) : <p className="ov-empty">No experiences are published for the coming weeks.</p>}
          </Card>
        ) : null}

        {d.concierge ? (
          <Card icon="request" title="Concierge" href="/concierge" linkLabel="Concierge">
            <div className="figs">
              <Fig href="/concierge" value={d.concierge.newRequests} label="New requests" alert={d.concierge.newRequests > 0} detail={`${d.concierge.openRequests} open in all`} />
              <Fig href="/services" value={d.concierge.openServiceRequests} label="Service requests to arrange" />
              <Fig href="/services" value={d.concierge.partnerBookingsWaiting} label="Partner bookings awaiting an answer" />
            </div>
          </Card>
        ) : null}

        {d.lifestyle ? (
          <Card icon="lifestyle" title="Lifestyle" href="/partners" linkLabel="Partners">
            <div className="figs">
              <Fig href="/partners" value={d.lifestyle.partnersLive} label="Partners live" />
              <Fig href="/services" value={d.lifestyle.servicesLive} label="Services live" />
              <Fig href="/partners" value={d.lifestyle.redemptions30} label="Privileges used, 30 days" />
              <Fig href="/services" value={d.lifestyle.partnerBookings30} label="Partner bookings, 30 days" />
            </div>
          </Card>
        ) : null}

        {d.qera ? (
          <Card icon="qera" title="QÉRA" href="/qera" linkLabel="Control Centre">
            <div className="figs">
              <Fig href="/qera" value={d.qera.activePeople7} label="People talking to QÉRA, 7 days" detail={`${d.qera.messages7} messages${d.qera.whatsappShare7 ? `, ${d.qera.whatsappShare7}% on WhatsApp` : ''}`} />
              <Fig href="/qera" value={d.qera.escalationsOpen} label="Handed to the desk, open" alert={d.qera.escalationsOpen > 0} />
              <Fig href="/qera" value={d.qera.actionsConfirmed30} label="Actions confirmed, 30 days" />
              <Fig href="/qera" value={d.qera.notHelpful30} label="Answers rated unhelpful" alert={d.qera.notHelpful30 > 0} />
            </div>
          </Card>
        ) : null}

        {d.maison ? (
          <Card icon="order" title="Maison Quintara" href="/orders" linkLabel="Orders">
            <div className="figs">
              <Fig href="/orders" value={d.maison.toProcess} label="Paid, to process" alert={d.maison.toProcess > 0} />
              <Fig href="/orders" value={d.maison.preparing} label="Being prepared" />
              <Fig href="/orders" value={d.maison.withCourier} label="With the courier" />
            </div>
          </Card>
        ) : null}

        {d.finance ? (
          <Card icon="payment" title="Payments" href="/payments" linkLabel="Payments">
            <div className="figs">
              <Fig href="/payments" value={d.finance.failed30} label="Failed, 30 days" alert={d.finance.failed30 > 0} />
              <Fig href="/payments" value={d.finance.pending} label="Pending" />
              <Fig href="/payments" value={d.finance.refunded30} label="Refunded, 30 days" />
            </div>
          </Card>
        ) : null}

        {d.content ? (
          <Card icon="content" title="Content" href="/announcements" linkLabel="Announcements">
            <div className="figs">
              <Fig href="/announcements" value={d.content.announcementsLive} label="Announcements showing" />
              <Fig href="/tv" value={d.content.episodesLive} label="TV episodes live" detail={d.content.comingSoon ? `${d.content.comingSoon} coming soon` : undefined} />
              <Fig href="/tv" value={d.content.tvViewers30} label="Members watching, 30 days" />
            </div>
          </Card>
        ) : null}
      </div>

      {nothing ? <p className="note">Your role has no figures on this page. Use the menu to reach your work.</p> : null}
      <p className="muted ov-foot">Counted {new Date(d.generatedAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}. Figures are counts and totals: no member is named.</p>
    </>
  );
}
