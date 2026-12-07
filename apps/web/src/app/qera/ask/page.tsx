'use client';

import Link from 'next/link';
import { useResource, useSession } from '@quintara/app-core';
import { Sh } from '@/components/cos';
import { Chat } from '@/components/qera-landing';
import { ResourceView } from '@/components/states';

/** Ask QÉRA: one conversation for everything. */
export default function AskPage() {
  const { session, guest, status } = useSession();
  const thread = useResource((api) => (session || guest ? api.getQeraThread() : Promise.resolve(null)), [Boolean(session || guest)]);
  if (status === 'ready' && !session && !guest) return <div className="cos-page"><p>QÉRA is for members and guests. <Link href="/join">Create a free guest account</Link> or <Link href="/sign-in">sign in</Link>.</p></div>;
  return (
    <div className="cos-page">
      <Sh kick="Ask QÉRA" title="One conversation for everything."><p>English, French, German, Spanish and Portuguese, once QÉRA’s AI service is on</p></Sh>
      <section id="qera-chat" className="qera-chat" aria-label="Your conversation">
        <ResourceView resource={thread}>{(t) => (t ? <Chat initial={t} guest={!session} /> : null)}</ResourceView>
      </section>
    </div>
  );
}
