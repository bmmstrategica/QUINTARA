'use client';

/**
 * Inbox (QÉRA Communications): recent Gmail, read for what is urgent, what needs a reply and what was promised.
 * Each email can be marked handled, turned into a task, or answered with a draft QÉRA writes in the person's voice;
 * the draft reaches Gmail only when they approve it, and they send it themselves.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { Ic, Sh } from '@/components/cos';
import { GoogleConnect } from '@/components/qera-launch';
import { ActionError, ResourceView } from '@/components/states';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Comms { connection: { configured: boolean; connected: boolean; gmail: boolean; email: string | null; error: string | null }; items: Row[]; drafts: Row[]; summary: { urgent: number; needsReply: number; commitments: number; followUps: number } }

export default function InboxPage() {
  const comms = useResource((api) => api.qera<Comms>('GET', '/comms'));
  const [filter, setFilter] = useState<'all' | 'urgent' | 'reply' | 'promised'>('all');
  return (
    <div className="cos-page">
      <Sh kick="QÉRA Communications" title="Inbox"><p>What needs you in your email, read for you. QÉRA drafts; you approve; you send.</p></Sh>
      <ResourceView resource={comms}>{(c) => !c.connection.gmail ? (
        <div className="cos-card"><p>Connect Gmail and QÉRA tells you each morning what is urgent, what needs a reply and what you promised.</p><div className="cos-list"><GoogleConnect /></div></div>
      ) : (
        <>
          <div className="cos-row wrap" role="group" aria-label="Show">
            {([['all', `All · ${c.items.length}`], ['urgent', `Urgent · ${c.summary.urgent}`], ['reply', `Needs a reply · ${c.summary.needsReply}`], ['promised', `Commitments · ${c.summary.commitments}`]] as const).map(([k, label]) => (
              <button key={k} type="button" className={`chip${filter === k ? ' on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
            ))}
            {c.connection.error ? <span className="cos-sm muted">{c.connection.error}</span> : null}
          </div>
          {c.drafts.filter((d) => d.status === 'draft').length ? <section className="cos-card"><h3>Drafts waiting for your approval</h3>{c.drafts.filter((d) => d.status === 'draft').map((d) => <DraftEditor key={d.id} d={d} onDone={comms.reload} />)}</section> : null}
          <section className="cos-card">
            {c.items.filter((i) => filter === 'all' || (filter === 'urgent' && i.urgent) || (filter === 'reply' && i.needsReply) || (filter === 'promised' && i.commitments.length)).map((i) => <Email key={i.id} i={i} onDone={comms.reload} />)}
            {!c.items.length ? <p className="cos-sm muted">Nothing needs you in the last few days.</p> : null}
          </section>
        </>
      )}</ResourceView>
    </div>
  );
}

function Email({ i, onDone }: { i: Row; onDone: () => void }) {
  const state = useAction(async (api, s: string) => { await api.qera('PATCH', `/comms/${encodeURIComponent(i.id)}`, { state: s }); return true; });
  const assign = useAction(async (api) => { await api.qera('POST', `/comms/${encodeURIComponent(i.id)}/assign`, {}); return true; });
  const draft = useAction(async (api, intent: string) => { await api.qera('POST', `/comms/${encodeURIComponent(i.id)}/draft`, { intent }); return true; });
  const [asking, setAsking] = useState(false);
  const [intent, setIntent] = useState('');
  return (
    <article className="inbox-item" id={i.id}>
      <div className="cos-row spread"><b>{i.subject || '(no subject)'}</b><span className="cos-sm muted">{new Date(i.receivedAt).toLocaleString('en-ZA', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
      <span className="cos-sm">{i.fromName || i.fromEmail}{i.fromName ? ` · ${i.fromEmail}` : ''}</span>
      <span className="cos-sm muted">{i.snippet}</span>
      <div className="tags">
        {i.urgent ? <span className="cos-st bad">Urgent</span> : null}
        {i.needsReply ? <span className="cos-st wait">Needs a reply</span> : null}
        {i.followUpOn ? <span className="cos-st">Follow up by {i.followUpOn}</span> : null}
        {i.state === 'assigned' ? <span className="cos-st ok">A task</span> : null}
      </div>
      {i.commitments.length ? <ul className="cos-sm">{i.commitments.map((c: string) => <li key={c}>{c}</li>)}</ul> : null}
      <div className="cos-row wrap">
        <button type="button" className="btn quiet small" onClick={() => setAsking(!asking)}><Ic name="mail" size={16} /> Draft a reply</button>
        {i.state !== 'assigned' ? <button type="button" className="btn quiet small" disabled={assign.pending} onClick={async () => { if (await assign.run()) onDone(); }}>Make it a task</button> : <Link className="cos-link" href="/qera/assignments">In Assignments</Link>}
        <button type="button" className="btn quiet small" disabled={state.pending} onClick={async () => { if (await state.run('done')) onDone(); }}>Handled</button>
      </div>
      {asking ? (
        <form className="cos-row wrap" onSubmit={async (e) => { e.preventDefault(); if (await draft.run(intent)) { setAsking(false); onDone(); } }}>
          <input value={intent} onChange={(e) => setIntent(e.target.value)} maxLength={500} placeholder="What would you like to say? (optional)" style={{ flex: 1, minWidth: 220 }} />
          <button className="btn small" disabled={draft.pending}>{draft.pending ? 'Drafting' : 'Draft it'}</button>
        </form>
      ) : null}
      <ActionError error={state.error ?? assign.error ?? draft.error} />
    </article>
  );
}

function DraftEditor({ d, onDone }: { d: Row; onDone: () => void }) {
  const [subject, setSubject] = useState<string>(d.subject);
  const [body, setBody] = useState<string>(d.body);
  const save = useAction(async (api) => { await api.qera('PATCH', `/comms/drafts/${d.id}`, { subject, body }); return true; });
  const approve = useAction(async (api) => { await api.qera('PATCH', `/comms/drafts/${d.id}`, { subject, body }); await api.qera('POST', `/comms/drafts/${d.id}/approve`, {}); return true; });
  const discard = useAction(async (api) => { await api.qera('PATCH', `/comms/drafts/${d.id}`, { discard: true }); return true; });
  return (
    <div className="inbox-item">
      <span className="cos-sm muted">To {d.to}</span>
      <label className="vh" htmlFor={`s-${d.id}`}>Subject</label><input id={`s-${d.id}`} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} />
      <label className="vh" htmlFor={`b-${d.id}`}>Reply</label><textarea id={`b-${d.id}`} value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} />
      <div className="cos-row wrap">
        <button type="button" className="btn small" disabled={approve.pending} onClick={async () => { if (await approve.run()) onDone(); }}>Approve: save to my Gmail drafts</button>
        <button type="button" className="btn quiet small" disabled={save.pending} onClick={async () => { if (await save.run()) onDone(); }}>Save changes</button>
        <button type="button" className="btn quiet small" disabled={discard.pending} onClick={async () => { if (await discard.run()) onDone(); }}>Discard</button>
      </div>
      <p className="cos-sm muted">QÉRA never sends email. Approving puts this reply in your Gmail drafts, for you to send.</p>
      <ActionError error={approve.error ?? save.error ?? discard.error} />
    </div>
  );
}
