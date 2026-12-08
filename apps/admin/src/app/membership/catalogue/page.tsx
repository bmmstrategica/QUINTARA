'use client';

/**
 * The membership catalogue: every category and package, its price, duration, credits, admission and benefits.
 * Edits are versioned; only management approves and puts a package on sale. Sales channels are switched on under
 * QÉRA releases. The conversion incentive is set here.
 */
import { Fragment, useState } from 'react';
import { ENTITLEMENT_KEYS, ENTITLEMENT_LABEL, formatMoney, MEMBERSHIP_ADMISSION_LABEL, MEMBERSHIP_CATEGORY_COPY, PRODUCT_STATUS_LABEL } from '@quintara/domain';
import type { MembershipProduct } from '@quintara/domain';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

const TAG = { draft: 'plain', approved: 'gold', active: 'ok', retired: 'bad' } as const;

function Editor({ p, canApprove, done }: { p: MembershipProduct; canApprove: boolean; done: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const versions = useLoad((a) => a.call<{ version: number; status: string; note: string; changedAt: string; priceMinor: number | null; by: string }[]>('GET', `/membership/products/${p.id}/versions`), [p.id]);
  const [ents, setEnts] = useState(p.entitlements);
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const n = (k: string) => { const v = String(f.get(k) ?? '').trim(); return v === '' ? null : Number(v); };
      void run(() => api.call('PUT', `/membership/products/${p.id}`, {
        name: f.get('name'), line: f.get('line'), description: f.get('description'), billing: f.get('billing'), durationDays: n('days'), priceMinor: n('price') === null ? null : Math.round(n('price')! * 100),
        creditsMinor: Math.round((n('credits') ?? 0) * 100), creditDays: n('creditDays') ?? 0, admission: f.get('admission'),
        group: p.group ? { couple: n('couple'), family: n('family'), extraAdult: n('extra'), maxDependants: n('deps') ?? 2 } : null,
        benefits: String(f.get('benefits') ?? '').split('\n').map((x) => x.trim()).filter((x) => x.length >= 2), entitlements: ents,
        effectiveFrom: f.get('from') ? new Date(String(f.get('from'))).toISOString() : null, note: f.get('note'),
      }), done); }}>
      <label>Name<input name="name" defaultValue={p.name} /></label>
      <label>Line<input name="line" defaultValue={p.line} /></label>
      <label style={{ gridColumn: '1 / -1' }}>Description<textarea name="description" rows={2} defaultValue={p.description} /></label>
      <label>Billing<select name="billing" defaultValue={p.billing}><option value="free">Complimentary</option><option value="month">Monthly</option><option value="year">Annual</option><option value="prepaid">Prepaid, fixed term</option></select></label>
      <label>Duration (days)<input name="days" inputMode="numeric" defaultValue={p.durationDays ?? ''} /></label>
      <label>Price ({p.currency})<input name="price" inputMode="decimal" defaultValue={p.priceMinor === null ? '' : p.priceMinor / 100} placeholder="Not set" /></label>
      <label>Lifestyle credits ({p.currency})<input name="credits" inputMode="decimal" defaultValue={p.creditsMinor / 100} /></label>
      <label>Admission<select name="admission" defaultValue={p.admission}>{Object.entries(MEMBERSHIP_ADMISSION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {p.group ? <>
        <label>Couple (× individual)<input name="couple" inputMode="decimal" defaultValue={p.group.couple ?? ''} /></label>
        <label>Family (× individual)<input name="family" inputMode="decimal" defaultValue={p.group.family ?? ''} /></label>
        <label>Each additional adult (× individual)<input name="extra" inputMode="decimal" defaultValue={p.group.extraAdult ?? ''} /></label>
        <label>Dependants up to<input name="deps" inputMode="numeric" defaultValue={p.group.maxDependants} /></label>
      </> : null}
      <label style={{ gridColumn: '1 / -1' }}>Benefits, one per line<textarea name="benefits" rows={5} defaultValue={p.benefits.join('\n')} /></label>
      <fieldset style={{ gridColumn: '1 / -1' }}><legend>Entitlements (checked on the server)</legend>
        <div className="row wrap">{ENTITLEMENT_KEYS.map((k) => <label key={k} className="row small"><input type="checkbox" checked={Boolean(ents[k])} onChange={(e) => { const n = { ...ents }; if (e.target.checked) n[k] = { type: 'unlimited' }; else delete n[k]; setEnts(n); }} /> {ENTITLEMENT_LABEL[k]}</label>)}</div>
      </fieldset>
      <label>Applies from<input name="from" type="datetime-local" /></label>
      <label>Reason for the change<input name="note" maxLength={300} placeholder="Launch pricing approved on…" /></label>
      <div className="row"><button className="btn sm" disabled={pending}>Save as version {p.version + 1}</button>{!canApprove && p.status !== 'draft' ? <span className="muted small">Saving returns it to draft for approval.</span> : null}</div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <details style={{ gridColumn: '1 / -1' }}><summary className="small">History</summary><Loaded state={versions}>{(vs) => <ul className="small muted">{vs.map((v, i) => <li key={i}>v{v.version} · {v.status} · {v.priceMinor === null ? 'no price' : formatMoney(v.priceMinor, p.currency)} · {new Date(v.changedAt).toLocaleString('en-ZA')} · {v.by}{v.note ? ` · ${v.note}` : ''}</li>)}</ul>}</Loaded></details>
    </form>
  );
}

export default function CataloguePage() {
  const { api } = useAdmin();
  const list = useLoad((a) => a.call<{ products: MembershipProduct[]; canApprove: boolean }>('GET', '/membership/products'), []);
  const settings = useLoad((a) => a.call<{ conversionPct: number; conversionDays: number; conversionStatus: string; canApprove: boolean }>('GET', '/membership/settings'), []);
  const { run, pending, error } = useRun();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <div className="ph"><div><p className="kick">Membership</p><h1>Catalogue</h1><p className="lede">Prices, credits, benefits, entitlements and admission for every package. A package is sold only when it is approved, on sale here, and its channel is released under QÉRA releases.</p></div></div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <Loaded state={list}>{({ products, canApprove }) => <>{(['access', 'plus', 'passport', 'private_residency', 'private', 'corporate'] as const).map((cat) => (
        <section key={cat} className="card">
          <div className="card-h"><h3>{MEMBERSHIP_CATEGORY_COPY[cat].name}</h3><span className="muted small">{MEMBERSHIP_CATEGORY_COPY[cat].line}</span></div>
          <table>
            <thead><tr><th>Package</th><th>Price</th><th>Term</th><th>Credits</th><th>Status</th><th /></tr></thead>
            <tbody>{products.filter((p) => p.category === cat).map((p) => <Fragment key={p.id}>
              <tr key={p.id}>
                <td>{p.name}<div className="muted small">{MEMBERSHIP_ADMISSION_LABEL[p.admission]} · v{p.version}{p.approvedBy ? ` · approved by ${p.approvedBy}` : ''}</div></td>
                <td>{p.billing === 'free' ? 'Complimentary' : p.priceMinor === null ? '—' : formatMoney(p.priceMinor, p.currency)}{p.billing === 'month' ? ' / month' : p.billing === 'year' ? ' / year' : ''}</td>
                <td>{p.durationDays ? `${p.durationDays} days` : '—'}</td><td>{p.creditsMinor ? formatMoney(p.creditsMinor, p.currency) : '—'}</td>
                <td><span className={`tag ${TAG[p.status]}`}>{PRODUCT_STATUS_LABEL[p.status]}</span></td>
                <td className="num">
                  <button className="btn ghost sm" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Close' : 'Edit'}</button>
                  {canApprove && p.key !== 'access' ? <select aria-label={`Status of ${p.name}`} value={p.status} disabled={pending} onChange={(e) => void run(() => api.call('POST', `/membership/products/${p.id}/status`, { status: e.target.value }), list.reload)}>
                    <option value="draft">Draft</option><option value="approved">Approved</option><option value="active">On sale</option><option value="retired">Retired</option></select> : null}
                </td>
              </tr>
              {open === p.id ? <tr key={`${p.id}-e`}><td colSpan={6}><Editor p={p} canApprove={canApprove} done={() => { list.reload(); }} /></td></tr> : null}
            </Fragment>)}</tbody>
          </table>
        </section>
      ))}</>}</Loaded>
      <section className="card">
        <div className="card-h"><h3>Conversion incentive</h3><span className="muted small">Passport to annual Private membership</span></div>
        <Loaded state={settings}>{(s) => (
          <form className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => api.call('PUT', '/membership/settings', { conversionPct: Number(f.get('pct')), conversionDays: Number(f.get('days')), conversionStatus: f.get('status') }), settings.reload); }}>
            <label>Share of the last Passport fee (%)<input name="pct" type="number" min={0} max={100} defaultValue={s.conversionPct} disabled={!s.canApprove} /></label>
            <label>Within days of the Passport ending<input name="days" type="number" min={0} max={365} defaultValue={s.conversionDays} disabled={!s.canApprove} /></label>
            <label>Status<select name="status" defaultValue={s.conversionStatus} disabled={!s.canApprove}><option value="draft">Draft (not offered)</option><option value="active">Active</option></select></label>
            <p className="muted small" style={{ gridColumn: '1 / -1' }}>When active, the eligible amount appears on the person’s record for the committee to apply as a discount on approval.</p>
            {s.canApprove ? <div className="row"><button className="btn sm" disabled={pending}>Save</button></div> : null}
          </form>
        )}</Loaded>
      </section>
    </>
  );
}
