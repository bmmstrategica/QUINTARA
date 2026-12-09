/**
 * The membership ecosystem (packages/domain/src/membership-ecosystem.ts): the catalogue, the entitlement engine,
 * quotes and purchases of Passport and Plus, the lifecycle (activation, reminders, renewals, expiry back to Access),
 * lifestyle credits and digital credentials.
 *
 * Private membership keeps the club's own application, approval and payment process (applications.ts, membership.ts);
 * here Private tiers are catalogue entries linked to the club tiers. Paying never admits anyone to Private or Private
 * Residency without an approval.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  CATEGORY_QERA_PLAN, CATEGORY_RANK, CREDIT_TERMS, discoverySchema, ENTITLEMENT_LABEL, groupPrice, MEMBERSHIP_CATEGORY_COPY, PRIVATE_TERM_MONTHS, PRIVATE_TIER_NAME, membershipProductInputSchema,
  PROPOSED_PRODUCTS, quoteInputSchema, recommendMembership,
} from '@quintara/domain';
import type {
  CredentialCheck, CreditEntry, Entitlement, EntitlementKey, EntitlementMap, EntitlementRule, EntitlementSet, GroupHolder, HeldMembership, HeldStatus, MembershipCard,
  MembershipCategory, MembershipProduct, Quote, Wallet,
} from '@quintara/domain';
import { audit, requireStaff } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable, Row } from './db.ts';
import { conflict, forbidden, HttpError, notFound, unauthenticated, validation } from './errors.ts';
import { markPaymentFailed } from './payments.ts';
import type { PaymentProvider, PreparedPayment, Settlement } from './payments.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 86_400_000;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const dateOnly = (v: unknown) => (v ? new Date(v as string).toISOString().slice(0, 10) : null);
const ACTIVE: HeldStatus[] = ['active', 'complimentary', 'expiring'];
const APPROVERS = ['admin', 'ceo', 'executive_admin'];
export const isApprover = (ctx: RequestContext) => ctx.staffRoles.some((r) => APPROVERS.includes(r));
const staffOnly = (ctx: RequestContext) => requireStaff(ctx, 'admin.members.manage');
const notifyUser = (db: Queryable, userId: string, title: string) => db.query(`INSERT INTO notifications (user_id, category, title) VALUES ($1, 'membership_update', $2)`, [userId, title.slice(0, 300)]);
const event = (db: Queryable, membershipId: string, kind: string, note: string, actor: string | null = null) => db.query('INSERT INTO membership_events (membership_id, kind, note, actor_id) VALUES ($1, $2, $3, $4)', [membershipId, kind, note.slice(0, 500), actor]);
const credentialNo = (prefix: string) => `${prefix}-${randomBytes(4).toString('hex').toUpperCase()}`;
const money = (minor: number, currency: string) => `${currency === 'ZAR' ? 'R' : currency} ${(minor / 100).toLocaleString('en-ZA', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Is a release (sales channel) on for this person? */
async function released(db: Queryable, ctx: RequestContext, key: string): Promise<boolean> {
  const f = (await db.query('SELECT enabled, audience FROM qera_features WHERE key = $1', [key]))[0];
  if (!f?.enabled) return false;
  if (f.audience === 'everyone') return true;
  if (f.audience === 'members') return Boolean(ctx.session) || ctx.staffRoles.length > 0;
  return ctx.staffRoles.length > 0;
}

/* ---------- The catalogue ---------- */

/** Makes sure every market has the proposed catalogue, as drafts, and the Private tiers as inactive club tiers. */
export async function ensureCatalogue(db: Queryable): Promise<void> {
  const markets = await db.query<{ id: string; currency_code: string }>('SELECT id, currency_code FROM markets');
  for (const m of markets) {
    const currency = m.currency_code.trim();
    for (const p of PROPOSED_PRODUCTS) {
      let tierId: string | null = null;
      if (p.category === 'private' && p.tier) {
        // The club tier the approval process offers. Inactive until management activates the product.
        // A fixed term (3, 6 or 12 months), paid once after approval; the term sets the membership's end date.
        tierId = (await db.query<{ id: string }>(`INSERT INTO membership_tiers (market_id, name, price_minor, currency_code, billing_period, term_months, is_active, description, benefits)
          VALUES ($1, $2, $3, $4, 'once', $5, false, $6, $7) ON CONFLICT (market_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [m.id, PRIVATE_TIER_NAME[p.tier], currency === 'ZAR' ? p.priceMinor ?? 0 : 0, currency, PRIVATE_TERM_MONTHS[p.tier], p.description, p.benefits]))[0]?.id ?? null;
      }
      await db.query(`INSERT INTO membership_products (market_id, key, category, tier, name, line, description, billing, duration_days, price_minor, currency_code, credits_minor, credit_days, admission, group_rules, benefits, entitlements, status, position, tier_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17::jsonb, $18, $19, $20) ON CONFLICT (market_id, key) DO NOTHING`,
      [m.id, p.key, p.category, p.tier, p.name, p.line, p.description, p.billing, p.durationDays, currency === 'ZAR' || p.billing === 'free' ? p.priceMinor : null, currency,
        currency === 'ZAR' ? p.creditsMinor : 0, p.creditDays, p.admission, p.group ? JSON.stringify(p.group) : null, p.benefits, JSON.stringify(p.entitlements),
        // Quintara Access is complimentary and is what everyone already has: it is active from the start.
        p.key === 'access' ? 'active' : 'draft', p.position, tierId]);
    }
  }
}

const toProduct = (r: Row): MembershipProduct => ({
  id: r.id as string, marketId: r.market_id as string, key: r.key as string, category: r.category as MembershipCategory, tier: (r.tier as MembershipProduct['tier']) ?? null,
  name: r.name as string, line: r.line as string, description: r.description as string, billing: r.billing as MembershipProduct['billing'], durationDays: r.duration_days === null ? null : Number(r.duration_days),
  priceMinor: r.price_minor === null ? null : Number(r.price_minor), currency: String(r.currency_code).trim(), creditsMinor: Number(r.credits_minor), creditDays: Number(r.credit_days),
  admission: r.admission as MembershipProduct['admission'], group: (r.group_rules as MembershipProduct['group']) ?? null, benefits: (r.benefits as string[]) ?? [], entitlements: (r.entitlements as EntitlementMap) ?? {},
  status: r.status as MembershipProduct['status'], position: Number(r.position), version: Number(r.version), effectiveFrom: iso(r.effective_from), approvedAt: iso(r.approved_at),
  approvedBy: (r.approver_name as string | null) ?? null, updatedAt: iso(r.updated_at)!, tierId: (r.tier_id as string | null) ?? null,
});
const PRODUCT_SQL = `SELECT p.*, s.full_name AS approver_name FROM membership_products p LEFT JOIN staff_accounts s ON s.user_id = p.approved_by`;

async function productById(db: Queryable, id: string): Promise<MembershipProduct> {
  const r = UUID.test(id) ? (await db.query(`${PRODUCT_SQL} WHERE p.id = $1`, [id]))[0] : undefined;
  if (!r) throw notFound('There is no such membership.');
  return toProduct(r);
}

/**
 * The catalogue as people see it: the categories, and the packages that are on sale (with prices). Products that are
 * not yet approved and active are never shown with a price. Staff see everything.
 */
export async function catalogue(db: Queryable, ctx: RequestContext): Promise<{ live: boolean; sales: Record<string, boolean>; categories: { key: MembershipCategory; name: string; line: string; audience: string }[]; products: MembershipProduct[] }> {
  const staff = ctx.staffRoles.length > 0;
  const live = await released(db, ctx, 'membership_catalogue');
  const rows = await db.query(`${PRODUCT_SQL} WHERE p.market_id = $1 ${staff ? '' : `AND p.status = 'active' AND (p.effective_from IS NULL OR p.effective_from <= now())`} ORDER BY p.position`, [ctx.marketId]);
  const sales = { plus: await released(db, ctx, 'plus_sales'), passport: await released(db, ctx, 'passport_sales'), private_residency: await released(db, ctx, 'residency_sales') };
  return {
    live, sales,
    categories: (Object.keys(MEMBERSHIP_CATEGORY_COPY) as MembershipCategory[]).map((k) => ({ key: k, ...MEMBERSHIP_CATEGORY_COPY[k] })),
    products: live || staff ? rows.map(toProduct) : rows.map(toProduct).filter((p) => p.category === 'access'),
  };
}

export async function listProductsForStaff(db: Queryable, ctx: RequestContext): Promise<{ products: MembershipProduct[]; canApprove: boolean }> {
  staffOnly(ctx);
  return { products: (await db.query(`${PRODUCT_SQL} WHERE p.market_id = $1 ORDER BY p.position`, [ctx.marketId])).map(toProduct), canApprove: isApprover(ctx) };
}

/** Every change is kept as a version. A change by someone who cannot approve sends the product back to draft. */
export async function updateProduct(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<MembershipProduct> {
  const staffId = staffOnly(ctx);
  const parsed = membershipProductInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const p = parsed.data;
  const before = await productById(db, id);
  if (before.category === 'access' && p.billing !== 'free') throw validation([{ path: ['billing'], message: 'Quintara Access is complimentary.' }]);
  if (before.category === 'private' && p.admission === 'open') throw validation([{ path: ['admission'], message: 'Private membership is by application or invitation.' }]);
  if (before.category === 'private_residency' && p.admission === 'open') throw validation([{ path: ['admission'], message: 'Private Residency needs approval.' }]);
  const keepStatus = isApprover(ctx) || before.status === 'draft' || before.status === 'retired';
  const row = await db.tx(async (tx) => {
    await tx.query(`INSERT INTO membership_product_versions (product_id, version, snapshot, status, note, effective_from, changed_by) VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)`,
      [id, before.version, JSON.stringify(before), before.status, p.note, before.effectiveFrom, staffId]);
    const r = (await tx.query(`UPDATE membership_products SET name = $2, line = $3, description = $4, billing = $5, duration_days = $6, price_minor = $7, credits_minor = $8, credit_days = $9, admission = $10,
        group_rules = $11::jsonb, benefits = $12, entitlements = $13::jsonb, effective_from = $14, version = version + 1, updated_by = $15, updated_at = now(),
        status = CASE WHEN $16::boolean THEN status ELSE 'draft' END, approved_at = CASE WHEN $16::boolean THEN approved_at ELSE NULL END, approved_by = CASE WHEN $16::boolean THEN approved_by ELSE NULL END
      WHERE id = $1 RETURNING id`, [id, p.name, p.line, p.description, p.billing, p.durationDays, p.priceMinor, p.creditsMinor, p.creditDays, p.admission, p.group ? JSON.stringify(p.group) : null, p.benefits, JSON.stringify(p.entitlements), p.effectiveFrom, staffId, keepStatus]))[0];
    // The club tier follows: price, words and, for a fixed term, its length in months (which sets the end date on approval).
    if (before.tierId && p.priceMinor !== null) await tx.query(`UPDATE membership_tiers SET price_minor = $2, description = $3, benefits = $4,
      term_months = CASE WHEN $5::text = 'prepaid' AND $6::int IS NOT NULL THEN greatest(1, round($6::int / 30.4)::int) ELSE term_months END,
      billing_period = CASE WHEN $5::text = 'prepaid' AND $6::int IS NOT NULL THEN 'once' ELSE billing_period END WHERE id = $1`, [before.tierId, p.priceMinor, p.description, p.benefits, p.billing, p.durationDays]);
    await audit(tx, staffId, 'membership.product_updated', 'membership_product', id, { version: before.version + 1, priceMinor: p.priceMinor, from: before.priceMinor, note: p.note });
    return r;
  });
  if (!row) throw notFound('There is no such membership.');
  return productById(db, id);
}

/** Approve, put on sale, take off sale or retire. Management only; a product needs a price before it can be sold. */
export async function setProductStatus(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<MembershipProduct> {
  const staffId = staffOnly(ctx);
  if (!isApprover(ctx)) throw forbidden('Only management approves commercial terms.');
  const to = (body as { status?: string } | null)?.status;
  if (!['draft', 'approved', 'active', 'retired'].includes(to ?? '')) throw validation([{ path: ['status'], message: 'Draft, approved, active or retired' }]);
  const p = await productById(db, id);
  if ((to === 'active' || to === 'approved') && p.billing !== 'free' && p.priceMinor === null && p.category !== 'corporate') throw validation([{ path: ['priceMinor'], message: 'Set a price first.' }]);
  await db.tx(async (tx) => {
    await tx.query(`UPDATE membership_products SET status = $2, approved_by = CASE WHEN $2 IN ('approved', 'active') THEN coalesce(approved_by, $3::uuid) ELSE approved_by END,
      approved_at = CASE WHEN $2 IN ('approved', 'active') THEN coalesce(approved_at, now()) WHEN $2 = 'draft' THEN NULL ELSE approved_at END, updated_at = now() WHERE id = $1`, [id, to, staffId]);
    // A Private tier becomes offerable through the club's approval process only while its product is active.
    if (p.tierId) await tx.query('UPDATE membership_tiers SET is_active = $2 WHERE id = $1', [p.tierId, to === 'active']);
    await tx.query(`INSERT INTO membership_product_versions (product_id, version, snapshot, status, note, changed_by) VALUES ($1, $2, $3::jsonb, $4, $5, $6)`,
      [id, p.version, JSON.stringify(p), to, `Status: ${to}`, staffId]);
    await audit(tx, staffId, `membership.product_${to}`, 'membership_product', id, { priceMinor: p.priceMinor, version: p.version });
  });
  return productById(db, id);
}

export async function productVersions(db: Queryable, ctx: RequestContext, id: string) {
  staffOnly(ctx);
  if (!UUID.test(id)) throw notFound('There is no such membership.');
  return (await db.query(`SELECT v.version, v.status, v.note, v.effective_from, v.changed_at, v.snapshot->>'priceMinor' AS price, s.full_name FROM membership_product_versions v LEFT JOIN staff_accounts s ON s.user_id = v.changed_by WHERE v.product_id = $1 ORDER BY v.changed_at DESC`, [id]))
    .map((r) => ({ version: Number(r.version), status: r.status as string, note: r.note as string, effectiveFrom: iso(r.effective_from), changedAt: iso(r.changed_at)!, priceMinor: r.price === null ? null : Number(r.price), by: (r.full_name as string) ?? '' }));
}

/* ---------- Memberships held ---------- */

const HELD_SQL = `SELECT m.*, p.key AS product_key, p.name AS product_name, p.category, p.tier FROM memberships m JOIN membership_products p ON p.id = m.product_id`;
async function toHeld(db: Queryable, r: Row): Promise<HeldMembership> {
  const holders = await db.query('SELECT * FROM membership_holders WHERE membership_id = $1 ORDER BY created_at', [r.id]);
  return {
    id: r.id as string, productId: r.product_id as string, productKey: r.product_key as string, productName: r.product_name as string, category: r.category as MembershipCategory, tier: (r.tier as HeldMembership['tier']) ?? null,
    status: r.status as HeldStatus, startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), autoRenew: Boolean(r.auto_renew), group: r.group_kind as HeldMembership['group'],
    holders: holders.map((h) => ({ id: h.id as string, email: h.email as string, name: h.name as string, role: h.role as GroupHolder['role'], birthYear: h.birth_year === null ? null : Number(h.birth_year), claimed: Boolean(h.user_id), consent: Boolean(h.consent) })),
    paidMinor: Number(r.price_minor) - Number(r.discount_minor) - Number(r.carried_minor), currency: String(r.currency_code).trim(), credentialNo: r.credential_no as string, source: r.source as HeldMembership['source'],
    destination: r.destination as string, arrivalDate: dateOnly(r.arrival_date), departureDate: dateOnly(r.departure_date), createdAt: iso(r.created_at)!, extendsId: (r.extends_id as string | null) ?? null,
  };
}

/** Memberships a person holds: their own, and those they were added to (couple, family, corporate seat) by email. */
async function heldBy(db: Queryable, userId: string, all = false): Promise<Row[]> {
  return db.query(`${HELD_SQL} WHERE (m.user_id = $1 OR m.id IN (SELECT h.membership_id FROM membership_holders h JOIN users u ON lower(u.email) = lower(h.email) WHERE u.id = $1))
    ${all ? '' : `AND m.status IN ('active', 'complimentary', 'expiring', 'scheduled', 'awaiting_payment', 'approved')`} ORDER BY m.created_at DESC`, [userId]);
}

export async function myMemberships(db: Queryable, ctx: RequestContext): Promise<HeldMembership[]> {
  if (!ctx.userId) throw unauthenticated();
  return Promise.all((await heldBy(db, ctx.userId, true)).slice(0, 30).map((r) => toHeld(db, r)));
}

/* ---------- The entitlement engine ---------- */

/** The club member's tier, as a catalogue product: a Private tier if linked, otherwise Quintara Emerald's terms. */
async function clubProduct(db: Queryable, userId: string): Promise<{ product: MembershipProduct; endsAt: string | null } | null> {
  const m = (await db.query(`SELECT m.tier_id, m.home_market_id, m.term_ends_at, t.is_charter FROM members m JOIN membership_tiers t ON t.id = m.tier_id WHERE m.user_id = $1 AND m.status = 'active'`, [userId]))[0];
  if (!m) return null;
  const linked = (await db.query(`${PRODUCT_SQL} WHERE p.tier_id = $1`, [m.tier_id]))[0] ?? (await db.query(`${PRODUCT_SQL} WHERE p.market_id = $1 AND p.key = 'private-emerald'`, [m.home_market_id]))[0];
  return linked ? { product: toProduct(linked), endsAt: iso(m.term_ends_at) } : null;
}

/**
 * What this person may use now, decided here on the server from their memberships (own, group and corporate), the
 * club, the Charter designation and any administrative grants. Expired, suspended or unpaid memberships give nothing.
 */
export async function entitlementsFor(db: Queryable, userId: string, marketId: string): Promise<EntitlementSet> {
  const rows = (await heldBy(db, userId)).filter((r) => ACTIVE.includes(r.status as HeldStatus) && (!r.ends_at || new Date(r.ends_at as string) > new Date()) && (!r.starts_at || new Date(r.starts_at as string) <= new Date()));
  const held = await Promise.all(rows.map((r) => toHeld(db, r)));
  const sources: { product: MembershipProduct; until: string | null; id: string }[] = [];
  for (const r of rows) sources.push({ product: await productById(db, r.product_id as string), until: iso(r.ends_at), id: r.id as string });
  const club = await clubProduct(db, userId);
  if (club) sources.push({ product: club.product, until: club.endsAt, id: 'club' });
  const access = (await db.query(`${PRODUCT_SQL} WHERE p.market_id = $1 AND p.key = 'access'`, [marketId]))[0];
  if (access) sources.push({ product: toProduct(access), until: null, id: 'access' });

  const market = (await db.query<{ slug: string }>('SELECT slug FROM markets WHERE id = $1', [marketId]))[0]?.slug ?? '';
  const month = new Date().toISOString().slice(0, 7);
  const usage = new Map((await db.query('SELECT key, period, used FROM entitlement_usage WHERE user_id = $1', [userId])).map((u) => [`${u.key}:${u.period}`, Number(u.used)]));
  const best = new Map<EntitlementKey, Entitlement>();
  const strength = (e: EntitlementRule) => (e.type === 'unlimited' ? 1000 : e.type === 'allowance' ? (e.limit ?? 0) : 10);
  for (const s of sources) {
    for (const [k, rule] of Object.entries(s.product.entitlements) as [EntitlementKey, EntitlementRule][]) {
      if (rule.markets?.length && !rule.markets.includes(market)) continue;
      const period = rule.period === 'term' ? s.id : month;
      const used = rule.type === 'allowance' ? usage.get(`${k}:${period}`) ?? 0 : undefined;
      const e: Entitlement = { key: k, label: ENTITLEMENT_LABEL[k], ...rule, from: s.product.name, until: s.until, used, remaining: rule.type === 'allowance' ? Math.max(0, (rule.limit ?? 0) - (used ?? 0)) : null };
      const cur = best.get(k);
      if (!cur || strength(e) > strength(cur)) best.set(k, e);
    }
  }
  // Administrative grants and withdrawals, while they last.
  for (const o of await db.query(`SELECT key, rule, note FROM entitlement_overrides WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > now()) ORDER BY created_at`, [userId])) {
    const k = o.key as EntitlementKey;
    if (!ENTITLEMENT_LABEL[k]) continue;
    if (o.rule === null) best.delete(k);
    else best.set(k, { key: k, label: ENTITLEMENT_LABEL[k], ...(o.rule as EntitlementRule), from: `Granted by Quintara${o.note ? `: ${o.note}` : ''}`, until: null });
  }
  const top = sources.filter((s) => s.id !== 'access').sort((a, b) => CATEGORY_RANK[b.product.category] - CATEGORY_RANK[a.product.category])[0]?.product ?? (access ? toProduct(access) : null);
  const category = top?.category ?? 'access';
  const charter = Boolean((await db.query('SELECT 1 FROM charter_designations WHERE user_id = $1', [userId]))[0]);
  const wallet = await balance(db, userId);
  const expiresAt = sources.filter((s) => s.id !== 'access' && s.until).map((s) => s.until!).sort()[0] ?? null;
  const upgrades: EntitlementSet['upgrades'] = [];
  if (category === 'access') upgrades.push({ key: 'plus-annual', name: 'Quintara Plus', why: 'Enhanced QÉRA, partner benefits and human concierge for everyday life.' }, { key: 'passport-nomad', name: 'Quintara Passport', why: 'Visiting? Arrival help, transfers and credits for your stay.' });
  if (category === 'passport') upgrades.push({ key: 'plus-annual', name: 'Quintara Plus', why: 'Staying on? Plus keeps your privileges month to month.' }, { key: 'private-emerald', name: 'Quintara Private', why: 'Apply to the private club; a conversion credit may apply.' });
  if (category === 'plus') upgrades.push({ key: 'private-emerald', name: 'Quintara Private', why: 'The private community and Signature Experiences, by application.' });
  return {
    category, categoryName: MEMBERSHIP_CATEGORY_COPY[category].name, tierName: top?.name ?? 'Quintara Access', charter,
    qeraPlan: CATEGORY_QERA_PLAN[category], memberships: held, entitlements: [...best.values()].sort((a, b) => a.label.localeCompare(b.label)),
    creditsMinor: wallet.balance, currency: wallet.currency, expiresAt, upgrades,
  };
}

export async function myEntitlements(db: Queryable, ctx: RequestContext): Promise<EntitlementSet> {
  if (!ctx.userId) throw unauthenticated();
  return entitlementsFor(db, ctx.userId, ctx.marketId);
}

/** Checks and uses one unit of an entitlement. Refuses when it is not held, or the allowance is used up. */
export async function useEntitlement(db: Db, userId: string, marketId: string, key: EntitlementKey): Promise<Entitlement> {
  const set = await entitlementsFor(db, userId, marketId);
  const e = set.entitlements.find((x) => x.key === key);
  if (!e) throw forbidden(`${ENTITLEMENT_LABEL[key]} is not included in your membership.`);
  if (e.type === 'allowance') {
    if ((e.remaining ?? 0) <= 0) throw forbidden(`You have used your ${ENTITLEMENT_LABEL[key].toLowerCase()} for this ${e.period === 'term' ? 'membership' : 'month'}.`);
    const period = e.period === 'term' ? (set.memberships.find((m) => m.productName === e.from)?.id ?? 'term') : new Date().toISOString().slice(0, 7);
    await db.query(`INSERT INTO entitlement_usage (user_id, key, period, used) VALUES ($1, $2, $3, 1) ON CONFLICT (user_id, key, period) DO UPDATE SET used = entitlement_usage.used + 1`, [userId, key, period]);
  }
  return e;
}

/* ---------- Recommendation and quotes ---------- */

export async function recommend(db: Queryable, ctx: RequestContext, body: unknown) {
  const parsed = discoverySchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const r = recommendMembership(parsed.data);
  const cat = await catalogue(db, ctx);
  const find = (key: string) => cat.products.find((p) => p.key === key) ?? null;
  return { ...r, product: find(r.key), alternatives: r.alternatives.map((k) => find(k)).filter(Boolean), categoryLine: MEMBERSHIP_CATEGORY_COPY[r.key.startsWith('passport') ? 'passport' : r.key.startsWith('plus') ? 'plus' : r.key.startsWith('residency') ? 'private_residency' : r.key.startsWith('private') ? 'private' : 'access'] };
}

type CampaignRow = Row & { id: string; kind: string; value: string; name: string; categories: string[]; product_keys: string[]; max_uses: number | null; uses: number; affiliate_id: string | null };
async function campaignFor(db: Queryable, marketId: string, code: string | undefined, product: MembershipProduct): Promise<CampaignRow | null> {
  if (!code) return null;
  const c = (await db.query<CampaignRow>(`SELECT * FROM membership_campaigns WHERE market_id = $1 AND upper(code) = upper($2) AND status = 'active' AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now())`, [marketId, code]))[0];
  if (!c) throw validation([{ path: ['code'], message: 'This code is not valid.' }]);
  if (c.max_uses !== null && c.uses >= c.max_uses) throw validation([{ path: ['code'], message: 'This code has been fully used.' }]);
  if ((c.categories.length && !c.categories.includes(product.category)) || (c.product_keys.length && !c.product_keys.includes(product.key))) throw validation([{ path: ['code'], message: 'This code does not apply to this membership.' }]);
  return c;
}

/** Prices a purchase, an extension or an upgrade. Nothing is reserved or charged. */
export async function quote(db: Queryable, ctx: RequestContext, body: unknown, purchasing = false): Promise<Quote & { product: MembershipProduct; campaignId: string | null; extraDays: number; extraCredits: number }> {
  if (!ctx.userId) throw unauthenticated();
  const parsed = quoteInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const q = parsed.data;
  const product = await productById(db, q.productId);
  const staff = ctx.staffRoles.length > 0;
  if (product.marketId !== ctx.marketId && !staff) throw notFound('There is no such membership in this city.');
  if (product.category === 'private') throw conflict('Quintara Private is by application. Apply and the membership committee will be in touch.');
  if (product.category === 'access') throw conflict('Quintara Access is complimentary: you have it already.');
  if (product.category === 'corporate') throw conflict('Corporate membership is arranged with our team. Send an enquiry.');
  if (product.status !== 'active' && !(staff && !purchasing)) throw conflict('This membership is not on sale yet.');
  const channel = product.category === 'plus' ? 'plus_sales' : product.category === 'passport' ? 'passport_sales' : 'residency_sales';
  if (purchasing && !(await released(db, ctx, channel))) throw conflict('This membership is not on sale yet.');
  if (product.category === 'private_residency' && purchasing) {
    const ok = (await db.query(`SELECT 1 FROM memberships WHERE user_id = $1 AND product_id = $2 AND status = 'approved'`, [ctx.userId, product.id]))[0];
    if (!ok) throw forbidden('Private Residency needs approval first. Apply, and pay once you are approved.');
  }
  if (product.priceMinor === null) throw conflict('This membership has no price yet.');
  const notes: string[] = [];
  let group: { groupMinor: number; extraMinor: number };
  try { group = groupPrice(product.priceMinor, q.group, q.extraAdults, product.group); } catch (error) { throw validation([{ path: ['group'], message: (error as Error).message }]); }
  if (q.group === 'family' && q.holders.filter((h) => h.role === 'dependant').length > (product.group?.maxDependants ?? 0)) throw validation([{ path: ['holders'], message: `Up to ${product.group?.maxDependants ?? 0} dependants.` }]);
  if (q.holders.some((h) => h.role === 'dependant' && !h.consent)) throw validation([{ path: ['holders'], message: 'A parent or guardian must consent for each dependant.' }]);
  let start = new Date(`${q.startDate}T00:00:00+02:00`);
  if (start.getTime() < Date.now() - DAY) throw validation([{ path: ['startDate'], message: 'Choose today or a later date.' }]);
  let carried = 0;
  if (q.extendsId || q.upgradeFromId) {
    const prevId = (q.extendsId ?? q.upgradeFromId)!;
    const prev = (await db.query(`${HELD_SQL} WHERE m.id = $1 AND m.user_id = $2`, [prevId, ctx.userId]))[0];
    if (!prev || !['active', 'scheduled', 'expiring'].includes(prev.status as string)) throw conflict('That membership cannot be extended or upgraded.');
    if (q.extendsId) { start = new Date(prev.ends_at as string); notes.push('Starts when your current membership ends, so your privileges continue without a gap.'); }
    else {
      const prevProduct = await productById(db, prev.product_id as string);
      if ((product.durationDays ?? 0) <= (prevProduct.durationDays ?? 0) || product.category !== prevProduct.category) throw conflict('Upgrade to a longer package of the same kind.');
      start = new Date((prev.starts_at as string) ?? Date.now());
      carried = Number(prev.price_minor) - Number(prev.discount_minor) - Number(prev.carried_minor);
      notes.push(`What you paid for ${prevProduct.name} (${money(carried, product.currency)}) is deducted. Your current package is replaced, not added to.`);
    }
  }
  const campaign = await campaignFor(db, ctx.marketId, q.code, product);
  const gross = group.groupMinor + group.extraMinor;
  let discount = 0, extraDays = 0, extraCredits = 0;
  if (campaign) {
    const v = Number(campaign.value);
    if (campaign.kind === 'percent_off') discount = Math.round(gross * v / 100);
    else if (campaign.kind === 'fixed_off') discount = Math.min(gross, Math.round(v));
    else if (campaign.kind === 'extra_days') extraDays = Math.round(v);
    else if (campaign.kind === 'extra_credits' || campaign.kind === 'upgrade_credit') extraCredits = Math.round(v);
  }
  const total = Math.max(0, gross - discount - carried);
  const days = (product.durationDays ?? 30) + extraDays;
  const end = new Date(start.getTime() + days * DAY);
  if (product.category === 'passport') notes.push('Prepaid and time-limited. It does not renew by itself; you can extend it before it ends.');
  if (product.category === 'plus') notes.push(q.autoRenew ? 'Renews automatically with your saved card; cancel at any time before the renewal date.' : 'Does not renew unless you turn renewal on.');
  if (start.getTime() > Date.now() + DAY) notes.push('Before it starts you have QÉRA’s pre-arrival help; the full privileges begin on your start date.');
  const lines = [{ label: `${product.name}${q.group !== 'individual' ? ` (${q.group})` : ''}`, minor: group.groupMinor }, ...(group.extraMinor ? [{ label: `${q.extraAdults} additional ${q.extraAdults === 1 ? 'adult' : 'adults'}`, minor: group.extraMinor }] : []),
    ...(discount ? [{ label: campaign!.name, minor: -discount }] : []), ...(carried ? [{ label: 'Already paid', minor: -carried }] : [])];
  return {
    product, productId: product.id, productName: product.name, currency: product.currency, baseMinor: product.priceMinor, groupMinor: group.groupMinor, extraAdultsMinor: group.extraMinor,
    discountMinor: discount, discountLabel: campaign?.name ?? null, creditFromPreviousMinor: carried, totalMinor: total, creditsMinor: product.creditsMinor * (q.group === 'couple' ? 2 : q.group === 'family' ? 2 : 1) + extraCredits,
    startsAt: start.toISOString(), endsAt: product.billing === 'free' ? null : end.toISOString(), lines, notes, campaignId: campaign?.id ?? null, extraDays, extraCredits,
  };
}

/* ---------- Purchase, payment and activation ---------- */

/**
 * Starts a purchase: the membership is recorded as awaiting payment, with its people, and a payment is prepared. The
 * caller sends the person to the checkout (or charges directly where the provider has no hosted checkout).
 */
export async function startPurchase(db: Db, ctx: RequestContext, body: unknown): Promise<{ membershipId: string; paymentId: string | null; totalMinor: number; currency: string }> {
  if (!ctx.userId) throw unauthenticated();
  const userId = ctx.userId;
  const q = await quote(db, ctx, body, true);
  const input = quoteInputSchema.parse(body);
  const affiliate = input.affiliate ? (await db.query<{ id: string }>(`SELECT id FROM membership_affiliates WHERE upper(code) = upper($1) AND status = 'active'`, [input.affiliate]))[0]?.id ?? null : null;
  return db.tx(async (tx) => {
    const email = (await tx.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [userId]))[0]?.email ?? '';
    const name = (await tx.query<{ n: string }>(`SELECT coalesce((SELECT full_name FROM profiles WHERE user_id = $1), (SELECT full_name FROM guest_accounts WHERE user_id = $1), '') AS n`, [userId]))[0]?.n ?? '';
    const prefix = q.product.category === 'passport' ? 'QP' : q.product.category === 'plus' ? 'Q+' : 'QR';
    const m = (await tx.query<{ id: string }>(`INSERT INTO memberships (user_id, product_id, market_id, status, starts_at, ends_at, auto_renew, group_kind, extra_adults, price_minor, discount_minor, carried_minor, currency_code, credential_no, destination, arrival_date, departure_date, extends_id, upgrades_id, campaign_id, affiliate_id)
      VALUES ($1, $2, $3, 'awaiting_payment', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) RETURNING id`,
    [userId, q.productId, q.product.marketId, q.startsAt, q.endsAt, q.product.category === 'plus' && input.autoRenew, input.group, input.extraAdults, q.groupMinor + q.extraAdultsMinor, q.discountMinor, q.creditFromPreviousMinor, q.currency,
      credentialNo(prefix), input.destination, input.arrivalDate ?? null, input.departureDate ?? null, input.extendsId ?? null, input.upgradeFromId ?? null, q.campaignId, affiliate]))[0]!;
    await tx.query(`INSERT INTO membership_holders (membership_id, email, name, role, consent, user_id, credential_no) VALUES ($1, $2, $3, 'primary', true, $4, $5)`, [m.id, email, name, userId, credentialNo(prefix)]);
    for (const h of input.holders) {
      if (h.email.toLowerCase() === email.toLowerCase()) continue;
      await tx.query(`INSERT INTO membership_holders (membership_id, email, name, role, birth_year, consent, credential_no) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`, [m.id, h.email.toLowerCase(), h.name, h.role, h.birthYear, h.consent, credentialNo(prefix)]);
    }
    await event(tx, m.id, 'created', `${q.productName}: ${money(q.totalMinor, q.currency)}${q.discountLabel ? `, with ${q.discountLabel}` : ''}.`, userId);
    if (q.totalMinor === 0) {
      await activateMembership(tx, m.id, null);
      return { membershipId: m.id, paymentId: null, totalMinor: 0, currency: q.currency };
    }
    const purpose = q.product.category === 'plus' ? 'membership_subscription' : 'membership_pass';
    const p = (await tx.query<{ id: string }>(`INSERT INTO payments (user_id, market_id, purpose, membership_id, amount_minor, currency_code, provider, idempotency_key) VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7) RETURNING id`,
      [userId, q.product.marketId, purpose, m.id, q.totalMinor, q.currency, `membership-pass:${m.id}`]))[0]!;
    await tx.query('UPDATE memberships SET payment_id = $2 WHERE id = $1', [m.id, p.id]);
    return { membershipId: m.id, paymentId: p.id, totalMinor: q.totalMinor, currency: q.currency };
  });
}

/** The payment prepared for a membership purchase, for the checkout. */
export async function prepareMembershipPassPayment(db: Db, ctx: RequestContext, provider: PaymentProvider, membershipId: string): Promise<PreparedPayment & { alreadyPaid: boolean }> {
  if (!ctx.userId) throw unauthenticated();
  const r = UUID.test(membershipId) ? (await db.query(`SELECT m.status, m.payment_id, p.name, y.id AS pay_id, y.amount_minor, y.currency_code, y.status AS pay_status, y.idempotency_key FROM memberships m JOIN membership_products p ON p.id = m.product_id
    JOIN payments y ON y.id = m.payment_id WHERE m.id = $1 AND m.user_id = $2`, [membershipId, ctx.userId]))[0] : undefined;
  if (!r) throw notFound('There is nothing to pay for this membership.');
  if (r.status !== 'awaiting_payment' && r.pay_status !== 'paid') throw conflict('This membership is not waiting for payment.');
  await db.query(`UPDATE payments SET provider = $2 WHERE id = $1 AND status = 'pending'`, [r.pay_id, provider.name]);
  return { paymentId: r.pay_id as string, key: r.idempotency_key as string, amount: Number(r.amount_minor), currency: String(r.currency_code).trim(), description: `${r.name as string} membership`, userId: ctx.userId, alreadyPaid: r.pay_status === 'paid' };
}

/**
 * Records that a membership payment came in and activates the membership (or schedules it for its start date).
 * Exactly once. Money for a membership no longer waiting for payment is refunded.
 */
export async function settleMembershipPassPayment(db: Db, provider: PaymentProvider, paymentId: string, providerPaymentId: string): Promise<Settlement> {
  const outcome = await db.tx(async (tx) => {
    const pay = (await tx.query('SELECT id, user_id, membership_id, status, amount_minor, currency_code FROM payments WHERE id = $1 FOR UPDATE', [paymentId]))[0];
    if (!pay?.membership_id) throw notFound('This payment is not for a membership.');
    if (pay.status === 'paid') return 'settled' as const;
    if (pay.status === 'refunded') return 'refunded' as const;
    const m = (await tx.query('SELECT status FROM memberships WHERE id = $1 FOR UPDATE', [pay.membership_id]))[0];
    await tx.query(`UPDATE payments SET status = 'paid', provider_payment_id = $2, paid_at = now(), failure_reason = NULL, updated_at = now() WHERE id = $1`, [paymentId, providerPaymentId]);
    if (m?.status !== 'awaiting_payment') return 'refund' as const;
    await activateMembership(tx, pay.membership_id as string, null);
    return 'settled' as const;
  });
  if (outcome !== 'refund') return outcome;
  const pay = (await db.query('SELECT amount_minor, currency_code, provider_payment_id, user_id FROM payments WHERE id = $1', [paymentId]))[0]!;
  const r = await provider.refund({ providerPaymentId: pay.provider_payment_id as string, amountMinor: Number(pay.amount_minor), currency: String(pay.currency_code).trim(), idempotencyKey: `refund:${paymentId}` });
  if (r.status === 'refunded') await db.query(`UPDATE payments SET status = 'refunded', refunded_minor = amount_minor, updated_at = now() WHERE id = $1`, [paymentId]);
  return 'refunded';
}

/**
 * Makes a paid (or complimentary) membership real: scheduled until its start date, then active. Issues the lifestyle
 * credits, counts the campaign, records the affiliate's commission, and replaces an upgraded package.
 */
export async function activateMembership(tx: Queryable, membershipId: string, actor: string | null): Promise<void> {
  const m = (await tx.query(`${HELD_SQL} WHERE m.id = $1`, [membershipId]))[0]!;
  const product = await productById(tx, m.product_id as string);
  const startsNow = !m.starts_at || new Date(m.starts_at as string).getTime() <= Date.now();
  const status = startsNow ? 'active' : 'scheduled';
  await tx.query(`UPDATE memberships SET status = $2, starts_at = coalesce(starts_at, now()), updated_at = now() WHERE id = $1`, [membershipId, status]);
  if (m.upgrades_id) {
    await tx.query(`UPDATE memberships SET status = 'cancelled', cancelled_at = now(), note = 'Upgraded', updated_at = now() WHERE id = $1`, [m.upgrades_id]);
    await event(tx, m.upgrades_id as string, 'upgraded', `Replaced by ${product.name}.`, actor);
  }
  const creditsBase = product.creditsMinor * (m.group_kind === 'individual' ? 1 : 2);
  const campaign = m.campaign_id ? (await tx.query<{ kind: string; value: string }>('SELECT kind, value FROM membership_campaigns WHERE id = $1', [m.campaign_id]))[0] : undefined;
  const promo = campaign && (campaign.kind === 'extra_credits' || campaign.kind === 'upgrade_credit') ? Math.round(Number(campaign.value)) : 0;
  const creditEnd = new Date(new Date((m.ends_at as string) ?? Date.now() + 365 * DAY).getTime() + 7 * DAY).toISOString();
  if (creditsBase > 0) await tx.query(`INSERT INTO credit_ledger (user_id, membership_id, kind, amount_minor, currency_code, expires_at, note) VALUES ($1, $2, 'issue', $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
    [m.user_id, membershipId, creditsBase, m.currency_code, creditEnd, `Included with ${product.name}`]);
  if (promo > 0) await tx.query(`INSERT INTO credit_ledger (user_id, membership_id, kind, amount_minor, currency_code, expires_at, campaign_id, note) VALUES ($1, $2, 'promotion', $3, $4, $5, $6, 'Promotional credit')`,
    [m.user_id, membershipId, promo, m.currency_code, creditEnd, m.campaign_id]);
  if (m.campaign_id) await tx.query('UPDATE membership_campaigns SET uses = uses + 1 WHERE id = $1', [m.campaign_id]);
  if (m.affiliate_id) {
    const a = (await tx.query<{ commission_type: string; commission_value: string }>('SELECT commission_type, commission_value FROM membership_affiliates WHERE id = $1', [m.affiliate_id]))[0];
    const sale = Number(m.price_minor) - Number(m.discount_minor) - Number(m.carried_minor);
    if (a) await tx.query(`INSERT INTO affiliate_commissions (affiliate_id, membership_id, sale_minor, commission_minor, currency_code) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [m.affiliate_id, membershipId, sale, a.commission_type === 'percent' ? Math.round(sale * Number(a.commission_value) / 100) : Math.round(Number(a.commission_value)), m.currency_code]);
  }
  await event(tx, membershipId, status === 'active' ? 'activated' : 'scheduled', status === 'active' ? 'Membership active.' : `Scheduled to begin ${new Date(m.starts_at as string).toDateString()}.`, actor);
  await notifyUser(tx, m.user_id as string, status === 'active'
    ? `Welcome to ${product.name}. Your digital membership card is ready under Membership.${creditsBase ? ` ${money(creditsBase, product.currency)} in lifestyle credits is in your wallet.` : ''}`
    : `Thank you. ${product.name} begins on ${new Date(m.starts_at as string).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' })}. Until then QÉRA can help you prepare.`);
  await audit(tx, actor, 'membership.activated', 'membership', membershipId, { product: product.key, status });
}

/** Direct payment, where the provider has no hosted checkout (development and tests). */
export async function payDirect(db: Db, ctx: RequestContext, provider: PaymentProvider, membershipId: string): Promise<HeldMembership> {
  const prepared = await prepareMembershipPassPayment(db, ctx, provider, membershipId);
  if (!prepared.alreadyPaid) {
    const result = await provider.charge({ amountMinor: prepared.amount, currency: prepared.currency, description: prepared.description, idempotencyKey: prepared.key, customerReference: prepared.userId });
    if (result.status === 'failed') { await markPaymentFailed(db, prepared.paymentId, result.reason); throw new HttpError(402, `The payment did not go through. ${result.reason}`); }
    await settleMembershipPassPayment(db, provider, prepared.paymentId, result.providerPaymentId);
  }
  return toHeld(db, (await db.query(`${HELD_SQL} WHERE m.id = $1`, [membershipId]))[0]!);
}

/** Turn Plus renewal on or off (explicit consent), cancel at the end of the term, or withdraw an unpaid purchase. */
export async function changeMembership(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<HeldMembership> {
  if (!ctx.userId) throw unauthenticated();
  const b = (body ?? {}) as { action?: string };
  const m = UUID.test(id) ? (await db.query(`${HELD_SQL} WHERE m.id = $1 AND m.user_id = $2`, [id, ctx.userId]))[0] : undefined;
  if (!m) throw notFound('There is no such membership.');
  if (b.action === 'renew_on' || b.action === 'renew_off') {
    if (m.category !== 'plus') throw conflict('Only Quintara Plus renews. Passport memberships are extended instead.');
    if (b.action === 'renew_on' && !(await db.query('SELECT 1 FROM payment_methods WHERE user_id = $1 AND removed_at IS NULL', [ctx.userId]))[0]) throw conflict('Add a card under Membership first; renewals are charged to it.');
    await db.query('UPDATE memberships SET auto_renew = $2, updated_at = now() WHERE id = $1', [id, b.action === 'renew_on']);
    await event(db, id, b.action, b.action === 'renew_on' ? 'You turned automatic renewal on.' : 'You turned automatic renewal off. It ends at the end of the term.', ctx.userId);
  } else if (b.action === 'cancel') {
    if (m.status === 'awaiting_payment') {
      await db.query(`UPDATE memberships SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1`, [id]);
      await db.query(`UPDATE payments SET status = 'failed', failure_reason = 'Withdrawn', updated_at = now() WHERE id = $1 AND status = 'pending'`, [m.payment_id]);
    } else {
      await db.query('UPDATE memberships SET auto_renew = false, updated_at = now() WHERE id = $1', [id]);
      await event(db, id, 'cancel_at_end', 'Cancelled: it stays active until the end of the term, then you are back on Quintara Access.', ctx.userId);
    }
  } else throw validation([{ path: ['action'], message: 'Turn renewal on or off, or cancel' }]);
  return toHeld(db, (await db.query(`${HELD_SQL} WHERE m.id = $1`, [id]))[0]!);
}

/* ---------- The lifecycle job ---------- */

/**
 * Starts scheduled memberships on their day, marks those ending within 7 days, sends reminders once, renews Plus
 * where the member authorised it, and expires the rest (back to Quintara Access, account and history kept).
 * Expires lifestyle credits past their date.
 */
export async function runMembershipLifecycle(db: Db, provider: PaymentProvider): Promise<{ started: number; expired: number; renewed: number; reminded: number }> {
  const out = { started: 0, expired: 0, renewed: 0, reminded: 0 };
  for (const r of await db.query(`SELECT id, user_id FROM memberships WHERE status = 'scheduled' AND starts_at <= now()`)) {
    await db.query(`UPDATE memberships SET status = 'active', updated_at = now() WHERE id = $1`, [r.id]);
    await event(db, r.id as string, 'activated', 'Membership active.');
    await notifyUser(db, r.user_id as string, 'Your Quintara membership is active from today. Welcome.');
    out.started++;
  }
  await db.query(`UPDATE memberships SET status = 'expiring', updated_at = now() WHERE status = 'active' AND ends_at IS NOT NULL AND ends_at <= now() + interval '7 days' AND NOT auto_renew`);
  for (const r of await db.query(`${HELD_SQL} WHERE m.status IN ('active', 'expiring') AND m.ends_at IS NOT NULL AND m.ends_at <= now() + interval '7 days' AND NOT ('7d' = ANY(m.notice_sent))`)) {
    const when = new Date(r.ends_at as string).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' });
    await notifyUser(db, r.user_id as string, r.auto_renew ? `${r.product_name as string} renews on ${when}.` : `${r.product_name as string} ends on ${when}. ${r.category === 'passport' ? 'Extend it under Membership to keep your privileges.' : 'Renew it under Membership if you would like to continue.'}`);
    await db.query(`UPDATE memberships SET notice_sent = array_append(notice_sent, '7d') WHERE id = $1`, [r.id]);
    out.reminded++;
  }
  // Plus renewals the member authorised, charged to their saved card.
  for (const r of await db.query(`${HELD_SQL} WHERE m.status = 'active' AND m.auto_renew AND m.ends_at <= now() AND (m.next_renewal_at IS NULL OR m.next_renewal_at <= now())`)) {
    const product = await productById(db, r.product_id as string);
    const card = (await db.query<{ provider_token: string }>('SELECT provider_token FROM payment_methods WHERE user_id = $1 AND removed_at IS NULL', [r.user_id]))[0];
    const price = product.status === 'active' && product.priceMinor !== null ? Math.round(groupPrice(product.priceMinor, r.group_kind as HeldMembership['group'], Number(r.extra_adults), product.group).groupMinor) : null;
    const key = `membership-renewal:${r.id}:${new Date(r.ends_at as string).toISOString()}`;
    const result = card && price ? await provider.charge({ amountMinor: price, currency: product.currency, description: `${product.name} renewal`, idempotencyKey: key, customerReference: r.user_id as string, paymentMethodToken: card.provider_token })
      : { status: 'failed' as const, reason: price ? 'There is no saved card.' : 'This membership is no longer offered.' };
    if (result.status === 'paid') {
      await db.tx(async (tx) => {
        const pay = (await tx.query<{ id: string }>(`INSERT INTO payments (user_id, market_id, purpose, membership_id, amount_minor, currency_code, provider, idempotency_key, status, provider_payment_id, paid_at) VALUES ($1, $2, 'membership_subscription', $3, $4, $5, $6, $7, 'paid', $8, now()) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
          [r.user_id, r.market_id, r.id, price, product.currency, provider.name, key, result.providerPaymentId]))[0];
        if (!pay) return;
        await tx.query(`UPDATE memberships SET ends_at = ends_at + make_interval(days => $2), renewal_attempts = 0, next_renewal_at = NULL, notice_sent = '{}', updated_at = now() WHERE id = $1`, [r.id, product.durationDays ?? 30]);
        await event(tx, r.id as string, 'renewed', `Renewed: ${money(price!, product.currency)}.`);
        await notifyUser(tx, r.user_id as string, `${product.name} is renewed. ${money(price!, product.currency)} was charged to your saved card.`);
      });
      out.renewed++;
    } else {
      const attempts = Number(r.renewal_attempts) + 1;
      if (attempts >= 3) {
        await db.query(`UPDATE memberships SET status = 'expired', auto_renew = false, updated_at = now() WHERE id = $1`, [r.id]);
        await notifyUser(db, r.user_id as string, `We could not renew ${product.name} (${result.reason}). You are back on Quintara Access; renew under Membership at any time.`);
        out.expired++;
      } else {
        await db.query(`UPDATE memberships SET renewal_attempts = $2, next_renewal_at = now() + interval '2 days' WHERE id = $1`, [r.id, attempts]);
        await notifyUser(db, r.user_id as string, `We could not renew ${product.name}: ${result.reason} We will try again in two days; update your card under Membership.`);
      }
    }
  }
  for (const r of await db.query(`${HELD_SQL} WHERE m.status IN ('active', 'expiring') AND m.ends_at <= now() AND NOT m.auto_renew`)) {
    await db.query(`UPDATE memberships SET status = 'expired', updated_at = now() WHERE id = $1`, [r.id]);
    await event(db, r.id as string, 'expired', 'Ended. Back on Quintara Access; the account, history and wallet are kept.');
    await notifyUser(db, r.user_id as string, `${r.product_name as string} has ended. You are on Quintara Access, with your account and history as they were. Thank you for being with us.`);
    out.expired++;
  }
  // Lifestyle credits past their date: what is left of each grant expires.
  for (const g of await db.query(`SELECT g.id, g.user_id, g.currency_code, g.amount_minor + coalesce((SELECT sum(x.amount_minor) FROM credit_ledger x WHERE x.grant_id = g.id), 0) AS left_minor
      FROM credit_ledger g WHERE g.kind IN ('issue', 'promotion', 'partner') AND g.expires_at <= now() AND NOT EXISTS (SELECT 1 FROM credit_ledger e WHERE e.grant_id = g.id AND e.kind = 'expire')`)) {
    if (Number(g.left_minor) > 0) await db.query(`INSERT INTO credit_ledger (user_id, kind, amount_minor, currency_code, grant_id, note) VALUES ($1, 'expire', $2, $3, $4, 'Expired')`, [g.user_id, -Number(g.left_minor), g.currency_code, g.id]);
  }
  return out;
}

/* ---------- Lifestyle credits ---------- */

async function balance(db: Queryable, userId: string): Promise<{ balance: number; currency: string }> {
  const r = (await db.query(`SELECT coalesce(sum(amount_minor), 0) AS b, max(currency_code) AS c FROM credit_ledger WHERE user_id = $1`, [userId]))[0]!;
  return { balance: Math.max(0, Number(r.b)), currency: r.c ? String(r.c).trim() : 'ZAR' };
}
const toEntry = (r: Row): CreditEntry => ({ id: r.id as string, kind: r.kind as CreditEntry['kind'], amountMinor: Number(r.amount_minor), currency: String(r.currency_code).trim(), note: r.note as string, reference: r.reference as string, expiresAt: iso(r.expires_at), createdAt: iso(r.created_at)!, partner: (r.partner_name as string | null) ?? null });

export async function wallet(db: Queryable, userId: string): Promise<Wallet> {
  const { balance: b, currency } = await balance(db, userId);
  const entries = (await db.query(`SELECT c.*, p.name AS partner_name FROM credit_ledger c LEFT JOIN partners p ON p.id = c.partner_id WHERE c.user_id = $1 ORDER BY c.created_at DESC LIMIT 100`, [userId])).map(toEntry);
  const soon = (await db.query(`SELECT min(g.expires_at) AS next, sum(g.amount_minor + coalesce((SELECT sum(x.amount_minor) FROM credit_ledger x WHERE x.grant_id = g.id), 0)) FILTER (WHERE g.expires_at <= now() + interval '14 days') AS soon
    FROM credit_ledger g WHERE g.user_id = $1 AND g.kind IN ('issue', 'promotion', 'partner') AND g.expires_at > now()`, [userId]))[0];
  return { balanceMinor: b, currency, expiringSoonMinor: Math.max(0, Number(soon?.soon ?? 0)), nextExpiry: iso(soon?.next), entries, terms: CREDIT_TERMS };
}
export async function myWallet(db: Queryable, ctx: RequestContext): Promise<Wallet> {
  if (!ctx.userId) throw unauthenticated();
  return wallet(db, ctx.userId);
}

/**
 * Redeems credits, drawing on the grants that expire first. Never more than the balance; never cash.
 * Used by staff (experiences, concierge, Maison) and by partners at the point of service.
 */
export async function redeemCredits(db: Db, userId: string, amountMinor: number, opts: { reference: string; note: string; partnerId?: string | null; actor: string | null }): Promise<CreditEntry[]> {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw validation([{ path: ['amountMinor'], message: 'Enter an amount' }]);
  return db.tx(async (tx) => {
    await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const grants = await tx.query(`SELECT g.id, g.currency_code, g.amount_minor + coalesce((SELECT sum(x.amount_minor) FROM credit_ledger x WHERE x.grant_id = g.id), 0) AS left_minor
      FROM credit_ledger g WHERE g.user_id = $1 AND g.kind IN ('issue', 'promotion', 'partner') AND (g.expires_at IS NULL OR g.expires_at > now()) ORDER BY g.expires_at NULLS LAST, g.created_at`, [userId]);
    const available = grants.reduce((a, g) => a + Math.max(0, Number(g.left_minor)), 0);
    if (amountMinor > available) throw conflict(`Only ${money(available, grants[0] ? String(grants[0].currency_code).trim() : 'ZAR')} in lifestyle credits is available.`);
    let left = amountMinor;
    const out: CreditEntry[] = [];
    for (const g of grants) {
      if (left <= 0) break;
      const take = Math.min(left, Math.max(0, Number(g.left_minor)));
      if (!take) continue;
      const row = (await tx.query(`INSERT INTO credit_ledger (user_id, kind, amount_minor, currency_code, grant_id, partner_id, reference, note, created_by) VALUES ($1, 'redeem', $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [userId, -take, g.currency_code, g.id, opts.partnerId ?? null, opts.reference.slice(0, 120), opts.note.slice(0, 300), opts.actor]))[0]!;
      out.push(toEntry(row));
      left -= take;
    }
    await audit(tx, opts.actor, 'credits.redeemed', 'user', userId, { amountMinor, reference: opts.reference, partnerId: opts.partnerId ?? null });
    return out;
  });
}

/** Staff: issue, adjust or reverse credits, with a reason. Every change is a new ledger line. */
export async function adjustCredits(db: Db, ctx: RequestContext, userId: string, body: unknown): Promise<Wallet> {
  const staffId = staffOnly(ctx);
  const b = (body ?? {}) as { kind?: string; amountMinor?: number; note?: string; expiresAt?: string; reverseId?: string };
  if (!UUID.test(userId)) throw notFound('There is no such person.');
  const note = (b.note ?? '').trim();
  if (note.length < 3) throw validation([{ path: ['note'], message: 'Give the reason' }]);
  if (b.kind === 'reverse') {
    const orig = b.reverseId && UUID.test(b.reverseId) ? (await db.query('SELECT * FROM credit_ledger WHERE id = $1 AND user_id = $2', [b.reverseId, userId]))[0] : undefined;
    if (!orig || orig.reversed_id) throw conflict('That entry cannot be reversed.');
    await db.query(`INSERT INTO credit_ledger (user_id, kind, amount_minor, currency_code, reversed_id, grant_id, note, created_by) VALUES ($1, 'reverse', $2, $3, $4, $5, $6, $7)`, [userId, -Number(orig.amount_minor), orig.currency_code, orig.id, orig.grant_id ?? (orig.kind === 'redeem' ? null : orig.id), note, staffId]);
  } else if (b.kind === 'promotion' || b.kind === 'adjust') {
    const amount = Math.round(Number(b.amountMinor));
    if (!amount || (b.kind === 'promotion' && amount < 0)) throw validation([{ path: ['amountMinor'], message: 'Enter an amount' }]);
    if (b.kind === 'adjust' && amount < 0 && (await balance(db, userId)).balance + amount < 0) throw conflict('That would take the balance below zero.');
    const currency = (await db.query<{ c: string }>(`SELECT k.currency_code AS c FROM markets k WHERE k.id = $1`, [ctx.marketId]))[0]?.c ?? 'ZAR';
    await db.query(`INSERT INTO credit_ledger (user_id, kind, amount_minor, currency_code, expires_at, note, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [userId, amount > 0 && b.kind === 'adjust' ? 'promotion' : b.kind, amount, currency, b.expiresAt && !Number.isNaN(Date.parse(b.expiresAt)) ? new Date(b.expiresAt).toISOString() : new Date(Date.now() + 90 * DAY).toISOString(), note, staffId]);
  } else if (b.kind === 'redeem') {
    await redeemCredits(db, userId, Math.round(Number(b.amountMinor)), { reference: 'console', note, actor: staffId });
  } else throw validation([{ path: ['kind'], message: 'Promotion, adjustment, redemption or reversal' }]);
  await audit(db, staffId, `credits.${b.kind}`, 'user', userId, { amountMinor: b.amountMinor, note });
  return wallet(db, userId);
}

/* ---------- Digital credentials ---------- */

async function secret(db: Queryable): Promise<string> {
  return (process.env.MEMBERSHIP_CREDENTIAL_SECRET ?? '').trim() || String((await db.query('SELECT credential_secret FROM membership_settings'))[0]?.credential_secret ?? 'quintara');
}
/** A token for the card's QR: the credential number and a signature. It carries no personal details and rotates daily. */
export async function credentialToken(db: Queryable, credential: string): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  const sig = createHmac('sha256', await secret(db)).update(`${credential}|${day}`).digest('base64url').slice(0, 22);
  return `QM1.${credential}.${day}.${sig}`;
}
async function readToken(db: Queryable, token: string): Promise<string | null> {
  const m = /^QM1\.([A-Z0-9+-]{4,30})\.(\d{4}-\d{2}-\d{2})\.([A-Za-z0-9_-]{22})$/.exec(token.trim());
  if (!m) return null;
  const [, credential, day, sig] = m;
  const age = Date.now() - Date.parse(`${day}T00:00:00Z`);
  if (age < -DAY || age > 2 * DAY) return null;   // today's or yesterday's
  const want = createHmac('sha256', await secret(db)).update(`${credential}|${day}`).digest('base64url').slice(0, 22);
  return timingSafeEqual(Buffer.from(sig!), Buffer.from(want)) ? credential! : null;
}

/** The person's membership cards: their highest membership, Access otherwise, and the Charter designation. */
export async function myCards(db: Queryable, ctx: RequestContext): Promise<MembershipCard[]> {
  if (!ctx.userId) throw unauthenticated();
  const userId = ctx.userId;
  const who = (await db.query(`SELECT u.email, coalesce(p.full_name, g.full_name, '') AS name, CASE WHEN p.avatar_media_id IS NOT NULL THEN '/v1/media/' || p.avatar_media_id::text END AS avatar_path FROM users u LEFT JOIN profiles p ON p.user_id = u.id LEFT JOIN guest_accounts g ON g.user_id = u.id WHERE u.id = $1`, [userId]))[0];
  const charter = (await db.query('SELECT charter_no FROM charter_designations WHERE user_id = $1', [userId]))[0];
  const cards: MembershipCard[] = [];
  const held = (await heldBy(db, userId)).filter((r) => ['active', 'complimentary', 'expiring', 'scheduled'].includes(r.status as string));
  for (const r of held) {
    const mine = (await db.query<{ credential_no: string }>(`SELECT h.credential_no FROM membership_holders h LEFT JOIN users u ON lower(u.email) = lower(h.email) WHERE h.membership_id = $1 AND (h.user_id = $2 OR u.id = $2) LIMIT 1`, [r.id, userId]))[0]?.credential_no ?? (r.credential_no as string);
    cards.push({ name: (who?.name as string) || (who?.email as string), photo: (who?.avatar_path as string | null) ?? null, credentialNo: mine, category: r.category as MembershipCategory, categoryName: MEMBERSHIP_CATEGORY_COPY[r.category as MembershipCategory].name,
      tierName: r.product_name as string, status: r.status as HeldStatus, startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), qrToken: await credentialToken(db, mine), charter: Boolean(charter), charterNo: (charter?.charter_no as string) ?? null });
  }
  const club = (await db.query(`SELECT m.member_number, m.joined_at, m.term_ends_at, t.name, t.is_charter FROM members m JOIN membership_tiers t ON t.id = m.tier_id WHERE m.user_id = $1 AND m.status = 'active'`, [userId]))[0];
  if (club) cards.unshift({ name: (who?.name as string) || '', photo: (who?.avatar_path as string | null) ?? null, credentialNo: club.member_number as string, category: charter ? 'charter' : 'private', categoryName: charter ? 'Quintara Charter Members' : 'Quintara Private',
    tierName: club.name as string, status: 'active', startsAt: iso(club.joined_at), endsAt: iso(club.term_ends_at), qrToken: await credentialToken(db, club.member_number as string), charter: Boolean(charter), charterNo: (charter?.charter_no as string) ?? null });
  if (!cards.length) cards.push({ name: (who?.name as string) || (who?.email as string) || '', photo: null, credentialNo: `QA-${userId.slice(0, 8).toUpperCase()}`, category: 'access', categoryName: 'Quintara Access', tierName: 'Quintara Access', status: 'active', startsAt: null, endsAt: null, qrToken: await credentialToken(db, `QA-${userId.slice(0, 8).toUpperCase()}`), charter: false, charterNo: null });
  return cards;
}

/** Who a credential belongs to, for verification. Returns the user, or null. */
async function credentialOwner(db: Queryable, credential: string): Promise<{ userId: string; displayName: string; categoryName: string; tierName: string; status: HeldStatus; validUntil: string | null; category: MembershipCategory } | null> {
  const nameOf = async (userId: string) => {
    const n = String((await db.query(`SELECT coalesce((SELECT full_name FROM profiles WHERE user_id = $1), (SELECT full_name FROM guest_accounts WHERE user_id = $1), '') AS n`, [userId]))[0]?.n ?? '').trim().split(/\s+/);
    return n.length > 1 ? `${n[0]} ${n.at(-1)![0]}.` : n[0] ?? '';
  };
  const h = (await db.query(`SELECT h.user_id, u.id AS uid, m.status, m.ends_at, p.name, p.category FROM membership_holders h JOIN memberships m ON m.id = h.membership_id JOIN membership_products p ON p.id = m.product_id
    LEFT JOIN users u ON lower(u.email) = lower(h.email) WHERE h.credential_no = $1 OR m.credential_no = $1 ORDER BY (h.credential_no = $1) DESC LIMIT 1`, [credential]))[0];
  if (h) { const uid = (h.user_id ?? h.uid) as string | null; if (!uid) return null; return { userId: uid, displayName: await nameOf(uid), categoryName: MEMBERSHIP_CATEGORY_COPY[h.category as MembershipCategory].name, tierName: h.name as string, status: h.status as HeldStatus, validUntil: iso(h.ends_at), category: h.category as MembershipCategory }; }
  const c = (await db.query(`SELECT m.user_id, m.status, m.term_ends_at, t.name FROM members m JOIN membership_tiers t ON t.id = m.tier_id WHERE m.member_number = $1`, [credential]))[0];
  if (c) return { userId: c.user_id as string, displayName: await nameOf(c.user_id as string), categoryName: 'Quintara Private', tierName: c.name as string, status: c.status === 'active' ? 'active' : 'suspended', validUntil: iso(c.term_ends_at), category: 'private' };
  const a = /^QA-([0-9A-F]{8})$/.exec(credential);
  if (a) { const u = (await db.query(`SELECT id FROM users WHERE upper(substr(id::text, 1, 8)) = $1 AND deleted_at IS NULL`, [a[1]]))[0]; if (u) return { userId: u.id as string, displayName: await nameOf(u.id as string), categoryName: 'Quintara Access', tierName: 'Quintara Access', status: 'active', validUntil: null, category: 'access' }; }
  return null;
}

/**
 * Verifies a scanned card for a partner (or staff): valid or not, a first name and initial, the membership and its
 * end date, the partner's offers that apply, and the credit balance. Nothing else about the person.
 */
export async function verifyCredential(db: Queryable, token: string, partnerId: string | null): Promise<CredentialCheck & { userId?: string }> {
  const credential = await readToken(db, token);
  if (!credential) return { valid: false, reason: 'This code is not valid or has expired. Ask the member to open their card again.' };
  const owner = await credentialOwner(db, credential);
  if (!owner) return { valid: false, reason: 'No membership matches this card.' };
  if (!ACTIVE.includes(owner.status) || (owner.validUntil && new Date(owner.validUntil) < new Date())) return { valid: false, reason: 'This membership is not active.', displayName: owner.displayName, categoryName: owner.categoryName, status: owner.status, validUntil: owner.validUntil };
  const offers = partnerId ? (await db.query(`SELECT id, title, detail FROM partner_member_offers WHERE partner_id = $1 AND status = 'active' AND $2 = ANY(categories) AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now())`, [partnerId, owner.category]))
    .map((o) => ({ id: o.id as string, title: o.title as string, detail: o.detail as string })) : [];
  return { valid: true, displayName: owner.displayName, categoryName: owner.categoryName, tierName: owner.tierName, status: owner.status, validUntil: owner.validUntil, offers, creditsMinor: (await balance(db, owner.userId)).balance, userId: owner.userId };
}

/* ---------- Charter Members ---------- */

export async function setCharter(db: Db, ctx: RequestContext, userId: string, body: unknown): Promise<{ charterNo: string | null }> {
  const staffId = staffOnly(ctx);
  if (!isApprover(ctx)) throw forbidden('Only management assigns the Charter Members designation.');
  const b = (body ?? {}) as { grant?: boolean; note?: string; complimentaryUntil?: string | null };
  if (!UUID.test(userId) || !(await db.query('SELECT 1 FROM users WHERE id = $1', [userId]))[0]) throw notFound('There is no such person.');
  if (b.grant === false) {
    await db.query('DELETE FROM charter_designations WHERE user_id = $1', [userId]);
    await audit(db, staffId, 'charter.removed', 'user', userId, { note: b.note ?? '' });
    return { charterNo: null };
  }
  const n = Number((await db.query(`SELECT coalesce(max(substr(charter_no, 4)::int), 0) AS n FROM charter_designations`))[0]!.n) + 1;
  const row = (await db.query(`INSERT INTO charter_designations (user_id, charter_no, complimentary_until, note, granted_by) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (user_id) DO UPDATE SET note = EXCLUDED.note, complimentary_until = coalesce(EXCLUDED.complimentary_until, charter_designations.complimentary_until) RETURNING charter_no`,
  [userId, `QC-${String(n).padStart(4, '0')}`, b.complimentaryUntil ?? null, (b.note ?? '').slice(0, 300), staffId]))[0]!;
  await audit(db, staffId, 'charter.granted', 'user', userId, { charterNo: row.charter_no });
  await notifyUser(db, userId, `You are recognised as a Quintara Charter Member (${row.charter_no as string}). Thank you for being with us from the beginning.`);
  return { charterNo: row.charter_no as string };
}

/** Staff: grant a complimentary membership (no charge, recorded as such), suspend or reinstate one. */
export async function grantMembership(db: Db, ctx: RequestContext, body: unknown): Promise<HeldMembership> {
  const staffId = staffOnly(ctx);
  const b = (body ?? {}) as { email?: string; productId?: string; days?: number; note?: string; status?: 'complimentary' | 'approved' };
  const user = (await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL', [b.email ?? '']))[0];
  if (!user) throw notFound('There is no account with that email address.');
  const product = await productById(db, b.productId ?? '');
  if (product.category === 'private') throw conflict('Private membership is admitted through the application and approval process.');
  const approving = b.status === 'approved';
  if (!approving && !isApprover(ctx)) throw forbidden('Only management grants complimentary memberships.');
  const days = Math.min(Math.max(Math.round(b.days ?? product.durationDays ?? 30), 1), 3650);
  const id = await db.tx(async (tx) => {
    const m = (await tx.query<{ id: string }>(`INSERT INTO memberships (user_id, product_id, market_id, status, starts_at, ends_at, price_minor, currency_code, credential_no, source, note)
      VALUES ($1, $2, $3, $4, ${approving ? 'NULL, NULL' : `now(), now() + make_interval(days => $9)`}, 0, $5, $6, 'admin', $7) RETURNING id`,
    approving ? [user.id, product.id, product.marketId, 'approved', product.currency, credentialNo('QR'), (b.note ?? '').slice(0, 300)] : [user.id, product.id, product.marketId, 'complimentary', product.currency, credentialNo('QC'), (b.note ?? '').slice(0, 300), null, days]))[0]!;
    const email = (await tx.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [user.id]))[0]!.email;
    await tx.query(`INSERT INTO membership_holders (membership_id, email, role, consent, user_id, credential_no) VALUES ($1, $2, 'primary', true, $3, $4)`, [m.id, email, user.id, credentialNo('QH')]);
    await event(tx, m.id, approving ? 'approved' : 'complimentary', approving ? `Approved for ${product.name}; the member can now pay.` : `Complimentary ${product.name} for ${days} days.${b.note ? ` ${b.note}` : ''}`, staffId);
    await audit(tx, staffId, approving ? 'membership.approved' : 'membership.complimentary', 'membership', m.id, { product: product.key, days });
    await notifyUser(tx, user.id, approving ? `You are approved for ${product.name}. Complete your membership under Membership.` : `You have been given ${product.name}, with our compliments.`);
    return m.id;
  });
  return toHeld(db, (await db.query(`${HELD_SQL} WHERE m.id = $1`, [id]))[0]!);
}

export async function setMembershipStatus(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<HeldMembership> {
  const staffId = staffOnly(ctx);
  const b = (body ?? {}) as { status?: string; note?: string };
  if (!['suspended', 'active', 'cancelled', 'rejected', 'under_review', 'interview_scheduled', 'approved'].includes(b.status ?? '')) throw validation([{ path: ['status'], message: 'Suspend, reinstate, cancel, review, interview, approve or reject' }]);
  if (b.status === 'approved' && !isApprover(ctx) && !ctx.staffRoles.includes('concierge')) throw forbidden('Approval is for management or the membership desk.');
  const row = UUID.test(id) ? (await db.query(`UPDATE memberships SET status = $2, note = coalesce(nullif($3, ''), note), cancelled_at = CASE WHEN $2 = 'cancelled' THEN now() ELSE cancelled_at END, updated_at = now() WHERE id = $1 RETURNING id, user_id`, [id, b.status, (b.note ?? '').slice(0, 300)]))[0] : undefined;
  if (!row) throw notFound('There is no such membership.');
  await event(db, id, b.status!, b.note ?? '', staffId);
  await audit(db, staffId, `membership.${b.status}`, 'membership', id, { note: b.note });
  const told: Record<string, string> = { approved: 'You are approved. Complete your membership under Membership.', interview_scheduled: 'The Quintara team would like a short conversation; we will be in touch to arrange it.', rejected: 'Thank you for applying. On this occasion we are unable to offer this membership.' };
  if (told[b.status!]) await notifyUser(db, row.user_id as string, `${told[b.status!]}${b.note ? ` ${b.note}` : ''}`);
  return toHeld(db, (await db.query(`${HELD_SQL} WHERE m.id = $1`, [id]))[0]!);
}

/** A person's whole membership record, for the console: memberships, events, wallet, payments, charter, entitlements. */
export async function memberRecord(db: Queryable, ctx: RequestContext, userId: string) {
  staffOnly(ctx);
  if (!UUID.test(userId)) throw notFound('There is no such person.');
  const u = (await db.query(`SELECT u.id, u.email, u.created_at, coalesce(p.full_name, g.full_name, '') AS name FROM users u LEFT JOIN profiles p ON p.user_id = u.id LEFT JOIN guest_accounts g ON g.user_id = u.id WHERE u.id = $1`, [userId]))[0];
  if (!u) throw notFound('There is no such person.');
  const memberships = await Promise.all((await heldBy(db, userId, true)).map((r) => toHeld(db, r)));
  const events = await db.query(`SELECT e.kind, e.note, e.created_at, p.name AS product FROM membership_events e JOIN memberships m ON m.id = e.membership_id JOIN membership_products p ON p.id = m.product_id WHERE m.user_id = $1 ORDER BY e.created_at DESC LIMIT 60`, [userId]);
  const payments = await db.query(`SELECT purpose, amount_minor, refunded_minor, currency_code, status, paid_at, created_at FROM payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40`, [userId]);
  const charter = (await db.query('SELECT charter_no, granted_at, complimentary_until, note FROM charter_designations WHERE user_id = $1', [userId]))[0];
  const conversion = await conversionCredit(db, userId);
  return {
    user: { id: u.id as string, email: u.email as string, name: u.name as string, since: iso(u.created_at)! }, memberships,
    events: events.map((e) => ({ kind: e.kind as string, note: e.note as string, at: iso(e.created_at)!, product: e.product as string })),
    payments: payments.map((p) => ({ purpose: p.purpose as string, amountMinor: Number(p.amount_minor), refundedMinor: Number(p.refunded_minor), currency: String(p.currency_code).trim(), status: p.status as string, at: iso(p.paid_at ?? p.created_at)! })),
    wallet: await wallet(db, userId), entitlements: await entitlementsFor(db, userId, ctx.marketId),
    charter: charter ? { charterNo: charter.charter_no as string, since: iso(charter.granted_at)!, complimentaryUntil: iso(charter.complimentary_until), note: charter.note as string } : null,
    conversion,
  };
}

/**
 * The conversion incentive: a Passport member who is admitted to annual Private membership within the set number of
 * days of their Passport ending may receive a share of their last Passport fee towards it. Applied by staff on
 * approval (as a discount), and only while management has made the incentive active.
 */
export async function conversionCredit(db: Queryable, userId: string): Promise<{ eligible: boolean; amountMinor: number; currency: string; active: boolean; why: string }> {
  const s = (await db.query('SELECT conversion_pct, conversion_days, conversion_status FROM membership_settings'))[0]!;
  const last = (await db.query(`SELECT m.price_minor - m.discount_minor - m.carried_minor AS paid, m.currency_code, m.ends_at FROM memberships m JOIN membership_products p ON p.id = m.product_id
    WHERE m.user_id = $1 AND p.category = 'passport' AND m.status IN ('active', 'expiring', 'expired') ORDER BY m.ends_at DESC LIMIT 1`, [userId]))[0];
  if (!last) return { eligible: false, amountMinor: 0, currency: 'ZAR', active: s.conversion_status === 'active', why: 'No Passport membership.' };
  const within = Date.now() - new Date(last.ends_at as string).getTime() <= Number(s.conversion_days) * DAY;
  return { eligible: within, amountMinor: within ? Math.round(Number(last.paid) * Number(s.conversion_pct) / 100) : 0, currency: String(last.currency_code).trim(), active: s.conversion_status === 'active',
    why: within ? `Up to ${s.conversion_pct}% of the last Passport fee, if admitted within ${s.conversion_days} days of it ending.` : `The Passport ended more than ${s.conversion_days} days ago.` };
}
export async function updateSettings(db: Db, ctx: RequestContext, body: unknown) {
  const staffId = staffOnly(ctx);
  if (!isApprover(ctx)) throw forbidden('Only management sets commercial incentives.');
  const b = (body ?? {}) as { conversionPct?: number; conversionDays?: number; conversionStatus?: string };
  await db.query(`UPDATE membership_settings SET conversion_pct = coalesce($1, conversion_pct), conversion_days = coalesce($2, conversion_days), conversion_status = coalesce($3, conversion_status), updated_by = $4, updated_at = now()`,
    [typeof b.conversionPct === 'number' ? Math.min(100, Math.max(0, Math.round(b.conversionPct))) : null, typeof b.conversionDays === 'number' ? Math.min(365, Math.max(0, Math.round(b.conversionDays))) : null, b.conversionStatus === 'active' || b.conversionStatus === 'draft' ? b.conversionStatus : null, staffId]);
  await audit(db, staffId, 'membership.settings', 'membership_settings', null, b);
  return getSettings(db, ctx);
}
export async function getSettings(db: Queryable, ctx: RequestContext) {
  staffOnly(ctx);
  const s = (await db.query('SELECT conversion_pct, conversion_days, conversion_status, updated_at FROM membership_settings'))[0]!;
  return { conversionPct: Number(s.conversion_pct), conversionDays: Number(s.conversion_days), conversionStatus: s.conversion_status as string, updatedAt: iso(s.updated_at), canApprove: isApprover(ctx) };
}

/* ---------- Privacy ---------- */

export async function exportMembershipData(db: Queryable, userId: string): Promise<Record<string, unknown>> {
  const [memberships, credits, charter] = await Promise.all([
    db.query(`SELECT p.name, m.status, m.starts_at, m.ends_at, m.group_kind, m.price_minor, m.discount_minor, m.currency_code, m.credential_no, m.destination, m.arrival_date, m.departure_date, m.created_at FROM memberships m JOIN membership_products p ON p.id = m.product_id WHERE m.user_id = $1 ORDER BY m.created_at`, [userId]),
    db.query('SELECT kind, amount_minor, currency_code, expires_at, reference, note, created_at FROM credit_ledger WHERE user_id = $1 ORDER BY created_at', [userId]),
    db.query('SELECT charter_no, granted_at, complimentary_until FROM charter_designations WHERE user_id = $1', [userId]),
  ]);
  return { quintaraMemberships: memberships, lifestyleCredits: credits, charterDesignation: charter[0] ?? null };
}
/** On erasure: the person's memberships and credits go; payment records stay (without them) for the accounts. */
export async function eraseMembershipData(tx: Queryable, userId: string): Promise<void> {
  await tx.query('DELETE FROM membership_holders WHERE user_id = $1 OR lower(email) = (SELECT lower(email) FROM users WHERE id = $1)', [userId]);
  await tx.query('UPDATE payments SET membership_id = NULL WHERE membership_id IN (SELECT id FROM memberships WHERE user_id = $1)', [userId]);
  await tx.query('DELETE FROM partner_redemptions WHERE user_id = $1', [userId]);
  await tx.query('DELETE FROM credit_ledger WHERE user_id = $1', [userId]);
  for (const t of ['memberships', 'entitlement_overrides', 'entitlement_usage', 'charter_designations']) await tx.query(`DELETE FROM ${t} WHERE user_id = $1`, [userId]);
}

/**
 * Applying for Private Residency: recorded as an application for the team to review. Nothing is charged; once staff
 * approve it, the person can pay for it under Membership.
 */
export async function applyForResidency(db: Db, ctx: RequestContext, body: unknown): Promise<HeldMembership> {
  if (!ctx.userId) throw unauthenticated();
  const b = (body ?? {}) as { productId?: string; arrivalDate?: string; departureDate?: string; purpose?: string; note?: string };
  const product = await productById(db, b.productId ?? '');
  if (product.category !== 'private_residency') throw validation([{ path: ['productId'], message: 'Choose a Private Residency package' }]);
  if (!(await released(db, ctx, 'membership_catalogue'))) throw conflict('Private Residency applications are not open yet.');
  const ok = (d?: string) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!ok(b.arrivalDate) || !ok(b.departureDate) || b.departureDate! < b.arrivalDate!) throw validation([{ path: ['arrivalDate'], message: 'Give your arrival and departure dates' }]);
  if ((await db.query(`SELECT 1 FROM memberships WHERE user_id = $1 AND product_id = $2 AND status IN ('application_submitted', 'under_review', 'interview_scheduled', 'approved')`, [ctx.userId, product.id]))[0]) throw conflict('You have already applied for this.');
  const id = await db.tx(async (tx) => {
    const email = (await tx.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [ctx.userId]))[0]!.email;
    const m = (await tx.query<{ id: string }>(`INSERT INTO memberships (user_id, product_id, market_id, status, price_minor, currency_code, credential_no, arrival_date, departure_date, note)
      VALUES ($1, $2, $3, 'application_submitted', 0, $4, $5, $6, $7, $8) RETURNING id`, [ctx.userId, product.id, product.marketId, product.currency, credentialNo('QR'), b.arrivalDate, b.departureDate, `${(b.purpose ?? '').slice(0, 200)}${b.note ? `: ${b.note.slice(0, 600)}` : ''}`]))[0]!;
    await tx.query(`INSERT INTO membership_holders (membership_id, email, role, consent, user_id, credential_no) VALUES ($1, $2, 'primary', true, $3, $4)`, [m.id, email, ctx.userId, credentialNo('QR')]);
    await event(tx, m.id, 'application_submitted', 'Application received.', ctx.userId);
    await notifyUser(tx, ctx.userId!, `Thank you. Your application for ${product.name} is with the Quintara team; we will be in touch.`);
    return m.id;
  });
  return toHeld(db, (await db.query(`${HELD_SQL} WHERE m.id = $1`, [id]))[0]!);
}

/** Staff: the applications waiting (Private Residency), for review. */
export async function listApplications(db: Queryable, ctx: RequestContext) {
  staffOnly(ctx);
  return (await db.query(`SELECT m.id, m.status, m.arrival_date, m.departure_date, m.note, m.created_at, p.name AS product, u.email, coalesce(pr.full_name, g.full_name, '') AS name, u.id AS user_id
    FROM memberships m JOIN membership_products p ON p.id = m.product_id JOIN users u ON u.id = m.user_id LEFT JOIN profiles pr ON pr.user_id = u.id LEFT JOIN guest_accounts g ON g.user_id = u.id
    WHERE m.market_id = $1 AND m.status IN ('application_submitted', 'under_review', 'interview_scheduled', 'approved') ORDER BY m.created_at`, [ctx.marketId]))
    .map((r) => ({ id: r.id as string, userId: r.user_id as string, status: r.status as HeldStatus, product: r.product as string, email: r.email as string, name: r.name as string, arrivalDate: dateOnly(r.arrival_date), departureDate: dateOnly(r.departure_date), note: r.note as string, at: iso(r.created_at)! }));
}
