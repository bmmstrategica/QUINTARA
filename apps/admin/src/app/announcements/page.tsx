'use client';

import { ANNOUNCEMENT_AUDIENCE_LABEL, ANNOUNCEMENT_AUDIENCES } from '@quintara/domain';
import type { AnnouncementAudience, AnnouncementInput, StaffAnnouncement } from '@quintara/domain';
import { useState } from 'react';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

/** A date and time from the form (the browser's own time zone) as an instant, or null when left empty. */
const toInstant = (local: string) => (local ? new Date(local).toISOString() : null);
/** An instant as the value of a datetime-local field, in the browser's time zone. */
const toLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso), pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const when = (iso: string) => new Date(iso).toLocaleString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Where an announcement stands now: a draft, waiting for its start, showing, or over. */
function status(a: StaffAnnouncement): [string, string] {
  if (!a.isPublished) return ['Draft', ''];
  const now = Date.now();
  if (a.startsAt && Date.parse(a.startsAt) > now) return ['Scheduled', 'gold'];
  if (a.endsAt && Date.parse(a.endsAt) <= now) return ['Ended', ''];
  return ['Showing', 'ok'];
}

/** Announcements: the channel for broadcasting to the public and to members, from the console. */
export default function AnnouncementsPage() {
  const { api, market } = useAdmin();
  const announcements = useLoad((client) => client.listAnnouncements());
  const { run, pending, error } = useRun();
  const empty = { title: '', body: '', audience: 'everyone' as AnnouncementAudience, allCities: true, linkUrl: '', linkLabel: '', startsAt: '', endsAt: '' };
  const [form, setForm] = useState(empty);
  const set = (key: 'title' | 'body' | 'linkUrl' | 'linkLabel' | 'startsAt' | 'endsAt') => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: event.target.value });
  const submit = (isPublished: boolean) => run(() => api.createAnnouncement({
    title: form.title, body: form.body, audience: form.audience, allCities: form.allCities, linkUrl: form.linkUrl, linkLabel: form.linkLabel,
    startsAt: toInstant(form.startsAt), endsAt: toInstant(form.endsAt), isPublished,
  }), () => { setForm(empty); announcements.reload(); });

  return (
    <>
      <div>
        <h1>Announcements</h1>
        <p className="lede">Broadcast news from the house. Each announcement shows at the top of the home page, for everyone (members, guests and visitors) or for members only, in every city or in {market ? market.name : 'the city chosen above'} alone. Set a start or an end to schedule it; leave them empty to show it now, until you hide it.</p>
      </div>

      <h2>Broadcast an announcement</h2>
      <form className="panel" aria-label="Broadcast an announcement" onSubmit={(event) => { event.preventDefault(); void submit(true); }}>
        <div className="form">
          <label>Title<input value={form.title} onChange={set('title')} required minLength={2} maxLength={120} placeholder="Applications for The Penthouse Sessions close on 15 December." /></label>
          <label>Message (optional)<textarea value={form.body} onChange={set('body')} maxLength={1000} rows={3} placeholder="A line or two more, if needed." /></label>
        </div>
        <fieldset className="choice">
          <legend>Who sees it</legend>
          {ANNOUNCEMENT_AUDIENCES.map((a) => (
            <label key={a} className="check"><input type="radio" name="audience" value={a} checked={form.audience === a} onChange={() => setForm({ ...form, audience: a })} />{ANNOUNCEMENT_AUDIENCE_LABEL[a]}</label>
          ))}
        </fieldset>
        <fieldset className="choice">
          <legend>Where</legend>
          <label className="check"><input type="radio" name="where" checked={form.allCities} onChange={() => setForm({ ...form, allCities: true })} />Every city</label>
          <label className="check"><input type="radio" name="where" checked={!form.allCities} disabled={!market} onChange={() => setForm({ ...form, allCities: false })} />{market ? `${market.name} only` : 'One city only (choose the city above first)'}</label>
        </fieldset>
        <div className="form">
          <label>Link (optional): a page of the site or an https address<input value={form.linkUrl} onChange={set('linkUrl')} maxLength={300} placeholder="/experiences" /></label>
          <label>Link text<input value={form.linkLabel} onChange={set('linkLabel')} maxLength={40} placeholder="See the evening" /></label>
          <label>Starts (optional)<input type="datetime-local" value={form.startsAt} onChange={set('startsAt')} /></label>
          <label>Ends (optional)<input type="datetime-local" value={form.endsAt} onChange={set('endsAt')} /></label>
        </div>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="row">
          <button className="btn" disabled={pending}>{pending ? 'Publishing' : form.startsAt ? 'Schedule announcement' : 'Publish announcement'}</button>
          <button type="button" className="btn ghost" disabled={pending} onClick={() => { if ((document.querySelector('form[aria-label="Broadcast an announcement"]') as HTMLFormElement | null)?.reportValidity() !== false) void submit(false); }}>Save as draft</button>
        </div>
      </form>

      <h2>Announcements</h2>
      <Loaded state={announcements}>
        {(list) => list.length === 0 ? <p className="note">No announcements yet.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Announcement</th><th>Who sees it</th><th>Where</th><th>When</th><th>Status</th><th></th></tr></thead>
            <tbody>{list.map((a) => <AnnouncementRow key={a.id} announcement={a} onChanged={announcements.reload} />)}</tbody>
          </table></div>
        )}
      </Loaded>
    </>
  );
}

function AnnouncementRow({ announcement: a, onChanged }: { announcement: StaffAnnouncement; onChanged: () => void }) {
  const { api, market } = useAdmin();
  const { run, pending, error } = useRun();
  const save = (changes: Partial<AnnouncementInput>) => run(() => api.updateAnnouncement(a.id, changes), onChanged);
  const onBlur = (key: 'title' | 'body' | 'linkUrl' | 'linkLabel') => (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = event.target.value.trim();
    if (value !== (key === 'linkUrl' ? a.linkUrl ?? '' : a[key])) void save({ [key]: value });
  };
  const [label, tone] = status(a);
  return (
    <tr>
      <td className="ann-main">
        <input aria-label="Title" defaultValue={a.title} maxLength={120} onBlur={onBlur('title')} />
        <textarea aria-label={`Message of “${a.title}”`} defaultValue={a.body} maxLength={1000} rows={2} placeholder="No message" onBlur={onBlur('body')} style={{ marginTop: 6 }} />
        <div className="ann-link">
          <input aria-label={`Link of “${a.title}”`} defaultValue={a.linkUrl ?? ''} maxLength={300} placeholder="Link (optional)" onBlur={onBlur('linkUrl')} />
          <input aria-label={`Link text of “${a.title}”`} defaultValue={a.linkLabel} maxLength={40} placeholder="Link text" onBlur={onBlur('linkLabel')} />
        </div>
        {error ? <small className="error" role="alert">{error}</small> : null}
      </td>
      <td>
        <select aria-label={`Who sees “${a.title}”`} value={a.audience} disabled={pending} onChange={(event) => void save({ audience: event.target.value as AnnouncementAudience })}>
          {ANNOUNCEMENT_AUDIENCES.map((x) => <option key={x} value={x}>{x === 'everyone' ? 'Everyone' : 'Members only'}</option>)}
        </select>
      </td>
      <td>
        <select aria-label={`Where “${a.title}” shows`} value={a.marketId ? 'one' : 'all'} disabled={pending || (!a.marketId && !market)} onChange={(event) => void save({ allCities: event.target.value === 'all' })}>
          <option value="all">Every city</option>
          <option value="one">{a.marketName ?? market?.name ?? 'This city'} only</option>
        </select>
      </td>
      <td style={{ minWidth: 210 }}>
        <label className="small">Starts<input type="datetime-local" defaultValue={toLocal(a.startsAt)} onBlur={(event) => { const v = toInstant(event.target.value); if (v !== a.startsAt) void save({ startsAt: v }); }} /></label>
        <label className="small">Ends<input type="datetime-local" defaultValue={toLocal(a.endsAt)} onBlur={(event) => { const v = toInstant(event.target.value); if (v !== a.endsAt) void save({ endsAt: v }); }} /></label>
        <small className="muted">Added {when(a.createdAt)}</small>
      </td>
      <td><span className={`chip ${tone}`}>{label}</span></td>
      <td>
        <div className="row">
          <button className="btn ghost" disabled={pending} onClick={() => save({ isPublished: !a.isPublished })}>{a.isPublished ? 'Hide' : 'Publish'}</button>
          <button className="btn ghost" disabled={pending} onClick={() => { if (window.confirm(`Remove “${a.title}”? It stops showing at once.`)) void run(() => api.deleteAnnouncement(a.id), onChanged); }}>Remove</button>
        </div>
      </td>
    </tr>
  );
}
