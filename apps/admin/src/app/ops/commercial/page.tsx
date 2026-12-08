'use client';

/**
 * The Dealmaker's dashboard (Head of Partnerships & Business Development): the partner CRM and pipeline, proposals and
 * agreements (signed off by executive management), sponsorships, corporate memberships, revenue and commission,
 * international opportunities, and QÉRA's proposals, meeting briefs and follow-ups.
 */
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Go, cents, Empty, formObject, label, OpsHeader, rands, Status, useOpsAccess } from '@/lib/ops';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const KINDS = ['partnership', 'sponsorship', 'corporate_membership', 'maison_retail', 'international', 'brand_activation', 'listing'];
const STAGES = ['prospect', 'qualified', 'proposal', 'negotiation', 'awaiting_approval', 'won', 'lost', 'dormant'];

export default function CommercialPage() { return <Suspense><Commercial /></Suspense>; }

function Commercial() {
  const state = useLoad((api) => api.call<Row>('GET', '/ops/commercial'));
  const access = useOpsAccess();
  const params = useSearchParams();
  const [open, setOpen] = useState<string | null>(params.get('open'));
  const [adding, setAdding] = useState(false);
  const [money, setMoney] = useState<'revenue' | 'plan' | null>(null);
  return (
    <Loaded state={state}>{(d) => {
      const live = (d.pipeline as Row[]).filter((p) => !['won', 'lost', 'dormant'].includes(p.stage));
      const sum = (rows: Row[], k: string) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
      const sponsorship = (d.revenue as Row[]).find((r) => r.kind === 'sponsorship');
      return (
        <>
          <OpsHeader kick="The Dealmaker" title="Partnerships and business development" lede="Every relationship should create value, every partnership should strengthen the ecosystem and every commercial opportunity should contribute to sustainable growth."
            actions={<>{access.revenue ? <button type="button" className="btn ghost sm" onClick={() => setMoney('revenue')}><Icon name="card" />Record revenue received</button> : null}{access.dealer ? <button type="button" className="btn gold sm" onClick={() => setAdding(true)}><Icon name="plus" />New opportunity</button> : null}</>} />
          <div className="grid g4 kpis">
            <div className="kpi"><span className="lb"><Icon name="chart" />Pipeline</span><span className="v fin-v">{rands(sum(live, 'weighted'))}</span><span className="d">weighted · {sum(live, 'n')} open · {rands(sum(live, 'value'))} total</span></div>
            <div className="kpi"><span className="lb"><Icon name="trend" />Revenue this year</span><span className="v fin-v">{rands(sum(d.revenue, 'year'))}</span><span className="d">{rands(sum(d.revenue, 'month'))} this month · commission {rands(sum(d.revenue, 'commission'))}</span></div>
            <div className="kpi"><span className="lb"><Icon name="star" />Sponsorship secured</span><span className="v fin-v">{rands(sponsorship?.year ?? 0)}</span><span className="d">Conversion {d.conversion === null ? '–' : `${d.conversion}%`} of proposals</span></div>
            <Go perms={['admin.members.manage']} className="kpi" href="/membership/corporate"><span className="lb"><Icon name="building" />Partners and corporates</span><span className="v">{d.partners.live ?? 0}</span><span className="d">{d.partners.privileges ?? 0} privileges · {d.corporate.active ?? 0} corporate accounts · {d.partners.renewalsDue ?? 0} renewals due</span></Go>
          </div>

          <section className="card">
            <div className="card-h"><h3>Pipeline</h3><span className="tag plain">Agreements are signed by executive management</span></div>
            <div className="ops-board">{STAGES.filter((s) => s !== 'dormant').map((s) => {
              const rows = (d.opportunities as Row[]).filter((o) => o.stage === s);
              return (
                <div key={s} className="ops-col"><p className="ops-kick">{label(s)} · {rows.length}</p>
                  {rows.map((o) => <button type="button" key={o.id} className="ops-card" onClick={() => setOpen(o.id)}><b>{o.name}</b><small>{label(o.kind)} · {[o.city, o.country].filter(Boolean).join(', ')}</small><small>{rands(o.value)} · {o.probability}%</small>{o.nextStepOn ? <small className={o.nextStepOn < new Date().toISOString().slice(0, 10) ? 'neg' : 'muted'}>Next: {o.nextStepOn}</small> : null}</button>)}
                </div>
              );
            })}</div>
          </section>

          <div className="grid g3">
            <section className="card">
              <div className="card-h"><h3>Follow-ups this week</h3></div>
              {d.followUps.length ? <div className="rows">{(d.followUps as Row[]).map((f) => <a key={f.id} href="#" onClick={(e) => { e.preventDefault(); setOpen(f.opportunityId); }}><Icon name="bell" /><span>{f.name}<small className="muted"> · {f.summary} · {f.dueOn}</small></span></a>)}</div> : <Empty>Nothing due.</Empty>}
            </section>
            <section className="card">
              <div className="card-h"><h3>New markets</h3></div>
              {d.markets.length ? <div className="rows">{(d.markets as Row[]).map((m) => <div key={`${m.country}${m.city}`} className="row"><Icon name="globe" /><span style={{ flex: 1 }}>{m.city || m.country}<small className="muted"> {m.city ? m.country : ''}</small></span><span className="tag plain">{m.n} · {rands(m.value)}</span></div>)}</div> : <Empty>Johannesburg, Durban, London, Paris, Los Angeles, Dubai, Monaco, Barcelona: none in the pipeline yet.</Empty>}
            </section>
            <section className="card">
              <div className="card-h"><h3>Commission</h3>{access.hr || access.dealer || access.approve ? <button type="button" className="btn ghost sm" onClick={() => setMoney('plan')}>Propose a plan</button> : null}</div>
              <p className="muted small">On qualifying commercial revenue actually received; percentages approved separately by executive management, paid through payroll.</p>
              {(d.commissionPlans as Row[]).map((p) => <CommissionPlan key={p.id} p={p} onDone={state.reload} />)}
            </section>
          </div>
          {adding ? <OpportunityDrawer onClose={() => setAdding(false)} onDone={() => { setAdding(false); state.reload(); }} /> : null}
          {open ? <OpportunityDrawer id={open} onClose={() => setOpen(null)} onDone={state.reload} /> : null}
          {money ? <MoneyDrawer kind={money} opportunities={d.opportunities} onClose={() => setMoney(null)} onDone={() => { setMoney(null); state.reload(); }} /> : null}
        </>
      );
    }}</Loaded>
  );
}

function CommissionPlan({ p, onDone }: { p: Row; onDone: () => void }) {
  const { api } = useAdmin();
  const access = useOpsAccess();
  const { run, pending, error } = useRun();
  const rates = typeof p.rates === 'string' ? JSON.parse(p.rates) : p.rates;
  return (
    <div className="ops-brief">
      <p className="row"><Status value={p.status} /><small className="muted">from {p.effectiveFrom}</small>{p.status === 'proposed' && access.approve ? <button type="button" className="btn sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/ops/commission-plans/${p.id}/approve`), onDone)}>Approve</button> : null}</p>
      <small>{Object.entries(rates).map(([k, v]) => `${label(k)} ${v}%`).join(' · ')}</small>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}

function OpportunityDrawer({ id, onClose, onDone }: { id?: string; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const access = useOpsAccess();
  const o = useLoad((a) => (id ? a.call<Row>('GET', `/ops/opportunities/${id}`) : Promise.resolve({} as Row)), [id]);
  const { run, pending, error } = useRun();
  const [draft, setDraft] = useState<Row | null>(null);
  const done = () => { o.reload(); onDone(); };
  return (
    <Drawer kicker={id ? 'Opportunity' : 'Commercial'} title={id ? (o.data?.name ?? 'Opportunity') : 'New opportunity'} wide onClose={onClose}
      footer={<>{id && o.data?.stage === 'awaiting_approval' && access.approve ? <><button type="button" className="btn ghost" disabled={pending} onClick={() => void run(() => api.call('POST', `/ops/opportunities/${id}/decision`, { decision: 'return', note: 'More to negotiate.' }), done)}>Return</button><button type="button" className="btn gold" disabled={pending} onClick={() => void run(() => api.call('POST', `/ops/opportunities/${id}/decision`, { decision: 'approve' }), done)}>Approve the agreement</button></> : null}
        <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Close</button>{access.dealer ? <button className="btn" form="opp" disabled={pending}>Save</button> : null}</>}>
      <Loaded state={o}>{(r) => (
        <div style={{ display: 'grid', gap: 16 }}>
          <form id="opp" style={{ display: 'grid', gap: 14 }} onSubmit={(e) => {
            e.preventDefault();
            const f = formObject(e.currentTarget);
            const body = { name: f.name, kind: f.kind, sector: f.sector, city: f.city, country: f.country, contactName: f.contactName, contactRole: f.contactRole, contactEmail: f.contactEmail, stage: f.stage, valueMinor: cents(f.value) ?? 0, probability: Number(f.probability || 10),
              memberBenefit: f.memberBenefit, benefitValueMinor: cents(f.benefitValue) ?? 0, nextStep: f.nextStep, nextStepOn: f.nextStepOn || null, renewalOn: f.renewalOn || null, lostReason: f.lostReason };
            void run(() => api.call(id ? 'PATCH' : 'POST', `/ops/opportunities${id ? `/${id}` : ''}`, body), id ? done : onDone);
          }}>
            {r.stage === 'won' ? <p className="tag ok">Approved by {r.approvedBy ?? 'executive management'}</p> : null}
            <div className="f2">
              <label>Organisation<input name="name" required defaultValue={r.name ?? ''} /></label>
              <label>Kind<select name="kind" defaultValue={r.kind ?? 'partnership'}>{KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select></label>
              <label>Sector<input name="sector" placeholder="Hotel, estate, airline, automotive…" defaultValue={r.sector ?? ''} /></label>
              <label>Stage<select name="stage" defaultValue={r.stage ?? 'prospect'}>{STAGES.filter((s) => s !== 'won' || r.stage === 'won').map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></label>
              <label>City<input name="city" defaultValue={r.city ?? ''} /></label>
              <label>Country<input name="country" defaultValue={r.country ?? 'South Africa'} /></label>
              <label>Contact<input name="contactName" defaultValue={r.contact_name ?? ''} /></label>
              <label>Their role<input name="contactRole" defaultValue={r.contact_role ?? ''} /></label>
              <label>Email<input name="contactEmail" type="email" defaultValue={r.contact_email ?? ''} /></label>
              <label>Expected annual value (R)<input name="value" inputMode="decimal" defaultValue={r.valueMinor ? r.valueMinor / 100 : ''} /></label>
              <label>Probability (%)<input name="probability" type="number" min={0} max={100} defaultValue={r.probability ?? 10} /></label>
              <label>Member benefit value (R)<input name="benefitValue" inputMode="decimal" defaultValue={r.benefitValueMinor ? r.benefitValueMinor / 100 : ''} /></label>
            </div>
            <label>Privilege for members<input name="memberBenefit" defaultValue={r.member_benefit ?? ''} /></label>
            <div className="f2">
              <label>Next step<input name="nextStep" defaultValue={r.next_step ?? ''} /></label>
              <label>By<input name="nextStepOn" type="date" defaultValue={r.nextStepOn ?? ''} /></label>
              <label>Renewal<input name="renewalOn" type="date" defaultValue={r.renewalOn ?? ''} /></label>
              <label>If lost, why<input name="lostReason" defaultValue={r.lost_reason ?? ''} /></label>
            </div>
            {error ? <p className="error" role="alert">{error}</p> : null}
          </form>
          {id ? (
            <>
              {access.dealer ? (
                <div className="row">
                  {(['proposal', 'meeting_brief', 'follow_up'] as const).map((k) => <button key={k} type="button" className="btn ghost sm" disabled={pending} onClick={() => void run(async () => setDraft(await api.call<Row>('POST', '/ops/qera/drafts', { kind: k, ref: `opportunity:${id}` })))}><Icon name="spark" />QÉRA {label(k).toLowerCase()}</button>)}
                </div>
              ) : null}
              {draft ? <div className="ops-brief"><p className="ops-kick">QÉRA draft · review before using</p><b>{draft.title}</b><pre className="ops-draft">{draft.body}</pre></div> : null}
              {access.dealer ? (
                <form className="row" onSubmit={(e) => { e.preventDefault(); const f = formObject(e.currentTarget); const form = e.currentTarget; void run(() => api.call('POST', `/ops/opportunities/${id}/activities`, { kind: f.kind, summary: f.summary, dueOn: f.dueOn || null }), () => { form.reset(); o.reload(); }); }}>
                  <select name="kind" className="small" defaultValue="note">{['note', 'call', 'meeting', 'email', 'proposal', 'hosted', 'follow_up'].map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
                  <input name="summary" required placeholder="What happened, or what to follow up" style={{ flex: 1, minWidth: 200 }} />
                  <input name="dueOn" type="date" aria-label="Follow-up date" />
                  <button className="btn sm" disabled={pending}>Add</button>
                </form>
              ) : null}
              <div className="rows">{(r.activities as Row[]).map((a) => <div key={a.id} className="row"><span className="tag plain">{label(a.kind)}</span><span style={{ flex: 1 }}>{a.summary}<small className="muted"> · {a.created}{a.by ? ` · ${a.by}` : ''}{a.dueOn ? ` · due ${a.dueOn}` : ''}</small></span>{!a.done && access.dealer ? <button type="button" className="btn ghost sm" onClick={() => void run(() => api.call('POST', `/ops/activities/${a.id}/done`), o.reload)}>Done</button> : null}</div>)}</div>
              {(r.revenue as Row[]).length ? <div className="tblw"><table><thead><tr><th>Revenue received</th><th className="num">Amount</th><th className="num">Commission</th></tr></thead><tbody>{(r.revenue as Row[]).map((x) => <tr key={x.id}><td>{x.receivedOn} · {x.description}</td><td className="num">{rands(x.amount)}</td><td className="num">{rands(x.commission)}</td></tr>)}</tbody></table></div> : null}
            </>
          ) : null}
        </div>
      )}</Loaded>
    </Drawer>
  );
}

function MoneyDrawer({ kind, opportunities, onClose, onDone }: { kind: 'revenue' | 'plan'; opportunities: Row[]; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const people = useLoad((a) => (kind === 'plan' ? a.call<Row[]>('GET', '/hr/employees?status=current').catch(() => []) : Promise.resolve([])), [kind]);
  return (
    <Drawer kicker="Commercial" title={kind === 'revenue' ? 'Revenue received' : 'Propose a commission plan'} onClose={onClose}
      footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="money" disabled={pending}>{kind === 'revenue' ? 'Record' : 'Propose'}</button></>}>
      <form id="money" style={{ display: 'grid', gap: 14 }} onSubmit={(e) => {
        e.preventDefault();
        const f = formObject(e.currentTarget);
        if (kind === 'revenue') void run(() => api.call('POST', '/ops/revenue', { opportunityId: f.opportunityId || null, kind: f.kind, description: f.description, receivedOn: f.receivedOn, amountMinor: cents(f.amount) ?? 0, qualifying: f.qualifying === 'on' }), onDone);
        else void run(() => api.call('POST', '/ops/commission-plans', { employeeId: f.employeeId || null, effectiveFrom: f.effectiveFrom, note: f.note, rates: Object.fromEntries(KINDS.filter((k) => f[`r_${k}`]).map((k) => [k, Number(f[`r_${k}`])])) }), onDone);
      }}>
        {kind === 'revenue' ? (
          <>
            <label>Opportunity<select name="opportunityId" defaultValue=""><option value="">None</option>{opportunities.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <div className="f2">
              <label>Kind<select name="kind">{KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select></label>
              <label>Received on<input name="receivedOn" type="date" required /></label>
            </div>
            <label>Description<input name="description" required /></label>
            <label>Amount received (R)<input name="amount" inputMode="decimal" required /></label>
            <label className="check"><input type="checkbox" name="qualifying" defaultChecked />Qualifies for commission</label>
            <p className="muted small">Recorded by Finance or Operations once the money is in the bank; commission follows the approved plan.</p>
          </>
        ) : (
          <>
            <label>For<select name="employeeId" defaultValue=""><option value="">The position (Head of Partnerships)</option>{(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select></label>
            <label>Effective from<input name="effectiveFrom" type="date" required /></label>
            <div className="f2">{KINDS.map((k) => <label key={k}>{label(k)} (%)<input name={`r_${k}`} type="number" min={0} max={50} step="0.5" /></label>)}</div>
            <label>Note<input name="note" /></label>
            <p className="muted small">Executive management approves the percentages separately; nobody approves their own.</p>
          </>
        )}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
