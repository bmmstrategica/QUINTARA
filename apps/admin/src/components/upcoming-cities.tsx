'use client';

import type { StaffUpcomingCity } from '@quintara/domain';
import { useState } from 'react';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

/** "Opening next": the cities announced in the apps before they open, and how many people asked to hear. */
export function UpcomingCities() {
  const { api } = useAdmin();
  const state = useLoad((client) => client.listUpcomingCities());
  const { run, pending, error } = useRun();
  const empty = { name: '', openingLabel: '', note: '' };
  const [form, setForm] = useState(empty);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value });
  return (
    <>
      <h2>Opening next</h2>
      <p className="muted">Announced on the home page as “Opening next”, in the order shown. Anyone signed in can ask to hear when a city opens; the count is shown here. When you are ready to prepare a city, add it above as well, then remove it from this list when it opens.</p>
      <Loaded state={state}>
        {(list) => list.length === 0 ? <p className="note">No cities announced.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>City</th><th>Opening</th><th>Note</th><th>Order</th><th>Interested</th><th>Status</th><th></th></tr></thead>
            <tbody>{list.map((c) => <UpcomingRow key={c.id} city={c} onChanged={state.reload} />)}</tbody>
          </table></div>
        )}
      </Loaded>
      <form className="panel" aria-label="Announce a city" onSubmit={(event) => {
        event.preventDefault();
        void run(() => api.createUpcomingCity(form), () => { setForm(empty); state.reload(); });
      }}>
        <div className="form">
          <label>City<input value={form.name} onChange={set('name')} required minLength={2} maxLength={60} placeholder="London" /></label>
          <label>Opening<input value={form.openingLabel} onChange={set('openingLabel')} maxLength={60} placeholder="Spring 2027" /></label>
          <label>Note (optional)<input value={form.note} onChange={set('note')} maxLength={240} /></label>
        </div>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div><button className="btn" disabled={pending}>{pending ? 'Announcing' : 'Announce city'}</button></div>
      </form>
    </>
  );
}

function UpcomingRow({ city: c, onChanged }: { city: StaffUpcomingCity; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const save = (changes: Parameters<typeof api.updateUpcomingCity>[1]) => run(() => api.updateUpcomingCity(c.id, changes), onChanged);
  const onBlur = (key: 'name' | 'openingLabel' | 'note') => (event: React.FocusEvent<HTMLInputElement>) => {
    const value = event.target.value.trim();
    if (value !== c[key]) void save({ [key]: value });
  };
  return (
    <tr>
      <td><input aria-label="City" defaultValue={c.name} maxLength={60} onBlur={onBlur('name')} />{error ? <small className="error" role="alert">{error}</small> : null}</td>
      <td><input aria-label={`When ${c.name} opens`} defaultValue={c.openingLabel} maxLength={60} onBlur={onBlur('openingLabel')} /></td>
      <td><input aria-label={`Note on ${c.name}`} defaultValue={c.note} maxLength={240} onBlur={onBlur('note')} /></td>
      <td><input aria-label="Order" type="number" min={0} max={10000} defaultValue={c.position} style={{ width: 90 }} onBlur={(event) => { if (Number(event.target.value) !== c.position) void save({ position: Number(event.target.value) }); }} /></td>
      <td>{c.interestCount}</td>
      <td><span className={`chip ${c.isPublished ? 'ok' : ''}`}>{c.isPublished ? 'Showing' : 'Hidden'}</span></td>
      <td className="row">
        <button className="btn ghost" disabled={pending} onClick={() => save({ isPublished: !c.isPublished })}>{c.isPublished ? 'Hide' : 'Show'}</button>
        <button className="btn ghost" disabled={pending} onClick={() => { if (window.confirm(`Remove ${c.name} from “Opening next”? The list of people who asked to hear about it is removed too.`)) void run(() => api.deleteUpcomingCity(c.id), onChanged); }}>Remove</button>
      </td>
    </tr>
  );
}
