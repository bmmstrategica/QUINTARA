'use client';

/**
 * Quintara Private: the permanent members' club (Emerald, Platinum, Obsidian), by application and invitation. Payment
 * follows approval. Visiting for a season is Private Residency, which has its own page.
 */
import Link from 'next/link';
import { useSession } from '@quintara/app-core';
import { MEMBERSHIP_ADMISSION_LABEL } from '@quintara/domain';
import { price, useCatalogue } from '@/components/membership-ecosystem';
import { ResourceView } from '@/components/states';

export default function PrivatePage() {
  const cat = useCatalogue();
  const { session } = useSession();
  return (
    <div className="membership-page mx-sub mx-private-page">
      <header className="mx-priv-hero">
        <span className="mx-badge">Permanent · Annual · The Club</span>
        <p className="mx-kicker">Quintara Private</p>
        <h1>Belong to something extraordinary.</h1>
        <p className="lede">The private members’ club, by application and invitation. Every application is reviewed by the membership committee; payment follows approval, never the other way round.</p>
      </header>
      <ResourceView resource={cat}>{(c) => {
        const tiers = c.products.filter((p) => p.category === 'private');
        return <>
          <div className="mx-tiers">{tiers.map((t) => (
            <article key={t.id} className={`mx-tier ${t.tier ?? ''}`}>
              <p className="mx-badge">{MEMBERSHIP_ADMISSION_LABEL[t.admission]}</p>
              <h2>{t.name}</h2>
              <p className="mx-price">{price(t)}</p>
              <ul className="ticks">{t.benefits.map((b) => <li key={b}>{b}</li>)}</ul>
              {session ? null : t.admission === 'invitation' ? <p className="mx-invite">By invitation of the Club</p> : <Link className="mx-cta" href={`/apply?for=${t.tier ?? 'private'}`}>Apply for {t.name.replace('Quintara ', '')}</Link>}
            </article>
          ))}</div>
          {!tiers.length ? <p className="notice">Emerald, Platinum and Obsidian are being finalised. You can apply for membership today. <Link href="/apply?for=private">Apply</Link></p> : null}
          {session ? <p className="row"><Link className="btn" href="/profile">Your membership</Link></p> : null}
          <aside className="mx-to-res">
            <span className="mx-badge">Temporary stay</span>
            <div><b>Visiting for a season?</b><p>Quintara Private Residency gives selected private privileges for 14 to 180 days, by approval.</p></div>
            <Link className="mx-cta" href="/membership/residency">See Private Residency</Link>
          </aside>
        </>;
      }}</ResourceView>
    </div>
  );
}
