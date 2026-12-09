'use client';

/**
 * QÉRA's feature manager: every capability in one place, with its stage (off, internal testing, beta users, live) and
 * who it reaches (plans, cities and user categories), its beta testers, and what switching it off pauses (API routes,
 * chat tools and background jobs). Changes apply within seconds, without a deployment. Nothing is ever deleted.
 */
import { useMemo, useState } from 'react';
import { FEATURE_STAGE_LABEL, FEATURE_STAGES, QERA_PILLARS, USER_CATEGORIES, USER_CATEGORY_LABEL } from '@quintara/domain';
import type { FeatureControl, FeatureStage, UserCategory } from '@quintara/domain';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

interface Data { controls: FeatureControl[]; markets: { slug: string; name: string }[]; plans: { key: string; name: string }[]; canManage: boolean }
const GROUPS: [FeatureControl['group'], string, string][] = [
  ['core', 'The seven launch capabilities', 'What QÉRA is at launch: Daily Brief, Agenda, Communications, Delegate, Memory, Concierge and Voice.'],
  ['surface', 'Launch navigation', 'The other places in the app’s navigation.'],
  ['supporting', 'Kept live behind the core', 'Parts of the core capabilities, and sales channels.'],
  ['paused', 'Paused for launch', 'Switched off and kept in full: hidden in the apps, refused by the API, their chat tools withheld from the model and their background jobs stopped.'],
  ['not_built', 'Not part of QÉRA', 'Refused by policy. QÉRA declines and explains what it does instead. Nothing to switch on.'],
];
const TONE: Record<FeatureStage, string> = { off: '', internal: 'warn', beta: 'gold', live: 'ok' };

export default function FeatureManagerPage() {
  const state = useLoad((a) => a.call<Data>('GET', '/qera/controls'));
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  return (
    <Loaded state={state}>{(d) => {
      const live = d.controls.filter((c) => c.stage === 'live').length, off = d.controls.filter((c) => c.stage === 'off' && c.group !== 'not_built').length;
      const testing = d.controls.filter((c) => c.stage === 'internal' || c.stage === 'beta').length;
      const shown = d.controls.filter((c) => !q || `${c.label} ${c.key} ${c.description}`.toLowerCase().includes(q.toLowerCase()));
      return (
        <>
          <div className="ph"><div><p className="kick">QÉRA · Your Chief of Staff</p><h1>Feature manager</h1>
            <p className="lede">Switch each capability on or off, and choose who it reaches, without redeploying. QÉRA KNOWS, MANAGES and DELIVERS; everything else waits for its phase.</p></div></div>
          <div className="grid g4 kpis">
            <div className="kpi"><span className="lb"><Icon name="check" />Live</span><span className="v">{live}</span><span className="d">capabilities and channels</span></div>
            <div className="kpi"><span className="lb"><Icon name="key" />Testing</span><span className="v">{testing}</span><span className="d">internal or beta</span></div>
            <div className="kpi"><span className="lb"><Icon name="lock" />Paused</span><span className="v">{off}</span><span className="d">kept, not deleted</span></div>
            <div className="kpi"><span className="lb"><Icon name="spark" />Pillars</span><span className="v" style={{ fontSize: 20 }}>{Object.values(QERA_PILLARS).map((p) => p.title.replace('QÉRA ', '')).join(' · ')}</span><span className="d">Understand · organise · deliver</span></div>
          </div>
          <label className="search" style={{ maxWidth: 360 }}><Icon name="search" /><input type="search" placeholder="Find a capability" aria-label="Find a capability" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          {GROUPS.map(([g, title, lede]) => {
            const rows = shown.filter((c) => c.group === g);
            if (!rows.length) return null;
            return (
              <section className="card" key={g} aria-label={title}>
                <div className="card-h"><h3>{title}</h3><span className="tag plain">{rows.length}</span></div>
                <p className="muted small">{lede}</p>
                <div className="tblw"><table>
                  <thead><tr><th>Capability</th><th>Pillar</th><th>Stage</th><th>Reaches</th><th className="num">Phase</th></tr></thead>
                  <tbody>{rows.map((c) => (
                    <tr key={c.key} onClick={() => setOpen(c.key)} style={{ cursor: 'pointer' }}>
                      <td><b>{c.label}</b><small className="muted" style={{ display: 'block' }}>{c.description}</small></td>
                      <td>{QERA_PILLARS[c.pillar].title.replace('QÉRA ', '')}</td>
                      <td>{c.group === 'not_built' ? <span className="tag">Not built</span> : <span className={`tag ${TONE[c.stage]}`}>{FEATURE_STAGE_LABEL[c.stage]}</span>}</td>
                      <td className="small">{reach(c, d)}</td>
                      <td className="num">{c.phase}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </section>
            );
          })}
          {open ? <ControlDrawer c={d.controls.find((x) => x.key === open)!} d={d} onClose={() => setOpen(null)} onDone={state.reload} /> : null}
        </>
      );
    }}</Loaded>
  );
}

function reach(c: FeatureControl, d: Data) {
  if (c.group === 'not_built' || c.stage === 'off') return '–';
  if (c.stage === 'internal') return `Staff${c.testers.length ? ` and ${c.testers.length} tester(s)` : ''}`;
  if (c.stage === 'beta') return `Staff and ${c.testers.length} beta user(s)`;
  const parts = [c.tiers.length ? c.tiers.map((t) => d.plans.find((p) => p.key === t)?.name ?? t).join(', ') : 'Every plan', c.markets.length ? c.markets.map((m) => d.markets.find((x) => x.slug === m)?.name ?? m).join(', ') : 'every city', c.categories.length ? c.categories.map((x) => USER_CATEGORY_LABEL[x as UserCategory]).join(', ') : 'everyone'];
  return parts.join(' · ');
}

function ControlDrawer({ c, d, onClose, onDone }: { c: FeatureControl; d: Data; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [stage, setStage] = useState<FeatureStage>(c.stage);
  const [tiers, setTiers] = useState<string[]>(c.tiers);
  const [markets, setMarkets] = useState<string[]>(c.markets);
  const [cats, setCats] = useState<string[]>(c.categories);
  const [email, setEmail] = useState('');
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const changed = useMemo(() => stage !== c.stage || tiers.join() !== c.tiers.join() || markets.join() !== c.markets.join() || cats.join() !== c.categories.join(), [stage, tiers, markets, cats, c]);
  const builtIn = c.group !== 'not_built';
  return (
    <Drawer kicker={`${QERA_PILLARS[c.pillar].title} · phase ${c.phase}`} title={c.label} wide onClose={onClose}
      footer={builtIn && d.canManage ? <><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn" disabled={pending || !changed} onClick={() => { if (stage === 'off' && c.stage !== 'off' && !window.confirm(`Switch off ${c.label}? It is hidden and refused at once for everyone; nothing is deleted.`)) return; void run(() => api.call('PATCH', `/qera/controls/${c.key}`, { stage, tiers, markets, categories: cats }), () => { onDone(); onClose(); }); }}>Save</button></> : undefined}>
      <div style={{ display: 'grid', gap: 18 }}>
        <p>{c.description}</p>
        {c.dependsOn ? <p className="muted small"><b>Depends on:</b> {c.dependsOn}</p> : null}
        {builtIn ? (
          <>
            <fieldset className="chips" disabled={!d.canManage}><legend className="muted small">Stage</legend>
              {FEATURE_STAGES.map((s) => <label key={s} className="check small"><input type="radio" name="stage" checked={stage === s} onChange={() => setStage(s)} />{FEATURE_STAGE_LABEL[s]}</label>)}
            </fieldset>
            <p className="muted small">{stage === 'off' ? 'Hidden in the apps and refused by the API for everyone. Its chat tools and background jobs stop.' : stage === 'internal' ? 'Staff and the named testers only.' : stage === 'beta' ? 'Staff and the named beta users only.' : 'Everyone it targets below.'}</p>
            {stage === 'live' ? (
              <>
                <fieldset className="chips" disabled={!d.canManage}><legend className="muted small">Plans (none ticked: every plan)</legend>{d.plans.map((p) => <label key={p.key} className="check small"><input type="checkbox" checked={tiers.includes(p.key)} onChange={() => toggle(tiers, setTiers, p.key)} />{p.name}</label>)}</fieldset>
                <fieldset className="chips" disabled={!d.canManage}><legend className="muted small">Cities (none ticked: every city)</legend>{d.markets.map((m) => <label key={m.slug} className="check small"><input type="checkbox" checked={markets.includes(m.slug)} onChange={() => toggle(markets, setMarkets, m.slug)} />{m.name}</label>)}</fieldset>
                <fieldset className="chips" disabled={!d.canManage}><legend className="muted small">Who (none ticked: everyone)</legend>{USER_CATEGORIES.map((k) => <label key={k} className="check small"><input type="checkbox" checked={cats.includes(k)} onChange={() => toggle(cats, setCats, k)} />{USER_CATEGORY_LABEL[k]}</label>)}</fieldset>
              </>
            ) : null}
            <div>
              <p className="muted small"><b>Testers</b> (for internal and beta stages)</p>
              <div className="rows">{c.testers.map((t) => <div key={t.userId} className="row"><Icon name="users" /><span style={{ flex: 1 }}>{t.email}</span>{d.canManage ? <button type="button" className="btn ghost sm" onClick={() => void run(() => api.call('DELETE', `/qera/controls/${c.key}/testers/${t.userId}`), onDone)}>Remove</button> : null}</div>)}</div>
              {d.canManage ? <form className="row" onSubmit={(e) => { e.preventDefault(); void run(() => api.call('POST', `/qera/controls/${c.key}/testers`, { email }), () => { setEmail(''); onDone(); }); }}><input type="email" required placeholder="Email address of the account" value={email} onChange={(e) => setEmail(e.target.value)} style={{ flex: 1 }} /><button className="btn ghost sm" disabled={pending}>Add tester</button></form> : null}
            </div>
          </>
        ) : null}
        <div className="f2">
          <div><p className="muted small"><b>API routes</b></p>{c.routes.length ? <ul className="small">{c.routes.map((r) => <li key={r}><code>{r}</code></li>)}</ul> : <p className="muted small">None of its own.</p>}</div>
          <div><p className="muted small"><b>Chat tools</b></p>{c.tools.length ? <ul className="small">{c.tools.map((r) => <li key={r}><code>{r}</code></li>)}</ul> : <p className="muted small">None.</p>}</div>
        </div>
        {c.jobs.length ? <p className="muted small"><b>Background jobs:</b> {c.jobs.join(', ')}</p> : null}
        {c.updatedAt ? <p className="muted small">Last changed {new Date(c.updatedAt).toLocaleString('en-ZA')}{c.updatedBy ? ` by ${c.updatedBy}` : ''}.</p> : null}
        {!d.canManage ? <p className="muted small">Administrators, the CEO, executive administrators and the Technology & Product Manager change features.</p> : null}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </div>
    </Drawer>
  );
}
