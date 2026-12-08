'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { usePermission, useResource, useSession } from '@quintara/app-core';
import { formatMoney, PACKAGE_AUDIENCE_LABEL, PACKAGE_PRICE_LABEL } from '@quintara/domain';
import type { BookingStatus, Experience, ExperiencePackage } from '@quintara/domain';
import { Scene, sceneOf } from '@/components/scene';
import { Photo } from '@/components/media';
import { ExperienceCard } from '@/components/experience';
import { EmptyState, ResourceView } from '@/components/states';
import { isEdited, useSection } from '@/components/section-copy';
import { FilterSelect, useQueryFilter } from '@/components/filter-chips';

export default function ExperiencesPage() {
  return <Suspense><Experiences /></Suspense>;
}

const ACCESS = ['open', 'members'] as const;
const isOpen = (e: Experience) => e.admission === 'open' && e.openToGuests;
/**
 * The month an experience is in, as YYYY-MM in its own time zone; null while the date is kept for members. Built from
 * the date's parts, never from a formatted string: browsers format the same locale differently (Safari can give
 * "12/2026" where Chrome gives "2026-12"), and an unreadable key used to bring the page down.
 */
const monthOf = (e: Experience) => {
  if (!e.startsAt) return null;
  const date = new Date(e.startsAt);
  if (Number.isNaN(date.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-ZA', { timeZone: e.timezone, year: 'numeric', month: 'numeric' }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value, month = parts.find((p) => p.type === 'month')?.value;
    return year && month ? `${year}-${month.padStart(2, '0')}` : null;
  } catch {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }
};
const monthName = (key: string) => {
  const [year, month] = key.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, 15, 12));
  return Number.isNaN(date.getTime()) ? key : new Intl.DateTimeFormat('en-ZA', { month: 'long', timeZone: 'UTC' }).format(date);
};

/** Experiences as an editorial journal, filtered by type (?category=), by who can come (?access=) and by month (?month=). */
function Experiences() {
  const canBook = usePermission('experiences.book');
  const isMember = usePermission('directory.view');
  const { session, guest } = useSession();
  const intro = useSection('experiences');
  const guestIntro = useSection('experiences_guests');
  const [category, setCategory] = useQueryFilter('category');
  const [access, setAccess] = useQueryFilter('access', ACCESS);
  const [month, setMonth] = useQueryFilter('month');
  const resource = useResource(async (api) => {
    const [experiences, bookings] = await Promise.all([api.listExperiences(), canBook ? api.listBookings() : Promise.resolve([])]);
    return { experiences, bookings };
  }, [canBook]);

  return (
    <div className="view">
      <div className="head">
        <div>
          <h2 className="page-title">{isEdited(intro, 'experiences') ? intro.summary : 'Experiences'}</h2>
          <p className="lede">{isMember ? (isEdited(intro, 'experiences') ? intro.description : 'Members reserve first, and at member prices.') : isEdited(guestIntro, 'experiences_guests') ? guestIntro.description : 'Open experiences can be booked with a free guest account. Members-only evenings are marked.'}</p>
        </div>
        {canBook ? null : <Link className="btn quiet" href="/apply">Apply for membership</Link>}
      </div>
      {resource.status === 'ready' && resource.data.experiences.length ? (() => {
        const all = resource.data.experiences;
        const types = [...new Set(all.map((e) => e.category))].sort();
        const months = [...new Set(all.map(monthOf).filter((m): m is string => Boolean(m)))].sort();
        const hasBoth = all.some(isOpen) && all.some((e) => !isOpen(e));
        return (
          <>
            <div className="filter-bar" role="group" aria-label="Filter experiences">
              <FilterSelect label="Type of experience" value={category} onChange={setCategory} options={[['', 'All types', all.length], ...types.map((t) => [t, t, all.filter((e) => e.category === t).length] as const)]} />
              {hasBoth ? <FilterSelect label="Who can come" value={access} onChange={setAccess} options={[['', 'Everything'], ['open', 'Open to guests'], ['members', 'Members and invitation']]} /> : null}
              {months.length > 1 ? <FilterSelect label="Month" value={month} onChange={setMonth} options={[['', 'Any month'], ...months.map((m) => [m, monthName(m)] as const)]} /> : null}
            </div>
          </>
        );
      })() : null}
      <PackagesBand />
      {session || guest ? (
        <Link className="qstrip" href="/qera"><span className="orb" aria-hidden="true" /><p><b>QÉRA</b> · Not sure? Tell QÉRA the mood and the date, and it will suggest what suits you.</p><span className="go">Ask</span></Link>
      ) : null}
      <ResourceView
        resource={resource}
        isEmpty={({ experiences }) => experiences.length === 0}
        empty={<EmptyState title="Nothing on the calendar yet"><p className="lede">New experiences are announced to members first.</p><Link className="btn" href="/apply">Apply for membership</Link></EmptyState>}
      >
        {({ experiences, bookings }) => {
          const statusByExperience = new Map<string, BookingStatus>();
          for (const b of bookings) if (b.status !== 'cancelled' && b.status !== 'declined') statusByExperience.set(b.experienceId, b.status);
          const shown = experiences.filter((e) => (!category || e.category === category)
            && (!access || (access === 'open' ? isOpen(e) : !isOpen(e)))
            && (!month || monthOf(e) === month));
          if (shown.length === 0) return <p className="empty">Nothing matches these filters right now.</p>;
          return <div className="xgrid">{shown.map((e) => <ExperienceCard key={e.id} experience={e} status={statusByExperience.get(e.id)} member={isMember} />)}</div>;
        }}
      </ResourceView>
    </div>
  );
}


/**
 * Packages for visitors to the city, set apart from the calendar: one card each, with the experiences inside it
 * shown as a strip, the price and the number of days. Open to everyone, signed in or not.
 */
function PackagesBand() {
  const packages = useResource((api) => api.call<ExperiencePackage[]>('GET', '/v1/packages'));
  if (packages.status !== 'ready' || !packages.data.length) return null;
  return (
    <section className="pkg-band" aria-labelledby="pkg-band-title">
      <div className="pkg-band-head">
        <p className="eyebrow">Packages</p>
        <h3 id="pkg-band-title">Cape Town, arranged for you</h3>
        <p className="muted">For visitors to the city: our finest experiences brought together, at one price, by your Lifestyle Curator.</p>
      </div>
      {packages.data.map((p) => (
        <Link key={p.id} href={`/experiences/packages/${p.id}`} className="pkg-card">
          <div className="pkg-card-ph">{p.imageId ? <Photo path={`/v1/media/${p.imageId}`} sizes="(max-width: 900px) 100vw, 55vw" /> : <Scene name={sceneOf(p.scene)} sizes="(max-width: 900px) 100vw, 55vw" />}</div>
          <div className="pkg-card-body">
            <span className="tag">{PACKAGE_AUDIENCE_LABEL[p.audience]}</span>
            <h4>{p.title}</h4>
            <p className="muted">{p.summary}</p>
            <ul className="pkg-chips">{p.items.map((i) => <li key={i.id}>{i.title}</li>)}</ul>
            <div className="pkg-card-foot">
              <span><span className="muted small">From</span> <b>{formatMoney(p.priceMinor, p.currency)}</b> <span className="muted small">{PACKAGE_PRICE_LABEL[p.priceBasis]} · {p.days} {p.days === 1 ? 'day' : 'days'}</span></span>
              <span className="btn small">See the journey</span>
            </div>
          </div>
        </Link>
      ))}
    </section>
  );
}
