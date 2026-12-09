'use client';

/**
 * Pieces of the membership ecosystem shared by the membership pages: the catalogue, prices as they are (never a price
 * that is not on sale), the digital card with its QR, and the purchase flow (quote, pay, return).
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toDataURL } from 'qrcode';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { formatMoney, HELD_STATUS_LABEL } from '@quintara/domain';
import type { GroupKind, MembershipCard, MembershipCategory, MembershipProduct, Quote } from '@quintara/domain';
import { ActionError } from '@/components/states';

export interface Catalogue { live: boolean; sales: { plus: boolean; passport: boolean; private_residency: boolean }; categories: { key: MembershipCategory; name: string; line: string; audience: string }[]; products: MembershipProduct[] }
export const useCatalogue = () => useResource((api) => api.call<Catalogue>('GET', '/v1/memberships/catalogue'), []);
export const price = (p: MembershipProduct) => (p.billing === 'free' ? 'Complimentary' : p.priceMinor === null ? 'On application' : `${formatMoney(p.priceMinor, p.currency)}${p.billing === 'month' ? ' a month' : p.billing === 'year' ? ' a year' : ''}`);
export const days = (p: MembershipProduct) => (p.durationDays ? `${p.durationDays} days` : '');

export function Card({ card }: { card: MembershipCard }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => { void toDataURL(card.qrToken, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#0A0B0C', light: '#FFFFFF' } }).then(setQr, () => setQr(null)); }, [card.qrToken]);
  const d = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) : null);
  return (
    <div className={`mx-card mx-${card.category}`} aria-label={`${card.categoryName} card`}>
      <div className="mx-card-top"><span className="mx-card-brand">QUINTARA</span><span className="mx-card-cat">{card.categoryName}</span></div>
      <div className="mx-card-mid">
        <div>
          <p className="mx-card-name">{card.name}</p>
          <p className="mx-card-tier">{card.tierName}{card.charter ? ' · Charter Member' : ''}</p>
          <p className="mx-card-no">{card.credentialNo}{card.charterNo ? ` · ${card.charterNo}` : ''}</p>
          <p className="mx-card-dates">{HELD_STATUS_LABEL[card.status]}{card.startsAt ? ` · from ${d(card.startsAt)}` : ''}{card.endsAt ? ` · until ${d(card.endsAt)}` : ''}</p>
        </div>
        {qr ? <img className="mx-qr" src={qr} alt="Membership QR code for partners to scan" width={120} height={120} /> : null}
      </div>
      <p className="mx-card-foot">Your City. Your Lifestyle. Your World.</p>
    </div>
  );
}

/** Quote, then buy: the person sees exactly what they pay and what they get before anything is charged. */
export function Buy({ product, defaults, extendsId, upgradeFromId }: { product: MembershipProduct; defaults?: { startDate?: string; arrival?: string; departure?: string; group?: GroupKind }; extendsId?: string; upgradeFromId?: string }) {
  const { session, guest } = useSession();
  const today = new Date().toISOString().slice(0, 10);
  const [start, setStart] = useState(defaults?.startDate ?? today);
  const [group, setGroup] = useState<GroupKind>(defaults?.group ?? 'individual');
  const [partner, setPartner] = useState({ email: '', name: '' });
  const [deps, setDeps] = useState<{ name: string; email: string; birthYear: string }[]>([]);
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState(''), [renew, setRenew] = useState(false);
  const [q, setQ] = useState<Quote | null>(null);
  const ref = typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('ref') ?? window.localStorage.getItem('q_ref') ?? undefined) : undefined;
  const body = () => ({
    productId: product.id, group, startDate: start, code: code || undefined, extendsId, upgradeFromId, autoRenew: renew, affiliate: ref,
    arrivalDate: defaults?.arrival, departureDate: defaults?.departure, destination: 'Cape Town',
    holders: [...(group !== 'individual' && partner.email ? [{ email: partner.email, name: partner.name, role: 'partner' }] : []), ...(group === 'family' ? deps.filter((x) => x.email).map((x) => ({ email: x.email, name: x.name, role: 'dependant', birthYear: Number(x.birthYear) || null, consent })) : [])],
  });
  const quote = useAction(async (api) => { const r = await api.call<Quote>('POST', '/v1/memberships/quote', body()); setQ(r); return r; });
  const buy = useAction(async (api) => {
    const r = await api.call<{ membershipId: string; paymentId: string | null; checkout: string }>('POST', '/v1/memberships/purchase', body());
    if (r.checkout === 'none') { window.location.href = '/membership/mine?done=1'; return r; }
    if (r.checkout === 'direct') { await api.call('POST', `/v1/memberships/${r.membershipId}/pay`); window.location.href = '/membership/mine?done=1'; return r; }
    const c = await api.call<{ url: string }>('POST', '/v1/payments/checkout', { purpose: 'membership_pass', id: r.membershipId, returnUrl: `${window.location.origin}/payments/return` });
    window.location.href = c.url;
    return r;
  });
  if (!session && !guest) return <p className="muted small"><Link href="/join">Create a free account</Link> or <Link href="/sign-in">sign in</Link> to continue. Visiting from abroad? You can buy before you arrive.</p>;
  return (
    <form className="stack mx-buy" onSubmit={(e) => { e.preventDefault(); void quote.run(); }}>
      {!extendsId ? <label>Start date<input type="date" min={today} value={start} onChange={(e) => { setStart(e.target.value); setQ(null); }} /></label> : null}
      {product.group ? (
        <div className="seg" role="group" aria-label="Who is it for">
          {(['individual', 'couple', 'family'] as const).filter((g) => g === 'individual' || (g === 'couple' ? product.group?.couple : product.group?.family)).map((g) => <button key={g} type="button" aria-pressed={group === g} onClick={() => { setGroup(g); setQ(null); }}>{g === 'individual' ? 'Just me' : g === 'couple' ? 'A couple' : 'Family'}</button>)}
        </div>
      ) : null}
      {group !== 'individual' ? <div className="grid-2"><label>Partner’s name<input value={partner.name} onChange={(e) => setPartner({ ...partner, name: e.target.value })} /></label><label>Partner’s email<input type="email" value={partner.email} onChange={(e) => setPartner({ ...partner, email: e.target.value })} /></label></div> : null}
      {group === 'family' ? <>
        {deps.map((dp, i) => <div key={i} className="grid-3"><label>Child’s name<input value={dp.name} onChange={(e) => setDeps(deps.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></label><label>Email (for their own sign-in)<input type="email" value={dp.email} onChange={(e) => setDeps(deps.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} /></label><label>Year of birth<input inputMode="numeric" value={dp.birthYear} onChange={(e) => setDeps(deps.map((x, j) => (j === i ? { ...x, birthYear: e.target.value } : x)))} /></label></div>)}
        {deps.length < (product.group?.maxDependants ?? 0) ? <button type="button" className="link" onClick={() => setDeps([...deps, { name: '', email: '', birthYear: '' }])}>Add a child</button> : null}
        {deps.length ? <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I am their parent or guardian and consent to their membership.</label> : null}
      </> : null}
      <label>Promotional code (optional)<input value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setQ(null); }} maxLength={30} /></label>
      {product.category === 'plus' ? <label className="check"><input type="checkbox" checked={renew} onChange={(e) => setRenew(e.target.checked)} /> Renew automatically with my saved card (you can turn this off at any time)</label> : null}
      {!q ? <button className="btn" disabled={quote.pending}>See the price</button> : (
        <div className="mx-quote">
          {q.lines.map((l, i) => <div key={i} className="mx-line"><span>{l.label}</span><span>{formatMoney(l.minor, q.currency)}</span></div>)}
          <div className="mx-line total"><span>Total</span><span>{formatMoney(q.totalMinor, q.currency)}</span></div>
          {q.creditsMinor ? <p className="small">Includes {formatMoney(q.creditsMinor, q.currency)} in lifestyle credits (promotional, not cash).</p> : null}
          <p className="small muted">{new Date(q.startsAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}{q.endsAt ? ` to ${new Date(q.endsAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}. Charged in {q.currency}.</p>
          {q.notes.map((n) => <p key={n} className="small muted">{n}</p>)}
          <button type="button" className="btn" disabled={buy.pending} onClick={() => void buy.run()}>{buy.pending ? 'One moment' : `Pay ${formatMoney(q.totalMinor, q.currency, 'en-ZA', { exact: true })}`}</button>
          <button type="button" className="link" onClick={() => setQ(null)}>Change</button>
        </div>
      )}
      <ActionError error={quote.error ?? buy.error} />
    </form>
  );
}

/** Shown where a category is not yet on sale: honest, with a way to be told. */
export function NotYet({ what }: { what: string }) {
  return <p className="notice">{what} is not on sale yet. Prices and benefits are being finalised; ask QÉRA or your Lifestyle Curator to be told when it opens.</p>;
}
