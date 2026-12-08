'use client';

/**
 * The Resolve desk: members' and visitors' real-world problems, in order of urgency. Staff add the quotes providers
 * give, confirm the time once the provider confirms, and close each request. Every step is shown to the member as it is.
 */
import { useState } from 'react';
import { CASE_STATUS_LABEL, formatMoney, SCENARIO_COPY } from '@quintara/domain';
import type { ResolveCase } from '@quintara/domain';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

const TAG: Record<string, string> = { quotes_ready: 'warn', approved: 'gold', scheduled: 'ok', in_progress: 'ok', completed: 'ok', cancelled: 'bad', escalated: 'warn' };

function Desk({ c, reload }: { c: ResolveCase; reload: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const act = (body: Record<string, unknown>) => run(() => api.call('POST', `/resolve/${c.id}`, body), reload);
  const closed = c.status === 'completed' || c.status === 'cancelled';
  return (
    <section className="card">
      <div className="card-h"><h3>{c.title}</h3><span className={`tag ${TAG[c.status] ?? 'plain'}`}>{CASE_STATUS_LABEL[c.status]}</span>{c.urgency !== 'routine' ? <span className={`tag ${c.urgency === 'urgent' ? 'bad' : 'warn'}`}>{c.urgency}</span> : null}</div>
      <p className="muted small">{SCENARIO_COPY[c.scenario].title}{c.area ? ` · ${c.area}` : ''} · {c.member?.name || c.member?.email} · {new Date(c.createdAt).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
      {c.details ? <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{c.details}</p> : null}
      {c.matches.length ? <p className="small">Verified matches: {c.matches.map((m) => m.name).join(', ')}</p> : null}
      {c.quotes.length ? <ul className="small">{c.quotes.map((q) => <li key={q.id}>{q.providerName}: {q.amountMinor !== null ? formatMoney(q.amountMinor, q.currency) : 'on inspection'}{q.available ? `, ${q.available}` : ''} <span className="tag plain">{q.status}</span></li>)}</ul> : null}
      {!closed ? <>
        <form className="form" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); const pid = String(f.get('pid') ?? ''); const amount = String(f.get('amount') ?? '');
          void act({ action: 'quote', providerId: pid || null, providerName: String(f.get('pname') ?? ''), amountMinor: amount ? Math.round(Number(amount) * 100) : null, available: f.get('available'), notes: f.get('notes') }).then(() => form.reset()); }}>
          <label>Provider<select name="pid" defaultValue=""><option value="">Other (name below)</option>{c.matches.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <label>Or name<input name="pname" maxLength={160} /></label>
          <label>Quote (R)<input name="amount" inputMode="decimal" /></label>
          <label>Available<input name="available" maxLength={160} placeholder="Today from 15:00" /></label>
          <label style={{ gridColumn: '1 / -1' }}>Notes for the member<input name="notes" maxLength={1000} /></label>
          <div className="row"><button className="btn sm" disabled={pending}>Add quote for approval</button></div>
        </form>
        <form className="row" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void act({ action: 'schedule', scheduledFor: new Date(String(f.get('at'))).toISOString(), note: f.get('note') }); }}>
          <label>Confirmed with the provider for<input name="at" type="datetime-local" required /></label>
          <input name="note" placeholder="Note" maxLength={300} />
          <button className="btn ghost sm" disabled={pending}>Confirm time</button>
        </form>
        <div className="row">
          <button className="btn ghost sm" disabled={pending} onClick={() => void act({ action: 'status', status: 'in_progress' })}>In progress</button>
          <button className="btn ghost sm" disabled={pending} onClick={() => { const note = window.prompt('What was done? (the member is told)'); if (note !== null) void act({ action: 'status', status: 'completed', note }); }}>Mark completed</button>
          <button className="btn ghost sm" disabled={pending} onClick={() => { const note = window.prompt('Why is it being closed? (the member is told)'); if (note) void act({ action: 'status', status: 'cancelled', note }); }}>Close</button>
          <button className="btn ghost sm" disabled={pending} onClick={() => { const note = window.prompt('Message to the member'); if (note) void act({ action: 'note', note }); }}>Message</button>
        </div>
      </> : null}
      <details><summary className="small">History</summary><ul className="small muted">{c.events.map((e) => <li key={e.id}>{new Date(e.createdAt).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {e.actor}: {e.note}</li>)}</ul></details>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </section>
  );
}

export default function ResolveDeskPage() {
  const [state, setState] = useState<'open' | 'closed'>('open');
  const list = useLoad((a) => a.call<ResolveCase[]>('GET', `/resolve?state=${state}`), [state]);
  return (
    <>
      <div className="ph"><div><p className="kick">Intelligence</p><h1>Resolve desk</h1><p className="lede">Repairs, disruptions, lost documents and arrangements from QÉRA Resolve and QÉRA Command, most urgent first. Nothing is shown to the member as confirmed until you confirm it with the provider.</p></div>
        <div className="row"><button className={`btn sm ${state === 'open' ? '' : 'ghost'}`} onClick={() => setState('open')}>Open</button><button className={`btn sm ${state === 'closed' ? '' : 'ghost'}`} onClick={() => setState('closed')}>Closed</button></div>
      </div>
      <Loaded state={list}>{(rows) => rows.length ? <div className="two">{rows.map((c) => <Desk key={c.id} c={c} reload={list.reload} />)}</div> : <section className="card"><div className="card-h"><span className="mark"><Icon name="check" /></span><h3>Nothing waiting</h3></div></section>}</Loaded>
    </>
  );
}
