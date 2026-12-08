'use client';

/** Quintara Passport: choose dates and a package (or let QÉRA suggest one), review what is included, and pay. */
import Link from 'next/link';
import { useState } from 'react';
import { Buy, days, NotYet, price, useCatalogue } from '@/components/membership-ecosystem';
import { ResourceView } from '@/components/states';

export default function PassportPage() {
  const cat = useCatalogue();
  const [arr, setArr] = useState(''), [dep, setDep] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const stay = arr && dep ? Math.max(1, Math.round((Date.parse(dep) - Date.parse(arr)) / 86_400_000)) : null;
  return (
    <div className="membership-page mx-sub">
      <p className="kick">Quintara Passport</p>
      <h1>Belong wherever life takes you.</h1>
      <p className="lede">Not a tourist pass: an established lifestyle, and personal assistance, for the length of your stay. Prepaid, from the date you choose, and it never renews by itself.</p>
      <ResourceView resource={cat}>{(c) => {
        const packs = c.products.filter((p) => p.category === 'passport');
        if (!packs.length || !c.sales.passport) return <NotYet what="Quintara Passport" />;
        const fit = stay ? packs.find((p) => (p.durationDays ?? 0) >= stay) ?? packs.at(-1) : null;
        const pick = packs.find((p) => p.id === chosen) ?? fit ?? null;
        return <>
          <div className="mx-dates">
            <label>Arriving<input type="date" value={arr} onChange={(e) => setArr(e.target.value)} /></label>
            <label>Leaving<input type="date" value={dep} min={arr} onChange={(e) => setDep(e.target.value)} /></label>
            {stay ? <p className="small">{stay} days: we suggest <b>{fit?.name}</b>. You can choose another.</p> : <p className="small muted">Give your dates and we will suggest a package. Buying before you arrive is welcome.</p>}
          </div>
          <div className="mx-packs">{packs.map((p) => (
            <button key={p.id} type="button" className="mx-pack" aria-pressed={pick?.id === p.id} onClick={() => setChosen(p.id)}>
              <b>{p.name}</b><span>{days(p)}</span><span className="mx-price">{price(p)}</span>{p.creditsMinor ? <span className="small">Includes R {p.creditsMinor / 100} credits</span> : null}
            </button>
          ))}</div>
          {pick ? <div className="mx-detail">
            <div><h2>{pick.name}</h2><p className="muted">{pick.description}</p><ul className="ticks">{pick.benefits.map((b) => <li key={b}>{b}</li>)}</ul>
              <p className="small muted">Before your start date: QÉRA helps you plan, book transfers and prepare. On your start date: every privilege above, and your credits.</p></div>
            <Buy product={pick} defaults={{ startDate: arr || undefined, arrival: arr || undefined, departure: dep || undefined }} />
          </div> : null}
        </>;
      }}</ResourceView>
      <p className="small muted">Staying longer, or interested in the private club? See <Link href="/membership/private#residency">Private Residency</Link>.</p>
    </div>
  );
}
