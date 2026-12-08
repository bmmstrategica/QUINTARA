/**
 * The general ledger: posting journals, and making them from Quintara's own records.
 *
 * Every journal is double-entry and in rand cents (with the original currency kept on each line). The database
 * refuses a journal that does not balance, one dated in a closed period, and any change to one once posted.
 *
 * Automatic journals (syncLedger) are made from genuine records only, once each (source + source_ref is unique):
 *  - A payment received: card money due from the gateway (1100) against revenue, or deferred revenue for what is
 *    still to be delivered (a year's membership, an experience still to come), and VAT output where registered.
 *  - Deferred revenue is recognised month by month over the membership term, and on the day for an experience.
 *  - A refund: back out of deferred revenue while any is left for that payment, otherwise against Refunds (4900).
 *  - QÉRA's model costs, accrued month by month in dollars at the month's exchange rate.
 * Everything else (bank lines, bills, payroll, share issues, manual journals) is posted from the Finance Centre.
 */
import type { Db, Queryable } from '../db.ts';
import { HttpError } from '../errors.ts';

export const DIVISIONS = ['membership', 'experiences', 'boutique', 'qera', 'concierge', 'partnerships', 'corporate'] as const;
export type Division = (typeof DIVISIONS)[number];
export const DIVISION_LABELS: Record<Division, string> = {
  membership: 'Memberships', experiences: 'Experiences', boutique: 'Maison Quintara', qera: 'QÉRA', concierge: 'Concierge', partnerships: 'Partnerships', corporate: 'Corporate',
};
export const ZONE = 'Africa/Johannesburg';

export type JournalSource = 'payment' | 'refund' | 'recognition' | 'qera_cost' | 'bank' | 'invoice' | 'invoice_payment' | 'payroll' | 'equity' | 'manual' | 'reversal' | 'opening' | 'tax';

export interface Account {
  id: string; code: string; name: string; type: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense'; subtype: string;
  division: Division | null; cash_flow: 'cash' | 'operating' | 'investing' | 'financing' | null; is_intercompany: boolean; tax_deductible: boolean; is_active: boolean; is_system: boolean;
}

export interface LineIn {
  account: string; // code
  division?: Division;
  debit?: number;
  credit?: number;
  description?: string | null;
  currency?: string;
  txnMinor?: number | null;
  fxRate?: number | null;
  taxCode?: 'std' | 'zero' | 'exempt' | 'out_of_scope' | null;
  counterparty?: string | null;
}

export interface JournalIn {
  entityId: string;
  date: string; // YYYY-MM-DD
  description: string;
  source: JournalSource;
  sourceRef?: string | null;
  sourceKey?: string | null;
  createdBy?: string | null;
  approvedBy?: string | null;
  reversesId?: string | null;
  status: 'draft' | 'submitted' | 'posted';
  lines: LineIn[];
}

export async function loadAccounts(q: Queryable): Promise<Map<string, Account>> {
  const rows = await q.query<Account & Record<string, unknown>>('SELECT id, code, name, type, subtype, division, cash_flow, is_intercompany, tax_deductible, is_active, is_system FROM fin_accounts ORDER BY code');
  return new Map(rows.map((r) => [r.code, r]));
}

export interface Entity {
  id: string; code: string; name: string; legal_name: string | null; registration_no: string | null; tax_no: string | null; vat_no: string | null;
  vat_registered: boolean; vat_rate_bp: number; cit_rate_bp: number; functional_currency: string; framework: string; year_end_month: number;
}
export async function loadEntities(q: Queryable): Promise<Entity[]> {
  return q.query<Entity & Record<string, unknown>>(`SELECT id, code, name, legal_name, registration_no, tax_no, vat_no, vat_registered, vat_rate_bp, cit_rate_bp, trim(functional_currency) AS functional_currency, framework, year_end_month
    FROM fin_entities WHERE is_active ORDER BY created_at, code`);
}

/** The rand value of one unit of a currency on a day: the latest published rate on or before it. */
export async function fxRate(q: Queryable, currency: string, date: string): Promise<number | null> {
  if (currency.trim() === 'ZAR') return 1;
  const row = (await q.query<{ rate: string }>('SELECT rate::text AS rate FROM fin_fx_rates WHERE currency = $1 AND rate_date <= $2::date ORDER BY rate_date DESC LIMIT 1', [currency.trim(), date]))[0];
  return row ? Number(row.rate) : null;
}

const monthOf = (date: string) => date.slice(0, 7);
export function addMonths(period: string, n: number): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
export function lastDay(period: string): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}
export function today(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Where an automatic journal for `date` can go: that day, or the first day of the next open period if it is closed. */
export async function postingDate(q: Queryable, entityId: string, date: string): Promise<string> {
  const closed = new Set((await q.query<{ period: string }>(`SELECT period FROM fin_periods WHERE entity_id = $1 AND status <> 'open' AND period >= $2`, [entityId, monthOf(date)])).map((r) => r.period));
  let period = monthOf(date);
  if (!closed.has(period)) return date;
  while (closed.has(period)) period = addMonths(period, 1);
  return `${period}-01`;
}

/**
 * Writes a journal and, when asked, posts it. Returns its id, or null when a journal from the same record already
 * exists (automatic journals are made once). The database checks the balance, the period and the chain.
 */
export async function writeJournal(db: Db, input: JournalIn, accounts?: Map<string, Account>): Promise<string | null> {
  const chart = accounts ?? await loadAccounts(db);
  const lines = input.lines.filter((l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0);
  for (const line of lines) {
    const account = chart.get(line.account);
    if (!account) throw new HttpError(400, `There is no account ${line.account}.`);
    if (!account.is_active) throw new HttpError(400, `Account ${line.account} ${account.name} is closed.`);
    if ((line.debit ?? 0) > 0 && (line.credit ?? 0) > 0) throw new HttpError(400, 'A line is a debit or a credit, not both.');
    if (!Number.isSafeInteger(line.debit ?? 0) || !Number.isSafeInteger(line.credit ?? 0)) throw new HttpError(400, 'Amounts are in whole cents.');
  }
  const debits = lines.reduce((s, l) => s + (l.debit ?? 0), 0), credits = lines.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (lines.length < 2 || debits !== credits || debits === 0) throw new HttpError(400, `The journal does not balance: debits ${(debits / 100).toFixed(2)}, credits ${(credits / 100).toFixed(2)}.`);
  return db.tx(async (tx) => {
    const id = (await tx.query<{ id: string }>(
      `INSERT INTO fin_journals (entity_id, date, period, description, source, source_ref, source_key, created_by, submitted_by, approved_by, reverses_id, status)
       VALUES ($1, $2::date, to_char($2::date, 'YYYY-MM'), $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (source, source_ref) WHERE source_ref IS NOT NULL DO NOTHING RETURNING id`,
      [input.entityId, input.date, input.description.slice(0, 500), input.source, input.sourceRef ?? null, input.sourceKey ?? null, input.createdBy ?? null,
        input.status === 'submitted' ? input.createdBy ?? null : null, input.status === 'posted' ? input.approvedBy ?? null : null, input.reversesId ?? null,
        input.status === 'posted' ? 'draft' : input.status]))[0]?.id;
    if (!id) return null;
    let n = 0;
    for (const line of lines) {
      const account = chart.get(line.account)!;
      await tx.query(`INSERT INTO fin_lines (journal_id, line_no, account_id, division, description, debit_minor, credit_minor, currency, txn_minor, fx_rate, tax_code, counterparty)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [id, ++n, account.id, line.division ?? account.division ?? 'corporate', line.description ?? null, line.debit ?? 0, line.credit ?? 0, (line.currency ?? 'ZAR').trim(),
          line.txnMinor ?? null, line.fxRate ?? null, line.taxCode ?? null, line.counterparty ?? null]);
    }
    if (input.status === 'posted') await tx.query(`UPDATE fin_journals SET status = 'posted' WHERE id = $1`, [id]);
    return id;
  });
}

/* ---------- Automatic journals from Quintara's records ---------- */

/** Revenue (or deferral) for a payment's purpose. */
const PURPOSE: Record<string, { revenue: string; deferred: string | null; division: Division; label: string }> = {
  membership: { revenue: '4000', deferred: '2300', division: 'membership', label: 'Membership fee' },
  membership_renewal: { revenue: '4000', deferred: '2300', division: 'membership', label: 'Membership renewal' },
  membership_pass: { revenue: '4000', deferred: '2300', division: 'membership', label: 'Membership (Passport or Residency)' },
  membership_subscription: { revenue: '4000', deferred: '2300', division: 'membership', label: 'Quintara Plus subscription' },
  experience: { revenue: '4100', deferred: '2310', division: 'experiences', label: 'Experience' },
  deposit: { revenue: '4100', deferred: '2310', division: 'experiences', label: 'Experience deposit' },
  boutique: { revenue: '4200', deferred: null, division: 'boutique', label: 'Maison Quintara order' },
  concierge: { revenue: '4400', deferred: null, division: 'concierge', label: 'Concierge' },
  partner_service: { revenue: '4500', deferred: null, division: 'partnerships', label: 'Partner service' },
};
export const PURPOSE_DIVISION = (purpose: string): Division => PURPOSE[purpose]?.division ?? 'corporate';

const vatOf = (gross: number, entity: Entity) => entity.vat_registered && entity.vat_rate_bp > 0 ? Math.round(gross * entity.vat_rate_bp / (10000 + entity.vat_rate_bp)) : 0;

export interface SyncResult { posted: number; held: { ref: string; reason: string }[] }

interface PaymentRow {
  id: string; purpose: string; amount_minor: string; refunded_minor: string; currency: string; market_id: string; day: string; refund_day: string;
  event_day: string | null; billing_period: string | null; payer: string | null; pass_days?: number | null;
}

/** Brings the ledger up to date with Quintara's records. Safe to run at any time, as often as wanted. */
export async function syncLedger(db: Db, now: Date = new Date()): Promise<SyncResult> {
  const result: SyncResult = { posted: 0, held: [] };
  const accounts = await loadAccounts(db);
  const entities = await loadEntities(db);
  if (!entities.length) return result;
  const fallback = entities[0]!;
  const byMarket = new Map((await db.query<{ market_id: string; entity_id: string }>('SELECT market_id, entity_id FROM fin_entity_markets')).map((r) => [r.market_id, r.entity_id]));
  const entityOf = (marketId: string) => entities.find((e) => e.id === byMarket.get(marketId)) ?? fallback;
  const day = today(now), thisMonth = monthOf(day);
  const post = async (j: JournalIn) => { if (await writeJournal(db, j, accounts)) result.posted++; };

  const payments = await db.query<PaymentRow & Record<string, unknown>>(`
    SELECT p.id, p.purpose, p.amount_minor::text, p.refunded_minor::text, trim(p.currency_code) AS currency, p.market_id,
           to_char((p.paid_at AT TIME ZONE '${ZONE}')::date, 'YYYY-MM-DD') AS day,
           to_char((GREATEST(p.updated_at, p.paid_at) AT TIME ZONE '${ZONE}')::date, 'YYYY-MM-DD') AS refund_day,
           to_char((x.starts_at AT TIME ZONE '${ZONE}')::date, 'YYYY-MM-DD') AS event_day,
           COALESCE(ot.billing_period, mt.billing_period) AS billing_period, ms.duration_days AS pass_days,
           u.email AS payer
      FROM payments p
      LEFT JOIN users u ON u.id = p.user_id
      LEFT JOIN experience_bookings b ON b.id = p.booking_id
      LEFT JOIN experiences x ON x.id = b.experience_id
      LEFT JOIN membership_applications a ON a.id = p.application_id
      LEFT JOIN membership_tiers ot ON ot.id = a.offered_tier_id
      LEFT JOIN members m ON m.user_id = p.user_id
      LEFT JOIN membership_tiers mt ON mt.id = COALESCE(m.renewal_tier_id, m.tier_id)
      LEFT JOIN (SELECT x.id, round(extract(epoch FROM x.ends_at - x.starts_at) / 86400)::int AS duration_days FROM memberships x) ms ON ms.id = p.membership_id
     WHERE p.status IN ('paid', 'refunded') AND p.paid_at IS NOT NULL AND p.amount_minor > 0
     ORDER BY p.paid_at, p.id`);
  if (payments.length) {
    const done = new Set((await db.query<{ source_ref: string }>(`SELECT source_ref FROM fin_journals WHERE source IN ('payment', 'recognition') AND source_ref IS NOT NULL`)).map((r) => r.source_ref));
    // Per payment: what has been refunded through the ledger (in the payment's currency) and what is still deferred.
    const refunded = new Map((await db.query<{ k: string; n: string }>(`SELECT j.source_key AS k, sum(l.txn_minor)::text AS n FROM fin_journals j JOIN fin_lines l ON l.journal_id = j.id JOIN fin_accounts a ON a.id = l.account_id
      WHERE j.source = 'refund' AND a.code = '1100' GROUP BY j.source_key`)).map((r) => [r.k, Number(r.n)]));
    const deferredRows = await db.query<{ k: string; n: string }>(`SELECT j.source_key AS k, sum(l.credit_minor - l.debit_minor)::text AS n FROM fin_journals j JOIN fin_lines l ON l.journal_id = j.id JOIN fin_accounts a ON a.id = l.account_id
      WHERE j.source_key IS NOT NULL AND a.subtype = 'deferred_revenue' AND j.status = 'posted' GROUP BY j.source_key`);
    const deferred = new Map(deferredRows.map((r) => [r.k, Number(r.n)]));

    for (const p of payments) {
      const entity = entityOf(p.market_id);
      const map = PURPOSE[p.purpose] ?? { revenue: '4950', deferred: null, division: 'corporate' as Division, label: p.purpose };
      const gross = Number(p.amount_minor);
      const rate = await fxRate(db, p.currency, p.day);
      if (rate === null) { result.held.push({ ref: p.id, reason: `No ${p.currency} exchange rate on or before ${p.day}.` }); continue; }
      const zar = (minor: number) => Math.round(minor * rate);
      const fx = p.currency === 'ZAR' ? {} : { currency: p.currency, fxRate: rate };
      // What is delivered over time is deferred; an experience already past on the day it was paid is not.
      // A prepaid membership (Passport, Residency, Plus) is earned over the months it runs, in whole months.
      const passDays = p.purpose === 'membership_pass' || p.purpose === 'membership_subscription' ? Number(p.pass_days ?? 0) : 0;
      const months = passDays ? Math.max(1, Math.round(passDays / 30)) : map.deferred === '2300' ? (p.billing_period === 'year' ? 12 : p.billing_period === 'month' ? 1 : 0) : 0;
      const isExperience = map.deferred === '2310' && !!p.event_day;
      const defers = (months > 1) || (isExperience && p.event_day! > p.day) || (p.purpose === 'deposit' && !p.event_day);
      const deferAccount = p.purpose === 'deposit' && !p.event_day ? '2400' : map.deferred;
      const tax = entity.vat_registered ? 'std' as const : null;

      if (!done.has(p.id)) {
        const vat = vatOf(gross, entity);
        const net = gross - vat;
        await post({
          entityId: entity.id, date: await postingDate(db, entity.id, p.day), description: `${map.label} received${p.payer ? ` from ${p.payer}` : ''}`,
          source: 'payment', sourceRef: p.id, sourceKey: p.id, status: 'posted',
          lines: [
            { account: '1100', debit: zar(gross), txnMinor: gross, ...fx, counterparty: p.payer, description: 'Card payment due from the gateway' },
            { account: defers ? deferAccount! : map.revenue, division: map.division, credit: zar(net), txnMinor: net, ...fx, taxCode: tax, counterparty: p.payer },
            ...(vat ? [{ account: '2200', credit: zar(gross) - zar(net), txnMinor: vat, ...fx, description: 'VAT output' }] : []),
          ],
        });
        if (defers && deferAccount !== '2400') deferred.set(p.id, (deferred.get(p.id) ?? 0) + zar(net));
      }

      const refundDue = Number(p.refunded_minor) - (refunded.get(p.id) ?? 0);
      // Recognition before a pending refund happens first, so the refund comes out of what was still deferred then.
      const recognise = async (upTo: string) => {
        if (!defers || deferAccount === '2400') return;
        if (isExperience) {
          const ref = `${p.id}:rec:event`;
          if (p.event_day! <= upTo && p.event_day! <= day && !done.has(ref)) {
            const left = deferred.get(p.id) ?? 0;
            if (left > 0) await post({ entityId: entity.id, date: await postingDate(db, entity.id, p.event_day!), description: `${map.label} delivered: revenue recognised`, source: 'recognition', sourceRef: ref, sourceKey: p.id, status: 'posted',
              lines: [{ account: deferAccount!, division: map.division, debit: left }, { account: map.revenue, division: map.division, credit: left, taxCode: tax }] });
            deferred.set(p.id, 0); done.add(ref);
          }
          return;
        }
        const first = monthOf(p.day);
        for (let i = 0; i < months; i++) {
          const period = addMonths(first, i);
          if (period > thisMonth || period > monthOf(upTo)) break;
          const ref = `${p.id}:rec:${period}`;
          if (done.has(ref)) continue;
          const left = deferred.get(p.id) ?? 0;
          const amount = i === months - 1 ? left : Math.round(left / (months - i));
          if (amount > 0) {
            const date = i === 0 ? p.day : `${period}-01`;
            await post({ entityId: entity.id, date: await postingDate(db, entity.id, date), description: `${map.label}: month ${i + 1} of ${months} recognised`, source: 'recognition', sourceRef: ref, sourceKey: p.id, status: 'posted',
              lines: [{ account: deferAccount!, division: map.division, debit: amount }, { account: map.revenue, division: map.division, credit: amount, taxCode: tax }] });
            deferred.set(p.id, left - amount);
          }
          done.add(ref);
        }
      };

      if (refundDue > 0) {
        await recognise(addMonths(monthOf(p.refund_day), -1) + '-28');
        const vat = vatOf(refundDue, entity);
        const net = refundDue - vat;
        const fromDeferred = defers && deferAccount ? Math.min(zar(net), Math.max(0, deferred.get(p.id) ?? 0)) : 0;
        const toContra = zar(net) - fromDeferred;
        await post({
          entityId: entity.id, date: await postingDate(db, entity.id, p.refund_day), description: `${map.label} refunded${p.payer ? ` to ${p.payer}` : ''}`,
          source: 'refund', sourceRef: `${p.id}:refund:${p.refunded_minor}`, sourceKey: p.id, status: 'posted',
          lines: [
            ...(fromDeferred ? [{ account: deferAccount!, division: map.division, debit: fromDeferred, taxCode: tax }] : []),
            ...(toContra ? [{ account: '4900', division: map.division, debit: toContra, taxCode: tax, description: `${map.label} refunded` }] : []),
            ...(vat ? [{ account: '2200', debit: zar(refundDue) - zar(net), txnMinor: vat, ...fx, description: 'VAT output reversed' }] : []),
            { account: '1100', credit: zar(refundDue), txnMinor: refundDue, ...fx, counterparty: p.payer, description: 'Refund through the gateway' },
          ],
        });
        if (fromDeferred) deferred.set(p.id, (deferred.get(p.id) ?? 0) - fromDeferred);
      }
      await recognise(day);
    }
  }

  // QÉRA's model costs (hundredths of a US cent per call), accrued month by month in dollars.
  const qera = await db.query<{ period: string; micro: string }>(`SELECT to_char(created_at AT TIME ZONE '${ZONE}', 'YYYY-MM') AS period, sum(cost_micro)::text AS micro FROM qera_model_calls GROUP BY 1 ORDER BY 1`);
  if (qera.length) {
    const accrued = new Map((await db.query<{ k: string; n: string }>(`SELECT j.source_key AS k, sum(l.txn_minor)::text AS n FROM fin_journals j JOIN fin_lines l ON l.journal_id = j.id JOIN fin_accounts a ON a.id = l.account_id
      WHERE j.source = 'qera_cost' AND a.code = '6300' GROUP BY j.source_key`)).map((r) => [r.k, Number(r.n)]));
    for (const row of qera) {
      const cents = Math.round(Number(row.micro) / 100);
      const due = cents - (accrued.get(`qera:${row.period}`) ?? 0);
      if (due <= 0) continue;
      const date = row.period === thisMonth ? day : lastDay(row.period);
      const rate = await fxRate(db, 'USD', date);
      if (rate === null) { result.held.push({ ref: `qera:${row.period}`, reason: `QÉRA model costs for ${row.period} (US$${(due / 100).toFixed(2)}) wait for a USD exchange rate on or before ${date}.` }); continue; }
      const zar = Math.round(due * rate);
      if (zar <= 0) continue;
      await post({ entityId: fallback.id, date: await postingDate(db, fallback.id, date), description: `QÉRA model usage, ${row.period}`, source: 'qera_cost', sourceRef: `qera:${row.period}:${cents}`, sourceKey: `qera:${row.period}`, status: 'posted',
        lines: [
          { account: '6300', division: 'qera', debit: zar, currency: 'USD', txnMinor: due, fxRate: rate, description: 'Language model providers' },
          { account: '2100', credit: zar, currency: 'USD', txnMinor: due, fxRate: rate, description: 'Due to model providers' },
        ] });
    }
  }
  return result;
}

const synced = new WeakMap<Db, { at: number; running: Promise<SyncResult> | null; last: SyncResult | null }>();
/** What the last bring-up-to-date could not post yet (a missing exchange rate, say). */
export const lastHeld = (db: Db) => synced.get(db)?.last?.held ?? [];
/** Before figures are read: brings the ledger up to date, at most every 30 seconds per database connection. */
export async function ensureSynced(db: Db, force = false): Promise<SyncResult | null> {
  const state = synced.get(db) ?? { at: 0, running: null, last: null };
  synced.set(db, state);
  if (state.running) return state.running;
  if (!force && Date.now() - state.at < 30_000) return null;
  state.running = syncLedger(db).then((r) => { state.last = r; return r; }).finally(() => { state.at = Date.now(); state.running = null; });
  return state.running;
}
