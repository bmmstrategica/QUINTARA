'use client';

/**
 * The editing panel, as the mockup: it slides in from the right over a dimmed page, with what is being edited at the
 * top (a line in italics, then its name), the fields in the middle, and the actions at the foot (a lasting action on
 * the left, such as unpublishing; Cancel and Save on the right). Escape, Close or a click outside closes it; focus
 * goes to it and comes back after. It edits with the same calls as before: only where the form appears has changed.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/shell';
import { thumb } from '@/components/photo-upload';

export function Drawer({ kicker, title, onClose, children, footer, wide = false }: {
  kicker?: string; title: string; onClose: () => void; children: ReactNode;
  /** The actions at the foot: put the lasting one first, then Cancel and Save (with `form` set to the form's id). */
  footer?: ReactNode; wide?: boolean;
}) {
  const [on, setOn] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const closing = useRef(onClose);
  closing.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const frame = requestAnimationFrame(() => { setOn(true); close.current?.focus(); });
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); closing.current(); } };
    window.addEventListener('keydown', onKey);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('keydown', onKey); document.body.style.overflow = before; opener?.focus?.(); };
  }, []);
  if (typeof document === 'undefined') return null;
  // Clicks inside stay inside: the panel can be opened from a clickable row, which must not see them.
  return createPortal(
    <div className="drawer-root" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Escape') closing.current(); }}>
      <div className={`ovl${on ? ' on' : ''}`} onClick={() => closing.current()} aria-hidden="true" />
      <section className={`drawer${on ? ' on' : ''}${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="drawer-title">
        <header className="dr-h">
          <div>{kicker ? <p className="kick">{kicker}</p> : null}<h2 id="drawer-title">{title}</h2></div>
          <button ref={close} type="button" className="tb" onClick={() => closing.current()} aria-label="Close"><Icon name="x" /></button>
        </header>
        <div className="dr-b">{children}</div>
        {footer ? <footer className="dr-f">{footer}</footer> : null}
      </section>
    </div>,
    document.body,
  );
}

/** The photograph at the top of an editing panel: the current picture and what can be done with it. */
export function DrawerPhoto({ path, label, hint, children }: { path: string | null; label: string; hint: string; children?: ReactNode }) {
  return (
    <div className="drop">
      {path ? <img src={thumb(path, 200)} alt="" /> : <span className="ph0" aria-hidden="true"><Icon name="image" /></span>}
      <div><b>{label}</b><small>{hint}</small>{children ? <div className="row" style={{ marginTop: 6 }}>{children}</div> : null}</div>
    </div>
  );
}
