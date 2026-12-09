import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './partnerships.css';

export const metadata: Metadata = {
  title: 'Quintara Partnership Network',
  description: 'Extraordinary Partnerships. Shared Ambition. Propose a partnership with Quintara and follow it in the Partner Portal.',
};

/** The Quintara Partnership Network: the public page, onboarding and the Partner Portal. */
export default function PartnershipsLayout({ children }: { children: ReactNode }) {
  return <div className="pn">{children}</div>;
}
