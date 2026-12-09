'use client';

/**
 * The immersive layer of the membership pages: a cinematic hero over the house photography, sections that rise into
 * view, a slow ticker of privileges and an apply bar that stays within reach. Everything is still under
 * prefers-reduced-motion, and the content is fully visible without it.
 */
import Link from 'next/link';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Scene as SceneName } from '@quintara/design-tokens';
import { Scene } from './scene';

/** Reveals every [data-reveal] inside the page as it enters the viewport (once). */
export function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.classList.add('rv-on');
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    const watch = () => root.querySelectorAll('[data-reveal]:not(.in)').forEach((el) => io.observe(el));
    watch();
    // Content that arrives later (the catalogue) is watched too.
    const mo = new MutationObserver(watch);
    mo.observe(root, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); };
  }, []);
  return ref;
}

/** A full-bleed hero: photograph with a slow push-in, the headline word by word, two calls to action and a scroll cue. */
export function CineHero({ scene, eyebrow, title, lede, primary, secondary, next }: {
  scene: SceneName; eyebrow: [string, string]; title: string; lede: string;
  primary: { label: string; href: string }; secondary?: { label: string; href: string }; next: string;
}) {
  return (
    <section className="mxh bleed top-hero" aria-labelledby="mxh-title">
      <div className="mxh-media"><Scene name={scene} sizes="100vw" eager /></div>
      <div className="mxh-inner">
        <p className="mxh-eyebrow"><span>{eyebrow[0]}</span><span>{eyebrow[1]}</span></p>
        <h1 id="mxh-title" className="mxh-title">{title.split(' ').map((w, i, all) => <Fragment key={`${w}${i}`}><span className="mxh-w" style={{ ['--i' as string]: i }}><span>{w}</span></span>{i < all.length - 1 ? ' ' : null}</Fragment>)}</h1>
        <div className="mxh-foot">
          <p className="mxh-lede">{lede}</p>
          <div className="mxh-ctas">
            <Link className="mxh-btn primary" href={primary.href}><span>{primary.label}</span><span aria-hidden="true">→</span></Link>
            {secondary ? <Link className="mxh-btn" href={secondary.href}><span>{secondary.label}</span><span aria-hidden="true">→</span></Link> : null}
          </div>
        </div>
        <a className="mxh-cue" href={next} aria-label="Scroll to read more"><span /></a>
      </div>
    </section>
  );
}

/** A slow, endless line of privileges. */
export function Ticker({ items }: { items: readonly string[] }) {
  const row = items.map((t) => <li key={t}>{t}<span aria-hidden="true">✦</span></li>);
  return (
    <div className="mxt bleed" aria-label="Privileges">
      <ul className="mxt-track">{row}</ul>
      <ul className="mxt-track" aria-hidden="true">{items.map((t) => <li key={t}>{t}<span>✦</span></li>)}</ul>
    </div>
  );
}

/** An apply bar that appears once the hero has scrolled away, and steps aside when the page's own choices are in view. */
export function ApplyBar({ label, detail, href, hideWhen }: { label: string; detail: string; href: string; hideWhen?: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const hero = document.querySelector('.mxh');
    const target = hideWhen ? document.querySelector(hideWhen) : null;
    let pastHero = false, atTarget = false;
    const set = () => setOn(pastHero && !atTarget);
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.target === hero) pastHero = !e.isIntersecting && e.boundingClientRect.top < 0;
        else atTarget = e.isIntersecting;
      }
      set();
    }, { threshold: 0 });
    if (hero) io.observe(hero);
    const late = window.setInterval(() => { const t = hideWhen ? document.querySelector(hideWhen) : null; if (t) { io.observe(t); window.clearInterval(late); } }, 500);
    if (target) io.observe(target);
    return () => { io.disconnect(); window.clearInterval(late); };
  }, [hideWhen]);
  return (
    <div className={`mxbar${on ? ' on' : ''}`} aria-hidden={!on}>
      <div className="mxbar-in">
        <p><b>{label}</b><span>{detail}</span></p>
        <Link className="mxh-btn primary" href={href} tabIndex={on ? 0 : -1}><span>Apply now</span><span aria-hidden="true">→</span></Link>
      </div>
    </div>
  );
}

/** A full-bleed closing statement over a photograph, with one call to action. */
export function Closing({ scene, kicker, title, children, cta }: { scene: SceneName; kicker: string; title: string; children?: ReactNode; cta: { label: string; href: string } }) {
  return (
    <section className="mxc bleed" aria-labelledby="mxc-title" data-reveal>
      <div className="mxh-media"><Scene name={scene} sizes="100vw" /></div>
      <div className="mxc-inner">
        <p className="mxh-eyebrow"><span>{kicker}</span></p>
        <h2 id="mxc-title">{title}</h2>
        {children ? <div className="mxc-body">{children}</div> : null}
        <Link className="mxh-btn primary" href={cta.href}><span>{cta.label}</span><span aria-hidden="true">→</span></Link>
      </div>
    </section>
  );
}
