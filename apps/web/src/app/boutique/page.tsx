'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { FilterChips, useQueryFilter } from '@/components/filter-chips';
import Link from 'next/link';
import { payThrough, useAction, usePermission, useResource } from '@quintara/app-core';
import { follow, paymentReturnUrl } from '@/components/pay';
import { deliveryFee, formatMoney, maisonCategoryOrder, SECTION_DEFAULTS, ORDER_STAGE_LABEL, ORDER_STAGES, ORDER_STATUS_LABEL, orderInputSchema, orderStageIndex } from '@quintara/domain';
import type { Order, OrderInput, Product } from '@quintara/domain';
import { ActionError, ResourceView } from '@/components/states';
import { Photo } from '@/components/media';
import { Scene } from '@/components/scene';
import { useSection } from '@/components/section-copy';

interface BagLine { product: Product; option: string; quantity: number }
const when = (iso: string) => new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const money = (minor: number, currency: string) => (minor === 0 ? 'No charge' : formatMoney(minor, currency));

export default function BoutiquePage() {
  return <Suspense><Boutique /></Suspense>;
}

function Boutique() {
  const shop = useSection('boutique');
  const products = useResource((api) => api.listProducts());
  const canShop = usePermission('boutique.shop');
  const isMember = usePermission('directory.view');
  const orders = useResource((api) => (canShop ? api.listOrders() : Promise.resolve([])), [canShop]);
  const [bag, setBag] = useState<BagLine[]>([]);
  // Kept in the address (?category=…, ?saved=1 for a member's wishlist), so the menu's shortcuts land here.
  const [category, setCategory] = useQueryFilter('category');
  const [saved, setSaved] = useQueryFilter('saved', isMember ? ['1'] : []);
  const wishOnly = saved === '1';
  const reload = () => { products.reload(); orders.reload(); };

  const add = (product: Product, option: string, quantity = 1) => setBag((lines) => {
    const found = lines.find((l) => l.product.id === product.id && l.option === option);
    return found ? lines.map((l) => (l === found ? { ...l, quantity: Math.min(20, l.quantity + quantity) } : l)) : [...lines, { product, option, quantity: Math.min(20, quantity) }];
  });
  // The piece opened in full (as on the Maison Quintara site), by id so it follows the latest prices and wishlist.
  const [viewing, setViewing] = useState<string | null>(null);

  const deliveries = useResource((api) => api.listDeliveryOptions());
  const all = products.data ?? [];
  const shown = all.filter((p) => (!category || p.category === category) && (!wishOnly || p.wished));
  const pieces = bag.reduce((n, l) => n + l.quantity, 0);
  // The makers: the maker with the most pieces in the edit, told through their first piece.
  const makerCounts = new Map<string, number>();
  for (const p of all) if (p.maker) makerCounts.set(p.maker, (makerCounts.get(p.maker) ?? 0) + 1);
  const topMaker = [...makerCounts.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
  const makerPiece = topMaker ? all.find((p) => p.maker === topMaker && p.imagePath) ?? all.find((p) => p.maker === topMaker) : undefined;
  const courier = deliveries.data?.[0];
  const lede = shop.updatedAt && shop.description !== SECTION_DEFAULTS.boutique.description ? shop.description : 'Leather from Gardens, mohair from the Karoo, scent from the fynbos. Chosen by the house, couriered countrywide.';

  return (
    <>
      <section className="mhero bleed" aria-labelledby="maison-title">
        <Scene name="weekender" sizes="(max-width: 760px) 100vw, 50vw" eager />
        <div className="copy">
          <p className="kick">Maison Quintara</p>
          <h1 id="maison-title">Made slowly, in South Africa.</h1>
          <p className="lede">{lede}</p>
          <div className="row" style={{ marginTop: 24 }}>
            <a className="btn" href="#shop">Shop the edit</a>
            {isMember ? <span className="tag gold">Member prices shown</span> : <span className="muted small">Members pay less on most pieces</span>}
          </div>
          <p className="small" style={{ marginTop: 18 }}><a href={process.env.NEXT_PUBLIC_MAISON_URL ?? 'http://localhost:3002'} target="_blank" rel="noopener noreferrer">Visit the Maison Quintara shop</a></p>
        </div>
      </section>
      <section className="band" id="shop" aria-labelledby="edit-title" style={{ scrollMarginTop: '6rem' }}>
        <div className="tv-series-head">
          <h2 id="edit-title">{wishOnly ? 'Your wishlist' : category || 'The edit'}</h2>
          <span className="row" style={{ gap: 14 }}>
            <span className="muted small">{shown.length} piece{shown.length === 1 ? '' : 's'}</span>
            {canShop ? <a className="btn quiet small" href="#bag">Bag ({pieces})</a> : null}
          </span>
        </div>
        {all.length ? (
          <div className="chips-row" style={{ marginBottom: 28 }}>
            <FilterChips label="Category" value={category} onChange={(v) => { if (wishOnly) setSaved(''); setCategory(v); }}
              options={[['', 'All pieces', all.length], ...[...new Set(all.map((p) => p.category))].sort((a, b) => maisonCategoryOrder(a) - maisonCategoryOrder(b)).map((c) => [c, c, all.filter((p) => p.category === c).length] as const)]} />
            {isMember ? <FilterChips label="Wishlist" value={saved} onChange={() => setSaved(wishOnly ? '' : '1')} options={[['1', 'Wishlist', all.filter((p) => p.wished).length]]} /> : null}
          </div>
        ) : null}
        <ResourceView resource={products} isEmpty={(list) => list.length === 0} empty={<p className="muted">The shelves are being filled.</p>}>
          {() => shown.length ? (
            <div className="edit-grid">{shown.map((product) => <ProductCard key={product.id} product={product} canShop={canShop} isMember={isMember} onAdd={add} onChanged={products.reload} onOpen={() => setViewing(product.id)} />)}</div>
          ) : <p className="muted">{wishOnly ? 'Nothing saved yet. Tap the heart on any piece.' : 'Nothing matches.'}</p>}
        </ResourceView>
        {isMember ? null : <p className="muted" style={{ fontSize: '0.9rem', marginTop: '1.5rem' }}>Members pay member prices and see pieces kept for members. <Link href="/apply">Apply for membership</Link> or <Link href="/sign-in">sign in</Link>.</p>}
      </section>
      {canShop ? (
        <div className="bag-row" id="bag" style={{ scrollMarginTop: '6rem' }}>
          <div className="panel"><Bag bag={bag} setBag={setBag} isMember={isMember} onOrdered={reload} /></div>
          <section id="orders" className="panel" style={{ scrollMarginTop: '9rem' }}>
            <h3>Your orders</h3>
            <ResourceView resource={orders} isEmpty={(list) => list.length === 0} empty={<p className="muted" style={{ paddingTop: '0.8rem' }}>Orders appear here once you place one.</p>}>
              {(list) => list.map((order) => <OrderItem key={order.id} order={order} onChanged={reload} />)}
            </ResourceView>
          </section>
        </div>
      ) : null}
      {topMaker && makerPiece ? (
        <section className="bleed makers" aria-labelledby="makers-title">
          <div className="makers-in">
            <div className="ph r43">{makerPiece.imagePath ? <Photo path={makerPiece.imagePath} sizes="(max-width: 760px) 100vw, 50vw" /> : <Scene name="weekender" sizes="(max-width: 760px) 100vw, 50vw" />}</div>
            <div>
              <p className="kick">The makers</p>
              <h2 id="makers-title">{topMaker}</h2>
              <p className="lede">{makerPiece.description}</p>
              <p className="muted">{makerCounts.get(topMaker)} piece{makerCounts.get(topMaker) === 1 ? '' : 's'} in the edit{makerCounts.size > 1 ? `, alongside ${[...makerCounts.keys()].filter((m) => m !== topMaker).slice(0, 3).join(', ')}` : ''}.</p>
            </div>
          </div>
        </section>
      ) : null}
      {viewing ? <PieceView product={all.find((p) => p.id === viewing) ?? null} canShop={canShop} isMember={isMember} onAdd={add} onChanged={products.reload} onClose={() => setViewing(null)} /> : null}
      <section className="band" aria-label="Delivery and membership">
        <div className="promises">
          {courier ? <div><b>{courier.name}</b><small>{courier.description || (courier.feeMinor ? formatMoney(courier.feeMinor, courier.currency) : 'No charge')}</small></div> : null}
          {courier?.freeOverMinor ? <div><b>Free delivery</b><small>On orders over {formatMoney(courier.freeOverMinor, courier.currency)}</small></div> : null}
          <div><b>Member prices</b><small>Members pay less on most pieces</small></div>
          <div><b>Made to order</b><small>Most pieces are made for you by hand</small></div>
        </div>
      </section>
    </>
  );
}

/** One piece in the edit, as the mockup: a tall photograph with the heart, the maker, the name and the price. */
function ProductCard({ product: p, canShop, isMember, onAdd, onChanged, onOpen }: { product: Product; canShop: boolean; isMember: boolean; onAdd: (product: Product, option: string) => void; onChanged: () => void; onOpen: () => void }) {
  const [option, setOption] = useState(p.options[0] ?? '');
  const wish = useAction(async (api) => { await api.setWishlist(p.id, !p.wished); return true; });
  const soldOut = p.stock !== null && p.stock <= 0;
  return (
    <article className="piece-card" aria-labelledby={`piece-${p.id}`}>
      <div className="ph r45">
        <button type="button" className="piece-open" aria-label={`See ${p.title} in full`} onClick={onOpen}>
          {p.imagePath ? <Photo path={p.imagePath} sizes="(max-width: 760px) 50vw, 20vw" /> : <div aria-hidden="true" className={`product-mono tone-${[...p.id].reduce((n, ch) => (n + ch.charCodeAt(0)) % 6, 0)}`}>{p.title.charAt(0)}</div>}
        </button>
        {p.membersOnly ? <span className="tl"><span className="tag gold glass">Members only</span></span> : null}
        {isMember ? (
          <button type="button" className={`heart${p.wished ? ' on' : ''}`} aria-pressed={p.wished} aria-label={p.wished ? `Remove ${p.title} from your wishlist` : `Add ${p.title} to your wishlist`} disabled={wish.pending} onClick={async () => { if (await wish.run()) onChanged(); }}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill={p.wished ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          </button>
        ) : null}
      </div>
      {p.maker ? <p className="maker">{p.maker}</p> : null}
      <h3 id={`piece-${p.id}`}><button type="button" className="piece-title" onClick={onOpen}>{p.title}</button></h3>
      <p className="price"><strong>{formatMoney(p.priceMinor, p.currency)}</strong>{p.publicPriceMinor ? <> <s>{formatMoney(p.publicPriceMinor, p.currency)}</s><span className="vh"> before the member price</span></> : null}</p>
      <details className="piece-more">
        <summary>Details</summary>
        <p>{p.description}</p>
        <p className="muted small">{p.category}{p.subcategory ? `, ${p.subcategory.toLowerCase()}` : ''}. {p.stock === null ? 'Made to order.' : soldOut ? 'Sold out.' : p.stock <= 3 ? `${p.stock} left.` : 'In stock.'}</p>
      </details>
      {canShop ? (
        <div className="row piece-buy">
          {p.options.length > 1 ? <select aria-label={`Option for ${p.title}`} value={option} onChange={(event) => setOption(event.target.value)}>{p.options.map((o) => <option key={o}>{o}</option>)}</select> : null}
          <button className="btn small" disabled={soldOut} onClick={() => onAdd(p, option)}>{soldOut ? 'Sold out' : 'Add to bag'}</button>
        </div>
      ) : null}
      <ActionError error={wish.error} />
    </article>
  );
}

function Bag({ bag, setBag, isMember, onOrdered }: { bag: BagLine[]; setBag: (update: (lines: BagLine[]) => BagLine[]) => void; isMember: boolean; onOrdered: () => void }) {
  const [guest, setGuest] = useState({ fullName: '', email: '' });
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState('');
  const create = useAction((api, input: OrderInput) => api.createOrder(input));
  const pay = useAction((api, id: string) => payThrough(api, { purpose: 'boutique', id, returnUrl: paymentReturnUrl() }, (a) => a.payOrder(id)));
  const delivery = useResource((api) => api.listDeliveryOptions());
  const [chosen, setChosen] = useState('');
  const goods = bag.reduce((sum, l) => sum + l.product.priceMinor * l.quantity, 0);
  const currency = bag[0]?.product.currency ?? 'ZAR';
  // With one method on offer there is nothing to choose.
  const only = delivery.data?.length === 1 ? delivery.data[0]!.id : '';
  const picked = chosen || only;
  const method = delivery.data?.find((d) => d.id === picked) ?? null;
  const fee = method ? deliveryFee(method, goods) : 0, total = goods + fee;

  async function order() {
    const input = { items: bag.map((l) => ({ productId: l.product.id, option: l.option || undefined, quantity: l.quantity })), deliveryOptionId: picked, deliveryAddress: address, guest: isMember ? undefined : guest };
    const parsed = orderInputSchema.safeParse(input);
    if (!parsed.success) { setProblem(parsed.error.issues[0]?.message ?? 'Check your order'); return; }
    if (!isMember && (guest.fullName.trim().length < 2 || !guest.email.includes('@'))) { setProblem('Enter your name and email address'); return; }
    setProblem('');
    if (!window.confirm(`Place this order and pay ${formatMoney(total, currency)}?`)) return;
    const created = await create.run(input);
    if (!created) return;
    setBag(() => []);
    // If the payment fails the order stays under Your orders, where it can be paid or cancelled.
    const outcome = await pay.run(created.id);
    if (outcome?.kind === 'checkout') { follow(outcome); return; }
    onOrdered();
  }

  return (
    <div className="stack">
      <h3>Your bag</h3>
      {bag.length === 0 ? <p className="muted">Nothing in your bag yet.</p> : (
        <>
          {bag.map((l) => (
            <div className="panel-item" key={l.product.id + l.option}>
              <div><strong style={{ fontWeight: 500 }}>{l.product.title}</strong><small>{l.option ? `${l.option}. ` : ''}{l.quantity} at {formatMoney(l.product.priceMinor, l.product.currency)}</small></div>
              <button className="link" onClick={() => setBag((lines) => lines.filter((x) => x !== l))}>Remove</button>
            </div>
          ))}
          <fieldset>
            <legend>Delivery</legend>
            <ResourceView resource={delivery}>
              {(options) => <div className="stack" style={{ gap: '0.5rem' }}>{options.map((d) => (
                <label className="check" key={d.id} style={{ alignItems: 'flex-start' }}>
                  <input type="radio" name="delivery" checked={picked === d.id} onChange={() => setChosen(d.id)} style={{ width: 'auto', marginTop: 4 }} />
                  <span>{d.name}, {money(deliveryFee(d, goods), d.currency).toLowerCase()}<small className="muted" style={{ display: 'block' }}>{d.description}{d.freeOverMinor && goods < d.freeOverMinor ? ` Free over ${formatMoney(d.freeOverMinor, d.currency)}.` : ''}</small></span>
                </label>
              ))}</div>}
            </ResourceView>
          </fieldset>
          <dl><dt>Goods</dt><dd>{formatMoney(goods, currency)}</dd><dt>Delivery</dt><dd>{method ? money(fee, currency) : 'Choose a method'}</dd><dt>Total</dt><dd>{formatMoney(total, currency)}</dd></dl>
          {isMember ? null : (
            <>
              <label>Your name<input value={guest.fullName} maxLength={120} autoComplete="name" onChange={(event) => setGuest({ ...guest, fullName: event.target.value })} /></label>
              <label>Email address, for your order confirmation<input type="email" value={guest.email} maxLength={200} autoComplete="email" onChange={(event) => setGuest({ ...guest, email: event.target.value })} /></label>
            </>
          )}
          <label>Delivery address<textarea value={address} maxLength={500} onChange={(event) => setAddress(event.target.value)} placeholder="Street, suburb, city and postal code" /></label>
          {problem ? <span className="field-error" role="alert">{problem}</span> : null}
          <ActionError error={create.error ?? pay.error} />
          <div><button className="btn" disabled={create.pending || pay.pending} onClick={order}>{create.pending || pay.pending ? 'Placing your order' : `Order and pay ${formatMoney(total, currency)}`}</button></div>
          <p className="muted" style={{ fontSize: '0.9rem' }}>You can cancel for a full refund until the order is being prepared.</p>
        </>
      )}
    </div>
  );
}

function OrderItem({ order: o, onChanged }: { order: Order; onChanged: () => void }) {
  const pay = useAction((api) => payThrough(api, { purpose: 'boutique', id: o.id, returnUrl: paymentReturnUrl() }, (a) => a.payOrder(o.id)));
  const cancel = useAction((api) => api.cancelOrder(o.id));
  const reached = orderStageIndex(o.status), step = o.status === 'cancelled' ? -1 : reached;
  const at = (stage: (typeof ORDER_STAGES)[number]) => (stage === 'placed' ? o.createdAt : [...o.timeline].reverse().find((e) => e.kind === stage)?.at);
  const told = o.timeline.filter((e) => e.note && e.kind !== 'cancelled' && e.kind !== 'refunded').at(-1);
  return (
    <div className="panel-item" style={{ alignItems: 'flex-start' }}>
      <div>
        <strong style={{ fontWeight: 500 }}>Order {o.orderNumber}</strong>
        <small>{o.items.map((i) => `${i.quantity} x ${i.title}${i.option ? ` (${i.option})` : ''}`).join(', ')}. {formatMoney(o.totalMinor, o.currency)}{o.deliveryLabel ? `, including ${o.deliveryFeeMinor ? formatMoney(o.deliveryFeeMinor, o.currency) : 'free'} delivery (${o.deliveryLabel})` : ''}.</small>
        {o.trackingNumber ? <small>{o.courier}, tracking number {o.trackingUrl ? <a href={o.trackingUrl} target="_blank" rel="noopener noreferrer">{o.trackingNumber}</a> : o.trackingNumber}.</small> : null}
        {step >= 0 ? (
          <ol className="steps" aria-label="Progress">{ORDER_STAGES.map((s, i) => {
            const time = i <= step ? at(s) : undefined;
            return <li key={s} className={i <= step ? 'done' : i === step + 1 ? 'current' : ''}>{ORDER_STAGE_LABEL[s]}{time ? <small>{when(time)}</small> : null}</li>;
          })}</ol>
        ) : null}
        {o.receivedBy ? <small>Received by {o.receivedBy}.</small> : null}
        {told ? <small>{told.note}</small> : null}
        {o.status === 'cancelled' && o.timeline.some((e) => e.kind === 'cancelled' && e.note) ? <small>{o.timeline.filter((e) => e.kind === 'cancelled').at(-1)!.note}</small> : null}
        {o.status === 'cancelled' && o.refundedMinor ? <small>Refunded {formatMoney(o.refundedMinor, o.currency)}.</small> : null}
        <ActionError error={pay.error ?? cancel.error} />
      </div>
      <div className="row">
        {step < 0 || o.status === 'awaiting_payment' ? <span className={`tag ${o.status === 'awaiting_payment' ? 'accent' : ''}`}>{ORDER_STATUS_LABEL[o.status]}</span> : null}
        {o.status === 'awaiting_payment' ? <button className="btn small" disabled={pay.pending} onClick={async () => { if (window.confirm(`Pay ${formatMoney(o.totalMinor, o.currency, 'en-ZA', { exact: true })}?`) && follow(await pay.run())) onChanged(); }}>Pay</button> : null}
        {o.status === 'awaiting_payment' || o.status === 'paid' ? <button className="btn quiet small" disabled={cancel.pending} onClick={async () => { if (window.confirm(`Cancel order ${o.orderNumber}?`) && (await cancel.run())) onChanged(); }}>Cancel</button> : null}
      </div>
    </div>
  );
}

/**
 * A piece in full, as on the Maison Quintara site: the photograph large, the maker and type, the price (the member
 * price for members), the whole description, the options, how many, the bag, the wishlist and when it can be had.
 */
function PieceView({ product: p, canShop, isMember, onAdd, onChanged, onClose }: { product: Product | null; canShop: boolean; isMember: boolean; onAdd: (product: Product, option: string, quantity: number) => void; onChanged: () => void; onClose: () => void }) {
  const [option, setOption] = useState(p?.options[0] ?? '');
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const wish = useAction(async (api) => { if (p) await api.setWishlist(p.id, !p.wished); return true; });
  const close = useRef<HTMLButtonElement>(null);
  // Set up once when the piece opens; the latest onClose is read when it is used.
  const closing = useRef(onClose);
  closing.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closing.current(); };
    window.addEventListener('keydown', onKey);
    // The page behind does not scroll while the piece is open.
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = before; opener?.focus?.(); };
  }, []);
  const soldOut = p ? p.stock !== null && p.stock <= 0 : true;
  const max = !p || p.stock === null ? 20 : Math.max(1, Math.min(20, p.stock));
  return (
    <div className="piece-scrim" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="piece-sheet" role="dialog" aria-modal="true" aria-labelledby="piece-view-title">
        <button ref={close} type="button" className="link piece-close" onClick={onClose}>Close</button>
        {!p ? <p id="piece-view-title">This piece is no longer on the shelves.</p> : (
          <div className="piece-detail">
            <div className="ph r45">
              {p.imagePath ? <Photo path={p.imagePath} eager sizes="(max-width: 820px) 92vw, 46vw" /> : <div aria-hidden="true" className={`product-mono tone-${[...p.id].reduce((n, ch) => (n + ch.charCodeAt(0)) % 6, 0)}`}>{p.title.charAt(0)}</div>}
              {p.membersOnly ? <span className="tl"><span className="tag gold glass">Members only</span></span> : null}
            </div>
            <div className="piece-info">
              {p.maker ? <p className="maker">{p.maker}</p> : null}
              <h2 id="piece-view-title">{p.title}</h2>
              <p className="muted">{p.category}</p>
              <p className="price"><strong>{formatMoney(p.priceMinor, p.currency)}</strong>{p.publicPriceMinor ? <> <s>{formatMoney(p.publicPriceMinor, p.currency)}</s> <span className="muted small">Your member price</span></> : null}</p>
              <p>{p.description}</p>
              {canShop ? (
                <>
                  {p.options.length > 1 ? (
                    <div className="piece-field"><span id="piece-opt">Choose</span>
                      <div className="chips-row" role="group" aria-labelledby="piece-opt">{p.options.map((o) => <button key={o} type="button" className={`filter${option === o ? ' on' : ''}`} aria-pressed={option === o} onClick={() => setOption(o)}>{o}</button>)}</div>
                    </div>
                  ) : null}
                  <div className="piece-field"><span id="piece-qty">Quantity</span>
                    <div className="qty" role="group" aria-labelledby="piece-qty">
                      <button type="button" aria-label="One fewer" disabled={quantity <= 1} onClick={() => setQuantity((n) => Math.max(1, n - 1))}>−</button>
                      <span aria-live="polite">{quantity}</span>
                      <button type="button" aria-label="One more" disabled={quantity >= max} onClick={() => setQuantity((n) => Math.min(max, n + 1))}>+</button>
                    </div>
                  </div>
                  <button type="button" className="btn piece-add" disabled={soldOut} onClick={() => { onAdd(p, option, quantity); setAdded(true); }}>{soldOut ? 'Sold out' : 'Add to bag'}</button>
                  {added ? <p className="notice" role="status">In your bag. <a href="#bag" onClick={onClose}>See your bag</a></p> : null}
                </>
              ) : <p className="muted small"><Link href="/sign-in">Sign in</Link> or <Link href="/join">create a free guest account</Link> to order.</p>}
              {isMember ? <button type="button" className="link" disabled={wish.pending} onClick={async () => { if (await wish.run()) onChanged(); }}>{p.wished ? 'On your wishlist. Remove it' : 'Add to your wishlist'}</button> : null}
              <ActionError error={wish.error} />
              <p className="muted small">{p.stock === null ? 'Made to order for you.' : soldOut ? 'Sold out for now.' : `${p.stock} available.`} Delivered by courier across South Africa.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
