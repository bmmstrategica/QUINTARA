'use client';

/**
 * Maison Quintara: The Art of Living. One page, told as a house would tell it: the opening campaign, the chapters, the
 * departments and edits, the collection, private client services. A piece, the bag, the client space, search and
 * QÉRA the stylist open over it; a piece has its own address (?piece=…) so it can be shared.
 */
import { useEffect, useMemo, useState } from 'react';
import { useApi, usePermission, useResource, useSession } from '@quintara/app-core';
import type { HousePhotos, Product } from '@quintara/domain';
import { Header, MobileMenu } from '@/components/header';
import { Campaign, Collection, Departments, Edits, Footer, Hero, PrivateClient, Story } from '@/components/home';
import { AccountSheet, BagSheet, DoneSheet, OrdersSheet, PieceSheet, SearchSheet, SecondStepSheet, SignInSheet, StylistSheet, WishlistSheet } from '@/components/sheets';
import { HouseContext, keepBag, readBag, ShopContext } from '@/lib/shop';
import type { Line, Shop, Sheet } from '@/lib/shop';

export default function MaisonPage() {
  const { session, guest, secondStep } = useSession();
  const isMember = usePermission('directory.view');
  const products = useResource((api) => api.listProducts(), [session?.userId]);
  const mine = useResource((api) => api.listOrders(), [session?.userId]);
  const hasOrders = Boolean(session) || (mine.data?.length ?? 0) > 0;
  const house = useResource((api) => api.getHousePhotos());
  // Staff's replacements for the house photography: the last answer is kept in this browser, so the right photograph
  // shows at once; until it is known, frames wait instead of flashing the shipped photograph (see Scenery).
  const [cachedHouse, setCachedHouse] = useState<HousePhotos | null>(null);
  useEffect(() => { try { const raw = window.localStorage.getItem('maison-house-photos'); if (raw) setCachedHouse(JSON.parse(raw) as HousePhotos); } catch { /* private mode */ } }, []);
  useEffect(() => { if (house.status === 'ready') { try { window.localStorage.setItem('maison-house-photos', JSON.stringify(house.data)); } catch { /* private mode */ } } }, [house.status, house.data]);
  const houseValue: HousePhotos | null = house.status === 'ready' ? house.data : house.status === 'error' ? (cachedHouse ?? {}) : cachedHouse;
  const api = useApi();

  // The department and subcategory, kept in the address (?department=Art&sub=Prints) so a link opens on them.
  const [category, setCategoryState] = useState('');
  const [sub, setSub] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'house' | 'low' | 'high' | 'new'>('house');
  const [sheet, setSheetState] = useState<Sheet>(null);
  const [bag, setBag] = useState<Line[]>([]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('department')) setCategoryState(q.get('department')!);
    if (q.get('sub')) setSub(q.get('sub')!);
    if (q.get('piece')) setSheetState({ kind: 'piece', id: q.get('piece')! });
    setBag(readBag());
  }, []);
  const setAddress = (change: (q: URLSearchParams) => void) => {
    const q = new URLSearchParams(window.location.search); change(q);
    window.history.replaceState(null, '', `${window.location.pathname}${q.toString() ? `?${q}` : ''}${window.location.hash}`);
  };
  const setCategory = (next: string, nextSub = '') => {
    setCategoryState(next); setSub(nextSub);
    setAddress((q) => { if (next) q.set('department', next); else q.delete('department'); if (nextSub) q.set('sub', nextSub); else q.delete('sub'); });
  };
  const choose = (next: string, nextSub = '') => { setCategory(next, nextSub); setSheet(null); requestAnimationFrame(() => document.getElementById('collection')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
  const setSheet = (next: Sheet) => {
    setSheetState(next);
    // A piece has its own address while it is open.
    setAddress((q) => { if (next?.kind === 'piece') q.set('piece', next.id); else q.delete('piece'); });
  };

  const list = products.data ?? [];
  const lines = bag.map((l) => ({ ...l, product: list.find((p) => p.id === l.productId) })).filter((l): l is Line & { product: Product } => Boolean(l.product));
  const count = lines.reduce((n, l) => n + l.quantity, 0);
  const changeBag = (next: Line[]) => { setBag(next); keepBag(next); };
  const add = (product: Product, option: string, quantity: number) => {
    setBag((prev) => {
      const found = prev.find((l) => l.productId === product.id && l.option === option);
      const next = found ? prev.map((l) => (l === found ? { ...l, quantity: Math.min(20, l.quantity + quantity) } : l)) : [...prev, { productId: product.id, option, quantity }];
      keepBag(next);
      return next;
    });
    setSheet({ kind: 'bag' });
  };

  // Back from the payment provider's checkout (?payment=<id>): wait until the API has the outcome, then show the order
  // as it now stands. Nothing is shown as paid until the API says it is.
  const [returnedFrom] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('payment')));
  useEffect(() => {
    const id = returnedFrom;
    if (!id) return;
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
    let stopped = false, tries = 0;
    const check = async () => {
      try {
        const status = await api.getCheckout(id);
        if (stopped) return;
        if (status.status === 'pending' && ++tries < 60) { setTimeout(check, 2000); return; }
        const order = (await api.listOrders()).find((o) => o.id === status.targetId);
        mine.reload();
        setSheetState(order ? { kind: 'done', order } : { kind: 'orders' });
      } catch { if (!stopped) setSheetState({ kind: 'orders' }); }
    };
    void check();
    return () => { stopped = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, returnedFrom]);

  useEffect(() => {
    if (!sheet) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setSheet(null); };
    window.addEventListener('keydown', close);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', close); document.body.style.overflow = ''; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet]);

  const shop: Shop = useMemo(() => ({
    list, status: products.status === 'ready' ? 'ready' : products.status === 'error' ? 'error' : 'loading', reload: products.reload, isMember, signedIn: Boolean(session || guest),
    firstName: (session?.fullName ?? guest?.fullName ?? '').split(' ')[0] ?? '', open: setSheet, add, count,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [list, products.status, isMember, session, guest, count]);

  const campaignPieces = list.filter((p) => p.imagePath && !(p.stock !== null && p.stock <= 0)).slice(0, 3);
  const pieceOpen = sheet?.kind === 'piece';
  return (
    <ShopContext.Provider value={shop}>
      <HouseContext.Provider value={houseValue}>
        <Header onDepartment={choose} hasOrders={hasOrders} solid={false} />
        <main id="top">
          <Hero />
          <Campaign pieces={campaignPieces.length ? campaignPieces : list.slice(0, 3)} />
          <Departments onDepartment={(c) => choose(c)} />
          <Edits onDepartment={choose} />
          <Collection category={category} sub={sub} setCategory={setCategory} query={query} setQuery={setQuery} sort={sort} setSort={setSort} />
          <Story />
          <PrivateClient />
        </main>
        <Footer onDepartment={(c) => choose(c)} />

        {secondStep ? <div className="scrim"><SecondStepSheet step={secondStep} /></div> : null}
        {sheet && !secondStep ? (
          <div className={`scrim${pieceOpen ? ' full' : ''}${sheet.kind === 'search' ? ' from-top' : ''}${sheet.kind === 'menu' ? ' from-left' : ''}`} onClick={(event) => { if (event.target === event.currentTarget) setSheet(null); }}>
            {sheet.kind === 'piece' ? <PieceSheet product={list.find((p) => p.id === sheet.id) ?? null} onAdd={add} onClose={() => setSheet(null)} onChanged={products.reload} /> : null}
            {sheet.kind === 'bag' ? <BagSheet lines={lines} isMember={isMember} onChange={changeBag} onClose={() => setSheet(null)} onOrdered={(order) => { changeBag([]); products.reload(); mine.reload(); setSheet({ kind: 'done', order }); }} /> : null}
            {sheet.kind === 'signin' ? <SignInSheet onClose={() => setSheet(null)} /> : null}
            {sheet.kind === 'done' ? <DoneSheet order={sheet.order} isMember={isMember} onClose={() => setSheet(null)} onFollow={() => setSheet({ kind: 'orders' })} /> : null}
            {sheet.kind === 'orders' ? <OrdersSheet isMember={isMember} onClose={() => setSheet(null)} /> : null}
            {sheet.kind === 'account' ? <AccountSheet onClose={() => setSheet(null)} /> : null}
            {sheet.kind === 'wishlist' ? <WishlistSheet onClose={() => setSheet(null)} /> : null}
            {sheet.kind === 'search' ? <SearchSheet initial={sheet.query} onClose={() => setSheet(null)} onDepartment={choose} /> : null}
            {sheet.kind === 'stylist' ? <StylistSheet about={sheet.about} onClose={() => setSheet(null)} /> : null}
            {sheet.kind === 'menu' ? <MobileMenu onDepartment={choose} onClose={() => setSheet(null)} hasOrders={hasOrders} /> : null}
          </div>
        ) : null}
      </HouseContext.Provider>
    </ShopContext.Provider>
  );
}
