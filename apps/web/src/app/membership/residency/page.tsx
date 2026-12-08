'use client';

/**
 * Quintara Private Residency: a temporary private membership for a stay of 14 to 180 days, by application or
 * invitation, and paid only once approved. Its own identity (sand and bronze), distinct from Quintara Private (the
 * permanent club, obsidian and gold).
 */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useSession } from '@quintara/app-core';
import { days, price, useCatalogue } from '@/components/membership-ecosystem';
import { ActionError, ResourceView } from '@/components/states';

export default function ResidencyPage() {
  const cat = useCatalogue();
  const { session, guest } = useSession();
  const [pid, setPid] = useState(''), [arr, setArr] = useState(''), [dep, setDep] = useState(''), [purpose, setPurpose] = useState(''), [done, setDone] = useState(false);
  const apply = useAction(async (api) => { await api.call('POST', '/v1/memberships/residency-application', { productId: pid, arrivalDate: arr, departureDate: dep, purpose }); setDone(true); return true; });
  return (
    <div className="membership-page mx-sub mx-residency-page">
      <header className="mx-res-hero">
        <span className="mx-badge">Temporary stay · 14 to 180 days · By approval</span>
        <p className="mx-kicker">Quintara Private Residency</p>
        <h1>Extraordinary living, for the length of your stay.</h1>
        <p className="lede">For executives, entrepreneurs, seasonal residents and discerning nomads: selected private privileges while you are in Cape Town. You apply first; once approved, you complete your membership.</p>
      </header>
      <div className="mx-vs-strip">
        <div><b>Private Residency</b><span>Temporary · for your stay · selected privileges · by approval</span></div>
        <div><b>Quintara Private</b><span>Permanent · annual · the whole private community · by application · <Link href="/membership/private">See the Club</Link></span></div>
      </div>
      <ResourceView resource={cat}>{(c) => {
        const res = c.products.filter((p) => p.category === 'private_residency');
        if (!res.length) return <p className="notice">Private Residency is being finalised.</p>;
        const pick = res.find((p) => p.id === pid);
        return <>
          <div className="mx-packs res">{res.map((p) => <button key={p.id} type="button" className="mx-pack res" aria-pressed={pid === p.id} onClick={() => setPid(p.id)}><b>{p.name.replace('Private Residency, ', '')}</b><span>{days(p)}</span><span className="mx-price">{price(p)}</span></button>)}</div>
          <div className="mx-detail">
            <div className="mx-res-benefits">
              <h2>What Residency includes</h2>
              <ul className="ticks">{(pick ?? res[0]!).benefits.map((b) => <li key={b}>{b}</li>)}</ul>
              <p className="small">Residency does not open the whole private community or every permanent benefit. For that, <Link href="/membership/private">apply to the Club</Link>.</p>
            </div>
            {done ? <p className="notice" role="status">Thank you. Your application is with the Quintara team. You will hear from us, and you pay only once approved.</p> : session || guest ? (
              <form className="stack mx-buy res" onSubmit={(e) => { e.preventDefault(); void apply.run(); }}>
                <h3>Apply for Private Residency</h3>
                <p className="small">{pick ? `${pick.name} · ${price(pick)}` : 'Choose the length of your stay above.'}</p>
                <div className="grid-2"><label>Arriving<input type="date" value={arr} onChange={(e) => setArr(e.target.value)} required /></label><label>Leaving<input type="date" value={dep} min={arr} onChange={(e) => setDep(e.target.value)} required /></label></div>
                <label>The purpose of your stay<input value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={200} placeholder="A season in Cape Town with my family; a regional office opening" /></label>
                <button className="btn" disabled={!pid || apply.pending}>Apply for Residency</button>
                <ActionError error={apply.error} />
              </form>
            ) : <div className="mx-buy res"><h3>Apply for Private Residency</h3><p className="small"><Link href="/join">Create a free account</Link> or <Link href="/sign-in">sign in</Link> to apply. Visiting from abroad? You can apply before you arrive.</p></div>}
          </div>
        </>;
      }}</ResourceView>
    </div>
  );
}
