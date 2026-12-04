'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useLive, useResource } from '@quintara/app-core';
import { ClubHeader, ClubLock, useClubAccess } from '@/components/club-header';
import { EmptyState, ResourceView } from '@/components/states';
import { timeOf } from '@/components/thread';
import { initialsOf, toneOf } from '@/components/people';

/** Messages, as the mockup: The Club's header, the conversations on the left and the open one beside them. */
export default function MessagesLayout({ children }: { children: React.ReactNode }) {
  const { memberId } = useParams<{ memberId?: string }>();
  const conversations = useResource((api) => api.listConversations());
  const access = useClubAccess();
  useLive(conversations.refresh, 15000, access.member);
  if (!access.ready) return null;
  if (!access.member) return <ClubLock active="messages" />;
  return (
    <>
      <ClubHeader active="messages" />
      <div className="msg-split">
        <section aria-label="Conversations">
          <ResourceView
            resource={conversations}
            isEmpty={(list) => list.length === 0}
            empty={<EmptyState title="No conversations yet"><p className="lede">Connect with a member, then write to them from their profile.</p><Link className="btn" href="/members">Find members</Link></EmptyState>}
          >
            {(list) => (
              <ul className="msg-list">
                {list.map((c) => (
                  <li key={c.memberId}>
                    <Link className={`person-link${c.memberId === memberId ? ' on' : ''}`} href={`/messages/${c.memberId}`} aria-current={c.memberId === memberId ? 'page' : undefined}>
                      <span className={`face tone-${toneOf(c.memberId)}`} aria-hidden="true">{initialsOf(c.fullName)}</span>
                      <span>
                        <b>{c.fullName}</b>{c.unread ? <> <span className="tag accent">New</span></> : null}
                        <small>{c.lastMessage.length > 90 ? c.lastMessage.slice(0, 90) + '…' : c.lastMessage}</small>
                        <small className="when">{timeOf(c.lastMessageAt)}</small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </ResourceView>
          <p className="small muted" style={{ marginTop: 12 }}>You can message members you’ve been introduced to.</p>
        </section>
        <div className={`panel msg-panel${memberId ? "" : " msg-idle"}`}>{children}</div>
      </div>
    </>
  );
}
