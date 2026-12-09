'use client';

import Link from 'next/link';
import { useResource, useSession } from '@quintara/app-core';
import { PN_BRAND } from '@quintara/domain';
import type { PnCategory } from '@quintara/domain';
import type { Scene as SceneName } from '@quintara/design-tokens';
import { Scene } from '@/components/scene';
import { fallbackCategories } from '@/components/partnerships';

const SCENE: Record<string, SceneName> = {
  lifestyle_hospitality: 'villa', experiences_sponsorships: 'dinner2', maison_retail: 'boutique-window', corporate_institutional: 'lounge',
  technology_innovation: 'johannesburg2', strategic_international: 'yacht', member_benefits: 'spa', other_commercial: 'winelands',
};
const WHY = [
  ['A discerning audience', 'Founders, executives, creatives and visitors of means, who book, buy and recommend.'],
  ['QÉRA, the Chief of Staff', 'Your privileges and experiences, suggested by QÉRA at the right moment to the right member.'],
  ['Experiences that are remembered', 'Signature evenings, intimate dinners and private events, co-created with our partners.'],
  ['One partner account', 'Member benefits, Experiences, bookings, campaigns and settlements in one Partner Portal.'],
] as const;
const STEPS = [
  ['Register', 'Create your partner account and describe your organisation. No membership is needed.'],
  ['Propose', 'Tell us what you would like to build with Quintara, for our members and for you.'],
  ['Assessment', 'Our partnerships team reviews every proposal carefully, with due diligence.'],
  ['Discovery', 'A conversation, then the commercial terms, agreed together.'],
  ['Partnership', 'An agreement, a launch, and a relationship manager who looks after you.'],
] as const;

/** The Quintara Partnership Network: open to everyone, members or not. */
export default function PartnershipsPage() {
  const { session, guest } = useSession();
  const signedIn = Boolean(session || guest);
  const net = useResource((api) => api.call<{ categories: PnCategory[]; activePartners: number }>('GET', '/v1/partnerships').catch(() => ({ categories: fallbackCategories(), activePartners: 0 })), []);
  const categories = net.status === 'ready' ? net.data.categories : fallbackCategories();
  const signInHref = signedIn ? '/partnerships/portal' : '/sign-in?next=/partnerships/portal';
  return (
    <>
      <section className="cine bleed top-hero pn-hero" aria-labelledby="pn-title">
        <Scene name="penthouse" sizes="100vw" eager />
        <div className="zone-inner">
          <p className="kick">The Quintara Partnership Network</p>
          <h1 id="pn-title">{PN_BRAND.tagline}</h1>
          <p className="lede">For hotels and restaurants, brands and maisons, institutions and innovators who share our standards. Propose a partnership with Quintara, and follow it from first conversation to launch.</p>
          <div className="row pn-ctas">
            <Link className="btn champ" href="/partnerships/apply">{PN_BRAND.cta}</Link>
            <Link className="btn quiet" href={signInHref}>{PN_BRAND.signIn}</Link>
          </div>
        </div>
      </section>

      <section className="pn-intro" aria-labelledby="pn-why">
        <div>
          <p className="kick">Why partner with Quintara</p>
          <h2 id="pn-why">A private ecosystem, built on taste and trust.</h2>
          <p className="lede">Quintara brings together a members’ club, signature Experiences, Maison Quintara, a lifestyle concierge and QÉRA, our AI Chief of Staff. Our partners are part of that ecosystem: chosen with care, introduced with intent and looked after personally.</p>
        </div>
        <ul className="pn-why">{WHY.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}</ul>
      </section>

      <section className="pn-cats" aria-labelledby="pn-cats-t">
        <p className="kick">Partnership categories</p>
        <h2 id="pn-cats-t">Eight ways to build something together.</h2>
        <div className="pn-cat-grid">
          {categories.map((c, i) => (
            <article key={c.key} className="pn-cat">
              <div className="pn-cat-img"><Scene name={SCENE[c.key] ?? 'cape-town'} sizes="(max-width: 700px) 100vw, 33vw" /></div>
              <div className="pn-cat-body">
                <span className="pn-num">{String(i + 1).padStart(2, '0')}</span>
                <h3>{c.name}</h3>
                <p>{c.description}</p>
                {c.valueProposition ? <p className="pn-vp">{c.valueProposition}</p> : null}
                {c.opportunities.length ? <ul>{c.opportunities.map((o) => <li key={o}>{o}</li>)}</ul> : null}
                <Link className="pn-link" href={`/partnerships/apply?category=${c.key}`}>Propose a partnership <span aria-hidden="true">→</span></Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="pn-process zone-green bleed" aria-labelledby="pn-proc">
        <div className="zone-inner">
          <p className="kick">How it works</p>
          <h2 id="pn-proc">From proposal to partnership.</h2>
          <ol className="pn-steps">{STEPS.map(([t, d], i) => <li key={t}><span className="pn-num">{String(i + 1).padStart(2, '0')}</span><h3>{t}</h3><p>{d}</p></li>)}</ol>
          <p className="pn-fine">Registering and submitting a proposal is not an approval. Every partnership is decided by Quintara’s management and confirmed in a written agreement.</p>
        </div>
      </section>

      <section className="pn-close" aria-labelledby="pn-close-t">
        <h2 id="pn-close-t">Shall we begin?</h2>
        <p className="lede">It takes about fifteen minutes. You can save your proposal as a draft and return to it at any time.</p>
        <div className="row">
          <Link className="btn" href="/partnerships/apply">{PN_BRAND.cta}</Link>
          <Link className="btn quiet" href={signInHref}>{PN_BRAND.signIn}</Link>
        </div>
      </section>
    </>
  );
}
