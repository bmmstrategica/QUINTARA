'use client';

/**
 * Announcements from the house, as staff publish them in the console: a strip between two thin gold rules at the top
 * of the home page, as the mockup draws it. Members-only announcements are sent by the API to signed-in members only.
 * Each can be put away (×); that is remembered on this device.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useResource } from '@quintara/app-core';
import type { Announcement } from '@quintara/domain';

const KEY = 'quintara.announcements.hidden';
const readHidden = (): string[] => { try { const v = JSON.parse(window.localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };

export function Announcements() {
  const list = useResource((api) => api.listAnnouncements().catch(() => [] as Announcement[]));
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => { setHidden(readHidden()); }, []);
  const shown = (list.data ?? []).filter((a) => !hidden.includes(a.id));
  if (!shown.length) return null;
  const hide = (id: string) => {
    const next = [...new Set([...hidden, id])].slice(-50);
    setHidden(next);
    try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* not remembered; hidden for now */ }
  };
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
          <button type="button" className="announce-x" aria-label={`Hide “${a.title}”`} onClick={() => hide(a.id)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
      ))}
    </section>
  );
}
