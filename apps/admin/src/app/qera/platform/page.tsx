'use client';

/**
 * QÉRA releases: each part of the platform switched on for everyone, for members, or for staff only, and the Visitor
 * Pass products, which are not sold until management approves a price and turns the Visitor Pass on.
 */
import type { FeatureFlag, PassProduct } from '@quintara/domain';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

const LABEL: Record<string, string> = { city_intel: 'City Intelligence', onboarding: 'Personas and onboarding', life_manager: 'Life Manager', daily: 'QÉRA Daily', journey: 'QÉRA Journey', landing: 'QÉRA Landing', work_anywhere: 'Work Anywhere', resolve: 'QÉRA Resolve', command: 'QÉRA Command', visitor_pass: 'Visitor Pass', membership_catalogue: 'New membership pages', plus_sales: 'Sell Quintara Plus', passport_sales: 'Sell Quintara Passport', residency_sales: 'Private Residency payments', lifestyle_credits: 'Lifestyle credit wallet', affiliates: 'Distribution partners' };

export default function PlatformPage() {
  const { api } = useAdmin();
  const flags = useLoad((a) => a.call<FeatureFlag[]>('GET', '/qera/features'), []);
  const passes = useLoad((a) => a.call<{ products: PassProduct[]; canApprove: boolean }>('GET', '/qera/passes'), []);
  const { run, pending, error } = useRun();
  return (
    <>
      <div className="ph"><div><p className="kick">Intelligence</p><h1>Releases and features</h1><p className="lede">Release each part on its own: to staff first, then members, then everyone. Safety information is always open to everyone and has no switch. Existing plans and prices are unchanged.</p></div></div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <section className="card">
        <div className="card-h"><span className="mark"><Icon name="key" /></span><h3>Features</h3></div>
        <Loaded state={flags}>{(list) => (
          <table>
            <thead><tr><th>Feature</th><th>On</th><th>Who</th></tr></thead>
            <tbody>{list.map((f) => (
              <tr key={f.key}>
                <td>{LABEL[f.key] ?? f.key}<div className="muted small">{f.note}</div></td>
                <td><label className="row"><input type="checkbox" checked={f.enabled} disabled={pending} onChange={(e) => void run(() => api.call('PATCH', `/qera/features/${f.key}`, { enabled: e.target.checked }), flags.reload)} /> {f.enabled ? 'On' : 'Off'}</label></td>
                <td><select value={f.audience} disabled={pending} onChange={(e) => void run(() => api.call('PATCH', `/qera/features/${f.key}`, { audience: e.target.value }), flags.reload)}><option value="staff">Staff only</option><option value="members">Members</option><option value="everyone">Everyone</option></select></td>
              </tr>
            ))}</tbody>
          </table>
        )}</Loaded>
      </section>
      <section className="card">
        <div className="card-h"><span className="mark"><Icon name="card" /></span><h3>Visitor Pass</h3><span className="tag plain">subject to commercial approval</span></div>
        <p className="muted small">Prepare each pass here. A price and management approval are needed before a pass can be made active, and visitors see passes only when the Visitor Pass feature is on for everyone. Partner privileges inside a pass must be agreed with each partner first.</p>
        <Loaded state={passes}>{({ products, canApprove }) => (
          <div className="two">{products.map((p) => (
            <form key={p.id} className="form card" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const price = String(f.get('price') ?? '');
              void run(() => api.call('PUT', `/qera/passes/${p.id}`, { name: f.get('name'), priceMinor: price ? Math.round(Number(price) * 100) : null, inclusions: String(f.get('inc') ?? '').split('\n').map((x) => x.trim()).filter((x) => x.length >= 2), status: f.get('status') }), passes.reload); }}>
              <label style={{ gridColumn: '1 / -1' }}>Name<input name="name" defaultValue={p.name} /></label>
              <label>Price (R)<input name="price" inputMode="decimal" defaultValue={p.priceMinor !== null ? String(p.priceMinor / 100) : ''} placeholder="Not set" /></label>
              <label>Status<select name="status" defaultValue={p.status}><option value="proposed">Proposed</option>{canApprove ? <><option value="approved">Approved</option><option value="active">Active (on sale)</option></> : null}<option value="retired">Retired</option></select></label>
              <label style={{ gridColumn: '1 / -1' }}>Includes (one per line)<textarea name="inc" rows={4} defaultValue={p.inclusions.join('\n')} /></label>
              <div className="row"><button className="btn sm" disabled={pending}>Save</button>{p.approvedAt ? <span className="tag ok">Approved {new Date(p.approvedAt).toLocaleDateString('en-ZA')}</span> : null}</div>
            </form>
          ))}</div>
        )}</Loaded>
      </section>
    </>
  );
}
