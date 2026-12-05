'use client';

/**
 * Photography: photographs for experiences, partners and services, shown with them in the web and mobile apps
 * (the first is the cover), a library for photographs kept for later, and the house photographs (the ones the apps
 * come with, which staff can replace). Staff see the areas their role manages.
 * The home page welcome and Maison Quintara pieces keep their own photographs, on their own pages.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { PhotoSubjects, StaffPhotograph } from '@quintara/api-client';
import type { PhotoArea, PhotoSubjectArea } from '@quintara/domain';
import { HousePhotographs } from '@/components/house-photos';
import { PhotoPosition } from '@/components/photo-position';
import { PhotoUpload, thumb } from '@/components/photo-upload';
import { Loaded, useAdmin, useCan, useLoad, useRun } from '@/lib/admin';

const AREA_LABEL: Record<PhotoArea, string> = { experience: 'Experiences', partner: 'Partners', service: 'Services', library: 'Library', house: 'House photographs' };
const ONE: Record<PhotoArea, string> = { experience: 'experience', partner: 'partner', service: 'service', library: 'library', house: 'house photograph' };
const HINT: Record<PhotoArea, string> = {
  experience: 'Shown on the experience in the apps; the first is the cover on the calendar. A landscape photograph of at least 2400 px looks sharpest',
  partner: 'Shown on the partner in the Lifestyle directory; the first is the cover',
  service: 'Shown on the service in the Lifestyle directory; the first is the cover',
  library: 'Kept here for later and not shown anywhere until it is moved onto an experience, partner or service',
  house: 'Replaces one of the photographs the apps come with',
};

type Filter = PhotoArea | 'all';

export default function PhotographyPage() {
  const subjects = useLoad((api) => api.listPhotoSubjects());
  const [filter, setFilter] = useState<Filter>('all');
  const [subjectFilter, setSubjectFilter] = useState('');
  // Opened from an experience, partner or service: ?area=experience&subject=<id>.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), area = q.get('area') as PhotoArea | null;
    if (area && area in AREA_LABEL) { setFilter(area); setSubjectFilter(q.get('subject') ?? ''); }
  }, []);
  const canHouse = useCan('admin.content.manage');
  const photos = useLoad((api) => api.listPhotographs(filter === 'all' ? {} : { area: filter, ...(subjectFilter ? { subjectId: subjectFilter } : {}) }), [filter, subjectFilter]);
  const areas = useMemo<PhotoArea[]>(() => [...(Object.keys(subjects.data ?? {}) as PhotoArea[]), 'library'], [subjects.data]);
  const choices = filter !== 'all' && filter !== 'library' && filter !== 'house' ? subjects.data?.[filter] ?? [] : [];
  return (
    <>
      <div>
        <h1>Photography</h1>
        <p className="lede">Photographs for experiences, partners and services, shown with them on the web app and the mobile app in the order set here; the first is the cover.
          The library keeps photographs for later, and the house photographs further down replace the photographs the apps come with. Every photograph is checked, cleaned of camera and location details, and stored with sharp copies for every screen.</p>
        <OtherPhotographs />
      </div>
      <Loaded state={subjects}>
        {(data) => <AddPhotographs subjects={data} areas={areas} initialArea={filter === 'all' ? null : filter} initialSubject={subjectFilter} onAdded={photos.reload} />}
      </Loaded>
      <h2>Photographs</h2>
      <div className="chip-filters" role="group" aria-label="Show photographs for">
        <span className="label">Show</span>
        {(['all', ...areas] as Filter[]).map((key) => (
          <button key={key} type="button" className="chip" aria-pressed={filter === key} onClick={() => { setFilter(key); setSubjectFilter(''); }}>{key === 'all' ? 'All' : AREA_LABEL[key]}</button>
        ))}
      </div>
      {choices.length ? (
        <div className="filters">
          <label>{AREA_LABEL[filter as PhotoArea].replace(/s$/, '')}
            <select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)}>
              <option value="">All {AREA_LABEL[filter as PhotoArea].toLowerCase()}</option>
              {choices.map((s) => <option key={s.id} value={s.id}>{s.name}{s.detail ? ` (${s.detail})` : ''}</option>)}
            </select>
          </label>
        </div>
      ) : null}
      <Loaded state={photos}>
        {(all) => { const list = all.filter((p) => p.area !== 'house'); return list.length === 0 ? <p className="note">No photographs here yet. Add some above.</p> : (
          <div className="photo-grid">
            {list.map((p) => <PhotoCard key={`${p.id}:${p.src}`} photo={p} subjects={subjects.data ?? {}} areas={areas} onChanged={photos.reload} />)}
          </div>
        ); }}
      </Loaded>
      {canHouse ? <HousePhotographs /> : null}
    </>
  );
}

/** Where the other photographs are managed, for staff whose role opens those pages. */
function OtherPhotographs() {
  const home = useCan('admin.content.manage'), maison = useCan('admin.boutique.manage');
  if (!home && !maison) return null;
  return (
    <p className="muted">The home page welcome and the pieces of Maison Quintara keep their photographs on their own pages:{' '}
      {home ? <Link href="/home">Home page</Link> : null}{home && maison ? ' and ' : ''}{maison ? <Link href="/boutique">Maison Quintara</Link> : null}.</p>
  );
}

function SubjectPicker({ area, subjects, value, onChange, label = 'For' }: { area: PhotoArea; subjects: PhotoSubjects; value: string; onChange: (id: string) => void; label?: string }) {
  if (area === 'library' || area === 'house') return null;
  const list = subjects[area as PhotoSubjectArea] ?? [];
  return (
    <label>{label} {ONE[area]}
      <select required value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose the {ONE[area]}</option>
        {list.map((s) => <option key={s.id} value={s.id}>{s.name}{s.detail ? ` (${s.detail})` : ''}</option>)}
      </select>
    </label>
  );
}

function AddPhotographs({ subjects, areas, initialArea, initialSubject, onAdded }: { subjects: PhotoSubjects; areas: PhotoArea[]; initialArea: PhotoArea | null; initialSubject: string; onAdded: () => void }) {
  const { api } = useAdmin();
  const [area, setArea] = useState<PhotoArea>(initialArea && areas.includes(initialArea) ? initialArea : areas[0]!);
  const [subjectId, setSubjectId] = useState(initialSubject);
  const [altText, setAltText] = useState('');
  const [caption, setCaption] = useState('');
  const [credit, setCredit] = useState('');
  const [added, setAdded] = useState(0);
  useEffect(() => { if (initialArea && areas.includes(initialArea)) { setArea(initialArea); setSubjectId(initialSubject); } }, [initialArea, initialSubject, areas]);
  const ready = area === 'library' || Boolean(subjectId);
  return (
    <section className="panel" aria-label="Add a photograph">
      <h2 style={{ margin: 0 }}>Add a photograph</h2>
      <div className="form">
        <label>Where it is used
          <select value={area} onChange={(event) => { setArea(event.target.value as PhotoArea); setSubjectId(''); }}>
            {areas.map((a) => <option key={a} value={a}>{a === 'library' ? 'The library (kept for later)' : AREA_LABEL[a]}</option>)}
          </select>
        </label>
        <SubjectPicker area={area} subjects={subjects} value={subjectId} onChange={setSubjectId} />
        <label>Description, read aloud to people who cannot see it<input maxLength={200} value={altText} placeholder="Guests at a long table under the vines" onChange={(event) => setAltText(event.target.value)} /></label>
        <label>Caption (optional)<input maxLength={160} value={caption} onChange={(event) => setCaption(event.target.value)} /></label>
        <label>Photographer, for the credit (optional)<input maxLength={120} value={credit} onChange={(event) => setCredit(event.target.value)} /></label>
      </div>
      {ready ? (
        <PhotoUpload key={`${area}:${subjectId}:${added}`} frame={area === 'library' ? 'original' : 'landscape'} hint={HINT[area]} actionLabel="Add photograph"
          onUploaded={async (photo) => {
            await api.createPhotograph({ area, subjectId: area === 'library' ? null : subjectId, imageId: photo.id, altText: altText.trim(), caption: caption.trim(), credit: credit.trim() });
            setAltText(''); setCaption(''); setAdded((n) => n + 1); onAdded();
          }} />
      ) : <p className="muted">Choose the {ONE[area]} first, then the photograph.</p>}
    </section>
  );
}

function PhotoCard({ photo: p, subjects, areas, onChanged }: { photo: StaffPhotograph; subjects: PhotoSubjects; areas: PhotoArea[]; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [open, setOpen] = useState<'position' | 'crop' | 'move' | null>(null);
  const [moveArea, setMoveArea] = useState<PhotoArea>(p.area);
  const [moveTo, setMoveTo] = useState(p.subjectId ?? '');
  const save = (changes: Parameters<typeof api.updatePhotograph>[1]) => run(() => api.updatePhotograph(p.id, changes), onChanged);
  const text = (field: 'altText' | 'caption' | 'credit', current: string) => (event: React.FocusEvent<HTMLInputElement>) => {
    const value = event.target.value.trim();
    if (value !== current) void save({ [field]: value });
  };
  return (
    <article className="photo-card" aria-label={p.alt || p.caption || 'Photograph'}>
      <img src={thumb(p.src, 340)} alt={p.alt} style={{ objectPosition: `${p.focusX ?? 50}% ${p.focusY ?? 50}%` }} />
      <div className="photo-card-body">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="chip gold">{p.area === 'library' ? 'Library' : ONE[p.area]}</span>
          <span className={`chip ${p.isActive ? 'ok' : ''}`}>{p.isActive ? 'Showing' : 'Hidden'}</span>
        </div>
        {p.subjectName ? <strong>{p.subjectName}</strong> : p.area !== 'library' ? <strong className="muted">No longer listed</strong> : null}
        {p.width && p.height ? <small className="muted">{p.width.toLocaleString('en-ZA')} × {p.height.toLocaleString('en-ZA')} px</small> : null}
        <label>Description<input defaultValue={p.alt} maxLength={200} onBlur={text('altText', p.alt)} /></label>
        <label>Caption<input defaultValue={p.caption} maxLength={160} onBlur={text('caption', p.caption)} /></label>
        <label>Credit<input defaultValue={p.credit} maxLength={120} onBlur={text('credit', p.credit)} /></label>
        {p.area !== 'library' ? <label>Order (lowest first; the first is the cover)<input type="number" min={0} max={10000} defaultValue={p.position} onBlur={(event) => { if (Number(event.target.value) !== p.position) void save({ position: Number(event.target.value) }); }} /></label> : null}
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="row">
          {p.area !== 'library' ? <button className="btn ghost" disabled={pending} onClick={() => void save({ isActive: !p.isActive })}>{p.isActive ? 'Hide' : 'Show'}</button> : null}
          <button className="btn ghost" aria-expanded={open === 'position'} onClick={() => setOpen(open === 'position' ? null : 'position')}>{open === 'position' ? 'Close' : 'Position'}</button>
          <button className="btn ghost" aria-expanded={open === 'crop'} onClick={() => setOpen(open === 'crop' ? null : 'crop')}>{open === 'crop' ? 'Close' : 'Crop'}</button>
          <button className="btn ghost" aria-expanded={open === 'move'} onClick={() => setOpen(open === 'move' ? null : 'move')}>{open === 'move' ? 'Close' : 'Move'}</button>
          <button className="btn ghost" disabled={pending} onClick={() => { if (window.confirm('Remove this photograph? It is deleted from storage too, unless it is also used elsewhere.')) void run(() => api.deletePhotograph(p.id), onChanged); }}>Remove</button>
        </div>
        {open === 'move' ? (
          <form className="form" onSubmit={(event) => { event.preventDefault(); void run(() => api.updatePhotograph(p.id, { area: moveArea, subjectId: moveArea === 'library' ? null : moveTo }), () => { setOpen(null); onChanged(); }); }}>
            <label>Move to
              <select value={moveArea} onChange={(event) => { setMoveArea(event.target.value as PhotoArea); setMoveTo(''); }}>
                {areas.map((a) => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
              </select>
            </label>
            <SubjectPicker area={moveArea} subjects={subjects} value={moveTo} onChange={setMoveTo} label="Which" />
            <div><button className="btn" disabled={pending || (moveArea !== 'library' && !moveTo)}>Move</button></div>
          </form>
        ) : null}
        {open === 'position' ? (
          <PhotoPosition src={p.src} alt={p.alt} focusX={p.focusX} focusY={p.focusY} onCancel={() => setOpen(null)}
            onSave={async (focus) => { await api.updatePhotograph(p.id, focus); setOpen(null); onChanged(); }} />
        ) : null}
        {open === 'crop' ? (
          <PhotoUpload frame="landscape" source={p.src} actionLabel="Save the crop" hint="Cropping starts from the photograph now in use. To bring back a part already cut away, upload the original again"
            onUploaded={async (photo) => { await api.updatePhotograph(p.id, { imageId: photo.id }); setOpen(null); onChanged(); }} />
        ) : null}
      </div>
    </article>
  );
}
