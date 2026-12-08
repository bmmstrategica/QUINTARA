'use client';

/**
 * Experience packages: several experiences at one price, such as the Luxury Week for visitors to Cape Town. Staff
 * with the experiences permission edit what is inside (in order, and with any of Quintara's own experiences), the
 * price, and whether it is published; and answer the requests guests and members send for their dates.
 */
import { useState } from 'react';
import { SCENES, sceneLabel } from '@quintara/design-tokens';
import { PACKAGE_AUDIENCE_LABEL, PACKAGE_AUDIENCES, PACKAGE_PRICE_BASIS, PACKAGE_PRICE_LABEL, packageQuote } from '@quintara/domain';
import type { ExperiencePackage, PackageInput, PackageItem, PackageRequest } from '@quintara/domain';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { fmtMoney, Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

const blank = (): PackageInput => ({ title: '', audience: 'tourists', summary: '', description: '', priceMinor: 0, priceBasis: 'person', days: 1, minGuests: 1, maxGuests: 8, items: [], included: [], scene: 'cape-town', imageId: null, status: 'draft', position: 0 });
const slug = (t: string, taken: string[]) => { const base = t.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'part'; let s = base, n = 2; while (taken.includes(s)) s = `${base}-${n++}`; return s; };

export default function PackagesPage() {
  const { api } = useAdmin();
  const list = useLoad((a) => a.call<ExperiencePackage[]>('GET', '/packages'));
  const requests = useLoad((a) => a.call<PackageRequest[]>('GET', '/package-requests'));
  const [editing, setEditing] = useState<{ id: string | null; value: PackageInput } | null>(null);
  const { run, pending, error } = useRun();
  const waiting = requests.data?.filter((r) => r.status === 'requested').length ?? 0;
  return (
    <>
      <div className="ph">
        <div><p className="kick">Experiences</p><h1>Packages</h1><p className="lede">Several experiences at one price, for visitors to the city and for members. Edit what is inside and the price; publish when ready.</p></div>
        <button className="btn" onClick={() => setEditing({ id: null, value: blank() })}><Icon name="plus" /> New package</button>
      </div>
      <Loaded state={list}>{(packages) => (
        <div className="two">
          {packages.length ? packages.map((p) => (
            <article key={p.id} className="card">
              <div className="row" style={{ justifyContent: 'space-between' }}><span className="tag plain">{PACKAGE_AUDIENCE_LABEL[p.audience]}</span><span className={`tag ${p.status === 'published' ? 'ok' : 'gold'}`}>{p.status === 'published' ? 'Published' : 'Draft'}</span></div>
              <h3 style={{ margin: '6px 0 2px' }}>{p.title}</h3>
              <p className="muted small" style={{ margin: 0 }}>{p.summary}</p>
              <p style={{ margin: '8px 0' }}><b>{fmtMoney(p.priceMinor, p.currency)}</b> <span className="muted small">{PACKAGE_PRICE_LABEL[p.priceBasis]} · {p.days} {p.days === 1 ? 'day' : 'days'} · {p.minGuests}–{p.maxGuests} guests</span></p>
              <ol className="muted small" style={{ margin: '0 0 10px', paddingLeft: 18 }}>{p.items.map((i) => <li key={i.id}>{i.title}{i.duration ? ` · ${i.duration}` : ''}</li>)}</ol>
              <div className="row"><button className="btn sm" onClick={() => setEditing({ id: p.id, value: { ...p } })}>Edit package</button></div>
            </article>
          )) : <p className="note">No packages yet. Create one to bring several experiences together at one price.</p>}
        </div>
      )}</Loaded>

      <section className="card" style={{ marginTop: 24 }}>
        <div className="card-h"><span className="mark"><Icon name="inbox" /></span><h3>Requests for dates</h3><span className="tag plain">{waiting} waiting</span></div>
        <p className="muted small">Guests and members ask for dates; nothing is booked or charged until you confirm with them. They are told your answer at once.</p>
        <Loaded state={requests}>{(rs) => rs.length ? (
          <table>
            <thead><tr><th>Who</th><th>Package</th><th>From</th><th className="num">Guests</th><th className="num">Quoted</th><th>Notes</th><th>Status</th><th /></tr></thead>
            <tbody>{rs.map((r) => (
              <tr key={r.id}>
                <td>{r.name || r.email}<div className="muted small">{r.email} · {r.kind === 'member' ? 'Member' : 'Guest'}</div></td>
                <td>{r.packageTitle}</td><td>{r.startDate}</td><td className="num">{r.guests}</td><td className="num">{fmtMoney(r.quotedMinor, r.currency)}</td>
                <td className="muted">{r.notes || '—'}</td>
                <td><span className={`tag ${r.status === 'confirmed' ? 'ok' : r.status === 'declined' ? 'bad' : 'gold'}`}>{r.status === 'requested' ? 'Waiting' : r.status === 'confirmed' ? 'Confirmed' : r.status === 'declined' ? 'Declined' : 'Cancelled'}</span></td>
                <td className="num">{r.status === 'requested' ? <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn sm" disabled={pending} onClick={() => void run(() => api.call('PATCH', `/package-requests/${r.id}`, { status: 'confirmed', note: window.prompt('A note for the guest (optional)') ?? '' }), requests.reload)}>Confirm</button>
                  <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('PATCH', `/package-requests/${r.id}`, { status: 'declined', note: window.prompt('Why, or other dates to suggest (optional)') ?? '' }), requests.reload)}>Decline</button>
                </div> : null}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <p className="note">No requests yet.</p>}</Loaded>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </section>

      {editing ? <PackageDrawer id={editing.id} initial={editing.value} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} /> : null}
    </>
  );
}

function PackageDrawer({ id, initial, onClose, onSaved }: { id: string | null; initial: PackageInput; onClose: () => void; onSaved: () => void }) {
  const { api } = useAdmin();
  const experiences = useLoad((a) => a.listExperiences());
  const [v, setV] = useState<PackageInput>(initial);
  const [rand, setRand] = useState(initial.priceMinor ? String(initial.priceMinor / 100) : '');
  const { run, pending, error } = useRun();
  const items = (v.items ?? []) as PackageItem[];
  const set = (patch: Partial<PackageInput>) => setV((x) => ({ ...x, ...patch }));
  const setItem = (i: number, patch: Partial<PackageItem>) => set({ items: items.map((it, n) => (n === i ? { ...it, ...patch } : it)) });
  const move = (i: number, d: -1 | 1) => { const next = [...items]; const [it] = next.splice(i, 1); next.splice(i + d, 0, it!); set({ items: next }); };
  const addItem = (it: Partial<PackageItem>) => set({ items: [...items, { id: slug(it.title ?? 'part', items.map((x) => x.id)), title: it.title ?? '', detail: it.detail ?? '', duration: it.duration ?? '', scene: it.scene ?? 'cape-town', experienceId: it.experienceId ?? null }] });
  const priceMinor = Math.round(Number(rand || 0) * 100);
  const save = () => run(async () => {
    const body = { ...v, priceMinor, items: items.map((it) => ({ ...it, id: it.id || slug(it.title, []) })) };
    await (id ? api.call('PUT', `/packages/${id}`, body) : api.call('POST', '/packages', body));
    onSaved();
  });
  return (
    <Drawer wide kicker={id ? 'Edit package' : 'New package'} title={v.title || 'Untitled package'} onClose={onClose}
      footer={<>
        {id ? <button type="button" className="btn ghost" disabled={pending} onClick={() => { if (window.confirm('Remove this package from sale? Past requests are kept.')) void run(async () => { await api.call('DELETE', `/packages/${id}`); onSaved(); }); }}>Remove</button> : null}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn" disabled={pending} onClick={() => void save()}>{pending ? 'Saving' : 'Save package'}</button>
      </>}>
      <div className="form">
        <label style={{ gridColumn: '1 / -1' }}>Title<input value={v.title} onChange={(e) => set({ title: e.target.value })} maxLength={120} /></label>
        <label>For<select value={v.audience} onChange={(e) => set({ audience: e.target.value as PackageInput['audience'] })}>{PACKAGE_AUDIENCES.map((a) => <option key={a} value={a}>{PACKAGE_AUDIENCE_LABEL[a]}</option>)}</select></label>
        <label>Status<select value={v.status} onChange={(e) => set({ status: e.target.value as PackageInput['status'] })}><option value="draft">Draft: not shown</option><option value="published">Published</option></select></label>
        <label style={{ gridColumn: '1 / -1' }}>Summary (one or two lines)<input value={v.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={300} /></label>
        <label style={{ gridColumn: '1 / -1' }}>Description<textarea rows={4} value={v.description} onChange={(e) => set({ description: e.target.value })} maxLength={4000} /></label>
        <label>Price (R)<input inputMode="decimal" value={rand} onChange={(e) => setRand(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="68500" /></label>
        <label>Price is for<select value={v.priceBasis} onChange={(e) => set({ priceBasis: e.target.value as PackageInput['priceBasis'] })}>{PACKAGE_PRICE_BASIS.map((b) => <option key={b} value={b}>{PACKAGE_PRICE_LABEL[b]}</option>)}</select></label>
        <label>Days<input type="number" min={1} max={30} value={v.days} onChange={(e) => set({ days: Number(e.target.value) })} /></label>
        <label>Cover photograph<select value={v.scene} onChange={(e) => set({ scene: e.target.value })}>{SCENES.map((s) => <option key={s} value={s}>{sceneLabel(s)}</option>)}</select></label>
        <label>Smallest party<input type="number" min={1} max={50} value={v.minGuests} onChange={(e) => set({ minGuests: Number(e.target.value) })} /></label>
        <label>Largest party<input type="number" min={1} max={50} value={v.maxGuests} onChange={(e) => set({ maxGuests: Number(e.target.value) })} /></label>
        <p className="muted small" style={{ gridColumn: '1 / -1', margin: 0 }}>{priceMinor > 0 ? `A party of two pays ${fmtMoney(packageQuote({ priceMinor, priceBasis: v.priceBasis ?? 'person' }, 2), 'ZAR')}.` : 'Set the price.'}</p>
      </div>

      <h3 style={{ marginTop: 22 }}>What is inside</h3>
      <p className="muted small">In the order guests will see it. Link a part to one of Quintara’s experiences, or describe it in your own words.</p>
      <div className="stack" style={{ display: 'grid', gap: 10 }}>
        {items.map((it, i) => (
          <div key={i} className="card" style={{ background: 'var(--bg)', padding: 14 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b>{String(i + 1).padStart(2, '0')} · {it.title || 'New part'}</b>
              <div className="row">
                <button type="button" className="btn ghost sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                <button type="button" className="btn ghost sm" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                <button type="button" className="btn ghost sm" onClick={() => set({ items: items.filter((_, n) => n !== i) })}>Remove</button>
              </div>
            </div>
            <div className="form">
              <label>Title<input value={it.title} onChange={(e) => setItem(i, { title: e.target.value })} maxLength={120} /></label>
              <label>How long<input value={it.duration} onChange={(e) => setItem(i, { duration: e.target.value })} maxLength={40} placeholder="Full day" /></label>
              <label style={{ gridColumn: '1 / -1' }}>Detail<textarea rows={2} value={it.detail} onChange={(e) => setItem(i, { detail: e.target.value })} maxLength={600} /></label>
              <label>Photograph<select value={it.scene} onChange={(e) => setItem(i, { scene: e.target.value })}>{SCENES.map((s) => <option key={s} value={s}>{sceneLabel(s)}</option>)}</select></label>
              <label>Quintara experience (optional)<select value={it.experienceId ?? ''} onChange={(e) => setItem(i, { experienceId: e.target.value || null })}>
                <option value="">None: described here</option>
                {(experiences.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select></label>
            </div>
          </div>
        ))}
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn ghost sm" onClick={() => addItem({ title: '' })}><Icon name="plus" /> Add a part</button>
          <select aria-label="Add one of Quintara's experiences" value="" onChange={(e) => { const x = experiences.data?.find((y) => y.id === e.target.value); if (x) addItem({ title: x.title, detail: x.summary, experienceId: x.id }); }}>
            <option value="">Add one of Quintara’s experiences…</option>
            {(experiences.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
        </div>
      </div>

      <h3 style={{ marginTop: 22 }}>Included</h3>
      <label className="form"><span className="muted small">One per line</span><textarea rows={4} value={(v.included ?? []).join('\n')} onChange={(e) => set({ included: e.target.value.split('\n').map((x) => x.trimStart()).filter((x, n, all) => x || n === all.length - 1) })} /></label>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}
