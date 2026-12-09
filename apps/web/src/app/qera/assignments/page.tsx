'use client';

/**
 * Assignments (QÉRA Delegate): everything QÉRA is carrying for the person. What waits on their yes first (a meeting
 * to create, a reply to save to Gmail, an instruction to start), then tasks by when they are due, follow-ups and
 * promises found in email, instructions and problems in progress, and reminders. Hand something new to QÉRA at the top.
 */
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { Ic, Sh } from '@/components/cos';
import { ActionError, ResourceView } from '@/components/states';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Assignments { tasks: Row[]; commands: Row[]; cases: Row[]; reminders: Row[]; followUps: Row[]; approvals: { meetings: Row[]; drafts: Row[]; proposal: Row | null }; features: Record<string, boolean>; plan: string }

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' }) : 'No date');
const time = (iso: string) => new Date(iso).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const bucket = (iso: string | null) => { if (!iso) return 'Someday'; const d = new Date(iso).getTime(), now = Date.now(); const end = new Date(); end.setHours(23, 59, 59, 999); return d < now - 3_600_000 ? 'Overdue' : d <= end.getTime() ? 'Today' : d <= end.getTime() + 6 * 86_400_000 ? 'This week' : 'Later'; };

export default function AssignmentsPage() { return <Suspense><Assignments_ /></Suspense>; }

function Assignments_() {
  const data = useResource((api) => api.qera<Assignments>('GET', '/assignments'));
  const params = useSearchParams();
  return (
    <div className="cos-page">
      <Sh kick="QÉRA Delegate" title="Assignments"><p>What QÉRA is carrying for you, and what waits on your yes. Nothing external happens without it.</p></Sh>
      <NewTask focus={params.get('new') === '1'} onDone={data.reload} />
      <ResourceView resource={data}>{(a) => <Board a={a} reload={data.reload} />}</ResourceView>
    </div>
  );
}

function NewTask({ focus, onDone }: { focus: boolean; onDone: () => void }) {
  const add = useAction(async (api, body: { title: string; dueAt: string | null }) => { await api.qera('POST', '/life', { kind: 'task', title: body.title, dueAt: body.dueAt }); return true; });
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  return (
    <form className="cos-card cos-row wrap" onSubmit={async (e) => { e.preventDefault(); if (title.trim().length < 2) return; if (await add.run({ title: title.trim(), dueAt: due ? new Date(due).toISOString() : null })) { setTitle(''); setDue(''); onDone(); } }}>
      <Ic name="check" />
      <label className="vh" htmlFor="as-new">Delegate something</label>
      <input id="as-new" autoFocus={focus} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Renew my car licence; send the board pack; book the dentist" style={{ flex: 1, minWidth: 220 }} />
      <label className="vh" htmlFor="as-due">When</label>
      <input id="as-due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
      <button className="btn small" disabled={add.pending}>Add</button>
      <Link className="cos-link" href={`/qera/ask?ask=${encodeURIComponent('Please take care of this for me: ')}`}>Or ask QÉRA</Link>
      <ActionError error={add.error} />
    </form>
  );
}

function Board({ a, reload }: { a: Assignments; reload: () => void }) {
  const done = useAction(async (api, id: string) => { await api.qera('PATCH', `/life/${id}`, { status: 'done' }); return true; });
  const meeting = useAction(async (api, id: string, decision: 'approve' | 'cancel') => { await api.qera('POST', `/agenda/requests/${id}`, { decision }); return true; });
  const draft = useAction(async (api, id: string) => { await api.qera('POST', `/comms/drafts/${id}/approve`, {}); return true; });
  const assign = useAction(async (api, id: string) => { await api.qera('POST', `/comms/${encodeURIComponent(id)}/assign`, {}); return true; });
  const waiting = a.approvals.meetings.length + a.approvals.drafts.length + (a.approvals.proposal ? 1 : 0) + a.commands.filter((c) => c.status === 'proposed').length;
  const groups = ['Overdue', 'Today', 'This week', 'Later', 'Someday'].map((g) => [g, a.tasks.filter((t) => bucket(t.dueAt) === g)] as const).filter(([, list]) => list.length);
  return (
    <>
      <ActionError error={done.error ?? meeting.error ?? draft.error ?? assign.error} />
      {waiting ? (
        <section className="cos-card">
          <h3>Waiting for your yes <span className="td-pill">{waiting}</span></h3>
          <div className="cos-list">
            {a.approvals.proposal ? <div className="as-item"><Ic name="chat" /><div><b>{a.approvals.proposal.summary}</b><small>From Ask QÉRA</small></div><Link className="btn small" href="/qera/ask">Review</Link></div> : null}
            {a.approvals.meetings.map((m) => <div className="as-item" key={m.id}><Ic name="plan" /><div><b>{m.title}</b><small>{time(m.startsAt)}{m.attendees?.length ? ` · invites ${m.attendees.join(', ')}` : ''}{m.conflicts ? ` · clashes with ${m.conflicts} event(s)` : ''}</small></div>
              <div className="cos-row"><button type="button" className="btn small" disabled={meeting.pending} onClick={async () => { if (await meeting.run(m.id, 'approve')) reload(); }}>Add to calendar</button><button type="button" className="btn quiet small" onClick={async () => { if (await meeting.run(m.id, 'cancel')) reload(); }}>No</button></div></div>)}
            {a.approvals.drafts.map((d) => <div className="as-item" key={d.id}><Ic name="mail" /><div><b>{d.subject}</b><small>To {d.to} · {String(d.body).slice(0, 120)}</small></div>
              <div className="cos-row"><Link className="btn quiet small" href="/qera/inbox">Edit</Link><button type="button" className="btn small" disabled={draft.pending} onClick={async () => { if (await draft.run(d.id)) reload(); }}>Save to Gmail</button></div></div>)}
            {a.commands.filter((c) => c.status === 'proposed').map((c) => <div className="as-item" key={c.id}><Ic name="check" /><div><b>{c.title}</b><small>{c.instruction}</small></div><Link className="btn small" href="/qera/life">Review steps</Link></div>)}
          </div>
        </section>
      ) : null}

      <div className="as-cols">
        <section className="cos-card">
          <h3>Tasks and responsibilities</h3>
          {groups.length ? groups.map(([g, list]) => (
            <div key={g}><p className="kick">{g}</p>
              {list.map((t) => <div className="as-item" key={t.id}><button type="button" className="as-tick" aria-label={`Done: ${t.title}`} disabled={done.pending} onClick={async () => { if (await done.run(t.id)) reload(); }}><Ic name="check" size={14} /></button>
                <div><b>{t.title}</b><small>{day(t.dueAt)}{t.source === 'qera' ? ' · added by QÉRA' : ''}{t.notes ? ` · ${t.notes}` : ''}</small></div><span /></div>)}
            </div>
          )) : <p className="cos-sm muted">Nothing on your plate. Add something above, or ask QÉRA.</p>}
          <Link className="cos-link" href="/qera/life">Renewals, household and routines</Link>
        </section>
        <div className="cos-stack">
          {a.features.communications ? (
            <section className="cos-card">
              <h3>Follow-ups from email</h3>
              {a.followUps.length ? a.followUps.map((f) => <div className="as-item" key={f.id}><Ic name="mail" /><div><b>{f.commitments?.[0] ?? (f.needsReply ? `Reply to ${f.fromName || f.fromEmail}` : f.subject)}</b><small>{f.fromName || f.fromEmail} · {f.subject}{f.followUpOn ? ` · by ${f.followUpOn}` : ''}</small></div>
                <button type="button" className="btn quiet small" disabled={assign.pending} onClick={async () => { if (await assign.run(f.id)) reload(); }}>Make it a task</button></div>) : <p className="cos-sm muted">Nothing promised or owed in your email. <Link className="cos-link" href="/qera/inbox">Inbox</Link></p>}
            </section>
          ) : null}
          {a.commands.some((c) => c.status !== 'proposed') || a.cases.length ? (
            <section className="cos-card">
              <h3>In progress</h3>
              {a.commands.filter((c) => c.status !== 'proposed').map((c) => <div className="as-item" key={c.id}><Ic name="today" /><div><b>{c.title}</b><small>{c.status.replace('_', ' ')}</small></div><Link className="cos-link" href="/qera/life">Open</Link></div>)}
              {a.cases.map((c) => <div className="as-item" key={c.id}><Ic name="resolve" /><div><b>{c.title}</b><small>{c.urgency} · {String(c.status).replace(/_/g, ' ')}</small></div><Link className="cos-link" href={`/qera/resolve?open=${c.id}`}>Open</Link></div>)}
            </section>
          ) : null}
          <section className="cos-card">
            <h3>Reminders</h3>
            {a.reminders.length ? a.reminders.map((r) => <div className="as-item" key={r.id}><Ic name="today" /><div><b>{r.text}</b><small>{time(r.remindAt)}</small></div><span /></div>) : <p className="cos-sm muted">No reminders set. Say “Remind me…” to QÉRA.</p>}
          </section>
        </div>
      </div>
    </>
  );
}
