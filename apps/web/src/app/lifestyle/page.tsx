'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { useMarket, usePermission, useResource, useSession } from '@quintara/app-core';
import { LifestyleCurator, LifestyleDirectory } from '@/components/lifestyle-services';
import { Loading, ResourceView } from '@/components/states';
import { useSection } from '@/components/section-copy';
import { Scene } from '@/components/scene';

/** Lifestyle: the Lifestyle Curator, the partners and services directory, and (for members) the codes they have redeemed. */
export default function LifestylePage() {
  const { status } = useSession();
  const isMember = usePermission('privileges.use');
  const life = useSection('lifestyle');
  const { market } = useMarket();
  if (status === 'loading') return <Loading />;
  return (
    <>
      <section className="div-hero zone-green bleed top-hero" aria-labelledby="lifestyle-title">
        <div className="zone-inner">
          <div>
            <p className="kick">Lifestyle and Concierge{market ? ` · ${market.name}` : ''}</p>
            <h1 id="lifestyle-title">The city, arranged.</h1>
            <p className="lede">{isMember ? life.description : 'Services you can ask Quintara to arrange. Members also have the partners in the directory, and their privileges.'}</p>
            <div className="row" style={{ marginTop: 22 }}>
              {isMember ? <><Link className="btn champ" href="/qera">Ask QÉRA</Link><Link className="btn quiet" href="/concierge">Concierge</Link></> : <><Link className="btn champ" href="/apply">Apply for membership</Link><a className="btn quiet" href="#curator">Lifestyle Curator</a></>}
            </div>
          </div>
          <div className="ph"><Scene name="spa" sizes="(max-width: 760px) 90vw, 45vw" eager /></div>
        </div>
      </section>
      <div style={{ height: '2.5rem' }} />
      <LifestyleCurator />
      <Suspense fallback={<Loading />}><LifestyleDirectory isMember={isMember} /></Suspense>
      {isMember ? <YourCodes /> : null}
    </>
  );
}

function YourCodes() {
  const redemptions = useResource((api) => api.listMyRedemptions());
  return (
    <section id="codes" className="panel" style={{ marginTop: '2.5rem', scrollMarginTop: '9rem' }}>
      <h3>Your codes</h3>
      <ResourceView resource={redemptions} isEmpty={(list) => list.length === 0} empty={<p className="muted" style={{ paddingTop: '0.8rem' }}>Codes you redeem appear here.</p>}>
        {(list) => list.map((r) => (
          <div className="panel-item" key={r.id}>
            <div><strong style={{ fontWeight: 500 }}>{r.privilegeTitle}</strong><small>{r.partnerName}. {new Date(r.redeemedAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}.</small></div>
            <span className="tag accent">{r.code}</span>
          </div>
        ))}
      </ResourceView>
    </section>
  );
}
