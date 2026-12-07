'use client';

/** Today: the Chief of Staff dashboard, as the mockup draws it, from the member's real day. */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { QERA_BRAND } from '@quintara/domain';
import type { ChiefDashboard, CosApproval, CosLine } from '@quintara/domain';
import { AskBar, Card, Ic, LensSheet, openVoice, Sh, speak, Status } from './cos';
import { ActionError, ResourceView } from './states';

export function CosToday() {
  const dash = useResource((api) => api.qera<ChiefDashboard>('GET', '/chief'));
  const [lens, setLens] = useState(false);
  return (
    <div className="cos-page">
      <ResourceView resource={dash}>{(d) => (
        <>
          <section className="cos-hero" aria-labelledby="cos-hello">
            <p className="kick">QÉRA — {QERA_BRAND.tagline.replace(/\.$/, '')}</p>
            <div><h1 id="cos-hello">{d.greeting}</h1><p className="lede">Your {/afternoon/i.test(d.greeting) ? 'afternoon' : /evening/i.test(d.greeting) ? 'evening' : 'morning'} briefing is ready.</p></div>
            <div className="cos-stats" role="list">
              <div role="listitem"><b>{d.stats.priorities}</b><span>Priorities</span></div>
              <div role="listitem"><b>{d.stats.meetings}</b><span>Meetings</span></div>
              <div role="listitem"><b>{d.stats.active}</b><span>Active tasks</span></div>
              <div role="listitem"><b>{d.stats.awaiting}</b><span>Awaiting you</span></div>
            </div>
            <AskBar onVoice={openVoice} onLens={() => setLens(true)} />
            <div className="cos-chips">
              <Link className="cos-chip" href="/qera/plan?kind=day">Plan my day</Link>
              <Link className="cos-chip" href="/qera/discover?m=move">What’s the move?</Link>
              <Link className="cos-chip" href="/qera/plan?kind=surprise">Surprise me</Link>
              <Link className="cos-chip" href="/qera/plan?kind=date">Date night</Link>
              <Link className="cos-chip" href="/qera/discover?m=privileges">My privileges today</Link>
            </div>
          </section>

          <section aria-labelledby="cos-brief">
            <Sh title={`Your ${/afternoon/i.test(d.greeting) ? 'afternoon' : /evening/i.test(d.greeting) ? 'evening' : 'morning'} briefing`} id="cos-brief"><p>{d.dateLabel} · {d.city}</p></Sh>
            <div className="cos-card">
              <p className="cos-briefing">{d.briefing}</p>
              {d.briefingMore ? <p className="cos-sm muted">{d.briefingMore}</p> : null}
              {d.personalisationPaused ? <p className="cos-sm muted">Personalisation is paused: I am not using your profile. <Link href="/qera/profile">Change this</Link></p> : null}
              <div className="cos-row wrap">
                <button type="button" className="btn quiet small" onClick={() => speak(`${d.greeting} ${d.briefing} ${d.briefingMore ?? ''}`)}><Ic name="speaker" size={16} /> Listen</button>
                <Link className="btn quiet small" href="/qera/today"><Ic name="doc" size={16} /> The full brief</Link>
                {!d.calendarConnected ? <Link className="btn quiet small" href="/qera/calendar">Connect your calendar</Link> : null}
              </div>
            </div>
          </section>

          <section aria-labelledby="cos-attn">
            <Sh title={d.attention.length ? 'Something requires your attention' : 'Nothing requires your attention'} id="cos-attn"><p>Nothing is booked or paid without your approval.</p></Sh>
            {d.attention.length ? <div className="cos-grid two">{d.attention.map((a) => <Approval key={a.id} a={a} onDone={dash.reload} />)}</div> : <p className="cos-note">All clear. {QERA_BRAND.ask} <Link href="/qera/ask">Ask QÉRA</Link></p>}
          </section>

          <section className="cos-grid two top">
            <div className="cos-stack">
              <Sh title="Your priorities today" />
              <Lines lines={d.priorities} empty="No priorities waiting. Reminders, payments due and dates coming up appear here." />
              <Sh title="Meetings and bookings">{d.calendarConnected ? <p>From your calendar and Quintara</p> : <p><Link href="/qera/calendar">Connect a calendar</Link></p>}</Sh>
              <Lines lines={d.meetings} timed empty={d.calendarConnected ? 'Nothing in your calendar today.' : 'Connect your calendar, and your meetings appear in your briefing.'} />
            </div>
            <div className="cos-stack">
              <Sh title="What I’m handling for you"><p>{d.handling.length} active</p></Sh>
              <Lines lines={d.handling} empty="Nothing in hand. Delegate something to QÉRA, or ask it to watch for something on Radar." />
              <Sh title="Arranged and completed" />
              <Lines lines={d.completed} done empty="Confirmed bookings appear here: “Consider it arranged.”" />
            </div>
          </section>

          {d.opportunities.length ? (
            <section>
              <Sh title="I’ve identified a few opportunities for you"><p>Chosen from what you have asked me to remember. You can see why.</p></Sh>
              <div className="cos-grid three">{d.opportunities.map((c) => <Card key={`${c.kind}${c.id}`} card={c} />)}</div>
            </section>
          ) : null}
        </>
      )}</ResourceView>
      {lens ? <LensSheet onClose={() => setLens(false)} /> : null}
    </div>
  );
}

function Lines({ lines, empty, timed = false, done = false }: { lines: CosLine[]; empty: string; timed?: boolean; done?: boolean }) {
  if (!lines.length) return <p className="cos-note">{empty}</p>;
  return (
    <div className="cos-list">
      {lines.map((l) => (
        <div className="cos-li" key={l.id}>
          {timed ? <span className="cos-time">{l.when ?? '·'}</span> : done ? <Ic name="check" /> : <span className={`cos-dot ${l.status}`} />}
          <div className="t"><b>{done && l.status === 'confirmed' ? `Consider it arranged: ${l.title}` : l.title}</b>{l.detail ? <span>{l.detail}</span> : null}</div>
          {l.href ? <Link className="cos-link" href={l.href}>Open</Link> : null}
          {!done ? <Status s={l.status} /> : null}
        </div>
      ))}
    </div>
  );
}

function Approval({ a, onDone }: { a: CosApproval; onDone: () => void }) {
  const decide = useAction((api, yes: boolean) => (yes ? api.confirmQeraProposal(a.proposalId!) : api.cancelQeraProposal(a.proposalId!)));
  const run = useAction(async (api, status: 'done' | 'dismissed') => { await api.qera('PATCH', `/autopilot/${a.id}`, { runStatus: status }); return true; });
  const seen = useAction(async (api) => { const w = (await api.qera<{ id: string; hits: { id: string; status: string }[] }[]>('GET', '/radar')).find((x) => x.id === a.id); for (const h of w?.hits.filter((x) => x.status === 'new') ?? []) await api.qera('PATCH', `/radar/hits/${h.id}`, { status: 'seen' }); return true; });
  return (
    <article className="cos-card approve">
      <div className="cos-row spread"><span className="eyebrow">{a.eyebrow}</span><Status s={a.source === 'radar' ? 'found' : a.source === 'autopilot' ? 'ready' : 'awaiting_you'} /></div>
      <h3>{a.title}</h3>
      <p className="cos-sm muted">{a.detail}</p>
      {a.facts.length ? <dl className="cos-kv">{a.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
      {a.items.length ? <div className="cos-mini">{a.items.map((c) => <Link key={`${c.kind}${c.id}`} href={c.href ?? '#'} className="cos-mini-i"><b>{c.title}</b><span>{[c.subtitle, c.price].filter(Boolean).join(' · ')}</span><Status s={c.status} /></Link>)}</div> : null}
      <div className="cos-row wrap">
        {a.source === 'proposal' ? <>
          <button className="btn green small" disabled={decide.pending} onClick={async () => { if (await decide.run(true)) onDone(); }}>{QERA_BRAND.proceed} Yes</button>
          <button className="btn quiet small" disabled={decide.pending} onClick={async () => { if (await decide.run(false)) onDone(); }}>Not now</button>
        </> : a.source === 'autopilot' ? <>
          <Link className="btn green small" href={`/qera/ask?ask=${encodeURIComponent(`From my shortlist (${a.title}), please arrange ${a.items[0]?.title ?? 'the first option'}`)}`}>Ask QÉRA to arrange one</Link>
          <button className="btn quiet small" disabled={run.pending} onClick={async () => { if (await run.run('dismissed')) onDone(); }}>Not this time</button>
        </> : <>
          <Link className="btn green small" href="/qera/radar">See what I found</Link>
          <button className="btn quiet small" disabled={seen.pending} onClick={async () => { if (await seen.run()) onDone(); }}>Mark as seen</button>
        </>}
      </div>
      <ActionError error={decide.error ?? run.error ?? seen.error} />
    </article>
  );
}
