'use client';

/** The membership revenue simulator. A forecast from the assumptions entered: never actual results. */
import { useMemo, useState } from 'react';
import { formatMoney, MEMBERSHIP_CATEGORY_COPY, simulateRevenue } from '@quintara/domain';
import type { SimInputs } from '@quintara/domain';

type Line = SimInputs['lines'][number];
const flat = Array(12).fill(1) as number[];
const summer = [1.5, 1.4, 1.2, 0.9, 0.7, 0.6, 0.6, 0.7, 0.9, 1.1, 1.3, 1.6];
const START: Line[] = [
  { name: 'Plus, monthly', category: 'plus', priceMinor: 49900, billing: 'month', durationDays: 30, newPerMonth: 40, renewalRate: 0, cancelRate: 6, seasonality: flat, discountPct: 0, creditsMinor: 0, creditRedemption: 0, commissionPct: 0, conciergeCostMinor: 5000 },
  { name: 'Plus, annual', category: 'plus', priceMinor: 499000, billing: 'year', durationDays: 365, newPerMonth: 10, renewalRate: 70, cancelRate: 10, seasonality: flat, discountPct: 0, creditsMinor: 0, creditRedemption: 0, commissionPct: 0, conciergeCostMinor: 5000 },
  { name: 'Passport Nomad', category: 'passport', priceMinor: 195000, billing: 'prepaid', durationDays: 30, newPerMonth: 30, renewalRate: 0, cancelRate: 0, seasonality: summer, discountPct: 5, creditsMinor: 35000, creditRedemption: 70, commissionPct: 10, conciergeCostMinor: 15000 },
  { name: 'Passport Explorer', category: 'passport', priceMinor: 75000, billing: 'prepaid', durationDays: 7, newPerMonth: 60, renewalRate: 0, cancelRate: 0, seasonality: summer, discountPct: 0, creditsMinor: 10000, creditRedemption: 70, commissionPct: 10, conciergeCostMinor: 5000 },
  { name: 'Emerald', category: 'private', priceMinor: 3000000, billing: 'year', durationDays: 365, newPerMonth: 4, renewalRate: 80, cancelRate: 5, seasonality: flat, discountPct: 0, creditsMinor: 0, creditRedemption: 0, commissionPct: 0, conciergeCostMinor: 60000 },
];
const R = (m: number) => formatMoney(m, 'ZAR');

export default function SimulatorPage() {
  const [months, setMonths] = useState(24);
  const [lines, setLines] = useState<Line[]>(START);
  const res = useMemo(() => simulateRevenue({ months, lines }), [months, lines]);
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const max = Math.max(1, ...res.months.map((m) => m.grossMinor));
  return (
    <>
      <div className="ph"><div><p className="kick">Membership</p><h1>Revenue simulator</h1><p className="lede">A forecast from the assumptions below, not actual results. Recurring lines renew and churn; prepaid lines are sold and end. Costs are credits redeemed, partner commissions and concierge servicing.</p></div>
        <label>Months<input type="number" min={1} max={60} value={months} onChange={(e) => setMonths(Number(e.target.value))} /></label>
      </div>
      <div className="stats">
        <div className="stat"><span>Gross (forecast)</span><b>{R(res.grossMinor)}</b><small>over {months} months</small></div>
        <div className="stat"><span>Net (forecast)</span><b>{R(res.netMinor)}</b><small>margin {res.marginPct ?? '—'}%</small></div>
        <div className="stat"><span>ARR at the end (forecast)</span><b>{R(res.arrMinor)}</b><small>MRR × 12</small></div>
      </div>
      <section className="card">
        <div className="card-h"><h3>Gross revenue by month (forecast)</h3></div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 160 }} role="img" aria-label="Forecast gross revenue by month">
          {res.months.map((m) => <div key={m.month} title={`Month ${m.month}: ${R(m.grossMinor)}`} style={{ flex: 1, height: `${(m.grossMinor / max) * 100}%`, background: 'var(--gold)', borderRadius: '4px 4px 0 0', minHeight: 2 }} />)}
        </div>
        <p className="muted small">{Object.entries(res.byCategory).map(([k, v]) => `${MEMBERSHIP_CATEGORY_COPY[k as keyof typeof MEMBERSHIP_CATEGORY_COPY]?.name ?? k}: ${R(v)}`).join(' · ')}</p>
      </section>
      <section className="card">
        <div className="card-h"><h3>Assumptions</h3><button className="btn ghost sm" onClick={() => setLines([...lines, { ...START[0]!, name: 'New line' }])}>Add a line</button></div>
        <table><thead><tr><th>Line</th><th>Price (R)</th><th>Billing</th><th>New / month</th><th>Renew %</th><th>Cancel %</th><th>Discount %</th><th>Credits (R)</th><th>Redeemed %</th><th>Commission %</th><th>Concierge (R)</th><th>Seasonal</th><th /></tr></thead>
          <tbody>{lines.map((l, i) => <tr key={i}>
            <td><input value={l.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
            <td><input inputMode="decimal" value={l.priceMinor / 100} onChange={(e) => set(i, { priceMinor: Math.round(Number(e.target.value) * 100) || 0 })} style={{ width: 90 }} /></td>
            <td><select value={l.billing} onChange={(e) => set(i, { billing: e.target.value as Line['billing'] })}><option value="month">Monthly</option><option value="year">Annual</option><option value="prepaid">Prepaid</option></select></td>
            {(['newPerMonth', 'renewalRate', 'cancelRate', 'discountPct'] as const).map((k) => <td key={k}><input inputMode="decimal" value={l[k]} onChange={(e) => set(i, { [k]: Number(e.target.value) || 0 })} style={{ width: 60 }} /></td>)}
            <td><input inputMode="decimal" value={l.creditsMinor / 100} onChange={(e) => set(i, { creditsMinor: Math.round(Number(e.target.value) * 100) || 0 })} style={{ width: 70 }} /></td>
            {(['creditRedemption', 'commissionPct'] as const).map((k) => <td key={k}><input inputMode="decimal" value={l[k]} onChange={(e) => set(i, { [k]: Number(e.target.value) || 0 })} style={{ width: 60 }} /></td>)}
            <td><input inputMode="decimal" value={l.conciergeCostMinor / 100} onChange={(e) => set(i, { conciergeCostMinor: Math.round(Number(e.target.value) * 100) || 0 })} style={{ width: 70 }} /></td>
            <td><select value={l.seasonality === summer ? 'summer' : 'flat'} onChange={(e) => set(i, { seasonality: e.target.value === 'summer' ? summer : flat })}><option value="flat">Even</option><option value="summer">Cape Town summer</option></select></td>
            <td><button className="btn ghost sm" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button></td>
          </tr>)}</tbody>
        </table>
      </section>
    </>
  );
}
