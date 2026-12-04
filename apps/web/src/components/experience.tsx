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

/** The price as members see it: the member price where there is one. */
export function priceLine(e: Pick<Experience, 'priceMinor' | 'memberPriceMinor' | 'currency'>, member: boolean) {
  return formatMoney(member ? e.memberPriceMinor : e.priceMinor, e.currency);
}

/**
 * An experience as a card: its photograph with a date plate and who can come, then the title, the line and the facts.
 * `why` adds a reason under it (on the home page).
 */
export function ExperienceCard({ experience: e, status, member = false, why }: { experience: Experience; status?: BookingStatus; member?: boolean; why?: string }) {
  const seatsLeft = e.capacity === null ? null : e.capacity - (e.seatsTaken ?? 0);
  const when = e.startsAt ? formatDateTime(e.startsAt, e.timezone) : null;
  const href = `/experiences/${e.id}`;
  return (
    <article className="item-row xrow" aria-label={e.title}>
      <Link className="xcard" href={href} tabIndex={-1} aria-hidden="true">
        <div className="ph r43">
          <ItemImage photos={e.photos} scene={experienceScene(e)} sizes="(max-width: 760px) 90vw, (max-width: 1200px) 45vw, 420px" />
          <div className="tl">
            {status ? <BookingStatusTag status={status} /> : <span className={`tag glass${e.admission === 'open' && e.openToGuests ? '' : ' gold'}`}>{accessLabel(e)}</span>}
          </div>
          {when ? <div className="datep"><b>{when.day}</b><small>{when.month}</small></div> : null}
        </div>
      </Link>
      <div className="xcard meta">
        <h3><Link href={href} style={{ textDecoration: 'none' }}>{e.title}</Link></h3>
        <p>{e.summary}</p>
        <div className="facts row">
          <span>{e.category}</span>
          <span className="sep" aria-hidden="true" />
          <span>{priceLine(e, member)}</span>
          {seatsLeft !== null ? <><span className="sep" aria-hidden="true" /><span className={seatsLeft > 0 && seatsLeft <= 8 ? 'left' : undefined}>{seatsLeft > 0 ? `${seatsLeft} seats left` : 'Waitlist open'}</span></> : null}
        </div>
        {why ? <div className="why"><span className="orb" aria-hidden="true" />{why}</div> : null}
        <p style={{ marginTop: 10 }}><Link className="link muted" href={href}>View details</Link></p>
      </div>
    </article>
  );
}
