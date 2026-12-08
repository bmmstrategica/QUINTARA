'use client';

/**
 * A Quintara document for printing or saving as a PDF from the browser, in the same house style as QÉRA's documents
 * and the daily brief: the emblem and wordmark, an emerald eyebrow and title, the content, and a quiet footer.
 * Hidden on screen; when `printQuintaraDoc(id)` is called, only that document is printed.
 */
import type { ReactNode } from 'react';
import { Emblem, Wordmark } from '@/components/logo';

export function PrintDoc({ id, eyebrow, title, subtitle, children, reference }: { id: string; eyebrow: string; title: string; subtitle?: string; children: ReactNode; reference?: string }) {
  return (
    <article className="doc print-doc" id={id} aria-hidden="true">
      <header className="doc-head"><Emblem /><Wordmark /></header>
      <p className="doc-eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      {subtitle ? <p className="doc-sub">{subtitle}</p> : null}
      <div className="print-doc-body">{children}</div>
      <footer className="print-doc-foot"><span>{reference ?? ''}</span><em>Powered by Quintara</em><span>{new Date().toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}</span></footer>
    </article>
  );
}

/** Prints only the given Quintara document. */
export function printQuintaraDoc(id: string) {
  document.body.dataset.printing = id;
  const done = () => { delete document.body.dataset.printing; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
