'use client';

/**
 * The QÉRA subscriptions and the memberships, with their prices, under QÉRA's orbital introduction (on the home page
 * and at /qera) for everyone who is not yet a member, visitors without an account included. Each has its next step:
 * a free account, a membership, or an application.
 *
 * Prices come from the API (only plans management has approved) and follow the chosen display currency.
 */
import Link from 'next/link';
import { useResource } from '@quintara/app-core';
import { formatMoney } from '@quintara/domain';
import type { MembershipProduct } from '@quintara/domain';
import { QeraMark } from './qera-lodestar';

interface QeraSubscription { key: 'essential' | 'plus' | 'elite' | 'enterprise'; name: string; priceMinor: number | null; currency: string; period: string; features: string[]; includedWith: string }
interface Catalogue { products: MembershipProduct[] }

const price = (p: QeraSubscription) => (p.priceMinor === null ? 'On request' : p.priceMinor === 0 ? 'Free' : formatMoney(p.priceMinor, p.currency));
const from = (list: MembershipProduct[]) => {
  const priced = list.filter((p) => p.priceMinor !== null && p.billing !== 'free').sort((a, b) => (a.priceMinor ?? 0) - (b.priceMinor ?? 0));
  const p = priced[0];
  if (!p) return list.some((x) => x.billing === 'free') ? 'Complimentary' : 'By application';
  return `From ${formatMoney(p.priceMinor!, p.currency)}${p.billing === 'month' ? ' a month' : p.billing === 'year' ? ' a year' : ''}`;
};

export function QeraSubscriptions({ signedIn }: { signedIn: boolean }) {
  const data = useResource(async (api) => {
    const [subs, cat] = await Promise.all([
      api.call<{ plans: QeraSubscription[] }>('GET', '/v1/qera/subscriptions').catch(() => ({ plans: [] as QeraSubscription[] })),
      api.call<Catalogue>('GET', '/v1/memberships/catalogue').catch(() => ({ products: [] as MembershipProduct[] })),
    ]);
    return { plans: subs.plans.filter((p) => p.key !== 'enterprise'), products: cat.products };
  }, []);
  const plans = data.data?.plans ?? [];
  const products = data.data?.products ?? [];
  const start = signedIn ? { href: '/qera', label: 'Open QÉRA' } : { href: '/join', label: 'Create a free account' };
  const cta = (p: QeraSubscription) => (p.key === 'essential' ? start : p.key === 'plus' ? { href: '/membership/plus', label: 'Get Quintara Plus' } : { href: '/apply', label: 'Apply for membership' });
  const memberships: { key: string; name: string; line: string; href: string; action: string; list: MembershipProduct[] }[] = [
    { key: 'access', name: 'Quintara Access', line: 'Your gateway: open experiences, Maison Quintara and QÉRA Essential.', href: signedIn ? '/membership' : '/join', action: signedIn ? 'Your account' : 'Join free', list: products.filter((p) => p.category === 'access') },
    { key: 'plus', name: 'Quintara Plus', line: 'Elevate your everyday: member prices, privileges and QÉRA Plus.', href: '/membership/plus', action: 'See Plus', list: products.filter((p) => p.category === 'plus') },
    { key: 'passport', name: 'Passport', line: 'For visitors and nomads: Quintara for the days you are here, with QÉRA Plus.', href: '/membership/passport', action: 'See Passport', list: products.filter((p) => p.category === 'passport') },
    { key: 'private', name: 'Quintara Private', line: 'The full club, by application: introductions, the house’s evenings and QÉRA Executive.', href: '/apply', action: 'Apply', list: products.filter((p) => p.category === 'private' || p.category === 'private_residency') },
  ];

  return (
    <>
      {/* ---------- QÉRA subscriptions ---------- */}
      <section id="qsx-plans" className="bleed zone-surface band qsx" aria-labelledby="qsx-plans-title">
        <div className="zone-inner">
          <div className="sec-h"><div><p className="kick">QÉRA subscriptions</p><h2 id="qsx-plans-title">Start free. Go further with a membership.</h2><p className="muted">QÉRA Plus and QÉRA Executive come with Quintara’s memberships. Prices are monthly{plans.some((p) => p.currency !== 'ZAR') ? '' : ', in South African rand unless you choose another currency'}.</p></div></div>
          <div className="qsx-plans">
            {(plans.length ? plans : PLACEHOLDER).map((p) => {
              const c = cta(p), top = p.key === 'elite';
              return (
                <article key={p.key} className={`qsx-plan ${p.key}${top ? ' top' : ''}`}>
                  {top ? <span className="tag gold">The complete Chief of Staff</span> : null}
                  <h3>{p.name}</h3>
                  {p.key === 'elite'
                    ? <p className="qsx-price"><b>Complimentary</b><span> for members</span></p>
                    : <p className="qsx-price"><b>{data.status === 'loading' ? '…' : price(p)}</b>{p.priceMinor ? <span> a {p.period}</span> : null}</p>}
                  <p className="qsx-with">{p.key === 'essential' ? 'Free, for everyone with an account' : p.key === 'elite' ? `Included with ${p.includedWith}, at no extra cost` : `Included with ${p.includedWith}`}</p>
                  <ul className="ticks">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                  <Link className={`btn${top ? ' gold' : p.key === 'essential' ? '' : ' quiet'}`} href={c.href}>{c.label}</Link>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* ---------- Memberships ---------- */}
      <section className="band qsx" aria-labelledby="qsx-memb">
        <div className="sec-h"><div><p className="kick">Memberships</p><h2 id="qsx-memb">Choose how you belong</h2><p className="muted">Every membership includes QÉRA. Private membership is by application: a person reads every one.</p></div><Link className="btn quiet small" href="/membership">Compare memberships <span aria-hidden="true">→</span></Link></div>
        <div className="qsx-memb">
          {memberships.map((m) => (
            <Link key={m.key} href={m.href} className={`qsx-m ${m.key}`}>
              <span className="kick">{m.key === 'private' ? 'By application' : m.key === 'access' ? 'Free' : 'Membership'}</span>
              <h3>{m.name}</h3>
              <p>{m.line}</p>
              <b className="qsx-from">{m.key === 'private' ? 'By application · QÉRA Executive complimentary' : data.status === 'loading' ? '…' : from(m.list)}</b>
              <span className="qsx-go">{m.action} <span aria-hidden="true">→</span></span>
            </Link>
          ))}
        </div>
        <div className="qsx-final">
          <QeraMark size={34} bare />
          <div><h3>Begin with QÉRA today.</h3><p>A free account takes a minute. Apply for membership when you are ready.</p></div>
          <div className="row"><Link className="btn lsx-gold" href={start.href}>{start.label}</Link><Link className="btn quiet" href="/apply">Apply for membership</Link></div>
        </div>
      </section>
    </>
  );
}

// Shown only until the plans arrive (or if they cannot be read), so the section never appears empty.
const PLACEHOLDER: QeraSubscription[] = [
  { key: 'essential', name: 'QÉRA Essential', priceMinor: 0, currency: 'ZAR', period: 'month', features: ['Daily Brief', 'Agenda with Google Calendar', 'Gmail intelligence', 'Memory', 'Voice'], includedWith: 'Free, for everyone' },
  { key: 'plus', name: 'QÉRA Plus', priceMinor: null, currency: 'ZAR', period: 'month', features: ['Everything in Essential', 'Multi-step instructions', 'Meeting preparation and follow-ups'], includedWith: 'Quintara Plus and Passport' },
  { key: 'elite', name: 'QÉRA Executive', priceMinor: null, currency: 'ZAR', period: 'month', features: ['Everything in Plus', 'Priority handling by the Lifestyle Curator'], includedWith: 'Quintara Private' },
];
