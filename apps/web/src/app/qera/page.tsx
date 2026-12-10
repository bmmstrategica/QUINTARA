'use client';

import { useSession } from '@quintara/app-core';
import { CosToday } from '@/components/cos-today';
import { QeraLanding } from '@/components/qera-landing';
import { QeraHome } from '@/components/qera-visitor';

/** Everyone signed in opens on the Daily Brief, member or not; visitors see QÉRA's home page (the same page as /qera/about). */
export default function QeraPage() {
  const { session, guest, status } = useSession();
  if (status === 'ready' && (session || guest)) return <CosToday />;
  if (status === 'ready') return <QeraHome />;
  return <QeraLanding />;
}
