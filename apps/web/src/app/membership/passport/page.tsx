'use client';

/** Quintara Passport: choose dates and a package (or let QÉRA suggest one), review what is included, and pay. */
import Link from 'next/link';
import { useState } from 'react';
import { formatMoney } from '@quintara/domain';
import { Buy, NotYet, useCatalogue } from '@/components/membership-ecosystem';
import { ApplyBar, CineHero, Closing, Ticker, useReveal } from '@/components/membership-immersive';
import { ResourceView } from '@/components/states';

const TICKER = ['Arrival assistance', 'Airport transfers', 'Itineraries and reservations', 'Coworking', 'Lifestyle credits', 'QÉRA, Your Chief of Staff', 'A human concierge'];

export default function PassportPage() {
  const reveal = useReveal();
  const cat = useCatalogue();
  const [arr, setArr] = useState(''), [dep, setDep] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const stay = arr && dep ? Math.max(1, Math.round((Date.parse(dep) - Date.parse(arr)) / 86_400_000)) : null;
  return (
    <div ref={reveal} className="membership-page mxi mxp mx-immersive">
      <CineHero scene="chauffeur" eyebrow={['Quintara Passport', 'Visiting · 7 to 180 days · Prepaid']} title="Belong wherever life takes you."
        lede="Not a tourist pass: an established lifestyle, and personal assistance, for the length of your stay. Prepaid, from the date you choose, and it never renews by itself."
        primary={{ label: 'Plan your stay', href: '#choose' }} secondary={{ label: 'Private Residency', href: '/membership/residency' }} next="#choose" />
      <Ticker items={TICKER} />
      <ResourceView resource={cat}>{(c) => {
        const packs = c.products.filter((p) => p.category === 'passport').sort((a, b) => (a.durationDays ?? 0) - (b.durationDays ?? 0));
        if (!packs.length || !c.sales.passport) return <div className="mxp-terms-wrap"><NotYet what="Quintara Passport" /></div>;
        const fit = stay ? packs.find((p) => (p.durationDays ?? 0) >= stay) ?? packs.at(-1) : null;
        const pick = packs.find((p) => p.id === chosen) ?? fit ?? null;
        return (
          <section id="choose" className="mxp-terms-wrap" aria-labelledby="choose-t">
            <header className="mxp-section-head" data-reveal><p className="mxi-name">Plan your stay</p><h2 id="choose-t">When are you with us?</h2></header>
            <div className="mxp-dates" data-reveal>
              <label>Arriving<input type="date" value={arr} onChange={(e) => setArr(e.target.value)} /></label>
              <label>Leaving<input type="date" value={dep} min={arr} onChange={(e) => setDep(e.target.value)} /></label>
              <p>{stay && fit ? <>{stay} days: we suggest <b>{fit.name.replace('Quintara ', '')}</b>. You can choose another.</> : 'Give your dates and we will suggest a Passport. Buying before you arrive is welcome.'}</p>
            </div>
            <div className="mxp-stays" data-reveal role="radiogroup" aria-label="Passport">{packs.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={pick?.id === p.id} className="mxp-stay" onClick={() => setChosen(p.id)}>
                <span className="mxp-months"><b>{p.durationDays}</b><span>days</span></span>
                <span className="mxi-name">{p.name.replace('Quintara Passport, ', '').replace('Quintara ', '')}</span>
                <span className="mxi-price"><strong>{p.priceMinor === null ? 'On application' : formatMoney(p.priceMinor, p.currency)}</strong><span>{p.priceMinor && p.durationDays ? `${formatMoney(Math.round(p.priceMinor / p.durationDays), p.currency)} a day` : ''}{p.creditsMinor ? ` · ${formatMoney(p.creditsMinor, p.currency)} credits` : ''}</span></span>
              </button>
            ))}</div>
            {pick ? (
              <div className="mxp-split mxp-apply" data-reveal>
                <div>
                  <p className="mxi-name">{pick.name}</p>
                  <ol className="mxp-list">{pick.benefits.map((b, i) => <li key={b}><span>{String(i + 1).padStart(2, '0')}</span>{b}</li>)}</ol>
                  <p className="mxp-fine">Before your start date, QÉRA helps you plan, book transfers and prepare. From your start date: every privilege above, and your credits.</p>
                </div>
                <div className="mxp-form">
                  <p className="mxi-name">Prepaid · never renews by itself</p>
                  <h3>Your Passport</h3>
                  <Buy product={pick} defaults={{ startDate: arr || undefined, arrival: arr || undefined, departure: dep || undefined }} />
                </div>
              </div>
            ) : <p className="mxp-fine">Choose a Passport above to see everything it includes.</p>}
            <p className="mxp-fine">Staying longer, or interested in the private club? See <Link href="/membership/residency">Private Residency</Link>.</p>
          </section>
        );
      }}</ResourceView>
      <Closing scene="winelands" kicker="Quintara Passport" title="Arrive as a guest. Live like a local." cta={{ label: 'Plan your stay', href: '#choose' }}>
        <p>Met at arrivals, booked where you would want to be, and looked after for every day of your stay.</p>
      </Closing>
      <ApplyBar label="Quintara Passport" detail="7 to 180 days · prepaid" href="#choose" hideWhen="#choose" />
    </div>
  );
}
