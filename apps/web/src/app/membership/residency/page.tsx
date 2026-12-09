'use client';

/**
 * Quintara Private Residency: a temporary private membership for a stay of 14 to 180 days, by application or
 * invitation, and paid only once approved. Distinct from Quintara Private, the Club itself.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useSession } from '@quintara/app-core';
import { formatMoney } from '@quintara/domain';
import { useCatalogue } from '@/components/membership-ecosystem';
import { ApplyBar, CineHero, Closing, Ticker, useReveal } from '@/components/membership-immersive';
import { ActionError, ResourceView } from '@/components/states';

const COMPARE: [string, string, string][] = [
  ['Length', '14 to 180 days, for your stay', '3, 6 or 12 months'],
  ['Who it is for', 'Executives, entrepreneurs, seasonal residents and discerning nomads', 'Those who belong to the city'],
  ['Privileges', 'Selected private privileges', 'Every privilege of the Club'],
  ['The private community', 'Not included', 'Included'],
  ['Admission', 'By approval or invitation', 'By application'],
];

export default function ResidencyPage() {
  const reveal = useReveal();
  const cat = useCatalogue();
  const { session, guest } = useSession();
  const [pid, setPid] = useState(''), [arr, setArr] = useState(''), [dep, setDep] = useState(''), [purpose, setPurpose] = useState(''), [done, setDone] = useState(false);
  const apply = useAction(async (api) => { await api.call('POST', '/v1/memberships/residency-application', { productId: pid, arrivalDate: arr, departureDate: dep, purpose }); setDone(true); return true; });
  return (
    <div ref={reveal} className="membership-page mxi mxp mx-immersive">
      <CineHero scene="villa" eyebrow={['Quintara Private Residency', 'Temporary stay · 14 to 180 days · By approval']} title="Extraordinary living, for the length of your stay."
        lede="Selected private privileges while you are in the city, for executives, entrepreneurs, seasonal residents and discerning nomads. You apply first; once approved, you complete your membership."
        primary={{ label: 'Choose your stay', href: '#stay' }} secondary={{ label: 'Residency or the Club', href: '#compare-t' }} next="#compare-t" />
      <Ticker items={['Personalised concierge', 'Advanced QÉRA', 'Executive hospitality', 'Selected Signature Experiences', 'Private networking', 'Travel and lifestyle coordination', 'Guest privileges']} />
      <section className="mxp-compare-wrap" aria-labelledby="compare-t">
        <header className="mxp-section-head" data-reveal><p className="mxi-name">Residency or the Club</p><h2 id="compare-t">A season, or for good.</h2></header>
        <div className="mxp-compare" data-reveal role="table" aria-label="Private Residency compared with Quintara Private">
          <div className="mxp-crow head" role="row"><span role="columnheader" /><span role="columnheader">Private Residency</span><span role="columnheader">Quintara Private</span></div>
          {COMPARE.map(([k, a, b]) => <div key={k} className="mxp-crow" role="row"><span role="rowheader">{k}</span><span role="cell">{a}</span><span role="cell">{b}</span></div>)}
        </div>
        <p className="mxp-fine">Staying for good? <Link href="/membership/private">See Quintara Private</Link></p>
      </section>

      <ResourceView resource={cat}>{(c) => {
        const res = c.products.filter((p) => p.category === 'private_residency').sort((a, b) => (a.durationDays ?? 0) - (b.durationDays ?? 0));
        if (!res.length) return <p className="notice">Private Residency is being finalised.</p>;
        const pick = res.find((p) => p.id === pid);
        const shown = pick ?? res[0]!;
        return (
          <section id="stay" className="mxp-terms-wrap" aria-labelledby="stay-t">
            <header className="mxp-section-head" data-reveal><p className="mxi-name">Choose your stay</p><h2 id="stay-t">How long will you be with us?</h2></header>
            <div className="mxp-stays" data-reveal role="radiogroup" aria-label="Length of stay">{res.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={pid === p.id} className="mxp-stay" onClick={() => setPid(p.id)}>
                <span className="mxp-months"><b>{p.durationDays}</b><span>days</span></span>
                <span className="mxi-name">{p.name.replace('Quintara ', '').replace('Private Residency, ', '')}</span>
                <span className="mxi-price"><strong>{p.priceMinor === null ? 'On application' : formatMoney(p.priceMinor, p.currency)}</strong>{p.priceMinor && p.durationDays ? <span>{formatMoney(Math.round(p.priceMinor / p.durationDays), p.currency)} a day</span> : null}</span>
              </button>
            ))}</div>

            <div className="mxp-split mxp-apply" data-reveal>
              <div>
                <p className="mxi-name">What Residency includes</p>
                <ol className="mxp-list">{shown.benefits.map((b, i) => <li key={b}><span>{String(i + 1).padStart(2, '0')}</span>{b}</li>)}</ol>
                <p className="mxp-fine">Residency does not open the whole private community or every permanent privilege. For that, <Link href="/membership/private">apply to the Club</Link>.</p>
              </div>
              {done ? <div className="mxp-form" role="status"><p className="mxi-name">Received</p><h3>Thank you.</h3><p>Your application is with the Quintara team. You will hear from us, and you pay only once approved.</p></div> : session || guest ? (
                <form className="mxp-form" onSubmit={(e) => { e.preventDefault(); void apply.run(); }}>
                  <p className="mxi-name">Apply</p>
                  <h3>Apply for Private Residency</h3>
                  <p className="mxp-picked">{pick ? `${pick.name.replace('Quintara ', '')} · ${pick.priceMinor === null ? 'On application' : formatMoney(pick.priceMinor, pick.currency)}` : 'Choose the length of your stay first.'}</p>
                  <div className="mxp-two"><label>Arriving<input type="date" value={arr} onChange={(e) => setArr(e.target.value)} required /></label><label>Leaving<input type="date" value={dep} min={arr} onChange={(e) => setDep(e.target.value)} required /></label></div>
                  <label>The purpose of your stay<input value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={200} placeholder="A season in Cape Town with my family; a regional office opening" /></label>
                  <button className="mxi-cta" disabled={!pid || apply.pending}><span>{apply.pending ? 'Sending' : 'Apply for Residency'}</span><span className="mxi-arrow" aria-hidden="true">→</span></button>
                  <ActionError error={apply.error} />
                </form>
              ) : (
                <div className="mxp-form"><p className="mxi-name">Apply</p><h3>Apply for Private Residency</h3><p>Create a free account or sign in to apply. Visiting from abroad? You can apply before you arrive.</p>
                  <div className="mxp-two"><Link className="mxi-cta" href="/join"><span>Create an account</span><span className="mxi-arrow" aria-hidden="true">→</span></Link><Link className="mxi-cta" href="/sign-in?next=/membership/residency"><span>Sign in</span><span className="mxi-arrow" aria-hidden="true">→</span></Link></div>
                </div>
              )}
            </div>
          </section>
        );
      }}</ResourceView>
      <Closing scene="yacht" kicker="Quintara Private Residency" title="Make this season unforgettable." cta={{ label: 'Choose your stay', href: '#stay' }}>
        <p>Apply before you arrive. Once approved, your privileges begin the day you land.</p>
      </Closing>
      <ApplyBar label="Private Residency" detail="14 to 180 days · by approval" href="#stay" hideWhen="#stay" />
    </div>
  );
}
