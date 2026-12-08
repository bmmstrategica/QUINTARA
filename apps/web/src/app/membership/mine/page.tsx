'use client';

/**
 * Your membership: your cards (with the QR partners scan), what your membership includes now, your lifestyle credit
 * wallet, and each membership with its options (extend, upgrade, renewal, cancel, pay once approved).
 */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { formatMoney, HELD_STATUS_LABEL } from '@quintara/domain';
import type { EntitlementSet, HeldMembership, MembershipCard, Wallet } from '@quintara/domain';
import { Buy, Card, useCatalogue } from '@/components/membership-ecosystem';
import { ActionError, ResourceView } from '@/components/states';

function Held({ m, reload }: { m: HeldMembership; reload: () => void }) {
  const cat = useCatalogue();
  const [mode, setMode] = useState<'extend' | 'upgrade' | 'pay' | null>(null);
  const [pick, setPick] = useState('');
  const act = useAction(async (api, action: string) => { await api.call('POST', `/v1/memberships/${m.id}`, { action }); reload(); return true; });
  const d = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  const same = (cat.data?.products ?? []).filter((p) => p.category === m.category && p.status === 'active');
  const product = (cat.data?.products ?? []).find((p) => p.id === m.productId);
  const target = same.find((p) => p.id === pick) ?? null;
  return (
    <div className="panel stack">
      <div className="row between"><h3>{m.productName}</h3><span className="tag">{HELD_STATUS_LABEL[m.status]}</span></div>
      <p className="small muted">{m.startsAt ? `${d(m.startsAt)}${m.endsAt ? ` to ${d(m.endsAt)}` : ''}` : m.arrivalDate ? `${d(m.arrivalDate)} to ${d(m.departureDate)}` : ''}{m.group !== 'individual' ? ` · ${m.group}: ${m.holders.map((h) => h.name || h.email).join(', ')}` : ''}{m.category === 'plus' ? ` · ${m.autoRenew ? 'renews automatically' : 'does not renew'}` : ''}</p>
      <div className="row wrap">
        {m.category === 'passport' && ['active', 'expiring', 'scheduled'].includes(m.status) ? <><button className="btn quiet small" onClick={() => setMode('extend')}>Extend</button><button className="btn quiet small" onClick={() => setMode('upgrade')}>Upgrade</button></> : null}
        {m.category === 'plus' && ['active', 'expiring'].includes(m.status) ? <button className="btn quiet small" disabled={act.pending} onClick={() => void act.run(m.autoRenew ? 'renew_off' : 'renew_on')}>{m.autoRenew ? 'Turn renewal off' : 'Renew automatically'}</button> : null}
        {m.status === 'approved' && product ? <button className="btn small" onClick={() => setMode('pay')}>Complete your membership</button> : null}
        {['active', 'expiring', 'scheduled', 'awaiting_payment'].includes(m.status) ? <button className="link small" disabled={act.pending} onClick={() => { if (window.confirm(m.status === 'awaiting_payment' ? 'Withdraw this unpaid purchase?' : 'Cancel? It stays active until the end of its term, then you are on Quintara Access.')) void act.run('cancel'); }}>Cancel</button> : null}
      </div>
      {mode === 'extend' || mode === 'upgrade' ? <>
        <label>{mode === 'extend' ? 'Extend with' : 'Upgrade to'}<select value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose a package</option>{same.filter((p) => mode === 'extend' || (p.durationDays ?? 0) > (product?.durationDays ?? 0)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {target ? <Buy product={target} extendsId={mode === 'extend' ? m.id : undefined} upgradeFromId={mode === 'upgrade' ? m.id : undefined} defaults={{ startDate: m.startsAt?.slice(0, 10) }} /> : null}
      </> : null}
      {mode === 'pay' && product ? <Buy product={product} defaults={{ arrival: m.arrivalDate ?? undefined, departure: m.departureDate ?? undefined, startDate: m.arrivalDate ?? undefined }} /> : null}
      <ActionError error={act.error} />
    </div>
  );
}

export default function MyMembershipPage() {
  const { session, guest, status } = useSession();
  const signedIn = Boolean(session || guest);
  const cards = useResource((api) => (signedIn ? api.call<MembershipCard[]>('GET', '/v1/memberships/cards') : Promise.resolve([])), [signedIn]);
  const ent = useResource((api) => (signedIn ? api.call<EntitlementSet>('GET', '/v1/memberships/entitlements') : Promise.resolve(null)), [signedIn]);
  const wallet = useResource((api) => (signedIn ? api.call<Wallet>('GET', '/v1/memberships/wallet') : Promise.resolve(null)), [signedIn]);
  const mine = useResource((api) => (signedIn ? api.call<HeldMembership[]>('GET', '/v1/memberships/mine') : Promise.resolve([])), [signedIn]);
  const reload = () => { cards.reload(); ent.reload(); wallet.reload(); mine.reload(); };
  if (status === 'ready' && !signedIn) return <div className="membership-page mx-sub"><h1>Your membership</h1><p><Link href="/sign-in">Sign in</Link> to see your card, benefits and wallet.</p></div>;
  return (
    <div className="membership-page mx-sub">
      <p className="kick">Membership</p>
      <h1>Your membership</h1>
      {typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('done') ? <p className="notice" role="status">Thank you. Your membership is confirmed.</p> : null}
      <ResourceView resource={cards}>{(list) => <div className="mx-cards">{list.map((c) => <Card key={c.credentialNo} card={c} />)}</div>}</ResourceView>
      <div className="mx-grid">
        <section className="panel stack" aria-labelledby="inc">
          <h2 id="inc">What your membership includes now</h2>
          <ResourceView resource={ent}>{(e) => e ? <>
            <p className="small muted">{e.tierName}{e.expiresAt ? ` · until ${new Date(e.expiresAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</p>
            <ul className="ticks">{e.entitlements.map((x) => <li key={x.key}>{x.label}{x.type === 'allowance' ? ` (${x.remaining} of ${x.limit} left this ${x.period === 'term' ? 'stay' : 'month'})` : ''}</li>)}</ul>
            {e.upgrades.length ? <><h3>Worth considering</h3>{e.upgrades.map((u) => <p key={u.key} className="small"><Link href={u.key.startsWith('passport') ? '/membership/passport' : u.key.startsWith('plus') ? '/membership/plus' : '/membership/private'}>{u.name}</Link>: {u.why}</p>)}</> : null}
          </> : null}</ResourceView>
        </section>
        <section className="panel stack" aria-labelledby="wal">
          <h2 id="wal">Lifestyle credits</h2>
          <ResourceView resource={wallet}>{(w) => w ? <>
            <p className="mx-balance">{formatMoney(w.balanceMinor, w.currency)}</p>
            {w.expiringSoonMinor ? <p className="small">{formatMoney(w.expiringSoonMinor, w.currency)} expires soon{w.nextExpiry ? `, on ${new Date(w.nextExpiry).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' })}` : ''}.</p> : null}
            <ul className="mx-ledger">{w.entries.slice(0, 12).map((x) => <li key={x.id}><span>{x.note || x.kind}{x.partner ? ` · ${x.partner}` : ''}</span><span className={x.amountMinor < 0 ? 'neg' : ''}>{formatMoney(x.amountMinor, x.currency)}</span></li>)}</ul>
            <p className="small muted">{w.terms}</p>
          </> : null}</ResourceView>
        </section>
      </div>
      <h2>Your memberships</h2>
      <ResourceView resource={mine} isEmpty={(l) => l.length === 0} empty={<p className="muted">You are on Quintara Access. <Link href="/membership">See memberships</Link>.</p>}>{(l) => <div className="stack">{l.map((m) => <Held key={m.id} m={m} reload={reload} />)}</div>}</ResourceView>
    </div>
  );
}
