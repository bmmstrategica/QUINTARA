'use client';

/** The partner database: every organisation registered with the Partnership Network, with its proposals and money. */
import { useState } from 'react';
import { Loaded, useLoad } from '@/lib/admin';
import { Empty, label, rands } from '@/lib/ops';
import { ApplicationDrawer, OrgLoader, PnHeader, Score } from '@/lib/partnerships';
import type { Row } from '@/lib/partnerships';

export default function PartnerDatabasePage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const qs = new URLSearchParams(Object.entries({ q, status }).filter(([, v]) => v)).toString();
  const state = useLoad((a) => a.call<Row[]>('GET', `/partnerships/organisations?${qs}`), [qs]);
  const settings = useLoad((a) => a.call<Row>('GET', '/partnerships/settings'), []);
  const names: Record<string, string> = Object.fromEntries(((settings.data?.categories ?? []) as Row[]).map((c) => [c.key, c.name]));
  const [org, setOrg] = useState<string | null>(null);
  const [app, setApp] = useState<string | null>(null);
  return (
    <>
      <PnHeader title="Partner database" lede="One record for each organisation: its people, proposals, commercial arrangements, agreements, revenue and settlements. Approved organisations share one partner identity across Members, Experiences, Maison and QÉRA." />
      <form className="filter-row" onSubmit={(e) => e.preventDefault()}>
        <label>Search<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, industry or city" /></label>
        <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option>{['registered', 'approved', 'suspended', 'closed'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></label>
      </form>
      <Loaded state={state}>{(rows) => rows.length ? (
        <div className="tblw"><table><thead><tr><th>Organisation</th><th>Status</th><th>Tier</th><th>Categories</th><th>Where</th><th className="num">Proposals</th><th>Best QÉRA</th><th className="num">Contracted</th><th className="num">Realised</th><th>Manager</th></tr></thead>
          <tbody>{rows.map((o) => <tr key={o.id} className="click" onClick={() => setOrg(o.id)}><td><b>{o.name}</b><small className="muted"> {o.industry}</small></td><td><span className={`tag ${o.status === 'approved' ? 'ok' : o.status === 'registered' ? 'gold' : 'bad'}`}>{o.status === 'approved' ? 'Active partner' : label(o.status)}</span></td><td>{label(o.tier)}</td><td><small>{(o.categories as string[]).map((c) => names[c] ?? c).join(', ') || '—'}</small></td><td>{[o.city, o.country].filter(Boolean).join(', ')}</td><td className="num">{o.applications}</td><td><Score value={o.bestScore} /></td><td className="num">{rands(o.contractedMinor)}</td><td className="num">{rands(o.revenueMinor)}</td><td>{o.managerName ?? '—'}</td></tr>)}</tbody></table></div>
      ) : <Empty>No organisations have registered yet. They register from the Partnerships page of the app.</Empty>}</Loaded>
      {org ? <OrgLoader id={org} onClose={() => setOrg(null)} onChanged={state.reload} openApp={(id) => { setOrg(null); setApp(id); }} /> : null}
      {app ? <ApplicationDrawer id={app} onClose={() => setApp(null)} onChanged={state.reload} openOrg={(id) => { setApp(null); setOrg(id); }} /> : null}
    </>
  );
}
