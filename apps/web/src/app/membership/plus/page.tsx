'use client';

/** Quintara Plus: monthly or annual, with the difference from Access made plain. */
import { useState } from 'react';
import { formatMoney } from '@quintara/domain';
import { Buy, NotYet, useCatalogue } from '@/components/membership-ecosystem';
import { ApplyBar, CineHero, Closing, Ticker, useReveal } from '@/components/membership-immersive';
import { ResourceView } from '@/components/states';

const TICKER = ['Enhanced QÉRA, Your Chief of Staff', 'Preferential partner benefits', 'Priority reservations', 'A human concierge', 'Fitness, wellness and coworking', 'Selected member experiences', 'Personalised itineraries'];

export default function PlusPage() {
  const reveal = useReveal();
  const cat = useCatalogue();
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <div ref={reveal} className="membership-page mxi mxp mx-immersive">
      <CineHero scene="penthouse" eyebrow={['Quintara Plus', 'Everyday · Monthly or annual · Cancel at any time']} title="Elevate your everyday life."
        lede="Everything in Quintara Access, with enhanced QÉRA, preferential partner benefits, priority reservations and a human concierge. It renews only if you turn renewal on."
        primary={{ label: 'Choose your plan', href: '#choose' }} secondary={{ label: 'Access and Plus', href: '#compare' }} next="#choose" />
      <Ticker items={TICKER} />
      <ResourceView resource={cat}>{(c) => {
        const plans = c.products.filter((p) => p.category === 'plus').sort((a, b) => (a.billing === 'month' ? -1 : 1) - (b.billing === 'month' ? -1 : 1));
        const access = c.products.find((p) => p.key === 'access');
        if (!plans.length || !c.sales.plus) return <div className="mxp-terms-wrap"><NotYet what="Quintara Plus" /></div>;
        const pick = plans.find((p) => p.id === chosen) ?? plans.find((p) => p.billing === 'year') ?? plans[0]!;
        const monthly = plans.find((p) => p.billing === 'month');
        // The annual plan lists only what it adds ("Everything in Plus, monthly"): show the whole of Plus, then the extras.
        const benefits = pick.billing === 'year' && monthly ? [...monthly.benefits, ...pick.benefits.filter((x) => !/^Everything in /i.test(x))] : pick.benefits;
        return <>
          <section id="choose" className="mxp-terms-wrap" aria-labelledby="choose-t">
            <header className="mxp-section-head" data-reveal><p className="mxi-name">Choose your plan</p><h2 id="choose-t">Month by month, or the whole year.</h2></header>
            <div className="mxp-stays two" data-reveal role="radiogroup" aria-label="Plan">{plans.map((p) => {
              const year = p.billing === 'year';
              const saving = year && monthly?.priceMinor && p.priceMinor ? monthly.priceMinor * 12 - p.priceMinor : 0;
              return (
                <button key={p.id} type="button" role="radio" aria-checked={pick.id === p.id} className="mxp-stay" onClick={() => setChosen(p.id)}>
                  <span className="mxp-months"><b>{year ? 12 : 1}</b><span>{year ? 'months' : 'month'}</span></span>
                  <span className="mxi-name">{year ? 'Annual' : 'Monthly'}</span>
                  <span className="mxi-price"><strong>{p.priceMinor === null ? 'On application' : formatMoney(p.priceMinor, p.currency)}</strong><span>{year ? (saving > 0 ? `${formatMoney(Math.round(p.priceMinor! / 12), p.currency)} a month · saves ${formatMoney(saving, p.currency)}` : 'A year') : 'A month · cancel at any time'}</span></span>
                </button>
              );
            })}</div>
            <div className="mxp-split mxp-apply" data-reveal>
              <div>
                <p className="mxi-name">What Plus includes</p>
                <ol className="mxp-list">{benefits.map((b, i) => <li key={b}><span>{String(i + 1).padStart(2, '0')}</span>{b}</li>)}</ol>
              </div>
              <div className="mxp-form">
                <p className="mxi-name">{pick.billing === 'year' ? 'Annual' : 'Monthly'}</p>
                <h3>Join Quintara Plus</h3>
                <Buy product={pick} />
              </div>
            </div>
          </section>
          {access ? (
            <section id="compare" className="mxp-compare-wrap" aria-labelledby="compare-t">
              <header className="mxp-section-head" data-reveal><p className="mxi-name">Access and Plus</p><h2 id="compare-t">From complimentary to everyday.</h2></header>
              <div className="mxp-duo" data-reveal>
                <div><p className="mxi-name">Quintara Access · complimentary</p><ol className="mxp-list">{access.benefits.map((b, i) => <li key={b}><span>{String(i + 1).padStart(2, '0')}</span>{b}</li>)}</ol></div>
                <div><p className="mxi-name mxp-gold">Quintara Plus</p><ol className="mxp-list">{benefits.map((b, i) => <li key={b}><span>{String(i + 1).padStart(2, '0')}</span>{b}</li>)}</ol></div>
              </div>
            </section>
          ) : null}
        </>;
      }}</ResourceView>
      <Closing scene="spa" kicker="Quintara Plus" title="Every day, a little more extraordinary." cta={{ label: 'Choose your plan', href: '#choose' }}>
        <p>Your Chief of Staff, your concierge and your city’s finest addresses, from today. Cancel at any time.</p>
      </Closing>
      <ApplyBar label="Quintara Plus" detail="Monthly or annual · cancel at any time" href="#choose" hideWhen="#choose" />
    </div>
  );
}
