'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { useMarket, usePermission, useResource, useSession } from '@quintara/app-core';
import type { BookingStatus, Experience } from '@quintara/domain';
import { ExperienceCard } from '@/components/experience';
import { EmptyState, ResourceView } from '@/components/states';
import { isEdited, useSection } from '@/components/section-copy';
import { FilterChips, useQueryFilter } from '@/components/filter-chips';

export default function ExperiencesPage() {
  return <Suspense><Experiences /></Suspense>;
}

const ACCESS = ['open', 'members'] as const;
const isOpen = (e: Experience) => e.admission === 'open' && e.openToGuests;
/** The month an experience is in, as YYYY-MM in its own time zone; null while the date is kept for members. */
const monthOf = (e: Experience) => (e.startsAt ? new Intl.DateTimeFormat('en-CA', { timeZone: e.timezone, year: 'numeric', month: '2-digit' }).format(new Date(e.startsAt)).slice(0, 7) : null);
const monthName = (key: string) => new Intl.DateTimeFormat('en-ZA', { month: 'long', timeZone: 'UTC' }).format(new Date(`${key}-15T12:00:00Z`));

/** Experiences as an editorial journal, filtered by type (?category=), by who can come (?access=) and by month (?month=). */
function Experiences() {
  const canBook = usePermission('experiences.book');
  const isMember = usePermission('directory.view');
  const { session, guest } = useSession();
  const { market } = useMarket();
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
          <p className="kick">Quintara {intro.title}{market ? ` · ${market.name}` : ''}</p>
          <h2 className="page-title">{isEdited(intro, 'experiences') ? intro.summary : 'The season’s evenings, retreats and journeys'}</h2>
          <p className="lede">{isMember ? (isEdited(intro, 'experiences') ? intro.description : 'Members reserve first, at member prices.') : isEdited(guestIntro, 'experiences_guests') ? guestIntro.description : 'Open experiences can be booked with a free guest account. Members-only evenings are marked.'}</p>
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
            <FilterChips label="Type of experience" value={category} onChange={setCategory} options={[['', 'All', all.length], ...types.map((t) => [t, t, all.filter((e) => e.category === t).length] as const)]} />
            {hasBoth || months.length > 1 ? (
              <div className="chips-row">
                {hasBoth ? <FilterChips label="Who can come" value={access} onChange={setAccess} options={[['', 'Everything'], ['open', 'Open to guests'], ['members', 'Members and invitation']]} /> : null}
                {months.length > 1 ? <FilterChips label="Month" value={month} onChange={setMonth} options={[['', 'Any month'], ...months.map((m) => [m, monthName(m)] as const)]} /> : null}
              </div>
            ) : null}
          </>
        );
      })() : null}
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

