'use client';

/**
 * The company data room: every key document (incorporation, shareholders, board, policies, tax, financial
 * statements, contracts, people, intellectual property, insurance, compliance, property), encrypted, versioned and
 * shown by role. The whole room downloads as one ZIP, with the contracts in force and an index of fingerprints.
 */
import { Fragment, useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { DivisionHeader, fileToBase64, usePeopleAccess } from '@/lib/people';

interface Doc { id: string; category: string; title: string; description: string; fileName: string; mime: string; size: number; sha256: string; version: number; isCurrent: boolean; supersedesId: string | null; effectiveDate: string | null; expiryDate: string | null; confidentiality: string; employee: string | null; contract: string | null; uploadedBy: string | null; created: string }
interface Room { documents: Doc[]; counts: Record<string, number>; expiring: { id: string; title: string; category: string; expiryDate: string }[]; categories: Record<string, string>; canManage: boolean; canHr: boolean }
const CONF: Record<string, [string, string]> = { internal: ['Internal', ''], confidential: ['Confidential', 'gold'], restricted: ['Restricted', 'bad'] };
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export default function DataRoomPage() {
  const { api } = useAdmin();
  const access = usePeopleAccess();
  const [category, setCategory] = useState('');
  const [history, setHistory] = useState(false);
  const [search, setSearch] = useState('');
  const qs = new URLSearchParams({ ...(category ? { category } : {}), ...(history ? { all: '1' } : {}), ...(search.trim() ? { search: search.trim() } : {}) }).toString();
  const state = useLoad((a) => a.call<Room>('GET', `/data-room?${qs}`), [qs]);
  const [upload, setUpload] = useState<{ replace?: Doc } | null>(null);
  const [editing, setEditing] = useState<Doc | null>(null);
  return (
    <>
      <DivisionHeader division="legal" title="Data room" lede="Every key document of the company in one place: encrypted, versioned, shown by role, and every download recorded. Download the whole room for investors, auditors or due diligence."
        actions={<>{access.room ? <a className="btn ghost sm" href={api.url('/data-room/export')}><Icon name="download" />Download the data room (ZIP)</a> : null}{access.roomManage ? <button className="btn gold sm" onClick={() => setUpload({})}><Icon name="upload" />Add a document</button> : null}</>} />
      <Loaded state={state}>{(r) => (
        <div className="fin-reports">
          <aside className="card fin-cat" aria-label="Categories">
            <button type="button" aria-pressed={category === ''} onClick={() => setCategory('')}>Everything <span className="muted">{Object.values(r.counts).reduce((a, b) => a + b, 0)}</span></button>
            {Object.entries(r.categories).filter(([k]) => k !== 'hr' || r.canHr).map(([k, l]) => <button key={k} type="button" aria-pressed={category === k} onClick={() => setCategory(k)}>{l} <span className="muted">{r.counts[k] ?? 0}</span></button>)}
          </aside>
          <div className="fin-preview">
            {r.expiring.length ? <p className="note"><Icon name="info" /><span>Expiring within 60 days: {r.expiring.map((e, i) => <Fragment key={e.id}>{i ? ', ' : ''}<b>{e.title}</b> ({e.expiryDate})</Fragment>)}. Renew them and add the new version.</span></p> : null}
            <div className="toolbar" style={{ justifyContent: 'flex-start' }}>
              <label className="search"><Icon name="search" /><input type="search" placeholder="Search documents" aria-label="Search documents" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
              <label className="check"><input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} />Show earlier versions</label>
            </div>
            {r.documents.length ? (
              <div className="scroll" tabIndex={0}><table>
                <thead><tr><th>Document</th><th>Category</th><th>Dates</th><th>Access</th><th /></tr></thead>
                <tbody>{r.documents.map((d) => (
                  <tr key={d.id} className={d.isCurrent ? undefined : 'r-muted'}>
                    <td><a className="who plain" href={api.url(`/data-room/documents/${d.id}`)}><span className="op-i" aria-hidden="true"><Icon name="doc" /></span><span><b>{d.title}</b><small>{d.fileName} · {kb(d.size)}{d.employee ? ` · ${d.employee}` : ''}{d.contract ? ` · ${d.contract}` : ''}</small></span></a></td>
                    <td>{r.categories[d.category]}<small>Version {d.version}{d.isCurrent ? '' : ', superseded'}</small></td>
                    <td className="num" style={{ textAlign: 'left' }}>{d.effectiveDate ? `From ${d.effectiveDate}` : d.created}{d.expiryDate ? <small className={d.expiryDate < new Date().toISOString().slice(0, 10) ? 'neg' : ''}>Expires {d.expiryDate}</small> : null}</td>
                    <td><span className={`tag ${CONF[d.confidentiality]?.[1] ?? ''}`}>{CONF[d.confidentiality]?.[0]}</span><small title={d.sha256}>{d.uploadedBy ?? ''}</small></td>
                    <td>{r.canManage ? <button className="btn ghost sm" onClick={() => setEditing(d)} aria-label={`Manage ${d.title}`} title="Details, new version or delete"><Icon name="edit" /></button> : null}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <p className="note">{category ? 'Nothing in this category yet.' : 'The data room is empty. Start with the Memorandum of Incorporation, CIPC certificate, share register and tax clearance.'}</p>}
          </div>
          {upload ? <UploadDrawer categories={r.categories} replace={upload.replace} category={category} onClose={() => setUpload(null)} onDone={() => { setUpload(null); state.reload(); }} /> : null}
          {editing ? <EditDrawer doc={editing} categories={r.categories} onNewVersion={() => { setUpload({ replace: editing }); setEditing(null); }} onClose={() => setEditing(null)} onDone={() => { setEditing(null); state.reload(); }} /> : null}
        </div>
      )}</Loaded>
    </>
  );
}

function UploadDrawer({ categories, replace, category, onClose, onDone }: { categories: Record<string, string>; replace?: Doc; category: string; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [file, setFile] = useState<File | null>(null);
  return (
    <Drawer kicker="Data room" title={replace ? `New version of ${replace.title}` : 'Add a document'} onClose={onClose} footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="doc-form" disabled={pending || !file}>{pending ? 'Encrypting and saving' : 'Add'}</button></>}>
      <form id="doc-form" aria-label="Document" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
        ev.preventDefault();
        if (!file) return;
        const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim();
        void run(async () => api.call('POST', '/data-room/documents', { category: t('category'), title: t('title'), description: t('description'), fileName: file.name, mime: file.type || 'application/pdf', data: await fileToBase64(file),
          effectiveDate: t('effective') || null, expiryDate: t('expiry') || null, confidentiality: t('confidentiality'), supersedesId: replace?.id ?? null }), onDone);
      }}>
        <label>File (PDF, Word, Excel, image or ZIP, up to 20 MB)<input type="file" required accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,.txt,.csv,.zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <div className="form">
          <label>Title<input name="title" required minLength={2} maxLength={160} defaultValue={replace?.title ?? file?.name.replace(/\.[^.]+$/, '') ?? ''} /></label>
          <label>Category<select name="category" defaultValue={replace?.category ?? (category || 'incorporation')}>{Object.entries(categories).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Effective from<input name="effective" type="date" defaultValue={replace?.effectiveDate ?? ''} /></label>
          <label>Expires (renewals, certificates, policies)<input name="expiry" type="date" /></label>
          <label>Access<select name="confidentiality" defaultValue={replace?.confidentiality ?? 'confidential'}><option value="internal">Internal: everyone with data room access</option><option value="confidential">Confidential: data room access, downloads logged</option><option value="restricted">Restricted: the data room’s managers only</option></select></label>
        </div>
        <label>Description<textarea name="description" rows={3} maxLength={1000} defaultValue={replace?.description} /></label>
        <p className="muted small">Encrypted before it is stored, with a SHA-256 fingerprint to show it has not changed. {replace ? `Version ${replace.version + 1}; version ${replace.version} is kept as history.` : ''}</p>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}

function EditDrawer({ doc: d, categories, onNewVersion, onClose, onDone }: { doc: Doc; categories: Record<string, string>; onNewVersion: () => void; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  return (
    <Drawer kicker={`${categories[d.category]} · v${d.version}`} title={d.title} onClose={onClose} footer={<>
      <button type="button" className="btn danger" disabled={pending} onClick={() => { if (window.confirm(`Delete ${d.title}? This cannot be undone.`)) void run(() => api.call('DELETE', `/data-room/documents/${d.id}`), onDone); }}>Delete</button>
      <button type="button" className="btn ghost" onClick={onNewVersion}><Icon name="upload" />New version</button>
      <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="doc-edit" disabled={pending}>Save</button>
    </>}>
      <form id="doc-edit" aria-label="Document details" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim();
        void run(() => api.call('PATCH', `/data-room/documents/${d.id}`, { title: t('title'), description: t('description'), category: t('category'), effectiveDate: t('effective') || null, expiryDate: t('expiry') || null, confidentiality: t('confidentiality'), isCurrent: f.get('current') === 'on' }), onDone);
      }}>
        <label>Title<input name="title" required defaultValue={d.title} /></label>
        <div className="form">
          <label>Category<select name="category" defaultValue={d.category}>{Object.entries(categories).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Effective from<input name="effective" type="date" defaultValue={d.effectiveDate ?? ''} /></label>
          <label>Expires<input name="expiry" type="date" defaultValue={d.expiryDate ?? ''} /></label>
          <label>Access<select name="confidentiality" defaultValue={d.confidentiality}><option value="internal">Internal</option><option value="confidential">Confidential</option><option value="restricted">Restricted</option></select></label>
        </div>
        <label>Description<textarea name="description" rows={3} defaultValue={d.description} /></label>
        <label className="check"><input type="checkbox" name="current" defaultChecked={d.isCurrent} />Current version (shown and included in the download)</label>
        <p className="muted small">SHA-256 {d.sha256}</p>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
