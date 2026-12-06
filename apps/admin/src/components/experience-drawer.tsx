'use client';

/**
 * Editing an experience in the side panel, as the mockup: its cover, title, category, date and time (in the city's
 * own time), place, prices, capacity and who can book; publish or unpublish at the foot. The same update as before.
 */
import Link from 'next/link';
import { ADMISSION_LABEL, ADMISSIONS, localToInstant } from '@quintara/domain';
import type { Admission } from '@quintara/domain';
import type { StaffExperience } from '@quintara/api-client';
import { useAdmin, useRun } from '@/lib/admin';
import { Drawer, DrawerPhoto } from '@/components/drawer';
import { Icon } from '@/components/shell';

/** The instant as a date and a time on the clock of the experience's city. */
function localParts(iso: string, zone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function ExperienceDrawer({ experience: e, onClose, onChanged }: { experience: StaffExperience; onClose: () => void; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const when = localParts(e.startsAt, e.timezone);
  const formId = `experience-${e.id}`;
  const cover = (e as StaffExperience & { photos?: { src: string }[] }).photos?.[0]?.src ?? null;
  const left = Math.max(0, e.capacity - e.seatsTaken);
  return (
    <Drawer kicker={[e.category, e.area].filter(Boolean).join(' · ')} title={e.title} onClose={onClose} footer={<>
      {e.status === 'published'
        ? <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateExperience(e.id, { status: 'draft' }), () => { onChanged(); onClose(); })}>Unpublish</button>
        : e.status === 'draft' ? <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateExperience(e.id, { status: 'published' }), () => { onChanged(); onClose(); })}>Publish</button> : null}
      <span className="sp" />
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn" form={formId} disabled={pending}>{pending ? 'Saving' : 'Save changes'}</button>
    </>}>
      <DrawerPhoto path={cover} label="Cover photograph" hint="The first photograph in Photography is the cover; a landscape photograph of at least 2400 px looks sharpest.">
        <Link className="link" href={`/photography?area=experience&subject=${e.id}`}>{cover ? 'Change or reorder photographs' : 'Add photographs'}</Link>
      </DrawerPhoto>
      <form id={formId} aria-label={`Edit ${e.title}`} onSubmit={(event) => {
        event.preventDefault();
        const f = new FormData(event.currentTarget), text = (key: string) => String(f.get(key) ?? '').trim();
        void run(() => api.updateExperience(e.id, {
          title: text('title'), category: text('category'), summary: text('summary'), venueName: text('venue'), area: text('area'),
          startsAt: localToInstant(text('date'), text('time'), e.timezone), timezone: e.timezone,
          priceMinor: Math.round(Number(f.get('price')) * 100), memberPriceMinor: Math.round(Number(f.get('memberPrice')) * 100),
          capacity: Number(f.get('capacity')), maxSeatsPerBooking: Number(f.get('maxSeats')), admission: text('admission') as Admission, openToGuests: f.get('openToGuests') === 'on',
        }), () => { onChanged(); onClose(); });
      }}>
        <label>Title<input name="title" required minLength={2} defaultValue={e.title} /></label>
        <div className="f2">
          <label>Category<input name="category" required defaultValue={e.category} /></label>
          <label>Area<input name="area" defaultValue={e.area} /></label>
        </div>
        <div className="f2">
          <label>Date<input name="date" type="date" required defaultValue={when.date} /></label>
          <label>Time ({e.timezone.split('/').pop()?.replace('_', ' ')})<input name="time" type="time" required defaultValue={when.time} /></label>
        </div>
        <label>Place<input name="venue" defaultValue={e.venueName} /></label>
        <div className="f2">
          <label>Guest price (R)<input name="price" type="number" min={0} step="1" required defaultValue={(e.priceMinor ?? 0) / 100} /></label>
          <label>Member price (R)<input name="memberPrice" type="number" min={0} step="1" required defaultValue={(e.memberPriceMinor ?? 0) / 100} /></label>
        </div>
        <div className="f2">
          <label>Capacity<input name="capacity" type="number" min={Math.max(1, e.seatsTaken)} required defaultValue={e.capacity} /></label>
          <label>Most seats per booking<input name="maxSeats" type="number" min={1} max={20} required defaultValue={e.maxSeatsPerBooking} /></label>
        </div>
        <label>Who can book<select name="admission" defaultValue={e.admission}>{ADMISSIONS.map((a) => <option key={a} value={a}>{ADMISSION_LABEL[a]}</option>)}</select></label>
        <label>One-line description<input name="summary" maxLength={240} defaultValue={e.summary} /></label>
        <label className="check"><input type="checkbox" name="openToGuests" defaultChecked={e.openToGuests} /> Open to guests (shown without its date or seat numbers)</label>
        <p className="note"><Icon name="users" />{e.seatsTaken} booked, {left} place{left === 1 ? '' : 's'} left. Capacity cannot go below the seats already taken.</p>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
