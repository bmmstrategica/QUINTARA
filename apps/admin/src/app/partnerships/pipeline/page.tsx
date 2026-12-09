'use client';

/**
 * Applications and the pipeline: a board from Submitted to Renewal (Kanban) or a list, filtered by category, stage,
 * country, relationship manager, QÉRA score and dates. Each card opens the application.
 */
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PN_STAGE_LABEL } from '@quintara/domain';
import type { PnStage } from '@quintara/domain';
import { Loaded, useLoad } from '@/lib/admin';
import { Empty, rands } from '@/lib/ops';
import { ApplicationDrawer, OrgLoader, PnHeader, Score, STAGE_ORDER, stageTone } from '@/lib/partnerships';
import type { Row } from '@/lib/partnerships';

const BOARD: PnStage[] = ['submitted', 'under_review', 'due_diligence', 'discovery_meeting', 'negotiation', 'management_approval', 'contracting', 'active', 'renewal'];

export default function PipelinePage() { return <Suspense><Pipeline /></Suspense>; }

function Pipeline() {
  const params = useSearchParams();
  const [f, setF] = useState({ q: '', category: '', stage: '', country: '', manager: '', minScore: '', from: '', to: '' });
  const [view, setView] = useState<'board' | 'list'>('board');
  const [open, setOpen] = useState<string | null>(params.get('app'));
  const [org, setOrg] = useState<string | null>(null);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const state = useLoad((a) => a.call<Row>('GET', `/partnerships/applications?${qs}`), [qs]);
  const settings = useLoad((a) => a.call<Row>('GET', '/partnerships/settings'), []);
  const managers = useLoad((a) => a.call<Row[]>('GET', '/partnerships/managers').catch(() => []), []);
  const names: Record<string, string> = Object.fromEntries(((settings.data?.categories ?? []) as Row[]).map((c) => [c.key, c.name]));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <PnHeader title="Applications and pipeline" lede="Draft → Submitted → Under review → Due diligence → Discovery meeting → Negotiation → Management approval → Contracting → Active partnership → Renewal or closure." />
      <form className="filter-row" onSubmit={(e) => e.preventDefault()}>
        <label>Search<input value={f.q} onChange={set('q')} placeholder="Organisation, number or title" /></label>
        <label>Category<select value={f.category} onChange={set('category')}><option value="">All</option>{Object.entries(names).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Stage<select value={f.stage} onChange={set('stage')}><option value="">All</option>{STAGE_ORDER.map((s) => <option key={s} value={s}>{PN_STAGE_LABEL[s]}</option>)}</select></label>
        <label>Country<input value={f.country} onChange={set('country')} placeholder="Any" /></label>
        <label>Manager<select value={f.manager} onChange={set('manager')}><option value="">Anyone</option>{(managers.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>QÉRA at least<input type="number" min={0} max={100} value={f.minScore} onChange={set('minScore')} /></label>
        <label>Submitted from<input type="date" value={f.from} onChange={set('from')} /></label>
        <label>to<input type="date" value={f.to} onChange={set('to')} /></label>
        <div className="seg" role="group" aria-label="View"><button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')}>Board</button><button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button></div>
      </form>
      <Loaded state={state}>{(d) => {
        const apps = d.applications as Row[];
        if (!apps.length) return <Empty>No applications match.</Empty>;
        if (view === 'list') return (
          <div className="tblw"><table><thead><tr><th>QÉRA</th><th>Number</th><th>Organisation</th><th>Proposal</th><th>Categories</th><th>Stage</th><th>Manager</th><th className="num">Estimated</th><th>Submitted</th></tr></thead>
            <tbody>{apps.map((a) => <tr key={a.id} className="click" onClick={() => setOpen(a.id)}><td><Score value={a.qeraScore} /></td><td>{a.number}</td><td>{a.orgName}<small className="muted"> {a.city}</small></td><td>{a.title}{a.infoRequested ? <span className="tag gold"> info requested</span> : null}</td><td><small>{(a.categories as string[]).map((c) => names[c] ?? c).join(', ')}</small></td><td><span className={`tag ${stageTone(a.stage)}`}>{a.stageLabel}</span></td><td>{a.managerName || '—'}</td><td className="num">{rands(a.estimatedValueMinor)}</td><td>{a.submittedAt?.slice(0, 10) ?? '—'}</td></tr>)}</tbody></table></div>
        );
        const closed = apps.filter((a) => ['closed', 'rejected', 'withdrawn'].includes(a.stage));
        return (
          <>
            <div className="ops-board pn-board">{BOARD.map((s) => {
              const rows = apps.filter((a) => a.stage === s);
              return (
                <div key={s} className="ops-col"><p className="ops-kick">{PN_STAGE_LABEL[s]} · {rows.length}<small className="muted"> {rands(rows.reduce((t, r) => t + Number(r.estimatedValueMinor ?? 0), 0))}</small></p>
                  {rows.map((a) => <button type="button" key={a.id} className="ops-card" onClick={() => setOpen(a.id)}><span className="row"><b style={{ flex: 1 }}>{a.orgName}</b><Score value={a.qeraScore} /></span><small>{a.title}</small><small className="muted">{a.number} · {rands(a.estimatedValueMinor)} · {a.probability}%</small>{a.infoRequested ? <small className="tag gold">Information requested</small> : null}{a.managerName ? <small className="muted">{a.managerName}</small> : <small className="neg">No manager</small>}</button>)}
                </div>
              );
            })}</div>
            {closed.length ? <details className="card"><summary>Closed, not progressed and withdrawn · {closed.length}</summary><div className="rows">{closed.map((a) => <a key={a.id} href="#" onClick={(e) => { e.preventDefault(); setOpen(a.id); }}><span className={`tag ${stageTone(a.stage)}`}>{a.stageLabel}</span><span>{a.orgName}<small className="muted"> · {a.number} · {a.title}</small></span></a>)}</div></details> : null}
          </>
        );
      }}</Loaded>
      {open ? <ApplicationDrawer id={open} onClose={() => setOpen(null)} onChanged={state.reload} openOrg={(id) => { setOpen(null); setOrg(id); }} /> : null}
      {org ? <OrgLoader id={org} onClose={() => setOrg(null)} onChanged={state.reload} openApp={(id) => { setOrg(null); setOpen(id); }} /> : null}
    </>
  );
}
