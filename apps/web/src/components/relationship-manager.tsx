'use client';

import { useState } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { BUSINESS_ROLE_LABEL, RELATIONSHIP_MANAGER, RM_NOTICE, RM_TOPIC_LABEL, RM_TOPICS, rmEnquiryInputSchema } from '@quintara/domain';
import type { BusinessUpdate, RmEnquiry, RmTopic } from '@quintara/domain';
import { ActionError, ResourceView } from '@/components/states';
import { useSection } from '@/components/section-copy';

const when = (iso: string) => new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

/** Opportunities published by Quintara, as rows in the Business list. "Pursue this" opens a conversation with the relationship manager about it. */
export function QuintaraUpdates({ onPursue }: { onPursue: (update: BusinessUpdate) => void }) {
  const updates = useResource((api) => api.listBusinessUpdates());
  return (
    <ResourceView resource={updates} isEmpty={(list) => list.length === 0} empty={null}>
      {(list) => <>{list.map((u) => (
        <article className="biz-row" key={u.id} aria-label={u.title}>
          <div>
            <p className="biz-kind">From Quintara{u.sector ? ` · ${u.sector}` : ''}</p>
            <h3>{u.title}</h3>
            <p>{u.summary}</p>
            <small>{u.audience.length ? `For ${u.audience.map((role) => BUSINESS_ROLE_LABEL[role].toLowerCase()).join(', ')}` : 'For all members'}</small>
          </div>
          <div className="actions"><button className="btn quiet small" onClick={() => onPursue(u)}>Pursue this</button></div>
        </article>
      ))}</>}
    </ResourceView>
  );
}

/** The relationship manager, as the mockup's side panel: who he is, a conversation to arrange, and the member's enquiries. */
export function RelationshipManagerPanel({ about, onClear }: { about: BusinessUpdate | null; onClear: () => void }) {
  const enquiries = useResource((api) => api.listRmEnquiries());
  const manager = useSection('relationship');
  const [writing, setWriting] = useState(false);
  const open = writing || Boolean(about);
  return (
    <aside className="panel rm-panel" id="relationship-manager" aria-labelledby="rm-title">
      <div className="rm-who">
        <span className="face tone-4" aria-hidden="true">{RELATIONSHIP_MANAGER.shortName.split(/\s+/).map((w) => w[0]).join('').slice(0, 2)}</span>
        <div><h3 id="rm-title">{RELATIONSHIP_MANAGER.shortName}</h3><p className="small muted">{RELATIONSHIP_MANAGER.role}, {RELATIONSHIP_MANAGER.organisation}</p></div>
      </div>
      <p className="rm-about">{manager.description}</p>
      {open ? null : <button className="btn full" onClick={() => setWriting(true)}>Arrange a conversation</button>}
      {open ? <NewEnquiry key={about?.id ?? 'general'} about={about} onClear={onClear} onCancel={() => { setWriting(false); onClear(); }} onCreated={() => { setWriting(false); onClear(); enquiries.reload(); }} /> : null}
      <ResourceView resource={enquiries}>
        {(list) => list.length ? <div className="rm-enquiries"><p className="kick">Your conversations</p>{list.map((e) => <Enquiry key={e.id} enquiry={e} onChanged={enquiries.reload} />)}</div> : null}
      </ResourceView>
      <p className="small muted rm-notice">{RM_NOTICE}</p>
    </aside>
  );
}

function Enquiry({ enquiry: e, onChanged }: { enquiry: RmEnquiry; onChanged: () => void }) {
  const [open, setOpen] = useState(e.status === 'open');
  const [body, setBody] = useState('');
  const send = useAction((api) => api.sendRmMessage(e.id, body));
  const close = useAction(async (api) => { await api.closeRmEnquiry(e.id); return true; });
  return (
    <div style={{ borderBottom: '1px solid var(--q-line)', padding: '0.8rem 0' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button className="link" aria-expanded={open} onClick={() => setOpen(!open)} style={{ textAlign: 'left' }}><strong style={{ fontWeight: 500 }}>{e.subject}</strong></button>
        <span className="row"><span className="tag">{e.updateTitle ?? RM_TOPIC_LABEL[e.topic]}</span><span className={`tag ${e.status === 'open' ? 'accent' : ''}`}>{e.status === 'open' ? 'Open' : 'Closed'}</span></span>
      </div>
      {open ? (
        <>
          <div className="thread">
            {e.messages.map((m) => <div key={m.id} className={`bubble ${m.from === 'member' ? 'mine' : ''}`}>{m.body}<small>{m.from === 'manager' ? RELATIONSHIP_MANAGER.shortName : 'You'}, {when(m.sentAt)}</small></div>)}
            {e.messages.every((m) => m.from === 'member') ? <p className="muted">{RELATIONSHIP_MANAGER.shortName} will reply here.</p> : null}
          </div>
          {e.status === 'open' ? (
            <form className="composer" onSubmit={async (event) => { event.preventDefault(); if (await send.run()) { setBody(''); onChanged(); } }}>
              <textarea aria-label={`Reply about ${e.subject}`} value={body} maxLength={2000} placeholder="Write a reply" onChange={(event) => setBody(event.target.value)} />
              <button className="btn small" disabled={send.pending || !body.trim()}>Send</button>
              <button type="button" className="btn quiet small" disabled={close.pending} onClick={async () => { if (window.confirm('Close this enquiry?') && (await close.run())) onChanged(); }}>Close</button>
            </form>
          ) : null}
          <ActionError error={send.error ?? close.error} />
        </>
      ) : null}
    </div>
  );
}

function NewEnquiry({ about, onClear, onCancel, onCreated }: { about: BusinessUpdate | null; onClear: () => void; onCancel: () => void; onCreated: () => void }) {
  const [topic, setTopic] = useState<RmTopic>('partnership');
  const [subject, setSubject] = useState(about ? about.title : '');
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const create = useAction((api) => api.createRmEnquiry({ topic: about ? 'opportunity' : topic, subject, message, updateId: about?.id ?? null }));
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = rmEnquiryInputSchema.safeParse({ topic, subject, message });
    if (!parsed.success) { setProblem(parsed.error.issues[0]?.message ?? 'Check your enquiry'); return; }
    setProblem('');
    if (await create.run()) { setSubject(''); setMessage(''); onCreated(); }
  }
  return (
    <form className="stack" style={{ marginTop: '1.2rem' }} onSubmit={submit}>
      <strong style={{ fontWeight: 500 }}>{about ? `Ask about: ${about.title}` : `Write to ${RELATIONSHIP_MANAGER.shortName}`}</strong>
      {about ? <div><button type="button" className="link" onClick={onClear}>Ask about something else instead</button></div> : (
        <label>What it is about
          <select value={topic} onChange={(event) => setTopic(event.target.value as RmTopic)}>{RM_TOPICS.filter((t) => t !== 'opportunity').map((t) => <option key={t} value={t}>{RM_TOPIC_LABEL[t]}</option>)}</select>
        </label>
      )}
      <label>Subject<input value={subject} maxLength={120} onChange={(event) => setSubject(event.target.value)} /></label>
      <label>Your message<textarea value={message} maxLength={2000} onChange={(event) => setMessage(event.target.value)} placeholder="What you would like to understand, or the dealing you would like help with." /></label>
      {problem ? <span className="field-error" role="alert">{problem}</span> : null}
      <ActionError error={create.error} />
      <div className="row"><button className="btn" disabled={create.pending}>{create.pending ? 'Sending' : `Send to ${RELATIONSHIP_MANAGER.shortName}`}</button><button type="button" className="btn quiet" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
