'use client';

/**
 * The Host's dashboard (Membership & Experiences Manager): the membership picture, every upcoming experience with its
 * RSVPs, budget, suppliers and checklist, guest relations, and analytics after the night. Each experience opens into
 * its plan: concept and run of show, budget (approved by Operations), suppliers, checklist, guests and seating,
 * feedback, and QÉRA's guest messages, reminders and post-event report (sent only once approved).
 */
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { DraftEditor } from '@/components/ops-draft';
import { Go, cents, Empty, formObject, label, OpsHeader, rands, Status, useOpsAccess } from '@/lib/ops';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default function HostPage() { return <Suspense><Host /></Suspense>; }

function Host() {
  const state = useLoad((api) => api.call<Row>('GET', '/ops/experiences'));
  const params = useSearchParams();
  const [open, setOpen] = useState<string | null>(params.get('open'));
  return (
    <Loaded state={state}>{(d) => (
      <>
        <OpsHeader kick="The Host" title="Membership and experiences" lede="Every guest should feel recognised, every experience should be flawless, and every evening should leave the community stronger." />
        <div className="grid g4 kpis">
          <Go perms={['admin.applications.review']} className="kpi" href="/applications"><span className="lb"><Icon name="inbox" />Applications waiting</span><span className="v">{d.membership.applicationsWaiting ?? 0}</span><span className="d">{d.membership.newMembers30 ?? 0} new members in 30 days</span></Go>
          <Go perms={['admin.members.manage']} className="kpi" href="/membership/people"><span className="lb"><Icon name="users" />Members</span><span className="v">{d.membership.activeMembers ?? 0}</span><span className="d">{d.membership.charter ?? 0} Charter · {d.membership.renewalsDue30 ?? 0} renewals due · {d.membership.lapsed30 ?? 0} lapsed</span></Go>
          <div className="kpi"><span className="lb"><Icon name="star" />Guest relations</span><span className="v">{d.guestRelations.vip ?? 0}</span><span className="d">VIP notes · {d.guestRelations.specialRequests ?? 0} special requests · {d.guestRelations.opportunities ?? 0} opportunities</span></div>
          <div className="kpi"><span className="lb"><Icon name="chart" />After the night</span><span className="v">{d.analytics.satisfaction ?? '–'}</span><span className="d">average rating · attendance {d.analytics.attendanceRate === null ? '–' : `${d.analytics.attendanceRate}%`} of confirmed</span></div>
        </div>

        <section className="card">
          <div className="card-h"><h3>Upcoming experiences</h3><Go perms={['admin.experiences.manage', 'admin.bookings.manage']} className="btn ghost sm" href="/experiences">All experiences</Go></div>
          {d.upcoming.length ? <div className="tblw"><table><thead><tr><th>Experience</th><th>Stage</th><th className="num">RSVPs</th><th className="num">Budget</th><th>Suppliers</th><th>Checklist</th></tr></thead>
            <tbody>{(d.upcoming as Row[]).map((x) => (
              <tr key={x.id} onClick={() => setOpen(x.id)} style={{ cursor: 'pointer' }}>
                <td><b>{x.title}</b><small className="muted"> · {x.startsAt}{x.venue ? ` · ${x.venue}` : ''}</small></td>
                <td><Status value={x.stage} />{x.budget > 0 && !x.budgetApproved ? <span className="tag warn">Budget to approve</span> : null}</td>
                <td className="num">{x.confirmed}/{x.capacity}{x.pending ? <small className="muted"> +{x.pending}</small> : null}</td>
                <td className={`num${x.committed > x.budget && x.budget ? ' neg' : ''}`}>{rands(x.committed)} / {rands(x.budget)}</td>
                <td>{x.suppliersPending ? <span className="tag warn">{x.suppliersPending} to confirm</span> : <span className="tag ok">Confirmed</span>}</td>
                <td><span className="kpibar"><i style={{ width: `${x.checklistTotal ? (x.checklistDone / x.checklistTotal) * 100 : 0}%` }} /><b>{x.checklistDone}/{x.checklistTotal}</b></span></td>
              </tr>
            ))}</tbody></table></div> : <Empty>No experiences coming up.</Empty>}
        </section>

        <div className="grid g21">
          <section className="card">
            <div className="card-h"><h3>Performance analytics</h3><span className="tag plain">Last 12 months</span></div>
            {d.recent.length ? <div className="tblw"><table><thead><tr><th>Experience</th><th className="num">Attended</th><th className="num">Rating</th><th className="num">NPS</th><th className="num">Spent / budget</th><th className="num">Tickets</th><th className="num">Leads</th></tr></thead>
              <tbody>{(d.recent as Row[]).map((x) => <tr key={x.id} onClick={() => setOpen(x.id)} style={{ cursor: 'pointer' }}><td>{x.title}<small className="muted"> · {x.date}</small></td><td className="num">{x.attended}/{x.confirmed}</td><td className="num">{x.rating ? Number(x.rating).toFixed(1) : '–'}</td><td className="num">{x.nps === null ? '–' : Math.round(x.nps)}</td>
                <td className={`num${x.spent > x.budget && x.budget ? ' neg' : ''}`}>{rands(x.spent)} / {rands(x.budget)}</td><td className="num">{rands(x.revenue)}</td><td className="num">{x.opportunities}</td></tr>)}</tbody></table></div> : <Empty>No past experiences yet.</Empty>}
          </section>
          <section className="card">
            <div className="card-h"><h3>Post-event reports due</h3></div>
            {d.awaitingReview.length ? <div className="rows">{(d.awaitingReview as Row[]).map((x) => <a key={x.id} href="#" onClick={(e) => { e.preventDefault(); setOpen(x.id); }}><Icon name="doc" /><span>{x.title}</span></a>)}</div> : <Empty>All reviewed.</Empty>}
          </section>
        </div>
        {open ? <PlanDrawer id={open} onClose={() => { setOpen(null); state.reload(); }} /> : null}
      </>
    )}</Loaded>
  );
}

const TABS = ['Plan', 'Budget', 'Suppliers', 'Checklist', 'Guests and seating', 'Feedback', 'QÉRA'] as const;

function PlanDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const state = useLoad((api) => api.call<Row>('GET', `/ops/experiences/${id}`), [id]);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Plan');
  return (
    <Drawer kicker="Experience plan" title={state.data?.title ?? 'Experience'} wide onClose={onClose}>
      <nav className="fin-tabs" aria-label="Plan" style={{ flex: "none" }}>{TABS.map((t) => <a key={t} href="#" aria-current={tab === t ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setTab(t); }}>{t}</a>)}</nav>
      <div style={{ marginTop: 16 }}><Loaded state={state}>{(p) => <PlanTab tab={tab} p={p} id={id} reload={state.reload} />}</Loaded></div>
    </Drawer>
  );
}

function PlanTab({ tab, p, id, reload }: { tab: (typeof TABS)[number]; p: Row; id: string; reload: () => void }) {
  const { api } = useAdmin();
  const access = useOpsAccess();
  const { run, pending, error } = useRun();
  const [draft, setDraft] = useState<Row | null>(null);
  const base = `/ops/experiences/${id}`;
  const plan = p.plan ?? {};
  const x = p.experience ?? {};
  const spent = (p.budget as Row[]).reduce((s, l) => s + Number(l.actual ?? l.estimate ?? 0), 0);
  const err = error ? <p className="error" role="alert">{error}</p> : null;
  if (tab === 'Plan') return (
    <form style={{ display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void run(() => api.call('PUT', `${base}/plan`, { concept: f.concept, programme: f.programme, stage: f.stage, dressCode: f.dressCode, runOfShow: f.runOfShow, postEventSummary: f.postEventSummary }), reload); }}>
      <p className="row"><span className="tag plain">{x.startsAt}</span>{x.venue ? <span className="tag plain">{x.venue}</span> : null}<span className="tag plain">Capacity {x.capacity}</span>{Object.entries(p.rsvp as Record<string, number>).map(([k, v]) => <span key={k} className="tag gold">{v} {label(k).toLowerCase()}</span>)}</p>
      <div className="f2">
        <label>Stage<select name="stage" defaultValue={plan.stage ?? 'concept'}>{['concept', 'planning', 'confirmed', 'live', 'completed', 'reviewed'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></label>
        <label>Dress code<input name="dressCode" defaultValue={plan.dressCode ?? x.dressCode ?? ''} /></label>
      </div>
      <label>Concept<textarea name="concept" rows={3} defaultValue={plan.concept ?? ''} /></label>
      <label>Programme<textarea name="programme" rows={3} defaultValue={plan.programme ?? ''} /></label>
      <label>Run of show<textarea name="runOfShow" rows={6} defaultValue={plan.runOfShow ?? ''} placeholder={'18:30 Suppliers arrive\n19:00 Doors; welcome drinks\n…'} /></label>
      <label>Post-event summary<textarea name="postEventSummary" rows={4} defaultValue={plan.postEventSummary ?? ''} /></label>
      {access.planner ? <div className="row"><button className="btn" disabled={pending}>Save the plan</button></div> : null}
      {err}
    </form>
  );
  if (tab === 'Budget') return (
    <div style={{ display: 'grid', gap: 14 }}>
      <form className="row" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void run(() => api.call('PUT', `${base}/plan`, { budgetMinor: cents(f.budget) ?? 0 }), reload); }}>
        <label style={{ flex: 1 }}>Experience budget (R)<input name="budget" inputMode="decimal" defaultValue={plan.budget ? plan.budget / 100 : ''} /></label>
        {access.planner ? <button className="btn sm" disabled={pending}>Set</button> : null}
        {plan.budgetApprovedAt ? <span className="tag ok">Approved by {plan.budgetApprovedBy} on {plan.budgetApprovedAt}</span> : plan.budget ? <span className="tag warn">Awaiting approval</span> : null}
        {plan.budget && !plan.budgetApprovedAt && (access.manage || access.approve) ? <button type="button" className="btn gold sm" disabled={pending} onClick={() => void run(() => api.call('POST', `${base}/approve-budget`), reload)}>Approve the budget</button> : null}
      </form>
      <p className="muted small">The Head of Operations approves up to {rands(p.headOfOperationsLimit)}; above that, executive management. Money is committed only on an approved budget. Spent or committed: <b className={spent > (plan.budget ?? 0) ? 'neg' : ''}>{rands(spent)}</b> of {rands(plan.budget ?? 0)}.</p>
      <div className="tblw"><table><thead><tr><th>Line</th><th className="num">Estimate</th><th className="num">Actual</th><th>Status</th><th /></tr></thead>
        <tbody>{(p.budget as Row[]).map((l) => <tr key={l.id}><td>{label(l.category)} · {l.description}</td><td className="num">{rands(l.estimate)}</td><td className="num">{rands(l.actual)}</td>
          <td><select className="small" value={l.status} onChange={(e) => void run(() => api.call('PATCH', `${base}/budget/${l.id}`, { status: e.target.value }), reload)}>{['estimate', 'committed', 'invoiced', 'paid'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></td>
          <td>{l.status === 'estimate' && access.planner ? <button type="button" className="btn ghost sm" onClick={() => void run(() => api.call('DELETE', `${base}/budget/${l.id}`), reload)}>Remove</button> : <button type="button" className="btn ghost sm" onClick={() => { const v = prompt('Actual amount (R)', l.actual ? String(l.actual / 100) : ''); if (v !== null) void run(() => api.call('PATCH', `${base}/budget/${l.id}`, { actualMinor: cents(v) ?? null }), reload); }}>Actual</button>}</td></tr>)}</tbody></table></div>
      {access.planner ? (
        <form className="row" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); const form = e.currentTarget; void run(() => api.call('POST', `${base}/budget`, { category: f.category, description: f.description, supplierId: f.supplierId || null, estimateMinor: cents(f.estimate) ?? 0 }), () => { form.reset(); reload(); }); }}>
          <select name="category" className="small">{['venue', 'catering', 'beverage', 'entertainment', 'decor', 'photography', 'transport', 'security', 'staffing', 'marketing', 'gifts', 'other'].map((c) => <option key={c} value={c}>{label(c)}</option>)}</select>
          <input name="description" required placeholder="Description" style={{ flex: 1, minWidth: 160 }} />
          <select name="supplierId" className="small" defaultValue=""><option value="">No supplier</option>{(p.suppliers as Row[]).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <input name="estimate" inputMode="decimal" placeholder="Estimate (R)" style={{ width: 130 }} />
          <button className="btn sm" disabled={pending}>Add</button>
        </form>
      ) : null}
      {err}
    </div>
  );
  if (tab === 'Suppliers') return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="tblw"><table><thead><tr><th>Supplier</th><th>Contact</th><th>Arrives</th><th>Status</th></tr></thead>
        <tbody>{(p.suppliers as Row[]).map((s) => <tr key={s.id}><td><b>{s.name}</b><small className="muted"> · {label(s.kind)}</small>{s.notes ? <small className="muted"> · {s.notes}</small> : null}</td><td>{[s.contactName, s.phone, s.email].filter(Boolean).join(' · ')}</td><td>{s.arrivalTime}</td>
          <td><select className="small" value={s.status} onChange={(e) => void run(() => api.call('PATCH', `${base}/suppliers/${s.id}`, { status: e.target.value }), reload)}>{['requested', 'quoted', 'confirmed', 'declined'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></td></tr>)}</tbody></table></div>
      {access.planner ? (
        <form style={{ display: 'grid', gap: 10 }} onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); const form = e.currentTarget; void run(() => api.call('POST', `${base}/suppliers`, { name: f.name, kind: f.kind, contactName: f.contactName, phone: f.phone, email: f.email, arrivalTime: f.arrivalTime, notes: f.notes }), () => { form.reset(); reload(); }); }}>
          <div className="f2">
            <label>Supplier<input name="name" required /></label>
            <label>Kind<select name="kind">{['venue', 'catering', 'beverage', 'entertainment', 'decor', 'photography', 'transport', 'security', 'staffing', 'other'].map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></label>
            <label>Contact<input name="contactName" /></label>
            <label>Phone<input name="phone" /></label>
            <label>Email<input name="email" type="email" /></label>
            <label>Arrival time<input name="arrivalTime" placeholder="17:30" /></label>
          </div>
          <label>Notes<input name="notes" /></label>
          <div className="row"><button className="btn sm" disabled={pending}>Add the supplier</button></div>
        </form>
      ) : null}
      {err}
    </div>
  );
  if (tab === 'Checklist') {
    const phases = ['planning', 'inspection', 'pre_event', 'day_of', 'post_event'];
    return (
      <div style={{ display: 'grid', gap: 14 }}>
        {!p.checklist.length ? <Empty>Save the plan once and the execution checklist is added.</Empty> : null}
        {phases.map((ph) => {
          const items = (p.checklist as Row[]).filter((c) => c.phase === ph);
          return items.length ? <div key={ph}><p className="ops-kick">{label(ph)}</p>{items.map((c) => (
            <label key={c.id} className="check"><input type="checkbox" checked={Boolean(c.doneOn)} disabled={pending} onChange={(e) => void run(() => api.call('PATCH', `${base}/checklist/${c.id}`, { done: e.target.checked }), reload)} />
              <span>{c.item}<small className="muted">{c.dueOn ? ` · by ${c.dueOn}` : ''}{c.doneOn ? ` · done ${c.doneOn}${c.doneBy ? ` by ${c.doneBy}` : ''}` : ''}</small></span></label>
          ))}</div> : null;
        })}
        {access.planner ? (
          <form className="row" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); const form = e.currentTarget; void run(() => api.call('POST', `${base}/checklist`, { phase: f.phase, item: f.item, dueOn: f.dueOn || null }), () => { form.reset(); reload(); }); }}>
            <select name="phase" className="small">{phases.map((ph) => <option key={ph} value={ph}>{label(ph)}</option>)}</select>
            <input name="item" required placeholder="Another item" style={{ flex: 1, minWidth: 180 }} /><input name="dueOn" type="date" aria-label="Due" />
            <button className="btn sm" disabled={pending}>Add</button>
          </form>
        ) : null}
        {err}
      </div>
    );
  }
  if (tab === 'Guests and seating') {
    const seated = new Map((p.seats as Row[]).filter((s) => s.bookingId).map((s) => [s.bookingId, s]));
    return (
      <div style={{ display: 'grid', gap: 14 }}>
        <div className="ops-tables">{(p.tables as Row[]).map((t) => {
          const at = (p.seats as Row[]).filter((s) => s.tableId === t.id);
          return <div key={t.id} className="ops-table"><b>{t.name}</b><small className="muted">{at.length}/{t.seats}</small>{at.map((s) => <span key={s.id} className="row"><small>{s.seatNo ? `${s.seatNo}. ` : ''}{s.name}</small>{access.planner ? <button type="button" className="btn ghost sm" aria-label="Unseat" onClick={() => void run(() => api.call('DELETE', `${base}/seats/${s.id}`), reload)}><Icon name="x" /></button> : null}</span>)}</div>;
        })}</div>
        {access.planner ? (
          <form className="row" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); const form = e.currentTarget; void run(() => api.call('POST', `${base}/tables`, { name: f.name, seats: Number(f.seats) }), () => { form.reset(); reload(); }); }}>
            <input name="name" required placeholder="Table name" /><input name="seats" type="number" min={1} max={40} defaultValue={8} style={{ width: 90 }} /><button className="btn ghost sm" disabled={pending}><Icon name="plus" />Table</button>
          </form>
        ) : null}
        <div className="tblw"><table><thead><tr><th>Guest</th><th>RSVP</th><th>Seat</th><th>Guest relations</th></tr></thead>
          <tbody>{(p.guests as Row[]).map((g) => (
            <tr key={g.bookingId}>
              <td><b>{g.name ?? 'Member'}</b>{g.vip ? <span className="tag gold">VIP</span> : null}<small className="muted"> · {g.memberNumber}{g.company ? ` · ${g.role ? `${g.role}, ` : ''}${g.company}` : ''} · {g.seats} seat(s)</small></td>
              <td><Status value={g.status} /></td>
              <td>{seated.has(g.bookingId) ? <small>{(p.tables as Row[]).find((t) => t.id === seated.get(g.bookingId)!.tableId)?.name}</small> : g.status === 'confirmed' && access.planner && p.tables.length ? (
                <select className="small" defaultValue="" onChange={(e) => { if (e.target.value) void run(() => api.call('POST', `${base}/seats`, { tableId: e.target.value, bookingId: g.bookingId }), reload); }}><option value="">Seat at…</option>{(p.tables as Row[]).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>) : <small className="muted">–</small>}</td>
              <td><GuestNote g={g} onSave={(body) => run(() => api.call('PUT', `${base}/guests`, { bookingId: g.bookingId, ...body }), reload)} disabled={!access.planner} /></td>
            </tr>
          ))}</tbody></table></div>
        {err}
      </div>
    );
  }
  if (tab === 'Feedback') return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="rows">{(p.feedback as Row[]).map((f) => <div key={f.id} className="row"><span className="tag gold">{f.rating}/5</span>{f.recommend !== null ? <span className="tag plain">Recommend {f.recommend}/10</span> : null}<span style={{ flex: 1 }}>{f.comment || <i className="muted">No comment</i>}<small className="muted"> · {f.name || 'Guest'} · {label(f.source)} · {f.created}</small></span></div>)}</div>
      {!p.feedback.length ? <Empty>No feedback yet. Members can leave theirs in the app after the evening; record what guests tell you here.</Empty> : null}
      {access.planner ? (
        <form className="row" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); const form = e.currentTarget; void run(() => api.call('POST', `${base}/feedback`, { guestName: f.guestName, rating: Number(f.rating), recommend: f.recommend ? Number(f.recommend) : null, comment: f.comment }), () => { form.reset(); reload(); }); }}>
          <input name="guestName" placeholder="Guest" /><select name="rating" className="small" defaultValue="5">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}/5</option>)}</select>
          <input name="recommend" type="number" min={0} max={10} placeholder="0–10" style={{ width: 80 }} /><input name="comment" placeholder="What they said" style={{ flex: 1, minWidth: 180 }} />
          <button className="btn sm" disabled={pending}>Record</button>
        </form>
      ) : null}
      {err}
    </div>
  );
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <p className="muted">QÉRA drafts from the plan and the guest list. Edit and approve the draft; guest messages and reminders reach confirmed guests only once you have approved them.</p>
      <div className="row">{(['guest_message', 'reminder', 'post_event_report'] as const).map((k) => <button key={k} type="button" className="btn ghost sm" disabled={pending || !access.planner} onClick={() => void run(async () => setDraft(await api.call<Row>('POST', '/ops/qera/drafts', { kind: k, ref: `experience:${id}` })))}><Icon name="spark" />{label(k)}</button>)}</div>
      {draft ? <DraftEditor draft={draft} onChange={setDraft} /> : null}
      {err}
    </div>
  );
}

function GuestNote({ g, onSave, disabled }: { g: Row; onSave: (b: Row) => Promise<void> | void; disabled: boolean }) {
  return (
    <form className="row" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); void onSave({ vip: f.vip === 'on', dietary: f.dietary, requests: f.requests, hostNote: f.hostNote, opportunity: f.opportunity }); }}>
      <label className="check small"><input type="checkbox" name="vip" defaultChecked={Boolean(g.vip)} disabled={disabled} />VIP</label>
      <input name="dietary" placeholder="Dietary" defaultValue={g.dietary ?? ''} disabled={disabled} style={{ width: 110 }} />
      <input name="requests" placeholder="Requests" defaultValue={g.requests ?? ''} disabled={disabled} style={{ width: 130 }} />
      <input name="hostNote" placeholder="Host note" defaultValue={g.hostNote ?? ''} disabled={disabled} style={{ width: 130 }} />
      <select name="opportunity" className="small" defaultValue={g.opportunity ?? ''} disabled={disabled}><option value="">No lead</option>{['membership', 'partnership', 'sponsorship', 'corporate'].map((o) => <option key={o} value={o}>{label(o)}</option>)}</select>
      {!disabled ? <button className="btn ghost sm">Save</button> : null}
    </form>
  );
}
