'use client';

/** Partnership Network in the console: access, the header and tabs, and the application and organisation panels. */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { PN_COMMERCIAL_KINDS, PN_COMMERCIAL_LABEL, PN_DOCUMENT_LABEL, PN_STAGE_LABEL, staffCan, staffCanAny } from '@quintara/domain';
import type { PnStage } from '@quintara/domain';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import type { IconName } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { cents, Empty, formObject, label, rands } from '@/lib/ops';

export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function usePnAccess() {
  const { session } = useAdmin();
  return useMemo(() => ({
    view: staffCanAny(session.roles, ['admin.partnerships.view', 'admin.partnerships.manage', 'admin.partnerships.approve']),
    manage: staffCan(session.roles, 'admin.partnerships.manage'),
    approve: staffCan(session.roles, 'admin.partnerships.approve'),
    finance: staffCan(session.roles, 'admin.finance.post'),
    userId: session.userId,
  }), [session.roles, session.userId]);
}

const TABS: [string, string, IconName][] = [['/partnerships', 'Dashboard', 'chart'], ['/partnerships/pipeline', 'Pipeline', 'brief'], ['/partnerships/partners', 'Partner database', 'building'], ['/partnerships/settings', 'Categories and assessment', 'key']];
export function PnHeader({ title, lede, actions }: { title: string; lede: string; actions?: ReactNode }) {
  const pathname = usePathname();
  return (
    <>
      <div className="fin-head">
        <div><p className="kick">Quintara Partnership Network</p><h1>{title}</h1><p className="lede">{lede}</p></div>
        {actions ? <div className="row">{actions}</div> : null}
      </div>
      <nav className="fin-tabs" aria-label="Partnership Network">
        {TABS.map(([href, text, icon]) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}><Icon name={icon} />{text}</Link>)}
      </nav>
    </>
  );
}

export const STAGE_ORDER: PnStage[] = ['submitted', 'under_review', 'due_diligence', 'discovery_meeting', 'negotiation', 'management_approval', 'contracting', 'active', 'renewal', 'closed', 'rejected', 'withdrawn'];
// Mirrors the API: where an application may move next (rejection is separate; approval is management's decision).
const NEXT: Record<string, PnStage[]> = {
  submitted: ['under_review'], under_review: ['due_diligence', 'discovery_meeting'], due_diligence: ['discovery_meeting', 'negotiation', 'under_review'],
  discovery_meeting: ['negotiation', 'due_diligence'], negotiation: ['management_approval', 'discovery_meeting'], management_approval: ['negotiation'],
  contracting: ['active', 'negotiation'], active: ['renewal', 'closed'], renewal: ['active', 'closed'], closed: [], rejected: ['under_review'], withdrawn: [],
};
export const stageTone = (s: string) => (['active', 'renewal', 'contracting'].includes(s) ? 'ok' : ['rejected', 'withdrawn', 'closed'].includes(s) ? 'bad' : s === 'management_approval' ? 'gold' : '');
export function Score({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return <span className="tag plain">No score</span>;
  return <span className={`pn-score ${value >= 75 ? 'hi' : value >= 55 ? 'mid' : 'lo'}`} title="QÉRA’s indicative alignment score">{value}</span>;
}

/* ======================= The application panel ======================= */

export function ApplicationDrawer({ id, onClose, onChanged, openOrg }: { id: string; onClose: () => void; onChanged: () => void; openOrg?: (orgId: string) => void }) {
  const { api } = useAdmin();
  const access = usePnAccess();
  const d = useLoad((a) => a.call<Row>('GET', `/partnerships/applications/${id}`), [id]);
  const managers = useLoad((a) => a.call<Row[]>('GET', '/partnerships/managers').catch(() => []), []);
  const { run, pending, error } = useRun();
  const [tab, setTab] = useState<'summary' | 'qera' | 'dd' | 'comms' | 'meetings' | 'docs' | 'history'>('summary');
  const [note, setNote] = useState('');
  const done = () => { d.reload(); onChanged(); };
  const move = (to: string) => run(() => api.call('POST', `/partnerships/applications/${id}/stage`, { to, note }), () => { setNote(''); done(); });
  const a = d.data?.application;
  return (
    <Drawer kicker={a ? `${a.number} · ${PN_STAGE_LABEL[a.stage as PnStage]}` : 'Application'} title={a ? `${a.orgName}: ${a.title}` : 'Application'} wide onClose={onClose}
      footer={a ? <>
        {access.manage && NEXT[a.stage]?.length ? <>
          <input className="small" placeholder="Note for the record (optional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ minWidth: 200, flex: 1 }} aria-label="Note" />
          {NEXT[a.stage]!.map((s) => <button key={s} type="button" className={`btn sm${s === NEXT[a.stage]![0] ? '' : ' ghost'}`} disabled={pending} onClick={() => void move(s)}>{s === 'active' ? 'Activate the partnership' : `To ${PN_STAGE_LABEL[s].toLowerCase()}`}</button>)}
        </> : null}
        {access.manage && !['active', 'renewal', 'closed', 'rejected', 'withdrawn', 'management_approval'].includes(a.stage) ? <button type="button" className="btn ghost sm" disabled={pending || !note.trim()} title={note.trim() ? '' : 'Write the reason in the note first'} onClick={() => void move('rejected')}>Not progress</button> : null}
        {a.stage === 'management_approval' && access.approve ? <>
          <input className="small" placeholder="Decision note" value={note} onChange={(e) => setNote(e.target.value)} style={{ minWidth: 180, flex: 1 }} aria-label="Decision note" />
          <button type="button" className="btn ghost sm" disabled={pending || !note.trim()} onClick={() => void run(() => api.call('POST', `/partnerships/applications/${id}/decision`, { decision: 'declined', note }), done)}>Decline</button>
          <button type="button" className="btn gold sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/partnerships/applications/${id}/decision`, { decision: 'approved', note }), done)}>Approve the partnership</button>
        </> : null}
        <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Close</button>
      </> : null}>
      <Loaded state={d}>{(r) => {
        const app = r.application as Row; const org = r.organisation as Row; const q = app.qeraAssessment as Row | null;
        return (
          <div style={{ display: 'grid', gap: 16 }}>
            {error ? <p className="error" role="alert">{error}</p> : null}
            <div className="pn-strip">
              <Score value={app.qeraScore} />
              <span className={`tag ${stageTone(app.stage)}`}>{PN_STAGE_LABEL[app.stage as PnStage]}</span>
              {app.decision ? <span className={`tag ${app.decision === 'approved' ? 'ok' : 'bad'}`}>Management {app.decision}</span> : null}
              {app.infoRequested ? <span className="tag gold">Information requested</span> : null}
              <span className="muted small">Estimated {rands(app.estimatedValueMinor)} · {app.probability}% · {app.managerName || 'No relationship manager'}</span>
              {openOrg ? <button type="button" className="btn ghost sm" onClick={() => openOrg(org.id)}><Icon name="building" />Organisation, terms and money</button> : null}
            </div>
            <nav className="seg" aria-label="Application">{([['summary', 'Summary'], ['qera', 'QÉRA assessment'], ['dd', 'Due diligence'], ['comms', 'Communication'], ['meetings', 'Meetings'], ['docs', `Documents (${r.documents.length})`], ['history', 'History']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>)}</nav>

            {tab === 'summary' ? <>
              {access.manage ? (
                <form className="f3" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void run(() => api.call('PATCH', `/partnerships/applications/${id}`, { managerId: f.managerId || null, estimatedValueMinor: cents(f.value) ?? 0, probability: Number(f.probability || 0) }), done); }}>
                  <label>Relationship manager<select name="managerId" defaultValue={app.managerId ?? ''}><option value="">Unassigned</option>{(managers.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
                  <label>Estimated value (R)<input name="value" inputMode="decimal" defaultValue={app.estimatedValueMinor ? app.estimatedValueMinor / 100 : ''} /></label>
                  <label>Probability (%)<input name="probability" type="number" min={0} max={100} defaultValue={app.probability} /></label>
                  <button className="btn sm" disabled={pending}>Save</button>
                </form>
              ) : null}
              <dl className="pn-dl">
                <div><dt>Organisation</dt><dd>{org.name} · {[org.industry, org.city, org.country].filter(Boolean).join(' · ')}<br /><small className="muted">{org.registrationNo ? `Reg. ${org.registrationNo}` : 'No registration given'}{org.website ? ` · ${org.website}` : ''}{org.markets.length ? ` · Markets: ${org.markets.join(', ')}` : ''}</small></dd></div>
                <div><dt>Representative</dt><dd>{org.repName}{org.repTitle ? `, ${org.repTitle}` : ''} · {org.repEmail}{org.repPhone ? ` · ${org.repPhone}` : ''}</dd></div>
                <div><dt>Categories</dt><dd>{(app.categories as string[]).map((c) => r.categories[c] ?? c).join(', ')}</dd></div>
                {[['Why Quintara', app.reasons], ['Proposed collaboration', app.proposal], ['Value for members', app.valueForMembers], ['Expectations', app.expectations], ['Commercial structure', app.commercialStructure], ['Expected outcomes and KPIs', app.outcomes]].map(([t, v]) => v ? <div key={t}><dt>{t}</dt><dd className="pre">{v}</dd></div> : null)}
                <div><dt>Budget and timing</dt><dd>{app.budgetMinor ? rands(app.budgetMinor) : 'No budget given'}{app.startOn ? ` · from ${app.startOn}` : ''}</dd></div>
              </dl>
              {r.otherApplications.length ? <p className="muted small">Other proposals from {org.name}: {(r.otherApplications as Row[]).map((o) => `${o.number} (${PN_STAGE_LABEL[o.stage as PnStage]})`).join(', ')}</p> : null}
            </> : null}

            {tab === 'qera' ? <QeraPanel id={id} q={q} onDone={done} /> : null}

            {tab === 'dd' ? (
              <div className="rows">
                {(r.checklist as string[]).map((item) => { const x = app.dueDiligence[item]; return (
                  <form key={item} className="row pn-dd" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void run(() => api.call('POST', `/partnerships/applications/${id}/due-diligence`, { item, done: !x?.done, note: f.note }), d.reload); }}>
                    <span className={`tag ${x?.done ? 'ok' : 'plain'}`}>{x?.done ? 'Done' : 'Open'}</span>
                    <span style={{ flex: 1 }}>{item}{x?.note ? <small className="muted"> · {x.note}</small> : null}</span>
                    {access.manage ? <><input name="note" className="small" placeholder="Note" defaultValue={x?.note ?? ''} aria-label={`Note: ${item}`} /><button className="btn ghost sm" disabled={pending}>{x?.done ? 'Reopen' : 'Mark done'}</button></> : null}
                  </form>
                ); })}
                <p className="muted small">Management approval opens only when every item is done.</p>
              </div>
            ) : null}

            {tab === 'comms' ? <>
              {access.manage ? (
                <form className="stack-s" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = formObject(form); void run(() => api.call('POST', `/partnerships/applications/${id}/messages`, { kind: f.kind, body: f.body }), () => { form.reset(); d.reload(); }); }}>
                  <div className="row"><select name="kind" className="small" defaultValue="message"><option value="message">Message to the partner</option><option value="info_request">Request for information</option><option value="note">Internal note</option><option value="call">Record a call</option><option value="email">Record an email</option></select></div>
                  <textarea name="body" required rows={3} placeholder="Internal notes, calls and emails are never shown to the partner." />
                  <div className="row"><button className="btn sm" disabled={pending}>Add</button></div>
                </form>
              ) : null}
              <div className="pn-thread">{(r.messages as Row[]).length ? (r.messages as Row[]).slice().reverse().map((m) => <div key={m.id} className={m.internal ? 'internal' : m.fromPartner ? 'theirs' : 'ours'}><p className="pre">{m.body}</p><small className="muted">{m.internal ? `${label(m.kind)} · internal` : m.fromPartner ? 'From the partner' : label(m.kind)} · {m.author} · {new Date(m.at).toLocaleString('en-ZA')}</small></div>) : <Empty>No communication yet.</Empty>}</div>
            </> : null}

            {tab === 'meetings' ? <>
              {access.manage ? (
                <form className="f3" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = formObject(form); void run(() => api.call('POST', '/partnerships/meetings', { applicationId: id, title: f.title, startsAt: new Date(f.startsAt ?? '').toISOString(), minutes: Number(f.minutes || 60), location: f.location }), () => { form.reset(); d.reload(); }); }}>
                  <label>Meeting<input name="title" required defaultValue="Discovery meeting" /></label>
                  <label>When<input name="startsAt" type="datetime-local" required /></label>
                  <label>Minutes<input name="minutes" type="number" min={15} max={600} defaultValue={60} /></label>
                  <label>Where<input name="location" placeholder="Quintara House, or a video link" /></label>
                  <button className="btn sm" disabled={pending}>Propose to the partner</button>
                </form>
              ) : null}
              {(r.meetings as Row[]).length ? (r.meetings as Row[]).map((m) => (
                <form key={m.id} className="ops-brief" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void run(() => api.call('PATCH', `/partnerships/meetings/${m.id}`, { notes: f.notes, status: f.status }), d.reload); }}>
                  <p className="row"><b style={{ flex: 1 }}>{m.title}</b><small className="muted">{new Date(m.startsAt).toLocaleString('en-ZA')} · {m.location || '—'}</small><span className="tag plain">{label(m.status)}</span></p>
                  {access.manage ? <div className="row"><select name="status" className="small" defaultValue={m.status}>{['proposed', 'confirmed', 'held', 'cancelled'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select><input name="notes" className="small" style={{ flex: 1 }} placeholder="Minutes (internal)" defaultValue={m.notes} /><button className="btn ghost sm" disabled={pending}>Save</button></div> : m.notes ? <p className="pre small">{m.notes}</p> : null}
                </form>
              )) : <Empty>No meetings yet.</Empty>}
            </> : null}

            {tab === 'docs' ? <>
              <div className="rows">{(r.documents as Row[]).length ? (r.documents as Row[]).map((x) => <a key={x.id} href={api.url(`/partnerships/documents/${x.id}`)}><Icon name="download" /><span>{x.title}<small className="muted"> · {PN_DOCUMENT_LABEL[x.kind as keyof typeof PN_DOCUMENT_LABEL] ?? x.kind} · {x.fileName} · {Math.max(1, Math.round(x.sizeBytes / 1024))} KB{x.internal ? ' · internal' : ''}</small></span></a>) : <Empty>No documents.</Empty>}</div>
              {access.manage ? <UploadInternal id={id} onDone={d.reload} /> : null}
            </> : null}

            {tab === 'history' ? <div className="rows">{(r.history as Row[]).map((h, i) => <div key={i} className="row"><span className={`tag ${stageTone(h.to)}`}>{h.toLabel}</span><span style={{ flex: 1 }}>{h.note || '—'}<small className="muted"> · {h.by} · {new Date(h.at).toLocaleString('en-ZA')}</small></span></div>)}</div> : null}
          </div>
        );
      }}</Loaded>
    </Drawer>
  );
}

function QeraPanel({ id, q, onDone }: { id: string; q: Row | null; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const again = (brief: boolean) => run(() => api.call('POST', `/partnerships/applications/${id}/assess`, { brief }), onDone);
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="row">
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => void again(false)}><Icon name="refresh" />Re-assess</button>
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => void again(true)}><Icon name="spark" />QÉRA: write the executive brief</button>
        {error ? <span className="error">{error}</span> : null}
      </div>
      {!q ? <Empty>Not yet assessed.</Empty> : <>
        <div className="pn-qhead"><Score value={q.score} /><div><b>Indicative alignment: {q.score}/100 ({q.band})</b><p className="muted small">{q.disclaimer}</p></div></div>
        <p>{q.summary}</p>
        <div className="pn-criteria">{(q.criteria as Row[]).map((c) => (
          <div key={c.key}>
            <p className="row"><b style={{ flex: 1 }}>{c.label}</b><small className="muted">weight {c.weight}% · {c.score}/10 · {c.points} points</small></p>
            <div className="pn-bar"><span style={{ width: `${c.score * 10}%` }} /></div>
            <ul className="small muted">{(c.evidence as string[]).map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        ))}</div>
        <div className="grid g3">
          <section className="ops-brief"><p className="ops-kick">Opportunities</p>{q.opportunities.length ? <ul>{(q.opportunities as string[]).map((x) => <li key={x}>{x}</li>)}</ul> : <small className="muted">None identified.</small>}</section>
          <section className="ops-brief"><p className="ops-kick">Missing information</p>{q.missing.length ? <ul>{(q.missing as string[]).map((x) => <li key={x}>{x}</li>)}</ul> : <small className="muted">Complete.</small>}</section>
          <section className="ops-brief"><p className="ops-kick">Risks</p>{q.risks.length ? <ul>{(q.risks as string[]).map((x) => <li key={x}>{x}</li>)}</ul> : <small className="muted">None evident.</small>}</section>
        </div>
        <section className="ops-brief"><p className="ops-kick">Recommended next steps</p><ul>{(q.nextSteps as string[]).map((x) => <li key={x}>{x}</li>)}</ul></section>
        <section className="ops-brief"><p className="ops-kick">Executive brief · QÉRA · review before sharing</p><pre className="ops-draft">{q.brief}</pre></section>
      </>}
    </div>
  );
}

function UploadInternal({ id, onDone }: { id: string; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  return (
    <form className="row" onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget; const f = formObject(form); const file = (form.elements.namedItem('file') as HTMLInputElement).files?.[0];
      if (!file) return;
      void run(async () => {
        const buf = new Uint8Array(await file.arrayBuffer()); let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        await api.call('POST', `/partnerships/applications/${id}/documents`, { kind: f.kind, title: f.title || file.name, fileName: file.name, mime: file.type || 'application/pdf', data: btoa(bin), internal: f.internal === 'on' });
      }, () => { form.reset(); onDone(); });
    }}>
      <select name="kind" className="small" defaultValue="agreement">{Object.entries(PN_DOCUMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <input name="title" className="small" placeholder="Title" />
      <input name="file" type="file" required />
      <label className="check"><input type="checkbox" name="internal" defaultChecked />Internal</label>
      <button className="btn ghost sm" disabled={pending}>Upload</button>
      {error ? <span className="error">{error}</span> : null}
    </form>
  );
}

/* ======================= The organisation panel: terms, agreements and money ======================= */

export function OrganisationDrawer({ org, onClose, onChanged, openApp }: { org: Row; onClose: () => void; onChanged: () => void; openApp: (id: string) => void }) {
  const { api } = useAdmin();
  const access = usePnAccess();
  const detail = useLoad((a) => a.call<Row>('GET', `/partnerships/organisations/${org.id}`), [org.id]);
  const managers = useLoad((a) => a.call<Row[]>('GET', '/partnerships/managers').catch(() => []), []);
  const { run, pending, error } = useRun();
  const done = () => { detail.reload(); onChanged(); };
  const mine = (detail.data?.applications ?? []) as Row[];
  const first = mine.find((x) => x.stage !== 'draft');
  return (
    <Drawer kicker={`Partner · ${label(org.status)}`} title={org.name} wide onClose={onClose} footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Close</button></>}>
      <div style={{ display: 'grid', gap: 18 }}>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <p className="muted">{[org.industry, org.city, org.country].filter(Boolean).join(' · ')}{org.website ? ` · ${org.website}` : ''} · {org.repName} ({org.repEmail})</p>
        {access.manage ? (
          <form className="f3" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void run(() => api.call('PATCH', `/partnerships/organisations/${org.id}`, { managerId: f.managerId || null, tier: f.tier, ...(f.status !== org.status ? { status: f.status } : {}) }), onChanged); }}>
            <label>Relationship manager<select name="managerId" defaultValue={org.managerId ?? ''}><option value="">Unassigned</option>{(managers.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            <label>Tier<select name="tier" defaultValue={org.tier}>{['standard', 'preferred', 'strategic'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</select></label>
            <label>Status<select name="status" defaultValue={org.status}>{['registered', 'approved', 'suspended', 'closed'].map((t) => <option key={t} value={t} disabled={t === 'approved' && org.status !== 'approved'}>{label(t)}</option>)}</select></label>
            <button className="btn sm" disabled={pending}>Save</button>
          </form>
        ) : null}
        <section><h3>Proposals</h3><div className="rows">{mine.map((x) => <a key={x.id} href="#" onClick={(e) => { e.preventDefault(); openApp(x.id); }}><Score value={x.qeraScore} /><span>{x.number} · {x.title}<small className="muted"> · {PN_STAGE_LABEL[x.stage as PnStage]}</small></span></a>)}{!mine.length ? <Empty>No proposals.</Empty> : null}</div></section>
        {org.partnerId ? <p className="muted small">Linked partner record: offers, campaigns and bookings are managed under <Link href="/partners">Partners</Link> and <Link href="/partners/intelligence">QÉRA for partners</Link>.</p> : null}
        <Loaded state={detail}>{(r) => <>
          <section>
            <div className="card-h"><h3>Commercial arrangements</h3></div>
            <div className="tblw"><table><thead><tr><th>Arrangement</th><th>Rate or amount</th><th>Frequency</th><th>Settlement</th><th>Status</th></tr></thead>
              <tbody>{(r.terms as Row[]).map((t) => <tr key={t.id}><td>{t.label}{t.notes ? <small className="muted"> · {t.notes}</small> : null}</td><td>{t.ratePct !== null ? `${t.ratePct}%` : rands(t.amountMinor)}</td><td>{label(t.frequency)}</td><td>{label(t.settlement)}</td><td>{t.active ? 'Active' : 'Inactive'}</td></tr>)}{!(r.terms as Row[]).length ? <tr><td colSpan={5} className="muted">None yet.</td></tr> : null}</tbody></table></div>
            {access.manage ? (
              <form className="f3" style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = formObject(form); void run(() => api.call('POST', `/partnerships/organisations/${org.id}/terms`, { applicationId: f.applicationId || null, kind: f.kind, ratePct: f.rate ? Number(f.rate) : null, amountMinor: cents(f.amount) ?? null, frequency: f.frequency, settlement: f.settlement, notes: f.notes }), () => { form.reset(); done(); }); }}>
                <label>Arrangement<select name="kind">{PN_COMMERCIAL_KINDS.map((k) => <option key={k} value={k}>{PN_COMMERCIAL_LABEL[k]}</option>)}</select></label>
                <label>Rate (%)<input name="rate" type="number" step="0.01" min={0} max={100} /></label>
                <label>Or amount (R)<input name="amount" inputMode="decimal" /></label>
                <label>Frequency<select name="frequency">{['once', 'per_booking', 'monthly', 'quarterly', 'annually'].map((k) => <option key={k} value={k}>{label(k)}</option>)}</select></label>
                <label>Settlement<select name="settlement">{['invoice', 'paystack', 'net_off', 'eft'].map((k) => <option key={k} value={k}>{k === 'paystack' ? 'Quintara Payments (Paystack)' : label(k)}</option>)}</select></label>
                <label>For proposal<select name="applicationId" defaultValue={first?.id ?? ''}><option value="">General</option>{mine.map((x) => <option key={x.id} value={x.id}>{x.number}</option>)}</select></label>
                <label style={{ gridColumn: '1 / -1' }}>Notes<input name="notes" /></label>
                <button className="btn sm" disabled={pending}>Add arrangement</button>
              </form>
            ) : null}
          </section>
          <section>
            <div className="card-h"><h3>Agreements</h3><span className="tag plain">Signed only after management approval</span></div>
            <div className="rows">{(r.agreements as Row[]).map((g) => <div key={g.id} className="row"><span className={`tag ${['signed', 'active'].includes(g.status) ? 'ok' : 'plain'}`}>{label(g.status)}</span><span style={{ flex: 1 }}>{g.title}<small className="muted"> · {g.startsOn ?? '—'} to {g.endsOn ?? 'open'} · {rands(g.contractedValueMinor)}{g.contractNumber ? ` · Legal ${g.contractNumber}` : ''}</small></span>{access.manage ? <AgreementStatus orgId={org.id} g={g} onDone={done} /> : null}</div>)}{!(r.agreements as Row[]).length ? <Empty>No agreements yet.</Empty> : null}</div>
            {access.manage ? (
              <form className="f3" style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = formObject(form); void run(() => api.call('POST', `/partnerships/organisations/${org.id}/agreements`, { applicationId: f.applicationId || null, title: f.title, startsOn: f.startsOn || null, endsOn: f.endsOn || null, contractedValueMinor: cents(f.value) ?? 0, renewalNoticeDays: Number(f.notice || 60), autoRenew: f.autoRenew === 'on', status: f.status, contractId: f.contractId || null }), () => { form.reset(); done(); }); }}>
                <label>Title<input name="title" required defaultValue="Partnership agreement" /></label>
                <label>For proposal<select name="applicationId" defaultValue={first?.id ?? ''}><option value="">General</option>{mine.map((x) => <option key={x.id} value={x.id}>{x.number}</option>)}</select></label>
                <label>Status<select name="status" defaultValue="draft">{['draft', 'sent', 'signed'].map((k) => <option key={k} value={k}>{label(k)}</option>)}</select></label>
                <label>Starts<input name="startsOn" type="date" /></label>
                <label>Ends<input name="endsOn" type="date" /></label>
                <label>Contracted value (R)<input name="value" inputMode="decimal" /></label>
                <label>Renewal notice (days)<input name="notice" type="number" min={0} max={365} defaultValue={60} /></label>
                <label>Legal contract ID (optional)<input name="contractId" placeholder="From Legal Affairs" /></label>
                <label className="check"><input type="checkbox" name="autoRenew" />Renews automatically</label>
                <button className="btn sm" disabled={pending}>Add agreement</button>
              </form>
            ) : null}
          </section>
          <section>
            <div className="card-h"><h3>Revenue, invoices and settlements</h3><span className="tag plain">Recorded by Finance</span></div>
            <div className="tblw"><table><thead><tr><th>Date</th><th>Description</th><th>Status</th><th className="num">Amount</th></tr></thead>
              <tbody>{(r.revenue as Row[]).map((v) => <tr key={v.id}><td>{v.onDate}</td><td>{v.description}<small className="muted"> · {PN_COMMERCIAL_LABEL[v.kind as keyof typeof PN_COMMERCIAL_LABEL] ?? v.kind}{v.reference ? ` · ${v.reference}` : ''}{v.comRevenueId ? ' · in the Commercial ledger' : ''}</small></td><td>{v.direction === 'out' ? 'Settled to partner' : label(v.status)}</td><td className="num">{v.direction === 'out' ? '−' : ''}{rands(v.amountMinor)}</td></tr>)}{!(r.revenue as Row[]).length ? <tr><td colSpan={4} className="muted">Nothing recorded.</td></tr> : null}</tbody></table></div>
            {access.finance ? (
              <form className="f3" style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = formObject(form); void run(() => api.call('POST', `/partnerships/organisations/${org.id}/money`, { applicationId: f.applicationId || null, status: f.status, kind: f.kind, description: f.description, amountMinor: cents(f.amount) ?? 0, onDate: f.onDate, direction: f.status === 'settled' ? 'out' : 'in', finInvoiceId: f.invoice || null, reference: f.reference }), () => { form.reset(); done(); }); }}>
                <label>What<select name="status">{[['received', 'Revenue received'], ['invoiced', 'Invoice raised'], ['settled', 'Settlement paid to the partner']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label>Arrangement<select name="kind">{PN_COMMERCIAL_KINDS.map((k) => <option key={k} value={k}>{PN_COMMERCIAL_LABEL[k]}</option>)}</select></label>
                <label>For proposal<select name="applicationId" defaultValue={first?.id ?? ''}><option value="">General</option>{mine.map((x) => <option key={x.id} value={x.id}>{x.number}</option>)}</select></label>
                <label>Date<input name="onDate" type="date" required /></label>
                <label>Amount (R)<input name="amount" inputMode="decimal" required /></label>
                <label>Reference<input name="reference" placeholder="Bank or Paystack reference" /></label>
                <label style={{ gridColumn: 'span 2' }}>Description<input name="description" required /></label>
                <label>Finance invoice ID (optional)<input name="invoice" /></label>
                <button className="btn sm" disabled={pending}>Record</button>
              </form>
            ) : <p className="muted small">Finance records money received; it is entered once, in the Commercial ledger, with any commission.</p>}
          </section>
        </>}</Loaded>
      </div>
    </Drawer>
  );
}

function AgreementStatus({ orgId, g, onDone }: { orgId: string; g: Row; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  return (
    <>
      <select className="small" defaultValue={g.status} disabled={pending} aria-label="Agreement status" onChange={(e) => void run(() => api.call('PATCH', `/partnerships/organisations/${orgId}/agreements/${g.id}`, { applicationId: g.applicationId, contractId: g.contractId, title: g.title, startsOn: g.startsOn, endsOn: g.endsOn, renewalNoticeDays: g.renewalNoticeDays, autoRenew: g.autoRenew, contractedValueMinor: g.contractedValueMinor, status: e.target.value }), onDone)}>
        {['draft', 'sent', 'signed', 'active', 'expired', 'terminated'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
      </select>
      {error ? <small className="error">{error}</small> : null}
    </>
  );
}

/** Opens an organisation by its id (the panel needs the full record). */
export function OrgLoader({ id, onClose, onChanged, openApp }: { id: string; onClose: () => void; onChanged: () => void; openApp: (id: string) => void }) {
  const o = useLoad((a) => a.call<Row>('GET', `/partnerships/organisations/${id}`), [id]);
  return o.data ? <OrganisationDrawer org={o.data.organisation} onClose={onClose} onChanged={() => { o.reload(); onChanged(); }} openApp={openApp} /> : null;
}
