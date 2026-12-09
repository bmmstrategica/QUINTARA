'use client';

/** The Partnership Network's settings: categories (shown on the public page), QÉRA's assessment weights and the due diligence checklist. */
import { useState } from 'react';
import { PN_CRITERIA, PN_CRITERION_LABEL } from '@quintara/domain';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { formObject } from '@/lib/ops';
import { PnHeader, usePnAccess } from '@/lib/partnerships';
import type { Row } from '@/lib/partnerships';

export default function PartnershipSettingsPage() {
  const { api } = useAdmin();
  const access = usePnAccess();
  const state = useLoad((a) => a.call<Row>('GET', '/partnerships/settings'));
  const { run, pending, error } = useRun();
  const [weights, setWeights] = useState<Record<string, number> | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const can = access.manage || access.approve;
  return (
    <>
      <PnHeader title="Categories and assessment" lede="The partnership categories shown to applicants, how QÉRA weighs each proposal, and the due diligence every partnership passes before management approval."
        actions={access.manage ? <button type="button" className="btn gold sm" onClick={() => setEditing({})}><Icon name="plus" />New category</button> : null} />
      <Loaded state={state}>{(d) => {
        const w = weights ?? (d.weights as Record<string, number>);
        const total = PN_CRITERIA.reduce((s, k) => s + Number(w[k] ?? 0), 0);
        return (
          <>
            <section className="card">
              <div className="card-h"><h3>Categories</h3><span className="tag plain">Shown on the public Partnerships page in this order</span></div>
              <div className="rows">{(d.categories as Row[]).map((c) => <a key={c.key} href="#" onClick={(e) => { e.preventDefault(); if (access.manage) setEditing(c); }}><span className="tag plain">{c.position}</span><span style={{ flex: 1 }}><b>{c.name}</b><small className="muted"> · {c.description}</small></span><span className={`tag ${c.active ? 'ok' : 'bad'}`}>{c.active ? 'Active' : 'Hidden'}</span></a>)}</div>
            </section>
            <div className="grid g2">
              <section className="card">
                <div className="card-h"><h3>QÉRA’s assessment weights</h3><span className={`tag ${total === 100 ? 'ok' : 'bad'}`}>{total} of 100</span></div>
                <p className="muted small">QÉRA scores each criterion from 0 to 10 using what the applicant wrote and provided, then weights it. The score is indicative: QÉRA never approves or commits.</p>
                <div style={{ display: 'grid', gap: 10 }}>{PN_CRITERIA.map((k) => <label key={k} className="pn-weight"><span>{PN_CRITERION_LABEL[k]}</span><input type="range" min={0} max={60} value={w[k] ?? 0} disabled={!can} onChange={(e) => setWeights({ ...w, [k]: Number(e.target.value) })} /><b>{w[k] ?? 0}%</b></label>)}</div>
                {can ? <div className="row" style={{ marginTop: 12 }}><button type="button" className="btn sm" disabled={pending || total !== 100 || !weights} onClick={() => void run(() => api.call('PUT', '/partnerships/settings', { weights: w }), () => { setWeights(null); state.reload(); })}>Save the weights</button><button type="button" className="btn ghost sm" onClick={() => setWeights(null)}>Reset</button></div> : null}
              </section>
              <section className="card">
                <div className="card-h"><h3>Due diligence checklist</h3></div>
                <form onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void run(() => api.call('PUT', '/partnerships/settings', { dueDiligence: (f.items ?? '').split('\n').map((x) => x.trim()).filter(Boolean) }), state.reload); }}>
                  <label>One item per line<textarea name="items" rows={9} defaultValue={(d.dueDiligence as string[]).join('\n')} disabled={!can} /></label>
                  {can ? <button className="btn sm" style={{ marginTop: 10 }} disabled={pending}>Save the checklist</button> : null}
                </form>
              </section>
            </div>
            {error ? <p className="error" role="alert">{error}</p> : null}
          </>
        );
      }}</Loaded>
      {editing ? <CategoryDrawer c={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); state.reload(); }} /> : null}
    </>
  );
}

function CategoryDrawer({ c, onClose, onDone }: { c: Row; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  return (
    <Drawer kicker="Partnership category" title={c.name ?? 'New category'} onClose={onClose} footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="cat" disabled={pending}>Save</button></>}>
      <form id="cat" style={{ display: 'grid', gap: 14 }} onSubmit={(e) => {
        e.preventDefault();
        const f = formObject(e.currentTarget);
        const key = c.key ?? (f.name ?? '').toLowerCase().normalize('NFD').replace(/[^\w\s]/g, '').trim().replace(/\s+/g, '_').slice(0, 59);
        void run(() => api.call('PUT', `/partnerships/categories/${key}`, { name: f.name, description: f.description, valueProposition: f.valueProposition, opportunities: (f.opportunities ?? '').split('\n').map((x) => x.trim()).filter(Boolean), active: f.active === 'on', position: Number(f.position || 50) }), onDone);
      }}>
        <label>Name<input name="name" required defaultValue={c.name ?? ''} /></label>
        <label>Description<textarea name="description" rows={3} defaultValue={c.description ?? ''} /></label>
        <label>Value proposition<textarea name="valueProposition" rows={2} defaultValue={c.valueProposition ?? ''} /></label>
        <label>Opportunities (one per line)<textarea name="opportunities" rows={4} defaultValue={(c.opportunities ?? []).join('\n')} /></label>
        <div className="f2"><label>Position<input name="position" type="number" min={0} max={999} defaultValue={c.position ?? 50} /></label><label className="check"><input type="checkbox" name="active" defaultChecked={c.active ?? true} />Shown to applicants</label></div>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
