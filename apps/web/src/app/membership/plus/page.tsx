'use client';

/** Quintara Plus: monthly or annual, with the difference from Access made plain. */
import { useState } from 'react';
import { Buy, NotYet, price, useCatalogue } from '@/components/membership-ecosystem';
import { ResourceView } from '@/components/states';

export default function PlusPage() {
  const cat = useCatalogue();
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <div className="membership-page mx-sub">
      <p className="kick">Quintara Plus</p>
      <h1>Elevate your everyday lifestyle.</h1>
      <p className="lede">Everything in Quintara Access, with enhanced QÉRA, preferential partner benefits, priority reservations and human concierge. Cancel at any time; it renews only if you turn renewal on.</p>
      <ResourceView resource={cat}>{(c) => {
        const plans = c.products.filter((p) => p.category === 'plus');
        const access = c.products.find((p) => p.key === 'access');
        if (!plans.length || !c.sales.plus) return <NotYet what="Quintara Plus" />;
        const pick = plans.find((p) => p.id === chosen) ?? plans.find((p) => p.billing === 'year') ?? plans[0]!;
        return <>
          <div className="mx-packs">{plans.map((p) => <button key={p.id} type="button" className="mx-pack" aria-pressed={pick.id === p.id} onClick={() => setChosen(p.id)}><b>{p.billing === 'year' ? 'Annual' : 'Monthly'}</b><span className="mx-price">{price(p)}</span><span className="small">{p.description}</span></button>)}</div>
          <div className="mx-detail">
            <div>
              <h2>Access and Plus</h2>
              <div className="mx-vs"><div><p className="kick">Access · complimentary</p><ul className="ticks">{(access?.benefits ?? []).map((b) => <li key={b}>{b}</li>)}</ul></div><div><p className="kick">Plus</p><ul className="ticks">{pick.benefits.map((b) => <li key={b}>{b}</li>)}</ul></div></div>
            </div>
            <Buy product={pick} />
          </div>
        </>;
      }}</ResourceView>
    </div>
  );
}
