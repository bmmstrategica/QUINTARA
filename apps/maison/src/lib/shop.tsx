'use client';

/**
 * Maison Quintara's shared state: the pieces, the bag (kept on this device), the sheet that is open (a piece, the
 * bag, the client space, search, QÉRA the stylist), house photography and the small pieces every view uses.
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { pieceSceneMatch, scenePath, sceneSrcSet } from '@quintara/design-tokens';
import type { Scene } from '@quintara/design-tokens';
import { photoSrcSet, photoUrl } from '@quintara/domain';
import type { HousePhotos, Order, Product } from '@quintara/domain';
import { Emblem } from '@/components/logo';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? '';
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
export const WEBSITE = 'https://quintaralifestyle.com';
const BAG_KEY = 'maison.bag';

export interface Line { productId: string; option: string; quantity: number }
export type Sheet =
  | { kind: 'piece'; id: string } | { kind: 'bag' } | { kind: 'signin' } | { kind: 'done'; order: Order } | { kind: 'orders' }
  | { kind: 'account' } | { kind: 'wishlist' } | { kind: 'search'; query?: string } | { kind: 'stylist'; about?: Product } | { kind: 'menu' } | null;

export const readBag = (): Line[] => { try { return JSON.parse(window.localStorage.getItem(BAG_KEY) ?? '[]') as Line[]; } catch { return []; } };
export const keepBag = (lines: Line[]) => { try { window.localStorage.setItem(BAG_KEY, JSON.stringify(lines)); } catch { /* private browsing: the bag lasts this visit */ } };

export interface Shop {
  list: Product[];
  status: 'loading' | 'ready' | 'error';
  reload: () => void;
  isMember: boolean;
  signedIn: boolean;
  firstName: string;
  open: (sheet: Sheet) => void;
  add: (product: Product, option: string, quantity: number) => void;
  count: number;
}
export const ShopContext = createContext<Shop | null>(null);
export const useShop = () => useContext(ShopContext)!;

/** Photographs staff put in place of the house photography (the console's Photography section), by scene. */
/** Null while it is not yet known whether staff have replaced a scene: the frame then waits, rather than flashing the shipped photograph. */
export const HouseContext = createContext<HousePhotos | null>({});
const Waiting = () => <span className="picture scene-wait" aria-hidden="true" />;

/**
 * The photograph of a piece, or the house photograph of a piece of the same kind, or the emblem on stone. The browser
 * is offered every stored width and picks the sharpest for the space and the screen.
 */
export function Picture({ product, eager = false, sizes }: { product: Product | null; eager?: boolean; sizes: string }) {
  const house = useContext(HouseContext);
  if (product?.imagePath) {
    return /^(data:|https?:|blob:)/.test(product.imagePath)
      ? <img className="picture" src={product.imagePath} alt={product.title} loading={eager ? 'eager' : 'lazy'} decoding="async" />
      : <img className="picture" src={photoUrl(API_URL, product.imagePath, 1440)} srcSet={photoSrcSet(API_URL, product.imagePath)} sizes={sizes} alt={product.title} loading={eager ? 'eager' : 'lazy'} decoding="async" fetchPriority={eager ? 'high' : undefined} />;
  }
  const scene = product ? pieceSceneMatch(product.title, product.category, product.id) : 'weekender';
  if (scene && !house) return <Waiting />;
  const own = scene && house ? house[scene] : undefined;
  if (own) return <img className="picture" src={photoUrl(API_URL, own.src, 1440)} srcSet={photoSrcSet(API_URL, own.src)} sizes={sizes} alt={product?.title ?? (own.alt || 'Maison Quintara')} loading={eager ? 'eager' : 'lazy'} decoding="async" />;
  if (scene) return <img className="picture" src={scenePath(scene, 1600)} srcSet={sceneSrcSet(scene)} sizes={sizes} alt={product?.title ?? 'Maison Quintara'} loading={eager ? 'eager' : 'lazy'} decoding="async" />;
  const tone = product ? [...product.id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 5 : 0;
  return <div className={`placeholder tone-${tone}`} role="img" aria-label={product ? product.title : 'Maison Quintara'}><Emblem /></div>;
}

/** A photograph from the house photography, or staff's replacement for it. Decorative unless given `alt`. */
export function Scenery({ scene, sizes, eager = false, alt = '' }: { scene: Scene; sizes: string; eager?: boolean; alt?: string }) {
  const house = useContext(HouseContext);
  if (!house) return <Waiting />;
  const own = house[scene];
  if (own) return <img className="picture" src={photoUrl(API_URL, own.src, 1440)} srcSet={photoSrcSet(API_URL, own.src)} sizes={sizes} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" fetchPriority={eager ? 'high' : undefined} />;
  return <img className="picture" src={scenePath(scene, 1600)} srcSet={sceneSrcSet(scene)} sizes={sizes} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" fetchPriority={eager ? 'high' : undefined} />;
}

/**
 * Editorial reveals: an element fades and rises (or an image unveils) once, as it scrolls into view. Nothing moves for
 * visitors who ask for reduced motion, and everything is visible if the observer is not available.
 */
export function Reveal({ children, as: Tag = 'div', className = '', delay = 0, ...rest }: { children: ReactNode; as?: 'div' | 'section' | 'figure' | 'article' | 'header'; className?: string; delay?: number } & Record<string, unknown>) {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setShown(true); return; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setShown(true); io.disconnect(); } }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const T = Tag as 'div';
  return <T ref={ref as React.Ref<HTMLDivElement>} className={`reveal${shown ? ' in' : ''} ${className}`.trim()} style={delay ? { transitionDelay: `${delay}ms` } : undefined} {...rest}>{children}</T>;
}

/** What a piece's options are: sizes, or colours and finishes. */
export function optionKind(options: string[]): string {
  const size = /^(xxs|xs|s|m|l|xl|xxl|\d{1,3}(\.\d)?|one size|\d+\s?(ml|cm|mm)|uk ?\d+|eu ?\d+|small|medium|large)$/i;
  if (options.length && options.every((o) => size.test(o.trim()))) return 'Size';
  if (options.some((o) => /framed|unframed|edition|print/i.test(o))) return 'Finish';
  return 'Colour';
}

/** "Complete the look": pieces from departments that go with this one, never the same piece. */
const COMPLEMENTS: Record<string, string[]> = {
  Clothing: ['Accessories', 'Leather goods', 'Jewellery and watches', 'Fragrance and beauty'],
  Accessories: ['Clothing', 'Leather goods', 'Jewellery and watches'],
  'Leather goods': ['Accessories', 'Clothing', 'Fragrance and beauty'],
  'Jewellery and watches': ['Clothing', 'Accessories', 'Fragrance and beauty'],
  Art: ['Home and living', 'Books and stationery'],
  'Home and living': ['Art', 'Fragrance and beauty', 'Books and stationery'],
  'Fragrance and beauty': ['Home and living', 'Accessories', 'Gifts and sets'],
  'Books and stationery': ['Art', 'Home and living', 'Leather goods'],
  'Gifts and sets': ['Fragrance and beauty', 'Home and living', 'Accessories'],
};
export function completeTheLook(p: Product, list: Product[], n = 4): Product[] {
  const want = COMPLEMENTS[p.category] ?? [];
  const pool = list.filter((x) => x.id !== p.id && !(x.stock !== null && x.stock <= 0));
  const score = (x: Product) => (want.includes(x.category) ? 10 - want.indexOf(x.category) : 0) + (x.maker && x.maker === p.maker ? 3 : 0) + (x.category === p.category && x.subcategory !== p.subcategory ? 1 : 0);
  return pool.map((x) => ({ x, s: score(x) })).filter((y) => y.s > 0).sort((a, b) => b.s - a.s).slice(0, n).map((y) => y.x);
}

/** Simple, line icons in the house style. */
const P: Record<string, ReactNode> = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  bag: <><path d="M5.5 8.5h13l-1 11h-11z" /><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" /></>,
  heart: <path d="M12 19.5s-7-4.3-7-9.3A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.2c0 5-7 9.3-7 9.3z" />,
  user: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c1-3.6 3.8-5.5 7-5.5s6 1.9 7 5.5" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  star: <path d="M12 3c.6 5 3 7.4 8 8-5 .6-7.4 3-8 8-.6-5-3-7.4-8-8 5-.6 7.4-3 8-8z" />,
  arrow: <path d="M5 12h13m-5-5 5 5-5 5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  chev: <path d="m6 9 6 6 6-6" />,
  truck: <><path d="M3 6.5h11v9H3zM14 9.5h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.6" /><circle cx="17" cy="17.5" r="1.6" /></>,
  shield: <path d="M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z" />,
  gift: <><rect x="4" y="9" width="16" height="11" rx="1" /><path d="M4 13h16M12 9v11M12 9c-1.5-3.5-5-4-5-1.5S10 9 12 9zm0 0c1.5-3.5 5-4 5-1.5S14 9 12 9z" /></>,
};
export function Ic({ name, size = 20 }: { name: string; size?: number }) {
  return <svg className="ic" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">{P[name]}</svg>;
}
