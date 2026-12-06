'use client';

/**
 * Cities, as the mockup. Open cities are photographs with their line of mood and what each holds (members,
 * experiences, partners); open one to work in it or close it. "Opening next" shows the cities being prepared (closed,
 * seen only by staff), each with "Open", and the cities announced to members, each with "Start preparing".
 */
import { useState } from 'react';
import type { StaffMarket } from '@quintara/api-client';
import type { StaffUpcomingCity } from '@quintara/domain';
import { cityLine, cityScenes, scenePath } from '@quintara/design-tokens';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

const ZONES = ['Africa/Johannesburg', 'Africa/Nairobi', 'Africa/Lagos', 'Africa/Cairo', 'Indian/Mauritius', 'Asia/Dubai', 'Europe/London', 'Europe/Paris', 'Europe/Lisbon', 'America/New_York'];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export default function CitiesPage() {
  const { api, reloadMarkets } = useAdmin();
  const markets = useLoad((client) => client.listMarkets());
  const upcoming = useLoad((client) => client.listUpcomingCities());
  const { run, pending, error } = useRun();
  const [open, setOpen] = useState<StaffMarket | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [announcing, setAnnouncing] = useState<StaffUpcomingCity | 'new' | null>(null);
  const changed = () => { markets.reload(); upcoming.reload(); reloadMarkets(); };
  const openCity = (m: StaffMarket) => {
    if (window.confirm(`Open ${m.name}? Its published experiences, partners, services and Maison Quintara pieces become visible to members, guests and visitors.`)) void run(() => api.setMarketOpen(m.id, true), changed);
  };
  return (
    <>
      <div className="ph">
        <div><h1>Cities</h1><p className="lede">Where Quintara is open. Nothing about a city is hard-coded: open a new one here when its partners and first experiences are ready.</p></div>
        <div className="row"><button className="btn ghost" onClick={() => setAnnouncing('new')}><Icon name="chat" />Announce a city</button><button className="btn" onClick={() => setAdding('')}><Icon name="plus" />Add a city</button></div>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <Loaded state={markets}>
        {(all) => {
          const live = all.filter((m) => m.isOpen), preparing = all.filter((m) => !m.isOpen);
          const announced = upcoming.data ?? [];
          const planned = announced.filter((u) => !all.some((m) => same(m.name, u.name)));
          return (
            <>
              <div className="cities">{live.map((m) => (
                <button key={m.id} type="button" className="city" onClick={() => setOpen(m)} aria-label={`${m.name}: ${m.members} members, ${m.experiences} experiences, ${m.partners} partners`}>
                  <img src={scenePath(cityScenes(m.slug)[0]!, 800)} alt="" />
                  <span className="tag ok">Open</span>
                  <span className="city-t"><b>{m.name}</b><small>{cityLine(m.slug) || `${m.country}. ${m.timezone}.`}</small></span>
                  <span className="city-f"><span><b>{m.members}</b>members</span><span><b>{m.experiences}</b>experiences</span><span><b>{m.partners}</b>partners</span></span>
                </button>
              ))}</div>
              {live.length === 0 ? <p className="note">No city is open yet.</p> : null}

              <h2 className="sec">Opening next</h2>
              {preparing.length + planned.length === 0 ? <p className="note">Nothing announced or being prepared. Announce a city to show it on the home page, or add one to start preparing it.</p> : (
                <div className="nextc">
                  {preparing.map((m) => {
                    const u = announced.find((x) => same(x.name, m.name));
                    return (
                      <article key={m.id} className="nc">
                        <div className="nc-h"><h3>{m.name}</h3><span className="tag gold">Preparing</span></div>
                        <p className="muted">{u?.openingLabel ? `Planned for ${u.openingLabel}` : `${m.country}. ${m.currency}.`}</p>
                        <p className="small">Visible to staff only while you add partners and experiences. {m.partners} partners, {m.experiences} experiences so far.</p>
                        <div className="nc-a">
                          <button className="btn green" disabled={pending} onClick={() => openCity(m)}>Open {m.name}</button>
                          <button className="btn ghost sm" onClick={() => setOpen(m)}>Details</button>
                          {u ? <button className="btn ghost sm" onClick={() => setAnnouncing(u)}>Announcement</button> : null}
                        </div>
                      </article>
                    );
                  })}
                  {planned.map((u) => (
                    <article key={u.id} className="nc">
                      <div className="nc-h"><h3>{u.name}</h3><span className="tag">{u.isPublished ? 'Planned' : 'Hidden'}</span></div>
                      <p className="muted">{u.openingLabel ? `Planned for ${u.openingLabel}` : 'No date yet'}</p>
                      <p className="small">{u.interestCount} {u.interestCount === 1 ? 'person has' : 'people have'} asked to hear when it opens.{u.note ? ` ${u.note}` : ''}</p>
                      <div className="nc-a">
                        <button className="btn ghost" onClick={() => setAdding(u.name)}>Start preparing</button>
                        <button className="btn ghost sm" onClick={() => setAnnouncing(u)} aria-label={`Edit the announcement for ${u.name}`}><Icon name="edit" />Edit</button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          );
        }}
      </Loaded>
      {open ? <CityDrawer market={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); changed(); }} /> : null}
      {adding !== null ? <AddCity name={adding} onClose={() => setAdding(null)} onDone={() => { setAdding(null); changed(); }} /> : null}
      {announcing ? <Announcement city={announcing === 'new' ? null : announcing} onClose={() => setAnnouncing(null)} onDone={() => { setAnnouncing(null); changed(); }} /> : null}
    </>
  );
}

function CityDrawer({ market: m, onClose, onChanged }: { market: StaffMarket; onClose: () => void; onChanged: () => void }) {
  const { api, setMarket } = useAdmin();
  const { run, pending, error } = useRun();
  const toggle = () => {
    const q = m.isOpen ? `Close ${m.name}? Members, guests and visitors will no longer see it. Nothing is deleted.` : `Open ${m.name}? Everything published there becomes visible to members, guests and visitors.`;
    if (window.confirm(q)) void run(() => api.setMarketOpen(m.id, !m.isOpen), onChanged);
  };
  return (
    <Drawer kicker={m.isOpen ? 'Open city' : 'Being prepared'} title={m.name} onClose={onClose} footer={<>
      <button type="button" className={m.isOpen ? 'btn danger' : 'btn green'} disabled={pending} onClick={toggle}>{m.isOpen ? `Close ${m.name}` : `Open ${m.name}`}</button>
      <span className="sp" />
      <button type="button" className="btn" onClick={() => { setMarket(m.slug); onClose(); }}>Work in {m.name}</button>
    </>}>
      <img className="city-cover" src={scenePath(cityScenes(m.slug)[0]!, 800)} alt="" />
      <div className="figs">
        <div className="fig"><b>{m.members}</b><span>Members</span></div><div className="fig"><b>{m.experiences}</b><span>Experiences</span></div><div className="fig"><b>{m.partners}</b><span>Partners</span></div>
        <div className="fig"><b>{m.services}</b><span>Services</span></div><div className="fig"><b>{m.products}</b><span>Maison pieces</span></div>
      </div>
      <dl className="fin-dl"><dt>Country</dt><dd>{m.country}</dd><dt>Time zone</dt><dd>{m.timezone}</dd><dt>Currency</dt><dd>{m.currency}</dd></dl>
      <p className="muted small">Choose “Work in {m.name}” to add its experiences, partners, services and Maison Quintara pieces. New entries are created in the city you are working in.</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}

function AddCity({ name, onClose, onDone }: { name: string; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [form, setForm] = useState({ name, countryCode: 'ZA', countryName: '', timezone: 'Africa/Johannesburg', currency: 'ZAR' });
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [key]: event.target.value });
  return (
    <Drawer kicker="Start preparing" title={name ? `Prepare ${name}` : 'Add a city'} onClose={onClose} footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="add-city" disabled={pending}>{pending ? 'Adding' : 'Add city'}</button></>}>
      <form id="add-city" aria-label="Add a city" style={{ display: 'grid', gap: 14 }} onSubmit={(event) => { event.preventDefault(); void run(() => api.createMarket(form), onDone); }}>
        <div className="form">
          <label>City<input value={form.name} onChange={set('name')} required minLength={2} placeholder="Durban" /></label>
          <label>Country code<input value={form.countryCode} onChange={set('countryCode')} required maxLength={2} placeholder="ZA" /></label>
          <label>Country name (for a new country)<input value={form.countryName} onChange={set('countryName')} placeholder="Kenya" /></label>
          <label>Time zone<select value={form.timezone} onChange={set('timezone')}>{ZONES.map((z) => <option key={z} value={z}>{z}</option>)}</select></label>
          <label>Currency<input value={form.currency} onChange={set('currency')} required maxLength={3} placeholder="ZAR" /></label>
        </div>
        <p className="muted small">A new city starts closed, seen only by staff, with its own time zone and currency, so it can be prepared first.</p>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}

/** A city announced on the home page as "Opening next": its name, when, a note, its place in the list, and whether it shows. */
function Announcement({ city: c, onClose, onDone }: { city: StaffUpcomingCity | null; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [form, setForm] = useState({ name: c?.name ?? '', openingLabel: c?.openingLabel ?? '', note: c?.note ?? '', position: String(c?.position ?? 0) });
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value });
  return (
    <Drawer kicker="Opening next" title={c ? c.name : 'Announce a city'} onClose={onClose} footer={<>
      {c ? <button type="button" className="btn danger" disabled={pending} onClick={() => { if (window.confirm(`Remove ${c.name} from “Opening next”? Interest already registered is dropped with it.`)) void run(() => api.deleteUpcomingCity(c.id), onDone); }}>Remove</button> : null}
      {c ? <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateUpcomingCity(c.id, { isPublished: !c.isPublished }), onDone)}>{c.isPublished ? 'Hide' : 'Show'}</button> : null}
      <span className="sp" />
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn" form="announce-city" disabled={pending}>{pending ? 'Saving' : c ? 'Save changes' : 'Announce city'}</button>
    </>}>
      <form id="announce-city" aria-label="Announce a city" style={{ display: 'grid', gap: 14 }} onSubmit={(event) => {
        event.preventDefault();
        const data = { name: form.name, openingLabel: form.openingLabel, note: form.note };
        void run(() => (c ? api.updateUpcomingCity(c.id, { ...data, position: Number(form.position) || 0 }) : api.createUpcomingCity(data)), onDone);
      }}>
        <label>City<input value={form.name} onChange={set('name')} required minLength={2} maxLength={60} placeholder="London" /></label>
        <label>Opening<input value={form.openingLabel} onChange={set('openingLabel')} maxLength={60} placeholder="Spring 2027" /></label>
        <label>Note (optional)<input value={form.note} onChange={set('note')} maxLength={240} /></label>
        {c ? <label>Order in the list<input type="number" min={0} max={10000} value={form.position} onChange={set('position')} /></label> : null}
        {c ? <p className="muted small">{c.interestCount} {c.interestCount === 1 ? 'person has' : 'people have'} asked to hear when {c.name} opens.</p> : <p className="muted small">Shown on the home page as “Opening next”. Anyone signed in can ask to hear when it opens.</p>}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
