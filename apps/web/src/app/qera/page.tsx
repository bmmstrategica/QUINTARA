'use client';

import { useSession } from '@quintara/app-core';
import { CosToday } from '@/components/cos-today';
import { CosWelcome } from '@/components/cos-welcome';
import { QeraLanding } from '@/components/qera-landing';

/** Members open on their Chief of Staff dashboard, guests on Welcome to Cape Town, visitors on the introduction. */
export default function QeraPage() {
  const { session, guest, status } = useSession();
  if (status === 'ready' && session) return <CosToday />;
  if (status === 'ready' && guest) return <CosWelcome />;
  return <QeraLanding />;
}
