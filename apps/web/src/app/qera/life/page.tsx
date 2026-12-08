'use client';

/**
 * The Life Manager: one place for commitments, renewals, household routines, travel and what QÉRA is arranging.
 * With QÉRA Daily on top (the city and what is due), the persona chooser, QÉRA Journey for visitors, QÉRA Landing for
 * digital nomads, and QÉRA Command for members. Statuses say exactly where each thing stands.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { LIFE_KIND_LABEL, LIFE_TEMPLATES, PERSONA_COPY, PERSONAS, RECUR_LABEL, RECURRENCES, STEP_STATUS_LABEL } from '@quintara/domain';
import type { CityToday, LifeItem, LifeOverview, Persona, QeraCommand, StepStatus } from '@quintara/domain';
import { WeatherCard } from '@/components/city';
import { Sh } from '@/components/cos';
import { ActionError, ResourceView } from '@/components/states';

const STEP_CLASS: Record<StepStatus, string> = { proposed: '', pending: 'wait', approved: 'ready', confirmed: 'ok', completed: 'ok', declined: 'bad', cancelled: '' };
const when = (i: LifeItem) => (i.dueAt ? new Date(i.dueAt).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' }) : 'No date');

export function PersonaChooser({ current, onDone }: { current: Persona | null; onDone: () => void }) {
  const [pick, setPick] = useState<Persona | null>(current);
  const [area, setArea] = useState('');
  const save = useAction(async (api, p: Persona) => { await api.qera('PUT', '/persona', { persona: p, homeArea: area }); return true; });
  return (
    <div className="cos-card">
      <h3>{current ? 'Change how QÉRA looks after you' : 'Everyone deserves a Chief of Staff. Which are you?'}</h3>
      <div className="persona-pick" role="group" aria-label="Who are you in Cape Town?">
        {PERSONAS.map((p) => <button key={p} type="button" aria-pressed={pick === p} onClick={() => setPick(p)}><b>{PERSONA_COPY[p].title}</b><span>{PERSONA_COPY[p].line}</span><span className="cos-sm muted">{PERSONA_COPY[p].focus}</span></button>)}
      </div>
      <div className="cos-row">
        <label className="cos-field inline">{pick === 'visitor' ? 'Where you are staying' : 'Your neighbourhood'}<input value={area} onChange={(e) => setArea(e.target.value)} maxLength={80} placeholder="Sea Point" /></label>
        <button className="btn small" disabled={!pick || save.pending} onClick={async () => { if (pick && await save.run(pick)) onDone(); }}>Save</button>
      </div>
      <ActionError error={save.error} />
    </div>
  );
}

function Item({ i, onChange }: { i: LifeItem; onChange: () => void }) {
  const update = useAction(async (api, patch: Record<string, unknown>) => { await api.qera('PATCH', `/life/${i.id}`, patch); return true; });
  const remove = useAction(async (api) => { await api.qera('DELETE', `/life/${i.id}`); return true; });
  return (
    <div className="cos-li top life-item">
      <input type="checkbox" aria-label={`Mark “${i.title}” done`} checked={i.status === 'done'} onChange={async (e) => { if (await update.run({ status: e.target.checked ? 'done' : 'open' })) onChange(); }} />
      <div className="t">
        <b style={i.status === 'done' ? { textDecoration: 'line-through' } : undefined}>{i.title}</b>
        <span>{LIFE_KIND_LABEL[i.kind]} · {when(i)}{i.recur !== 'none' ? ` · ${RECUR_LABEL[i.recur]}` : ''}{i.source === 'qera' ? ' · added by QÉRA' : ''}</span>
        {i.notes ? <span>{i.notes}</span> : null}
      </div>
      {i.when === 'overdue' ? <span className="cos-st bad">Overdue</span> : i.when === 'today' ? <span className="cos-st wait">Today</span> : null}
      <button type="button" className="link cos-sm" onClick={async () => { if (await remove.run()) onChange(); }} aria-label={`Remove “${i.title}”`}>Remove</button>
    </div>
  );
}

function Group({ title, items, reload }: { title: string; items: LifeItem[]; reload: () => void }) {
  if (!items.length) return null;
  return <section><h3 className="cos-sm muted" style={{ margin: '18px 0 8px' }}>{title}</h3><div className="cos-list">{items.map((i) => <Item key={i.id} i={i} onChange={reload} />)}</div></section>;
}

function AddItem({ onDone }: { onDone: () => void }) {
  const add = useAction(async (api, body: Record<string, unknown>) => { await api.qera('POST', '/life', body); return true; });
  const [title, setTitle] = useState(''), [kind, setKind] = useState('task'), [date, setDate] = useState(''), [recur, setRecur] = useState('none'), [remind, setRemind] = useState(1);
  const submit = async (body: Record<string, unknown>) => { if (await add.run(body)) { setTitle(''); setDate(''); onDone(); } };
  return (
    <div className="cos-card">
      <h3>Add a responsibility</h3>
      <form className="cos-form" onSubmit={(e) => { e.preventDefault(); void submit({ title, kind, dueAt: date ? new Date(`${date}T09:00:00`).toISOString() : null, recur, remindDays: remind }); }}>
        <label className="cos-field">What<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Renew the car insurance" required minLength={2} maxLength={160} /></label>
        <div className="cos-grid two">
          <label className="cos-field">Kind<select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(LIFE_KIND_LABEL).filter(([k]) => k !== 'journey' && k !== 'landing').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="cos-field">Due<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="cos-field">Repeats<select value={recur} onChange={(e) => setRecur(e.target.value)}>{RECURRENCES.map((r) => <option key={r} value={r}>{RECUR_LABEL[r]}</option>)}</select></label>
          <label className="cos-field">Remind me (days before)<input type="number" min={0} max={90} value={remind} onChange={(e) => setRemind(Number(e.target.value))} /></label>
        </div>
        <button className="btn small" disabled={add.pending || title.trim().length < 2}>Add</button>
      </form>
      <p className="cos-sm muted">Or start from one of these:</p>
      <div className="cos-chips">{LIFE_TEMPLATES.map((t) => <button key={t.key} type="button" className="cos-chip" onClick={() => void submit({ title: t.title, kind: t.kind, category: t.category, recur: t.recur, remindDays: t.remindDays, dueAt: new Date(Date.now() + 7 * 86_400_000).toISOString() })}>{t.title}</button>)}</div>
      <ActionError error={add.error} />
    </div>
  );
}

function Programmes({ life, reload, persona }: { life: LifeOverview; reload: () => void; persona: Persona | null }) {
  const [arr, setArr] = useState(''), [dep, setDep] = useState('');
  const journey = useAction(async (api) => { await api.qera('POST', '/journey', { arrival: arr, departure: dep }); return true; });
  const landing = useAction(async (api) => { await api.qera('POST', '/landing', {}); return true; });
  const j = life.programmes.journey, l = life.programmes.landing;
  return (
    <div className="cos-grid two top">
      {persona !== 'resident' ? <div className="cos-card">
        <p className="kick">QÉRA Journey</p>
        <h3>Before you arrive, on arrival, the stay and departure</h3>
        {j.started ? <p className="cos-sm">{j.done} of {j.total} done. The steps are below, timed to your dates.</p> : <>
          <div className="cos-grid two"><label className="cos-field">Arriving<input type="date" value={arr} onChange={(e) => setArr(e.target.value)} /></label><label className="cos-field">Leaving<input type="date" value={dep} onChange={(e) => setDep(e.target.value)} /></label></div>
          <button className="btn small" disabled={!arr || !dep || journey.pending} onClick={async () => { if (await journey.run()) reload(); }}>Start my journey</button>
        </>}
        <ActionError error={journey.error} />
      </div> : null}
      {persona !== 'visitor' ? <div className="cos-card">
        <p className="kick">QÉRA Landing</p>
        <h3>Your first 30 days in Cape Town</h3>
        {l.started ? <p className="cos-sm">{l.done} of {l.total} done.</p> : <>
          <p className="cos-sm muted">Neighbourhood, connectivity, workspace, accommodation, banking, the remote-work rules (with referrals to qualified practitioners), people and routines.</p>
          <button className="btn small" disabled={landing.pending} onClick={async () => { if (await landing.run()) reload(); }}>Start QÉRA Landing</button>
        </>}
        <ActionError error={landing.error} />
      </div> : null}
    </div>
  );
}

function Command({ commands, reload }: { commands: QeraCommand[]; reload: () => void }) {
  const [text, setText] = useState(''), [size, setSize] = useState(2), [date, setDate] = useState('');
  const create = useAction(async (api) => { await api.qera('POST', '/commands', { instruction: text, partySize: size, startsOn: date || null }); return true; });
  const decide = useAction(async (api, a: { id: string; action: 'approve' | 'cancel' }) => { await api.qera('POST', `/commands/${a.id}`, { action: a.action }); return true; });
  return (
    <section aria-labelledby="command">
      <Sh id="command" kick="QÉRA Command" title="One instruction. Everything arranged." />
      <div className="cos-card">
        <form className="cos-form" onSubmit={async (e) => { e.preventDefault(); if (await create.run()) { setText(''); reload(); } }}>
          <label className="cos-field">What would you like me to handle?<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="My friends are arriving from London on Friday. Handle everything for their weekend in Cape Town." /></label>
          <div className="cos-row"><label className="cos-field inline">People<input type="number" min={1} max={50} value={size} onChange={(e) => setSize(Number(e.target.value))} /></label><label className="cos-field inline">From<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><button className="btn small" disabled={text.trim().length < 5 || create.pending}>Propose a plan</button></div>
        </form>
        <p className="cos-sm muted">QÉRA proposes the steps. Nothing is requested until you approve, and nothing is called confirmed until the provider confirms. QÉRA never takes payment.</p>
        <ActionError error={create.error ?? decide.error} />
      </div>
      {commands.map((c) => (
        <div key={c.id} className="cos-card">
          <h3>{c.title}</h3>
          <p className="cos-sm muted">“{c.instruction}”</p>
          <div className="cos-list">{c.steps.map((s) => <div key={s.id} className="cos-li top"><div className="t"><b>{s.title}</b><span>{s.detail}</span></div><span className={`cos-st ${STEP_CLASS[s.status]}`}>{STEP_STATUS_LABEL[s.status]}</span>{s.link?.type === 'case' ? <Link className="cos-sm" href={`/qera/resolve?case=${s.link.id}`}>Track</Link> : null}</div>)}</div>
          {c.status === 'proposed' ? <p className="cos-row"><button className="btn small" disabled={decide.pending} onClick={async () => { if (await decide.run({ id: c.id, action: 'approve' })) reload(); }}>Approve and proceed</button><button className="btn quiet small" onClick={async () => { if (await decide.run({ id: c.id, action: 'cancel' })) reload(); }}>Cancel</button></p> : null}
        </div>
      ))}
    </section>
  );
}

export default function LifePage() {
  const { session, guest, status } = useSession();
  const signedIn = Boolean(session || guest);
  const [editing, setEditing] = useState(false);
  const life = useResource((api) => (signedIn ? api.qera<LifeOverview>('GET', '/life') : Promise.resolve(null)), [signedIn]);
  const today = useResource((api) => api.call<CityToday>('GET', `/v1/city/today${life.data?.homeArea ? `?area=${encodeURIComponent(life.data.homeArea)}` : ''}`), [life.data?.homeArea ?? '']);
  if (status === 'ready' && !signedIn) return <div className="cos-page"><Sh kick="QÉRA Life Manager" title="Your life, organised." /><p className="cos-sm muted">Sign in, or create a free guest account if you are visiting.</p><p className="cos-row"><Link className="btn small" href="/sign-in">Sign in</Link><Link className="btn quiet small" href="/join">Visiting? Join as a guest</Link></p></div>;
  return (
    <div className="cos-page">
      <ResourceView resource={life} isEmpty={(d) => d === null} empty={null}>
        {(d) => {
          const l = d!;
          const open = l.overdue.length + l.today.length;
          const copy = l.persona ? PERSONA_COPY[l.persona] : null;
          return <>
            <Sh kick={`QÉRA Life Manager${copy ? ` · ${copy.title}` : ''}`} title={copy?.line ?? 'Your life, organised.'}>
              {l.persona ? <button className="link cos-sm" onClick={() => setEditing((v) => !v)}>{editing ? 'Close' : 'Change'}</button> : null}
            </Sh>
            {!l.persona || editing ? <PersonaChooser current={l.persona} onDone={() => { setEditing(false); life.reload(); }} /> : null}
            <section aria-labelledby="daily">
              <Sh id="daily" kick="QÉRA Daily" title={open ? `${open} ${open === 1 ? 'thing needs' : 'things need'} you today` : 'Nothing needs you today'} />
              <div className="cos-grid two top">
                <WeatherCard today={today.data ?? null} />
                <div className="cos-card">
                  <h3>In your area</h3>
                  {today.data?.notices.length ? today.data.notices.slice(0, 4).map((n) => <div key={n.id} className="cos-item"><b>{n.name}</b><p className="cos-sm muted">{n.summary} ({n.source.name})</p></div>) : <p className="cos-sm muted">No verified notices{l.homeArea ? ` for ${l.homeArea}` : ''} right now.</p>}
                  {l.cases.filter((c) => c.status === 'quotes_ready').map((c) => <p key={c.id} className="cos-sm"><span className="cos-st wait">Awaiting you</span> <Link href={`/qera/resolve?case=${c.id}`}>{c.title}: a quote to approve</Link></p>)}
                  {l.cases.filter((c) => c.status === 'scheduled').map((c) => <p key={c.id} className="cos-sm"><span className="cos-st ok">Confirmed</span> {c.title}{c.scheduledFor ? `, ${new Date(c.scheduledFor).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</p>)}
                  <p className="cos-row"><Link className="cos-link" href="/qera/city">City Intelligence</Link><Link className="cos-link" href="/qera/resolve">Resolve</Link></p>
                </div>
              </div>
            </section>
            <Programmes life={l} reload={life.reload} persona={l.persona} />
            <div className="cos-grid two top">
              <div>
                <Group title="Overdue" items={l.overdue} reload={life.reload} />
                <Group title="Today" items={l.today} reload={life.reload} />
                <Group title="This week" items={l.week} reload={life.reload} />
                <Group title="Later" items={l.later} reload={life.reload} />
                <Group title="No date" items={l.undated} reload={life.reload} />
                <Group title="Done recently" items={l.done} reload={life.reload} />
                {!l.overdue.length && !l.today.length && !l.week.length && !l.later.length && !l.undated.length ? <p className="cos-note">Nothing open. Add a renewal, a routine or an appointment, and QÉRA will remind you.</p> : null}
              </div>
              <AddItem onDone={life.reload} />
            </div>
            {session ? <Command commands={l.commands} reload={life.reload} /> : <p className="cos-note">QÉRA Command (one instruction, several services arranged) comes with Quintara membership. <Link href="/apply">Apply</Link>.</p>}
          </>;
        }}
      </ResourceView>
    </div>
  );
}
