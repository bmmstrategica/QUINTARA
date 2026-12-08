'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useMarket, usePermission, useResource, useSession } from '@quintara/app-core';
import { LifestyleCurator, LifestyleDirectory } from '@/components/lifestyle-services';
import { Loading, ResourceView } from '@/components/states';
import { isEdited, useSection } from '@/components/section-copy';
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
            <p className="lede">{isEdited(life, 'lifestyle') ? life.description : isMember ? 'Partners and services chosen by the house, booked by QÉRA, and a Curator for everything else.' : 'The partners and services chosen by the house. Members also enjoy a privilege at each partner, and QÉRA to book them.'}</p>
            <div className="row" style={{ marginTop: 22 }}>
              {isMember ? <><Link className="btn champ" href="/qera">Ask QÉRA</Link><Link className="btn quiet" href="/concierge">Concierge requests</Link></> : <><Link className="btn champ" href="/apply">Apply for membership</Link><a className="btn quiet" href="#curator">Lifestyle Curator</a></>}
            </div>
          </div>
          <div className="ph"><Scene name="spa" sizes="(max-width: 760px) 90vw, 45vw" eager /></div>
        </div>
      </section>
      <Suspense fallback={<Loading />}><LifestyleDirectory isMember={isMember} /></Suspense>
      <LifestyleCurator />
      {isMember ? <YourCodes /> : null}
    </>
  );
}

/** Your privileges, as the mockup: each code a member has redeemed, as a card to show or copy at the door. */
function YourCodes() {
  const redemptions = useResource((api) => api.listMyRedemptions());
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (code: string) => { try { await navigator.clipboard.writeText(code); setCopied(code); } catch { setCopied(null); } };
  return (
    <section id="codes" className="codes" aria-labelledby="codes-title">
      <h2 id="codes-title">Your privileges</h2>
      <ResourceView resource={redemptions} isEmpty={(list) => list.length === 0} empty={<p className="muted">Codes you redeem from a partner’s page appear here.</p>}>
        {(list) => (
          <div className="code-grid">
            {list.map((r) => (
              <article className="code-card" key={r.id} aria-label={`${r.partnerName}: ${r.privilegeTitle}`}>
                <p className="kick">{r.partnerName}</p>
                <h3>{r.privilegeTitle}</h3>
                <small className="muted">Redeemed {new Date(r.redeemedAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}</small>
                <div className="code-row"><code>{r.code}</code><button type="button" className="btn quiet small" onClick={() => void copy(r.code)}>{copied === r.code ? 'Copied' : 'Copy code'}</button></div>
              </article>
            ))}
          </div>
        )}
      </ResourceView>
    </section>
  );
}
