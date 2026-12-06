'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { StaffPartner, StaffPrivilege } from '@quintara/api-client';
import type { PublishStatus } from '@quintara/domain';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Drawer, DrawerPhoto } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { thumb } from '@/components/photo-upload';
import { sceneFor, scenePath } from '@quintara/design-tokens';

const STATUS: Record<PublishStatus, string> = { draft: 'Draft', published: 'Published', archived: 'Archived' };
const tone = (status: PublishStatus) => (status === 'published' ? 'ok' : status === 'draft' ? 'gold' : '');

export default function PartnersPage() {
  const { api } = useAdmin();
  const state = useLoad((client) => client.listPartners());
  const { run, pending, error } = useRun();

  function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, f = new FormData(form), text = (key: string) => String(f.get(key) ?? '').trim();
    void run(() => api.createPartner({ name: text('name'), category: text('category'), summary: text('summary'), area: text('area'), website: text('website') || null, offer: text('offer'), contactName: text('contactName'), contactEmail: text('contactEmail'), contactPhone: text('contactPhone'), address: text('address') }), () => { form.reset(); state.reload(); });
  }

  return (
    <>
      <div className="ph">
        <div><h1>Partners</h1><p className="lede">The partner directory QÉRA books from. Members see a partner only once it is published, and a privilege only once both it and its partner are published. Open a partner to edit it and its privileges.</p></div>
        <a className="btn" href="#new-partner"><Icon name="plus" />Add a partner</a>
      </div>
      <Loaded state={state}>
        {(partners) => partners.length === 0 ? <p className="note">No partners yet.</p> : <PartnerTable partners={partners} onChanged={state.reload} />}
      </Loaded>
      <h2 id="new-partner">New partner</h2>
      <form className="panel" onSubmit={create}>
        <div className="form">
          <label>Name<input name="name" required minLength={2} maxLength={120} /></label>
          <label>Category<input name="category" required minLength={2} maxLength={60} placeholder="Dining, Wellness, Travel" /></label>
          <label>Area<input name="area" maxLength={120} /></label>
          <label>Website (optional)<input name="website" type="url" placeholder="https://" /></label>
        </div>
        <label>One-line description<input name="summary" maxLength={240} /></label>
        <label>What they offer<input name="offer" maxLength={1000} /></label>
        <div className="form">
          <label>Focal point (who to ask for)<input name="contactName" maxLength={120} /></label>
          <label>Email address<input name="contactEmail" type="email" maxLength={200} /></label>
          <label>Contact number<input name="contactPhone" maxLength={40} /></label>
          <label>Location<input name="address" maxLength={240} /></label>
        </div>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div><button className="btn" disabled={pending}>{pending ? 'Saving' : 'Create draft'}</button></div>
      </form>
    </>
  );
}

function PartnerTable({ partners, onChanged }: { partners: StaffPartner[]; onChanged: () => void }) {
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const types = [...new Set(partners.map((p) => p.category))].sort();
  const words = search.trim().toLowerCase();
  const shown = partners.filter((p) => (!category || p.category === category) && (!words || `${p.name} ${p.category} ${p.area} ${p.contactName} ${p.summary}`.toLowerCase().includes(words)));
  const opened = partners.find((p) => p.id === openId);
  return (
    <>
      <div className="toolbar" style={{ justifyContent: 'flex-start' }}>
        <div className="chips" role="group" aria-label="Category">{['', ...types].map((t) => <button type="button" key={t || 'all'} className="chip" aria-pressed={category === t} onClick={() => setCategory(t)}>{t || 'All'}</button>)}</div>
        <label className="search"><Icon name="search" /><input type="search" aria-label="Search the directory" placeholder="Search the directory" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      </div>
      <div className="scroll"><table>
        <thead><tr><th>Partner</th><th>Category</th><th>Focal point</th><th>Location</th><th>Privileges</th><th>Status</th><th></th></tr></thead>
        <tbody>{shown.map((p) => {
          const cover = (p as StaffPartner & { photos?: { src: string }[] }).photos?.[0]?.src;
          return (
            <tr key={p.id} className="click" onClick={(event) => { if (!(event.target as HTMLElement).closest('button, a')) setOpenId(p.id); }}>
              <td><span className="who">{cover ? <img className="thumb" src={thumb(cover, 112)} alt="" /> : <img className="thumb" src={scenePath(sceneFor(`${p.category} ${p.name}`, p.id), 800)} alt="" />}<span><b>{p.name}</b><small>{p.summary || p.offer || 'No description yet'}</small></span></span></td>
              <td>{p.category}</td>
              <td>{p.contactName || '—'}<small>{p.contactEmail}</small></td>
              <td>{p.area || p.address || '—'}</td>
              <td>{p.privileges.length}</td>
              <td><span className={`chip ${tone(p.status)}`}>{STATUS[p.status]}</span></td>
              <td><button type="button" className="btn ghost sm" onClick={() => setOpenId(p.id)} aria-label={`Edit ${p.name}`}>Edit</button></td>
            </tr>
          );
        })}</tbody>
      </table></div>
      {opened ? <PartnerDrawer partner={opened} onClose={() => setOpenId(null)} onChanged={onChanged} /> : null}
    </>
  );
}

/** A partner in the side panel: its photograph, details and focal point, then its privileges. */
function PartnerDrawer({ partner: p, onClose, onChanged }: { partner: StaffPartner; onClose: () => void; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const formId = `partner-${p.id}`;
  const cover = (p as StaffPartner & { photos?: { src: string }[] }).photos?.[0]?.src ?? null;

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget), text = (key: string) => String(f.get(key) ?? '').trim();
    void run(() => api.updatePartner(p.id, { name: text('name'), category: text('category'), area: text('area'), website: text('website') || null, summary: text('summary'), description: text('description'), offer: text('offer'), contactName: text('contactName'), contactEmail: text('contactEmail'), contactPhone: text('contactPhone'), address: text('address') }), () => { onChanged(); onClose(); });
  }
  function addPrivilege(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, f = new FormData(form), text = (key: string) => String(f.get(key) ?? '').trim();
    void run(() => api.createPrivilege(p.id, { title: text('title'), details: text('details'), terms: text('terms'), usesPerMember: Number(f.get('uses')), validUntil: text('until') || null }), () => { form.reset(); onChanged(); });
  }

  return (
    <Drawer kicker={p.category} title={p.name} onClose={onClose} wide footer={<>
      {p.status !== 'archived' ? <button type="button" className="btn danger" disabled={pending} onClick={() => { if (window.confirm(`Archive ${p.name}? Members will no longer see it.`)) void run(() => api.updatePartner(p.id, { status: 'archived' }), () => { onChanged(); onClose(); }); }}>Archive</button> : null}
      {p.status !== 'published' ? <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updatePartner(p.id, { status: 'published' }), onChanged)}>Publish</button>
        : <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updatePartner(p.id, { status: 'draft' }), onChanged)}>Unpublish</button>}
      <span className="sp" />
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn" form={formId} disabled={pending}>{pending ? 'Saving' : 'Save changes'}</button>
    </>}>
      <DrawerPhoto path={cover} label="Photograph" hint="Shown on the partner in the Lifestyle directory; the first is the cover.">
        <Link className="link" href={`/photography?area=partner&subject=${p.id}`}>{cover ? 'Change or reorder photographs' : 'Add photographs'}</Link>
      </DrawerPhoto>
      <form id={formId} onSubmit={save} aria-label={`Edit ${p.name}`}>
        <label>Name<input name="name" required minLength={2} maxLength={120} defaultValue={p.name} /></label>
        <div className="f2">
          <label>Category<input name="category" required minLength={2} maxLength={60} defaultValue={p.category} /></label>
          <label>Area<input name="area" maxLength={120} defaultValue={p.area} /></label>
        </div>
        <label>Location<input name="address" maxLength={240} defaultValue={p.address} /></label>
        <label>What they offer, in a sentence<textarea name="summary" maxLength={240} rows={2} defaultValue={p.summary} /></label>
        <label>Services and what members receive<textarea name="offer" maxLength={1000} rows={2} defaultValue={p.offer} /></label>
        <label>About the partner<textarea name="description" maxLength={4000} rows={3} defaultValue={p.description} /></label>
        <div className="f2">
          <label>Focal point<input name="contactName" maxLength={120} defaultValue={p.contactName} /></label>
          <label>Contact number<input name="contactPhone" maxLength={40} defaultValue={p.contactPhone} /></label>
        </div>
        <div className="f2">
          <label>Email<input name="contactEmail" type="email" maxLength={200} defaultValue={p.contactEmail} /></label>
          <label>Website (optional)<input name="website" type="url" placeholder="https://" defaultValue={p.website ?? ''} /></label>
        </div>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
      <h3 style={{ marginTop: 8 }}>Member privileges</h3>
      {p.privileges.length ? (
        <div className="scroll"><table>
          <thead><tr><th>Privilege</th><th>Limit</th><th>Until</th><th>Codes</th><th>Status</th><th></th></tr></thead>
          <tbody>{p.privileges.map((v) => <PrivilegeRow key={v.id} privilege={v} onChanged={onChanged} />)}</tbody>
        </table></div>
      ) : <p className="muted">No privileges yet.</p>}
      <form onSubmit={addPrivilege} className="panel" aria-label={`New privilege for ${p.name}`}>
        <label>New privilege<input name="title" required minLength={2} maxLength={120} placeholder="A complimentary first treatment" /></label>
        <div className="f2">
          <label>Uses per member (0 for no limit)<input name="uses" type="number" min={0} max={1000} required defaultValue={1} /></label>
          <label>Last day (optional)<input name="until" type="date" /></label>
        </div>
        <div className="f2">
          <label>What the member receives<input name="details" maxLength={1000} /></label>
          <label>Terms<input name="terms" maxLength={1000} /></label>
        </div>
        <div><button className="btn ghost" disabled={pending}>Add as draft</button></div>
      </form>
    </Drawer>
  );
}

function PrivilegeRow({ privilege: v, onChanged }: { privilege: StaffPrivilege; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <tr>
        <td colSpan={6}>
          <form aria-label={`Edit ${v.title}`} style={{ display: 'grid', gap: 12 }} onSubmit={(event) => {
            event.preventDefault();
            const f = new FormData(event.currentTarget), text = (key: string) => String(f.get(key) ?? '').trim();
            void run(() => api.updatePrivilege(v.id, { title: text('title'), details: text('details'), terms: text('terms'), usesPerMember: Number(f.get('uses')), validUntil: text('until') || null }), () => { setEditing(false); onChanged(); });
          }}>
            <div className="form">
              <label>Privilege<input name="title" required minLength={2} maxLength={120} defaultValue={v.title} /></label>
              <label>Uses per member (0 for no limit)<input name="uses" type="number" min={0} max={1000} required defaultValue={v.usesPerMember} /></label>
              <label>Last day (optional)<input name="until" type="date" defaultValue={v.validUntil ?? ''} /></label>
            </div>
            <div className="form">
              <label>What the member receives<input name="details" maxLength={1000} defaultValue={v.details} /></label>
              <label>Terms<input name="terms" maxLength={1000} defaultValue={v.terms} /></label>
            </div>
            {error ? <p className="error" role="alert">{error}</p> : null}
            <div className="row"><button className="btn" disabled={pending}>{pending ? 'Saving' : 'Save changes'}</button><button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button></div>
          </form>
        </td>
      </tr>
    );
  }
  return (
    <tr>
      <td>{v.title}<small>{v.details || 'No description'}</small>{error ? <small className="error" role="alert">{error}</small> : null}</td>
      <td>{v.usesPerMember === 0 ? 'No limit' : `${v.usesPerMember} per member`}</td>
      <td>{v.validUntil ?? 'No end date'}</td>
      <td>{v.totalUses}</td>
      <td><span className={`chip ${tone(v.status)}`}>{STATUS[v.status]}</span></td>
      <td className="row">
        <button className="btn ghost" onClick={() => setEditing(true)}>Edit</button>
        {v.status !== 'published' ? <button className="btn" disabled={pending} onClick={() => run(() => api.updatePrivilege(v.id, { status: 'published' }), onChanged)}>Publish</button> : null}
        {v.status === 'published' ? <button className="btn ghost" disabled={pending} onClick={() => run(() => api.updatePrivilege(v.id, { status: 'archived' }), onChanged)}>Withdraw</button> : null}
      </td>
    </tr>
  );
}
