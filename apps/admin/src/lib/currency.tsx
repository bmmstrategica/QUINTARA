'use client';

/**
 * The console's display currency: rand, US dollar or euro. Figures keep their own currency in the books, in payments
 * and in every export; when another currency is chosen they are shown converted at the reference rates (ECB, or the
 * rates entered in Finance → Governance), marked "≈". "Own" shows every figure as recorded.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { CURRENCY_INFO, convertMinor, setDisplayCurrency } from '@quintara/domain';
import type { CurrencyRates, PlatformCurrency } from '@quintara/domain';

const KEY = 'quintara.admin.currency';
const API = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
let current: { currency: string; zarPer: Partial<Record<string, number>> } | null = null;

/** The amount to show for a figure recorded in `currency`: converted when a display currency is chosen. */
export function shown(minor: number, currency = 'ZAR'): { minor: number; currency: string; approx: boolean } {
  const from = (currency || 'ZAR').trim().toUpperCase();
  if (!current || current.currency === from) return { minor, currency: from, approx: false };
  const c = convertMinor(minor, from, current.currency, current.zarPer);
  return c === null ? { minor, currency: from, approx: false } : { minor: c, currency: current.currency, approx: true };
}
/** "R", "$" or "€" (or the ISO code for anything else). */
export const symbolOf = (currency: string) => (CURRENCY_INFO[currency as PlatformCurrency]?.symbol ?? currency);

interface Ctx { currency: string | null; rates: CurrencyRates | null; choose: (c: string | null) => void }
const CurrencyCtx = createContext<Ctx>({ currency: null, rates: null, choose: () => {} });
export const useConsoleCurrency = () => useContext(CurrencyCtx);

export function ConsoleCurrencyProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ currency: string | null; rates: CurrencyRates | null; version: number }>({ currency: null, rates: null, version: 0 });
  const apply = useCallback((currency: string | null, rates: CurrencyRates | null) => {
    current = currency && rates ? { currency, zarPer: rates.zarPer } : null;
    setDisplayCurrency(current);
  }, []);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let saved: string | null = null;
      try { saved = localStorage.getItem(KEY); } catch { /* not remembered */ }
      try {
        const r = await (await fetch(`${API}/v1/currencies`, { credentials: 'include' })).json() as { rates: CurrencyRates };
        if (cancelled) return;
        apply(saved, r.rates);
        setState((s) => ({ currency: saved, rates: r.rates, version: saved ? s.version + 1 : s.version }));
      } catch { /* figures stay in their own currency */ }
    })();
    return () => { cancelled = true; };
  }, [apply]);
  const choose = useCallback((currency: string | null) => {
    apply(currency, state.rates);
    try { if (currency) localStorage.setItem(KEY, currency); else localStorage.removeItem(KEY); } catch { /* not remembered */ }
    setState((s) => ({ ...s, currency, version: s.version + 1 }));
  }, [apply, state.rates]);
  const value = useMemo(() => ({ currency: state.currency, rates: state.rates, choose }), [state, choose]);
  return <CurrencyCtx.Provider value={value}><Remount key={state.version}>{children}</Remount></CurrencyCtx.Provider>;
}
function Remount({ children }: { children: ReactNode }) { return <>{children}</>; }

/** The switch in the top bar. */
export function ConsoleCurrencyPicker() {
  const { currency, rates, choose } = useConsoleCurrency();
  const title = `Show figures in rand, dollars or euros. Converted figures are approximate (≈)${rates?.asOf ? `, at the ${rates.asOf} reference rates${rates.source ? ` (${rates.source})` : ''}` : ''}. The books, payments and exports stay in their own currency.`;
  return (
    <label className="ccy" title={title}>
      <span className="vh">Show figures in</span>
      <select value={currency ?? ''} onChange={(e) => choose(e.target.value || null)} aria-label="Show figures in">
        <option value="">Own</option>
        <option value="ZAR">R ZAR</option>
        <option value="USD">$ USD</option>
        <option value="EUR">€ EUR</option>
      </select>
    </label>
  );
}
