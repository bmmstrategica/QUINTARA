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
import { ApplyBar, CineHero, Closing, Ticker, useReveal } from './membership-immersive';

const COMPARE: EntitlementKey[] = ['qera_basic', 'qera_enhanced', 'qera_advanced', 'partner_preferential', 'priority_reservations', 'concierge_human', 'arrival_assistance', 'airport_transfers', 'coworking', 'lifestyle_credits', 'private_community', 'signature_experiences', 'founder_introductions'];

function Discovery({ catalogue }: { catalogue: Catalogue }) {
  const [a, setA] = useState({ living: 'visiting', days: 14, purpose: 'leisure', companions: 'alone', concierge: 'regular', budget: 'comfortable', privateInterest: false });
  const [r, setR] = useState<{ key: string; reasons: string[]; product: MembershipProduct | null; group: string } | null>(null);
  const rec = useAction(async (api) => { const x = await api.call<{ key: string; reasons: string[]; product: MembershipProduct | null; group: string }>('POST', '/v1/memberships/recommend', { ...a, days: a.living === 'visiting' ? a.days : null }); setR(x); return x; });
  const name = (k: string) => catalogue.products.find((p) => p.key === k)?.name ?? k.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const href = (k: string) => (k.startsWith('passport') ? '/membership/passport' : k.startsWith('plus') ? '/membership/plus' : k.startsWith('residency') || k.startsWith('private') ? '/membership/private' : '/join');
  return (
    <section className="mx-discover" aria-labelledby="discover" data-reveal>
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

const KINDS = [
  { cls: 'plus', cat: 'plus', kicker: 'Quintara Plus', badge: 'Everyday · Monthly or annual', title: 'Elevate your everyday life.', line: 'For residents and professionals in the city.', points: ['Enhanced QÉRA, your Chief of Staff', 'Preferential partner benefits', 'Human concierge and priority reservations'], cta: 'Choose Plus', href: '/membership/plus' },
  { cls: 'passport', cat: 'passport', kicker: 'Quintara Passport', badge: 'Visiting · 7 to 180 days', title: 'Belong wherever life takes you.', line: 'For visitors, digital nomads and expatriates.', points: ['Arrival help and airport transfers', 'Itineraries, reservations and coworking', 'Lifestyle credits included'], cta: 'Choose your Passport', href: '/membership/passport' },
  { cls: 'residency', cat: 'private_residency', kicker: 'Quintara Private Residency', badge: 'Temporary stay · 14 to 180 days · By approval', title: 'Extraordinary living, for your stay.', line: 'Selected private privileges for executives and seasonal residents. Not the permanent club.', points: ['Personal concierge and advanced QÉRA', 'Executive hospitality', 'Selected Signature Experiences'], cta: 'Apply for Residency', href: '/membership/residency' },
  { cls: 'private', cat: 'private', kicker: 'Quintara Private', badge: 'The Club · 3, 6 or 12 months', title: 'Belong to something extraordinary.', line: 'The private members’ club. The same privileges for every member: Emerald for 3 months, Platinum for 6, Obsidian for 12.', points: ['The private members’ community', 'Signature Experiences and introductions', 'Advanced QÉRA and personal concierge'], cta: 'Apply to the Club', href: '/membership/private' },
] as const;

export function MembershipLanding({ catalogue }: { catalogue: Catalogue }) {
  const reveal = useReveal();
  useEffect(() => { try { const ref = new URLSearchParams(window.location.search).get('ref'); if (ref) window.localStorage.setItem('q_ref', ref.slice(0, 30)); } catch { /* storage may be blocked */ } }, []);
  const of = (cat: string) => catalogue.products.filter((p) => p.category === cat);
  const from = (cat: string) => { const ps = of(cat).filter((p) => p.priceMinor !== null && p.billing !== 'free'); return ps.length ? `From ${price(ps.reduce((a, b) => (a.priceMinor! < b.priceMinor! ? a : b)))}` : 'Opening soon'; };
  const cols = ['access', 'plus-annual', 'passport-nomad', 'residency-monthly', 'private-emerald', 'private-platinum', 'private-obsidian'].map((k) => catalogue.products.find((p) => p.key === k)).filter((p): p is MembershipProduct => Boolean(p));
  const colClass = (p: MembershipProduct) => (p.category === 'private_residency' ? 'c-residency' : p.category === 'private' ? 'c-private' : `c-${p.category}`);
  const colName = (p: MembershipProduct) => (p.category === 'private_residency' ? 'Private Residency' : p.name.replace('Quintara ', '').replace(', annual', ''));
  return (
    <div ref={reveal} className="membership-page mx-landing mx-immersive">
      <CineHero scene="cape-town" eyebrow={['Membership', 'Quintara · Cape Town · Johannesburg · Durban']} title="Your City. Your Lifestyle. Your World."
        lede="Democratising access without compromising exclusivity. Begin with Quintara Access, complimentary, and choose how far you would like to go."
        primary={{ label: 'Choose your membership', href: '#choose' }} secondary={{ label: 'Create a free account', href: '/join' }} next="#choose" />
      <Ticker items={['Signature Experiences', 'QÉRA, Your Chief of Staff', 'A human concierge', 'Preferential partner privileges', 'Priority reservations', 'Arrival and airport transfers', 'Founder and executive introductions', 'Maison Quintara']} />
      <section id="choose" className="mx-choose mxi" aria-labelledby="choose-t">
        <header className="mxi-head" data-reveal>
          <p className="mxi-eyebrow"><span>Membership</span><span>04 ways to belong</span></p>
          <h2 id="choose-t">Choose your membership</h2>
          <p className="mxi-lede">Visiting for a season is Private Residency. Belonging for good is Quintara Private.</p>
        </header>
        <div className="mxi-grid">{KINDS.map((k, i) => {
          const [amount, ...terms] = (k.cat === 'private' ? `${from(k.cat)} · 3, 6 or 12 months · by application` : k.cat === 'private_residency' ? `${from(k.cat)} · after approval` : from(k.cat)).split(' · ');
          return (
            <article key={k.cls} className={`mxi-card ${k.cls}`} data-reveal style={{ ['--i' as string]: i }}>
              <div className="mxi-top"><span className="mxi-no" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><span className="mxi-meta">{k.badge.split(' · ').map((m) => <span key={m}>{m}</span>)}</span></div>
              <p className="mxi-name">{k.kicker}</p>
              <h3>{k.title}</h3>
              <p className="mxi-line">{k.line}</p>
              <ul>{k.points.map((x) => <li key={x}>{x}</li>)}</ul>
              <div className="mxi-foot">
                <p className="mxi-price"><strong>{amount}</strong>{terms.length ? <span>{terms.join(' · ')}</span> : null}</p>
                <Link className="mxi-cta" href={k.href}><span>{k.cta}</span><span className="mxi-arrow" aria-hidden="true">→</span></Link>
              </div>
            </article>
          );
        })}</div>
        <div className="mxi-access" data-reveal>
          <span className="mxi-no" aria-hidden="true">00</span>
          <div><p className="mxi-name">Quintara Access · complimentary</p><h3>Discover the ecosystem.</h3><p>Discovery, public events, Maison Quintara, selected reservations, essential QÉRA and city intelligence. Safety information is always free.</p></div>
          <Link className="mxi-cta" href="/join"><span>Create a free account</span><span className="mxi-arrow" aria-hidden="true">→</span></Link>
        </div>
        <p className="mx-corp">Bringing a team or visiting executives? <Link href="/membership/corporate">Quintara Corporate</Link></p>
      </section>

      <Discovery catalogue={catalogue} />

      {cols.length > 1 ? (
        <section aria-labelledby="compare" className="mx-compare-wrap" data-reveal>
          <h2 id="compare">Compare</h2>
          <div className="mx-compare" role="region" aria-label="Membership comparison" tabIndex={0}>
            <table>
              <thead><tr><th>Included</th>{cols.map((p) => <th key={p.id} className={colClass(p)}>{colName(p)}<small>{price(p)}</small></th>)}</tr></thead>
              <tbody>{COMPARE.map((k) => <tr key={k}><td>{ENTITLEMENT_LABEL[k]}</td>{cols.map((p) => { const e = p.entitlements[k]; return <td key={p.id} className={colClass(p)}>{e ? (e.type === 'allowance' ? `${e.limit} a ${e.period === 'term' ? 'stay' : 'month'}` : e.type === 'invitation' ? 'By invitation' : e.type === 'preferential' ? 'Preferential' : <span className="tick" aria-label="Included">✓</span>) : <span className="none" aria-label="Not included">—</span>}</td>; })}</tr>)}</tbody>
            </table>
          </div>
        </section>
      ) : null}
      <Closing scene="dinner2" kicker="Quintara Access · complimentary" title="Your city, at its finest. Starting tonight." cta={{ label: 'Create your free account', href: '/join' }}>
        <p>Discovery, public events, Maison Quintara, selected reservations and QÉRA, free. Upgrade whenever you are ready.</p>
      </Closing>
      <ApplyBar label="Begin with Quintara Access" detail="Complimentary · ready in a minute" href="/join" hideWhen="#choose" />
      <div className="mx-more">
        <Link href="/membership/mine">Your membership, card and wallet</Link>
      </div>
    </div>
  );
}
