'use client';

import { useSession } from '@quintara/app-core';
import { CosToday } from '@/components/cos-today';
import { QeraWorld } from '@/components/qera-world';

/** Members open on their Chief of Staff dashboard; guests and visitors step into the world of QÉRA. */
export default function QeraPage() {
  const { session, guest, status } = useSession();
  if (status === 'ready' && session) return <CosToday />;
  // Until it is known who is here, only the night sky: no flash of the visitor's page before a guest's.
  if (status !== 'ready') return <div className="qw"><section className="qw-hero qw-wait" aria-busy="true" /></div>;
  if (guest) return <QeraWorld audience="guest" />;
  return <QeraWorld audience="visitor" />;
}
