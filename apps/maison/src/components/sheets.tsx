'use client';

/**
 * Everything that opens over the page: a piece (the product page), the bag and checkout, signing in, the order
 * confirmation and tracking, the client space, the wishlist, search, QÉRA the stylist, and the second sign-in step.
 * The ordering, payment, wishlist and sign-in logic is the same as before; only the presentation changed.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, payThrough, useAction, useResource, useSecondStep, useSession } from '@quintara/app-core';
import { chargeText, deliveryFee, formatMoney, MAISON_CATEGORIES, ORDER_STAGE_LABEL, ORDER_STAGES, orderInputSchema, orderStageIndex } from '@quintara/domain';
import type { Order, Product, TwoFactorSetup } from '@quintara/domain';
import { Emblem } from './logo';
import { APP_URL, completeTheLook, Ic, keepBag, optionKind, Picture, useShop } from '@/lib/shop';
import type { Line } from '@/lib/shop';

const Close = ({ onClose, label = 'Close' }: { onClose: () => void; label?: string }) => <button type="button" className="textlink close" onClick={onClose}>{label}<Ic name="close" size={16} /></button>;

/* ---------- A piece: the product page ---------- */

export function PieceSheet({ product: p, onAdd, onClose, onChanged }: { product: Product | null; onAdd: (p: Product, option: string, quantity: number) => void; onClose: () => void; onChanged: () => void }) {
  const shop = useShop();
  const [option, setOption] = useState(p?.options[0] ?? '');
  const [quantity, setQuantity] = useState(1);
  const [zoom, setZoom] = useState<string | null>(null);
  const wish = useAction(async (api) => { if (p) await api.setWishlist(p.id, !p.wished); return true; });
  const look = useMemo(() => (p ? completeTheLook(p, shop.list) : []), [p, shop.list]);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }); setOption(p?.options[0] ?? ''); setQuantity(1); }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return <div className="sheet" role="dialog" aria-modal="true" aria-label="Piece"><Close onClose={onClose} /><p>This piece is no longer on the shelves.</p></div>;
  const soldOut = p.stock !== null && p.stock <= 0;
  const max = p.stock === null ? 20 : Math.max(1, Math.min(20, p.stock));
  const kind = optionKind(p.options);
  return (
    <div className="sheet piece-page" role="dialog" aria-modal="true" aria-labelledby="piece-title">
      <div ref={top} className="piece-top"><span className="crumbs">Maison Quintara / {p.category}{p.subcategory ? ` / ${p.subcategory}` : ''}</span><Close onClose={onClose} /></div>
      <div className="detail">
        <div className={`gallery${zoom ? ' zoomed' : ''}`} onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setZoom(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`); }} onMouseLeave={() => setZoom(null)} style={zoom ? ({ '--zoom-at': zoom } as React.CSSProperties) : undefined}>
          <Picture product={p} eager sizes="(max-width: 900px) 100vw, 55vw" />
        </div>
        <div className="buy">
          <p className="eyebrow">{p.subcategory || p.category}</p>
          <h2 id="piece-title">{p.title}</h2>
          <p className="maker">{p.maker ? `By ${p.maker}` : 'Maison Quintara'}</p>
          <div className="price-line">
            <span>{formatMoney(p.priceMinor, p.currency)}</span>
            {p.publicPriceMinor ? <><s>{formatMoney(p.publicPriceMinor, p.currency)}</s><span className="note">Your member price</span></> : null}
          </div>
          <p className="desc">{p.description}</p>
          {p.options.length > 1 ? (
            <div className="field"><span id="opt-label">{kind}: <b>{option}</b></span>
              <div className="options" role="group" aria-labelledby="opt-label">{p.options.map((o) => <button type="button" key={o} aria-pressed={option === o} onClick={() => setOption(o)}>{o}</button>)}</div>
            </div>
          ) : p.options[0] ? <p className="note">{kind}: {p.options[0]}</p> : null}
          <div className="buy-row">
            <div className="qty" role="group" aria-label="Quantity"><button type="button" aria-label="One fewer" onClick={() => setQuantity((n) => Math.max(1, n - 1))}><Ic name="minus" size={16} /></button><span aria-live="polite">{quantity}</span><button type="button" aria-label="One more" onClick={() => setQuantity((n) => Math.min(max, n + 1))}><Ic name="plus" size={16} /></button></div>
            <button type="button" className="btn wide" disabled={soldOut} onClick={() => onAdd(p, option, quantity)}>{soldOut ? 'Sold out' : 'Add to bag'}</button>
            {shop.isMember
              ? <button type="button" className={`iconbtn wish${p.wished ? ' on' : ''}`} disabled={wish.pending} aria-pressed={Boolean(p.wished)} aria-label={p.wished ? 'On your wishlist. Remove it' : 'Add to your wishlist'} onClick={async () => { if (await wish.run()) onChanged(); }}><Ic name="heart" /></button>
              : <button type="button" className="iconbtn wish" aria-label="Sign in to keep a wishlist" onClick={() => shop.open({ kind: 'signin' })}><Ic name="heart" /></button>}
          </div>
          {wish.error ? <p className="error" role="alert">{wish.error.message}</p> : null}
          <p className="note stock">{p.stock === null ? 'Made to order for you.' : soldOut ? 'Sold out for now.' : p.stock <= 3 ? `Only ${p.stock} available.` : 'Available to order.'}{p.membersOnly ? ' Kept for members.' : ''}</p>
          <button type="button" className="stylist-cta" onClick={() => shop.open({ kind: 'stylist', about: p })}><Ic name="star" size={18} /><span><b>Ask QÉRA to style this</b><small>What to wear it with, and what to give with it</small></span><Ic name="arrow" size={16} /></button>
          <div className="details">
            <details open><summary>The piece</summary><p>{p.description}</p><p className="note">{p.maker ? `Made by ${p.maker}. ` : ''}From the {p.category.toLowerCase()} department{p.subcategory ? `, ${p.subcategory.toLowerCase()}` : ''}.</p></details>
            <details><summary>Craftsmanship</summary><p>Every piece in the Maison is chosen from a maker we know by name, for the quality of its materials and the care in its making.{p.stock === null ? ' This piece is made to order for you, so allow a little time before it is dispatched.' : ''}</p></details>
            <details><summary>Delivery and returns</summary><p>Delivered by courier across South Africa, with tracking. You can cancel for a full refund until your order is being prepared. Card details are handled by the payment provider and never stored by Quintara.</p></details>
          </div>
        </div>
      </div>
      {look.length ? (
        <section className="look" aria-labelledby="look-title">
          <h3 id="look-title">Complete the look</h3>
          <div className="look-grid">{look.map((x) => <button type="button" key={x.id} className="mini-piece" onClick={() => shop.open({ kind: 'piece', id: x.id })}><span className="frame"><Picture product={x} sizes="(max-width: 700px) 45vw, 18vw" /></span><span><b>{x.title}</b><small>{formatMoney(x.priceMinor, x.currency)}</small></span></button>)}</div>
        </section>
      ) : null}
    </div>
  );
}

/* ---------- The bag and checkout ---------- */

export function BagSheet({ lines, isMember, onChange, onClose, onOrdered }: { lines: (Line & { product: Product })[]; isMember: boolean; onChange: (next: Line[]) => void; onClose: () => void; onOrdered: (order: Order) => void }) {
  const shop = useShop();
  const delivery = useResource((api) => api.listDeliveryOptions());
  const [chosen, setChosen] = useState('');
  const [guest, setGuest] = useState({ fullName: '', email: '' });
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState('');
  const create = useAction((api, input: Parameters<typeof api.createOrder>[0]) => api.createOrder(input));
  const pay = useAction((api, id: string) => payThrough(api, { purpose: 'boutique', id, returnUrl: `${window.location.origin}/` }, (a) => a.payOrder(id)));
  const goods = lines.reduce((n, l) => n + l.product.priceMinor * l.quantity, 0);
  const saved = lines.reduce((n, l) => n + (l.product.publicPriceMinor ? (l.product.publicPriceMinor - l.product.priceMinor) * l.quantity : 0), 0);
  const currency = lines[0]?.product.currency ?? 'ZAR';
  const options = delivery.data ?? [];
  const picked = chosen || (options.length === 1 ? options[0]!.id : '');
  const method = options.find((d) => d.id === picked) ?? null;
  const fee = method ? deliveryFee(method, goods) : 0;
  const total = goods + fee;
  const plain = (next: (Line & { product: Product })[]) => next.map(({ productId, option, quantity }) => ({ productId, option, quantity }));
  const suggestion = lines[0] ? completeTheLook(lines[0].product, shop.list, 6).filter((x) => !lines.some((l) => l.productId === x.id)).slice(0, 2) : [];

  async function order() {
    const input = { items: lines.map((l) => ({ productId: l.productId, option: l.option || undefined, quantity: l.quantity })), deliveryOptionId: picked, deliveryAddress: address, guest: isMember ? undefined : guest };
    const parsed = orderInputSchema.safeParse(input);
    if (!parsed.success) { setProblem(parsed.error.issues[0]?.message ?? 'Check your order'); return; }
    if (!isMember && (guest.fullName.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(guest.email))) { setProblem('Enter your name and email address'); return; }
    setProblem('');
    if (!window.confirm(`Place this order and pay ${chargeText(total, currency)}?`)) return;
    const created = await create.run(input);
    if (!created) return;
    const outcome = await pay.run(created.id);
    if (outcome?.kind === 'checkout') { keepBag([]); window.location.assign(outcome.url); return; }
    onOrdered(outcome?.result ?? created);
  }

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="bag-title">
      <div className="sheet-h"><h2 id="bag-title">Your bag</h2><Close onClose={onClose} /></div>
      {lines.length === 0 ? (
        <div className="empty-bag"><Emblem /><p>Your bag is empty.</p><button type="button" className="btn" onClick={onClose}>Discover the collection</button></div>
      ) : (
        <>
          <ol className="steps" aria-label="Checkout"><li>Your pieces</li><li>Delivery</li><li>{isMember ? 'Confirm' : 'Your details'}</li><li>Payment</li></ol>
          <div className="baglines">
            {lines.map((l) => (
              <div className="bagline" key={l.productId + l.option}>
                <div className="frame"><Picture product={l.product} sizes="96px" /></div>
                <div><b>{l.product.title}</b><small>{l.option ? `${optionKind(l.product.options)}: ${l.option} · ` : ''}{formatMoney(l.product.priceMinor, l.product.currency)} each</small>
                  <div className="qty small">
                    <button type="button" aria-label={`One fewer ${l.product.title}`} onClick={() => onChange(plain(lines.map((x) => (x === l ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x))))}><Ic name="minus" size={14} /></button>
                    <span>{l.quantity}</span>
                    <button type="button" aria-label={`One more ${l.product.title}`} onClick={() => onChange(plain(lines.map((x) => (x === l ? { ...x, quantity: Math.min(20, x.quantity + 1) } : x))))}><Ic name="plus" size={14} /></button>
                  </div>
                </div>
                <button type="button" className="textlink" onClick={() => onChange(plain(lines.filter((x) => x !== l)))}>Remove</button>
              </div>
            ))}
          </div>
          {suggestion.length ? <div className="bag-suggest"><p className="eyebrow">To go with it</p><div>{suggestion.map((x) => <button type="button" key={x.id} className="mini-piece row" onClick={() => shop.open({ kind: 'piece', id: x.id })}><span className="frame"><Picture product={x} sizes="64px" /></span><span><b>{x.title}</b><small>{formatMoney(x.priceMinor, x.currency)}</small></span></button>)}</div></div> : null}
          <fieldset className="delivery">
            <legend>Delivery</legend>
            {options.map((d) => (
              <label key={d.id}><input type="radio" name="delivery" checked={picked === d.id} onChange={() => setChosen(d.id)} />
                <span>{d.name}, {deliveryFee(d, goods) === 0 ? 'free' : formatMoney(deliveryFee(d, goods), d.currency)}<small>{d.description}{d.freeOverMinor && goods < d.freeOverMinor ? ` Free over ${formatMoney(d.freeOverMinor, d.currency)}.` : ''}</small></span>
              </label>
            ))}
          </fieldset>
          {isMember ? null : (
            <div className="group">
              <p className="legend">Your details</p>
              <label className="field">Your name<input value={guest.fullName} maxLength={120} autoComplete="name" onChange={(event) => setGuest({ ...guest, fullName: event.target.value })} /></label>
              <label className="field">Email address, for your confirmation and tracking<input type="email" value={guest.email} maxLength={200} autoComplete="email" onChange={(event) => setGuest({ ...guest, email: event.target.value })} /></label>
              <p className="note">A member? <button type="button" className="textlink" onClick={() => shop.open({ kind: 'signin' })}>Sign in</button> for member prices. Your bag is kept.</p>
            </div>
          )}
          <label className="field">Delivery address<textarea value={address} maxLength={500} autoComplete="street-address" placeholder="Street, suburb, city and postal code" onChange={(event) => setAddress(event.target.value)} /></label>
          <dl className="totals">
            <dt>Pieces</dt><dd>{formatMoney(goods, currency)}</dd>
            {saved > 0 ? <><dt>Your member saving</dt><dd>{formatMoney(saved, currency)}</dd></> : null}
            <dt>Delivery</dt><dd>{method ? (fee ? formatMoney(fee, currency) : 'Free') : 'Choose a method'}</dd>
            <dt>Total</dt><dd className="total">{formatMoney(total, currency)}</dd>
          </dl>
          {problem ? <p className="error" role="alert">{problem}</p> : null}
          {create.error ?? pay.error ? <p className="error" role="alert">{(create.error ?? pay.error)!.message}</p> : null}
          <button type="button" className="btn wide" disabled={create.pending || pay.pending} onClick={order}>{create.pending || pay.pending ? 'Placing your order' : `Order and pay ${chargeText(total, currency)}`}</button>
          <p className="note assure"><Ic name="shield" size={16} /> You can cancel for a full refund until your order is being prepared. Card details are handled by the payment provider and never stored by Quintara.</p>
        </>
      )}
    </div>
  );
}

/* ---------- Signing in ---------- */

export function SignInSheet({ onClose }: { onClose: () => void }) {
  const { signIn, authMethod, requestCode } = useSession();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(''); setPending(true);
    try {
      if (authMethod === 'code' && !sent) { await requestCode(email.trim()); setSent(true); return; }
      await signIn(email.trim(), authMethod === 'code' ? code : undefined);
      onClose();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Signing in did not work. Try again.');
    } finally { setPending(false); }
  }
  return (
    <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="signin-title" onSubmit={submit} noValidate>
      <div className="sheet-h"><h2 id="signin-title">Members sign in</h2><Close onClose={onClose} /></div>
      <p className="note">Members see the pieces kept for them, pay member prices and keep a wishlist. It is the same account as the Quintara app.</p>
      <label className="field">Email address<input type="email" autoComplete="email" value={email} readOnly={sent} onChange={(event) => setEmail(event.target.value)} /></label>
      {sent ? <label className="field">The six-digit code we emailed you<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} autoFocus onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} /></label> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
      <button className="btn wide" disabled={pending || (sent && code.length !== 6)}>{pending ? 'One moment' : authMethod === 'code' && !sent ? 'Send me a code' : 'Sign in'}</button>
      <p className="note">Not a member? You can order as a guest, or <a href={`${APP_URL}/apply`}>apply for membership</a>.</p>
    </form>
  );
}

/* ---------- After ordering, and following an order ---------- */

export function DoneSheet({ order, isMember, onClose, onFollow }: { order: Order; isMember: boolean; onClose: () => void; onFollow: () => void }) {
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="done-title">
      <div className="sheet-h"><span /><Close onClose={onClose} /></div>
      <div className="done">
        <div className="seal"><Emblem /></div>
        <h2 id="done-title">Thank you</h2>
        <p>Order {order.orderNumber}, {formatMoney(order.totalMinor, order.currency)}. {order.status === 'paid' ? 'It is paid and is being prepared.' : 'It is waiting for payment.'}</p>
        <p className="note">{isMember ? 'Follow it here under Your orders, or in the Quintara app under Maison Quintara.' : 'Follow it here under Your orders, on this device. We will also email you when it is on its way, with the tracking number.'}</p>
        <div className="done-actions"><button type="button" className="btn" onClick={onFollow}>Follow your order</button><button type="button" className="btn ghost" onClick={onClose}>Keep looking</button></div>
      </div>
    </div>
  );
}

const when = (iso: string) => new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

export function OrderList() {
  const orders = useResource((api) => api.listOrders());
  const list = orders.data ?? [];
  if (orders.status === 'loading') return <p className="note" role="status">One moment</p>;
  if (!list.length) return <p className="note">No orders yet.</p>;
  return (
    <div className="orders">
      {list.map((o) => {
        const reached = orderStageIndex(o.status), cancelled = o.status === 'cancelled';
        const at = (stage: (typeof ORDER_STAGES)[number]) => (stage === 'placed' ? o.createdAt : [...o.timeline].reverse().find((e) => e.kind === stage)?.at);
        const message = o.timeline.filter((e) => e.note && e.kind !== 'refunded').at(-1);
        return (
          <article key={o.id} className="order" aria-label={`Order ${o.orderNumber}`}>
            <div className="order-head"><b>Order {o.orderNumber}</b><span>{formatMoney(o.totalMinor, o.currency)}</span></div>
            <p className="muted">{o.items.map((i) => `${i.quantity} × ${i.title}${i.option ? ` (${i.option})` : ''}`).join(', ')}</p>
            {cancelled ? <p className="note">Cancelled{o.refundedMinor ? `, ${formatMoney(o.refundedMinor, o.currency)} refunded to your original payment method` : ''}.</p> : (
              <ol className="track" aria-label="Progress">
                {ORDER_STAGES.map((stage, i) => {
                  const done = i <= reached, current = i === reached + 1, time = done ? at(stage) : undefined;
                  return (
                    <li key={stage} className={done ? 'reached' : current ? 'next' : ''} aria-current={current ? 'step' : undefined}>
                      <span>{ORDER_STAGE_LABEL[stage]}</span>
                      {time ? <small>{when(time)}</small> : current && stage === 'paid' ? <small>Awaiting payment</small> : null}
                      {stage === 'dispatched' && done && o.trackingNumber ? <small>{o.courier}, {o.trackingUrl ? <a href={o.trackingUrl} target="_blank" rel="noopener noreferrer">{o.trackingNumber}</a> : o.trackingNumber}</small> : null}
                      {stage === 'delivered' && done && o.receivedBy ? <small>By {o.receivedBy}</small> : null}
                    </li>
                  );
                })}
              </ol>
            )}
            {message ? <p className="note">{message.note}</p> : null}
          </article>
        );
      })}
    </div>
  );
}

export function OrdersSheet({ isMember, onClose }: { isMember: boolean; onClose: () => void }) {
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="orders-title">
      <div className="sheet-h"><h2 id="orders-title">Your orders</h2><Close onClose={onClose} /></div>
      <OrderList />
      {isMember ? <p className="note">Your orders are also in the Quintara app, under <a href={`${APP_URL}/boutique`}>Maison Quintara</a>.</p> : null}
    </div>
  );
}

/* ---------- The client space ---------- */

export function AccountSheet({ onClose }: { onClose: () => void }) {
  const shop = useShop();
  const { session, guest, signOut } = useSession();
  const wished = shop.list.filter((p) => p.wished);
  const [tab, setTab] = useState<'orders' | 'wishlist'>('orders');
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="account-title">
      <div className="sheet-h"><h2 id="account-title">Your Maison</h2><Close onClose={onClose} /></div>
      <div className="client-card">
        <Emblem />
        <div><p className="eyebrow">{session ? session.tierName : 'Guest account'}</p><b>{session?.fullName ?? guest?.fullName}</b><span>{session ? 'Member prices and pieces kept for members' : 'Orders and QÉRA, with your guest account'}</span></div>
      </div>
      <div className="client-actions">
        <button type="button" onClick={() => shop.open({ kind: 'stylist' })}><Ic name="star" /><span>QÉRA, your stylist</span></button>
        {session ? <a href={`${APP_URL}/concierge`}><Ic name="user" /><span>The Lifestyle Curator</span></a> : <a href={`${APP_URL}/apply`}><Ic name="user" /><span>Apply for membership</span></a>}
        <a href={APP_URL}><Ic name="gift" /><span>The Quintara app</span></a>
      </div>
      <div className="tabs" role="tablist" aria-label="Your Maison">
        <button type="button" role="tab" aria-selected={tab === 'orders'} onClick={() => setTab('orders')}>Your orders</button>
        {session ? <button type="button" role="tab" aria-selected={tab === 'wishlist'} onClick={() => setTab('wishlist')}>Wishlist {wished.length ? `(${wished.length})` : ''}</button> : null}
      </div>
      {tab === 'orders' ? <OrderList /> : <Wishes />}
      <button type="button" className="textlink" onClick={async () => { await signOut(); onClose(); }}>Sign out</button>
    </div>
  );
}

function Wishes() {
  const shop = useShop();
  const wished = shop.list.filter((p) => p.wished);
  if (!wished.length) return <p className="note">Nothing on your wishlist yet. Tap the heart on any piece to keep it here.</p>;
  return <div className="look-grid">{wished.map((x) => <button type="button" key={x.id} className="mini-piece" onClick={() => shop.open({ kind: 'piece', id: x.id })}><span className="frame"><Picture product={x} sizes="(max-width: 700px) 45vw, 14vw" /></span><span><b>{x.title}</b><small>{formatMoney(x.priceMinor, x.currency)}</small></span></button>)}</div>;
}

export function WishlistSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="wish-title">
      <div className="sheet-h"><h2 id="wish-title">Your wishlist</h2><Close onClose={onClose} /></div>
      <Wishes />
    </div>
  );
}

/* ---------- Search ---------- */

export function SearchSheet({ initial = '', onClose, onDepartment }: { initial?: string; onClose: () => void; onDepartment: (label: string, sub?: string) => void }) {
  const shop = useShop();
  const [q, setQ] = useState(initial);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? shop.list.map((p) => {
    const text = `${p.title} ${p.maker} ${p.category} ${p.subcategory} ${p.description} ${p.options.join(' ')}`.toLowerCase();
    const score = words.reduce((s, w) => s + (p.title.toLowerCase().includes(w) ? 3 : 0) + (text.includes(w) ? 1 : 0), 0);
    return { p, score, all: words.every((w) => text.includes(w)) };
  }).filter((x) => x.all).sort((a, b) => b.score - a.score).slice(0, 8).map((x) => x.p) : [];
  const depts = words.length ? MAISON_CATEGORIES.flatMap((c) => [c.label, ...c.subcategories.map((s) => `${c.label} / ${s}`)]).filter((t) => words.every((w) => t.toLowerCase().includes(w))).slice(0, 5) : [];
  return (
    <div className="sheet top" role="dialog" aria-modal="true" aria-label="Search the Maison">
      <form className="search-bar" onSubmit={(e) => { e.preventDefault(); if (hits[0]) shop.open({ kind: 'piece', id: hits[0].id }); }}>
        <Ic name="search" size={22} />
        <label className="sr" htmlFor="maison-search">Search the Maison</label>
        <input id="maison-search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pieces, makers and departments" autoComplete="off" />
        <Close onClose={onClose} />
      </form>
      {!words.length ? (
        <div className="search-idle">
          <div><p className="eyebrow">Departments</p><ul>{MAISON_CATEGORIES.map((c) => <li key={c.key}><button type="button" onClick={() => { onClose(); onDepartment(c.label); }}>{c.label}</button></li>)}</ul></div>
          <div><p className="eyebrow">Or ask QÉRA</p><p className="note">Describe the occasion, and QÉRA suggests what to wear or give.</p><button type="button" className="btn ghost" onClick={() => shop.open({ kind: 'stylist' })}><Ic name="star" size={16} />Style me with QÉRA</button></div>
        </div>
      ) : (
        <div className="search-results" aria-live="polite">
          {depts.length ? <div className="chips">{depts.map((d) => { const [label, sub] = d.split(' / '); return <button type="button" key={d} onClick={() => { onClose(); onDepartment(label!, sub); }}>{d}</button>; })}</div> : null}
          {hits.length ? <div className="look-grid">{hits.map((x) => <button type="button" key={x.id} className="mini-piece" onClick={() => shop.open({ kind: 'piece', id: x.id })}><span className="frame"><Picture product={x} sizes="(max-width: 700px) 45vw, 14vw" /></span><span><b>{x.title}</b><small>{x.maker ? `${x.maker} · ` : ''}{formatMoney(x.priceMinor, x.currency)}</small></span></button>)}</div>
            : <p className="note">Nothing in the Maison matches “{q}”. <button type="button" className="textlink" onClick={() => shop.open({ kind: 'stylist' })}>Ask QÉRA to find it</button></p>}
        </div>
      )}
    </div>
  );
}

/* ---------- QÉRA, the private stylist ---------- */

const OCCASIONS: { key: string; label: string; want: string[]; words: RegExp }[] = [
  { key: 'evening', label: 'A black-tie evening', want: ['Jewellery and watches', 'Accessories', 'Clothing', 'Fragrance and beauty'], words: /silk|evening|noir|jewel|watch|cufflink|tailor|scarf/i },
  { key: 'weekend', label: 'A weekend in the Winelands', want: ['Leather goods', 'Clothing', 'Accessories'], words: /weekend|travel|linen|sunglass|leather|hat|knit/i },
  { key: 'travel', label: 'Travelling well', want: ['Leather goods', 'Accessories', 'Fragrance and beauty'], words: /travel|weekender|card|case|wallet|scarf|sunglass/i },
  { key: 'gift', label: 'A gift for someone special', want: ['Gifts and sets', 'Fragrance and beauty', 'Home and living', 'Books and stationery', 'Accessories'], words: /gift|candle|scent|parfum|scarf|card|print/i },
  { key: 'home', label: 'Dressing the home', want: ['Home and living', 'Art', 'Books and stationery'], words: /throw|candle|print|edition|ceramic|object/i },
];
const BUDGETS: [number, string][] = [[0, 'Any budget'], [250000, 'Up to R 2 500'], [750000, 'Up to R 7 500'], [2000000, 'Up to R 20 000']];

export function StylistSheet({ about, onClose }: { about?: Product; onClose: () => void }) {
  const shop = useShop();
  const { session, guest } = useSession();
  const [occasion, setOccasion] = useState(about ? '' : 'evening');
  const [budget, setBudget] = useState(0);
  const [text, setText] = useState(about ? `How would you style the ${about.title}, and what would go with it?` : '');
  const [reply, setReply] = useState<{ q: string; a: string; pending: string | null } | null>(null);
  const ask = useAction((api, message: string) => api.sendQeraMessage(message));
  const o = OCCASIONS.find((x) => x.key === occasion);
  const picks = useMemo(() => {
    const live = shop.list.filter((p) => !(p.stock !== null && p.stock <= 0) && (!budget || p.priceMinor <= budget));
    if (about) return completeTheLook(about, live, 4);
    if (!o) return [];
    const score = (p: Product) => (o.want.includes(p.category) ? 10 - o.want.indexOf(p.category) : 0) + (o.words.test(`${p.title} ${p.subcategory} ${p.description}`) ? 4 : 0);
    const ranked = live.map((p) => ({ p, s: score(p) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    // One piece per department first, so the look is a look and not four of one thing.
    const seen = new Set<string>(), out: Product[] = [];
    for (const { p } of ranked) if (!seen.has(p.category)) { seen.add(p.category); out.push(p); }
    for (const { p } of ranked) if (out.length < 4 && !out.includes(p)) out.push(p);
    return out.slice(0, 4);
  }, [shop.list, o, budget, about]);
  const total = picks.reduce((n, p) => n + p.priceMinor, 0);
  const signedIn = Boolean(session || guest);
  return (
    <div className="sheet stylist" role="dialog" aria-modal="true" aria-labelledby="stylist-title">
      <div className="sheet-h"><div><p className="eyebrow">QÉRA · Your Chief of Staff</p><h2 id="stylist-title">Your private stylist</h2></div><Close onClose={onClose} /></div>
      {about ? <p className="note">For the <b>{about.title}</b>: pieces from the Maison that complete the look.</p> : (
        <>
          <p className="note">Tell me the occasion, and I will put a look together from the Maison.</p>
          <div className="chips" role="group" aria-label="The occasion">{OCCASIONS.map((x) => <button type="button" key={x.key} aria-pressed={occasion === x.key} onClick={() => setOccasion(x.key)}>{x.label}</button>)}</div>
          <div className="chips" role="group" aria-label="Budget">{BUDGETS.map(([v, l]) => <button type="button" key={v} aria-pressed={budget === v} onClick={() => setBudget(v)}>{l}</button>)}</div>
        </>
      )}
      {picks.length ? (
        <>
          <div className="look-grid">{picks.map((x) => <button type="button" key={x.id} className="mini-piece" onClick={() => shop.open({ kind: 'piece', id: x.id })}><span className="frame"><Picture product={x} sizes="(max-width: 700px) 45vw, 14vw" /></span><span><b>{x.title}</b><small>{x.category} · {formatMoney(x.priceMinor, x.currency)}</small></span></button>)}</div>
          <div className="look-total"><span>The look, {picks.length} {picks.length === 1 ? 'piece' : 'pieces'}: <b>{formatMoney(total, picks[0]!.currency)}</b></span><button type="button" className="btn" onClick={() => { picks.forEach((p) => shop.add(p, p.options[0] ?? '', 1)); }}>Add the look to my bag</button></div>
          <p className="note">Shall I proceed? Nothing is ordered until you check out.</p>
        </>
      ) : <p className="note">{o ? 'Nothing in the Maison fits that yet. Try another budget, or ask me below.' : ''}</p>}
      <div className="ask-qera">
        <p className="eyebrow">Ask QÉRA</p>
        {signedIn ? (
          <>
            <form className="ask-row" onSubmit={async (e) => { e.preventDefault(); const t = text.trim(); if (!t) return; const thread = await ask.run(t); if (thread) setReply({ q: t, a: thread.messages.filter((m) => m.role === 'qera').at(-1)?.text ?? '', pending: thread.pending?.summary ?? null }); }}>
              <label className="sr" htmlFor="qera-text">Ask QÉRA</label>
              <input id="qera-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={600} placeholder="What should I wear to a wedding in Franschhoek?" />
              <button className="btn" disabled={ask.pending}>{ask.pending ? 'One moment' : 'Ask'}</button>
            </form>
            {reply ? <div className="qera-reply" aria-live="polite"><p className="q">{reply.q}</p><p>{reply.a}</p>{reply.pending ? <p className="note">{reply.pending} You can confirm it in <a href={`${APP_URL}/qera/ask`}>the conversation with QÉRA</a>.</p> : null}</div> : null}
            {ask.error ? <p className="error" role="alert">{ask.error.message}</p> : null}
            <p className="note">The same conversation continues in <a href={`${APP_URL}/qera/ask`}>the Quintara app</a>.</p>
          </>
        ) : <p className="note">Members and guest accounts can talk to QÉRA. <button type="button" className="textlink" onClick={() => shop.open({ kind: 'signin' })}>Sign in</button> or <a href={`${APP_URL}/join`}>create a free guest account</a>.</p>}
      </div>
    </div>
  );
}

/* ---------- The second step of signing in ---------- */

export function SecondStepSheet({ step }: { step: 'verify' | 'enrol' }) {
  const { verify, beginSetup, confirmSetup, finish, cancel } = useSecondStep();
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [kept, setKept] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const run = async (work: () => Promise<void>) => { setError(''); setPending(true); try { await work(); } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'That did not work. Try again.'); } finally { setPending(false); } };
  const six = (v: string) => v.replace(/\D/g, '').slice(0, 6);
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="second-title">
      <div className="sheet-h"><h2 id="second-title">{step === 'verify' ? 'One more step' : 'Protect your account'}</h2><button type="button" className="textlink close" onClick={() => cancel()}>Cancel</button></div>
      {codes ? (
        <>
          <p className="note">Your recovery codes. If you lose your phone, each lets you sign in once. Keep them somewhere safe and private; they are shown only now.</p>
          <ul className="codes" aria-label="Recovery codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
          <label className="check"><input type="checkbox" checked={kept} onChange={(event) => setKept(event.target.checked)} /> I have kept my recovery codes</label>
          <button type="button" className="btn wide" disabled={!kept} onClick={() => finish()}>Continue</button>
        </>
      ) : step === 'verify' ? (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); void run(() => verify(code.trim())); }}>
          {recovery
            ? <label className="field">One of your recovery codes<input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" placeholder="xxxxx-xxxxx" autoFocus /></label>
            : <label className="field">The six-digit code from your authenticator app<input value={code} onChange={(event) => setCode(six(event.target.value))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" autoFocus /></label>}
          {error ? <p className="error" role="alert">{error}</p> : null}
          <button className="btn wide" disabled={pending || (recovery ? code.trim().length < 10 : code.length !== 6)}>{pending ? 'One moment' : 'Sign in'}</button>
          <button type="button" className="textlink" onClick={() => { setRecovery(!recovery); setCode(''); }}>{recovery ? 'Use my authenticator app' : 'Lost your phone? Use a recovery code'}</button>
        </form>
      ) : !setup ? (
        <>
          <p className="note">Every Quintara account is protected by a code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or 1Password), as well as the code we email you.</p>
          {error ? <p className="error" role="alert">{error}</p> : null}
          <button type="button" className="btn wide" disabled={pending} onClick={() => run(async () => setSetup(await beginSetup()))}>{pending ? 'One moment' : 'Set up my authenticator'}</button>
        </>
      ) : (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); void run(async () => setCodes(await confirmSetup(code))); }}>
          {setup.qr ? <img className="qr" src={setup.qr} alt="QR code to add Quintara to your authenticator app" width={180} height={180} /> : null}
          <p className="note">Scan it with your authenticator app. On this phone? <a href={setup.otpauthUrl}>Open it in your app</a>. Or type the key: <code>{setup.secret}</code></p>
          <label className="field">The six-digit code your app now shows<input value={code} onChange={(event) => setCode(six(event.target.value))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" /></label>
          {error ? <p className="error" role="alert">{error}</p> : null}
          <button className="btn wide" disabled={pending || code.length !== 6}>{pending ? 'One moment' : 'Confirm'}</button>
        </form>
      )}
    </div>
  );
}
