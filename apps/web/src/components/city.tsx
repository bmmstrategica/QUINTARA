'use client';

/** Pieces of QÉRA City Intelligence shared by the City page, Today and the Life Manager. */
import { useResource } from '@quintara/app-core';
import { FRESHNESS_LABEL } from '@quintara/domain';
import type { CityEntity, CityToday, Outdoors } from '@quintara/domain';

const FRESH_CLASS = { current: 'ok', stale: 'wait', unverified: '', expired: 'bad' } as const;
const OUT: Record<string, [string, string]> = { good: ['ok', 'Good'], fair: ['wait', 'Fair'], poor: ['bad', 'Poor'], likely_open: ['ok', 'Likely open'], check: ['wait', 'Check before you go'], likely_closed: ['bad', 'Likely closed'] };

export function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  return m < 60 ? `${Math.max(m, 1)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The line under every record: source, verification, last checked. */
export function Provenance({ e }: { e: CityEntity }) {
  return (
    <p className="cos-sm muted city-prov">
      <span className={`cos-st ${FRESH_CLASS[e.freshness]}`}>{FRESHNESS_LABEL[e.freshness]}</span>{' '}
      {e.source.url ? <a href={e.source.url} target="_blank" rel="noopener noreferrer">{e.source.name}</a> : e.source.name} · checked {ago(e.verifiedAt ?? e.updatedAt)}
    </p>
  );
}

export function WeatherCard({ today }: { today: CityToday | null }) {
  const w = today?.weather;
  if (!w) return <div className="cos-card"><h3>Weather and wind</h3><p className="cos-sm muted">No current reading just now, so QÉRA will not guess. The South African Weather Service has the official forecast.</p></div>;
  const pill = (k: keyof Omit<Outdoors, 'reasons'>, label: string) => { const [cls, text] = OUT[w.outdoors[k]] ?? ['', w.outdoors[k]]; return <div><dt>{label}</dt><dd><span className={`cos-st ${cls}`}>{text}</span></dd></div>; };
  return (
    <div className="cos-card">
      <h3>Weather and wind</h3>
      <p className="cos-big">{Math.round(w.temperatureC)}°C <span className="cos-sm muted">wind {Math.round(w.windKmh)} km/h</span></p>
      <p className="cos-sm">{w.summary}</p>
      <dl className="cos-kv">{pill('beach', 'Beach')}{pill('hiking', 'Hiking')}{pill('cableway', 'Cableway')}</dl>
      {w.outdoors.reasons.length ? <p className="cos-sm muted">{w.outdoors.reasons.join(' ')}</p> : null}
      <p className="cos-sm muted">{w.source} · {ago(w.updatedAt)}. Cableway status is an estimate from the wind; check the cableway before you go.</p>
    </div>
  );
}

export function SafetyCard() {
  const s = useResource((api) => api.call<{ numbers: { name: string; number: string; when: string }[]; alerts: CityEntity[] }>('GET', '/v1/city/safety'), []);
  return (
    <div className="cos-card city-safety" id="safety">
      <h3>Safety and emergencies</h3>
      <p className="cos-sm muted">Open to everyone, always. In danger now? Call first.</p>
      <ul className="cos-ul">{(s.data?.numbers ?? []).map((n) => <li key={n.number}><a href={`tel:${n.number.split(' ')[0]}`}><b>{n.number}</b></a> · {n.name} <span className="muted">({n.when})</span></li>)}</ul>
      {(s.data?.alerts ?? []).map((a) => <div key={a.id} className="cos-item"><b>{a.name}</b><p className="cos-sm">{a.summary}</p><Provenance e={a} /></div>)}
    </div>
  );
}


/**
 * QÉRA Daily, in a line: the weather and what it allows, what needs the person today, and the way into the Life
 * Manager, Resolve and the City. Shown on Today (members) and the welcome (visitors).
 */
export function DailyStrip() {
  const today = useResource((api) => api.call<CityToday>('GET', '/v1/city/today'), []);
  const life = useResource((api) => api.qera<{ overdue: unknown[]; today: unknown[]; cases: { status: string }[] }>('GET', '/life').catch(() => null), []);
  const w = today.data?.weather;
  const due = life.data ? life.data.overdue.length + life.data.today.length : 0;
  const waiting = life.data?.cases.filter((c) => c.status === 'quotes_ready').length ?? 0;
  const beach = w ? ({ good: 'a good beach day', fair: 'a fair beach day', poor: 'not a beach day' } as const)[w.outdoors.beach] : null;
  return (
    <section className="cos-card daily-strip" aria-label="QÉRA Daily">
      <p className="kick">QÉRA Daily</p>
      <p className="cos-sm">
        {w ? <>{w.summary} {beach ? `It is ${beach}.` : ''} <span className="muted">({w.source})</span> </> : null}
        {today.data?.notices.length ? <>{today.data.notices.length} city {today.data.notices.length === 1 ? 'notice' : 'notices'} now. </> : null}
        {due ? <>{due} {due === 1 ? 'responsibility is' : 'responsibilities are'} due today. </> : null}
        {waiting ? <>{waiting} {waiting === 1 ? 'quote is' : 'quotes are'} waiting for your approval.</> : null}
      </p>
      <p className="cos-row"><a className="cos-link" href="/qera/life">Life Manager</a><a className="cos-link" href="/qera/resolve">Resolve</a><a className="cos-link" href="/qera/city">City Intelligence</a><a className="cos-link" href="/qera/city#safety">Safety</a></p>
    </section>
  );
}
