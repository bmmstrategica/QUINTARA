'use client';

/**
 * House photographs: the photographs the apps ship with (page headers, menu panels, the cities, and the stand-ins an
 * experience, partner, service or Maison piece shows until it has its own). Staff replace any of them with Quintara's
 * own photograph for the city being viewed, and can go back to the original at any time.
 */
import { useState } from 'react';
import { SCENE_GROUPS, sceneLabel } from '@quintara/design-tokens';
import type { Scene } from '@quintara/design-tokens';
import type { StaffPhotograph } from '@quintara/api-client';
import { PhotoPosition } from '@/components/photo-position';
import { PhotoUpload, thumb } from '@/components/photo-upload';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

export function HousePhotographs() {
  const photos = useLoad((api) => api.listPhotographs({ area: 'house' }));
  return (
    <section aria-labelledby="house-heading" className="stack" style={{ display: 'grid', gap: 16 }}>
      <div>
        <h2 id="house-heading">House photographs</h2>
        <p className="muted">The photographs the apps come with. Replace any of them with Quintara&rsquo;s own for this city: the web app, the mobile app and the
          Maison Quintara shop show yours instead. &ldquo;Restore the original&rdquo; brings the original back.</p>
      </div>
      <Loaded state={photos}>
        {(list) => (
          <>
            {SCENE_GROUPS.map((group) => (
              <div key={group.title}>
                <h3 style={{ margin: '0 0 2px' }}>{group.title}</h3>
                <p className="muted" style={{ margin: '0 0 10px', fontSize: 13 }}>{group.note}</p>
                <div className="photo-grid">
                  {group.scenes.map((scene) => <HouseCard key={scene} scene={scene} photo={list.find((p) => p.scene === scene) ?? null} onChanged={photos.reload} />)}
                </div>
              </div>
            ))}
          </>
        )}
      </Loaded>
    </section>
  );
}

function HouseCard({ scene, photo: p, onChanged }: { scene: Scene; photo: StaffPhotograph | null; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [open, setOpen] = useState<'replace' | 'position' | 'crop' | null>(null);
  const [altText, setAltText] = useState(p?.alt ?? '');
  const label = sceneLabel(scene);
  const save = (changes: Parameters<typeof api.updatePhotograph>[1]) => p && run(() => api.updatePhotograph(p.id, changes), onChanged);
  return (
    <article className="photo-card" aria-label={`House photograph: ${label}`}>
      <img src={p ? thumb(p.src, 340) : `/photos/${scene}-800.webp`} alt={p?.alt || ''} loading="lazy" style={p ? { objectPosition: `${p.focusX ?? 50}% ${p.focusY ?? 50}%` } : undefined} />
      <div className="photo-card-body">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>{label}</strong>
          <span className={`chip ${p ? (p.isActive ? 'ok' : '') : 'gold'}`}>{p ? (p.isActive ? 'Your photograph' : 'Yours, hidden') : 'Original'}</span>
        </div>
        {p ? (
          <>
            <label>Description<input defaultValue={p.alt} maxLength={200} onBlur={(event) => { const v = event.target.value.trim(); if (v !== p.alt) void save({ altText: v }); }} /></label>
            <label>Credit<input defaultValue={p.credit} maxLength={120} onBlur={(event) => { const v = event.target.value.trim(); if (v !== p.credit) void save({ credit: v }); }} /></label>
          </>
        ) : null}
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="row">
          <button className="btn ghost" aria-expanded={open === 'replace'} onClick={() => setOpen(open === 'replace' ? null : 'replace')}>{open === 'replace' ? 'Close' : 'Replace'}</button>
          {p ? <>
            <button className="btn ghost" aria-expanded={open === 'position'} onClick={() => setOpen(open === 'position' ? null : 'position')}>{open === 'position' ? 'Close' : 'Position'}</button>
            <button className="btn ghost" aria-expanded={open === 'crop'} onClick={() => setOpen(open === 'crop' ? null : 'crop')}>{open === 'crop' ? 'Close' : 'Crop'}</button>
            <button className="btn ghost" disabled={pending} onClick={() => void save({ isActive: !p.isActive })}>{p.isActive ? 'Show the original' : 'Show yours'}</button>
            <button className="btn ghost" disabled={pending} onClick={() => { if (window.confirm(`Restore the original ${label} photograph? Yours is removed.`)) void run(() => api.deletePhotograph(p.id), onChanged); }}>Restore the original</button>
          </> : null}
        </div>
        {open === 'replace' ? (
          <div className="form">
            <label>Description, read aloud to people who cannot see it<input maxLength={200} value={altText} onChange={(event) => setAltText(event.target.value)} /></label>
            <PhotoUpload frame="landscape" actionLabel="Use this photograph" hint="Shown wide across headers and cards: a landscape photograph of at least 2400 px looks sharpest"
              onUploaded={async (photo) => { await api.createPhotograph({ area: 'house', scene, imageId: photo.id, altText: altText.trim() }); setOpen(null); onChanged(); }} />
          </div>
        ) : null}
        {open === 'position' && p ? (
          <PhotoPosition src={p.src} alt={p.alt} focusX={p.focusX} focusY={p.focusY} onCancel={() => setOpen(null)}
            onSave={async (focus) => { await api.updatePhotograph(p.id, focus); setOpen(null); onChanged(); }} />
        ) : null}
        {open === 'crop' && p ? (
          <PhotoUpload frame="landscape" source={p.src} actionLabel="Save the crop" hint="Cropping starts from your photograph now in use"
            onUploaded={async (photo) => { await api.updatePhotograph(p.id, { imageId: photo.id }); setOpen(null); onChanged(); }} />
        ) : null}
      </div>
    </article>
  );
}
