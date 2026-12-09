'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * App-wide motion: every route change fades the page in, and content blocks
 * rise into place as they scroll into view. Only blocks that start below the
 * fold are hidden, so nothing already on screen ever blinks out, and with
 * reduced motion (or no IntersectionObserver) nothing is touched at all.
 */
const TARGETS = [
  'main section',
  'main article',
  'main figure',
  'main .card',
  'main .cos-card',
  'main .piece-card',
  'main .sec-h',
  'main [class*="grid"] > *',
].join(',');

// Pages that already stage their own reveals, and things that must never wait.
const SKIP = '[data-reveal], .rv-on, .top-hero, .mxh, dialog, [role="dialog"], .menu-sheet';

export function Motion() {
  const path = usePathname();

  useEffect(() => {
    const main = document.getElementById('main');
    if (!main) return;
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    main.classList.remove('q-page-in');
    void main.offsetWidth; // restart the entrance on every route
    main.classList.add('q-page-in');

    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        // Siblings that arrive together cascade a little.
        const sibs = el.parentElement ? Array.from(el.parentElement.children).filter((c) => c.classList.contains('q-rv') && !c.classList.contains('q-rv-in')) : [];
        el.style.transitionDelay = `${Math.min(sibs.indexOf(el), 5) * 60}ms`;
        el.classList.add('q-rv-in');
        io.unobserve(el);
        window.setTimeout(() => { el.style.transitionDelay = ''; el.classList.remove('q-rv', 'q-rv-in'); }, 1400);
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });

    const seen = new WeakSet<Element>();
    const scan = () => {
      const fold = window.innerHeight;
      main.querySelectorAll<HTMLElement>(TARGETS).forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        if (el.closest(SKIP)) return;
        // Nested targets ride with their parent.
        if (el.parentElement?.closest('.q-rv')) return;
        if (el.getBoundingClientRect().top < fold) return;
        el.classList.add('q-rv');
        io.observe(el);
      });
    };
    scan();
    let raf = 0;
    const mo = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(scan); });
    mo.observe(main, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); cancelAnimationFrame(raf); };
  }, [path]);

  return null;
}
