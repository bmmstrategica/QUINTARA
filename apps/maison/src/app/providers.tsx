'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import { createHttpApi, createMockApi } from '@quintara/api-client';
import type { QuintaraApi } from '@quintara/api-client';
import { CurrencyProvider, QuintaraProvider } from '@quintara/app-core';

/**
 * The same API as the Quintara apps and the admin console: the pieces, prices, stock, orders and wishlists are one
 * set of data. With NEXT_PUBLIC_API_URL set the shop talks to the real API; otherwise to the offline mock.
 */
function createApi(): QuintaraApi {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL;
  if (baseUrl) return createHttpApi({ baseUrl });
  return createMockApi({ storage: typeof window === 'undefined' ? undefined : window.localStorage });
}

// The same key as quintaraapp.com: a choice made on one is kept on the other in the same browser profile only by
// account (signed in, the preference is saved on the account); otherwise per site.
const CURRENCY_KEY = 'quintara.currency';
const CURRENCY_STORE = {
  get: () => { try { return typeof window === 'undefined' ? null : window.localStorage.getItem(CURRENCY_KEY); } catch { return null; } },
  set: (v: string | null) => { try { if (v) window.localStorage.setItem(CURRENCY_KEY, v); else window.localStorage.removeItem(CURRENCY_KEY); } catch { /* not remembered */ } },
};

export function Providers({ children }: { children: ReactNode }) {
  const [api] = useState(createApi);
  return <QuintaraProvider api={api}><CurrencyProvider storage={CURRENCY_STORE}>{children}</CurrencyProvider></QuintaraProvider>;
}
