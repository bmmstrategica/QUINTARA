'use client';

/**
 * QÉRA City Intelligence: twelve domains of Cape Town, from verified records, live sources and local knowledge.
 * Every record shows where it came from, whether it is verified and when it was last checked. Safety is open to all.
 */
import { useState } from 'react';
import { useResource, useSession } from '@quintara/app-core';
import { CITY_DOMAIN_LABEL, CITY_DOMAIN_LINE, CITY_DOMAINS, CITY_KIND_LABEL, moneyText } from '@quintara/domain';
import type { CityDomain, CityEntity, CityToday } from '@quintara/domain';
import { Provenance, SafetyCard, WeatherCard } from '@/components/city';
import { Sh } from '@/components/cos';
import { ResourceView } from '@/components/states';

function Record({ e }: { e: CityEntity }) {
  const a = e.attributes as Record<string, string | number | undefined>;
  const work = e.kind === 'workspace';
  return (
    <div className="cos-card">
      <p className="kick">{CITY_KIND_LABEL[e.kind]}{e.area ? ` · ${e.area}` : ''}</p>
      <h4>{e.name}</h4>
      <p className="cos-sm">{e.summary}</p>
      {work ? <dl className="cos-kv">
        {a.wifiMbps ? <div><dt>Wi-Fi</dt><dd>{a.wifiMbps} Mbps (measured)</dd></div> : null}
        {a.backupPower ? <div><dt>Backup power</dt><dd>{String(a.backupPower)}</dd></div> : null}
        {a.callSuitable ? <div><dt>Calls</dt><dd>{String(a.callSuitable)}</dd></div> : null}
        {a.noise ? <div><dt>Noise</dt><dd>{String(a.noise)}</dd></div> : null}
        {a.outlets ? <div><dt>Outlets</dt><dd>{String(a.outlets)}</dd></div> : null}
        {a.hours ? <div><dt>Hours</dt><dd>{String(a.hours)}</dd></div> : null}
        {a.dayPriceMinor ? <div><dt>Day pass</dt><dd>{moneyText(Number(a.dayPriceMinor))}</dd></div> : null}
        {a.parking ? <div><dt>Parking</dt><dd>{String(a.parking)}</dd></div> : null}
      </dl> : null}
      <p className="cos-row cos-sm">
        {e.phone ? <a href={`tel:${e.phone.replace(/\s/g, '')}`}>{e.phone}</a> : null}
        {e.website ? <a href={e.website} target="_blank" rel="noopener noreferrer">Website</a> : null}
        {work && a.bookingUrl ? <a className="btn small" href={String(a.bookingUrl)} target="_blank" rel="noopener noreferrer">Book with them</a> : null}
      </p>
      <Provenance e={e} />
    </div>
  );
}

export default function CityPage() {
  const { session, guest } = useSession();
  const [domain, setDomain] = useState<CityDomain | ''>('');
  const [q, setQ] = useState(''), [asked, setAsked] = useState('');
  const [work, setWork] = useState({ on: false, minMbps: '', backupPower: false, calls: false, maxDay: '' });
  const today = useResource((api) => api.call<CityToday>('GET', '/v1/city/today'), []);
  const params = new URLSearchParams({ ...(domain ? { domain } : {}), ...(asked ? { q: asked } : {}),
    ...(work.on ? { kind: 'workspace', ...(work.minMbps ? { minMbps: work.minMbps } : {}), ...(work.backupPower ? { backupPower: 'true' } : {}), ...(work.calls ? { calls: 'true' } : {}), ...(work.maxDay ? { maxDay: work.maxDay } : {}) } : {}) });
  const records = useResource((api) => api.call<CityEntity[]>('GET', `/v1/city?${params}`), [params.toString()]);
  return (
    <div className="cos-page">
      <Sh kick="QÉRA City Intelligence" title="Cape Town, verified.">
        <span className="cos-sm muted">Verified data · Live integrations · Local knowledge · Partner inventory</span>
      </Sh>
      <div className="cos-grid two top">
        <WeatherCard today={today.data ?? null} />
        <SafetyCard />
      </div>
      {today.data?.notices.length ? (
        <section aria-labelledby="notices">
          <Sh id="notices" kick="City services" title="Notices now" />
          <div className="cos-list">{today.data.notices.map((n) => <div key={n.id} className="cos-li top"><span className={`cos-dot ${n.severity === 'warning' || n.severity === 'critical' ? 'awaiting_you' : ''}`} /><div className="t"><b>{n.name}</b><span>{n.summary}</span><Provenance e={n} /></div></div>)}</div>
        </section>
      ) : null}
      <section aria-labelledby="domains">
        <Sh id="domains" kick="Twelve domains" title={domain ? CITY_DOMAIN_LABEL[domain] : 'Everything in the city'}>
          <form className="cos-row" onSubmit={(e) => { e.preventDefault(); setAsked(q.trim()); }}>
            <label className="cos-field inline"><span className="sr-only">Search the city</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Plumber in Sea Point, coworking, Sunday market" /></label>
            <button className="btn small">Search</button>
          </form>
        </Sh>
        <div className="cos-chips" role="group" aria-label="Domains">
          <button type="button" className="cos-chip" aria-pressed={!domain} onClick={() => setDomain('')}>All</button>
          {CITY_DOMAINS.map((d) => <button key={d} type="button" className="cos-chip" aria-pressed={domain === d} title={CITY_DOMAIN_LINE[d]} onClick={() => setDomain(d)}>{CITY_DOMAIN_LABEL[d]}</button>)}
        </div>
        <div className="cos-card city-work">
          <label className="cos-row"><input type="checkbox" checked={work.on} onChange={(e) => setWork({ ...work, on: e.target.checked })} /> <b>QÉRA Work Anywhere</b> <span className="cos-sm muted">verified workspaces only</span></label>
          {work.on ? <div className="cos-row">
            <label className="cos-field inline">Min. Wi-Fi (Mbps)<input inputMode="numeric" value={work.minMbps} onChange={(e) => setWork({ ...work, minMbps: e.target.value.replace(/\D/g, '') })} placeholder="50" /></label>
            <label className="cos-field inline">Max. day pass (R)<input inputMode="numeric" value={work.maxDay} onChange={(e) => setWork({ ...work, maxDay: e.target.value.replace(/\D/g, '') })} placeholder="350" /></label>
            <label className="cos-row cos-sm"><input type="checkbox" checked={work.backupPower} onChange={(e) => setWork({ ...work, backupPower: e.target.checked })} /> Backup power</label>
            <label className="cos-row cos-sm"><input type="checkbox" checked={work.calls} onChange={(e) => setWork({ ...work, calls: e.target.checked })} /> Good for calls</label>
          </div> : null}
        </div>
        <ResourceView resource={records} isEmpty={(r) => r.length === 0} empty={<p className="cos-note">Nothing verified here yet. QÉRA only shows what has been checked{session || guest ? '; ask QÉRA, or open Resolve and your Lifestyle Curator will find it' : ''}.</p>}>
          {(list) => <div className="cos-grid three">{list.map((e) => <Record key={e.id} e={e} />)}</div>}
        </ResourceView>
      </section>
    </div>
  );
}
