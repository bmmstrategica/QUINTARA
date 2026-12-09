'use client';

/**
 * The header: an announcement line, then the house's name in the centre, the collections (a mega-menu on wide
 * screens, a full menu on phones), search, QÉRA the stylist, the client space, the wishlist and the bag. Clear over
 * the opening photograph; ivory once the page scrolls.
 */
import { useEffect, useRef, useState } from 'react';
import { MAISON_CATEGORIES } from '@quintara/domain';
import { MAISON_CATEGORY_SCENE } from '@quintara/design-tokens';
import type { Scene } from '@quintara/design-tokens';
import { Emblem, Wordmark } from './logo';
import { Ic, Scenery, useShop } from '@/lib/shop';
import { useCurrency } from '@quintara/app-core';
import { CURRENCY_INFO } from '@quintara/domain';
import type { PlatformCurrency } from '@quintara/domain';

/** Rand, dollar or euro. Converted prices are approximate (≈); the bag is charged in its own currency. */
function CurrencySwitch() {
  const { currency, currencies, choose, rates } = useCurrency();
  return (
    <label className="ccy" title={`Show prices in rand, dollars or euros${rates?.asOf ? ` (reference rates ${rates.asOf})` : ''}. Orders are charged in rand.`}>
      <span className="vh">Show prices in</span>
      <select value={currency ?? ''} onChange={(e) => choose(e.target.value || null)} aria-label="Show prices in">
        <option value="">ZAR</option>
        {currencies.filter((c) => c !== 'ZAR').map((c) => <option key={c} value={c}>{CURRENCY_INFO[c as PlatformCurrency]?.symbol ?? ''} {c}</option>)}
      </select>
    </label>
  );
}

export function Header({ onDepartment, hasOrders, solid }: { onDepartment: (label: string, sub?: string) => void; hasOrders: boolean; solid: boolean }) {
  const shop = useShop();
  const [scrolled, setScrolled] = useState(false);
  const [mega, setMega] = useState(false);
  const [hover, setHover] = useState<string>(MAISON_CATEGORIES[0]!.label);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on(); window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useEffect(() => { if (!mega) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMega(false); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [mega]);
  const count = (label: string) => shop.list.filter((p) => p.category === label).length;
  const go = (label: string, sub?: string) => { setMega(false); onDepartment(label, sub); };
  const dept = MAISON_CATEGORIES.find((c) => c.label === hover)!;
  const leave = () => { closeTimer.current = setTimeout(() => setMega(false), 180); };
  const stay = () => { if (closeTimer.current) clearTimeout(closeTimer.current); };
  return (
    <header className={`masthead${scrolled || solid || mega ? ' solid' : ''}`}>
      <p className="announce"><span>The Art of Living</span><span className="hide-sm">Delivered by courier across South Africa</span><span className="hide-sm">{shop.isMember ? 'Your member prices are shown' : 'Members enjoy member prices'}</span></p>
      <div className="bar">
        <nav className="bar-l" aria-label="Collections">
          <button type="button" className="iconbtn show-sm" onClick={() => shop.open({ kind: 'menu' })} aria-label="Menu"><Ic name="menu" /></button>
          <button type="button" className="navlink hide-sm" aria-expanded={mega} aria-controls="mega" onClick={() => setMega(!mega)} onMouseEnter={() => { stay(); setMega(true); }} onMouseLeave={leave}>Collections</button>
          <a className="navlink hide-sm" href="#art-of-living">The Art of Living</a>
          <a className="navlink hide-md" href="#private-client">Private client</a>
        </nav>
        <a className="mark" href="#top" aria-label="Maison Quintara, the beginning"><Emblem /><span className="brandname"><span className="maison-word">Maison</span><Wordmark className="word" /></span></a>
        <nav className="bar-r" aria-label="Your Maison">
          <CurrencySwitch />
          <button type="button" className="iconbtn" onClick={() => shop.open({ kind: 'search' })} aria-label="Search the Maison"><Ic name="search" /></button>
          <button type="button" className="iconbtn qera-btn" onClick={() => shop.open({ kind: 'stylist' })} aria-label="QÉRA, your private stylist"><Ic name="star" /><span className="hide-md">QÉRA</span></button>
          {hasOrders ? <button type="button" className="navlink hide-sm" onClick={() => shop.open({ kind: 'orders' })}>Your orders</button> : null}
          <button type="button" className="iconbtn hide-sm" onClick={() => shop.open(shop.signedIn ? { kind: 'account' } : { kind: 'signin' })} aria-label={shop.signedIn ? 'Your Maison' : 'Members sign in'}><Ic name="user" /></button>
          {shop.isMember ? <button type="button" className="iconbtn hide-sm" onClick={() => shop.open({ kind: 'wishlist' })} aria-label="Your wishlist"><Ic name="heart" /></button> : null}
          <button type="button" className="bagbtn" onClick={() => shop.open({ kind: 'bag' })} aria-label={`Your bag, ${shop.count} ${shop.count === 1 ? 'piece' : 'pieces'}`}><Ic name="bag" /><b>{shop.count}</b></button>
        </nav>
      </div>
      <div id="mega" className={`mega${mega ? ' open' : ''}`} onMouseEnter={stay} onMouseLeave={leave} hidden={!mega}>
        <div className="mega-in">
          <ul className="mega-depts">
            <li><button type="button" onClick={() => go('')}>Everything <span>{shop.list.length}</span></button></li>
            {MAISON_CATEGORIES.map((c) => <li key={c.key}><button type="button" onMouseEnter={() => setHover(c.label)} onFocus={() => setHover(c.label)} onClick={() => go(c.label)} aria-current={hover === c.label ? 'true' : undefined}>{c.label} <span>{count(c.label) || ''}</span></button></li>)}
          </ul>
          <div className="mega-subs">
            <p className="eyebrow">{dept.label}</p>
            <p className="mega-line">{dept.line}</p>
            <ul>{dept.subcategories.map((s) => <li key={s}><button type="button" onClick={() => go(dept.label, s)}>{s}</button></li>)}</ul>
            <button type="button" className="textlink" onClick={() => go(dept.label)}>All {dept.label.toLowerCase()} <Ic name="arrow" size={16} /></button>
          </div>
          <button type="button" className="mega-feature" onClick={() => go(dept.label)}>
            <span className="frame"><Scenery scene={(MAISON_CATEGORY_SCENE[dept.label] ?? 'weekender') as Scene} sizes="28vw" /></span>
            <span className="cap"><i>The Art of Living</i>{dept.label}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

/** The menu on a phone: departments open to their subcategories, then the house and the client space. */
export function MobileMenu({ onDepartment, onClose, hasOrders }: { onDepartment: (label: string, sub?: string) => void; onClose: () => void; hasOrders: boolean }) {
  const shop = useShop();
  const [openDept, setOpenDept] = useState<string | null>(null);
  const go = (label: string, sub?: string) => { onClose(); onDepartment(label, sub); };
  return (
    <div className="sheet left" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="sheet-h"><span className="brandname small"><span className="maison-word">Maison</span><Wordmark className="word" /></span><button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><Ic name="close" /></button></div>
      <ul className="accordion">
        <li><button type="button" onClick={() => go('')}>Everything</button></li>
        {MAISON_CATEGORIES.map((c) => (
          <li key={c.key}>
            <button type="button" aria-expanded={openDept === c.label} onClick={() => setOpenDept(openDept === c.label ? null : c.label)}>{c.label}<Ic name={openDept === c.label ? 'minus' : 'plus'} size={16} /></button>
            {openDept === c.label ? <ul><li><button type="button" onClick={() => go(c.label)}>All {c.label.toLowerCase()}</button></li>{c.subcategories.map((s) => <li key={s}><button type="button" onClick={() => go(c.label, s)}>{s}</button></li>)}</ul> : null}
          </li>
        ))}
      </ul>
      <div className="menu-foot">
        <a href="#art-of-living" onClick={onClose}>The Art of Living</a>
        <a href="#private-client" onClick={onClose}>Private client services</a>
        <button type="button" onClick={() => shop.open({ kind: 'stylist' })}>QÉRA, your private stylist</button>
        {shop.isMember ? <button type="button" onClick={() => shop.open({ kind: 'wishlist' })}>Your wishlist</button> : null}
        {hasOrders ? <button type="button" onClick={() => shop.open({ kind: 'orders' })}>Your orders</button> : null}
        <button type="button" onClick={() => shop.open(shop.signedIn ? { kind: 'account' } : { kind: 'signin' })}>{shop.signedIn ? 'Your Maison' : 'Members sign in'}</button>
      </div>
    </div>
  );
}
