/**
 * The commercial side of the membership ecosystem: campaigns and promotional codes, distribution partners and their
 * commissions, corporate accounts and seats, partner offers by membership category (with scanning and credit
 * redemption at the partner), and the executive dashboard. Every commercial term needs management's approval.
 */
import { affiliateInputSchema, campaignInputSchema, corporateEnquirySchema, MEMBERSHIP_CATEGORY_COPY, partnerOfferSchema } from '@quintara/domain';
import type { Affiliate, Campaign, CorporateAccount, CredentialCheck, MembershipCategory, MembershipDashboard, PartnerOffer } from '@quintara/domain';
import { audit, requireStaff, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable, Row } from './db.ts';
import { conflict, forbidden, notFound, unauthenticated, validation } from './errors.ts';
import { isApprover, redeemCredits, verifyCredential } from './memberships.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const staffOnly = (ctx: RequestContext) => requireStaff(ctx, 'admin.members.manage');
// Corporate accounts are also the Head of Partnerships' to win and manage.
const corporateStaff = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.members.manage', 'admin.commercial.manage']);

/* ---------- Campaigns ---------- */

const toCampaign = (r: Row): Campaign => ({
  id: r.id as string, name: r.name as string, code: (r.code as string | null) ?? null, kind: r.kind as Campaign['kind'], value: Number(r.value), categories: (r.categories as MembershipCategory[]) ?? [], productKeys: (r.product_keys as string[]) ?? [],
  startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), maxUses: r.max_uses === null ? null : Number(r.max_uses), uses: Number(r.uses), status: r.status as Campaign['status'], partnerFunded: Boolean(r.partner_funded), affiliateId: (r.affiliate_id as string | null) ?? null, approvedAt: iso(r.approved_at),
});
export async function listCampaigns(db: Queryable, ctx: RequestContext) {
  staffOnly(ctx);
  return { campaigns: (await db.query('SELECT * FROM membership_campaigns WHERE market_id = $1 ORDER BY created_at DESC', [ctx.marketId])).map(toCampaign), canApprove: isApprover(ctx) };
}
export async function saveCampaign(db: Db, ctx: RequestContext, id: string | null, body: unknown): Promise<Campaign> {
  const staffId = staffOnly(ctx);
  const parsed = campaignInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const c = parsed.data;
  if (c.kind === 'percent_off' && c.value > 100) throw validation([{ path: ['value'], message: 'A percentage up to 100' }]);
  if (c.code && (await db.query('SELECT 1 FROM membership_campaigns WHERE upper(code) = $1 AND id <> coalesce($2::uuid, gen_random_uuid())', [c.code, id]))[0]) throw conflict('That code is already in use.');
  const values = [c.name, c.code, c.kind, c.value, c.categories, c.productKeys, c.startsAt, c.endsAt, c.maxUses, c.partnerFunded, c.affiliateId];
  // Any change to a campaign returns it to draft, for approval again.
  const row = id
    ? (await db.query(`UPDATE membership_campaigns SET name = $1, code = $2, kind = $3, value = $4, categories = $5, product_keys = $6, starts_at = $7, ends_at = $8, max_uses = $9, partner_funded = $10, affiliate_id = $11, status = 'draft', approved_at = NULL, approved_by = NULL WHERE id = $12 AND market_id = $13 RETURNING *`, [...values, id, ctx.marketId]))[0]
    : (await db.query(`INSERT INTO membership_campaigns (name, code, kind, value, categories, product_keys, starts_at, ends_at, max_uses, partner_funded, affiliate_id, market_id, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`, [...values, ctx.marketId, staffId]))[0];
  if (!row) throw notFound('There is no such campaign.');
  await audit(db, staffId, id ? 'campaign.updated' : 'campaign.created', 'membership_campaign', row.id as string, { kind: c.kind, value: c.value });
  return toCampaign(row);
}
export async function setCampaignStatus(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<Campaign> {
  const staffId = staffOnly(ctx);
  if (!isApprover(ctx)) throw forbidden('Only management approves campaigns.');
  const to = (body as { status?: string } | null)?.status;
  if (!['draft', 'approved', 'active', 'retired'].includes(to ?? '')) throw validation([{ path: ['status'], message: 'Draft, approved, active or retired' }]);
  const row = UUID.test(id) ? (await db.query(`UPDATE membership_campaigns SET status = $2, approved_by = CASE WHEN $2 IN ('approved', 'active') THEN coalesce(approved_by, $3::uuid) ELSE approved_by END, approved_at = CASE WHEN $2 IN ('approved', 'active') THEN coalesce(approved_at, now()) ELSE approved_at END WHERE id = $1 AND market_id = $4 RETURNING *`, [id, to, staffId, ctx.marketId]))[0] : undefined;
  if (!row) throw notFound('There is no such campaign.');
  await audit(db, staffId, `campaign.${to}`, 'membership_campaign', id);
  return toCampaign(row);
}

/* ---------- Distribution partners (affiliates) ---------- */

export async function listAffiliates(db: Queryable, ctx: RequestContext, webUrl: string): Promise<{ affiliates: Affiliate[]; canApprove: boolean }> {
  staffOnly(ctx);
  const rows = await db.query(`SELECT a.*, count(c.id) FILTER (WHERE c.status <> 'void') AS sales, coalesce(sum(c.sale_minor) FILTER (WHERE c.status <> 'void'), 0) AS revenue,
      coalesce(sum(c.commission_minor) FILTER (WHERE c.status <> 'void'), 0) AS commission, coalesce(sum(c.commission_minor) FILTER (WHERE c.status IN ('pending', 'approved')), 0) AS outstanding
    FROM membership_affiliates a LEFT JOIN affiliate_commissions c ON c.affiliate_id = a.id WHERE a.market_id = $1 GROUP BY a.id ORDER BY a.created_at DESC`, [ctx.marketId]);
  return {
    affiliates: rows.map((r) => ({ id: r.id as string, name: r.name as string, kind: r.kind as Affiliate['kind'], code: r.code as string, email: r.email as string, commissionType: r.commission_type as Affiliate['commissionType'], commissionValue: Number(r.commission_value),
      status: r.status as Affiliate['status'], link: `${webUrl}/membership?ref=${encodeURIComponent(r.code as string)}`, sales: Number(r.sales), revenueMinor: Number(r.revenue), commissionMinor: Number(r.commission), outstandingMinor: Number(r.outstanding) })),
    canApprove: isApprover(ctx),
  };
}
export async function saveAffiliate(db: Db, ctx: RequestContext, id: string | null, body: unknown) {
  const staffId = staffOnly(ctx);
  const parsed = affiliateInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const a = parsed.data;
  if (a.commissionType === 'percent' && a.commissionValue > 50) throw validation([{ path: ['commissionValue'], message: 'At most 50%' }]);
  if ((await db.query('SELECT 1 FROM membership_affiliates WHERE upper(code) = $1 AND id <> coalesce($2::uuid, gen_random_uuid())', [a.code, id]))[0]) throw conflict('That code is already in use.');
  const row = id
    ? (await db.query(`UPDATE membership_affiliates SET name = $1, kind = $2, code = $3, email = $4, commission_type = $5, commission_value = $6, status = CASE WHEN $8::boolean THEN status ELSE 'draft' END WHERE id = $7 RETURNING id`, [a.name, a.kind, a.code, a.email, a.commissionType, a.commissionValue, id, isApprover(ctx)]))[0]
    : (await db.query(`INSERT INTO membership_affiliates (name, kind, code, email, commission_type, commission_value, market_id, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, [a.name, a.kind, a.code, a.email, a.commissionType, a.commissionValue, ctx.marketId, staffId]))[0];
  if (!row) throw notFound('There is no such partner.');
  await audit(db, staffId, id ? 'affiliate.updated' : 'affiliate.created', 'membership_affiliate', row.id as string, a);
  return { id: row.id as string };
}
export async function setAffiliateStatus(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const staffId = staffOnly(ctx);
  if (!isApprover(ctx)) throw forbidden('Only management activates distribution partners and their commission.');
  const to = (body as { status?: string } | null)?.status;
  if (!['draft', 'active', 'suspended'].includes(to ?? '')) throw validation([{ path: ['status'], message: 'Draft, active or suspended' }]);
  if (!UUID.test(id) || !(await db.query('UPDATE membership_affiliates SET status = $2 WHERE id = $1 RETURNING id', [id, to]))[0]) throw notFound('There is no such partner.');
  await audit(db, staffId, `affiliate.${to}`, 'membership_affiliate', id);
}
/** The commission statement: each sale, and approving or recording payment of what is due. */
export async function affiliateStatement(db: Queryable, ctx: RequestContext, id: string) {
  staffOnly(ctx);
  if (!UUID.test(id)) throw notFound('There is no such partner.');
  return (await db.query(`SELECT c.id, c.sale_minor, c.commission_minor, c.currency_code, c.status, c.created_at, c.paid_at, p.name AS product FROM affiliate_commissions c JOIN memberships m ON m.id = c.membership_id JOIN membership_products p ON p.id = m.product_id WHERE c.affiliate_id = $1 ORDER BY c.created_at DESC`, [id]))
    .map((r) => ({ id: r.id as string, product: r.product as string, saleMinor: Number(r.sale_minor), commissionMinor: Number(r.commission_minor), currency: String(r.currency_code).trim(), status: r.status as string, at: iso(r.created_at)!, paidAt: iso(r.paid_at) }));
}
export async function setCommission(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const staffId = staffOnly(ctx);
  if (!isApprover(ctx)) throw forbidden('Only management approves commission payouts.');
  const to = (body as { status?: string } | null)?.status;
  if (!['approved', 'paid', 'void'].includes(to ?? '')) throw validation([{ path: ['status'], message: 'Approve, mark paid or void' }]);
  if (!UUID.test(id) || !(await db.query(`UPDATE affiliate_commissions SET status = $2, paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE paid_at END WHERE id = $1 AND status <> 'paid' RETURNING id`, [id, to]))[0]) throw conflict('This commission cannot be changed.');
  await audit(db, staffId, `commission.${to}`, 'affiliate_commission', id);
}

/* ---------- Corporate ---------- */

/** A company's enquiry, from the public page. Recorded for the team; nothing is promised. */
export async function corporateEnquiry(db: Db, ctx: RequestContext, body: unknown): Promise<{ received: true }> {
  const parsed = corporateEnquirySchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const e = parsed.data;
  await db.query(`INSERT INTO corporate_accounts (market_id, name, contact_name, billing_email, seats, notes, status) VALUES ($1, $2, $3, $4, $5, $6, 'enquiry')`, [ctx.marketId, e.company, e.name, e.email, e.people, e.needs]);
  await audit(db, ctx.userId, 'corporate.enquiry', 'corporate_account', null, { company: e.company, people: e.people });
  return { received: true };
}
export async function listCorporate(db: Queryable, ctx: RequestContext): Promise<CorporateAccount[]> {
  corporateStaff(ctx);
  const rows = await db.query(`SELECT a.*, p.name AS product_name, (SELECT count(*) FROM corporate_seats s WHERE s.account_id = a.id) AS used FROM corporate_accounts a LEFT JOIN membership_products p ON p.id = a.product_id WHERE a.market_id = $1 ORDER BY a.created_at DESC`, [ctx.marketId]);
  const out: CorporateAccount[] = [];
  for (const r of rows) {
    const seats = await db.query('SELECT email, name, membership_id, assigned_at FROM corporate_seats WHERE account_id = $1 ORDER BY assigned_at', [r.id]);
    out.push({ id: r.id as string, name: r.name as string, billingEmail: r.billing_email as string, productId: (r.product_id as string | null) ?? null, productName: (r.product_name as string | null) ?? null, seats: Number(r.seats), seatsUsed: Number(r.used),
      priceMinor: r.price_minor === null ? null : Number(r.price_minor), currency: 'ZAR', status: r.status as CorporateAccount['status'], notes: r.notes as string, createdAt: iso(r.created_at)!,
      seatList: seats.map((s) => ({ email: s.email as string, name: s.name as string, membershipId: (s.membership_id as string | null) ?? null, assignedAt: iso(s.assigned_at)! })) });
  }
  return out;
}
export async function updateCorporate(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const staffId = corporateStaff(ctx);
  const b = (body ?? {}) as { status?: string; productId?: string | null; seats?: number; priceMinor?: number | null; notes?: string };
  if (b.status === 'active' && !isApprover(ctx)) throw forbidden('Only management activates a corporate agreement.');
  const row = UUID.test(id) ? (await db.query(`UPDATE corporate_accounts SET status = coalesce($2, status), product_id = coalesce($3, product_id), seats = coalesce($4, seats), price_minor = CASE WHEN $5::boolean THEN $6 ELSE price_minor END, notes = coalesce($7, notes) WHERE id = $1 RETURNING id`,
    [id, ['enquiry', 'proposed', 'active', 'suspended', 'closed'].includes(b.status ?? '') ? b.status : null, b.productId && UUID.test(b.productId) ? b.productId : null, typeof b.seats === 'number' ? Math.max(0, Math.round(b.seats)) : null, b.priceMinor !== undefined, b.priceMinor ?? null, b.notes ?? null]))[0] : undefined;
  if (!row) throw notFound('There is no such account.');
  await audit(db, staffId, 'corporate.updated', 'corporate_account', id, b);
}
/** Gives a seat to an employee: a corporate membership in their name, billed centrally (recorded, not charged here). */
export async function assignSeat(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const staffId = staffOnly(ctx);
  const b = (body ?? {}) as { email?: string; name?: string; days?: number };
  const email = (b.email ?? '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw validation([{ path: ['email'], message: 'Enter an email address' }]);
  await db.tx(async (tx) => {
    const a = UUID.test(id) ? (await tx.query(`SELECT a.*, (SELECT count(*) FROM corporate_seats s WHERE s.account_id = a.id) AS used FROM corporate_accounts a WHERE a.id = $1 FOR UPDATE`, [id]))[0] : undefined;
    if (!a) throw notFound('There is no such account.');
    if (a.status !== 'active' || !a.product_id) throw conflict('Activate the account and choose its membership first.');
    if (Number(a.used) >= Number(a.seats)) throw conflict('Every seat is taken. Add seats first.');
    const product = (await tx.query('SELECT id, currency_code, duration_days FROM membership_products WHERE id = $1', [a.product_id]))[0]!;
    const user = (await tx.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1 AND deleted_at IS NULL', [email]))[0];
    const owner = user?.id ?? a.admin_user_id ?? staffId;
    const days = Math.min(Math.max(Math.round(b.days ?? Number(product.duration_days ?? 30)), 1), 3650);
    const cred = `QB-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    const m = (await tx.query<{ id: string }>(`INSERT INTO memberships (user_id, product_id, market_id, status, starts_at, ends_at, price_minor, currency_code, credential_no, source, corporate_id, note)
      VALUES ($1, $2, $3, 'active', now(), now() + make_interval(days => $4), coalesce($5, 0), $6, $7, 'corporate', $8, $9) RETURNING id`, [owner, a.product_id, a.market_id, days, a.price_minor, product.currency_code, cred, id, `Seat for ${email}`]))[0]!;
    await tx.query(`INSERT INTO membership_holders (membership_id, email, name, role, consent, user_id, credential_no) VALUES ($1, $2, $3, 'primary', true, $4, $5)`, [m.id, email, (b.name ?? '').slice(0, 120), user?.id ?? null, `${cred}-1`]);
    await tx.query(`INSERT INTO corporate_seats (account_id, email, name, membership_id) VALUES ($1, $2, $3, $4)`, [id, email, (b.name ?? '').slice(0, 120), m.id]);
    if (user) await tx.query(`INSERT INTO notifications (user_id, category, title) VALUES ($1, 'membership_update', $2)`, [user.id, `${a.name as string} has given you a Quintara membership. Your card is under Membership.`]);
    await audit(tx, staffId, 'corporate.seat_assigned', 'corporate_account', id, { email });
  });
}

/* ---------- Partner offers, scanning and redemption ---------- */

async function portalPartner(db: Queryable, ctx: RequestContext, partnerId: string): Promise<void> {
  if (!ctx.userId) throw unauthenticated();
  if (ctx.staffRoles.length) return;
  if (!UUID.test(partnerId) || !(await db.query('SELECT 1 FROM partner_portal_users WHERE user_id = $1 AND partner_id = $2', [ctx.userId, partnerId]))[0]) throw notFound('There is no such partner in your portal.');
}
const toOffer = (r: Row): PartnerOffer => ({ id: r.id as string, partnerId: r.partner_id as string, partnerName: (r.partner_name as string) ?? '', title: r.title as string, detail: r.detail as string, categories: (r.categories as MembershipCategory[]) ?? [], benefit: r.benefit as PartnerOffer['benefit'], value: r.value === null ? null : Number(r.value), usageLimit: r.usage_limit === null ? null : Number(r.usage_limit), startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), status: r.status as PartnerOffer['status'], redemptions: Number(r.redemptions ?? 0) });
const OFFER_SQL = `SELECT o.*, p.name AS partner_name, (SELECT count(*) FROM partner_redemptions x WHERE x.offer_id = o.id) AS redemptions FROM partner_member_offers o JOIN partners p ON p.id = o.partner_id`;

export async function partnerOffers(db: Queryable, ctx: RequestContext, partnerId: string): Promise<{ offers: PartnerOffer[]; redemptions: { at: string; title: string; amountMinor: number; reference: string }[]; creditsRedeemedMinor: number }> {
  await portalPartner(db, ctx, partnerId);
  const offers = (await db.query(`${OFFER_SQL} WHERE o.partner_id = $1 ORDER BY o.created_at DESC`, [partnerId])).map(toOffer);
  const red = await db.query(`SELECT x.created_at, x.amount_minor, x.reference, o.title FROM partner_redemptions x LEFT JOIN partner_member_offers o ON o.id = x.offer_id WHERE x.partner_id = $1 ORDER BY x.created_at DESC LIMIT 50`, [partnerId]);
  return { offers, redemptions: red.map((r) => ({ at: iso(r.created_at)!, title: (r.title as string) ?? 'Lifestyle credits', amountMinor: Number(r.amount_minor), reference: r.reference as string })), creditsRedeemedMinor: red.reduce((a, r) => a + Number(r.amount_minor), 0) };
}
/** A partner proposes an offer for members of chosen categories. It goes live once Quintara approves it. */
export async function createPartnerOffer(db: Db, ctx: RequestContext, partnerId: string, body: unknown): Promise<PartnerOffer> {
  await portalPartner(db, ctx, partnerId);
  const parsed = partnerOfferSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const o = parsed.data;
  const row = (await db.query(`INSERT INTO partner_member_offers (partner_id, title, detail, categories, benefit, value, usage_limit, starts_at, ends_at, created_by, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending') RETURNING id`,
    [partnerId, o.title, o.detail, o.categories, o.benefit, o.value, o.usageLimit, o.startsAt, o.endsAt, ctx.userId]))[0]!;
  await audit(db, ctx.userId, 'partner_offer.proposed', 'partner', partnerId, { title: o.title });
  return toOffer((await db.query(`${OFFER_SQL} WHERE o.id = $1`, [row.id]))[0]!);
}
export async function listOffersForStaff(db: Queryable, ctx: RequestContext): Promise<PartnerOffer[]> {
  requireStaffAny(ctx, ['admin.providers.manage', 'admin.members.manage']);
  return (await db.query(`${OFFER_SQL} ORDER BY (o.status = 'pending') DESC, o.created_at DESC LIMIT 200`)).map(toOffer);
}
export async function decideOffer(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const staffId = requireStaffAny(ctx, ['admin.providers.manage', 'admin.members.manage']);
  const to = (body as { status?: string } | null)?.status;
  if (!['active', 'paused', 'declined'].includes(to ?? '')) throw validation([{ path: ['status'], message: 'Approve, pause or decline' }]);
  if (!UUID.test(id) || !(await db.query('UPDATE partner_member_offers SET status = $2 WHERE id = $1 RETURNING id', [id, to]))[0]) throw notFound('There is no such offer.');
  await audit(db, staffId, `partner_offer.${to}`, 'partner_member_offer', id);
}

/** A partner scans a member's card. Only what is needed to serve them comes back. */
export async function partnerVerify(db: Queryable, ctx: RequestContext, partnerId: string, body: unknown): Promise<CredentialCheck> {
  await portalPartner(db, ctx, partnerId);
  const token = String((body as { token?: unknown } | null)?.token ?? '');
  const { userId: _ignored, ...check } = await verifyCredential(db, token, partnerId);
  void _ignored;
  return check;
}
/** The partner records a redemption: an offer used, and/or lifestyle credits taken in payment. */
export async function partnerRedeem(db: Db, ctx: RequestContext, partnerId: string, body: unknown): Promise<{ ok: true; creditsMinor: number }> {
  await portalPartner(db, ctx, partnerId);
  const b = (body ?? {}) as { token?: string; offerId?: string; creditsMinor?: number; reference?: string };
  const check = await verifyCredential(db, String(b.token ?? ''), partnerId);
  if (!check.valid || !check.userId) throw conflict(check.reason ?? 'This card is not valid.');
  const offer = b.offerId ? check.offers?.find((o) => o.id === b.offerId) : undefined;
  if (b.offerId && !offer) throw conflict('That offer does not apply to this member.');
  if (offer) {
    const limit = (await db.query('SELECT usage_limit FROM partner_member_offers WHERE id = $1', [offer.id]))[0]?.usage_limit;
    const used = Number((await db.query('SELECT count(*) AS n FROM partner_redemptions WHERE offer_id = $1 AND user_id = $2', [offer.id, check.userId]))[0]!.n);
    if (limit !== null && limit !== undefined && used >= Number(limit)) throw conflict('This member has already used this offer.');
  }
  const credits = Math.round(Number(b.creditsMinor ?? 0));
  const entries = credits > 0 ? await redeemCredits(db, check.userId, credits, { reference: (b.reference ?? '').slice(0, 120), note: 'Redeemed at partner', partnerId, actor: ctx.userId }) : [];
  await db.query(`INSERT INTO partner_redemptions (partner_id, offer_id, user_id, credit_id, amount_minor, reference, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [partnerId, offer?.id ?? null, check.userId, entries[0]?.id ?? null, credits, (b.reference ?? '').slice(0, 120), ctx.userId]);
  return { ok: true, creditsMinor: credits };
}

/* ---------- The executive membership dashboard ---------- */

export async function dashboard(db: Queryable, ctx: RequestContext): Promise<MembershipDashboard> {
  staffOnly(ctx);
  const n = async (sql: string, p: unknown[] = []) => Number((await db.query(sql, p))[0]?.n ?? 0);
  const ACTIVE = `('active', 'complimentary', 'expiring')`;
  const byCat = await db.query(`SELECT p.category, count(*) AS n FROM memberships m JOIN membership_products p ON p.id = m.product_id WHERE m.status IN ${ACTIVE} GROUP BY p.category`);
  const club = await n(`SELECT count(*) AS n FROM members WHERE status = 'active'`);
  const byCategory: Record<string, number> = Object.fromEntries(byCat.map((r) => [r.category as string, Number(r.n)]));
  byCategory.private = (byCategory.private ?? 0) + club;
  const tiers = await db.query(`SELECT t.name, count(*) AS n FROM members m JOIN membership_tiers t ON t.id = m.tier_id WHERE m.status = 'active' GROUP BY t.name`);
  const pkg = await db.query(`SELECT p.name, count(*) AS n, coalesce(sum(m.price_minor - m.discount_minor - m.carried_minor), 0) AS rev FROM memberships m JOIN membership_products p ON p.id = m.product_id
    WHERE p.category IN ('passport', 'private_residency') AND m.status NOT IN ('awaiting_payment', 'cancelled', 'rejected', 'registered') GROUP BY p.name, p.position ORDER BY p.position`);
  const revenue = await db.query(`SELECT coalesce(sum(amount_minor - refunded_minor) FILTER (WHERE paid_at > now() - interval '30 days'), 0) AS m30, coalesce(sum(amount_minor - refunded_minor) FILTER (WHERE paid_at > date_trunc('year', now())), 0) AS y,
      purpose FROM payments WHERE status IN ('paid', 'refunded') AND purpose IN ('membership', 'membership_renewal', 'membership_pass', 'membership_subscription') GROUP BY purpose`);
  const apps = (await db.query(`SELECT count(*) FILTER (WHERE status IN ('submitted', 'under_review', 'interview', 'payment_pending')) AS open, count(*) FILTER (WHERE status IN ('active', 'payment_pending', 'approved')) AS approved, count(*) FILTER (WHERE status IN ('declined', 'rejected')) AS rejected FROM membership_applications`).catch(() => [{ open: 0, approved: 0, rejected: 0 }]))[0]!;
  const decided = Number(apps.approved) + Number(apps.rejected);
  const passports = await db.query(`SELECT m.starts_at, m.ends_at, m.extends_id FROM memberships m JOIN membership_products p ON p.id = m.product_id WHERE p.category = 'passport' AND m.status NOT IN ('awaiting_payment', 'cancelled', 'rejected')`);
  const extended = passports.filter((p) => p.extends_id).length;
  const arrivals = await db.query(`SELECT coalesce(pr.full_name, g.full_name, u.email) AS name, p.name AS product, coalesce(m.arrival_date, m.starts_at::date) AS arrival FROM memberships m JOIN membership_products p ON p.id = m.product_id JOIN users u ON u.id = m.user_id
    LEFT JOIN profiles pr ON pr.user_id = u.id LEFT JOIN guest_accounts g ON g.user_id = u.id WHERE p.category IN ('passport', 'private_residency') AND m.status IN ('scheduled', 'active') AND coalesce(m.arrival_date, m.starts_at::date) BETWEEN current_date AND current_date + 30 ORDER BY 3 LIMIT 12`);
  const channels = await db.query(`SELECT coalesce(a.name, CASE WHEN m.campaign_id IS NOT NULL THEN 'Campaign' ELSE 'Direct' END) AS name, count(*) AS n FROM memberships m LEFT JOIN membership_affiliates a ON a.id = m.affiliate_id WHERE m.status NOT IN ('awaiting_payment', 'cancelled') GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);
  const countries = await db.query(`SELECT s.social_from AS name, count(*) AS n FROM memberships m JOIN qera_profile_settings s ON s.user_id = m.user_id WHERE s.social_from <> '' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`).catch(() => []);
  const cat = (await db.query(`SELECT count(*) FILTER (WHERE status = 'draft') AS d, count(*) FILTER (WHERE status = 'approved') AS a, count(*) FILTER (WHERE status = 'active') AS l FROM membership_products WHERE market_id = $1`, [ctx.marketId]))[0]!;
  const paidLast = await n(`SELECT count(DISTINCT user_id) AS n FROM payments WHERE status = 'paid' AND purpose IN ('membership', 'membership_renewal', 'membership_pass', 'membership_subscription') AND paid_at > now() - interval '365 days'`);
  const lapsed = await n(`SELECT count(*) AS n FROM memberships WHERE status = 'expired' AND updated_at > now() - interval '90 days'`);
  const renewed = await n(`SELECT count(*) AS n FROM membership_events WHERE kind = 'renewed' AND created_at > now() - interval '90 days'`);
  return {
    registeredUsers: await n(`SELECT count(*) AS n FROM users WHERE deleted_at IS NULL`),
    activeMemberships: Object.values(byCategory).reduce((a, b) => a + b, 0), complimentary: await n(`SELECT count(*) AS n FROM memberships WHERE status = 'complimentary'`) + await n(`SELECT count(*) AS n FROM members m JOIN membership_tiers t ON t.id = m.tier_id WHERE t.is_charter AND m.status = 'active'`),
    paying: paidLast, byCategory, byTier: Object.fromEntries(tiers.map((r) => [r.name as string, Number(r.n)])),
    activePassports: byCategory.passport ?? 0, upcomingArrivals: arrivals.map((r) => ({ name: r.name as string, product: r.product as string, arrival: String(iso(r.arrival)).slice(0, 10) })),
    activeResidency: byCategory.private_residency ?? 0, charterMembers: await n('SELECT count(*) AS n FROM charter_designations'), corporateAccounts: await n(`SELECT count(*) AS n FROM corporate_accounts WHERE status = 'active'`),
    applications: { open: Number(apps.open), approved: Number(apps.approved), rejected: Number(apps.rejected), approvalRate: decided ? Math.round(Number(apps.approved) / decided * 100) : null },
    expiringIn30: await n(`SELECT count(*) AS n FROM memberships WHERE status IN ${ACTIVE} AND ends_at <= now() + interval '30 days'`) + await n(`SELECT count(*) AS n FROM members WHERE status = 'active' AND term_ends_at <= now() + interval '30 days'`),
    renewals30: await n(`SELECT count(*) AS n FROM payments WHERE status = 'paid' AND purpose IN ('membership_renewal', 'membership_subscription') AND paid_at > now() - interval '30 days'`),
    conversions: await n(`SELECT count(*) AS n FROM memberships WHERE upgrades_id IS NOT NULL OR source = 'conversion'`),
    cancellations30: await n(`SELECT count(*) AS n FROM memberships WHERE status = 'cancelled' AND cancelled_at > now() - interval '30 days'`),
    revenue: {
      last30Minor: revenue.reduce((a, r) => a + Number(r.m30), 0), yearMinor: revenue.reduce((a, r) => a + Number(r.y), 0),
      byCategory: Object.fromEntries(revenue.map((r) => [r.purpose === 'membership_pass' ? 'Passport and Residency' : r.purpose === 'membership_subscription' ? 'Plus' : 'Private', Number(r.y)])), currency: 'ZAR',
    },
    retention: renewed + lapsed ? Math.round(renewed / (renewed + lapsed) * 100) : null,
    international: {
      byPackage: pkg.map((r) => ({ name: r.name as string, count: Number(r.n), revenueMinor: Number(r.rev) })), extensionRate: passports.length ? Math.round(extended / passports.length * 100) : null,
      conversionToAnnual: await n(`SELECT count(DISTINCT m.user_id) AS n FROM memberships m JOIN membership_products p ON p.id = m.product_id JOIN members c ON c.user_id = m.user_id WHERE p.category = 'passport' AND c.joined_at > m.starts_at`),
      averageDays: passports.length ? Math.round(passports.reduce((a, p) => a + (new Date(p.ends_at as string).getTime() - new Date(p.starts_at as string).getTime()) / 86_400_000, 0) / passports.length) : null,
      channels: channels.map((r) => ({ name: r.name as string, count: Number(r.n) })), countries: countries.map((r) => ({ name: r.name as string, count: Number(r.n) })),
    },
    catalogue: { draft: Number(cat.d), approved: Number(cat.a), active: Number(cat.l) },
  };
}

/** Members and guests, searchable, with their current membership, for the console. */
export async function searchPeople(db: Queryable, ctx: RequestContext, q: string) {
  staffOnly(ctx);
  const term = `%${q.trim().toLowerCase()}%`;
  return (await db.query(`SELECT u.id, u.email, coalesce(pr.full_name, g.full_name, '') AS name,
      (SELECT p.name FROM memberships m JOIN membership_products p ON p.id = m.product_id WHERE m.user_id = u.id AND m.status IN ('active', 'complimentary', 'expiring') ORDER BY m.created_at DESC LIMIT 1) AS membership,
      (SELECT t.name FROM members c JOIN membership_tiers t ON t.id = c.tier_id WHERE c.user_id = u.id AND c.status = 'active') AS club,
      EXISTS (SELECT 1 FROM charter_designations d WHERE d.user_id = u.id) AS charter
    FROM users u LEFT JOIN profiles pr ON pr.user_id = u.id LEFT JOIN guest_accounts g ON g.user_id = u.id
    WHERE u.deleted_at IS NULL AND (lower(u.email) LIKE $1 OR lower(coalesce(pr.full_name, g.full_name, '')) LIKE $1) AND NOT EXISTS (SELECT 1 FROM staff_accounts s WHERE s.user_id = u.id) ORDER BY u.created_at DESC LIMIT 40`, [term]))
    .map((r) => ({ id: r.id as string, email: r.email as string, name: r.name as string, membership: (r.club as string | null) ? `Quintara Private · ${r.club as string}` : (r.membership as string | null) ?? MEMBERSHIP_CATEGORY_COPY.access.name, charter: Boolean(r.charter) }));
}
