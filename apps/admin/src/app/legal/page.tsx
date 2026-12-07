'use client';

/**
 * Contracts: every agreement Quintara is party to, drafted from Legal Affairs' templates with the people and partners
 * filled in. A draft is reviewed and edited, sent for signature, then recorded as signed with the signed copy
 * attached; from then on its words are fixed. Contracts of employment are drafted automatically on hiring.
 */
import { useEffect, useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { CONTRACT_STATUS, DivisionHeader, fileToBase64, Pill, rand, toCents, today, usePeopleAccess } from '@/lib/people';

interface Contract { id: string; number: string; kind: string; title: string; counterpartyType: string; employeeId: string | null; counterpartyName: string; counterpartyEmail: string; startDate: string | null; endDate: string | null; valueMinor: number | null; status: string; signedOn: string | null; signedByQuintara: string | null; signedByCounterparty: string | null; signedDocumentId: string | null; notes: string; template: string | null; templateVersion: number | null; createdBy: string | null; created: string; updated: string; endingSoon: boolean }
interface Detail extends Contract { body: string; documents: { id: string; title: string; fileName: string; created: string }[]; canManage: boolean }
const PARTY: Record<string, string> = { employee: 'Employee', partner: 'Lifestyle partner', service: 'Service provider', other: 'Other party' };

export default function ContractsPage() {
  const access = usePeopleAccess();
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => { const q = new URLSearchParams(window.location.search); if (q.get('open')) setOpen(q.get('open')); if (q.get('status')) setStatus(q.get('status')!); }, []);
  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}), ...(search.trim() ? { search: search.trim() } : {}) }).toString();
  const state = useLoad((api) => api.call<{ contracts: Contract[]; counts: Record<string, number>; kinds: Record<string, string> }>('GET', `/legal/contracts?${qs}`), [qs]);
  return (
    <>
      <DivisionHeader division="legal" title="Contracts" lede="Staff contracts, partner and service-provider agreements, NDAs and sponsorships: drafted from templates, reviewed, signed and kept."
        actions={access.legal || access.hr ? <button className="btn gold sm" onClick={() => setCreating(true)}><Icon name="plus" />New contract</button> : null} />
      <Loaded state={state}>{(d) => (
        <>
          <div className="toolbar" style={{ justifyContent: 'flex-start' }}>
            <div className="chips" role="group" aria-label="Status">
              <button type="button" className="chip" aria-pressed={status === ''} onClick={() => setStatus('')}>All</button>
              {Object.entries(CONTRACT_STATUS).map(([k, [l]]) => d.counts[k] ? <button key={k} type="button" className="chip" aria-pressed={status === k} onClick={() => setStatus(k)}>{l} ({d.counts[k]})</button> : null)}
            </div>
            <select className="small" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind"><option value="">Every kind</option>{Object.entries(d.kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <label className="search"><Icon name="search" /><input type="search" placeholder="Search contracts" aria-label="Search contracts" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          </div>
          {d.contracts.length ? (
            <div className="scroll" tabIndex={0}><table>
              <thead><tr><th>Contract</th><th>With</th><th>Kind</th><th>Term</th><th>Status</th></tr></thead>
              <tbody>{d.contracts.map((c) => (
                <tr key={c.id} className="click" tabIndex={0} aria-label={`Open ${c.number}`} onClick={() => setOpen(c.id)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(c.id); }}>
                  <td><b>{c.number}</b><small>{c.title}</small></td>
                  <td>{c.counterpartyName}<small>{PARTY[c.counterpartyType]}</small></td>
                  <td>{d.kinds[c.kind]}</td>
                  <td>{c.startDate ?? '—'}{c.endDate ? ` to ${c.endDate}` : ''}{c.endingSoon ? <small className="neg">Ends soon</small> : null}</td>
                  <td><Pill map={CONTRACT_STATUS} value={c.status} />{c.signedOn ? <small>signed {c.signedOn}</small> : null}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="note">No contracts{status || kind || search ? ' match' : ' yet'}.</p>}
          {creating ? <NewContract kinds={d.kinds} onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); state.reload(); setOpen(id); }} /> : null}
        </>
      )}</Loaded>
      {open ? <ContractDrawer id={open} onClose={() => setOpen(null)} onChanged={state.reload} /> : null}
    </>
  );
}

function NewContract({ kinds, onClose, onDone }: { kinds: Record<string, string>; onClose: () => void; onDone: (id: string) => void }) {
  const { api } = useAdmin();
  const access = usePeopleAccess();
  const { run, pending, error } = useRun();
  const parties = useLoad((a) => a.call<{ employees: { id: string; name: string; title: string }[]; partners: { id: string; name: string; city: string }[]; services: { id: string; name: string; city: string }[] }>('GET', '/legal/counterparties'));
  const [type, setType] = useState(access.legal ? 'partner' : 'employee');
  const [kind, setKind] = useState(access.legal ? 'partner' : 'employment_permanent');
  const kindsFor: Record<string, string[]> = { employee: ['employment_permanent', 'employment_fixed_term', 'internship', 'contractor', 'nda'], partner: ['partner', 'nda', 'sponsorship', 'other'], service: ['service_provider', 'nda', 'other'], other: ['nda', 'contractor', 'sponsorship', 'other'] };
  const p = parties.data;
  return (
    <Drawer kicker="Legal Affairs" title="New contract" onClose={onClose} footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="new-contract" disabled={pending}>{pending ? 'Drafting' : 'Draft it'}</button></>}>
      <form id="new-contract" aria-label="New contract" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim();
        void run(async () => {
          const r = await api.call<{ id: string }>('POST', '/legal/contracts', { kind, counterpartyType: type, employeeId: t('employeeId') || undefined, partnerId: t('partnerId') || undefined, serviceId: t('serviceId') || undefined,
            counterpartyName: t('name') || undefined, counterpartyEmail: t('email') || undefined, startDate: t('startDate') || null, endDate: t('endDate') || null, valueMinor: toCents(t('value')), notes: t('notes') });
          onDone(r.id);
        });
      }}>
        <div className="form">
          <label>With<select value={type} onChange={(e) => { setType(e.target.value); setKind(kindsFor[e.target.value]![0]!); }}>{Object.entries(PARTY).filter(([k]) => access.legal || k === 'employee').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Kind<select value={kind} onChange={(e) => setKind(e.target.value)}>{kindsFor[type]!.map((k) => <option key={k} value={k}>{kinds[k]}</option>)}</select></label>
        </div>
        {type === 'employee' ? <label>Employee<select name="employeeId" required><option value="">Choose</option>{p?.employees.map((e) => <option key={e.id} value={e.id}>{e.name}, {e.title}</option>)}</select></label> : null}
        {type === 'partner' ? <label>Partner<select name="partnerId" required><option value="">Choose</option>{p?.partners.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.city})</option>)}</select></label> : null}
        {type === 'service' ? <label>Service provider<select name="serviceId" required><option value="">Choose</option>{p?.services.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.city})</option>)}</select></label> : null}
        {type === 'other' ? <div className="form"><label>Name of the other party<input name="name" required minLength={2} /></label><label>Their email<input name="email" type="email" /></label></div> : null}
        <div className="form">
          <label>Starts<input name="startDate" type="date" defaultValue={today()} /></label>
          <label>Ends (optional)<input name="endDate" type="date" /></label>
          <label>Value (R, optional)<input name="value" inputMode="decimal" /></label>
        </div>
        <label>Notes (the purpose for an NDA, what is sponsored, or the services and fees)<textarea name="notes" rows={3} maxLength={4000} /></label>
        <p className="muted small">The draft is made from the current template for this kind of contract, with the details filled in. Review and edit it before it is sent.</p>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}

function ContractDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { api } = useAdmin();
  const state = useLoad((a) => a.call<Detail>('GET', `/legal/contracts/${id}`), [id]);
  const act = useRun();
  const [editing, setEditing] = useState(false);
  const [signing, setSigning] = useState(false);
  const done = () => { setEditing(false); setSigning(false); state.reload(); onChanged(); };
  const c = state.data;
  const draft = c && (c.status === 'draft' || c.status === 'in_review');
  const move = (status: string, extra: object = {}) => void act.run(() => api.call('PATCH', `/legal/contracts/${id}`, { status, ...extra }), done);
  const footer = c && c.canManage ? (
    <>
      {draft ? <button type="button" className="btn danger" disabled={act.pending} onClick={() => { if (window.confirm('Delete this draft?')) void act.run(() => api.call('DELETE', `/legal/contracts/${id}`), () => { onChanged(); onClose(); }); }}>Delete draft</button> : null}
      {c.status === 'signed' || c.status === 'active' ? <button type="button" className="btn danger" disabled={act.pending} onClick={() => { if (window.confirm('Record this contract as terminated?')) move('terminated'); }}>Terminate</button> : null}
      <span className="sp" />
      <a className="btn ghost" href={api.url(`/legal/contracts/${id}/pdf`)}><Icon name="download" />PDF</a>
      {editing ? <button className="btn" form="contract-body" disabled={act.pending}>Save the text</button> : null}
      {!editing && c.status === 'draft' ? <button className="btn ghost" disabled={act.pending} onClick={() => move('in_review')}>Mark in review</button> : null}
      {!editing && draft ? <button className="btn gold" disabled={act.pending} onClick={() => move('sent')}>Sent for signature</button> : null}
      {c.status === 'sent' && !signing ? <><button className="btn ghost" disabled={act.pending} onClick={() => move('draft')}>Back to draft</button><button className="btn gold" onClick={() => setSigning(true)}>Record signature</button></> : null}
      {c.status === 'signed' ? <button className="btn ghost" disabled={act.pending} onClick={() => move('active')}>In force</button> : null}
    </>
  ) : c ? <><span className="sp" /><a className="btn ghost" href={api.url(`/legal/contracts/${id}/pdf`)}><Icon name="download" />PDF</a></> : undefined;
  return (
    <Drawer kicker={c ? `${c.number} · ${PARTY[c.counterpartyType]}` : 'Contract'} title={c?.title ?? 'Contract'} wide onClose={onClose} footer={footer}>
      <Loaded state={state}>{(c) => (
        <>
          <div className="row"><Pill map={CONTRACT_STATUS} value={c.status} /><span className="muted small">With {c.counterpartyName}{c.counterpartyEmail ? ` (${c.counterpartyEmail})` : ''} · {c.startDate ?? 'no start date'}{c.endDate ? ` to ${c.endDate}` : ''}{c.valueMinor ? ` · ${rand(c.valueMinor)}` : ''}</span></div>
          <p className="muted small">From {c.template ?? 'a template'}{c.templateVersion ? `, version ${c.templateVersion}` : ''}. Drafted {c.created}{c.createdBy ? ` by ${c.createdBy}` : ''}.{c.signedOn ? ` Signed ${c.signedOn} by ${c.signedByQuintara} for Quintara and ${c.signedByCounterparty}.` : ''}</p>
          {signing ? (
            <form className="panel" aria-label="Record signature" onSubmit={(ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim(); move('signed', { signedOn: t('on'), signedByQuintara: t('q'), signedByCounterparty: t('cp') }); }}>
              <div className="form">
                <label>Signed on<input name="on" type="date" required defaultValue={today()} /></label>
                <label>For Quintara<input name="q" required minLength={2} /></label>
                <label>For {c.counterpartyName}<input name="cp" required minLength={2} defaultValue={c.counterpartyType === 'employee' ? c.counterpartyName : ''} /></label>
              </div>
              <div className="row"><button className="btn gold sm" disabled={act.pending}>Record as signed</button><button type="button" className="btn ghost sm" onClick={() => setSigning(false)}>Cancel</button></div>
              <p className="muted small">Once signed, the text can no longer be changed. Attach the signed copy below.</p>
            </form>
          ) : null}
          {c.canManage && draft && !editing ? (
            <div className="row">
              <button className="btn ghost sm" onClick={() => setEditing(true)}><Icon name="edit" />Edit the text</button>
              {c.counterpartyType === 'employee' ? <button className="btn ghost sm" disabled={act.pending} onClick={() => { if (window.confirm('Make the draft again from the template with the employee’s current details? Edits to the text are replaced.')) void act.run(() => api.call('POST', `/legal/contracts/${id}/regenerate`), done); }}><Icon name="refresh" />Refresh from their details</button> : null}
            </div>
          ) : null}
          {editing ? (
            <form id="contract-body" aria-label="Contract text" onSubmit={(ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget); void act.run(() => api.call('PATCH', `/legal/contracts/${id}`, { body: String(f.get('body')), title: String(f.get('title')) }), done); }} style={{ display: 'grid', gap: 12 }}>
              <label>Title<input name="title" defaultValue={c.title} /></label>
              <label>Text<textarea name="body" rows={24} defaultValue={c.body} className="mono" /></label>
              <button type="button" className="btn ghost sm" onClick={() => setEditing(false)}>Stop editing</button>
            </form>
          ) : <ContractText body={c.body} />}
          <p className="fin-cat-h">Signed copy and attachments</p>
          {c.documents.length ? <ul className="tasklist">{c.documents.map((d) => <li key={d.id}><a href={api.url(`/data-room/documents/${d.id}`)}><Icon name="doc" /> {d.title}</a><span>{d.created}{d.id === c.signedDocumentId ? ' · signed copy' : ''}</span></li>)}</ul> : <p className="muted small">None yet.</p>}
          {c.canManage ? <label className="btn ghost sm fin-file"><Icon name="upload" />Attach the signed copy or a document<input type="file" accept=".pdf,.png,.jpg,.jpeg,.docx" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void act.run(async () => { await api.call('POST', '/data-room/documents', { category: c.counterpartyType === 'employee' ? 'hr' : 'contracts', title: `${c.number} ${['signed', 'active'].includes(c.status) ? 'signed copy' : 'attachment'}: ${c.counterpartyName}`, fileName: f.name, mime: f.type || 'application/pdf', data: await fileToBase64(f), contractId: id, employeeId: c.employeeId, confidentiality: 'confidential' }); }, done); }} /></label> : null}
          {act.error ? <p className="error" role="alert">{act.error}</p> : null}
        </>
      )}</Loaded>
    </Drawer>
  );
}

/** The contract as it reads: numbered headings, lists and paragraphs, with anything still to complete highlighted. */
function ContractText({ body }: { body: string }) {
  return (
    <article className="contract">{body.split('\n').map((line, i) => {
      const t = line.trim();
      if (!t) return null;
      const mark = (s: string) => s.split(/(\[[^\]]+ to be completed\])/g).map((part, j) => (/to be completed\]$/.test(part) ? <mark key={j}>{part}</mark> : part));
      if (/^\d+\.\s/.test(t) || /^Schedule [A-Z]/.test(t)) return <h4 key={i}>{t}</h4>;
      if (t.startsWith('- ')) return <p key={i} className="li">{mark(t.slice(2))}</p>;
      return <p key={i}>{mark(t)}</p>;
    })}</article>
  );
}
