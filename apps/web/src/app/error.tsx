'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { reloadForNewVersion } from '@/components/recover';

/** A page that failed: reloads once when the site has just been updated, otherwise says so and offers to try again. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const [reloading, setReloading] = useState(false);
  useEffect(() => {
    console.error(error);
    if (reloadForNewVersion(error)) setReloading(true);
  }, [error]);
  return (
    <div className="view" role="alert" style={{ textAlign: 'center', padding: 'clamp(48px, 10vw, 110px) 16px' }}>
      <h1 className="page-title" style={{ fontSize: 'clamp(2rem, 5vw, 3rem)' }}>{reloading ? 'One moment' : 'This page did not load'}</h1>
      <p className="lede" style={{ margin: '12px auto 24px' }}>{reloading ? 'Quintara has just been updated. Loading the new version.' : 'Something went wrong on our side. Please try again.'}</p>
      {reloading ? null : (
        <>
          <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
            <button type="button" className="btn" onClick={() => retry()}>Try again</button>
            <Link className="btn quiet" href="/">Home</Link>
          </div>
          {/* The reason in a few words, to pass on to Quintara if it happens again. */}
          <p className="muted small" style={{ marginTop: 24 }}>Reference: {error instanceof Error ? ((error as Error & { digest?: string }).digest ?? error.message).slice(0, 120) : String(error).slice(0, 120)}</p>
        </>
      )}
    </div>
  );
}
