'use client';

import { useSection } from '@/components/section-copy';

/** With no conversation open, the panel beside the list says what to do. */
export default function MessagesPage() {
  const messaging = useSection('messaging');
  return (
    <>
      <h2 className="vh">Messages</h2>
      <p className="muted">Choose a conversation.</p>
      <p className="small muted">{messaging.description}</p>
    </>
  );
}
