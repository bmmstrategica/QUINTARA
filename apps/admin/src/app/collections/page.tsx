'use client';

import type { StaffHomeCollection } from '@quintara/domain';
import { useState } from 'react';
import { PhotoUpload, thumb } from '@/components/photo-upload';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

/** Collections, "curated by the house": the cards on the home page that open one type of experience. */
export default function CollectionsPage() {
  const { api } = useAdmin();
  const collections = useLoad((client) => client.listHomeCollections());
  // The types of experience in this city, offered as the type a collection opens.
  const experiences = useLoad((client) => client.listExperiences());
  const types = experiences.data ? [...new Set(experiences.data.map((e) => e.category))].sort() : [];
  const { run, pending, error } = useRun();
  const empty = { title: '', subtitle: '', category: '', altText: '' };
  const [form, setForm] = useState(empty);
  const [imageId, setImageId] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value });
  return (
    <>
      <div>
        <h1>Collections</h1>
        <p className="lede">“Curated by the house” on the home page: a card for each theme of this city’s calendar, in the order shown. Each opens the experiences of the type you choose. Without a photograph of its own, a collection shows the house photograph for its type. With no collections, the home page shows the city’s three largest types of experience instead.</p>
      </div>
      <datalist id="experience-types">{types.map((t) => <option key={t} value={t} />)}</datalist>
      <Loaded state={collections}>
        {(list) => list.length === 0 ? <p className="note">No collections in this city yet.</p> : (
          <div className="scroll"><table>
            <thead><tr><th></th><th>Title and line</th><th>Opens</th><th>Order</th><th>Status</th><th></th></tr></thead>
            <tbody>{list.map((c) => <CollectionRow key={c.id} collection={c} onChanged={collections.reload} />)}</tbody>
          </table></div>
        )}
      </Loaded>
      <h2>Add a collection</h2>
      <form className="panel" aria-label="Add a collection" onSubmit={(event) => {
        event.preventDefault();
        void run(() => api.createHomeCollection({ ...form, imageId }), () => { setForm(empty); setImageId(null); collections.reload(); });
      }}>
        <div className="form">
          <label>Title<input value={form.title} onChange={set('title')} required minLength={2} maxLength={80} placeholder="The Winelands Edit" /></label>
          <label>Line under the title<input value={form.subtitle} onChange={set('subtitle')} maxLength={160} placeholder="Long lunches and slow weekends an hour from town" /></label>
          <label>Type of experience it opens<input list="experience-types" value={form.category} onChange={set('category')} maxLength={60} placeholder="Retreats" /></label>
          <label>Photograph description (for screen readers)<input value={form.altText} onChange={set('altText')} maxLength={200} /></label>
        </div>
        {imageId ? <p className="muted">Photograph ready. <button type="button" className="link" onClick={() => setImageId(null)}>Use the house photograph instead</button></p> : (
          <PhotoUpload frame="tall" actionLabel="Use this photograph" hint="Optional. Shown upright, as a tall card: a portrait photograph of at least 1600 px high looks sharpest"
            onUploaded={(photo) => { setImageId(photo.id); }} />
        )}
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div><button className="btn" disabled={pending}>{pending ? 'Adding' : 'Add collection'}</button></div>
      </form>
    </>
  );
}

function CollectionRow({ collection: c, onChanged }: { collection: StaffHomeCollection; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [photo, setPhoto] = useState(false);
  const save = (changes: Parameters<typeof api.updateHomeCollection>[1]) => run(() => api.updateHomeCollection(c.id, changes), onChanged);
  const onBlur = (key: 'title' | 'subtitle' | 'category' | 'altText') => (event: React.FocusEvent<HTMLInputElement>) => {
    const value = event.target.value.trim();
    if (value !== c[key]) void save({ [key]: value });
  };
  return (
    <>
      <tr>
        <td>{c.src ? <img src={thumb(c.src, 56)} alt="" style={{ width: 56, height: 76, objectFit: 'cover', borderRadius: 4 }} /> : <span className="chip">House photograph</span>}</td>
        <td>
          <input aria-label="Title" defaultValue={c.title} maxLength={80} onBlur={onBlur('title')} />
          <input aria-label="Line under the title" defaultValue={c.subtitle} maxLength={160} onBlur={onBlur('subtitle')} style={{ marginTop: 6 }} />
          {error ? <small className="error" role="alert">{error}</small> : null}
        </td>
        <td><input aria-label="Type of experience it opens" list="experience-types" defaultValue={c.category} maxLength={60} onBlur={onBlur('category')} placeholder="All experiences" /></td>
        <td><input aria-label="Order" type="number" min={0} max={10000} defaultValue={c.position} style={{ width: 90 }} onBlur={(event) => { if (Number(event.target.value) !== c.position) void save({ position: Number(event.target.value) }); }} /></td>
        <td><span className={`chip ${c.isActive ? 'ok' : ''}`}>{c.isActive ? 'Showing' : 'Hidden'}</span></td>
        <td className="row">
          <button className="btn ghost" disabled={pending} onClick={() => save({ isActive: !c.isActive })}>{c.isActive ? 'Hide' : 'Show'}</button>
          <button className="btn ghost" aria-expanded={photo} onClick={() => setPhoto(!photo)}>{photo ? 'Close' : 'Photograph'}</button>
          <button className="btn ghost" disabled={pending} onClick={() => { if (window.confirm(`Remove “${c.title}” from the home page?`)) void run(() => api.deleteHomeCollection(c.id), onChanged); }}>Remove</button>
        </td>
      </tr>
      {photo ? (
        <tr><td colSpan={6}>
          <div className="panel">
            <label>Photograph description (for screen readers)<input defaultValue={c.altText} maxLength={200} onBlur={onBlur('altText')} /></label>
            <PhotoUpload frame="tall" source={c.src ?? undefined} actionLabel={c.src ? 'Save' : 'Use this photograph'}
              hint={c.src ? 'Crop the photograph in use, or choose another to replace it' : 'Shown upright, as a tall card: a portrait photograph of at least 1600 px high looks sharpest'}
              onUploaded={async (uploaded) => { await api.updateHomeCollection(c.id, { imageId: uploaded.id }); setPhoto(false); onChanged(); }} />
            {c.src ? <div><button className="btn ghost" disabled={pending} onClick={() => save({ imageId: null })}>Use the house photograph instead</button></div> : null}
          </div>
        </td></tr>
      ) : null}
    </>
  );
}
