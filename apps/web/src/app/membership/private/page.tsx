'use client';

/**
 * Quintara Private (Emerald, Platinum, Obsidian) and Private Residency. Both by application or invitation: payment never
 * admits anyone on its own. Private applications use the existing application; Residency applications are reviewed by
 * the team, and paid only once approved.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useSession } from '@quintara/app-core';
import { MEMBERSHIP_ADMISSION_LABEL } from '@quintara/domain';
import { days, price, useCatalogue } from '@/components/membership-ecosystem';
import { ActionError, ResourceView } from '@/components/states';

export default function PrivatePage() {
  const cat = useCatalogue();
  const { session, guest } = useSession();
  const [pid, setPid] = useState(''), [arr, setArr] = useState(''), [dep, setDep] = useState(''), [purpose, setPurpose] = useState(''), [done, setDone] = useState(false);
  const apply = useAction(async (api) => { await api.call('POST', '/v1/memberships/residency-application', { productId: pid, arrivalDate: arr, departureDate: dep, purpose }); setDone(true); return true; });
  return (
    <div className="membership-page mx-sub">
      <p className="kick">Quintara Private</p>
      <h1>Belong to something extraordinary.</h1>
      <p className="lede">The private members’ club, by application and invitation. Every application is reviewed by the membership committee; payment follows approval, never the other way round.</p>
      <ResourceView resource={cat}>{(c) => {
        const tiers = c.products.filter((p) => p.category === 'private');
        const res = c.products.filter((p) => p.category === 'private_residency');
        return <>
          <div className="mx-tiers">{(tiers.length ? tiers : []).map((t) => (
            <div key={t.id} className={`mx-tier ${t.tier ?? ''}`}><p className="kick">{MEMBERSHIP_ADMISSION_LABEL[t.admission]}</p><h2>{t.name}</h2><p className="mx-price">{price(t)}</p><ul className="ticks">{t.benefits.map((b) => <li key={b}>{b}</li>)}</ul></div>
          ))}</div>
          {!tiers.length ? <p className="notice">Emerald, Platinum and Obsidian are being finalised. You can apply for membership today.</p> : null}
          <p className="row">{session ? <Link className="btn" href="/profile">Your membership</Link> : <Link className="btn" href="/apply">Apply for membership</Link>}<span className="muted small">Obsidian is by invitation only.</span></p>
          <section id="residency" className="mx-res" aria-labelledby="res-t">
            <p className="kick">Quintara Private Residency</p>
            <h2 id="res-t">Experience extraordinary living during your stay.</h2>
            <p className="muted">For executives, entrepreneurs and seasonal residents: selected private privileges for 14 to 180 days, by application or invitation. It is distinct from permanent membership, and does not open the whole private community.</p>
            {res.length ? <>
              <div className="mx-packs">{res.map((p) => <button key={p.id} type="button" className="mx-pack" aria-pressed={pid === p.id} onClick={() => setPid(p.id)}><b>{p.name.replace('Private Residency, ', '')}</b><span>{days(p)}</span><span className="mx-price">{price(p)}</span></button>)}</div>
              {done ? <p className="notice" role="status">Thank you. Your application is with the team; you will hear from us, and you pay only once approved.</p> : session || guest ? (
                <form className="stack mx-buy" onSubmit={(e) => { e.preventDefault(); void apply.run(); }}>
                  <div className="grid-2"><label>Arriving<input type="date" value={arr} onChange={(e) => setArr(e.target.value)} required /></label><label>Leaving<input type="date" value={dep} min={arr} onChange={(e) => setDep(e.target.value)} required /></label></div>
                  <label>The purpose of your stay<input value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={200} placeholder="A season in Cape Town with my family; a regional office opening" /></label>
                  <button className="btn" disabled={!pid || apply.pending}>Apply for Private Residency</button>
                  <ActionError error={apply.error} />
                </form>
              ) : <p className="small"><Link href="/join">Create a free account</Link> or <Link href="/sign-in">sign in</Link> to apply.</p>}
            </> : <p className="notice">Private Residency is being finalised.</p>}
          </section>
        </>;
      }}</ResourceView>
    </div>
  );
}
