'use client';

/**
 * The membership landing: three propositions (Plus, Passport, Private), Quintara Access as the complimentary gateway,
 * a short discovery that recommends a package, and the comparison. Prices appear only for packages on sale.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAction } from '@quintara/app-core';
import { ENTITLEMENT_LABEL } from '@quintara/domain';
import type { EntitlementKey, MembershipProduct } from '@quintara/domain';
import { price } from './membership-ecosystem';
import type { Catalogue } from './membership-ecosystem';
import { ActionError } from './states';

const COMPARE: EntitlementKey[] = ['qera_basic', 'qera_enhanced', 'qera_advanced', 'partner_preferential', 'priority_reservations', 'concierge_human', 'arrival_assistance', 'airport_transfers', 'coworking', 'lifestyle_credits', 'private_community', 'signature_experiences', 'founder_introductions', 'concierge_dedicated'];

function Discovery({ catalogue }: { catalogue: Catalogue }) {
  const [a, setA] = useState({ living: 'visiting', days: 14, purpose: 'leisure', companions: 'alone', concierge: 'regular', budget: 'comfortable', privateInterest: false });
  const [r, setR] = useState<{ key: string; reasons: string[]; product: MembershipProduct | null; group: string } | null>(null);
  const rec = useAction(async (api) => { const x = await api.call<{ key: string; reasons: string[]; product: MembershipProduct | null; group: string }>('POST', '/v1/memberships/recommend', { ...a, days: a.living === 'visiting' ? a.days : null }); setR(x); return x; });
  const name = (k: string) => catalogue.products.find((p) => p.key === k)?.name ?? k.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const href = (k: string) => (k.startsWith('passport') ? '/membership/passport' : k.startsWith('plus') ? '/membership/plus' : k.startsWith('residency') || k.startsWith('private') ? '/membership/private' : '/join');
  return (
    <section className="mx-discover" aria-labelledby="discover">
      <p className="kick">Find your membership</p>
      <h2 id="discover">A few questions, and we will suggest one.</h2>
      <form className="mx-q" onSubmit={(e) => { e.preventDefault(); void rec.run(); }}>
        <label>Do you live in Cape Town or are you visiting?<select value={a.living} onChange={(e) => setA({ ...a, living: e.target.value })}><option value="resident">I live here</option><option value="visiting">I am visiting</option></select></label>
        {a.living === 'visiting' ? <label>How many days?<input type="number" min={1} max={3650} value={a.days} onChange={(e) => setA({ ...a, days: Number(e.target.value) })} /></label> : null}
        <label>Why are you here?<select value={a.purpose} onChange={(e) => setA({ ...a, purpose: e.target.value })}><option value="leisure">Leisure</option><option value="business">Business</option><option value="remote_work">Remote work</option><option value="relocation">Relocating</option></select></label>
        <label>Who with?<select value={a.companions} onChange={(e) => setA({ ...a, companions: e.target.value })}><option value="alone">Alone</option><option value="couple">As a couple</option><option value="family">With family</option></select></label>
        <label>How much help would you like?<select value={a.concierge} onChange={(e) => setA({ ...a, concierge: e.target.value })}><option value="light">A little</option><option value="regular">Regular</option><option value="extensive">A great deal</option></select></label>
        <label className="check"><input type="checkbox" checked={a.privateInterest} onChange={(e) => setA({ ...a, privateInterest: e.target.checked })} /> I am interested in the private club</label>
        <button className="btn" disabled={rec.pending}>Suggest a membership</button>
      </form>
      <ActionError error={rec.error} />
      {r ? <div className="mx-rec" role="status"><p className="kick">We suggest</p><h3>{name(r.key)}{r.group !== 'individual' ? ` (${r.group})` : ''}</h3>{r.reasons.map((x) => <p key={x}>{x}</p>)}<p className="row"><Link className="btn" href={href(r.key)}>See it</Link><span className="muted small">Or browse every membership below.</span></p></div> : null}
    </section>
  );
}

export function MembershipLanding({ catalogue }: { catalogue: Catalogue }) {
  useEffect(() => { try { const ref = new URLSearchParams(window.location.search).get('ref'); if (ref) window.localStorage.setItem('q_ref', ref.slice(0, 30)); } catch { /* storage may be blocked */ } }, []);
  const of = (cat: string) => catalogue.products.filter((p) => p.category === cat);
  const from = (cat: string) => { const ps = of(cat).filter((p) => p.priceMinor !== null && p.billing !== 'free'); return ps.length ? `From ${price(ps.reduce((a, b) => (a.priceMinor! < b.priceMinor! ? a : b)))}` : 'Opening soon'; };
  const cols = ['access', 'plus-annual', 'passport-nomad', 'residency-monthly', 'private-emerald', 'private-platinum', 'private-obsidian'].map((k) => catalogue.products.find((p) => p.key === k)).filter((p): p is MembershipProduct => Boolean(p));
  return (
    <div className="membership-page mx-landing">
      <p className="kick">Membership</p>
      <h1>Your City. Your Lifestyle. Your World.</h1>
      <p className="lede">Democratising access without compromising exclusivity. Begin with Quintara Access, complimentary, and choose how far you would like to go.</p>
      <div className="mx-props">
        <Link className="mx-prop plus" href="/membership/plus"><p className="kick">Quintara Plus</p><h2>Elevate your everyday life.</h2><p>For residents and professionals: enhanced QÉRA, partner benefits and human concierge.</p><span className="mx-from">{from('plus')}</span></Link>
        <Link className="mx-prop passport" href="/membership/passport"><p className="kick">Quintara Passport</p><h2>Belong wherever life takes you.</h2><p>For visitors, digital nomads and expatriates: 7 to 180 days, prepaid, with lifestyle credits.</p><span className="mx-from">{from('passport')}</span></Link>
        <Link className="mx-prop private" href="/membership/private"><p className="kick">Quintara Private</p><h2>Belong to something extraordinary.</h2><p>The private members’ club: Emerald, Platinum and Obsidian, by application and invitation.</p><span className="mx-from">By application</span></Link>
      </div>
      <div className="mx-access">
        <div><p className="kick">Quintara Access · complimentary</p><h3>Discover the ecosystem.</h3><p className="muted">Discovery, public events, Maison Quintara, selected reservations, essential QÉRA and city intelligence. Safety information is always free.</p></div>
        <Link className="btn quiet" href="/join">Create a free account</Link>
      </div>
      <Discovery catalogue={catalogue} />
      {cols.length > 1 ? (
        <section aria-labelledby="compare" className="mx-compare-wrap">
          <h2 id="compare">Compare</h2>
          <div className="mx-compare" role="region" aria-label="Membership comparison" tabIndex={0}>
            <table>
              <thead><tr><th>Included</th>{cols.map((p) => <th key={p.id}>{p.name.replace('Quintara ', '').replace(', annual', '').replace('Private Residency, Monthly', 'Private Residency')}<small>{price(p)}</small></th>)}</tr></thead>
              <tbody>{COMPARE.map((k) => <tr key={k}><td>{ENTITLEMENT_LABEL[k]}</td>{cols.map((p) => { const e = p.entitlements[k]; return <td key={p.id}>{e ? (e.type === 'allowance' ? `${e.limit} a ${e.period === 'term' ? 'stay' : 'month'}` : e.type === 'invitation' ? 'By invitation' : e.type === 'preferential' ? 'Preferential' : '✓') : '—'}</td>; })}</tr>)}</tbody>
            </table>
          </div>
        </section>
      ) : null}
      <div className="mx-more">
        <Link href="/membership/private#residency">Quintara Private Residency: extraordinary living during your stay</Link>
        <Link href="/membership/corporate">Quintara Corporate: for companies and visiting executives</Link>
        <Link href="/membership/mine">Your membership, card and wallet</Link>
      </div>
    </div>
  );
}
