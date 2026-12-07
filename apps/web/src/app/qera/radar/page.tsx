'use client';

/** QÉRA Radar (what QÉRA watches for the member) and Autopilot (what they have delegated). */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { DELEGATION_KIND_LABEL, DELEGATION_KINDS, formatMoney, QERA_BRAND, WATCH_CONNECTED, WATCH_KIND_LABEL, WATCH_KINDS } from '@quintara/domain';
import type { Delegation, DelegationKind, Watch, WatchKind } from '@quintara/domain';
import { Ic, Sh, Sheet, Status } from '@/components/cos';
import { ActionError, ResourceView } from '@/components/states';

export default function RadarPage() {
  const { session, status } = useSession();
  const watches = useResource((api) => (session ? api.qera<Watch[]>('GET', '/radar') : Promise.resolve([])), [Boolean(session)]);
  const delegations = useResource((api) => (session ? api.qera<Delegation[]>('GET', '/autopilot') : Promise.resolve([])), [Boolean(session)]);
  const [sheet, setSheet] = useState<'watch' | 'delegate' | null>(null);
  const act = useAction(async (api, method: 'PATCH' | 'DELETE', path: string, body?: unknown) => { await api.qera(method, path, body); return true; });
  const run = async (method: 'PATCH' | 'DELETE', path: string, body?: unknown) => { if (await act.run(method, path, body)) { watches.reload(); delegations.reload(); } };
  if (status === 'ready' && !session) return <div className="cos-page"><Sh kick="QÉRA Radar" title="Radar and Autopilot are for members." /><p><Link href="/apply">Apply for membership</Link></p></div>;
  return (
    <div className="cos-page">
      <Sh kick="QÉRA Radar" title="I keep watch, so you don’t have to search."><button type="button" className="btn small" onClick={() => setSheet('watch')}><Ic name="plus" size={16} /> Ask QÉRA to watch something</button></Sh>
      <ActionError error={act.error} />
      <ResourceView resource={watches}>{(list) => list.length ? (
        <div className="cos-grid">
          {list.map((w) => (
            <article key={w.id} className="cos-card">
              <div className="cos-row spread"><span className="eyebrow">{w.source ?? 'Not yet connected'}</span>{w.status === 'needs_source' ? <Status s="needs_source" /> : w.status === 'paused' ? <Status s="passed" label="Paused" /> : w.hits.some((h) => h.status === 'new') ? <Status s="found" label={`${w.hits.filter((h) => h.status === 'new').length} new`} /> : <Status s="monitoring" />}</div>
              <h4>{w.label}</h4>
              <p className="cos-sm muted">{WATCH_KIND_LABEL[w.kind]}{w.keywords ? ` · ${w.keywords}` : ''}{w.lastCheckedAt ? ` · checked ${new Date(w.lastCheckedAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' })}` : ''}</p>
              {w.status === 'needs_source' ? <p className="cos-note">Quintara is not connected to a source for this yet, so I am not pretending to watch it. <Link href={`/qera/ask?ask=${encodeURIComponent(`Please ask the Lifestyle Curator to look for: ${w.label}`)}`}>Ask the Lifestyle Curator instead</Link>.</p> : null}
              {w.hits.length ? <div className="cos-list">{w.hits.slice(0, 4).map((h) => (
                <div className="cos-li" key={h.id}>
                  <div className="t"><b>{h.title}</b><span>{h.detail}</span></div>
                  {h.href ? <Link className="cos-link" href={h.href} onClick={() => void act.run('PATCH', `/radar/hits/${h.id}`, { status: 'acted' })}>Open</Link> : null}
                  <button type="button" className="cos-link" onClick={() => void run('PATCH', `/radar/hits/${h.id}`, { status: 'dismissed' })}>Dismiss</button>
                </div>
              ))}</div> : null}
              <div className="cos-row">
                {w.status !== 'needs_source' ? <button type="button" className="cos-link" onClick={() => void run('PATCH', `/radar/${w.id}`, { paused: w.status !== 'paused' })}>{w.status === 'paused' ? 'Resume' : 'Pause'}</button> : null}
                <button type="button" className="cos-link" onClick={() => void run('DELETE', `/radar/${w.id}`)}>Stop watching</button>
              </div>
            </article>
          ))}
        </div>
      ) : <p className="cos-note">Nothing on Radar yet. Ask me to watch for a seat at a sold-out experience, new experiences, partner offers, Maison Quintara releases or people to meet.</p>}</ResourceView>
      <p className="cos-note">Radar watches only sources Quintara is connected to. Where a source isn’t connected yet, it says so rather than pretending to watch.</p>

      <Sh kick="QÉRA Autopilot" title="Your lifestyle on autopilot."><button type="button" className="btn small" onClick={() => setSheet('delegate')}><Ic name="plus" size={16} /> Delegate to QÉRA</button></Sh>
      <ResourceView resource={delegations}>{(list) => list.length ? (
        <div className="cos-list">
          {list.map((d) => (
            <div key={d.id} className="cos-li top">
              <div className="t">
                <b>{d.instruction}</b>
                <span>{d.how}</span>
                <span>{d.budgetMinor !== null ? `Up to ${formatMoney(d.budgetMinor, 'ZAR')}` : 'No budget set'} · Always asks first · {d.cadence} · {d.untilDate ? `until ${d.untilDate}` : 'no end date'}</span>
                {d.latest ? <span className="cos-sm">{d.latest.status === 'ready' ? <><Status s="ready" /> {d.latest.summary} · <Link href="/qera">See it on Today</Link></> : <>Last time: {d.latest.summary}</>}</span> : null}
              </div>
              <div className="cos-row">
                <button type="button" className="cos-link" onClick={() => void run('PATCH', `/autopilot/${d.id}`, { runNow: true })}>Prepare now</button>
                <button type="button" className="cos-switch" role="switch" aria-checked={d.isActive} aria-label={`${d.instruction}: ${d.isActive ? 'on' : 'paused'}`} onClick={() => void run('PATCH', `/autopilot/${d.id}`, { isActive: !d.isActive })} />
                <button type="button" className="cos-link" onClick={() => { if (window.confirm(`Stop “${d.instruction}”?`)) void run('DELETE', `/autopilot/${d.id}`); }}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      ) : <p className="cos-note">Nothing delegated yet. “Organise my Friday dinners”, “Keep me active”, “Never let me miss an anniversary”.</p>}</ResourceView>
      <div className="cos-banner"><Ic name="shield" size={18} /><span>Every delegated task has a budget, a cadence, an end date and an approval rule. Today, QÉRA always asks before booking or paying. Approval-free spending within a limit you set comes later, once the payment provider and a legal review are in place.</span></div>

      {sheet === 'watch' ? <WatchSheet onClose={() => setSheet(null)} onDone={() => { setSheet(null); watches.reload(); }} /> : null}
      {sheet === 'delegate' ? <DelegateSheet onClose={() => setSheet(null)} onDone={() => { setSheet(null); delegations.reload(); }} /> : null}
    </div>
  );
}

function WatchSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<WatchKind>('experience_seats');
  const create = useAction((api, body: unknown) => api.qera<Watch>('POST', '/radar', body));
  const experiences = useResource((api) => api.listExperiences());
  return (
    <Sheet title="What should I watch for you?" kicker="QÉRA Radar" onClose={onClose}>
      <form className="cos-stack" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); if (await create.run({ kind, label: String(f.get('label')), keywords: String(f.get('keywords') ?? ''), experienceId: String(f.get('experience') || '') || null, notify: String(f.get('notify')) })) onDone(); }}>
        <label className="cos-field">What<select value={kind} onChange={(e) => setKind(e.target.value as WatchKind)}>{WATCH_KINDS.map((k) => <option key={k} value={k}>{WATCH_KIND_LABEL[k]}{WATCH_CONNECTED[k] ? '' : ' (not yet connected)'}</option>)}</select></label>
        {kind === 'experience_seats' ? <label className="cos-field">Which experience (optional)<select name="experience" defaultValue=""><option value="">Any that matches the words below</option>{(experiences.data ?? []).filter((x) => x.startsAt && new Date(x.startsAt) > new Date()).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label> : null}
        <label className="cos-field">Call it<input name="label" required minLength={2} maxLength={120} placeholder={kind === 'people' ? 'Tennis partners for weekends' : kind === 'maison' ? 'Silk scarves' : 'Founder networking evenings'} /></label>
        <label className="cos-field">Words to look for (optional)<input name="keywords" maxLength={200} placeholder={kind === 'people' ? 'tennis, climate, investor' : 'wine, sail, founders'} /></label>
        <input type="hidden" name="notify" value="app" /><p className="cos-sm muted">I tell you in the app, and on your phone if notifications are on.</p>
        {!WATCH_CONNECTED[kind] ? <p className="cos-note">Quintara is not connected to a source for this yet. I will keep it on your list, marked as such, and not pretend to watch.</p> : null}
        <button className="btn green" disabled={create.pending}>Start watching</button>
        <ActionError error={create.error} />
      </form>
    </Sheet>
  );
}

function DelegateSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<DelegationKind>('dining');
  const create = useAction((api, body: unknown) => api.qera<Delegation>('POST', '/autopilot', body));
  return (
    <Sheet title="Delegate to QÉRA" kicker="QÉRA Autopilot" onClose={onClose}>
      <form className="cos-stack" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const b = String(f.get('budget') ?? '').replace(/[^\d]/g, ''); if (await create.run({ kind, instruction: String(f.get('instruction')), cadence: String(f.get('cadence')), budgetMinor: b ? Number(b) * 100 : null, notify: String(f.get('notify')), untilDate: String(f.get('until') || '') || null })) onDone(); }}>
        <label className="cos-field">Kind<select value={kind} onChange={(e) => setKind(e.target.value as DelegationKind)}>{DELEGATION_KINDS.map((k) => <option key={k} value={k}>{DELEGATION_KIND_LABEL[k]}</option>)}</select></label>
        <label className="cos-field">{QERA_BRAND.ask}<input key={kind} name="instruction" required minLength={3} maxLength={200} defaultValue={kind === 'custom' ? '' : DELEGATION_KIND_LABEL[kind]} /></label>
        <div className="cos-grid two-tight">
          <label className="cos-field">How often<select name="cadence" defaultValue="weekly"><option value="weekly">Weekly</option><option value="fortnightly">Every two weeks</option><option value="monthly">Monthly</option></select></label>
          <label className="cos-field">Budget each time, in rand<input name="budget" inputMode="numeric" placeholder="1500" /></label>
          <label className="cos-field">Approval<select name="approval" defaultValue="always"><option value="always">Always ask me first</option><option disabled>Book without asking up to a limit (coming later)</option></select></label>
          <label className="cos-field">Until (optional)<input type="date" name="until" /></label>
        </div>
        <input type="hidden" name="notify" value="app" /><p className="cos-sm muted">I tell you in the app, and on your phone if notifications are on, each time something is ready for you.</p>
        <button className="btn green" disabled={create.pending}>Delegate</button>
        <ActionError error={create.error} />
      </form>
    </Sheet>
  );
}
