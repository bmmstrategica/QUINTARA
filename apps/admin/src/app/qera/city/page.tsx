'use client';

/**
 * The Cape Town Intelligence Engine, for staff: the sources (what is live, what needs configuring or an agreement),
 * and the records, each verified by a named person. Unverified records never reach members or QÉRA's answers.
 */
import { useState } from 'react';
import { CATEGORY_LABEL, CITY_DOMAIN_LABEL, CITY_DOMAINS, CITY_KIND_LABEL, CITY_KINDS, FRESHNESS_LABEL, SOURCE_STATUS_LABEL } from '@quintara/domain';
import type { CityEntity, CitySource } from '@quintara/domain';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

const SRC_TAG: Record<CitySource['status'], string> = { active: 'ok', not_configured: 'warn', pending_agreement: 'plain', paused: 'plain', error: 'bad' };
const FRESH_TAG = { current: 'ok', stale: 'warn', unverified: 'plain', expired: 'bad' } as const;
const when = (s: string | null) => (s ? new Date(s).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

export default function CityIntelPage() {
  const { api } = useAdmin();
  const [state, setState] = useState(''), [q, setQ] = useState('');
  const sources = useLoad((a) => a.call<CitySource[]>('GET', '/city-sources'), []);
  const records = useLoad((a) => a.call<CityEntity[]>('GET', `/city?${new URLSearchParams({ ...(state ? { state } : {}), ...(q ? { q } : {}) })}`), [state, q]);
  const { run, pending, error } = useRun();
  const [kind, setKind] = useState('provider');
  return (
    <>
      <div className="ph"><div><p className="kick">Intelligence</p><h1>City Intelligence</h1><p className="lede">Verified data, live integrations, local knowledge and partner inventory. Every record carries its source, who verified it and when; records past their window are flagged for re-checking.</p></div></div>
      <section className="card">
        <div className="card-h"><span className="mark"><Icon name="globe" /></span><h3>Sources</h3></div>
        <Loaded state={sources}>{(list) => (
          <table>
            <thead><tr><th>Source</th><th>Status</th><th>Last run</th><th>Records</th><th>What it needs</th><th /></tr></thead>
            <tbody>{list.map((s) => (
              <tr key={s.key}>
                <td>{s.name}<div className="muted small">{s.kind}{s.trusted ? ' · trusted' : ''}</div></td>
                <td><span className={`tag ${SRC_TAG[s.status]}`}>{SOURCE_STATUS_LABEL[s.status]}</span>{s.lastError ? <div className="error small">{s.lastError}</div> : null}</td>
                <td>{when(s.lastRunAt)}</td><td className="num">{s.records}</td>
                <td className="small muted" style={{ maxWidth: 360 }}>{s.notes}{s.kind === 'feed' ? <form className="row" onSubmit={(e) => { e.preventDefault(); const url = String(new FormData(e.currentTarget).get('url') ?? ''); void run(() => api.call('PATCH', `/city-sources/${s.key}`, { url, status: 'active' }), sources.reload); }}><input name="url" defaultValue={s.url} placeholder="https://… feed address" style={{ minWidth: 220 }} /><button className="btn ghost sm" disabled={pending}>Save</button></form> : null}</td>
                <td className="num">{s.kind !== 'manual' && s.status !== 'pending_agreement' ? <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/city-sources/${s.key}/run`), () => { sources.reload(); records.reload(); })}>Run now</button> : null}</td>
              </tr>
            ))}</tbody>
          </table>
        )}</Loaded>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </section>
      <div className="two">
        <section className="card">
          <div className="card-h"><span className="mark"><Icon name="plus" /></span><h3>Add a record</h3></div>
          <form className="form" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); const g = (k: string) => String(f.get(k) ?? '').trim();
            const attributes: Record<string, unknown> = {};
            if (kind === 'workspace') { for (const k of ['backupPower', 'callSuitable', 'noise', 'outlets', 'hours', 'parking', 'bookingUrl']) if (g(k)) attributes[k] = g(k); if (g('wifiMbps')) attributes.wifiMbps = Number(g('wifiMbps')); if (g('dayPrice')) attributes.dayPriceMinor = Math.round(Number(g('dayPrice')) * 100); }
            void run(() => api.call('POST', '/city', { domain: g('domain'), kind, category: g('category'), name: g('name'), summary: g('summary'), area: g('area'), phone: g('phone'), website: g('website'), address: g('address'), sourceName: g('sourceName'), sourceUrl: g('sourceUrl'), freshnessDays: Number(g('freshness') || 90), severity: g('severity') || 'info', attributes, verify: f.get('verify') === 'on' }).then(() => form.reset()), records.reload); }}>
            <label>Domain<select name="domain" defaultValue="city_services">{CITY_DOMAINS.map((d) => <option key={d} value={d}>{CITY_DOMAIN_LABEL[d]}</option>)}</select></label>
            <label>Kind<select value={kind} onChange={(e) => setKind(e.target.value)}>{CITY_KINDS.map((k) => <option key={k} value={k}>{CITY_KIND_LABEL[k]}</option>)}</select></label>
            <label>Category<input name="category" list="city-categories" placeholder="plumber, coworking, water" maxLength={40} /></label>
            <datalist id="city-categories">{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</datalist>
            <label>Area<input name="area" maxLength={80} placeholder="Sea Point" /></label>
            <label style={{ gridColumn: '1 / -1' }}>Name<input name="name" required minLength={2} maxLength={160} /></label>
            <label style={{ gridColumn: '1 / -1' }}>Summary<textarea name="summary" rows={2} maxLength={600} /></label>
            <label>Phone<input name="phone" maxLength={40} /></label>
            <label>Website<input name="website" type="url" maxLength={300} /></label>
            <label style={{ gridColumn: '1 / -1' }}>Address<input name="address" maxLength={300} /></label>
            {kind === 'notice' ? <label>Severity<select name="severity" defaultValue="advisory"><option value="info">Information</option><option value="advisory">Advisory</option><option value="warning">Warning</option><option value="critical">Critical</option></select></label> : null}
            {kind === 'workspace' ? <>
              <label>Wi-Fi measured (Mbps)<input name="wifiMbps" inputMode="numeric" /></label>
              <label>Backup power<select name="backupPower" defaultValue=""><option value="">Unknown</option><option value="generator">Generator</option><option value="inverter">Inverter / batteries</option><option value="solar">Solar</option><option value="no">None</option></select></label>
              <label>Calls<select name="callSuitable" defaultValue=""><option value="">Unknown</option><option value="booths">Phone booths</option><option value="yes">Yes</option><option value="no">Not suitable</option></select></label>
              <label>Noise<input name="noise" placeholder="Quiet" /></label>
              <label>Outlets<input name="outlets" placeholder="At every desk" /></label>
              <label>Hours<input name="hours" placeholder="Mon–Fri 07:00–19:00" /></label>
              <label>Day pass (R)<input name="dayPrice" inputMode="decimal" /></label>
              <label>Parking<input name="parking" placeholder="Paid, on site" /></label>
              <label style={{ gridColumn: '1 / -1' }}>Booking link<input name="bookingUrl" type="url" /></label>
            </> : null}
            <label>Source<input name="sourceName" placeholder="Visited by staff, 8 Dec 2026" maxLength={120} /></label>
            <label>Source link<input name="sourceUrl" type="url" maxLength={500} /></label>
            <label>Re-check after (days)<input name="freshness" type="number" min={1} max={3650} defaultValue={kind === 'notice' ? 7 : 90} /></label>
            <label className="row"><input type="checkbox" name="verify" /> I have verified this myself</label>
            <div className="row"><button className="btn sm" disabled={pending}>Save</button></div>
          </form>
        </section>
        <section className="card">
          <div className="card-h"><span className="mark"><Icon name="check" /></span><h3>Records</h3>
            <select value={state} onChange={(e) => setState(e.target.value)} aria-label="Show"><option value="">All</option><option value="unverified">Not yet verified</option><option value="stale">Needs re-checking</option><option value="current">Verified</option></select>
            <input placeholder="Search" onKeyDown={(e) => { if (e.key === 'Enter') setQ((e.target as HTMLInputElement).value); }} />
          </div>
          <Loaded state={records}>{(list) => list.length ? (
            <table>
              <thead><tr><th>Record</th><th>State</th><th /></tr></thead>
              <tbody>{list.map((e) => (
                <tr key={e.id}>
                  <td>{e.name}<div className="muted small">{CITY_KIND_LABEL[e.kind]} · {CITY_DOMAIN_LABEL[e.domain]}{e.area ? ` · ${e.area}` : ''} · {e.source.name}</div></td>
                  <td><span className={`tag ${FRESH_TAG[e.freshness]}`}>{FRESHNESS_LABEL[e.freshness]}</span><div className="muted small">{when(e.verifiedAt ?? e.updatedAt)}</div></td>
                  <td className="num">
                    <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/city/${e.id}/verification`, { verification: 'verified' }), records.reload)}>{e.freshness === 'current' ? 'Re-verify' : 'Verify'}</button>
                    <button className="btn ghost sm" disabled={pending} onClick={() => { if (window.confirm(`Retire “${e.name}”? It will no longer be shown.`)) void run(() => api.call('POST', `/city/${e.id}/verification`, { verification: 'retired' }), records.reload); }}>Retire</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className="note">No records yet.</p>}</Loaded>
        </section>
      </div>
    </>
  );
}
