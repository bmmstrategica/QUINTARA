'use client';

/**
 * The Executive Group Chat, under The Club: only for those the Super Administrator adds in the console. The work in
 * conversation (with photographs), and beside it the key performance indicators of each division, kept up to date in
 * the room. To anyone else this page says only that there is nothing here.
 */
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { KPI_STATUS_LABEL } from '@quintara/domain';
import type { ExecKpi, ExecMessage, ExecRoom } from '@quintara/domain';
import { ClubHeader } from '@/components/club-header';
import { Icon } from '@/components/header';
import { mediaUrl } from '@/components/media';
import { ActionError, ResourceView } from '@/components/states';

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayLabel = (iso: string) => { const d = new Date(iso), t = new Date(); const y = new Date(t.getTime() - 86_400_000); return d.toDateString() === t.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); };
const num = (n: number) => new Intl.NumberFormat('en-ZA', { maximumFractionDigits: 2 }).format(n);
const thisQuarter = () => { const d = new Date(); return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`; };

export default function ExecutivePage() {
  const { session, guest, status } = useSession();
  const signedIn = Boolean(session || guest);
  const [tick, setTick] = useState(0);
  // New messages arrive every few seconds while the page is open.
  useEffect(() => { const t = window.setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, 6000); return () => window.clearInterval(t); }, []);
  const room = useResource((api) => (signedIn ? api.call<ExecRoom>('GET', '/v1/executive') : Promise.reject(new Error('signed out'))), [signedIn, tick]);
  const [first, setFirst] = useState<ExecRoom | null>(null);
  useEffect(() => { if (room.status === 'ready') setFirst(room.data); }, [room.status, room.data]);
  if (status === 'ready' && !signedIn) return <Nothing />;
  if (room.status === 'error' && !first) return <Nothing />;
  const data = room.status === 'ready' ? room.data : first;
  return (
    <div className="view">
      <ClubHeader active="executive"><p className="lede">The Executive Group: private to its members.</p></ClubHeader>
      {data ? <Room room={data} reload={() => setTick((n) => n + 1)} /> : <ResourceView resource={room}>{() => null}</ResourceView>}
    </div>
  );
}

function Nothing() {
  return <div className="view"><div className="empty-state" style={{ padding: '4rem 0' }}><h2>There is nothing here.</h2><p className="lede"><Link href="/members">Back to The Club</Link></p></div></div>;
}

function Room({ room, reload }: { room: ExecRoom; reload: () => void }) {
  const [tab, setTab] = useState<'chat' | 'kpis'>('chat');
  return (
    <div className="exec">
      <div className="exec-tabs seg" role="group" aria-label="Show">
        <button type="button" aria-pressed={tab === 'chat'} onClick={() => setTab('chat')}>Conversation</button>
        <button type="button" aria-pressed={tab === 'kpis'} onClick={() => setTab('kpis')}>KPIs by division</button>
      </div>
      <div className="exec-grid" data-tab={tab}>
        <Chat room={room} reload={reload} />
        <Kpis room={room} reload={reload} />
      </div>
    </div>
  );
}

function Chat({ room, reload }: { room: ExecRoom; reload: () => void }) {
  const [body, setBody] = useState(''), [division, setDivision] = useState('');
  const [photo, setPhoto] = useState<{ id: string; preview: string } | null>(null);
  const feed = useRef<HTMLDivElement>(null);
  const upload = useAction(async (api, file: File) => {
    const dataBase64 = await new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => fail(r.error); r.readAsDataURL(file); });
    return api.call<{ id: string }>('POST', '/v1/executive/photos', { contentType: file.type, dataBase64 });
  });
  const send = useAction(async (api) => { await api.call('POST', '/v1/executive/messages', { body, imageId: photo?.id ?? null, division }); return true; });
  const remove = useAction(async (api, id: string) => { await api.call('DELETE', `/v1/executive/messages/${id}`); return true; });
  const last = room.messages.at(-1)?.id;
  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight }); }, [last]);
  const groups = useMemo(() => {
    const out: { day: string; items: ExecMessage[] }[] = [];
    for (const m of room.messages) { const d = dayLabel(m.createdAt); if (out.at(-1)?.day !== d) out.push({ day: d, items: [] }); out.at(-1)!.items.push(m); }
    return out;
  }, [room.messages]);
  return (
    <section className="exec-chat" aria-labelledby="exec-chat-t">
      <div className="exec-chat-h">
        <div><h2 id="exec-chat-t">Executive Group</h2><p className="muted small">{room.members.length} {room.members.length === 1 ? 'member' : 'members'} · {room.members.map((m) => m.name.split(' ')[0]).join(', ')}</p></div>
        <span className="exec-private"><Icon name="lock" size={13} /> Private</span>
      </div>
      <div className="exec-feed" ref={feed} aria-live="polite">
        {groups.length ? groups.map((g) => (
          <div key={g.day}>
            <p className="exec-day"><span>{g.day}</span></p>
            {g.items.map((m) => m.kind === 'system' ? <p key={m.id} className="exec-sys">{m.body}</p> : (
              <div key={m.id} className={`exec-msg${m.mine ? ' mine' : ''}${m.kind === 'kpi' ? ' kpi' : ''}`}>
                {m.mine ? null : <span className="exec-av" aria-hidden="true">{m.author?.initials ?? '·'}</span>}
                <div className="exec-bubble">
                  {m.mine ? null : <b className="exec-who">{m.author?.name ?? 'Former member'}{m.author?.title ? <span> · {m.author.title}</span> : null}</b>}
                  {m.division ? <span className="exec-div">{m.division}</span> : null}
                  {m.kind === 'kpi' ? <p className="exec-kpiline"><Icon name="chart" size={14} /> {m.body}</p> : m.body ? <p>{m.body}</p> : null}
                  {m.imagePath ? <PrivateImage path={m.imagePath} /> : null}
                  <span className="exec-time">{time(m.createdAt)}{m.mine && m.kind === 'message' ? <button type="button" className="exec-del" onClick={async () => { if (window.confirm('Remove this message?') && await remove.run(m.id)) reload(); }}>Remove</button> : null}</span>
                </div>
              </div>
            ))}
          </div>
        )) : <p className="exec-sys">Start the conversation. Only the members of the Executive Group can read it.</p>}
      </div>
      <form className="exec-composer" onSubmit={async (e) => { e.preventDefault(); if (await send.run()) { setBody(''); setPhoto(null); reload(); } }}>
        {photo ? <div className="exec-attach"><img src={photo.preview} alt="" /><button type="button" onClick={() => setPhoto(null)} aria-label="Remove the photograph">×</button></div> : null}
        <div className="exec-row">
          <label className="exec-file" title="Add a photograph"><Icon name="image" size={18} /><span className="vh">Add a photograph</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const up = await upload.run(f); if (up) setPhoto({ id: up.id, preview: URL.createObjectURL(f) }); }} />
          </label>
          <select aria-label="About a division" value={division} onChange={(e) => setDivision(e.target.value)}><option value="">All divisions</option>{room.divisions.map((d) => <option key={d} value={d}>{d}</option>)}</select>
          <textarea rows={1} value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} placeholder="Write to the Executive Group…" aria-label="Message"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          <button className="btn" disabled={send.pending || upload.pending || (!body.trim() && !photo)}>{upload.pending ? 'Adding' : 'Send'}</button>
        </div>
        <ActionError error={send.error ?? upload.error ?? remove.error} />
      </form>
    </section>
  );
}

/** Photographs in the room are read with the signed-in session, never from a public address. */
function PrivateImage({ path }: { path: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null, live = true;
    fetch(mediaUrl(`${path}?w=1080`), { credentials: 'include' }).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b && live) { url = URL.createObjectURL(b); setSrc(url); } }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [path]);
  return src ? <a href={src} target="_blank" rel="noreferrer" className="exec-img"><img src={src} alt="Shared photograph" /></a> : <span className="exec-img wait" aria-hidden="true" />;
}

function Kpis({ room, reload }: { room: ExecRoom; reload: () => void }) {
  const [division, setDivision] = useState<string>('');
  const [adding, setAdding] = useState(false);
  const create = useAction(async (api, b: Record<string, unknown>) => { await api.call('POST', '/v1/executive/kpis', b); return true; });
  const update = useAction(async (api, a: { id: string; body: Record<string, unknown> }) => { await api.call('PATCH', `/v1/executive/kpis/${a.id}`, a.body); return true; });
  const close = useAction(async (api, id: string) => { await api.call('DELETE', `/v1/executive/kpis/${id}`); return true; });
  const shown = room.kpis.filter((k) => !division || k.division === division);
  const byDivision = useMemo(() => { const m = new Map<string, ExecKpi[]>(); for (const k of shown) m.set(k.division, [...(m.get(k.division) ?? []), k]); return [...m.entries()]; }, [shown]);
  const counts = { on_track: room.kpis.filter((k) => k.status === 'on_track').length, at_risk: room.kpis.filter((k) => k.status === 'at_risk').length, off_track: room.kpis.filter((k) => k.status === 'off_track').length };
  return (
    <section className="exec-kpis" aria-labelledby="exec-kpi-t">
      <div className="exec-chat-h">
        <div><h2 id="exec-kpi-t">KPIs by division</h2><p className="muted small"><span className="k-on">{counts.on_track} on track</span> · <span className="k-risk">{counts.at_risk} at risk</span> · <span className="k-off">{counts.off_track} off track</span></p></div>
        <button type="button" className="btn small" onClick={() => setAdding((x) => !x)}>{adding ? 'Close' : 'Add a KPI'}</button>
      </div>
      {adding ? (
        <form className="exec-kpi-form" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const n = (k: string) => (String(f.get(k) ?? '').trim() === '' ? null : Number(f.get(k)));
          if (await create.run({ division: f.get('division'), name: f.get('name'), period: f.get('period'), target: n('target') ?? 0, actual: n('actual'), unit: f.get('unit'), direction: f.get('direction'), ownerId: f.get('owner') || null, note: f.get('note') })) { setAdding(false); reload(); } }}>
          <label>Division<select name="division" defaultValue={division || room.me.division || room.divisions[0]}>{room.divisions.map((d) => <option key={d}>{d}</option>)}</select></label>
          <label>KPI<input name="name" required maxLength={120} placeholder="Revenue, new members, NPS…" /></label>
          <label>Period<input name="period" required defaultValue={thisQuarter()} pattern="[0-9]{4}(-Q[1-4]|-[0-9]{2}|-H[12]|-FY)" title="2027-Q1, 2027-03, 2027-H1 or 2027-FY" /></label>
          <label>Target<input name="target" required inputMode="decimal" /></label>
          <label>Actual so far<input name="actual" inputMode="decimal" /></label>
          <label>Unit<input name="unit" maxLength={20} placeholder="R, %, members" /></label>
          <label>Better when<select name="direction"><option value="higher">Higher</option><option value="lower">Lower</option></select></label>
          <label>Owner<select name="owner"><option value="">No one yet</option>{room.members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</select></label>
          <label className="wide">Note<input name="note" maxLength={500} /></label>
          <button className="btn small" disabled={create.pending}>Add the KPI</button>
          <ActionError error={create.error} />
        </form>
      ) : null}
      <div className="cos-chips exec-divs" role="group" aria-label="Division">
        <button type="button" className={`filter${division ? '' : ' on'}`} onClick={() => setDivision('')}>All</button>
        {[...new Set(room.kpis.map((k) => k.division))].map((d) => <button key={d} type="button" className={`filter${division === d ? ' on' : ''}`} onClick={() => setDivision(d)}>{d}</button>)}
      </div>
      {byDivision.length ? byDivision.map(([d, list]) => (
        <div key={d} className="exec-division">
          <h3>{d}</h3>
          {list.map((k) => (
            <article key={k.id} className={`exec-kpi s-${k.status}`}>
              <div className="exec-kpi-top"><b>{k.name}</b><span className={`exec-badge s-${k.status}`}>{KPI_STATUS_LABEL[k.status]}</span></div>
              <div className="exec-kpi-fig"><span className="big">{k.actual === null ? '—' : num(k.actual)}</span><span className="muted"> / {num(k.target)}{k.unit ? ` ${k.unit}` : ''} · {k.period}</span></div>
              <div className="exec-bar" role="img" aria-label={k.progress === null ? 'No figure yet' : `${k.progress}% of target`}><i style={{ width: `${Math.min(100, k.progress ?? 0)}%` }} /></div>
              <p className="muted small">{k.ownerName ? `Owner: ${k.ownerName} · ` : ''}{k.direction === 'lower' ? 'Lower is better · ' : ''}Updated by {k.updatedBy || 'the group'}{k.note ? ` · ${k.note}` : ''}</p>
              <form className="exec-kpi-upd" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const a = String(f.get('actual') ?? '').trim(), note = String(f.get('note') ?? '').trim();
                if (await update.run({ id: k.id, body: { ...(a !== '' ? { actual: Number(a) } : {}), ...(note ? { note } : {}) } })) { e.currentTarget?.reset(); reload(); } }}>
                <input name="actual" inputMode="decimal" placeholder="New figure" aria-label={`New figure for ${k.name}`} />
                <input name="note" maxLength={500} placeholder="Comment (optional)" aria-label="Comment" />
                <button className="btn quiet small" disabled={update.pending}>Update</button>
                <button type="button" className="exec-del" onClick={async () => { if (window.confirm(`Close the KPI “${k.name}”?`) && await close.run(k.id)) reload(); }}>Close</button>
              </form>
            </article>
          ))}
        </div>
      )) : <p className="muted">No KPIs yet. Add the first for your division; every change is posted in the conversation.</p>}
      <ActionError error={update.error ?? close.error} />
    </section>
  );
}
