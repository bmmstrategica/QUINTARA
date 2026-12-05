'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useAction, usePermission, useResource, useSession } from '@quintara/app-core';
import { bookingOffer, formatDateTime, formatMoney } from '@quintara/domain';
import type { Booking, BookingOffer, Experience } from '@quintara/domain';
import { accessLabel, BookingStatusTag, ExperienceCard, experienceScene } from '@/components/experience';
import { Gallery } from '@/components/media';
import { ItemImage } from '@/components/scene';
import { PayBooking } from '@/components/pay';
import { ActionError, ResourceView } from '@/components/states';
import { Story } from '@/components/story';

const OFFER_LABEL: Partial<Record<BookingOffer, string>> = { reserve: 'Reserve', rsvp: 'RSVP', apply: 'Apply to attend', waitlist: 'Join waitlist' };

export default function ExperiencePage() {
  const { id } = useParams<{ id: string }>();
  const canBook = usePermission('experiences.book');
  const resource = useResource(async (api) => {
    const [experience, bookings, all] = await Promise.all([api.getExperience(id), canBook ? api.listBookings() : Promise.resolve([]), api.listExperiences().catch(() => [] as Experience[])]);
    const live = bookings.filter((b) => b.status !== 'cancelled' && b.status !== 'declined');
    const booking = live.find((b) => b.experienceId === id) ?? null;
    // You may also like: the same kind of experience first, then the soonest others.
    const others = all.filter((e) => e.id !== id);
    const related = [...others.filter((e) => e.category === experience.category), ...others.filter((e) => e.category !== experience.category)].slice(0, 2);
    const statusOf = Object.fromEntries(live.map((b) => [b.experienceId, b.status]));
    return { experience, booking, related, statusOf };
  }, [id, canBook]);

  return (
    <ResourceView resource={resource}>
      {({ experience, booking, related, statusOf }) => <ExperienceDetail experience={experience} booking={booking} related={related} statusOf={statusOf} onChanged={resource.reload} />}
    </ResourceView>
  );
}

function ExperienceDetail({ experience, booking, related, statusOf, onChanged }: { experience: Experience; booking: Booking | null; related: Experience[]; statusOf: Record<string, Booking['status']>; onChanged: () => void }) {
  const { session, guest } = useSession();
  const isMember = usePermission('directory.view');
  // Guests and visitors are not sent the date or the seat counts.
  const when = experience.startsAt ? formatDateTime(experience.startsAt, experience.timezone) : null;
  const seatsLeft = experience.capacity === null ? null : experience.capacity - (experience.seatsTaken ?? 0);
  const priceKnown = experience.priceMinor !== null && experience.memberPriceMinor !== null;
  const memberPriceDiffers = priceKnown && experience.memberPriceMinor !== experience.priceMinor;
  const cover = experience.photos?.[0];

  return (
    <div className="view">
      <section className="dhero bleed top-hero">
        <ItemImage photos={experience.photos} scene={experienceScene(experience)} eager sizes="100vw" />
        <div className="zone-inner">
          <div className="row"><span className="tag">{accessLabel(experience)}</span><span className="tag">{experience.category}</span></div>
          <h1>{experience.title}</h1>
          <p className="lede">{experience.summary}</p>
        </div>
        {cover?.credit ? <small className="cover-credit">Photograph: {cover.credit}</small> : null}
      </section>
      <div className="dgrid">
        <div>
          <div className="backrow"><Link href="/experiences" className="backlink"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M15 5l-7 7 7 7" /></svg>All experiences</Link></div>
          <dl className="facts-grid">
            <div><dt>When</dt><dd>{when ? `${when.long}, ${when.time}` : 'Shared with members'}</dd></div>
            <div><dt>Where</dt><dd>{experience.venueName}, {experience.area}</dd></div>
            <div><dt>Dress</dt><dd>{experience.dressCode}</dd></div>
            <div><dt>Hosted by</dt><dd>{experience.host}</dd></div>
          </dl>
          {experience.description ? <Story text={experience.description} /> : null}
          <Gallery photos={experience.photos} />
          {experience.programme.length > 0 ? (
            <>
              <h3 className="section-title">The day</h3>
              <ol className="programme">{experience.programme.map((item) => <li key={item.time + item.title}><span>{item.time}</span><span>{item.title}</span></li>)}</ol>
            </>
          ) : null}
          {experience.included.length > 0 ? (
            <>
              <h3 className="section-title">Included</h3>
              <ul className="ticks" style={{ marginBottom: '2rem' }}>{experience.included.map((item) => <li key={item}>{item}</li>)}</ul>
            </>
          ) : null}
          <p className="muted"><strong style={{ fontWeight: 600, color: 'var(--q-ink)' }}>Guests:</strong> {experience.guestPolicy}</p>
          {session || guest ? <Link className="qstrip" href="/qera" style={{ marginTop: '1.5rem' }}><span className="orb" aria-hidden="true" /><p><b>QÉRA</b> · Make an evening of it: ask for a car or a table nearby, and QÉRA asks you before booking either.</p><span className="go">Ask</span></Link> : null}
          {related.length ? (
            <section className="related" aria-labelledby="related-title">
              <h3 id="related-title" className="section-title">You may also like</h3>
              <div className="xgrid two">{related.map((e) => <ExperienceCard key={e.id} experience={e} member={isMember} status={statusOf[e.id]} />)}</div>
            </section>
          ) : null}
        </div>
        <aside className="bookcard" aria-label="Booking">
          <div className="from">{experience.priceMinor ? 'Per seat' : 'Price'}</div>
          <div className="big price">{priceKnown ? formatMoney((isMember && memberPriceDiffers ? experience.memberPriceMinor : experience.priceMinor) ?? 0, experience.currency) : 'For members'}</div>
          <dl>
            {memberPriceDiffers ? (isMember
              ? <><dt>Before the member price</dt><dd>{formatMoney(experience.priceMinor ?? 0, experience.currency)} per seat</dd></>
              : <><dt>Members</dt><dd>{formatMoney(experience.memberPriceMinor ?? 0, experience.currency)} per seat</dd></>) : null}
            <dt>Date</dt><dd>{when ? `${when.long}, ${when.time}` : 'Shared with members'}</dd>
            <dt>Availability</dt><dd>{seatsLeft === null ? 'Shared with members' : seatsLeft > 0 ? `${seatsLeft} of ${experience.capacity} seats left` : 'Full, waitlist open'}</dd>
          </dl>
          {booking ? <ExistingBooking booking={booking} onChanged={onChanged} /> : <BookingForm experience={experience} offer={bookingOffer(experience, session)} onBooked={onChanged} />}
        </aside>
      </div>
    </div>
  );
}

function ExistingBooking({ booking, onChanged }: { booking: Booking; onChanged: () => void }) {
  const cancel = useAction((api) => api.cancelBooking(booking.id));
  return (
    <div className="stack">
      <div className="row"><BookingStatusTag status={booking.status} /><span>{booking.seats} seat{booking.seats > 1 ? 's' : ''}</span></div>
      {booking.status === 'confirmed' ? <p className="notice">Your ticket code is <strong>{booking.ticketCode}</strong>. It is also under Bookings.</p> : null}
      <PayBooking booking={booking} onPaid={onChanged} />
      <ActionError error={cancel.error} />
      <div className="row">
        <Link className="btn" href="/bookings">View bookings</Link>
        <button className="btn quiet" disabled={cancel.pending} onClick={async () => { if (await cancel.run()) onChanged(); }}>
          {cancel.pending ? 'Cancelling' : 'Cancel booking'}
        </button>
      </div>
    </div>
  );
}

function BookingForm({ experience, offer, onBooked }: { experience: Experience; offer: BookingOffer; onBooked: () => void }) {
  const [seats, setSeats] = useState(1);
  const book = useAction((api, count: number) => api.bookExperience(experience.id, count));

  if (offer === 'membership_needed') {
    return (
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>Booking is for members.</p>
        <Link className="btn full" href="/apply">Apply for membership</Link>
        <Link className="btn quiet full" href="/sign-in">Sign in</Link>
      </div>
    );
  }
  if (offer === 'invitation_needed') return <p className="muted">This experience is by invitation.</p>;

  return (
    <form className="stack" onSubmit={async (event) => { event.preventDefault(); if (await book.run(seats)) onBooked(); }}>
      {experience.maxSeatsPerBooking > 1 ? (
        <div className="seats" role="group" aria-label="Seats">
          <span>Seats</span>
          <div className="stepper">
            <button type="button" aria-label="One seat fewer" disabled={seats <= 1} onClick={() => setSeats(seats - 1)}>−</button>
            <output aria-live="polite">{seats}</output>
            <button type="button" aria-label="One seat more" disabled={seats >= experience.maxSeatsPerBooking} onClick={() => setSeats(seats + 1)}>+</button>
          </div>
        </div>
      ) : null}
      <ActionError error={book.error} />
      <button className="btn full" disabled={book.pending}>{book.pending ? 'Sending' : OFFER_LABEL[offer]}</button>
      <p className="fine">Nothing is charged until you confirm.</p>
    </form>
  );
}
