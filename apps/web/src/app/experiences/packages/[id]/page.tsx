'use client';

/**
 * An experience package for visitors: several experiences at one price, shown day by day, with what is included and
 * a request for dates. Nothing is booked or paid by asking: the Lifestyle Curator confirms each part first.
 */
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { formatMoney, longDay, PACKAGE_AUDIENCE_LABEL, packageQuote, PACKAGE_PRICE_LABEL } from '@quintara/domain';
import type { ExperiencePackage, PackageRequest } from '@quintara/domain';
import { Photo } from '@/components/media';
import { Scene, sceneOf } from '@/components/scene';
import { ActionError, ResourceView } from '@/components/states';
import { Story } from '@/components/story';

export default function PackagePage() {
  const { id } = useParams<{ id: string }>();
  const pkg = useResource((api) => api.call<ExperiencePackage>('GET', `/v1/packages/${id}`), [id]);
  return <ResourceView resource={pkg}>{(p) => <PackageView p={p} />}</ResourceView>;
}

function PackageView({ p }: { p: ExperiencePackage }) {
  const { session, guest } = useSession();
  const signedIn = Boolean(session || guest);
  const [guests, setGuests] = useState(Math.max(2, p.minGuests) > p.maxGuests ? p.minGuests : Math.max(2, p.minGuests));
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const ask = useAction((api) => api.call<PackageRequest>('POST', `/v1/packages/${p.id}/requests`, { startDate: date, guests, notes }));
  const [sent, setSent] = useState<PackageRequest | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="view">
      <section className="dhero bleed top-hero">
        {p.imageId ? <Photo path={`/v1/media/${p.imageId}`} sizes="100vw" eager /> : <Scene name={sceneOf(p.scene)} sizes="100vw" eager />}
        <div className="zone-inner">
          <div className="row"><span className="tag">{PACKAGE_AUDIENCE_LABEL[p.audience]}</span><span className="tag">{p.days} {p.days === 1 ? 'day' : 'days'}</span><span className="tag">{p.items.length} experiences</span></div>
          <h1>{p.title}</h1>
          <p className="lede">{p.summary}</p>
        </div>
      </section>
      <div className="dgrid">
        <div>
          <div className="backrow"><Link href="/experiences" className="backlink"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M15 5l-7 7 7 7" /></svg>All experiences</Link></div>
          {p.description ? <Story text={p.description} /> : null}
          <h3 className="section-title">The journey</h3>
          <ol className="pkg-journey">
            {p.items.map((item, i) => (
              <li key={item.id} className="pkg-stop">
                <div className="pkg-stop-ph"><Scene name={sceneOf(item.scene)} sizes="(max-width: 760px) 100vw, 320px" /><span className="pkg-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span></div>
                <div className="pkg-stop-body">
                  <h4>{item.title}</h4>
                  {item.duration ? <span className="pkg-dur">{item.duration}</span> : null}
                  {item.detail ? <p>{item.detail}</p> : null}
                  {item.experienceId ? <Link className="link" href={`/experiences/${item.experienceId}`}>See this experience</Link> : null}
                </div>
              </li>
            ))}
          </ol>
          {p.included.length ? <><h3 className="section-title">Included</h3><ul className="ticks" style={{ marginBottom: '2rem' }}>{p.included.map((x) => <li key={x}>{x}</li>)}</ul></> : null}
        </div>
        <aside className="bookcard" aria-label="Ask for your dates">
          <div className="from">From</div>
          <div className="big price">{formatMoney(p.priceMinor, p.currency)}</div>
          <p className="muted small" style={{ marginTop: 0 }}>{PACKAGE_PRICE_LABEL[p.priceBasis]} · {p.days} {p.days === 1 ? 'day' : 'days'} · {p.minGuests === p.maxGuests ? `${p.minGuests} guests` : `${p.minGuests} to ${p.maxGuests} guests`}</p>
          {sent ? (
            <div className="notice" role="status">
              <b>We have your request.</b> {p.title} from {longDay(sent.startDate)} for {sent.guests}. Your Lifestyle Curator will confirm each booking with you; nothing is charged until you agree.
            </div>
          ) : signedIn ? (
            <form className="stack" onSubmit={async (e) => { e.preventDefault(); const r = await ask.run(); if (r) setSent(r); }}>
              <label>Starting on<input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} required /></label>
              <label>Guests
                <select value={guests} onChange={(e) => setGuests(Number(e.target.value))}>{Array.from({ length: p.maxGuests - p.minGuests + 1 }, (_, i) => p.minGuests + i).map((n) => <option key={n} value={n}>{n}</option>)}</select>
              </label>
              <label>Anything we should know<textarea rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Where you are staying, dietary needs, a celebration…" /></label>
              <dl><dt>For {guests}</dt><dd>{formatMoney(packageQuote(p, guests), p.currency)}</dd></dl>
              <button className="btn full" disabled={ask.pending || !date}>{ask.pending ? 'One moment' : 'Ask for these dates'}</button>
              <ActionError error={ask.error} />
              <p className="fine muted small">Asking books nothing. We confirm each part with you before anything is paid.</p>
            </form>
          ) : (
            <div className="stack">
              <p className="muted">Create a free guest account to ask for your dates. Your Lifestyle Curator arranges the rest.</p>
              <Link className="btn full" href="/join">Create a guest account</Link>
              <Link className="btn quiet full" href="/sign-in">Sign in</Link>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
