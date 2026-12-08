'use client';

/** Campaigns and promotional codes, and distribution partners with their links, codes and commission statements. */
import { Fragment, useState } from 'react';
import { AFFILIATE_KINDS, CAMPAIGN_KINDS, formatMoney, MEMBERSHIP_CATEGORIES, MEMBERSHIP_CATEGORY_COPY, PRODUCT_STATUS_LABEL } from '@quintara/domain';
import type { Affiliate, Campaign } from '@quintara/domain';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

const KIND: Record<string, string> = { percent_off: '% off', fixed_off: 'Rand off', extra_credits: 'Extra credits (cents)', extra_days: 'Extra days', upgrade_credit: 'Upgrade credit (cents)' };

function Statement({ id }: { id: string }) {
  const { api } = useAdmin();
  const s = useLoad((a) => a.call<{ id: string; product: string; saleMinor: number; commissionMinor: number; currency: string; status: string; at: string }[]>('GET', `/membership/affiliates/${id}/statement`), [id]);
  const { run, pending } = useRun();
  return <Loaded state={s}>{(rows) => rows.length ? <table><tbody>{rows.map((r) => <tr key={r.id}><td>{new Date(r.at).toLocaleDateString('en-ZA')}</td><td>{r.product}</td><td className="num">{formatMoney(r.saleMinor, r.currency)}</td><td className="num">{formatMoney(r.commissionMinor, r.currency)}</td><td>{r.status}</td>
    <td>{r.status === 'pending' ? <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/membership/commissions/${r.id}`, { status: 'approved' }), s.reload)}>Approve</button> : r.status === 'approved' ? <button className="btn ghost sm" disabled={pending} onClick={() => void run(() => api.call('POST', `/membership/commissions/${r.id}`, { status: 'paid' }), s.reload)}>Mark paid</button> : null}</td></tr>)}</tbody></table> : <p className="note">No sales yet.</p>}</Loaded>;
}

export default function CampaignsPage() {
  const { api } = useAdmin();
  const camps = useLoad((a) => a.call<{ campaigns: Campaign[]; canApprove: boolean }>('GET', '/membership/campaigns'), []);
  const affs = useLoad((a) => a.call<{ affiliates: Affiliate[]; canApprove: boolean }>('GET', '/membership/affiliates'), []);
  const { run, pending, error } = useRun();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <div className="ph"><div><p className="kick">Membership</p><h1>Campaigns and distribution</h1><p className="lede">Seasonal campaigns, codes and distribution partners. Each needs management’s approval before it works; any change returns a campaign to draft.</p></div></div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="two">
        <section className="card">
          <div className="card-h"><h3>New campaign</h3></div>
          <form className="form" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); const cats = MEMBERSHIP_CATEGORIES.filter((c) => f.get(`c-${c}`) === 'on');
            void run(() => api.call('POST', '/membership/campaigns', { name: f.get('name'), code: String(f.get('code') ?? '').trim() || null, kind: f.get('kind'), value: Number(f.get('value')), categories: cats, startsAt: f.get('from') ? new Date(String(f.get('from'))).toISOString() : null, endsAt: f.get('to') ? new Date(String(f.get('to'))).toISOString() : null, maxUses: Number(f.get('max')) || null, partnerFunded: f.get('pf') === 'on' }).then(() => form.reset()), camps.reload); }}>
            <label>Name<input name="name" required placeholder="Summer arrivals" /></label>
            <label>Code (optional)<input name="code" placeholder="SUMMER10" /></label>
            <label>Kind<select name="kind">{CAMPAIGN_KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select></label>
            <label>Value<input name="value" inputMode="decimal" required /></label>
            <label>From<input name="from" type="date" /></label><label>Until<input name="to" type="date" /></label>
            <label>Uses at most<input name="max" inputMode="numeric" /></label>
            <label className="row"><input type="checkbox" name="pf" /> Partner-funded</label>
            <fieldset style={{ gridColumn: '1 / -1' }}><legend>Applies to</legend><div className="row wrap">{MEMBERSHIP_CATEGORIES.filter((c) => c !== 'access' && c !== 'private').map((c) => <label key={c} className="row small"><input type="checkbox" name={`c-${c}`} /> {MEMBERSHIP_CATEGORY_COPY[c].name}</label>)}</div></fieldset>
            <div className="row"><button className="btn sm" disabled={pending}>Create as draft</button></div>
          </form>
        </section>
        <section className="card">
          <div className="card-h"><h3>Campaigns</h3></div>
          <Loaded state={camps}>{({ campaigns, canApprove }) => campaigns.length ? <table><tbody>{campaigns.map((c) => <tr key={c.id}><td>{c.name}<div className="muted small">{c.code ?? 'no code'} · {KIND[c.kind]} {c.value} · used {c.uses}{c.maxUses ? `/${c.maxUses}` : ''}</div></td><td>{PRODUCT_STATUS_LABEL[c.status]}</td>
            <td>{canApprove ? <select aria-label="Status" value={c.status} disabled={pending} onChange={(e) => void run(() => api.call('POST', `/membership/campaigns/${c.id}/status`, { status: e.target.value }), camps.reload)}><option value="draft">Draft</option><option value="approved">Approved</option><option value="active">Active</option><option value="retired">Retired</option></select> : null}</td></tr>)}</tbody></table> : <p className="note">No campaigns.</p>}</Loaded>
        </section>
      </div>
      <section className="card">
        <div className="card-h"><h3>Distribution partners</h3></div>
        <form className="form" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); void run(() => api.call('POST', '/membership/affiliates', { name: f.get('name'), kind: f.get('kind'), code: String(f.get('code')).toUpperCase(), email: f.get('email'), commissionType: f.get('ct'), commissionValue: Number(f.get('cv')) * (f.get('ct') === 'fixed' ? 100 : 1) }).then(() => form.reset()), affs.reload); }}>
          <label>Name<input name="name" required placeholder="The Atlantic Hotel" /></label>
          <label>Kind<select name="kind">{AFFILIATE_KINDS.map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}</select></label>
          <label>Code<input name="code" required placeholder="ATLANTIC" /></label>
          <label>Email<input name="email" type="email" /></label>
          <label>Commission<select name="ct"><option value="percent">Percentage</option><option value="fixed">Fixed (Rand)</option></select></label>
          <label>Value<input name="cv" inputMode="decimal" required /></label>
          <div className="row"><button className="btn sm" disabled={pending}>Add as draft</button></div>
        </form>
        <Loaded state={affs}>{({ affiliates, canApprove }) => <table><thead><tr><th>Partner</th><th>Link and code</th><th>Sales</th><th>Commission</th><th>Status</th><th /></tr></thead><tbody>{affiliates.map((a) => <Fragment key={a.id}>
          <tr key={a.id}><td>{a.name}<div className="muted small">{a.kind.replace('_', ' ')} · {a.commissionType === 'percent' ? `${a.commissionValue}%` : formatMoney(a.commissionValue, 'ZAR')}</div></td><td className="small">{a.code}<div className="muted">{a.link}</div></td><td className="num">{a.sales} · {formatMoney(a.revenueMinor, 'ZAR')}</td><td className="num">{formatMoney(a.commissionMinor, 'ZAR')}<div className="muted small">{formatMoney(a.outstandingMinor, 'ZAR')} outstanding</div></td>
            <td>{canApprove ? <select aria-label="Status" value={a.status} disabled={pending} onChange={(e) => void run(() => api.call('POST', `/membership/affiliates/${a.id}/status`, { status: e.target.value }), affs.reload)}><option value="draft">Draft</option><option value="active">Active</option><option value="suspended">Suspended</option></select> : a.status}</td>
            <td><button className="btn ghost sm" onClick={() => setOpen(open === a.id ? null : a.id)}>Statement</button></td></tr>
          {open === a.id ? <tr key={`${a.id}-s`}><td colSpan={6}><Statement id={a.id} /></td></tr> : null}
        </Fragment>)}</tbody></table>}</Loaded>
      </section>
    </>
  );
}
