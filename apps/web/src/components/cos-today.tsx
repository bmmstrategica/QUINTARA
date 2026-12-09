'use client';
import { DailyStrip } from './city';

/**
 * Today: QÉRA's morning (or evening) with the member. A sky for the time of day with QÉRA's briefing in its own words,
 * what needs a yes, the day laid out as a timeline from now, what QÉRA is handling and how far each has come, what is
 * arranged, and what it would suggest. Every figure comes from the member's real day.
 */
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { QERA_BRAND } from '@quintara/domain';
import type { ChiefDashboard, CosApproval, CosLine, CosStatus } from '@quintara/domain';
import { Card, Ic, LensSheet, openVoice, speak, Status } from './cos';
import { QeraMark } from './qera-lodestar';
import { ActionError } from './states';
import { AgendaPanel, CommsPanel } from './qera-launch';
import type { BriefExtras } from './qera-launch';

const PART: Record<ChiefDashboard['daypart'], { word: string; sky: string }> = {
  dawn: { word: 'morning', sky: 'dawn' }, day: { word: 'afternoon', sky: 'day' }, dusk: { word: 'evening', sky: 'dusk' }, night: { word: 'evening', sky: 'night' },
};

export function CosToday() {
  const dash = useResource((api) => api.qera<ChiefDashboard & Partial<BriefExtras>>('GET', '/chief'));
  const [lens, setLens] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 5200); return () => clearTimeout(t); }, [toast]);
  const d = dash.data;
  return (
    <div className="cos-page today">
      {!d ? (dash.status === 'error' ? <div className="cos-card"><p>Your briefing could not be prepared just now.</p><button type="button" className="btn small" onClick={dash.reload}>Try again</button></div> : <TodaySkeleton />) : (
        <>
          <Sky d={d} onLens={d.features?.lens ? () => setLens(true) : null} />
          <QuickActions on={(k) => d.features?.[k] ?? true} />
          <DailyStrip />
          {d.attention.length ? (
            <section className="td-attn" aria-labelledby="td-attn-t">
              <div className="td-h"><h2 id="td-attn-t">Something requires your attention</h2><span className="td-count">{d.attention.length}</span><p>Nothing is booked or paid without your yes.</p></div>
              <div className="td-approvals">{d.attention.map((a, i) => <Approval key={a.id} a={a} lead={i === 0} onDone={(said) => { if (said) setToast(said); dash.reload(); }} />)}</div>
            </section>
          ) : null}

          <section className="td-bento">
            <div className="td-panel span-7">
              <DayTimeline d={d} />
            </div>
            <div className="td-panel span-5" id="td-pri">
              <div className="td-ph"><h3>Your priorities</h3>{d.priorities.length ? <span className="td-pill">{d.priorities.length}</span> : null}</div>
              {d.priorities.length ? <ul className="td-pri">{d.priorities.map((p) => (
                <li key={p.id}><span className={`td-flag ${p.status}`} aria-hidden="true" /><div><b>{p.title}</b>{p.detail ? <span>{p.detail}</span> : null}</div>{p.href ? <Link href={p.href} aria-label={`Open: ${p.title}`}><Ic name="arrow" size={16} /></Link> : null}</li>
              ))}</ul> : <Empty icon="check" title="A clear desk" text="Reminders, payments due and dates coming up will gather here." action={<Link className="cos-link" href={`/qera/ask?ask=${encodeURIComponent('Remind me to ')}`}>Set a reminder</Link>} />}
            </div>
            {d.features ? <><AgendaPanel x={d as BriefExtras} /><CommsPanel x={d as BriefExtras} /></> : null}
            <div className="td-panel span-7" id="td-hand">
              <div className="td-ph"><h3>What I’m handling for you</h3>{d.handling.length ? <span className="td-pill">{d.handling.length} in hand</span> : null}</div>
              {d.handling.length ? <ul className="td-hand">{d.handling.map((h) => <Handling key={h.id} h={h} />)}</ul>
                : <Empty icon="today" title="Nothing in hand yet" text="Delegate a responsibility, or ask me to keep watch for something." action={<><Link className="cos-link" href="/qera/assignments">Delegate to QÉRA</Link><Link className="cos-link" href="/qera/ask?ask=Remind%20me%20to%20">Set a reminder</Link></>} />}
            </div>
            <div className="td-panel span-5 arranged">
              <div className="td-ph"><h3>Arranged</h3><span className="td-sig">{QERA_BRAND.signature}</span></div>
              {d.completed.length ? <ul className="td-done">{d.completed.map((c) => (
                <li key={c.id}><span className="td-tick"><Ic name="check" size={14} /></span><div><b>{c.title}</b><span>{c.detail}</span></div>{c.href ? <Link href={c.href} aria-label={`Open: ${c.title}`}><Ic name="arrow" size={16} /></Link> : null}</li>
              ))}</ul> : <Empty icon="check" title="Nothing confirmed this week" text="When a partner or Quintara confirms something for you, it is listed here." />}
            </div>
          </section>

          {d.opportunities.length ? (
            <section className="td-opps" aria-labelledby="td-opps-t">
              <div className="td-h"><h2 id="td-opps-t">I’ve identified a few opportunities for you</h2><p>Chosen from what you have asked me to remember. You can always see why.</p></div>
              <div className={`cos-grid ${d.opportunities.length >= 4 ? 'four' : 'three'}`}>{d.opportunities.slice(0, 4).map((c) => <Card key={`${c.kind}${c.id}`} card={c} />)}</div>
            </section>
          ) : null}

          <footer className="td-foot"><QeraMark size={22} /><span>{QERA_BRAND.pillars}</span><span className="dim">{d.planName ?? (d.plan ? d.plan.name : QERA_BRAND.endorsement)}</span></footer>
        </>
      )}
      {lens ? <LensSheet onClose={() => setLens(false)} /> : null}
      {toast ? <div className="td-toast" role="status"><QeraMark size={22} /><span>{toast}</span></div> : null}
    </div>
  );
}

/* ---------- The briefing as a branded document ---------- */

function BriefingPdf({ word }: { word: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const download = async () => {
    setBusy(true); setErr(false);
    try {
      const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? ''}/v1/qera/chief.pdf`, { credentials: 'include' });
      if (!r.ok) throw new Error(String(r.status));
      const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? `QERA-${word}-briefing.pdf`;
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a'); a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch { setErr(true); } finally { setBusy(false); }
  };
  return (
    <button type="button" className="td-listen td-pdf" onClick={() => void download()} disabled={busy} title={err ? 'The document could not be prepared. Try again.' : `Your ${word} briefing as a QÉRA document`}>
      <Ic name="doc" size={16} />{busy ? 'Preparing' : err ? 'Try again' : 'Download PDF'}
    </button>
  );
}

/* ---------- The sky: greeting, QÉRA's briefing, and the ask ---------- */

function Sky({ d, onLens }: { d: ChiefDashboard; onLens: (() => void) | null }) {
  const part = PART[d.daypart];
  const ask = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  // "/" anywhere on the page goes to the ask, as in a good command bar.
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); ask.current?.focus(); } };
    window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on);
  }, []);
  const [speaking, setSpeaking] = useState(false);
  const facts: [number, string, string][] = [[d.stats.awaiting, d.stats.awaiting === 1 ? 'awaiting your yes' : 'awaiting your yes', '#td-attn-t'], [d.stats.meetings, d.stats.meetings === 1 ? 'meeting today' : 'meetings today', '#td-day'], [d.stats.active, d.stats.active === 1 ? 'thing in hand' : 'things in hand', '#td-hand'], [d.stats.priorities, d.stats.priorities === 1 ? 'priority' : 'priorities', '#td-pri']];
  return (
    <section className={`td-sky ${part.sky}`} aria-labelledby="td-hello">
      <div className="td-stars" aria-hidden="true" />
      <div className="td-orbit" aria-hidden="true" />
      <div className="td-sky-top">
        <p className="td-when"><span>{d.dateLabel}</span><span className="dot hide-ph" /><span className="hide-ph">{d.city}</span><span className="dot" /><time>{d.time}</time></p>
        <span className="td-sky-acts">
        <button type="button" className={`td-listen${speaking ? ' on' : ''}`} onClick={() => { if (speaking) { window.speechSynthesis?.cancel(); setSpeaking(false); return; } setSpeaking(true); speak(`${d.greeting} Your ${part.word} briefing. ${d.briefing} ${d.briefingMore ?? ''}`, () => setSpeaking(false)); }} aria-pressed={speaking}>
          <span className="bars" aria-hidden="true"><i /><i /><i /></span>{speaking ? 'Stop' : 'Listen to your briefing'}
        </button>
        <BriefingPdf word={part.word} />
        </span>
      </div>
      <h1 id="td-hello">{d.greeting}</h1>
      <div className="td-brief">
        <QeraMark size={34} />
        <div>
          <p className="td-brief-k">Your {part.word} briefing</p>
          <p className="td-brief-t">{d.briefing}</p>
          {d.briefingMore ? <p className="td-brief-m">{d.briefingMore}</p> : null}
          {d.personalisationPaused ? <p className="td-brief-m">Personalisation is paused, so I am not using your profile. <Link href="/qera/profile">Change this</Link></p> : null}
        </div>
      </div>
      <ul className="td-facts" aria-label="Today in numbers">
        {facts.map(([n, label, href]) => <li key={label}><a href={href} className={n ? '' : 'zero'}><b>{n}</b><span>{label}</span></a></li>)}
      </ul>
      <form className="td-ask" onSubmit={(e) => { e.preventDefault(); const t = q.trim(); if (t) window.location.assign(`/qera/ask?ask=${encodeURIComponent(t.slice(0, 300))}`); }}>
        <QeraMark size={28} />
        <label className="vh" htmlFor="td-askq">Ask QÉRA</label>
        <input id="td-askq" ref={ask} value={q} onChange={(e) => setQ(e.target.value)} placeholder={`${QERA_BRAND.ask}`} autoComplete="off" maxLength={300} />
        <kbd aria-hidden="true">/</kbd>
        <button type="button" className="ib" onClick={openVoice} aria-label="Speak to QÉRA"><Ic name="mic" /></button>
        {onLens ? <button type="button" className="ib hide-ph" onClick={onLens} aria-label="Show QÉRA a photo"><Ic name="lens" /></button> : null}
        <button className="go" aria-label="Delegate"><span>Delegate</span><Ic name="arrow" size={18} /></button>
      </form>
    </section>
  );
}

/* ---------- Quick actions ---------- */

const ACTIONS: [string, string, string, string, string][] = [
  ['/qera/assignments?new=1', 'Delegate', 'Hand something to QÉRA', 'check', 'delegate'],
  ['/qera/calendar', 'My agenda', 'Meetings, clashes and preparation', 'plan', 'agenda'],
  ['/qera/inbox', 'Inbox', 'What needs a reply', 'mail', 'communications'],
  ['/qera/ask?ask=Remind%20me%20to%20', 'Remind me', 'At the right moment', 'today', 'delegate'],
  ['/qera/discover?m=move', 'What’s the move?', 'Worth doing tonight', 'compass', 'lifestyle'],
  ['/qera/discover?m=privileges', 'Privileges', 'What you can use today', 'shield', 'concierge'],
];
function QuickActions({ on }: { on: (key: string) => boolean }) {
  return (
    <nav className="td-actions" aria-label="Quick actions">
      {ACTIONS.filter((a) => on(a[4])).map(([href, title, sub, icon]) => <Link key={href} href={href} className="td-act"><span className="td-act-i"><Ic name={icon} size={20} /></span><b>{title}</b><small>{sub}</small></Link>)}
    </nav>
  );
}

/* ---------- The day as a timeline, with the time now ---------- */

const toMin = (t: string | null | undefined) => { const m = /^(\d{1,2}):(\d{2})/.exec(t ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
function DayTimeline({ d }: { d: ChiefDashboard }) {
  const now = toMin(d.time) ?? 12 * 60;
  const items = useMemo(() => d.meetings.map((m) => ({ ...m, at: toMin(m.when) })).filter((m) => m.at !== null).sort((a, b) => a.at! - b.at!), [d.meetings]);
  const untimed = d.meetings.filter((m) => toMin(m.when) === null);
  const start = Math.min(7 * 60, ...items.map((i) => i.at! - 30)), end = Math.max(22 * 60, ...items.map((i) => i.at! + 60));
  const pos = (m: number) => `${((m - start) / (end - start)) * 100}%`;
  const next = items.find((i) => i.at! >= now);
  const hours = [];
  for (let h = Math.ceil(start / 60); h <= Math.floor(end / 60); h += 3) hours.push(h);
  return (
    <>
      <div className="td-ph" id="td-day"><h3>Your day</h3><span className="td-sub">{items.length ? next ? `Next: ${next.title} at ${next.when}` : 'Nothing more today' : d.calendarConnected ? 'Nothing in your calendar today' : 'From Quintara and your calendar'}</span></div>
      <div className="td-line" role="img" aria-label={items.length ? `Your day: ${items.map((i) => `${i.when} ${i.title}`).join(', ')}` : 'Nothing scheduled today'}>
        <div className="td-rail" />
        <div className="td-past" style={{ width: pos(Math.min(Math.max(now, start), end)) }} />
        {hours.map((h) => <span key={h} className="td-hr" style={{ left: pos(h * 60) }}>{String(h).padStart(2, '0')}</span>)}
        {now >= start && now <= end ? <span className="td-now" style={{ left: pos(now) }}><i>{d.time}</i></span> : null}
        {items.map((i) => <span key={i.id} className={`td-ev ${i.status}${i.at! < now ? ' past' : ''}`} style={{ left: pos(i.at!) }} title={`${i.when} ${i.title}`} />)}
      </div>
      {items.length || untimed.length ? (
        <ol className="td-agenda">
          {[...items, ...untimed.map((u) => ({ ...u, at: null as number | null }))].map((i) => (
            <li key={i.id} className={i.at !== null && i.at < now ? 'past' : ''}>
              <time>{i.when ?? '·'}</time>
              <div><b>{i.title}</b>{i.detail ? <span>{i.detail}</span> : null}</div>
              <Status s={i.status} label={i.status === 'in_calendar' ? 'Calendar' : i.status === 'confirmed' ? 'Quintara' : undefined} />
            </li>
          ))}
        </ol>
      ) : (
        <Empty icon="plan" title="An open day" text={d.calendarConnected ? 'Nothing is scheduled. Shall I suggest something for this evening?' : 'Connect your calendar and your meetings sit here beside what Quintara has booked.'}
          action={<>{!d.calendarConnected ? <Link className="cos-link" href="/qera/calendar">Connect your calendar</Link> : null}<Link className="cos-link" href="/qera/assignments?new=1">Add something for today</Link></>} />
      )}
    </>
  );
}

/* ---------- What QÉRA is handling, with how far it has come ---------- */

const STEPS: Partial<Record<CosStatus, number>> = { monitoring: 1, needs_source: 0, awaiting_partner: 2, awaiting_you: 2, ready: 3, found: 3, confirmed: 4 };
function Handling({ h }: { h: CosLine }) {
  const step = STEPS[h.status] ?? 1;
  const kind = /^Autopilot/.test(h.detail) ? 'Autopilot' : /^Radar/.test(h.detail) ? 'Radar' : /Curator/.test(h.detail) ? 'Lifestyle Curator' : 'Request';
  return (
    <li>
      <div className="td-hand-h"><span className="td-kind">{kind}</span><Status s={h.status} /></div>
      <b>{h.title}</b>
      <span className="td-hand-d">{h.detail.replace(/^(Autopilot|Radar) · /, '')}</span>
      <div className="td-steps" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} className={n <= step ? 'on' : ''} />)}</div>
      {h.href ? <Link className="cos-link" href={h.href}>Open</Link> : null}
    </li>
  );
}

/* ---------- An approval ---------- */

function Approval({ a, lead, onDone }: { a: CosApproval; lead: boolean; onDone: (said?: string) => void }) {
  const decide = useAction((api, yes: boolean) => (yes ? api.confirmQeraProposal(a.proposalId!) : api.cancelQeraProposal(a.proposalId!)));
  const run = useAction(async (api, status: 'done' | 'dismissed') => { await api.qera('PATCH', `/autopilot/${a.id}`, { runStatus: status }); return true; });
  const seen = useAction(async (api) => { const w = (await api.qera<{ id: string; hits: { id: string; status: string }[] }[]>('GET', '/radar')).find((x) => x.id === a.id); for (const h of w?.hits.filter((x) => x.status === 'new') ?? []) await api.qera('PATCH', `/radar/hits/${h.id}`, { status: 'seen' }); return true; });
  const icon = a.source === 'radar' ? 'radar' : a.source === 'autopilot' ? 'today' : 'chat';
  return (
    <article className={`td-approve${lead ? ' lead' : ''}`}>
      <div className="td-approve-h"><span className="td-approve-i"><Ic name={icon} size={18} /></span><span className="eyebrow">{a.eyebrow}</span><Status s={a.source === 'radar' ? 'found' : a.source === 'autopilot' ? 'ready' : 'awaiting_you'} /></div>
      <h3>{a.title}</h3>
      <p className="td-approve-d">{a.detail}</p>
      {a.facts.length ? <dl className="cos-kv">{a.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
      {a.items.length ? <div className="cos-mini">{a.items.map((c) => <Link key={`${c.kind}${c.id}`} href={c.href ?? '#'} className="cos-mini-i"><b>{c.title}</b><span>{[c.subtitle, c.price].filter(Boolean).join(' · ')}</span><Status s={c.status} /></Link>)}</div> : null}
      <div className="td-approve-a">
        {a.source === 'proposal' ? <>
          <span className="td-q">{QERA_BRAND.proceed}</span>
          <button type="button" className="btn green small" disabled={decide.pending} onClick={async () => { const t = await decide.run(true); if (t) onDone(t.messages.filter((m) => m.role === 'qera').at(-1)?.text); }}>{decide.pending ? 'One moment' : 'Yes, proceed'}</button>
          <button type="button" className="btn quiet small" disabled={decide.pending} onClick={async () => { if (await decide.run(false)) onDone('Understood. I have not done anything.'); }}>Not now</button>
        </> : a.source === 'autopilot' ? <>
          <Link className="btn green small" href={`/qera/ask?ask=${encodeURIComponent(`From my shortlist (${a.title}), please arrange ${a.items[0]?.title ?? 'the first option'}`)}`}>Ask QÉRA to arrange one</Link>
          <button type="button" className="btn quiet small" disabled={run.pending} onClick={async () => { if (await run.run('dismissed')) onDone('Understood. I will look again next time.'); }}>Not this time</button>
        </> : <>
          <Link className="btn green small" href="/qera/radar">See what I found</Link>
          <button type="button" className="btn quiet small" disabled={seen.pending} onClick={async () => { if (await seen.run()) onDone(); }}>Mark as seen</button>
        </>}
      </div>
      <ActionError error={decide.error ?? run.error ?? seen.error} />
    </article>
  );
}

function Empty({ icon, title, text, action }: { icon: string; title: string; text: string; action?: React.ReactNode }) {
  return <div className="td-empty"><span className="td-empty-i"><Ic name={icon} size={20} /></span><div><b>{title}</b><p>{text}</p>{action ? <div className="td-empty-a">{action}</div> : null}</div></div>;
}

function TodaySkeleton() {
  return (
    <div className="td-skel" aria-busy="true" aria-label="Preparing your briefing">
      <div className="td-sky day sk"><span className="sk-line w40" /><span className="sk-line w70 big" /><span className="sk-line w90" /><span className="sk-line w60" /></div>
      <div className="td-actions">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="td-act sk" />)}</div>
      <p className="vh" role="status">Preparing your briefing</p>
    </div>
  );
}
