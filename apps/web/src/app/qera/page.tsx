'use client';

import { useSession } from '@quintara/app-core';
import { CosToday } from '@/components/cos-today';
import { QeraLanding } from '@/components/qera-landing';

/** Everyone signed in opens on the Daily Brief, member or not; visitors who are not signed in see the introduction. */
export default function QeraPage() {
  const { session, guest, status } = useSession();
  if (status === 'ready' && (session || guest)) return <CosToday />;
  return <QeraLanding />;
}
