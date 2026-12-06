'use client';

import { useState } from 'react';
import type { StaffTvEpisode, StaffTvSeries } from '@quintara/api-client';
import { formatDuration } from '@quintara/domain';
import type { PublishStatus } from '@quintara/domain';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Drawer } from '@/components/drawer';
import { PhotoUpload, thumb } from '@/components/photo-upload';

/**
 * The picture of a series or an episode, shown in the apps' TV pages. Without one, an episode shows a house
 * photograph that suits it (replaceable under Photography).
 */
function TvPicture({ path, label, onSave }: { path: string | null; label: string; onSave: (imageId: string | null) => Promise<void> }) {
  const { run, pending, error } = useRun();
  const [open, setOpen] = useState(false);
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div className="row" style={{ alignItems: 'center' }}>
        {path ? <img src={thumb(path, 160)} alt="" style={{ width: 128, height: 72, objectFit: 'cover', borderRadius: 4 }} /> : <span className="muted" style={{ fontSize: 13 }}>No picture yet</span>}
        <button type="button" className="btn ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : path ? `Change the ${label} picture` : `Add a ${label} picture`}</button>
        {path ? <button type="button" className="btn ghost" disabled={pending} onClick={() => { if (window.confirm(`Remove the ${label} picture?`)) void run(() => onSave(null)); }}>Remove picture</button> : null}
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {open ? <PhotoUpload frame="landscape" source={path ?? undefined} actionLabel="Use this picture" hint="Shown at 16:9 on the TV pages: a landscape photograph of at least 1920 px looks sharpest"
        onUploaded={async (photo) => { await onSave(photo.id); setOpen(false); }} /> : null}
    </div>
  );
}

const STATUS: Record<PublishStatus, string> = { draft: 'Draft', published: 'Published', archived: 'Archived' };
const tone = (status: PublishStatus) => (status === 'published' ? 'ok' : status === 'draft' ? 'gold' : '');

/** The "coming soon" controls, the same for a programme and an episode: a tick, and an optional premiere date. */
function ComingSoonFields({ comingSoon = false, premieresOn = null }: { comingSoon?: boolean; premieresOn?: string | null }) {
  return (
    <div className="row" style={{ alignItems: 'end', gap: 16 }}>
      <label className="check"><input name="comingSoon" type="checkbox" defaultChecked={comingSoon} /> Coming soon: show the details, not the video</label>
      <label>Premieres on (optional)<input name="premieresOn" type="date" defaultValue={premieresOn ?? ''} /></label>
    </div>
  );
}
const comingFrom = (f: FormData) => ({ comingSoon: f.get('comingSoon') === 'on', premieresOn: String(f.get('premieresOn') ?? '') || null });

export default function TvPage() {
  const { api } = useAdmin();
  const state = useLoad((client) => client.listTvSeries());
  const { run, pending, error } = useRun();
  return (
    <>
      <div><h1>Quintara TV</h1><p className="lede">Each programme (series) holds its episodes. Viewers see an episode once it and its programme are both published; mark either "coming soon" to show its details and premiere date without the video. Videos are streamed from your video host: paste the secure address it gives you.</p></div>
      <Loaded state={state}>
        {(list) => list.length === 0 ? <p className="note">No series yet.</p> : <>{list.map((s) => <SeriesPanel key={s.id} series={s} onChanged={state.reload} />)}</>}
      </Loaded>
      <h2>New programme</h2>
      <form className="panel" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget, f = new FormData(form);
        void run(() => api.createTvSeries({ title: String(f.get('title') ?? '').trim(), summary: String(f.get('summary') ?? '').trim(), ...comingFrom(f) }), () => { form.reset(); state.reload(); });
      }}>
        <div className="form"><label>Title<input name="title" required minLength={2} maxLength={120} /></label><label>One-line description<input name="summary" maxLength={600} /></label></div>
        <ComingSoonFields />
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div><button className="btn" disabled={pending}>{pending ? 'Saving' : 'Create draft'}</button></div>
      </form>
    </>
  );
}

function SeriesPanel({ series: s, onChanged }: { series: StaffTvSeries; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [editing, setEditing] = useState(false);
  function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, f = new FormData(form), text = (key: string) => String(f.get(key) ?? '').trim();
    void run(() => api.createTvEpisode(s.id, { title: text('title'), summary: text('summary'), durationSeconds: Math.round(Number(f.get('minutes')) * 60), videoUrl: text('video') || null, audience: f.get('open') === 'on' ? 'public' : 'members', ...comingFrom(f) }), () => { form.reset(); onChanged(); });
  }
  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><h2 style={{ margin: 0 }}>{s.title}</h2><span className="muted">{s.summary}</span></div>
        <div className="row">
          {s.comingSoon ? <span className="chip gold">Coming soon{s.premieresOn ? `, ${s.premieresOn}` : ''}</span> : null}
          <span className={`chip ${tone(s.status)}`}>{STATUS[s.status]}</span>
          <button className="btn ghost" aria-expanded={editing} onClick={() => setEditing(true)} aria-label={`Edit ${s.title}`}>Edit</button>
          {s.status !== 'published' ? <button className="btn" disabled={pending} onClick={() => run(() => api.updateTvSeries(s.id, { status: 'published' }), onChanged)}>Publish</button> : <button className="btn ghost" disabled={pending} onClick={() => run(() => api.updateTvSeries(s.id, { status: 'draft' }), onChanged)}>Unpublish</button>}
        </div>
      </div>
      {editing ? (
        <Drawer kicker="Quintara TV · Programme" title={s.title} onClose={() => setEditing(false)} footer={<>
          {s.status !== 'published' ? <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateTvSeries(s.id, { status: 'published' }), onChanged)}>Publish</button> : <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateTvSeries(s.id, { status: 'draft' }), onChanged)}>Unpublish</button>}
          <span className="sp" />
          <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>
          <button className="btn" form={`series-${s.id}`} disabled={pending}>{pending ? 'Saving' : 'Save changes'}</button>
        </>}>
        <form id={`series-${s.id}`} aria-label={`Edit ${s.title}`} style={{ display: 'grid', gap: 12 }} onSubmit={(event) => {
          event.preventDefault();
          const f = new FormData(event.currentTarget);
          void run(() => api.updateTvSeries(s.id, { title: String(f.get('title') ?? '').trim(), summary: String(f.get('summary') ?? '').trim(), ...comingFrom(f) }), () => { setEditing(false); onChanged(); });
        }}>
          <label>Programme title<input name="title" required minLength={2} maxLength={120} defaultValue={s.title} /></label>
          <label>Description<textarea name="summary" maxLength={600} rows={3} defaultValue={s.summary} /></label>
          <ComingSoonFields comingSoon={s.comingSoon} premieresOn={s.premieresOn} />
          <TvPicture path={s.imagePath} label="series" onSave={async (imageId) => { await api.updateTvSeries(s.id, { imageId }); onChanged(); }} />
          {error ? <p className="error" role="alert">{error}</p> : null}
        </form>
        </Drawer>
      ) : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
      {s.episodes.length ? (
        <div className="scroll"><table>
          <thead><tr><th>Episode</th><th>Length</th><th>Who can watch</th><th>Video</th><th>Viewers</th><th>Status</th><th></th></tr></thead>
          <tbody>{s.episodes.map((e) => <EpisodeRow key={e.id} episode={e} onChanged={onChanged} />)}</tbody>
        </table></div>
      ) : <p className="muted">No episodes yet.</p>}
      <form onSubmit={add} style={{ display: 'grid', gap: 12 }}>
        <div className="form">
          <label>New episode for {s.title}<input name="title" required minLength={2} maxLength={120} /></label>
          <label>Length, in minutes<input name="minutes" type="number" min={1} max={1440} required defaultValue={30} /></label>
          <label>Video address (https, optional for now)<input name="video" type="url" placeholder="https://" /></label>
        </div>
        <label>One-line description<input name="summary" maxLength={600} /></label>
        <label className="check"><input name="open" type="checkbox" /> Open to everyone, not only members</label>
        <ComingSoonFields />
        <div><button className="btn ghost" disabled={pending}>Add episode to {s.title} as a draft</button></div>
      </form>
    </div>
  );
}

function EpisodeRow({ episode: e, onChanged }: { episode: StaffTvEpisode; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [editing, setEditing] = useState(false);
  const drawer = editing ? (
    <Drawer kicker={`Episode ${e.number}`} title={e.title} onClose={() => setEditing(false)} footer={<>
      {e.status !== 'published' ? <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateTvEpisode(e.id, { status: 'published' }), onChanged)}>Publish</button> : <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateTvEpisode(e.id, { status: 'archived' }), onChanged)}>Withdraw</button>}
      <span className="sp" />
      <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>
      <button className="btn" form={`episode-${e.id}`} disabled={pending}>{pending ? 'Saving' : 'Save changes'}</button>
    </>}>
        <form id={`episode-${e.id}`} aria-label={`Edit ${e.title}`} style={{ display: 'grid', gap: 12 }} onSubmit={(event) => {
          event.preventDefault();
          const f = new FormData(event.currentTarget), text = (key: string) => String(f.get(key) ?? '').trim();
          void run(() => api.updateTvEpisode(e.id, { title: text('title'), summary: text('summary'), durationSeconds: Math.round(Number(f.get('minutes')) * 60), videoUrl: text('video') || null, ...comingFrom(f) }), () => { setEditing(false); onChanged(); });
        }}>
          <div className="form">
            <label>Episode title<input name="title" required minLength={2} maxLength={120} defaultValue={e.title} /></label>
            <label>Length, in minutes<input name="minutes" type="number" min={1} max={1440} required defaultValue={Math.max(1, Math.round(e.durationSeconds / 60))} /></label>
            <label>Video address (https)<input name="video" type="url" placeholder="https://" defaultValue={e.videoUrl ?? ''} /></label>
          </div>
          <label>Description<input name="summary" maxLength={600} defaultValue={e.summary} /></label>
          <ComingSoonFields comingSoon={e.comingSoon} premieresOn={e.premieresOn} />
          <TvPicture path={e.imagePath} label="episode" onSave={async (imageId) => { await api.updateTvEpisode(e.id, { imageId }); onChanged(); }} />
          {error ? <p className="error" role="alert">{error}</p> : null}
        </form>
    </Drawer>
  ) : null;
  return (
    <tr>
      <td>{e.number}. {e.title}<small>{e.summary || 'No description'}</small>{error ? <small className="error" role="alert">{error}</small> : null}</td>
      <td>{formatDuration(e.durationSeconds)}</td>
      <td><select className="small" aria-label={`Audience for ${e.title}`} value={e.audience} disabled={pending} onChange={(event) => run(() => api.updateTvEpisode(e.id, { audience: event.target.value as 'public' | 'members' }), onChanged)}><option value="members">Members</option><option value="public">Everyone</option></select></td>
      <td>{e.comingSoon ? <span className="chip gold">Coming soon{e.premieresOn ? `, ${e.premieresOn}` : ''}</span> : e.videoUrl ? <span className="chip ok">Linked</span> : <span className="chip gold">No video yet</span>}</td>
      <td>{e.viewers}</td>
      <td><span className={`chip ${tone(e.status)}`}>{STATUS[e.status]}</span></td>
      <td className="row"><button className="btn ghost" onClick={() => setEditing(true)} aria-label={`Edit ${e.title}`}>Edit</button>{drawer}{e.status !== 'published' ? <button className="btn" disabled={pending} onClick={() => run(() => api.updateTvEpisode(e.id, { status: 'published' }), onChanged)}>Publish</button> : <button className="btn ghost" disabled={pending} onClick={() => run(() => api.updateTvEpisode(e.id, { status: 'archived' }), onChanged)}>Withdraw</button>}</td>
    </tr>
  );
}
