'use client';

/** The executive membership dashboard: who holds what, what is coming, what it earns, and the international picture. */
import Link from 'next/link';
import { formatMoney, MEMBERSHIP_CATEGORY_COPY } from '@quintara/domain';
import type { MembershipCategory, MembershipDashboard } from '@quintara/domain';
import { Loaded, useLoad } from '@/lib/admin';

const pct = (n: number | null) => (n === null ? '—' : `${n}%`);

export default function MembershipDashboardPage() {
  const d = useLoad((a) => a.call<MembershipDashboard>('GET', '/membership/dashboard'), []);
  return (
    <>
      <div className="ph"><div><p className="kick">Membership</p><h1>Membership Management Centre</h1><p className="lede">Access, Plus, Passport, Private Residency, Private (Emerald, Platinum, Obsidian), Corporate and the Charter Members. Proposed terms stay drafts until management approves them.</p></div>
        <div className="row"><Link className="btn sm" href="/membership/catalogue">Catalogue</Link><Link className="btn ghost sm" href="/membership/people">People</Link><Link className="btn ghost sm" href="/membership/simulator">Simulator</Link></div>
      </div>
      <Loaded state={d}>{(x) => <>
        <div className="stats">
          <div className="stat"><span>Registered users</span><b>{x.registeredUsers}</b><small>{x.paying} paying in the last year</small></div>
          <div className="stat"><span>Active memberships</span><b>{x.activeMemberships}</b><small>{x.complimentary} complimentary · {x.charterMembers} Charter Members</small></div>
          <div className="stat"><span>Active Passports</span><b>{x.activePassports}</b><small>{x.activeResidency} Private Residency · {x.corporateAccounts} corporate</small></div>
          <div className="stat"><span>Membership revenue</span><b>{formatMoney(x.revenue.last30Minor, x.revenue.currency)}</b><small>last 30 days · {formatMoney(x.revenue.yearMinor, x.revenue.currency)} this year</small></div>
          <div className="stat"><span>Applications</span><b>{x.applications.open}</b><small>open · approval rate {pct(x.applications.approvalRate)}</small></div>
          <div className="stat"><span>Renewals and retention</span><b>{x.renewals30}</b><small>renewed in 30 days · retention {pct(x.retention)} · {x.expiringIn30} expiring · {x.cancellations30} cancelled</small></div>
        </div>
        <div className="two">
          <section className="card"><div className="card-h"><h3>By category</h3></div>
            <table><tbody>{Object.entries(x.byCategory).map(([k, v]) => <tr key={k}><td>{MEMBERSHIP_CATEGORY_COPY[k as MembershipCategory]?.name ?? k}</td><td className="num">{v}</td></tr>)}</tbody></table>
            <div className="card-h"><h3>Private club tiers</h3></div>
            <table><tbody>{Object.entries(x.byTier).map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{v}</td></tr>)}</tbody></table>
            <div className="card-h"><h3>Revenue this year</h3></div>
            <table><tbody>{Object.entries(x.revenue.byCategory).map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{formatMoney(v, x.revenue.currency)}</td></tr>)}</tbody></table>
            <p className="muted small">Catalogue: {x.catalogue.active} on sale · {x.catalogue.approved} approved · {x.catalogue.draft} drafts. Conversions: {x.conversions}.</p>
          </section>
          <section className="card"><div className="card-h"><h3>International membership</h3></div>
            <table><thead><tr><th>Package</th><th>Sold</th><th>Revenue</th></tr></thead><tbody>{x.international.byPackage.map((p) => <tr key={p.name}><td>{p.name}</td><td className="num">{p.count}</td><td className="num">{formatMoney(p.revenueMinor, 'ZAR')}</td></tr>)}</tbody></table>
            <p className="small">Extension rate {pct(x.international.extensionRate)} · average {x.international.averageDays ?? '—'} days · {x.international.conversionToAnnual} converted to annual membership</p>
            <div className="card-h"><h3>Arriving in the next 30 days</h3></div>
            {x.upcomingArrivals.length ? <table><tbody>{x.upcomingArrivals.map((a, i) => <tr key={i}><td>{a.name}</td><td>{a.product}</td><td>{a.arrival}</td></tr>)}</tbody></table> : <p className="note">No arrivals booked.</p>}
            <div className="card-h"><h3>Channels</h3></div>
            <table><tbody>{x.international.channels.map((c) => <tr key={c.name}><td>{c.name}</td><td className="num">{c.count}</td></tr>)}{x.international.countries.map((c) => <tr key={`c-${c.name}`}><td>From {c.name}</td><td className="num">{c.count}</td></tr>)}</tbody></table>
          </section>
        </div>
      </>}</Loaded>
    </>
  );
}
