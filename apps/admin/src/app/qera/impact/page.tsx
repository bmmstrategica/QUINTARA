'use client';

/**
 * QÉRA impact. The primary measure is completed real-world responsibilities per active user: bookings confirmed,
 * services completed, problems resolved, responsibilities done and Command steps completed. Counted, never assumed.
 */
import { useState } from 'react';
import type { QeraImpact } from '@quintara/domain';
import { Loaded, useLoad } from '@/lib/admin';

const pct = (n: number | null) => (n === null ? '—' : `${n}%`);
const hours = (m: number) => (m >= 60 ? `${Math.round(m / 6) / 10} h` : `${m} min`);

export default function ImpactPage() {
  const [days, setDays] = useState(30);
  const data = useLoad((a) => a.call<QeraImpact>('GET', `/qera/impact?days=${days}`), [days]);
  return (
    <>
      <div className="ph"><div><p className="kick">Intelligence</p><h1>QÉRA impact</h1><p className="lede">Completed real-world responsibilities per active user: what QÉRA actually got done.</p></div>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period"><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last year</option></select>
      </div>
      <Loaded state={data}>{(i) => <>
        <div className="stats">
          <div className="stat"><span>Completed per active user</span><b>{i.completedPerActiveUser}</b><small>{i.completed.total} completed · {i.activeUsers} active users</small></div>
          <div className="stat"><span>Resolution rate</span><b>{pct(i.failed.resolutionRate)}</b><small>{i.failed.requests} requests cancelled</small></div>
          <div className="stat"><span>Time saved</span><b>{hours(i.minutesSaved.reported || i.minutesSaved.estimated)}</b><small>{i.minutesSaved.reported ? 'as reported by members' : 'estimated'} · est. {hours(i.minutesSaved.estimated)}</small></div>
          <div className="stat"><span>Satisfaction</span><b>{i.satisfaction.caseRating ?? '—'}{i.satisfaction.caseRating ? '★' : ''}</b><small>{i.satisfaction.replyHelpful !== null ? `${i.satisfaction.replyHelpful}% of rated replies helpful · ` : ''}{i.satisfaction.responses} responses</small></div>
          <div className="stat"><span>Unauthorised transactions</span><b>{i.unauthorisedTransactions}</b><small>QÉRA never pays or books without approval</small></div>
          <div className="stat"><span>Verified providers</span><b>{i.providers.verified}</b><small>{i.providers.integratedPartners} integrated partners and live sources</small></div>
        </div>
        <div className="two">
          <section className="card">
            <div className="card-h"><h3>What was completed</h3></div>
            <table><tbody>
              <tr><td>Experience bookings confirmed</td><td className="num">{i.completed.bookings}</td></tr>
              <tr><td>Partner bookings confirmed</td><td className="num">{i.completed.partnerBookings}</td></tr>
              <tr><td>Lifestyle services completed</td><td className="num">{i.completed.serviceRequests}</td></tr>
              <tr><td>Resolve requests completed</td><td className="num">{i.completed.cases}</td></tr>
              <tr><td>Life Manager responsibilities done</td><td className="num">{i.completed.lifeItems}</td></tr>
              <tr><td>Command steps completed (delegated)</td><td className="num">{i.completed.commandSteps}</td></tr>
              <tr><td>Conversations with QÉRA</td><td className="num">{i.conversations}</td></tr>
              <tr><td>Request completion rate</td><td className="num">{pct(i.taskCompletionRate)}</td></tr>
            </tbody></table>
          </section>
          <section className="card">
            <div className="card-h"><h3>Provider reliability</h3></div>
            {i.providers.reliability.length ? <table><thead><tr><th>Provider</th><th>Completed</th><th>Rating</th></tr></thead><tbody>{i.providers.reliability.map((r) => <tr key={r.name}><td>{r.name}</td><td className="num">{r.completed}</td><td className="num">{r.rating ?? '—'}</td></tr>)}</tbody></table> : <p className="note">No completed provider jobs yet.</p>}
            <div className="card-h"><h3>City Intelligence</h3></div>
            <table><tbody>
              <tr><td>Records</td><td className="num">{i.city.records}</td></tr>
              <tr><td>Verified</td><td className="num">{i.city.verified}</td></tr>
              <tr><td>Needs re-checking</td><td className="num">{i.city.stale}</td></tr>
              <tr><td>Not yet verified</td><td className="num">{i.city.unverified}</td></tr>
              <tr><td>Live sources</td><td className="num">{i.city.sourcesLive} of {i.city.sourcesTotal}</td></tr>
            </tbody></table>
          </section>
        </div>
      </>}</Loaded>
    </>
  );
}
