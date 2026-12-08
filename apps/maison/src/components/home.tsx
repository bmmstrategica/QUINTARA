'use client';

/**
 * The house, page by page: the opening campaign, the chapters of The Art of Living, the departments, curated edits,
 * the collection itself, private client services and the colophon. Every piece shown is a real piece, at today's
 * price, from the same records as the Quintara apps.
 */
import { useMemo } from 'react';
import { MAISON_CATEGORY_SCENE } from '@quintara/design-tokens';
import type { Scene } from '@quintara/design-tokens';
import { formatMoney, MAISON_CATEGORIES, maisonCategoryOrder } from '@quintara/domain';
import type { Product } from '@quintara/domain';
import { Emblem, Wordmark } from './logo';
import { APP_URL, Ic, Picture, Reveal, Scenery, useShop, WEBSITE } from '@/lib/shop';

export function Hero() {
  const shop = useShop();
  return (
    <section className="hero" aria-labelledby="maison-title">
      <div className="hero-media"><Scenery scene="boutique-window" sizes="100vw" eager /></div>
      <div className="hero-veil" />
      <div className="hero-copy">
        <p className="kicker">Maison Quintara · The Art of Living</p>
        <h1 id="maison-title" className="hero-title">The Art<br />of Living</h1>
        <p className="hero-lede">Clothing, leather, art and objects for the home, from makers we know by name. Chosen to be lived with, and kept.</p>
        <div className="actions">
          <a className="btn ivory" href="#collection">Discover the collection</a>
          <button type="button" className="btn outline-light" onClick={() => shop.open({ kind: 'stylist' })}><Ic name="star" size={16} />Style me with QÉRA</button>
        </div>
        {shop.isMember ? <p className="hero-note">Welcome back, {shop.firstName}. Your member prices are shown.</p> : null}
      </div>
      <a className="scroll-cue" href="#campaign" aria-label="Continue to the campaign"><span /></a>
    </section>
  );
}

/** Chapter one: the campaign. A full-width photograph, the season's line, and the pieces in it. */
export function Campaign({ pieces }: { pieces: Product[] }) {
  const shop = useShop();
  return (
    <section className="campaign" id="campaign" aria-labelledby="campaign-title">
      <Reveal className="campaign-text">
        <p className="eyebrow">Chapter I</p>
        <h2 id="campaign-title">Atlantic Light</h2>
        <p>Silk that moves like the sea at Clifton, leather that softens with every long weekend. Pieces made to be lived in, and kept.</p>
        <a className="textlink" href="#collection">Enter the collection <Ic name="arrow" size={16} /></a>
      </Reveal>
      <Reveal as="figure" className="campaign-media unveil"><Scenery scene="scarf" sizes="(max-width: 900px) 100vw, 60vw" alt="Ivory silk, folded" /></Reveal>
      {pieces.length ? (
        <div className="campaign-pieces">
          {pieces.slice(0, 3).map((p, i) => (
            <Reveal key={p.id} delay={i * 120}>
              <button type="button" className="mini-piece" onClick={() => shop.open({ kind: 'piece', id: p.id })}>
                <span className="frame"><Picture product={p} sizes="(max-width: 700px) 30vw, 14vw" /></span>
                <span><b>{p.title}</b><small>{formatMoney(p.priceMinor, p.currency)}</small></span>
              </button>
            </Reveal>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function Departments({ onDepartment }: { onDepartment: (label: string) => void }) {
  const shop = useShop();
  const count = (label: string) => shop.list.filter((p) => p.category === label).length;
  const cover = (label: string) => shop.list.find((p) => p.category === label && p.imagePath) ?? null;
  return (
    <section className="departments" id="departments" aria-labelledby="departments-title">
      <Reveal as="header" className="section-head"><p className="eyebrow">The Maison</p><h2 id="departments-title">The departments</h2></Reveal>
      <div className="depts">
        {MAISON_CATEGORIES.map((c, i) => {
          const n = count(c.label), own = cover(c.label);
          return (
            <Reveal key={c.key} delay={(i % 5) * 70}>
              <button type="button" className="dept" disabled={shop.status === 'ready' && n === 0} onClick={() => onDepartment(c.label)}>
                <span className="dept-pic">{own ? <Picture product={own} sizes="(max-width: 560px) 70vw, 22vw" /> : <Scenery scene={(MAISON_CATEGORY_SCENE[c.label] ?? 'weekender') as Scene} sizes="(max-width: 560px) 70vw, 22vw" />}</span>
                <b>{c.label}</b>
                <small>{n ? `${n} ${n === 1 ? 'piece' : 'pieces'}` : 'Arriving soon'}</small>
              </button>
            </Reveal>
          );
        })}
      </div>
    </section>
  );
}

/** Edits the house puts together from what is on the shelves. An edit with nothing in it is not shown. */
export function Edits({ onDepartment }: { onDepartment: (label: string, sub?: string) => void }) {
  const shop = useShop();
  const edits = useMemo(() => {
    const live = shop.list.filter((p) => !(p.stock !== null && p.stock <= 0));
    const by = (test: (p: Product) => boolean) => live.filter(test).slice(0, 4);
    return [
      { key: 'weekend', title: 'The Long Weekend', line: 'For the drive to the Winelands, and the slow days after.', scene: 'street-style' as Scene, pieces: by((p) => ['Leather goods', 'Accessories', 'Clothing'].includes(p.category)), dept: 'Leather goods' },
      { key: 'home', title: 'At Home', line: 'Throws, candles and objects for the house, and the art on its walls.', scene: 'penthouse' as Scene, pieces: by((p) => ['Home and living', 'Art'].includes(p.category)), dept: 'Home and living' },
      { key: 'gifts', title: 'Gifts of Note', line: 'Chosen to be given, and remembered.', scene: 'candle' as Scene, pieces: by((p) => ['Gifts and sets', 'Fragrance and beauty', 'Books and stationery'].includes(p.category) || p.priceMinor <= 300000), dept: 'Gifts and sets' },
    ].filter((e) => e.pieces.length);
  }, [shop.list]);
  if (!edits.length) return null;
  return (
    <section className="edits" aria-labelledby="edits-title">
      <Reveal as="header" className="section-head"><p className="eyebrow">Curated by the Maison</p><h2 id="edits-title">The edits</h2></Reveal>
      {edits.map((e, i) => (
        <div key={e.key} className={`edit${i % 2 ? ' flip' : ''}`}>
          <Reveal as="figure" className="edit-media unveil"><Scenery scene={e.scene} sizes="(max-width: 900px) 100vw, 50vw" /><figcaption><i>{e.title}</i></figcaption></Reveal>
          <div className="edit-body">
            <Reveal><h3>{e.title}</h3><p>{e.line}</p></Reveal>
            <div className="edit-grid">
              {e.pieces.map((p, n) => (
                <Reveal key={p.id} delay={n * 90}>
                  <button type="button" className="mini-piece" onClick={() => shop.open({ kind: 'piece', id: p.id })}>
                    <span className="frame"><Picture product={p} sizes="(max-width: 700px) 45vw, 18vw" /></span>
                    <span><b>{p.title}</b><small>{formatMoney(p.priceMinor, p.currency)}</small></span>
                  </button>
                </Reveal>
              ))}
            </div>
            <button type="button" className="textlink" onClick={() => onDepartment(e.dept)}>See the edit <Ic name="arrow" size={16} /></button>
          </div>
        </div>
      ))}
    </section>
  );
}

/** The Art of Living: the house's story, in three chapters. */
export function Story() {
  const chapters: [Scene, string, string, string][] = [
    ['tailoring', 'Made with intention', 'Each piece comes from a maker we know by name, in Cape Town and beyond. Fewer things, made properly, by people who take their time.'],
    ['gallery', 'Collected, not consumed', 'Art, objects and editions chosen for the way they make a room feel. Some are kept for members first; some are made in small editions.'],
    ['cape-town2', 'Of Cape Town, for the world', 'The house began where the mountain meets two oceans. It carries that light, that ease and that care, wherever its pieces go.'],
  ].map((c) => c as [Scene, string, string, string]);
  return (
    <section className="story" id="art-of-living" aria-labelledby="story-title">
      <Reveal as="header" className="story-head">
        <Emblem />
        <p className="eyebrow">The Art of Living</p>
        <h2 id="story-title">Quiet things, made to last a lifetime</h2>
      </Reveal>
      <div className="chapters">
        {chapters.map(([scene, title, text], i) => (
          <Reveal as="article" key={title} className="chapter" delay={i * 120}>
            <span className="frame unveil-inner"><Scenery scene={scene} sizes="(max-width: 900px) 100vw, 33vw" /></span>
            <p className="eyebrow">{['II', 'III', 'IV'][i]}</p>
            <h3>{title}</h3>
            <p>{text}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function PieceCard({ p, onOpen }: { p: Product; onOpen: () => void }) {
  const soldOut = p.stock !== null && p.stock <= 0;
  const flag = soldOut ? 'Sold out' : p.membersOnly ? 'Kept for members' : p.stock !== null && p.stock <= 3 ? `${p.stock} left` : p.stock === null ? 'Made to order' : null;
  return (
    <button type="button" className="piece" onClick={onOpen}>
      <div className="frame"><Picture product={p} sizes="(max-width: 560px) 46vw, (max-width: 1100px) 31vw, 23vw" />{flag ? <span className="flag">{flag}</span> : null}<span className="quick" aria-hidden="true">View the piece</span></div>
      <span className="kind">{p.subcategory || p.category}</span>
      <h3>{p.title}</h3>
      <span className="meta"><span>{p.maker}</span><span className="price">{formatMoney(p.priceMinor, p.currency)}{p.publicPriceMinor ? <s>{formatMoney(p.publicPriceMinor, p.currency)}</s> : null}</span></span>
    </button>
  );
}

export function Collection({ category, sub, setCategory, query, setQuery, sort, setSort }: {
  category: string; sub: string; setCategory: (c: string, s?: string) => void; query: string; setQuery: (q: string) => void; sort: 'house' | 'low' | 'high' | 'new'; setSort: (s: 'house' | 'low' | 'high' | 'new') => void;
}) {
  const shop = useShop();
  const list = shop.list;
  const department = MAISON_CATEGORIES.find((c) => c.label === category);
  const categories = useMemo(() => [...new Set(list.map((p) => p.category))].sort((a, b) => maisonCategoryOrder(a) - maisonCategoryOrder(b) || a.localeCompare(b)), [list]);
  const subs = useMemo(() => [...new Set(list.filter((p) => p.category === category && p.subcategory).map((p) => p.subcategory))]
    .sort((a, b) => ((department?.subcategories as readonly string[] | undefined)?.indexOf(a) ?? 99) - ((department?.subcategories as readonly string[] | undefined)?.indexOf(b) ?? 99) || a.localeCompare(b)), [list, category, department]);
  const words = query.trim().toLowerCase();
  const order = list.map((p) => p.id);
  const shown = list
    .filter((p) => (!category || p.category === category) && (!sub || p.subcategory === sub) && (!words || `${p.title} ${p.maker} ${p.category} ${p.subcategory} ${p.description}`.toLowerCase().includes(words)))
    .sort((a, b) => sort === 'low' ? a.priceMinor - b.priceMinor : sort === 'high' ? b.priceMinor - a.priceMinor : sort === 'new' ? order.indexOf(b.id) - order.indexOf(a.id) : maisonCategoryOrder(a.category) - maisonCategoryOrder(b.category));
  const countIn = (label: string) => list.filter((p) => p.category === label).length;
  return (
    <section className="collection" id="collection" aria-labelledby="collection-title">
      <div className="collection-head">
        <div>
          <p className="eyebrow">{department ? 'The department' : 'The collection'}</p>
          <h2 id="collection-title">{sub || (department ? department.label : 'The collection')}</h2>
          <p className="lede">{department ? department.line : shop.isMember ? 'Including the pieces kept for members, at member prices.' : 'Members see pieces kept for them, and pay member prices.'}</p>
        </div>
        <div className="tools">
          <label className="find"><Ic name="search" size={18} /><span className="sr">Search the collection</span><input type="search" placeholder="Search the collection" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <label className="sortby"><span className="sr">Order</span><select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="house">By department</option><option value="new">Newest first</option><option value="low">Price, low to high</option><option value="high">Price, high to low</option></select></label>
        </div>
      </div>
      {categories.length > 0 ? (
        <div className="filters" role="group" aria-label="Department">
          <button type="button" aria-pressed={category === ''} onClick={() => setCategory('')}>Everything <span>{list.length}</span></button>
          {categories.map((c) => <button type="button" key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>{c} <span>{countIn(c)}</span></button>)}
        </div>
      ) : null}
      {category && subs.length ? (
        <div className="filters subs" role="group" aria-label={`Within ${category}`}>
          <button type="button" aria-pressed={sub === ''} onClick={() => setCategory(category)}>All {category.toLowerCase()}</button>
          {subs.map((x) => <button type="button" key={x} aria-pressed={sub === x} onClick={() => setCategory(category, x)}>{x}</button>)}
        </div>
      ) : null}
      <p className="count" aria-live="polite">{shop.status === 'ready' ? `${shown.length} ${shown.length === 1 ? 'piece' : 'pieces'}` : ''}</p>
      {shop.status === 'loading' ? <div className="grid">{[0, 1, 2, 3].map((i) => <div key={i} className="piece ghost" aria-hidden="true"><div className="frame shimmer" /></div>)}<p className="sr" role="status">Opening the shelves</p></div> : null}
      {shop.status === 'error' ? <p className="empty" role="alert">The collection could not be loaded. <button type="button" className="textlink" onClick={shop.reload}>Try again</button></p> : null}
      {shop.status === 'ready' && shown.length === 0 ? <p className="empty">{words ? 'Nothing matches that search.' : category ? `New pieces for ${category.toLowerCase()} are on their way.` : 'The shelves are being filled. New pieces are added by the Quintara team.'}{category || words ? <> <button type="button" className="textlink" onClick={() => { setCategory(''); setQuery(''); }}>See everything</button></> : null}</p> : null}
      <div className="grid">
        {shown.map((p, i) => <Reveal key={p.id} delay={(i % 4) * 60}><PieceCard p={p} onOpen={() => shop.open({ kind: 'piece', id: p.id })} /></Reveal>)}
      </div>
    </section>
  );
}

/** Private client services: what the house does for the people it knows. Only what is real is offered. */
export function PrivateClient() {
  const shop = useShop();
  return (
    <section className="private" id="private-client" aria-labelledby="private-title">
      <div className="private-media"><Scenery scene="boutique" sizes="(max-width: 900px) 100vw, 50vw" /></div>
      <Reveal className="private-body">
        <p className="eyebrow">Private client services</p>
        <h2 id="private-title">At your service, privately</h2>
        <ul className="services">
          <li><Ic name="star" /><div><b>QÉRA, your private stylist</b><span>Tell QÉRA the occasion; it suggests what to wear and what to give, from the Maison.</span><button type="button" className="textlink" onClick={() => shop.open({ kind: 'stylist' })}>Begin with QÉRA <Ic name="arrow" size={14} /></button></div></li>
          <li><Ic name="heart" /><div><b>Kept for members</b><span>Members see pieces kept for them, pay member prices and keep a wishlist.</span>{shop.isMember ? <button type="button" className="textlink" onClick={() => shop.open({ kind: 'wishlist' })}>Your wishlist <Ic name="arrow" size={14} /></button> : <a className="textlink" href={`${APP_URL}/apply`}>Apply for membership <Ic name="arrow" size={14} /></a>}</div></li>
          <li><Ic name="user" /><div><b>The Lifestyle Curator</b><span>For something we do not carry, a piece to be found, or a gift to be arranged, members ask the Lifestyle Curator.</span><a className="textlink" href={`${APP_URL}/concierge`}>Ask the Curator <Ic name="arrow" size={14} /></a></div></li>
          <li><Ic name="truck" /><div><b>Delivered, and followed</b><span>By courier across South Africa, followed step by step to your door. Cancel for a full refund until your order is being prepared.</span></div></li>
        </ul>
      </Reveal>
    </section>
  );
}

export function Footer({ onDepartment }: { onDepartment: (label: string) => void }) {
  return (
    <footer className="foot">
      <div className="foot-top">
        <div className="foot-brand"><b className="lockup brandname" aria-label="Maison Quintara"><span className="maison-word">Maison</span><Wordmark className="word" /></b><p className="motto">The Art of Living</p><p>Part of Quintara, the private membership for founders, investors, creatives and executives.</p></div>
        <div><h3>The Maison</h3>{MAISON_CATEGORIES.slice(0, 6).map((c) => <p key={c.key}><a href={`?department=${encodeURIComponent(c.label)}#collection`} onClick={(e) => { e.preventDefault(); onDepartment(c.label); }}>{c.label}</a></p>)}</div>
        <div><h3>Client services</h3><p>Delivered by courier across South Africa.</p><p>Cancel for a full refund until your order is being prepared.</p><p>Card details are handled by the payment provider and never stored by Quintara.</p></div>
        <div><h3>Quintara</h3><p><a href={APP_URL}>The Quintara app</a></p><p><a href={`${APP_URL}/apply`}>Apply for membership</a></p><p><a href={WEBSITE} target="_blank" rel="noopener noreferrer">About Quintara</a></p></div>
      </div>
      <div className="foot-base"><Emblem /><span>© {new Date().getFullYear()} Maison Quintara · Cape Town</span><span>Personal information is processed under POPIA.</span></div>
    </footer>
  );
}
