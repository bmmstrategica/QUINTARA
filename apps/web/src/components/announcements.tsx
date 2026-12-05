'use client';

/**
 * Announcements from the house, as staff publish them in the console: a strip between two thin gold rules at the top
 * of the home page, as the mockup draws it. Members-only announcements are sent by the API to signed-in members only.
 * Only staff decide how long an announcement shows (in the console); people reading it cannot hide or remove it.
 */
import Link from 'next/link';
import { useResource } from '@quintara/app-core';
import type { Announcement } from '@quintara/domain';

export function Announcements() {
  const list = useResource((api) => api.listAnnouncements().catch(() => [] as Announcement[]));
  const shown = list.data ?? [];
  if (!shown.length) return null;
  return (
    <section className="announce" aria-label="Announcements">
      {shown.map((a) => (
        <div className="announce-item" key={a.id}>
          <div className="announce-text">
            {a.audience === 'members' ? <span className="announce-tag">Members</span> : null}
            <p><b>{a.title}</b>{a.body ? <span> {a.body}</span> : null}</p>
            {a.linkUrl ? (a.linkUrl.startsWith('/')
              ? <Link className="announce-link" href={a.linkUrl}>{a.linkLabel || 'Read more'} <span aria-hidden="true">→</span></Link>
              : <a className="announce-link" href={a.linkUrl} target="_blank" rel="noopener noreferrer">{a.linkLabel || 'Read more'} <span aria-hidden="true">→</span></a>) : null}
          </div>
        </div>
      ))}
    </section>
  );
}
