/**
 * The platform's currencies: rand, US dollar and euro.
 *
 * Reference rates live in the Finance Centre's rate table (fin_fx_rates: rand per unit, by date), so the ledger, the
 * apps and QÉRA use the same figures. Each day the European Central Bank's euro reference rates are read (they include
 * USD and ZAR) unless a rate was already entered for that day; staff can always enter their own. A person's chosen
 * display currency is kept on their account; prices are still charged in their own currency.
 */
import { PLATFORM_CURRENCIES } from '@quintara/domain';
import type { CurrencyRates } from '@quintara/domain';
import { z } from 'zod';
import { audit } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Queryable } from './db.ts';
import { unauthenticated, validation } from './errors.ts';

export async function currentRates(db: Queryable): Promise<CurrencyRates> {
  const rows = await db.query<{ currency: string; rate: string; d: string; source: string | null }>(`SELECT DISTINCT ON (currency) trim(currency) AS currency, rate::text AS rate, to_char(rate_date, 'YYYY-MM-DD') AS d, source
    FROM fin_fx_rates WHERE trim(currency) IN ('USD', 'EUR') ORDER BY currency, rate_date DESC`);
  const zarPer: Record<string, number> = {};
  let asOf: string | null = null, source: string | null = null;
  for (const r of rows) { zarPer[r.currency] = Number(r.rate); if (!asOf || r.d > asOf) { asOf = r.d; source = r.source; } }
  // The visitor reference rates set in the QÉRA console fill any gap.
  for (const r of await db.query<{ currency: string; rate: string; d: string }>(`SELECT trim(currency) AS currency, zar_per_unit::text AS rate, to_char(as_of, 'YYYY-MM-DD') AS d FROM qera_fx_rates WHERE trim(currency) IN ('USD', 'EUR')`).catch(() => [])) {
    if (!zarPer[r.currency]) { zarPer[r.currency] = Number(r.rate); asOf ??= r.d; source ??= 'Quintara reference rate'; }
  }
  return { zarPer, asOf, source };
}

export async function currencies(db: Queryable, ctx: RequestContext) {
  const preferred = ctx.userId ? (await db.query<{ c: string | null }>('SELECT trim(display_currency) AS c FROM users WHERE id = $1', [ctx.userId]))[0]?.c ?? null : null;
  return { currencies: PLATFORM_CURRENCIES, rates: await currentRates(db), preferred };
}

export async function setMyCurrency(db: Queryable, ctx: RequestContext, body: unknown) {
  if (!ctx.userId) throw unauthenticated();
  const b = z.object({ currency: z.enum(PLATFORM_CURRENCIES).nullable() }).safeParse(body ?? {});
  if (!b.success) throw validation(b.error.issues);
  await db.query('UPDATE users SET display_currency = $2 WHERE id = $1', [ctx.userId, b.data.currency]);
  return { ok: true };
}

type Fetch = (url: string) => Promise<{ status: number; text(): Promise<string> }>;
const ECB = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

/** Reads the ECB's daily euro reference rates and stores rand per dollar and per euro. Returns the rates stored. */
export async function refreshEcbRates(db: Queryable, fetcher: Fetch = (u) => fetch(u), by: string | null = null): Promise<{ date: string; USD: number; EUR: number } | null> {
  const res = await fetcher(ECB);
  if (res.status !== 200) return null;
  const xml = await res.text();
  const date = xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
  const rate = (c: string) => Number(xml.match(new RegExp(`currency=['"]${c}['"]\\s+rate=['"]([\\d.]+)['"]`))?.[1]);
  const zarPerEur = rate('ZAR'), usdPerEur = rate('USD');
  if (!date || !(zarPerEur > 0) || !(usdPerEur > 0)) return null;
  const out = { date, EUR: Math.round(zarPerEur * 1e6) / 1e6, USD: Math.round((zarPerEur / usdPerEur) * 1e6) / 1e6 };
  for (const c of ['USD', 'EUR'] as const) {
    // A rate staff entered for the day is kept; the ECB fills the day otherwise.
    await db.query(`INSERT INTO fin_fx_rates (currency, rate_date, rate, source, created_by) VALUES ($1, $2, $3, 'ECB euro reference rate', $4) ON CONFLICT (currency, rate_date) DO NOTHING`, [c, date, out[c], by]);
    await db.query(`INSERT INTO qera_fx_rates (currency, zar_per_unit, as_of) VALUES ($1, $2, $3) ON CONFLICT (currency) DO UPDATE SET zar_per_unit = EXCLUDED.zar_per_unit, as_of = EXCLUDED.as_of, updated_at = now() WHERE qera_fx_rates.as_of <= EXCLUDED.as_of`, [c, out[c], date]).catch(() => {});
  }
  if (by) await audit(db, by, 'finance.rates.ecb', 'fin_fx_rate', null, out);
  return out;
}

let lastEcb = 0;
/** Once every six hours from the housekeeping loop (the ECB publishes around 16:00 CET on working days). */
export async function dueEcbRates(db: Queryable) {
  if (Date.now() - lastEcb < 6 * 3_600_000) return null;
  lastEcb = Date.now();
  return refreshEcbRates(db);
}
