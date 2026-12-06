'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ADMISSION_LABEL, ADMISSIONS, localToInstant } from '@quintara/domain';
import type { Admission } from '@quintara/domain';
import { useState } from 'react';
import type { StaffExperience } from '@quintara/api-client';
import { fmtMoney, Loaded, useAdmin, useCan, useLoad, useRun } from '@/lib/admin';
import { ExperienceDrawer } from '@/components/experience-drawer';
import { Icon } from '@/components/shell';
import { thumb } from '@/components/photo-upload';

export default function ExperiencesPage() {
  const { api, market } = useAdmin();
  const zone = market?.timezone ?? 'Africa/Johannesburg';
  const router = useRouter();
  const state = useLoad((client) => client.listExperiences());
  const { run, pending, error } = useRun();
  // Guest-list staff (Support) see the experiences to reach their guest lists, and change nothing else.
  const canEdit = useCan('admin.experiences.manage');

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget), text = (key: string) => String(f.get(key) ?? '').trim();
    await run(async () => {
      const created = await api.createExperience({
        title: text('title'), category: text('category'), summary: text('summary'), venueName: text('venue'), area: text('area'),
        // The form is filled in the city's own time; the instant is worked out from its time zone.
        startsAt: localToInstant(text('date'), text('time'), zone), timezone: zone,
        capacity: Number(f.get('capacity')), memberPriceMinor: Math.round(Number(f.get('price')) * 100), priceMinor: Math.round(Number(f.get('price')) * 100),
        currency: market?.currency ?? 'ZAR', admission: text('admission') as Admission, openToGuests: f.get('openToGuests') === 'on', maxSeatsPerBooking: Number(f.get('maxSeats')), status: 'draft',
      });
      router.push(`/experiences/${created.id}`);
    });
  }

  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<StaffExperience | null>(null);
  return (
    <>
      <div className="ph">
        <div><h1>Experiences</h1><p className="lede">{canEdit ? <>The season&rsquo;s calendar. Open one to edit its details, photography and capacity; publish when it is ready. Tick &ldquo;Open to guests&rdquo; for each experience guests may see; guests never see dates or seat numbers.</> : 'Open an experience for its guest list: confirm seats, check guests in, cancel a booking.'}</p></div>
        {canEdit ? <a className="btn" href="#new-experience"><Icon name="plus" />New experience</a> : null}
      </div>
      <Loaded state={state}>
        {(experiences) => {
          const types = [...new Set(experiences.map((e) => e.category))].sort();
          const words = search.trim().toLowerCase();
          const shown = experiences.filter((e) => (!category || e.category === category) && (!words || `${e.title} ${e.category} ${e.venueName} ${e.area}`.toLowerCase().includes(words)));
          return (
            <>
              <div className="toolbar" style={{ justifyContent: 'flex-start' }}>
                <div className="chips" role="group" aria-label="Type of experience">
                  {['', ...types].map((t) => <button type="button" key={t || 'all'} className="chip" aria-pressed={category === t} onClick={() => setCategory(t)}>{t || 'All'}</button>)}
                </div>
                <label className="search"><Icon name="search" /><input type="search" aria-label="Search experiences" placeholder="Search experiences" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
              </div>
              {shown.length === 0 ? <p className="empty">No experiences match.</p> : (
                <div className="egrid">{shown.map((e) => {
                  const cover = (e as StaffExperience & { photos?: { src: string }[] }).photos?.[0]?.src;
                  const open = () => (canEdit ? setEditing(e) : router.push(`/experiences/${e.id}`));
                  return (
                    <article className="ecard" key={e.id}>
                      <div className="imw">
                        <button type="button" className="im" onClick={open} aria-label={canEdit ? `Edit ${e.title}` : `Open ${e.title}`}>
                          {cover ? <img src={thumb(cover, 720)} alt="" /> : <span className="im0" aria-hidden="true"><Icon name="cal" /></span>}
                        </button>
                        <span className={`tag ${e.status === 'published' ? 'ok' : e.status === 'draft' ? 'warn' : ''}`}>{e.status[0]?.toUpperCase() + e.status.slice(1)}</span>
                      </div>
                      <div className="bd">
                        <small className="muted">{[e.category, e.area].filter(Boolean).join(' · ')}</small>
                        <h3><button type="button" onClick={open}>{e.title}</button></h3>
                        <div className="meta"><span>{new Date(e.startsAt).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: e.timezone })}</span><span>{(e.memberPriceMinor ?? 0) ? fmtMoney(e.memberPriceMinor ?? 0, e.currency) : 'No charge'}</span></div>
                        <span className="cap"><i style={{ width: `${Math.min(100, Math.round((e.seatsTaken / Math.max(1, e.capacity)) * 100))}%` }} /></span>
                        <div className="meta"><span>{e.seatsTaken} of {e.capacity} booked</span><span>{e.openToGuests ? 'Open to guests' : ADMISSION_LABEL[e.admission]}{e.isHidden ? ' · Hidden' : ''}</span></div>
                        <div className="row" style={{ marginTop: 8 }}>
                          <Link className="btn ghost sm" href={`/experiences/${e.id}`}>Guest list</Link>
                          {canEdit ? <label className="check small"><input type="checkbox" checked={e.openToGuests} disabled={pending} aria-label={`Open ${e.title} to guests`}
                            onChange={(event) => run(() => api.updateExperience(e.id, { openToGuests: event.target.checked }), state.reload)} /> Open to guests</label> : null}
                        </div>
                      </div>
                    </article>
                  );
                })}</div>
              )}
              {editing ? <ExperienceDrawer experience={editing} onClose={() => setEditing(null)} onChanged={state.reload} /> : null}
            </>
          );
        }}
      </Loaded>
      {canEdit ? <>
      <h2 id="new-experience">New experience</h2>
      <form className="panel" onSubmit={create}>
        <div className="form">
          <label>Title<input name="title" required minLength={2} /></label>
          <label>Category<input name="category" required defaultValue="Dining" /></label>
          <label>Date<input name="date" type="date" required /></label>
          <label>Start time ({market?.name ?? 'local'} time)<input name="time" type="time" required defaultValue="18:30" /></label>
          <label>Venue<input name="venue" /></label>
          <label>Area<input name="area" /></label>
          <label>Seats<input name="capacity" type="number" min={1} required defaultValue={20} /></label>
          <label>Most seats per booking<input name="maxSeats" type="number" min={1} max={20} required defaultValue={2} /></label>
          <label>Member price per seat, in rand<input name="price" type="number" min={0} step="1" required defaultValue={0} /></label>
          <label>Admission<select name="admission" defaultValue="members_only">{ADMISSIONS.map((a) => <option key={a} value={a}>{ADMISSION_LABEL[a]}</option>)}</select></label>
        </div>
        <label>One-line description<input name="summary" maxLength={240} /></label>
        <label className="check"><input type="checkbox" name="openToGuests" /> Open to guests (shown without its date or seat numbers)</label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div><button className="btn" disabled={pending}>{pending ? 'Saving' : 'Create draft'}</button></div>
      </form>
      </> : null}
    </>
  );
}
