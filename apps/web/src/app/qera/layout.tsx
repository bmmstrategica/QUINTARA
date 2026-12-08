import type { ReactNode } from 'react';
import { CosShell } from '@/components/cos';
import './cos.css';
import './world.css';

/** QÉRA, Your Chief of Staff: for members and guests, every QÉRA page sits in its own shell, with a rail and tabs. */
export default function QeraLayout({ children }: { children: ReactNode }) {
  return <CosShell>{children}</CosShell>;
}
