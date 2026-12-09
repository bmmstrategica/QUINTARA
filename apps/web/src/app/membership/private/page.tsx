'use client';

/**
 * Quintara Private: the members' club, by application. Every member has the same privileges; Emerald, Platinum and
 * Obsidian are the terms (3, 6 and 12 months). Payment follows approval. Visiting for a season is Private Residency.
 */
import Link from 'next/link';
import { useSession } from '@quintara/app-core';
import { formatMoney, PRIVATE_BENEFITS, PRIVATE_TERM_MONTHS } from '@quintara/domain';
import type { MembershipProduct } from '@quintara/domain';
import { useCatalogue } from '@/components/membership-ecosystem';
import { ApplyBar, CineHero, Closing, Ticker, useReveal } from '@/components/membership-immersive';
import { ResourceView } from '@/components/states';

const STEPS = [
  ['Apply', 'Tell us about yourself and choose your term. It takes a few minutes.'],
  ['Committee review', 'Every application is read by the membership committee.'],
  ['Approval', 'Once approved, you complete your membership. You never pay before.'],
  ['Welcome', 'Your credentials, your concierge and the Club, from the first day.'],
] as const;

export default function PrivatePage() {
  const reveal = useReveal();
  const cat = useCatalogue();
  const { session } = useSession();
  return (
    <div ref={reveal} className="membership-page mxi mxp mx-immersive">
      <CineHero scene="lounge" eyebrow={['Quintara Private', 'The Club · 3, 6 or 12 months · By application']} title="Belong to something extraordinary."
        lede="The private members’ club. One membership, the same privileges for every member: choose only how long you would like to belong."
        primary={{ label: 'Apply to the Club', href: '/apply?for=private' }} secondary={{ label: 'See the terms', href: '#terms' }} next="#privileges" />
      <Ticker items={PRIVATE_BENEFITS} />
      <section className="mxp-split" aria-labelledby="privileges">
        <div data-reveal>
          <p className="mxi-name">One membership</p>
          <h2 id="privileges">Every privilege, for every member.</h2>
          <p className="mxp-note">Emerald, Platinum and Obsidian share everything the Club offers. Only the time you choose is different.</p>
        </div>
        <ol className="mxp-list">{PRIVATE_BENEFITS.map((b, i) => <li key={b} data-reveal style={{ ['--i' as string]: i % 5 }}><span>{String(i + 1).padStart(2, '0')}</span>{b}</li>)}</ol>
      </section>

      <ResourceView resource={cat}>{(c) => {
        const tiers = c.products.filter((p) => p.category === 'private' && p.tier).sort((a, b) => PRIVATE_TERM_MONTHS[a.tier!] - PRIVATE_TERM_MONTHS[b.tier!]);
        if (!tiers.length) return <p className="notice">The Club’s terms are being finalised. You can apply for membership today. <Link href="/apply?for=private">Apply</Link></p>;
        const base = tiers[0]!;
        const monthly = (p: MembershipProduct) => (p.priceMinor ?? 0) / PRIVATE_TERM_MONTHS[p.tier!];
        return (
          <section id="terms" className="mxp-terms-wrap" aria-labelledby="terms-t">
            <header className="mxp-section-head" data-reveal><p className="mxi-name">Choose your term</p><h2 id="terms-t">Three months, six months or a year.</h2></header>
            <div className="mxi-grid mxp-terms">{tiers.map((t, n) => {
              const months = PRIVATE_TERM_MONTHS[t.tier!];
              const saving = Math.round(monthly(base) * months - (t.priceMinor ?? 0));
              return (
                <article key={t.id} className={`mxi-card mxp-term${t.tier === 'obsidian' ? ' private' : ''}`} data-reveal style={{ ['--i' as string]: n }}>
                  <div className="mxi-top"><span className="mxp-months"><b>{months}</b><span>months</span></span>{t.tier === 'obsidian' ? <span className="mxi-meta"><span>The full year</span></span> : null}</div>
                  <p className="mxi-name">{t.name}</p>
                  <h3>{t.line || `${months} months in the Club.`}</h3>
                  <div className="mxi-foot">
                    <p className="mxi-price"><strong>{t.priceMinor === null ? 'On application' : formatMoney(t.priceMinor, t.currency)}</strong>{t.priceMinor ? <span>{formatMoney(Math.round(monthly(t)), t.currency)} a month{saving > 0 ? ` · saves ${formatMoney(saving, t.currency)}` : ''}</span> : null}</p>
                    {session ? null : <Link className="mxi-cta" href={`/apply?for=${t.tier}`}><span>Apply for {t.name.replace('Quintara ', '')}</span><span className="mxi-arrow" aria-hidden="true">→</span></Link>}
                  </div>
                </article>
              );
            })}</div>
            <p className="mxp-fine">Paid once, after approval. Every term includes all the privileges above. Prices in South African rand.</p>
            {session ? <p className="row"><Link className="mxi-cta mxp-inline" href="/profile"><span>Your membership</span><span className="mxi-arrow" aria-hidden="true">→</span></Link></p> : null}
          </section>
        );
      }}</ResourceView>

      <section className="mxp-steps-wrap" aria-labelledby="how">
        <header className="mxp-section-head" data-reveal><p className="mxi-name">How it works</p><h2 id="how">By application, never by checkout.</h2></header>
        <ol className="mxp-steps">{STEPS.map(([t, d], i) => <li key={t} data-reveal style={{ ['--i' as string]: i }}><span className="mxi-no" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><h3>{t}</h3><p>{d}</p></li>)}</ol>
      </section>

      <Closing scene="dinner" kicker="Quintara Private" title="The Club is waiting for you." cta={{ label: 'Apply to the Club', href: '/apply?for=private' }}>
        <p>Every application is read by the membership committee. You pay only once approved, from R 10 000 for three months.</p>
      </Closing>
      <ApplyBar label="Quintara Private" detail="From R 10 000 · 3, 6 or 12 months · by application" href="/apply?for=private" hideWhen="#terms" />
      <div className="mxi-access mxp-aside" data-reveal>
        <span className="mxi-no" aria-hidden="true">00</span>
        <div><p className="mxi-name">Quintara Private Residency · temporary stay</p><h3>Visiting for a season?</h3><p>Selected private privileges for 14 to 180 days, by approval.</p></div>
        <Link className="mxi-cta" href="/membership/residency"><span>See Private Residency</span><span className="mxi-arrow" aria-hidden="true">→</span></Link>
      </div>
    </div>
  );
}
