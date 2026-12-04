'use client';

import { useEffect, useState } from 'react';
import { THEME_STORAGE_KEY } from '@quintara/design-tokens';

type Mode = 'dark' | 'light';

/**
 * Switches between the dark (default) and light looks and remembers the choice on this device. One button with the
 * half-moon symbol, at the end of the header: pressed while the page is dark.
 */
export function ThemeToggle() {
  const [mode, setMode] = useState<Mode>('dark');
  useEffect(() => {
    setMode(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
  }, []);
  function toggle() {
    const next: Mode = mode === 'dark' ? 'light' : 'dark';
    setMode(next);
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* the choice just will not be remembered */ }
  }
  const label = mode === 'dark' ? 'Switch to the light look' : 'Switch to the dark look';
  return (
    <button type="button" className="theme-moon" aria-label="Dark look" aria-pressed={mode === 'dark'} title={label} onClick={toggle}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19">
        <path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1Z" fill={mode === 'dark' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
