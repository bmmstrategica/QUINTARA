'use client';

import { useState } from 'react';
import type { StaffBusinessUpdate, StaffIntroduction, StaffRmEnquiry } from '@quintara/api-client';
import { BUSINESS_ROLE_LABEL, BUSINESS_ROLES, INTRODUCTION_STATUS_LABEL, LISTING_KIND_LABEL, RM_NOTICE, RM_TOPIC_LABEL } from '@quintara/domain';
import type { BusinessListing, BusinessRole } from '@quintara/domain';
import { fmtDate, Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';

const LISTING_STATUS: Record<BusinessListing['status'], string> = { pending: 'To review', published: 'Live', declined: 'Declined', closed: 'Closed' };

/**
 * Business, as the mockup: the relationship manager's banner (open conversations open in the side panel), then
 * Opportunities (Quintara's own and members' listings, each with its status and "Edit") and Introductions.
 */
export default function BusinessPage() {
  const introductions = useLoad((api) => api.listIntroductions());
  const listings = useLoad((api) => api.listBusinessListings());
  const updates = useLoad((api) => api.listBusinessUpdates());
  const enquiries = useLoad((api) => api.listRmEnquiries());
  const [tab, setTab] = useState<'opportunities' | 'introductions'>('opportunities');
  const [adding, setAdding] = useState(false);
  const [talking, setTalking] = useState(false);
  const open = (enquiries.data ?? []).filter((e) => e.status === 'open').length;
  const toIntroduce = (introductions.data ?? []).filter((i) => i.status === 'requested').length;
  return (
    <>
      <div className="ph">
        <div><h1>Business</h1><p className="lede">Opportunities members can pursue, and introductions made only with both sides’ consent. Quintara shares information; it does not take or broker investments.</p></div>
        <button className="btn" onClick={() => setAdding(true)}><Icon name="plus" />New opportunity</button>
      </div>
      <button type="button" className="rm" onClick={() => setTalking(true)}>
        <span className="rm-a" aria-hidden="true">WH</span>
        <span className="rm-t"><b>Wayne Huffton</b><small>Dedicated Relationship Manager, BMM Capital · facilitates partnerships, advisory and brand collaborations on members’ request</small></span>
        <span className="tag ok">{open} open conversation{open === 1 ? '' : 's'}</span>
      </button>
      <div className="seg" role="group" aria-label="Show">
        <button aria-pressed={tab === 'opportunities'} onClick={() => setTab('opportunities')}>Opportunities</button>
        <button aria-pressed={tab === 'introductions'} onClick={() => setTab('introductions')}>Introductions{toIntroduce ? ` (${toIntroduce})` : ''}</button>
      </div>
      {tab === 'opportunities' ? (
        <Loaded state={updates}>{(ups) => (
          <Loaded state={listings}>{(lists) => {
            const reviewing = lists.filter((l) => l.status === 'pending'), rest = lists.filter((l) => l.status !== 'pending');
            return ups.length + lists.length === 0 ? <p className="note">No opportunities yet.</p> : (
              <div className="ops">
                {reviewing.map((l) => <ListingRow key={l.id} listing={l} onChanged={listings.reload} />)}
                {ups.map((u) => <UpdateRow key={u.id} update={u} onChanged={updates.reload} />)}
                {rest.map((l) => <ListingRow key={l.id} listing={l} onChanged={listings.reload} />)}
              </div>
            );
          }}</Loaded>
        )}</Loaded>
      ) : (
        <>
          <p className="muted">Offering an introduction shows the request and the note to the other member, who may accept or decline. The requester is never told who said no.</p>
          <Loaded state={introductions}>
            {(list) => list.length === 0 ? <p className="note">No introductions have been requested.</p> : (
              <div className="scroll"><table>
                <thead><tr><th>From</th><th>To</th><th>Their note</th><th>Asked</th><th>Status</th><th></th></tr></thead>
                <tbody>{list.map((i) => <IntroductionRow key={i.id} introduction={i} onChanged={introductions.reload} />)}</tbody>
              </table></div>
            )}
          </Loaded>
        </>
      )}
      {adding ? <Drawer kicker="Opportunity from Quintara" title="New opportunity" onClose={() => setAdding(false)}><UpdateForm onSaved={() => { setAdding(false); updates.reload(); }} onCancel={() => setAdding(false)} /></Drawer> : null}
      {talking ? (
        <Drawer kicker="Relationship manager" title="Conversations with Wayne Huffton" wide onClose={() => setTalking(false)}>
          <p className="muted small">Members write here for insight on investments and for help with a business dealing. {RM_NOTICE}</p>
          <Loaded state={enquiries}>{(list) => list.length === 0 ? <p className="note">No enquiries yet.</p> : <>{list.map((e) => <EnquiryPanel key={e.id} enquiry={e} onChanged={enquiries.reload} />)}</>}</Loaded>
        </Drawer>
      ) : null}
    </>
  );
}

function IntroductionRow({ introduction: i, onChanged }: { introduction: StaffIntroduction; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  return (
    <tr>
      <td>{i.requester.fullName}<small>{i.requester.position}, {i.requester.company}</small></td>
      <td>{i.target.fullName}<small>{i.listingTitle ?? 'No listing'}</small></td>
      <td style={{ maxWidth: 320 }}>{i.note}{error ? <small className="error" role="alert">{error}</small> : null}</td>
      <td>{fmtDate(i.createdAt)}</td>
      <td><span className={`chip ${i.status === 'accepted' ? 'ok' : i.status === 'requested' || i.status === 'offered' ? 'gold' : ''}`}>{i.status === 'requested' ? 'To review' : INTRODUCTION_STATUS_LABEL[i.status]}</span></td>
      <td className="row">{i.status === 'requested' ? (
        <>
          <button className="btn" disabled={pending} onClick={() => { if (window.confirm(`Put this request to ${i.target.fullName}? They will see who is asking and the note.`)) void run(() => api.handleIntroduction(i.id, 'offer'), onChanged); }}>Offer to {i.target.fullName.split(' ')[0]}</button>
          <button className="btn ghost" disabled={pending} onClick={() => run(() => api.handleIntroduction(i.id, 'not_progressed'), onChanged)}>Do not progress</button>
        </>
      ) : null}</td>
    </tr>
  );
}

function ListingRow({ listing: l, onChanged }: { listing: BusinessListing; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [editing, setEditing] = useState(false);
  const decline = () => { const note = window.prompt('A short note for the member, explaining what to change:'); if (note !== null) void run(() => api.reviewListing(l.id, 'decline', note), onChanged); };
  return (
    <>
    <div className="op">
      <span className="op-i" aria-hidden="true"><Icon name="brief" /></span>
      <span className="op-t"><b>{l.title}</b><small>{LISTING_KIND_LABEL[l.kind]} · {l.postedBy.fullName}{l.postedBy.company ? `, ${l.postedBy.company}` : ''}</small>{error ? <small className="error" role="alert">{error}</small> : null}</span>
      <span className={`tag ${l.status === 'published' ? 'ok' : l.status === 'pending' ? 'warn' : ''}`}>{LISTING_STATUS[l.status]}</span>
      {l.status === 'pending' ? <button className="btn sm" disabled={pending} onClick={() => run(() => api.reviewListing(l.id, 'publish'), onChanged)}>Publish</button> : null}
      <button className="btn ghost sm" onClick={() => setEditing(true)} aria-label={`Edit ${l.title}`}><Icon name="edit" />Edit</button>
    </div>
    {editing ? (
      <Drawer kicker={`${LISTING_KIND_LABEL[l.kind]} · ${l.postedBy.fullName}`} title={l.title} onClose={() => setEditing(false)} footer={<>
        {l.status === 'pending' ? <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.reviewListing(l.id, 'publish'), () => { onChanged(); setEditing(false); })}>Publish</button> : null}
        {l.status === 'pending' ? <button type="button" className="btn ghost" disabled={pending} onClick={decline}>Decline</button> : null}
        {l.status === 'published' ? <button type="button" className="btn danger" disabled={pending} onClick={() => { if (window.confirm('Remove this listing? Members will no longer see it.')) void run(() => api.reviewListing(l.id, 'close'), () => { onChanged(); setEditing(false); }); }}>Remove</button> : null}
        <span className="sp" />
        <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>
        <button className="btn" form={`listing-${l.id}`} disabled={pending}>{pending ? 'Saving' : 'Save changes'}</button>
      </>}>
        <form id={`listing-${l.id}`} aria-label={`Edit ${l.title}`} style={{ display: 'grid', gap: 12 }} onSubmit={(event) => {
          event.preventDefault();
          const f = new FormData(event.currentTarget), text = (key: string) => String(f.get(key) ?? '').trim();
          void run(() => api.editListing(l.id, { title: text('title'), summary: text('summary'), sector: text('sector'), audience: BUSINESS_ROLES.filter((role) => f.get(`aud_${role}`) === 'on') }), () => { setEditing(false); onChanged(); });
        }}>
          <div className="form">
            <label>Title<input name="title" required minLength={4} maxLength={120} defaultValue={l.title} /></label>
            <label>Sector<input name="sector" maxLength={60} defaultValue={l.sector} /></label>
          </div>
          <label>Description<textarea name="summary" required minLength={20} maxLength={1200} rows={3} defaultValue={l.summary} /></label>
          {l.reviewNote ? <p className="muted small">Note to the member: {l.reviewNote}</p> : null}
          {l.kind === 'capital' ? <p className="muted">A listing about raising capital is always shown to investors only.</p> : <Audience selected={l.audience} />}
          <p className="note">The member is told that the team edited their listing.</p>
          {error ? <p className="error" role="alert">{error}</p> : null}
        </form>
      </Drawer>
    ) : null}
    </>
  );
}

function Audience({ selected }: { selected: BusinessRole[] }) {
  return (
    <div className="row" role="group" aria-label="Who should see it">
      {BUSINESS_ROLES.map((role) => <label key={role} className="check"><input type="checkbox" name={`aud_${role}`} defaultChecked={selected.includes(role)} /> {BUSINESS_ROLE_LABEL[role]}</label>)}
    </div>
  );
}

const UPDATE_STATUS = { draft: 'Draft', published: 'Live', archived: 'Archived' } as const;

/** Adds an opportunity, or edits one when `update` is given. */
function UpdateForm({ update: u, onSaved, onCancel }: { update?: StaffBusinessUpdate; onSaved: () => void; onCancel?: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  return (
    <form className={u ? undefined : 'panel'} aria-label={u ? `Edit ${u.title}` : 'New opportunity'} style={{ display: 'grid', gap: 12 }} onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget, f = new FormData(form), text = (key: string) => String(f.get(key) ?? '').trim();
      const data = { title: text('title'), summary: text('summary'), sector: text('sector'), audience: BUSINESS_ROLES.filter((role) => f.get(`aud_${role}`) === 'on') };
      void run(() => (u ? api.updateBusinessUpdate(u.id, data) : api.createBusinessUpdate({ ...data, status: f.get('publish') === 'on' ? 'published' : 'draft' })), () => { if (!u) form.reset(); onSaved(); });
    }}>
      <div className="form">
        <label>Title<input name="title" required minLength={4} maxLength={120} defaultValue={u?.title} /></label>
        <label>Sector<input name="sector" maxLength={60} defaultValue={u?.sector} placeholder="Hospitality, Technology" /></label>
      </div>
      <label>Description<textarea name="summary" required minLength={20} maxLength={2000} rows={4} defaultValue={u?.summary} /></label>
      <div><span className="muted">Who should see it (none ticked means every member)</span><Audience selected={u?.audience ?? []} /></div>
      {u ? null : <label className="check"><input type="checkbox" name="publish" /> Publish straight away</label>}
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="row"><button className="btn" disabled={pending}>{pending ? 'Saving' : u ? 'Save changes' : 'Add opportunity'}</button>{onCancel ? <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button> : null}</div>
    </form>
  );
}

function UpdateRow({ update: u, onChanged }: { update: StaffBusinessUpdate; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [editing, setEditing] = useState(false);
  return (
    <>
      <div className="op">
        <span className="op-i" aria-hidden="true"><Icon name="brief" /></span>
        <span className="op-t"><b>{u.title}</b><small>{u.sector || 'Opportunity'} · Quintara{u.enquiries ? ` · ${u.enquiries} ${u.enquiries === 1 ? 'enquiry' : 'enquiries'}` : ''}</small>{error ? <small className="error" role="alert">{error}</small> : null}</span>
        <span className={`tag ${u.status === 'published' ? 'ok' : ''}`}>{UPDATE_STATUS[u.status]}</span>
        <button className="btn ghost sm" onClick={() => setEditing(true)} aria-label={`Edit ${u.title}`}><Icon name="edit" />Edit</button>
      </div>
      {editing ? <Drawer kicker={`Opportunity from Quintara · shown to ${u.audience.length ? u.audience.map((role) => BUSINESS_ROLE_LABEL[role]).join(', ') : 'all members'}`} title={u.title} onClose={() => setEditing(false)} footer={<>
        {u.status !== 'published' ? <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateBusinessUpdate(u.id, { status: 'published' }), onChanged)}>Publish</button> : <button type="button" className="btn ghost" disabled={pending} onClick={() => run(() => api.updateBusinessUpdate(u.id, { status: 'draft' }), onChanged)}>Unpublish</button>}
        <button type="button" className="btn danger" disabled={pending} onClick={() => { if (window.confirm(`Remove "${u.title}"? Members will no longer see it. Conversations already started are kept.`)) void run(() => api.deleteBusinessUpdate(u.id), () => { setEditing(false); onChanged(); }); }}>Remove</button>
      </>}><UpdateForm update={u} onSaved={() => { setEditing(false); onChanged(); }} onCancel={() => setEditing(false)} /></Drawer> : null}
    </>
  );
}

function EnquiryPanel({ enquiry: e, onChanged }: { enquiry: StaffRmEnquiry; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [body, setBody] = useState('');
  const waiting = e.status === 'open' && e.messages.at(-1)?.from === 'member';
  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><h2 style={{ margin: 0 }}>{e.subject}</h2><span className="muted">{e.memberName}, {e.memberNumber}{e.memberRole ? `. ${e.memberRole}` : ''}. {e.updateTitle ? `About: ${e.updateTitle}` : RM_TOPIC_LABEL[e.topic]}.</span></div>
        <span className={`chip ${e.status === 'closed' ? '' : waiting ? 'gold' : 'ok'}`}>{e.status === 'closed' ? 'Closed' : waiting ? 'Awaiting your reply' : 'Replied'}</span>
      </div>
      {e.messages.map((m) => <p key={m.id} className={m.from === 'manager' ? 'note' : undefined} style={{ margin: 0 }}><strong style={{ fontWeight: 500 }}>{m.from === 'manager' ? 'Wayne Huffton' : e.memberName}</strong> <span className="muted">{fmtDate(m.sentAt)}</span><br />{m.body}</p>)}
      {e.status === 'open' ? (
        <form style={{ display: 'grid', gap: 12 }} onSubmit={(event) => { event.preventDefault(); void run(() => api.replyToRmEnquiry(e.id, body), () => { setBody(''); onChanged(); }); }}>
          <label>Reply as Wayne Huffton<textarea value={body} maxLength={2000} rows={3} onChange={(event) => setBody(event.target.value)} /></label>
          {error ? <p className="error" role="alert">{error}</p> : null}
          <div className="row"><button className="btn" disabled={pending || !body.trim()}>Send reply</button><button type="button" className="btn ghost" disabled={pending} onClick={() => { if (window.confirm('Close this enquiry? The member can start a new one.')) void run(() => api.closeRmEnquiry(e.id), onChanged); }}>Close enquiry</button></div>
        </form>
      ) : null}
    </div>
  );
}
