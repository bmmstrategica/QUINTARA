'use client';

/** A QÉRA draft, edited and approved by a person; guest messages and reminders are sent only after approval. */
import { useState } from 'react';
import { useAdmin, useRun } from '@/lib/admin';
import { Status } from '@/lib/ops';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function DraftEditor({ draft, onChange }: { draft: Row; onChange: (d: Row | null) => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [title, setTitle] = useState<string>(draft.title);
  const [body, setBody] = useState<string>(draft.body);
  const sendable = draft.kind === 'guest_message' || draft.kind === 'reminder';
  return (
    <div className="ops-brief" style={{ display: 'grid', gap: 10 }}>
      <p className="row"><span className="ops-kick">QÉRA draft</span><Status value={draft.status} />{draft.audienceCount ? <span className="tag plain">{draft.audienceCount} confirmed guest(s)</span> : null}</p>
      <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" />
      <textarea rows={10} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Draft" />
      <div className="row">
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => void run(async () => { await api.call('PATCH', `/ops/qera/drafts/${draft.id}`, { action: 'edit', title, body }); onChange({ ...draft, title, body, status: 'draft' }); })}>Save edits</button>
        {draft.status === 'draft' ? <button type="button" className="btn sm" disabled={pending} onClick={() => void run(async () => { await api.call('PATCH', `/ops/qera/drafts/${draft.id}`, { action: 'edit', title, body }); await api.call('PATCH', `/ops/qera/drafts/${draft.id}`, { action: 'approve' }); onChange({ ...draft, title, body, status: 'approved' }); })}>Approve</button> : null}
        {draft.status === 'approved' && sendable ? <button type="button" className="btn gold sm" disabled={pending} onClick={() => void run(async () => { const r = await api.call<{ sent: number }>('PATCH', `/ops/qera/drafts/${draft.id}`, { action: 'send' }); onChange({ ...draft, status: 'sent', audienceCount: r.sent }); })}>Send to guests</button> : null}
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => void run(async () => { await api.call('PATCH', `/ops/qera/drafts/${draft.id}`, { action: 'discard' }); onChange(null); })}>Discard</button>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}
