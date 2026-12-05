'use client';

import { useEffect } from 'react';
import { reloadForNewVersion } from '@/components/recover';

/** When even the frame of the site fails: reload once after an update, otherwise a plain page to try again. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); reloadForNewVersion(error); }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0A0B0C', color: '#F4F0E6', fontFamily: 'system-ui, sans-serif', textAlign: 'center', padding: 16 }}>
        <title>Quintara</title>
        <div>
          <h1 style={{ fontWeight: 400, fontSize: '2rem', margin: '0 0 12px' }}>This page did not load</h1>
          <p style={{ opacity: 0.8, margin: '0 0 24px' }}>Something went wrong. Please try again.</p>
          <button type="button" onClick={() => retry()} style={{ font: 'inherit', padding: '12px 24px', borderRadius: 999, border: 0, background: '#F4F0E6', color: '#0A0B0C', cursor: 'pointer' }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
