'use client';

import { useCurrency } from '@quintara/app-core';
import { CURRENCY_INFO } from '@quintara/domain';
import type { PlatformCurrency } from '@quintara/domain';

/**
 * Rand, dollar or euro: the currency prices are shown in. Converted prices are approximate and marked "≈"; what is
 * charged stays in each price's own currency. "Own" shows every price as it was set.
 */
export function CurrencyPicker({ className = '' }: { className?: string }) {
  const { currency, currencies, choose, rates } = useCurrency();
  const title = rates?.asOf ? `Reference rates ${rates.asOf}${rates.source ? ` · ${rates.source}` : ''}. Prices are charged in their own currency.` : 'Prices are charged in their own currency.';
  return (
    <label className={`currency-pick ${className}`} title={title}>
      <span className="vh">Show prices in</span>
      <select value={currency ?? ''} onChange={(e) => choose(e.target.value || null)} aria-label="Show prices in">
        <option value="">Own</option>
        {currencies.map((c) => <option key={c} value={c}>{CURRENCY_INFO[c as PlatformCurrency]?.symbol ?? ''} {c}</option>)}
      </select>
    </label>
  );
}
