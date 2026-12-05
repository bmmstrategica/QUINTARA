import Link from 'next/link';
import { sceneFor } from '@quintara/design-tokens';
import { ADMISSION_LABEL, BOOKING_STATUS_LABEL, formatDateTime, formatMoney } from '@quintara/domain';
import type { BookingStatus, Experience } from '@quintara/domain';
import { ItemImage } from './scene';

/** The date as a block. Guests and visitors are not sent dates, so they see that it is shared with members. */
export function DateBlock({ iso, timezone }: { iso: string | null; timezone: string }) {
  if (!iso) return <div aria-label="Date shared with members"><div className="date-month">Date</div><div className="date-month">members</div></div>;
  const { day, month } = formatDateTime(iso, timezone);
  return (
    <div>
      <div className="date-day">{day}</div>
      <div className="date-month">{month}</div>
    </div>
  );
}

const STATUS_TONE: Record<BookingStatus, string> = {
  confirmed: 'positive', attended: 'positive', applied: 'accent', waitlisted: 'accent', awaiting_payment: 'accent', cancelled: 'critical', declined: 'critical',
};

export function BookingStatusTag({ status }: { status: BookingStatus }) {
  return <span className={`tag ${STATUS_TONE[status]}`}>{BOOKING_STATUS_LABEL[status]}</span>;
}

/** Who can come, in the words of the cards: open to guests, members only, by invitation or by application. */
export function accessLabel(experience: Pick<Experience, 'admission' | 'openToGuests'>) {
  if (experience.admission === 'open') return experience.openToGuests ? 'Open to guests' : 'Open to members';
  return ADMISSION_LABEL[experience.admission];
}

/** The house photograph that suits an experience until staff add its own. */
export const experienceScene = (e: Pick<Experience, 'id' | 'title' | 'category'>) => sceneFor(`${e.title} ${e.category}`, e.id);

/** The price as members see it: the member price where there is one. Guests and visitors are sent a price only for
    open-booking (public) experiences; otherwise it reads "Price for members". */
export function priceLine(e: Pick<Experience, 'priceMinor' | 'memberPriceMinor' | 'currency'>, member: boolean) {
  const price = member ? e.memberPriceMinor : e.priceMinor;
  return price === null ? 'Price for members' : formatMoney(price, e.currency);
}

/** Seats left, when the viewer is sent seat numbers (guests and visitors are not). */
const seatsLine = (e: Pick<Experience, 'capacity' | 'seatsTaken'>) => {
  if (e.capacity === null || e.seatsTaken === null) return null;
  const left = e.capacity - e.seatsTaken;
  return left > 0 ? `${left} ${left === 1 ? 'seat' : 'seats'} left.` : 'Waitlist open.';
};

/**
 * An experience as the mockup's card: the photograph with the date plate at the top left and, at the top right, the
 * member's booking or who can come (nothing for experiences open to guests); then the title, the venue and the type
 * with the seats left. The whole card opens the experience. `why` adds a reason under it (on the home page).
 */
export function ExperienceCard({ experience: e, status, why }: { experience: Experience; status?: BookingStatus; member?: boolean; why?: string }) {
  const when = e.startsAt ? formatDateTime(e.startsAt, e.timezone) : null;
  const open = e.admission === 'open' && e.openToGuests;
  const seats = seatsLine(e);
  return (
    <article className="item-row xrow" aria-label={e.title}>
      <div className="xcard">
        <div className="ph">
          <ItemImage photos={e.photos} scene={experienceScene(e)} sizes="(max-width: 760px) 90vw, (max-width: 1200px) 45vw, 420px" />
          {when ? <div className="datep"><b>{when.day}</b><small>{when.month}</small></div> : null}
          {status || !open ? <div className="tr">{status ? <BookingStatusTag status={status} /> : <span className="tag glass gold">{accessLabel(e)}</span>}</div> : null}
        </div>
        <div className="meta">
          <h3><Link href={`/experiences/${e.id}`}>{e.title}</Link></h3>
          <p>{[e.venueName, e.area].filter(Boolean).join(', ')}</p>
          <p>{e.category}.{seats ? ` ${seats}` : ''}</p>
          {why ? <div className="why"><span className="orb" aria-hidden="true" />{why}</div> : null}
        </div>
      </div>
    </article>
  );
}
