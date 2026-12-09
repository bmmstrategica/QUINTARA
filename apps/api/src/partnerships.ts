/**
 * The Quintara Partnership Network.
 *
 * Organisations register (a personal account, verified by email, without membership), describe themselves, propose one
 * or more partnerships, upload documents and follow each proposal in the Partner Portal. Quintara assesses them in the
 * Admin Console through a ten-stage pipeline, with QÉRA's indicative assessment, due diligence, notes, meetings, terms
 * and agreements. Registration is never approval: only management approves, and only an approved organisation sees the
 * full portal (its partner record, offers, campaigns, bookings, performance and settlements).
 *
 * No duplication: an approved organisation is linked to a row in `partners` (the existing partner tools use it), the
 * Dealmaker's pipeline entry (`com_opportunities`) carries commission, received revenue is recorded once in `com_revenue`,
 * invoices stay in the Finance Centre, contracts in Legal Affairs.
 */
import { createHash } from 'node:crypto';
import {
  assessPartnership, PN_COMMERCIAL_KINDS, PN_COMMERCIAL_LABEL, PN_CRITERIA, PN_DEFAULT_WEIGHTS, PN_DOCUMENT_KINDS, PN_REQUIRED_FOR_SUBMIT, PN_STAGE_FOR_PARTNER, PN_STAGE_LABEL, PN_STAGES,
  pnOrganisationSchema, pnProposalSchema, staffCan, staffCanAny,
} from '@quintara/domain';
import type { PnAssessment, PnCriterion, PnProposalInput, PnStage } from '@quintara/domain';
import { z } from 'zod';
import { audit, requireStaff, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable } from './db.ts';
import { conflict, forbidden, HttpError, notFound, validation } from './errors.ts';
import { seal, unseal } from './finance/service.ts';
import type { Report } from './finance/reports.ts';
import { recordRevenue as recordCommercialRevenue } from './operations.ts';
import { loadSettings } from './qera-gateway/model.ts';
import { costMicro } from './qera-gateway/pricing.ts';
import type { LlmProvider, ProviderName } from './qera-gateway/providers.ts';

type Row = Record<string, unknown>;
type Providers = Partial<Record<ProviderName, LlmProvider>>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.');
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw validation(r.error.issues);
  return r.data;
}
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const json = <T>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;
const docKey = (key: string) => `partnerships|${key}`;

/* ======================= Permissions ======================= */

const VIEW = ['admin.partnerships.view', 'admin.partnerships.manage', 'admin.partnerships.approve'] as const;
const canView = (ctx: RequestContext) => requireStaffAny(ctx, [...VIEW]);
const canManage = (ctx: RequestContext) => requireStaff(ctx, 'admin.partnerships.manage');
const canApprove = (ctx: RequestContext) => requireStaff(ctx, 'admin.partnerships.approve');
const canFinance = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.finance.post']);

function signedIn(ctx: RequestContext): string {
  if (!ctx.userId) throw new HttpError(401, 'Please sign in, or register as a partner, first.');
  return ctx.userId;
}

/* ======================= Notifications ======================= */

async function notifyOrg(db: Queryable, orgId: string, title: string) {
  await db.query(`INSERT INTO notifications (user_id, category, title, link) SELECT user_id, 'partnership', $2, $3::jsonb FROM pn_org_users WHERE org_id = $1`,
    [orgId, title.slice(0, 300), JSON.stringify({ type: 'partnership', id: orgId, href: '/partnerships/portal' })]);
}
async function notifyTeam(db: Queryable, title: string, appId: string, managerId: string | null) {
  // The relationship manager if there is one; otherwise everyone who runs partnerships.
  await db.query(`INSERT INTO notifications (user_id, category, title, link)
    SELECT DISTINCT user_id, 'partnership', $1, $2::jsonb FROM user_roles WHERE ($3::uuid IS NOT NULL AND user_id = $3) OR ($3::uuid IS NULL AND role_key IN ('partnerships'))`,
    [title.slice(0, 300), JSON.stringify({ type: 'partnership', id: appId, href: `/partnerships?app=${appId}` }), managerId]);
}

/* ======================= Shared reads ======================= */

export async function listCategories(db: Queryable, all = false) {
  return (await db.query(`SELECT * FROM pn_categories ${all ? '' : 'WHERE active'} ORDER BY position, name`)).map((r) => ({
    key: r.key as string, name: r.name as string, description: r.description as string, valueProposition: r.value_prop as string, opportunities: (r.opportunities as string[]) ?? [], active: Boolean(r.active), position: Number(r.position),
  }));
}
async function categoryNames(db: Queryable): Promise<Record<string, string>> {
  return Object.fromEntries((await db.query<{ key: string; name: string }>('SELECT key, name FROM pn_categories')).map((r) => [r.key, r.name]));
}
export async function weights(db: Queryable): Promise<Record<PnCriterion, number>> {
  const r = (await db.query<{ value: unknown }>(`SELECT value FROM pn_settings WHERE key = 'weights'`))[0];
  return { ...PN_DEFAULT_WEIGHTS, ...(r ? json<Record<PnCriterion, number>>(r.value) : {}) };
}
async function ddChecklist(db: Queryable): Promise<string[]> {
  const r = (await db.query<{ value: unknown }>(`SELECT value FROM pn_settings WHERE key = 'due_diligence'`))[0];
  return r ? json<string[]>(r.value) : [];
}

const toOrg = (r: Row) => ({
  id: r.id as string, name: r.name as string, description: r.description as string, industry: r.industry as string, registrationNo: r.registration_no as string, vatNo: r.vat_no as string,
  country: r.country as string, city: r.city as string, markets: (r.markets as string[]) ?? [], website: r.website as string, socials: json<Record<string, string>>(r.socials ?? {}),
  repName: r.rep_name as string, repTitle: r.rep_title as string, repEmail: r.rep_email as string, repPhone: r.rep_phone as string, logoDocumentId: (r.logo_document_id as string) ?? null,
  status: r.status as 'registered' | 'approved' | 'suspended' | 'closed', partnerId: (r.partner_id as string) ?? null, managerId: (r.manager_id as string) ?? null, tier: r.tier as string,
  createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
});
const toApp = (r: Row, forPartner = false) => ({
  id: r.id as string, number: r.number as string, orgId: r.org_id as string, title: r.title as string, categories: (r.categories as string[]) ?? [],
  reasons: r.reasons as string, proposal: r.proposal as string, valueForMembers: r.value_for_members as string, expectations: r.expectations as string,
  commercialStructure: r.commercial_structure as string, budgetMinor: num(r.budget_minor), startOn: day(r.start_on), outcomes: r.outcomes as string,
  stage: r.stage as PnStage, stageLabel: forPartner ? PN_STAGE_FOR_PARTNER[r.stage as PnStage] : PN_STAGE_LABEL[r.stage as PnStage],
  infoRequested: (r.info_requested as string) ?? null, submittedAt: iso(r.submitted_at), stageChangedAt: iso(r.stage_changed_at)!, createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
  ...(forPartner ? { decision: (r.decision as string) ?? null } : {
    estimatedValueMinor: Number(r.estimated_value_minor ?? 0), probability: Number(r.probability ?? 0), qeraScore: num(r.qera_score),
    qeraAssessment: r.qera_assessment ? json<PnAssessment>(r.qera_assessment) : null, dueDiligence: json<Record<string, { done: boolean; note: string; by: string | null; at: string }>>(r.due_diligence ?? {}),
    managerId: (r.manager_id as string) ?? null, managerName: (r.manager_name as string) ?? null, opportunityId: (r.opportunity_id as string) ?? null,
    decision: (r.decision as string) ?? null, decisionNote: (r.decision_note as string) ?? null, decidedAt: iso(r.decided_at), orgName: (r.org_name as string) ?? undefined,
    country: (r.country as string) ?? undefined, city: (r.city as string) ?? undefined,
  }),
});

/* ======================= Public ======================= */

export async function publicNetwork(db: Queryable) {
  const active = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pn_organisations WHERE status = 'approved'`))[0]!.n;
  return { categories: await listCategories(db), activePartners: active, process: ['Register your organisation', 'Propose a partnership', 'Assessment by Quintara', 'Discovery and negotiation', 'Agreement and launch'] };
}

/* ======================= The partner (applicant) ======================= */

async function myOrg(db: Queryable, ctx: RequestContext, orgId?: string): Promise<Row> {
  const userId = signedIn(ctx);
  if (orgId !== undefined && !UUID.test(orgId)) throw notFound('There is no such organisation in your portal.');
  const r = (await db.query(`SELECT o.* FROM pn_organisations o JOIN pn_org_users u ON u.org_id = o.id WHERE u.user_id = $1 ${orgId ? 'AND o.id = $2' : ''} ORDER BY o.created_at LIMIT 1`, orgId ? [userId, orgId] : [userId]))[0];
  if (!r) throw notFound('There is no such organisation in your portal.');
  if (r.status === 'closed') throw forbidden('This partner account has been closed. Please contact Quintara.');
  return r;
}

/** The Partner Portal: everything for the signed-in person's organisation. Before approval, only onboarding and proposals. */
export async function portal(db: Queryable, ctx: RequestContext) {
  const userId = signedIn(ctx);
  const orgRow = (await db.query(`SELECT o.* FROM pn_organisations o JOIN pn_org_users u ON u.org_id = o.id WHERE u.user_id = $1 ORDER BY o.created_at LIMIT 1`, [userId]))[0];
  const categories = await listCategories(db);
  if (!orgRow) return { organisation: null, categories, applications: [], messages: [], documents: [], meetings: [], notifications: [], approved: false, partnership: null };
  const org = toOrg(orgRow);
  const approved = org.status === 'approved';
  const applications = (await db.query(`SELECT * FROM pn_applications WHERE org_id = $1 ORDER BY created_at DESC`, [org.id])).map((r) => toApp(r, true));
  const messages = (await db.query(`SELECT m.id, m.application_id, m.from_partner, m.kind, m.body, m.created_at, m.read_at, coalesce(p.full_name, g.full_name, '') AS author
    FROM pn_messages m LEFT JOIN profiles p ON p.user_id = m.author_id LEFT JOIN guest_accounts g ON g.user_id = m.author_id WHERE m.org_id = $1 AND NOT m.internal ORDER BY m.created_at`, [org.id]))
    .map((r) => ({ id: r.id as string, applicationId: (r.application_id as string) ?? null, fromPartner: Boolean(r.from_partner), kind: r.kind as string, body: r.body as string, author: r.from_partner ? (r.author as string) : 'Quintara Partnerships', at: iso(r.created_at)!, read: Boolean(r.read_at) }));
  const documents = (await db.query(`SELECT id, application_id, kind, title, file_name, mime, size_bytes, created_at FROM pn_documents WHERE org_id = $1 AND NOT internal ORDER BY created_at DESC`, [org.id]))
    .map((r) => ({ id: r.id as string, applicationId: (r.application_id as string) ?? null, kind: r.kind as string, title: r.title as string, fileName: r.file_name as string, mime: r.mime as string, sizeBytes: Number(r.size_bytes), at: iso(r.created_at)! }));
  const meetings = (await db.query(`SELECT id, application_id, title, starts_at, minutes, location, status FROM pn_meetings WHERE org_id = $1 AND status <> 'cancelled' ORDER BY starts_at`, [org.id]))
    .map((r) => ({ id: r.id as string, applicationId: (r.application_id as string) ?? null, title: r.title as string, startsAt: iso(r.starts_at)!, minutes: Number(r.minutes), location: r.location as string, status: r.status as string }));
  const notifications = (await db.query(`SELECT id, title, created_at, read_at FROM notifications WHERE user_id = $1 AND category = 'partnership' ORDER BY created_at DESC LIMIT 20`, [userId]))
    .map((r) => ({ id: r.id as string, title: r.title as string, at: iso(r.created_at)!, read: Boolean(r.read_at) }));
  // Restricted until approved: agreements, campaigns, performance and money appear only for an approved partnership.
  let partnership = null;
  if (approved) {
    const agreements = (await db.query(`SELECT id, title, starts_on, ends_on, status, contracted_value_minor, auto_renew FROM pn_agreements WHERE org_id = $1 AND status <> 'draft' ORDER BY starts_on DESC NULLS LAST`, [org.id]))
      .map((r) => ({ id: r.id as string, title: r.title as string, startsOn: day(r.starts_on), endsOn: day(r.ends_on), status: r.status as string, contractedValueMinor: Number(r.contracted_value_minor), autoRenew: Boolean(r.auto_renew) }));
    const terms = (await db.query(`SELECT kind, rate_pct, amount_minor, frequency, settlement FROM pn_commercial_terms WHERE org_id = $1 AND active ORDER BY created_at`, [org.id]))
      .map((r) => ({ kind: r.kind as string, label: PN_COMMERCIAL_LABEL[r.kind as keyof typeof PN_COMMERCIAL_LABEL], ratePct: num(r.rate_pct), amountMinor: num(r.amount_minor), frequency: r.frequency as string, settlement: r.settlement as string }));
    const money = (await db.query(`SELECT id, status, kind, description, amount_minor, on_date, direction, reference FROM pn_revenue WHERE org_id = $1 ORDER BY on_date DESC LIMIT 50`, [org.id]))
      .map((r) => ({ id: r.id as string, status: r.status as string, kind: r.kind as string, description: r.description as string, amountMinor: Number(r.amount_minor), onDate: day(r.on_date)!, direction: r.direction as 'in' | 'out', reference: r.reference as string }));
    const pid = org.partnerId;
    const perf: Row = pid ? (await db.query(`SELECT
        (SELECT count(*)::int FROM partner_bookings WHERE partner_id = $1) AS bookings,
        (SELECT count(*)::int FROM partner_bookings WHERE partner_id = $1 AND status = 'confirmed') AS confirmed,
        (SELECT count(*)::int FROM partner_member_offers WHERE partner_id = $1 AND status = 'active') AS offers,
        (SELECT count(*)::int FROM partner_redemptions r JOIN partner_member_offers o ON o.id = r.offer_id WHERE o.partner_id = $1) AS redemptions,
        (SELECT count(*)::int FROM partner_campaigns WHERE partner_id = $1) AS campaigns`, [pid]).catch(() => [{}]))[0] ?? {} : {};
    const campaigns = pid ? (await db.query(`SELECT id, title, status, created_at FROM partner_campaigns WHERE partner_id = $1 ORDER BY created_at DESC LIMIT 10`, [pid]))
      .map((r) => ({ id: r.id as string, title: r.title as string, status: r.status as string, at: iso(r.created_at)! })) : [];
    partnership = {
      partnerId: pid, agreements, terms, transactions: money, campaigns,
      performance: { bookings: Number(perf.bookings ?? 0), confirmedBookings: Number(perf.confirmed ?? 0), activeOffers: Number(perf.offers ?? 0), redemptions: Number(perf.redemptions ?? 0), campaigns: Number(perf.campaigns ?? 0) },
      totals: { invoicedMinor: money.filter((m) => m.status === 'invoiced' && m.direction === 'in').reduce((s, m) => s + m.amountMinor, 0), paidToQuintaraMinor: money.filter((m) => m.status !== 'invoiced' && m.direction === 'in').reduce((s, m) => s + m.amountMinor, 0), settledToYouMinor: money.filter((m) => m.direction === 'out').reduce((s, m) => s + m.amountMinor, 0) },
    };
  }
  return { organisation: org, categories, applications, messages, documents, meetings, notifications, approved, partnership };
}

/** Register an organisation (the first step of onboarding) or update its profile. Registration is not approval. */
export async function saveOrganisation(db: Db, ctx: RequestContext, body: unknown) {
  const userId = signedIn(ctx);
  const raw = (body ?? {}) as { privacyConsent?: boolean };
  const b = parse(pnOrganisationSchema, body);
  const existing = (await db.query<{ id: string; status: string }>(`SELECT o.id, o.status FROM pn_organisations o JOIN pn_org_users u ON u.org_id = o.id WHERE u.user_id = $1 ORDER BY o.created_at LIMIT 1`, [userId]))[0];
  const vals = [b.name, b.description, b.industry, b.registrationNo, b.vatNo, b.country, b.city, b.markets, b.website, JSON.stringify(b.socials), b.repName, b.repTitle, b.repEmail.toLowerCase(), b.repPhone];
  if (existing) {
    if (existing.status === 'closed') throw forbidden('This partner account has been closed.');
    await db.query(`UPDATE pn_organisations SET name = $2, description = $3, industry = $4, registration_no = $5, vat_no = $6, country = $7, city = $8, markets = $9, website = $10, socials = $11::jsonb,
      rep_name = $12, rep_title = $13, rep_email = $14, rep_phone = $15, updated_at = now() WHERE id = $1`, [existing.id, ...vals]);
    await audit(db, userId, 'partnerships.organisation.updated', 'pn_organisation', existing.id, { name: b.name });
    return { id: existing.id, created: false };
  }
  if (raw.privacyConsent !== true) throw validation([{ path: ['privacyConsent'], message: 'Please accept the privacy notice to register.' }]);
  const id = await db.tx(async (tx) => {
    const id = (await tx.query<{ id: string }>(`INSERT INTO pn_organisations (name, description, industry, registration_no, vat_no, country, city, markets, website, socials, rep_name, rep_title, rep_email, rep_phone, privacy_consent_at, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, now(), $15) RETURNING id`, [...vals, userId]))[0]!.id;
    await tx.query(`INSERT INTO pn_org_users (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [id, userId]);
    return id;
  });
  await audit(db, userId, 'partnerships.organisation.registered', 'pn_organisation', id, { name: b.name });
  await notifyOrg(db, id, `Welcome to the Quintara Partnership Network. ${b.name} is registered; propose a partnership whenever you are ready.`);
  return { id, created: true };
}

const draftSchema = pnProposalSchema.partial().extend({ title: z.string().trim().max(160).optional() });
async function validCategories(db: Queryable, keys: string[] | undefined) {
  if (!keys?.length) return;
  const active = new Set((await listCategories(db)).map((c) => c.key));
  const bad = keys.filter((k) => !active.has(k));
  if (bad.length) throw validation([{ path: ['categories'], message: `Unknown category: ${bad.join(', ')}.` }]);
}

/** Save a proposal as a draft (new or existing). Submitted proposals change only through Quintara, or to answer a request for information. */
export async function saveApplication(db: Db, ctx: RequestContext, id: string | null, body: unknown) {
  const userId = signedIn(ctx);
  const org = await myOrg(db, ctx);
  const b = parse(draftSchema, body);
  await validCategories(db, b.categories);
  const cols: [string, unknown][] = [['title', b.title], ['categories', b.categories], ['reasons', b.reasons], ['proposal', b.proposal], ['value_for_members', b.valueForMembers], ['expectations', b.expectations],
    ['commercial_structure', b.commercialStructure], ['budget_minor', b.budgetMinor], ['start_on', b.startOn], ['outcomes', b.outcomes]];
  const set = cols.filter(([, v]) => v !== undefined);
  if (!id) {
    const open = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pn_applications WHERE org_id = $1 AND stage = 'draft'`, [org.id]))[0]!.n;
    if (open >= 10) throw conflict('You have ten draft proposals already; submit or delete one first.');
    const row = (await db.query<{ id: string; number: string }>(`INSERT INTO pn_applications (org_id, created_by ${set.map(([c]) => `, ${c}`).join('')}) VALUES ($1, $2 ${set.map((_, i) => `, $${i + 3}`).join('')}) RETURNING id, number`,
      [org.id, userId, ...set.map(([, v]) => v)]))[0]!;
    await audit(db, userId, 'partnerships.application.drafted', 'pn_application', row.id, {});
    return row;
  }
  const app = await ownApp(db, org.id as string, id);
  if (app.stage !== 'draft' && !app.info_requested) throw conflict('This proposal has been submitted. Send Quintara a message to change it.');
  if (set.length) await db.query(`UPDATE pn_applications SET ${set.map(([c], i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [id, ...set.map(([, v]) => v)]);
  return { id, number: app.number as string };
}
async function ownApp(db: Queryable, orgId: string, id: string): Promise<Row> {
  if (!UUID.test(id)) throw notFound('There is no such proposal.');
  const r = (await db.query(`SELECT * FROM pn_applications WHERE id = $1 AND org_id = $2`, [id, orgId]))[0];
  if (!r) throw notFound('There is no such proposal.');
  return r;
}
export async function deleteDraft(db: Db, ctx: RequestContext, id: string) {
  const org = await myOrg(db, ctx);
  const app = await ownApp(db, org.id as string, id);
  if (app.stage !== 'draft') throw conflict('Only a draft can be deleted; a submitted proposal can be withdrawn.');
  await db.query('DELETE FROM pn_applications WHERE id = $1', [id]);
}

function appInput(a: Row): PnProposalInput {
  return { title: a.title as string, categories: (a.categories as string[]) ?? [], reasons: a.reasons as string, proposal: a.proposal as string, valueForMembers: a.value_for_members as string,
    expectations: a.expectations as string, commercialStructure: a.commercial_structure as string, budgetMinor: num(a.budget_minor), startOn: day(a.start_on), outcomes: a.outcomes as string };
}

/** Submit a proposal (after review and privacy consent). QÉRA assesses it at once; the team is told. */
export async function submitApplication(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const userId = signedIn(ctx);
  const org = await myOrg(db, ctx);
  const b = parse(z.object({ privacyConsent: z.literal(true, 'Please confirm the privacy notice and that the information is accurate.') }), body);
  const app = await ownApp(db, org.id as string, id);
  if (app.stage !== 'draft') throw conflict('This proposal has already been submitted.');
  const input = appInput(app);
  const full = pnProposalSchema.safeParse(input);
  const missing = [...(full.success ? [] : full.error.issues.map((i) => i.message)), ...PN_REQUIRED_FOR_SUBMIT.filter((k) => !String(input[k] ?? '').trim()).map((k) => `Please complete: ${LABELS[k]}.`)];
  if (missing.length) throw validation(missing.map((m) => ({ path: [], message: m })));
  const assessment = await assessRow(db, org, app);
  await db.tx(async (tx) => {
    await tx.query(`UPDATE pn_applications SET stage = 'submitted', submitted_at = now(), stage_changed_at = now(), privacy_consent_at = now(), qera_score = $2, qera_assessment = $3::jsonb,
      estimated_value_minor = coalesce(budget_minor, 0), updated_at = now() WHERE id = $1`, [id, assessment.score, JSON.stringify(assessment)]);
    await tx.query(`INSERT INTO pn_stage_events (application_id, from_stage, to_stage, note, by_user) VALUES ($1, 'draft', 'submitted', 'Submitted by the applicant.', $2)`, [id, userId]);
  });
  await audit(db, userId, 'partnerships.application.submitted', 'pn_application', id, { number: app.number, score: assessment.score });
  await notifyOrg(db, org.id as string, `Thank you. Proposal ${app.number} has been received and will be reviewed by Quintara’s partnerships team. Registration and submission are not an approval.`);
  await notifyTeam(db, `New partnership proposal ${app.number} from ${org.name} (QÉRA ${assessment.score}/100).`, id, null);
  return { id, number: app.number as string, stage: 'submitted' as const };
}
const LABELS: Record<keyof PnProposalInput, string> = { title: 'title', categories: 'categories', reasons: 'why you wish to partner with Quintara', proposal: 'the proposed collaboration', valueForMembers: 'value for Quintara members', expectations: 'expectations', commercialStructure: 'the proposed commercial structure', budgetMinor: 'budget', startOn: 'start date', outcomes: 'expected outcomes and KPIs' };

/** Answer a request for information: the proposal returns to the team's review. */
export async function answerInfoRequest(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const userId = signedIn(ctx);
  const org = await myOrg(db, ctx);
  const b = parse(z.object({ body: z.string().trim().min(1).max(6000) }), body);
  const app = await ownApp(db, org.id as string, id);
  if (!app.info_requested) throw conflict('Quintara has not asked for more information on this proposal.');
  await db.query(`INSERT INTO pn_messages (org_id, application_id, from_partner, kind, body, author_id) VALUES ($1, $2, true, 'message', $3, $4)`, [org.id, id, b.body, userId]);
  await db.query(`UPDATE pn_applications SET info_requested = NULL, updated_at = now() WHERE id = $1`, [id]);
  const assessment = await assessRow(db, org, (await db.query('SELECT * FROM pn_applications WHERE id = $1', [id]))[0]!);
  await db.query(`UPDATE pn_applications SET qera_score = $2, qera_assessment = $3::jsonb WHERE id = $1`, [id, assessment.score, JSON.stringify(assessment)]);
  await notifyTeam(db, `${org.name} answered your request for information on ${app.number}.`, id, (app.manager_id as string) ?? null);
}

export async function withdrawApplication(db: Db, ctx: RequestContext, id: string) {
  const userId = signedIn(ctx);
  const org = await myOrg(db, ctx);
  const app = await ownApp(db, org.id as string, id);
  if (['draft', 'active', 'renewal', 'closed', 'rejected', 'withdrawn'].includes(app.stage as string)) throw conflict('This proposal cannot be withdrawn now.');
  await setStage(db, id, app.stage as string, 'withdrawn', 'Withdrawn by the applicant.', userId);
  await notifyTeam(db, `${org.name} withdrew proposal ${app.number}.`, id, (app.manager_id as string) ?? null);
}

export async function partnerMessage(db: Db, ctx: RequestContext, body: unknown) {
  const userId = signedIn(ctx);
  const org = await myOrg(db, ctx);
  const b = parse(z.object({ applicationId: uuid.nullable().optional(), body: z.string().trim().min(1).max(6000) }), body);
  let managerId: string | null = (org.manager_id as string) ?? null;
  if (b.applicationId) managerId = ((await ownApp(db, org.id as string, b.applicationId)).manager_id as string) ?? managerId;
  const id = (await db.query<{ id: string }>(`INSERT INTO pn_messages (org_id, application_id, from_partner, kind, body, author_id) VALUES ($1, $2, true, 'message', $3, $4) RETURNING id`, [org.id, b.applicationId ?? null, b.body, userId]))[0]!.id;
  await notifyTeam(db, `Message from ${org.name}: ${b.body.slice(0, 120)}`, b.applicationId ?? (org.id as string), managerId);
  return { id };
}

export async function respondMeeting(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const userId = signedIn(ctx);
  const org = await myOrg(db, ctx);
  const b = parse(z.object({ accept: z.boolean(), note: z.string().trim().max(1000).default('') }), body);
  if (!UUID.test(id)) throw notFound('There is no such meeting.');
  const m = (await db.query<{ title: string; status: string }>(`SELECT title, status FROM pn_meetings WHERE id = $1 AND org_id = $2`, [id, org.id]))[0];
  if (!m) throw notFound('There is no such meeting.');
  if (m.status !== 'proposed') throw conflict('This meeting has already been answered.');
  await db.query(`UPDATE pn_meetings SET status = $2 WHERE id = $1`, [id, b.accept ? 'confirmed' : 'cancelled']);
  await db.query(`INSERT INTO pn_messages (org_id, from_partner, kind, body, author_id) VALUES ($1, true, 'message', $2, $3)`, [org.id, `${b.accept ? 'Confirmed' : 'Unable to attend'}: ${m.title}.${b.note ? ` ${b.note}` : ''}`, userId]);
  await notifyTeam(db, `${org.name} ${b.accept ? 'confirmed' : 'declined'} “${m.title}”.`, org.id as string, (org.manager_id as string) ?? null);
}

/* ---------- Documents (secure: encrypted at rest, typed, size-limited) ---------- */

const MIME_OK = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/svg+xml',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
const MAGIC: [string, (b: Buffer) => boolean][] = [
  ['application/pdf', (b) => b.subarray(0, 5).toString() === '%PDF-'],
  ['image/png', (b) => b[0] === 0x89 && b.subarray(1, 4).toString() === 'PNG'],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8],
  ['image/webp', (b) => b.subarray(8, 12).toString() === 'WEBP'],
  ['image/svg+xml', (b) => /<svg[\s>]/i.test(b.subarray(0, 2000).toString()) && !/<script|on\w+\s*=/i.test(b.toString())],
];
const docSchema = z.object({ applicationId: uuid.nullable().optional(), kind: z.enum(PN_DOCUMENT_KINDS), title: z.string().trim().min(1).max(160), fileName: z.string().trim().min(1).max(200), mime: z.string().max(120), data: z.string().min(1) });
function checkFile(b: z.infer<typeof docSchema>): Buffer {
  if (!MIME_OK.has(b.mime)) throw validation([{ path: ['mime'], message: 'Upload a PDF, an image (PNG, JPEG, WebP, SVG) or a Word, PowerPoint or Excel file.' }]);
  const raw = Buffer.from(b.data, 'base64');
  if (!raw.length || raw.length > 10 * 1024 * 1024) throw validation([{ path: ['data'], message: 'A document can be up to 10 MB.' }]);
  const magic = MAGIC.find(([m]) => m === b.mime);
  const office = b.mime.startsWith('application/vnd.openxmlformats');
  if ((magic && !magic[1](raw)) || (office && !(raw[0] === 0x50 && raw[1] === 0x4b))) throw validation([{ path: ['data'], message: 'The file does not match its type.' }]);
  if (b.kind === 'logo' && !b.mime.startsWith('image/')) throw validation([{ path: ['kind'], message: 'A logo must be an image.' }]);
  return raw;
}
async function storeDoc(db: Queryable, key: string, orgId: string, b: z.infer<typeof docSchema>, raw: Buffer, by: string, internal: boolean) {
  const id = (await db.query<{ id: string }>(`INSERT INTO pn_documents (org_id, application_id, kind, title, file_name, mime, size_bytes, sha256, sealed, internal, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [orgId, b.applicationId ?? null, b.kind, b.title, b.fileName.replace(/[^\w.\- ()]/g, '_'), b.mime, raw.length, createHash('sha256').update(raw).digest('hex'), seal(raw, docKey(key)), internal, by]))[0]!.id;
  if (b.kind === 'logo') await db.query('UPDATE pn_organisations SET logo_document_id = $2 WHERE id = $1', [orgId, id]);
  await audit(db, by, 'partnerships.document.added', 'pn_document', id, { kind: b.kind, size: raw.length, internal });
  return { id };
}
export async function uploadPartnerDocument(db: Db, ctx: RequestContext, key: string, body: unknown) {
  const userId = signedIn(ctx);
  const org = await myOrg(db, ctx);
  const b = parse(docSchema, body);
  if (b.kind === 'agreement') throw validation([{ path: ['kind'], message: 'Agreements are added by Quintara.' }]);
  if (b.applicationId) await ownApp(db, org.id as string, b.applicationId);
  const n = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM pn_documents WHERE org_id = $1', [org.id]))[0]!.n;
  if (n >= 60) throw conflict('Your organisation has reached the limit of 60 documents. Please contact Quintara.');
  return storeDoc(db, key, org.id as string, b, checkFile(b), userId, false);
}
export async function deletePartnerDocument(db: Db, ctx: RequestContext, id: string) {
  const userId = signedIn(ctx);
  const org = await myOrg(db, ctx);
  if (!UUID.test(id)) throw notFound('There is no such document.');
  const d = (await db.query<{ uploaded_by: string; application_id: string | null }>(`SELECT uploaded_by, application_id FROM pn_documents WHERE id = $1 AND org_id = $2 AND NOT internal`, [id, org.id]))[0];
  if (!d) throw notFound('There is no such document.');
  if (d.uploaded_by !== userId) throw forbidden('Only the person who uploaded a document may remove it.');
  if (d.application_id && (await db.query<{ stage: string }>('SELECT stage FROM pn_applications WHERE id = $1', [d.application_id]))[0]?.stage !== 'draft') throw conflict('A document on a submitted proposal stays on file.');
  await db.query('DELETE FROM pn_documents WHERE id = $1', [id]);
}
/** A document, for its organisation (not internal ones) or for the partnerships team. */
export async function downloadDocument(db: Queryable, ctx: RequestContext, key: string, id: string) {
  const userId = signedIn(ctx);
  if (!UUID.test(id)) throw notFound('There is no such document.');
  const d = (await db.query<{ org_id: string; file_name: string; mime: string; sealed: Uint8Array; internal: boolean }>('SELECT org_id, file_name, mime, sealed, internal FROM pn_documents WHERE id = $1', [id]))[0];
  if (!d) throw notFound('There is no such document.');
  const staff = staffCanAny(ctx.staffRoles, [...VIEW]);
  if (!staff) {
    const mine = (await db.query('SELECT 1 FROM pn_org_users WHERE org_id = $1 AND user_id = $2', [d.org_id, userId]))[0];
    if (!mine || d.internal) throw notFound('There is no such document.');
  }
  await audit(db, userId, 'partnerships.document.downloaded', 'pn_document', id, null);
  return { data: unseal(Buffer.from(d.sealed), docKey(key)), fileName: d.file_name, mime: d.mime };
}

/* ======================= QÉRA's assessment ======================= */

async function assessRow(db: Queryable, org: Row, app: Row): Promise<PnAssessment> {
  const docs = await db.query<{ kind: string }>('SELECT DISTINCT kind FROM pn_documents WHERE org_id = $1 AND (application_id IS NULL OR application_id = $2)', [org.id, app.id]);
  const cities = (await db.query<{ name: string }>('SELECT name FROM markets')).map((m) => m.name);
  const o = toOrg(org);
  return assessPartnership({ org: o, proposal: appInput(app), documents: docs, quintaraCities: cities.length ? cities : ['Cape Town'], categoryNames: await categoryNames(db) }, await weights(db));
}

/** Re-run QÉRA's assessment; with `brief`, QÉRA also writes the executive brief in prose (from the same facts). Never a decision. */
export async function assess(db: Db, ctx: RequestContext, providers: Providers, id: string, body: unknown) {
  const me = canView(ctx);
  const b = parse(z.object({ brief: z.boolean().default(false) }), body);
  const app = await staffApp(db, id);
  const org = (await db.query('SELECT * FROM pn_organisations WHERE id = $1', [app.org_id]))[0]!;
  const a = await assessRow(db, org, app);
  if (b.brief) {
    const prose = await writeBrief(db, providers, me, a);
    if (prose) a.brief = prose;
  }
  await db.query(`UPDATE pn_applications SET qera_score = $2, qera_assessment = $3::jsonb WHERE id = $1`, [id, a.score, JSON.stringify(a)]);
  await audit(db, me, 'partnerships.application.assessed', 'pn_application', id, { score: a.score });
  return a;
}
async function writeBrief(db: Db, providers: Providers, userId: string, a: PnAssessment): Promise<string | null> {
  const s = await loadSettings(db);
  if (!s.llmEnabled) return null;
  const facts = `${a.brief}\n\nCriteria:\n${a.criteria.map((c) => `- ${c.label} (${c.weight}%): ${c.score}/10. ${c.evidence.join(' ')}`).join('\n')}`;
  for (const name of s.providerOrder) {
    const p = providers[name], model = s.models[name] ?? '';
    if (!p) continue;
    try {
      const out = await p.complete({ model, system: 'You are QÉRA, Chief of Staff to Quintara’s executive team. Write a concise executive partnership brief (under 220 words) for management, from the facts given only: never invent figures, names or claims, and never recommend approval as a decision; recommend next steps. Plain prose with short headed lines.', messages: [{ role: 'user', text: facts }], tools: [], maxTokens: 600, timeoutMs: 25_000 });
      await db.query(`INSERT INTO qera_model_calls (user_id, provider, model, ok, input_tokens, output_tokens, cost_micro, tool) VALUES ($1, $2, $3, true, $4, $5, $6, 'partnership_brief')`, [userId, name, model, out.inputTokens, out.outputTokens, costMicro(name, model, out.inputTokens, out.outputTokens)]).catch(() => undefined);
      if (out.text) return out.text.trim();
    } catch { /* the next provider, or the deterministic brief */ }
  }
  return null;
}

/* ======================= Admin: the B2B CRM ======================= */

async function staffApp(db: Queryable, id: string): Promise<Row> {
  if (!UUID.test(id)) throw notFound('There is no such application.');
  const r = (await db.query('SELECT * FROM pn_applications WHERE id = $1', [id]))[0];
  if (!r) throw notFound('There is no such application.');
  return r;
}
async function setStage(db: Db, id: string, from: string, to: string, note: string, by: string) {
  await db.tx(async (tx) => {
    await tx.query(`UPDATE pn_applications SET stage = $2, stage_changed_at = now(), updated_at = now() WHERE id = $1`, [id, to]);
    await tx.query(`INSERT INTO pn_stage_events (application_id, from_stage, to_stage, note, by_user) VALUES ($1, $2, $3, $4, $5)`, [id, from, to, note, by]);
  });
  await audit(db, by, 'partnerships.application.stage', 'pn_application', id, { from, to });
}

const APP_SQL = `SELECT a.*, o.name AS org_name, o.country, o.city, coalesce(sa.full_name, p.full_name, s.email, '') AS manager_name FROM pn_applications a JOIN pn_organisations o ON o.id = a.org_id
  LEFT JOIN users s ON s.id = a.manager_id LEFT JOIN staff_accounts sa ON sa.user_id = a.manager_id LEFT JOIN profiles p ON p.user_id = a.manager_id`;

export async function listApplications(db: Queryable, ctx: RequestContext, q: Record<string, string | undefined>) {
  canView(ctx);
  const where: string[] = [`a.stage <> 'draft'`]; const params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (q.stage) add('a.stage = ?', q.stage);
  if (q.category) add('? = ANY(a.categories)', q.category);
  if (q.manager) add('a.manager_id = ?', q.manager);
  if (q.country) add('o.country ILIKE ?', q.country);
  if (q.minScore) add('a.qera_score >= ?', Number(q.minScore) || 0);
  if (q.q) add(`(o.name ILIKE '%' || ? || '%' OR a.number ILIKE '%' || $${params.length + 1} || '%' OR a.title ILIKE '%' || $${params.length + 1} || '%')`, q.q.slice(0, 80));
  if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) add('a.submitted_at >= ?::date', q.from);
  if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) add(`a.submitted_at < (?::date + 1)`, q.to);
  if (q.includeDrafts === 'true') where.shift();
  const rows = await db.query(`${APP_SQL} WHERE ${where.join(' AND ') || 'true'} ORDER BY a.stage_changed_at DESC LIMIT 500`, params);
  return { applications: rows.map((r) => { const a = toApp(r) as Row; delete a.qeraAssessment; return a; }), stages: [...PN_STAGES, 'rejected', 'withdrawn'].map((s) => ({ key: s, label: PN_STAGE_LABEL[s as PnStage] })) };
}

export async function getApplication(db: Queryable, ctx: RequestContext, id: string) {
  canView(ctx);
  const r = (await db.query(`${APP_SQL} WHERE a.id = $1`, [id && UUID.test(id) ? id : '00000000-0000-0000-0000-000000000000']))[0];
  if (!r) throw notFound('There is no such application.');
  const org = toOrg((await db.query('SELECT * FROM pn_organisations WHERE id = $1', [r.org_id]))[0]!);
  const [documents, messages, meetings, events, terms, agreements, revenue, others] = await Promise.all([
    db.query(`SELECT id, application_id, kind, title, file_name, mime, size_bytes, internal, created_at FROM pn_documents WHERE org_id = $1 ORDER BY created_at DESC`, [org.id]),
    db.query(`SELECT m.*, coalesce(sa.full_name, p.full_name, g.full_name, u.email, '') AS author FROM pn_messages m LEFT JOIN users u ON u.id = m.author_id LEFT JOIN staff_accounts sa ON sa.user_id = m.author_id LEFT JOIN profiles p ON p.user_id = m.author_id LEFT JOIN guest_accounts g ON g.user_id = m.author_id WHERE m.org_id = $1 ORDER BY m.created_at`, [org.id]),
    db.query(`SELECT * FROM pn_meetings WHERE org_id = $1 ORDER BY starts_at DESC`, [org.id]),
    db.query(`SELECT e.*, coalesce(sa.full_name, p.full_name, u.email, '') AS by_name FROM pn_stage_events e LEFT JOIN users u ON u.id = e.by_user LEFT JOIN staff_accounts sa ON sa.user_id = e.by_user LEFT JOIN profiles p ON p.user_id = e.by_user WHERE e.application_id = $1 ORDER BY e.at`, [id]),
    db.query(`SELECT * FROM pn_commercial_terms WHERE org_id = $1 ORDER BY created_at`, [org.id]),
    db.query(`SELECT g.*, c.number AS contract_number, c.status AS contract_status FROM pn_agreements g LEFT JOIN legal_contracts c ON c.id = g.contract_id WHERE g.org_id = $1 ORDER BY g.created_at DESC`, [org.id]),
    db.query(`SELECT * FROM pn_revenue WHERE org_id = $1 ORDER BY on_date DESC`, [org.id]),
    db.query(`SELECT id, number, title, stage FROM pn_applications WHERE org_id = $1 AND id <> $2 ORDER BY created_at DESC`, [org.id, id]),
  ]);
  return {
    application: toApp(r), organisation: org, checklist: await ddChecklist(db), categories: await categoryNames(db),
    documents: documents.map((d) => ({ id: d.id as string, applicationId: (d.application_id as string) ?? null, kind: d.kind as string, title: d.title as string, fileName: d.file_name as string, mime: d.mime as string, sizeBytes: Number(d.size_bytes), internal: Boolean(d.internal), at: iso(d.created_at)! })),
    messages: messages.map((m) => ({ id: m.id as string, applicationId: (m.application_id as string) ?? null, fromPartner: Boolean(m.from_partner), internal: Boolean(m.internal), kind: m.kind as string, body: m.body as string, author: m.author as string, at: iso(m.created_at)! })),
    meetings: meetings.map((m) => ({ id: m.id as string, applicationId: (m.application_id as string) ?? null, title: m.title as string, startsAt: iso(m.starts_at)!, minutes: Number(m.minutes), location: m.location as string, status: m.status as string, notes: m.notes as string })),
    history: events.map((e) => ({ from: (e.from_stage as string) ?? null, to: e.to_stage as string, toLabel: PN_STAGE_LABEL[e.to_stage as PnStage], note: e.note as string, by: e.by_name as string, at: iso(e.at)! })),
    terms: terms.map(toTerm), agreements: agreements.map(toAgreement), revenue: revenue.map(toRevenue),
    otherApplications: others.map((o) => ({ id: o.id as string, number: o.number as string, title: o.title as string, stage: o.stage as string })),
  };
}
const toTerm = (t: Row) => ({ id: t.id as string, applicationId: (t.application_id as string) ?? null, agreementId: (t.agreement_id as string) ?? null, kind: t.kind as string, label: PN_COMMERCIAL_LABEL[t.kind as keyof typeof PN_COMMERCIAL_LABEL], ratePct: num(t.rate_pct), amountMinor: num(t.amount_minor), frequency: t.frequency as string, settlement: t.settlement as string, notes: t.notes as string, active: Boolean(t.active) });
const toAgreement = (g: Row) => ({ id: g.id as string, applicationId: (g.application_id as string) ?? null, contractId: (g.contract_id as string) ?? null, contractNumber: (g.contract_number as string) ?? null, contractStatus: (g.contract_status as string) ?? null, title: g.title as string, startsOn: day(g.starts_on), endsOn: day(g.ends_on), renewalNoticeDays: Number(g.renewal_notice_days), autoRenew: Boolean(g.auto_renew), contractedValueMinor: Number(g.contracted_value_minor), status: g.status as string });
const toRevenue = (v: Row) => ({ id: v.id as string, applicationId: (v.application_id as string) ?? null, status: v.status as string, kind: v.kind as string, description: v.description as string, amountMinor: Number(v.amount_minor), onDate: day(v.on_date)!, direction: v.direction as string, reference: v.reference as string, comRevenueId: (v.com_revenue_id as string) ?? null, finInvoiceId: (v.fin_invoice_id as string) ?? null });

/** The partner database: every registered organisation with its proposals and money. */
export async function listOrganisations(db: Queryable, ctx: RequestContext, q: Record<string, string | undefined>) {
  canView(ctx);
  const params: unknown[] = []; const where: string[] = [];
  if (q.status) { params.push(q.status); where.push(`o.status = $${params.length}`); }
  if (q.q) { params.push(q.q.slice(0, 80)); where.push(`(o.name ILIKE '%' || $${params.length} || '%' OR o.industry ILIKE '%' || $${params.length} || '%' OR o.city ILIKE '%' || $${params.length} || '%')`); }
  const rows = await db.query(`SELECT o.*, coalesce(sa.full_name, p.full_name, s.email) AS manager_name,
      (SELECT count(*)::int FROM pn_applications a WHERE a.org_id = o.id AND a.stage <> 'draft') AS applications,
      (SELECT max(qera_score) FROM pn_applications a WHERE a.org_id = o.id) AS best_score,
      (SELECT coalesce(sum(amount_minor), 0) FROM pn_revenue r WHERE r.org_id = o.id AND r.direction = 'in' AND r.status <> 'invoiced') AS revenue_minor,
      (SELECT coalesce(sum(contracted_value_minor), 0) FROM pn_agreements g WHERE g.org_id = o.id AND g.status IN ('signed', 'active')) AS contracted_minor,
      (SELECT array_agg(DISTINCT c) FROM pn_applications a, unnest(a.categories) c WHERE a.org_id = o.id) AS categories
    FROM pn_organisations o LEFT JOIN users s ON s.id = o.manager_id LEFT JOIN staff_accounts sa ON sa.user_id = o.manager_id LEFT JOIN profiles p ON p.user_id = o.manager_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY o.created_at DESC LIMIT 500`, params);
  return rows.map((r) => ({ ...toOrg(r), managerName: (r.manager_name as string) ?? null, applications: Number(r.applications), bestScore: num(r.best_score), revenueMinor: Number(r.revenue_minor), contractedMinor: Number(r.contracted_minor), categories: (r.categories as string[]) ?? [] }));
}

export async function updateOrganisation(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = canManage(ctx);
  if (!UUID.test(id)) throw notFound('There is no such organisation.');
  const b = parse(z.object({ managerId: uuid.nullable().optional(), tier: z.enum(['standard', 'preferred', 'strategic']).optional(), status: z.enum(['registered', 'approved', 'suspended', 'closed']).optional() }), body);
  if (b.status === 'approved') throw validation([{ path: ['status'], message: 'An organisation is approved through a partnership’s management approval.' }]);
  if (b.managerId) await staffUser(db, b.managerId);
  const r = await db.query(`UPDATE pn_organisations SET manager_id = CASE WHEN $2 THEN $3 ELSE manager_id END, tier = coalesce($4, tier), status = coalesce($5, status), updated_at = now() WHERE id = $1 RETURNING id`,
    [id, b.managerId !== undefined, b.managerId ?? null, b.tier ?? null, b.status ?? null]);
  if (!r[0]) throw notFound('There is no such organisation.');
  await audit(db, me, 'partnerships.organisation.changed', 'pn_organisation', id, b);
}
async function staffUser(db: Queryable, userId: string) {
  const ok = (await db.query<{ role: string }>('SELECT role_key AS role FROM user_roles WHERE user_id = $1', [userId])).some((r) => staffCan([r.role as never], 'admin.partnerships.view'));
  if (!ok) throw validation([{ path: ['managerId'], message: 'A relationship manager must be a member of staff with access to partnerships.' }]);
}
/** Staff who can be relationship managers. */
export async function managers(db: Queryable, ctx: RequestContext) {
  canView(ctx);
  const rows = await db.query<{ user_id: string; role: string; name: string }>(`SELECT r.user_id, r.role_key AS role, coalesce(sa.full_name, p.full_name, u.email) AS name FROM user_roles r JOIN users u ON u.id = r.user_id LEFT JOIN staff_accounts sa ON sa.user_id = r.user_id LEFT JOIN profiles p ON p.user_id = r.user_id`);
  const seen = new Map<string, string>();
  for (const r of rows) if (staffCan([r.role as never], 'admin.partnerships.manage') || staffCan([r.role as never], 'admin.partnerships.approve')) seen.set(r.user_id, r.name);
  return [...seen].map(([id, name]) => ({ id, name }));
}

/* ---------- The pipeline ---------- */

// Where an application may move next. Rejection is possible from any open stage; approval is a decision, not a move.
const NEXT: Record<string, string[]> = {
  submitted: ['under_review'], under_review: ['due_diligence', 'discovery_meeting'], due_diligence: ['discovery_meeting', 'negotiation', 'under_review'],
  discovery_meeting: ['negotiation', 'due_diligence'], negotiation: ['management_approval', 'discovery_meeting'], management_approval: ['negotiation'],
  contracting: ['active', 'negotiation'], active: ['renewal', 'closed'], renewal: ['active', 'closed'], closed: [], rejected: ['under_review'], withdrawn: [],
};

export async function moveStage(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = canManage(ctx);
  const b = parse(z.object({ to: z.enum([...PN_STAGES, 'rejected']), note: z.string().trim().max(2000).default('') }), body);
  const app = await staffApp(db, id);
  const from = app.stage as string;
  if (b.to === from) return { stage: from };
  if (b.to === 'rejected') {
    if (['draft', 'active', 'renewal', 'closed', 'rejected', 'withdrawn'].includes(from)) throw conflict('This application cannot be declined now.');
    if (from === 'management_approval') throw forbidden('At management approval, only management decides.');
    if (!b.note) throw validation([{ path: ['note'], message: 'Record the reason for not progressing.' }]);
    await db.query(`UPDATE pn_applications SET decision = 'declined', decision_note = $2, decided_by = $3, decided_at = now() WHERE id = $1`, [id, b.note, me]);
    await setStage(db, id, from, 'rejected', b.note, me);
    await notifyOrg(db, app.org_id as string, `Thank you for proposal ${app.number}. After careful review, Quintara will not progress it at this time.`);
    return { stage: 'rejected' };
  }
  if (!NEXT[from]?.includes(b.to)) throw conflict(`An application cannot move from ${PN_STAGE_LABEL[from as PnStage]} to ${PN_STAGE_LABEL[b.to]}.`);
  if (b.to === 'active') {
    if (app.decision !== 'approved') throw forbidden('A partnership becomes active only after management approval.');
    if (from === 'contracting' && !(await db.query(`SELECT 1 FROM pn_agreements WHERE org_id = $1 AND (application_id = $2 OR application_id IS NULL) AND status IN ('signed', 'active')`, [app.org_id, id]))[0])
      throw conflict('Record the signed agreement before activating the partnership.');
  }
  if (b.to === 'management_approval') {
    const dd = json<Record<string, { done: boolean }>>(app.due_diligence ?? {});
    const list = await ddChecklist(db);
    const open = list.filter((k) => !dd[k]?.done);
    if (open.length) throw conflict(`Complete due diligence first: ${open.join('; ')}.`);
  }
  if (b.to === 'under_review' && from === 'rejected') await db.query(`UPDATE pn_applications SET decision = NULL, decision_note = NULL, decided_by = NULL, decided_at = NULL WHERE id = $1`, [id]);
  await setStage(db, id, from, b.to, b.note, me);
  if (b.to === 'negotiation') await ensureOpportunity(db, app, me);
  if (b.to === 'active') await activate(db, app, me, ctx.marketId);
  if (b.to === 'management_approval') {
    await db.query(`INSERT INTO notifications (user_id, category, title, link) SELECT DISTINCT user_id, 'partnership', $1, $2::jsonb FROM user_roles WHERE role_key IN ('ceo', 'admin')`,
      [`Partnership ${app.number} awaits management approval.`, JSON.stringify({ type: 'partnership', id, href: `/partnerships?app=${id}` })]);
  }
  const partnerSees = PN_STAGE_FOR_PARTNER[b.to];
  if (partnerSees !== PN_STAGE_FOR_PARTNER[from as PnStage]) await notifyOrg(db, app.org_id as string, `Proposal ${app.number}: ${partnerSees}.`);
  return { stage: b.to };
}

/** Management's decision. QÉRA never approves; neither does the person who manages the relationship. */
export async function decide(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = canApprove(ctx);
  const b = parse(z.object({ decision: z.enum(['approved', 'declined']), note: z.string().trim().max(2000).default('') }), body);
  const app = await staffApp(db, id);
  if (app.stage !== 'management_approval') throw conflict('Only an application at management approval can be decided.');
  if (app.manager_id === me) throw forbidden('The relationship manager cannot approve their own partnership.');
  if (b.decision === 'declined' && !b.note) throw validation([{ path: ['note'], message: 'Record the reason.' }]);
  await db.query(`UPDATE pn_applications SET decision = $2, decision_note = $3, decided_by = $4, decided_at = now() WHERE id = $1`, [id, b.decision, b.note || null, me]);
  await setStage(db, id, 'management_approval', b.decision === 'approved' ? 'contracting' : 'rejected', `Management ${b.decision}.${b.note ? ` ${b.note}` : ''}`, me);
  await db.query(`INSERT INTO pn_messages (org_id, application_id, from_partner, internal, kind, body, author_id) VALUES ($1, $2, false, true, 'decision', $3, $4)`, [app.org_id, id, `Management ${b.decision}.${b.note ? ` ${b.note}` : ''}`, me]);
  if (app.opportunity_id) await db.query(`UPDATE com_opportunities SET stage = $2, approved_by = CASE WHEN $2 = 'won' THEN $3::uuid ELSE approved_by END, approved_at = CASE WHEN $2 = 'won' THEN now() ELSE approved_at END, updated_at = now() WHERE id = $1`, [app.opportunity_id, b.decision === 'approved' ? 'won' : 'lost', me]).catch(() => undefined);
  await notifyOrg(db, app.org_id as string, b.decision === 'approved' ? `Good news: Quintara has approved proposal ${app.number} in principle. The agreement is being prepared.` : `Thank you for proposal ${app.number}. After careful review, Quintara will not progress it at this time.`);
  await notifyTeam(db, `Management ${b.decision} ${app.number}.`, id, (app.manager_id as string) ?? null);
  return { decision: b.decision };
}

const OPP_KIND: Record<string, string> = { sponsorship: 'sponsorship', corporate_membership: 'corporate_membership', brand_activation: 'brand_activation', marketplace_commission: 'maison_retail', licensing: 'international', joint_venture: 'international', featured_placement: 'listing' };
function oppKindFor(categories: string[]): string {
  if (categories.includes('experiences_sponsorships')) return 'sponsorship';
  if (categories.includes('corporate_institutional')) return 'corporate_membership';
  if (categories.includes('maison_retail')) return 'maison_retail';
  if (categories.includes('strategic_international')) return 'international';
  return 'partnership';
}
/** The Dealmaker's pipeline entry, so commissions follow the partnership (created once, at negotiation). */
async function ensureOpportunity(db: Db, app: Row, me: string) {
  if (app.opportunity_id) return;
  const org = (await db.query('SELECT * FROM pn_organisations WHERE id = $1', [app.org_id]))[0]!;
  const opp = (await db.query<{ id: string }>(`INSERT INTO com_opportunities (name, kind, sector, city, country, contact_name, contact_role, contact_email, stage, value_minor, probability, member_benefit, owner_id, partner_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'negotiation', $9, $10, $11, $12, $13) RETURNING id`,
    [String(org.name).slice(0, 160), oppKindFor((app.categories as string[]) ?? []), org.industry, org.city, org.country || 'South Africa', org.rep_name, org.rep_title, org.rep_email, Number(app.estimated_value_minor ?? 0), Math.max(Number(app.probability ?? 10), 40), String(app.value_for_members ?? '').slice(0, 500), app.manager_id ?? me, org.partner_id ?? null]))[0]!.id;
  await db.query('UPDATE pn_applications SET opportunity_id = $2 WHERE id = $1', [app.id, opp]);
}

/** Activation: the organisation gets (or keeps) its partner record, its people get the partner tools, and the portal opens. */
async function activate(db: Db, app: Row, me: string, marketId: string) {
  const org = (await db.query('SELECT * FROM pn_organisations WHERE id = $1', [app.org_id]))[0]!;
  let partnerId = (org.partner_id as string) ?? null;
  if (!partnerId) {
    const cats = await categoryNames(db);
    const category = (cats[((app.categories as string[]) ?? [])[0] ?? ''] ?? 'Partner').replace(/ Partnerships?$/, '').slice(0, 60);
    const existing = (await db.query<{ id: string }>('SELECT id FROM partners WHERE market_id = $1 AND lower(name) = lower($2)', [marketId, String(org.name).slice(0, 120)]))[0];
    partnerId = existing?.id ?? (await db.query<{ id: string }>(`INSERT INTO partners (market_id, name, category, summary, description, area, website, status) VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft') RETURNING id`,
      [marketId, String(org.name).slice(0, 120), category.length >= 2 ? category : 'Partner', String(org.description ?? '').slice(0, 280), org.description ?? '', org.city ?? '', org.website || null]))[0]!.id;
  }
  await db.query(`UPDATE pn_organisations SET status = 'approved', partner_id = $2, manager_id = coalesce(manager_id, $3), updated_at = now() WHERE id = $1`, [org.id, partnerId, app.manager_id ?? null]);
  await db.query(`INSERT INTO partner_portal_users (partner_id, user_id) SELECT $1, user_id FROM pn_org_users WHERE org_id = $2 ON CONFLICT DO NOTHING`, [partnerId, org.id]);
  if (app.opportunity_id) await db.query('UPDATE com_opportunities SET partner_id = $2, updated_at = now() WHERE id = $1', [app.opportunity_id, partnerId]).catch(() => undefined);
  await db.query(`UPDATE pn_agreements SET status = 'active', updated_at = now() WHERE org_id = $1 AND status = 'signed'`, [org.id]);
  await audit(db, me, 'partnerships.partner.activated', 'pn_organisation', org.id as string, { partnerId });
  await notifyOrg(db, org.id as string, `Welcome to the Quintara Partnership Network: ${org.name} is now an active partner. Your full Partner Portal is open.`);
}

export async function updateApplication(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = canManage(ctx);
  const b = parse(z.object({ managerId: uuid.nullable().optional(), estimatedValueMinor: z.number().int().min(0).max(1e13).optional(), probability: z.number().int().min(0).max(100).optional() }), body);
  const app = await staffApp(db, id);
  if (b.managerId) await staffUser(db, b.managerId);
  await db.query(`UPDATE pn_applications SET manager_id = CASE WHEN $2 THEN $3 ELSE manager_id END, estimated_value_minor = coalesce($4, estimated_value_minor), probability = coalesce($5, probability), updated_at = now() WHERE id = $1`,
    [id, b.managerId !== undefined, b.managerId ?? null, b.estimatedValueMinor ?? null, b.probability ?? null]);
  if (b.managerId) {
    await db.query(`UPDATE pn_organisations SET manager_id = coalesce(manager_id, $2) WHERE id = $1`, [app.org_id, b.managerId]);
    await notifyTeam(db, `You are the relationship manager for ${app.number}.`, id, b.managerId);
  }
  if (app.opportunity_id && (b.estimatedValueMinor !== undefined || b.probability !== undefined)) await db.query('UPDATE com_opportunities SET value_minor = coalesce($2, value_minor), probability = coalesce($3, probability), updated_at = now() WHERE id = $1', [app.opportunity_id, b.estimatedValueMinor ?? null, b.probability ?? null]).catch(() => undefined);
  await audit(db, me, 'partnerships.application.changed', 'pn_application', id, b);
}

export async function dueDiligence(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = canManage(ctx);
  const b = parse(z.object({ item: z.string().min(2).max(200), done: z.boolean(), note: z.string().trim().max(1000).default('') }), body);
  const app = await staffApp(db, id);
  if (!(await ddChecklist(db)).includes(b.item)) throw validation([{ path: ['item'], message: 'Not a due diligence item.' }]);
  const dd = json<Record<string, unknown>>(app.due_diligence ?? {});
  dd[b.item] = { done: b.done, note: b.note, by: me, at: new Date().toISOString() };
  await db.query('UPDATE pn_applications SET due_diligence = $2::jsonb, updated_at = now() WHERE id = $1', [id, JSON.stringify(dd)]);
  await audit(db, me, 'partnerships.due_diligence', 'pn_application', id, { item: b.item, done: b.done });
}

/** A message to the partner, an internal note, a record of a call or email, or a request for information. */
export async function staffMessage(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const me = canManage(ctx);
  const b = parse(z.object({ kind: z.enum(['message', 'note', 'info_request', 'call', 'email']), body: z.string().trim().min(1).max(6000) }), body);
  const app = await staffApp(db, id);
  const internal = b.kind === 'note' || b.kind === 'call' || b.kind === 'email';
  await db.query(`INSERT INTO pn_messages (org_id, application_id, from_partner, internal, kind, body, author_id) VALUES ($1, $2, false, $3, $4, $5, $6)`, [app.org_id, id, internal, b.kind, b.body, me]);
  if (b.kind === 'info_request') {
    await db.query('UPDATE pn_applications SET info_requested = $2, updated_at = now() WHERE id = $1', [id, b.body]);
    await notifyOrg(db, app.org_id as string, `Quintara has asked for more information on proposal ${app.number}.`);
  } else if (b.kind === 'message') await notifyOrg(db, app.org_id as string, `A message from Quintara about proposal ${app.number}.`);
  await audit(db, me, `partnerships.${b.kind}`, 'pn_application', id, null);
}

export async function saveMeeting(db: Db, ctx: RequestContext, id: string | null, body: unknown) {
  const me = canManage(ctx);
  const b = parse(z.object({ applicationId: uuid.optional(), title: z.string().trim().min(2).max(160).optional(), startsAt: z.iso.datetime({ offset: true }).optional(), minutes: z.number().int().min(15).max(600).optional(), location: z.string().trim().max(300).optional(), status: z.enum(['proposed', 'confirmed', 'held', 'cancelled']).optional(), notes: z.string().max(6000).optional() }), body);
  if (!id) {
    if (!b.applicationId || !b.title || !b.startsAt) throw validation([{ path: [], message: 'A meeting needs an application, a title and a time.' }]);
    const app = await staffApp(db, b.applicationId);
    const mid = (await db.query<{ id: string }>(`INSERT INTO pn_meetings (org_id, application_id, title, starts_at, minutes, location, status, notes, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [app.org_id, app.id, b.title, b.startsAt, b.minutes ?? 60, b.location ?? '', b.status ?? 'proposed', b.notes ?? '', me]))[0]!.id;
    await notifyOrg(db, app.org_id as string, `Quintara proposes a meeting: ${b.title}, ${new Date(b.startsAt).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Johannesburg' })}.`);
    await audit(db, me, 'partnerships.meeting.proposed', 'pn_meeting', mid, { title: b.title });
    return { id: mid };
  }
  if (!UUID.test(id)) throw notFound('There is no such meeting.');
  const r = await db.query(`UPDATE pn_meetings SET title = coalesce($2, title), starts_at = coalesce($3, starts_at), minutes = coalesce($4, minutes), location = coalesce($5, location), status = coalesce($6, status), notes = coalesce($7, notes) WHERE id = $1 RETURNING id`,
    [id, b.title ?? null, b.startsAt ?? null, b.minutes ?? null, b.location ?? null, b.status ?? null, b.notes ?? null]);
  if (!r[0]) throw notFound('There is no such meeting.');
  return { id };
}

export async function uploadStaffDocument(db: Db, ctx: RequestContext, key: string, id: string, body: unknown) {
  const me = canManage(ctx);
  const b = parse(docSchema.extend({ internal: z.boolean().default(true) }), body);
  const app = await staffApp(db, id);
  return storeDoc(db, key, app.org_id as string, { ...b, applicationId: id }, checkFile(b), me, b.internal);
}

/* ---------- Commercial terms, agreements, revenue ---------- */

const termSchema = z.object({ applicationId: uuid.nullable().optional(), agreementId: uuid.nullable().optional(), kind: z.enum(PN_COMMERCIAL_KINDS), ratePct: z.number().min(0).max(100).nullable().default(null), amountMinor: z.number().int().min(0).max(1e13).nullable().default(null), frequency: z.enum(['once', 'per_booking', 'monthly', 'quarterly', 'annually']).default('once'), settlement: z.enum(['invoice', 'paystack', 'net_off', 'eft']).default('invoice'), notes: z.string().trim().max(2000).default(''), active: z.boolean().default(true) });
export async function saveTerm(db: Db, ctx: RequestContext, orgId: string, termId: string | null, body: unknown) {
  const me = canManage(ctx);
  const b = parse(termSchema, body);
  if (b.ratePct === null && b.amountMinor === null) throw validation([{ path: ['ratePct'], message: 'Give a rate or an amount.' }]);
  if (!UUID.test(orgId)) throw notFound('There is no such organisation.');
  if (!termId) {
    const id = (await db.query<{ id: string }>(`INSERT INTO pn_commercial_terms (org_id, application_id, agreement_id, kind, rate_pct, amount_minor, frequency, settlement, notes, active, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [orgId, b.applicationId ?? null, b.agreementId ?? null, b.kind, b.ratePct, b.amountMinor, b.frequency, b.settlement, b.notes, b.active, me]))[0]!.id;
    await audit(db, me, 'partnerships.term.added', 'pn_commercial_term', id, { kind: b.kind });
    return { id };
  }
  if (!UUID.test(termId)) throw notFound('There are no such terms.');
  const r = await db.query(`UPDATE pn_commercial_terms SET kind = $3, rate_pct = $4, amount_minor = $5, frequency = $6, settlement = $7, notes = $8, active = $9, agreement_id = $10 WHERE id = $1 AND org_id = $2 RETURNING id`,
    [termId, orgId, b.kind, b.ratePct, b.amountMinor, b.frequency, b.settlement, b.notes, b.active, b.agreementId ?? null]);
  if (!r[0]) throw notFound('There are no such terms.');
  await audit(db, me, 'partnerships.term.changed', 'pn_commercial_term', termId, { kind: b.kind });
  return { id: termId };
}

const agreementSchema = z.object({ applicationId: uuid.nullable().optional(), contractId: uuid.nullable().optional(), title: z.string().trim().min(2).max(200), startsOn: date.nullable().default(null), endsOn: date.nullable().default(null), renewalNoticeDays: z.number().int().min(0).max(365).default(60), autoRenew: z.boolean().default(false), contractedValueMinor: z.number().int().min(0).max(1e13).default(0), status: z.enum(['draft', 'sent', 'signed', 'active', 'expired', 'terminated']).default('draft') });
export async function saveAgreement(db: Db, ctx: RequestContext, orgId: string, agreementId: string | null, body: unknown) {
  const me = canManage(ctx);
  const b = parse(agreementSchema, body);
  if (!UUID.test(orgId)) throw notFound('There is no such organisation.');
  if (b.startsOn && b.endsOn && b.endsOn < b.startsOn) throw validation([{ path: ['endsOn'], message: 'The end is before the start.' }]);
  if (b.contractId && !(await db.query('SELECT 1 FROM legal_contracts WHERE id = $1', [b.contractId]))[0]) throw validation([{ path: ['contractId'], message: 'There is no such contract in Legal Affairs.' }]);
  // A signed agreement needs management's approval of the partnership behind it.
  if (['signed', 'active'].includes(b.status) && b.applicationId) {
    const a = (await db.query<{ decision: string | null }>('SELECT decision FROM pn_applications WHERE id = $1 AND org_id = $2', [b.applicationId, orgId]))[0];
    if (a?.decision !== 'approved') throw forbidden('An agreement is signed only after management has approved the partnership.');
  }
  const vals = [b.applicationId ?? null, b.contractId ?? null, b.title, b.startsOn, b.endsOn, b.renewalNoticeDays, b.autoRenew, b.contractedValueMinor, b.status];
  let id = agreementId;
  if (!id) id = (await db.query<{ id: string }>(`INSERT INTO pn_agreements (org_id, application_id, contract_id, title, starts_on, ends_on, renewal_notice_days, auto_renew, contracted_value_minor, status, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`, [orgId, ...vals, me]))[0]!.id;
  else {
    if (!UUID.test(id)) throw notFound('There is no such agreement.');
    const r = await db.query(`UPDATE pn_agreements SET application_id = $3, contract_id = $4, title = $5, starts_on = $6, ends_on = $7, renewal_notice_days = $8, auto_renew = $9, contracted_value_minor = $10, status = $11, updated_at = now() WHERE id = $1 AND org_id = $2 RETURNING id`, [id, orgId, ...vals]);
    if (!r[0]) throw notFound('There is no such agreement.');
  }
  await audit(db, me, 'partnerships.agreement.saved', 'pn_agreement', id, { status: b.status, value: b.contractedValueMinor });
  if (b.status === 'sent') await notifyOrg(db, orgId, `Your partnership agreement “${b.title}” is ready for review and signature.`);
  return { id };
}

/**
 * Money for a partnership, recorded by Finance. Received revenue goes once into the Commercial ledger (com_revenue, with
 * any commission) and is linked here; invoices are linked from the Finance Centre; settlements to the partner are "out".
 */
export async function recordMoney(db: Db, ctx: RequestContext, orgId: string, body: unknown) {
  const me = canFinance(ctx);
  const b = parse(z.object({ applicationId: uuid.nullable().optional(), termId: uuid.nullable().optional(), status: z.enum(['invoiced', 'received', 'settled']), kind: z.enum(PN_COMMERCIAL_KINDS), description: z.string().trim().min(2).max(300), amountMinor: z.number().int().min(1).max(1e13), onDate: date, direction: z.enum(['in', 'out']).default('in'), finInvoiceId: uuid.nullable().optional(), paymentId: uuid.nullable().optional(), reference: z.string().trim().max(120).default('') }), body);
  if (!UUID.test(orgId)) throw notFound('There is no such organisation.');
  const org = (await db.query<{ status: string }>('SELECT status FROM pn_organisations WHERE id = $1', [orgId]))[0];
  if (!org) throw notFound('There is no such organisation.');
  if (b.finInvoiceId && !(await db.query('SELECT 1 FROM fin_invoices WHERE id = $1', [b.finInvoiceId]))[0]) throw validation([{ path: ['finInvoiceId'], message: 'There is no such invoice in the Finance Centre.' }]);
  if (b.paymentId && !(await db.query('SELECT 1 FROM payments WHERE id = $1', [b.paymentId]).catch(() => []))[0]) throw validation([{ path: ['paymentId'], message: 'There is no such payment in Quintara Payments.' }]);
  let comRevenueId: string | null = null;
  if (b.status === 'received' && b.direction === 'in') {
    const opp = b.applicationId ? (await db.query<{ opportunity_id: string | null }>('SELECT opportunity_id FROM pn_applications WHERE id = $1 AND org_id = $2', [b.applicationId, orgId]))[0]?.opportunity_id ?? null : null;
    comRevenueId = (await recordCommercialRevenue(db, ctx, { opportunityId: opp, kind: OPP_KIND[b.kind] ?? 'partnership', description: b.description, receivedOn: b.onDate, amountMinor: b.amountMinor, qualifying: Boolean(opp) })).id;
  }
  const id = (await db.query<{ id: string }>(`INSERT INTO pn_revenue (org_id, application_id, term_id, status, kind, description, amount_minor, on_date, direction, com_revenue_id, fin_invoice_id, payment_id, reference, recorded_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
    [orgId, b.applicationId ?? null, b.termId ?? null, b.status, b.kind, b.description, b.amountMinor, b.onDate, b.direction, comRevenueId, b.finInvoiceId ?? null, b.paymentId ?? null, b.reference, me]))[0]!.id;
  await audit(db, me, 'partnerships.money.recorded', 'pn_revenue', id, { status: b.status, amount: b.amountMinor, direction: b.direction });
  if (b.direction === 'out') await notifyOrg(db, orgId, `A settlement of R ${(b.amountMinor / 100).toLocaleString('en-ZA')} has been recorded for you.`);
  return { id, comRevenueId };
}

/* ---------- Configuration: categories and QÉRA's weights ---------- */

export async function saveCategory(db: Db, ctx: RequestContext, key: string, body: unknown) {
  const me = canManage(ctx);
  const b = parse(z.object({ name: z.string().trim().min(2).max(120), description: z.string().trim().max(1000).default(''), valueProposition: z.string().trim().max(1000).default(''), opportunities: z.array(z.string().trim().min(1).max(120)).max(12).default([]), active: z.boolean().default(true), position: z.number().int().min(0).max(999).default(50) }), body);
  if (!/^[a-z][a-z0-9_]{1,59}$/.test(key)) throw validation([{ path: ['key'], message: 'A key in lower case letters, digits and underscores.' }]);
  await db.query(`INSERT INTO pn_categories (key, name, description, value_prop, opportunities, active, position) VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (key) DO UPDATE SET name = $2, description = $3, value_prop = $4, opportunities = $5, active = $6, position = $7, updated_at = now()`, [key, b.name, b.description, b.valueProposition, b.opportunities, b.active, b.position]);
  await audit(db, me, 'partnerships.category.saved', 'pn_category', null, { key, active: b.active });
}

export async function settings(db: Queryable, ctx: RequestContext) {
  canView(ctx);
  return { weights: await weights(db), dueDiligence: await ddChecklist(db), categories: await listCategories(db, true) };
}
export async function saveSettings(db: Db, ctx: RequestContext, body: unknown) {
  const me = requireStaffAny(ctx, ['admin.partnerships.manage', 'admin.partnerships.approve']);
  const b = parse(z.object({ weights: z.partialRecord(z.enum(PN_CRITERIA), z.number().int().min(0).max(100)).optional(), dueDiligence: z.array(z.string().trim().min(2).max(200)).min(1).max(20).optional() }), body);
  if (b.weights) {
    const w = { ...(await weights(db)), ...b.weights };
    const total = PN_CRITERIA.reduce((s, k) => s + w[k], 0);
    if (total !== 100) throw validation([{ path: ['weights'], message: `The weights must add up to 100 (they add up to ${total}).` }]);
    await db.query(`INSERT INTO pn_settings (key, value, updated_by) VALUES ('weights', $1::jsonb, $2) ON CONFLICT (key) DO UPDATE SET value = $1::jsonb, updated_by = $2, updated_at = now()`, [JSON.stringify(w), me]);
  }
  if (b.dueDiligence) await db.query(`INSERT INTO pn_settings (key, value, updated_by) VALUES ('due_diligence', $1::jsonb, $2) ON CONFLICT (key) DO UPDATE SET value = $1::jsonb, updated_by = $2, updated_at = now()`, [JSON.stringify(b.dueDiligence), me]);
  await audit(db, me, 'partnerships.settings.saved', 'pn_settings', null, b);
}

/* ======================= Executive analytics ======================= */

export interface PnFilters { from: string; to: string; category: string | null }
function filters(q: Record<string, string | undefined>): PnFilters {
  const today = new Date().toISOString().slice(0, 10);
  const from = q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from) ? q.from : `${today.slice(0, 4)}-01-01`;
  const to = q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to) ? q.to : today;
  return { from, to, category: q.category && /^[a-z0-9_]{2,60}$/.test(q.category) ? q.category : null };
}

export async function analytics(db: Queryable, ctx: RequestContext, q: Record<string, string | undefined>) {
  canView(ctx);
  const f = filters(q);
  const cat = f.category;
  // Applications in scope: submitted in the period (and in the category, if chosen).
  const A = `FROM pn_applications a JOIN pn_organisations o ON o.id = a.org_id WHERE a.stage <> 'draft' AND ($3::text IS NULL OR $3 = ANY(a.categories)) AND $1::date <= $2::date`;
  const P = [f.from, f.to, cat];
  const [counts] = await db.query<Row>(`SELECT
      (SELECT count(*)::int FROM pn_organisations WHERE created_at::date BETWEEN $1::date AND $2::date) AS registered_in_period,
      (SELECT count(*)::int FROM pn_organisations) AS registered_total,
      count(*) FILTER (WHERE a.submitted_at::date BETWEEN $1::date AND $2::date)::int AS new_applications,
      count(*) FILTER (WHERE a.stage IN ('submitted', 'under_review', 'due_diligence', 'discovery_meeting', 'negotiation', 'management_approval'))::int AS under_assessment,
      count(*) FILTER (WHERE a.decision = 'approved' AND a.decided_at::date BETWEEN $1::date AND $2::date)::int AS approved,
      count(*) FILTER (WHERE a.decision = 'declined' AND a.decided_at::date BETWEEN $1::date AND $2::date)::int AS declined,
      count(*) FILTER (WHERE a.stage IN ('active', 'renewal'))::int AS active,
      coalesce(sum(a.estimated_value_minor) FILTER (WHERE a.stage IN ('submitted', 'under_review', 'due_diligence', 'discovery_meeting', 'negotiation', 'management_approval', 'contracting')), 0)::bigint AS pipeline_minor,
      coalesce(sum(a.estimated_value_minor * a.probability / 100.0) FILTER (WHERE a.stage IN ('submitted', 'under_review', 'due_diligence', 'discovery_meeting', 'negotiation', 'management_approval', 'contracting')), 0)::bigint AS weighted_pipeline_minor,
      avg(EXTRACT(EPOCH FROM (a.decided_at - a.submitted_at)) / 86400) FILTER (WHERE a.decided_at::date BETWEEN $1::date AND $2::date) AS avg_days,
      avg(a.qera_score) FILTER (WHERE a.submitted_at::date BETWEEN $1::date AND $2::date) AS avg_score
    ${A}`, P);
  const c = counts ?? {};
  const decided = Number(c.approved ?? 0) + Number(c.declined ?? 0);
  const contracted = (await db.query<{ v: string }>(`SELECT coalesce(sum(g.contracted_value_minor), 0)::bigint AS v FROM pn_agreements g LEFT JOIN pn_applications a ON a.id = g.application_id
    WHERE g.status IN ('signed', 'active') AND ($1::text IS NULL OR $1 = ANY(a.categories))`, [cat]))[0]!.v;
  const R = `FROM pn_revenue r LEFT JOIN pn_applications a ON a.id = r.application_id JOIN pn_organisations o ON o.id = r.org_id WHERE r.on_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR $3 = ANY(a.categories))`;
  const [money] = await db.query<Row>(`SELECT
      coalesce(sum(r.amount_minor) FILTER (WHERE r.direction = 'in' AND r.status <> 'invoiced'), 0)::bigint AS realised,
      coalesce(sum(r.amount_minor) FILTER (WHERE r.direction = 'in' AND r.status = 'invoiced'), 0)::bigint AS invoiced,
      coalesce(sum(r.amount_minor) FILTER (WHERE r.direction = 'out'), 0)::bigint AS settled_out ${R}`, P);
  const names = await categoryNames(db);
  const byCategory = (await db.query<{ k: string; realised: string; pipeline: string; n: number }>(`SELECT k,
      coalesce(sum(r.amount_minor) FILTER (WHERE r.direction = 'in' AND r.status <> 'invoiced'), 0)::bigint AS realised, 0::bigint AS pipeline, 0 AS n
    FROM pn_revenue r JOIN pn_applications a ON a.id = r.application_id, unnest(a.categories) k WHERE r.on_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR k = $3) GROUP BY k`, P));
  const pipeByCat = await db.query<{ k: string; pipeline: string; n: number }>(`SELECT k, coalesce(sum(a.estimated_value_minor), 0)::bigint AS pipeline, count(*)::int AS n
    FROM pn_applications a, unnest(a.categories) k WHERE a.stage NOT IN ('draft', 'rejected', 'withdrawn', 'closed') AND ($1::text IS NULL OR k = $1) GROUP BY k`, [cat]);
  const catRows = Object.keys(names).filter((k) => !cat || k === cat).map((k) => ({ key: k, name: names[k]!, realisedMinor: Number(byCategory.find((x) => x.k === k)?.realised ?? 0), pipelineMinor: Number(pipeByCat.find((x) => x.k === k)?.pipeline ?? 0), applications: Number(pipeByCat.find((x) => x.k === k)?.n ?? 0) }));
  const geography = (await db.query<{ country: string; city: string; n: number; active: number }>(`SELECT o.country, o.city, count(*)::int AS n, count(*) FILTER (WHERE a.stage IN ('active', 'renewal'))::int AS active ${A} GROUP BY o.country, o.city ORDER BY n DESC LIMIT 20`, P))
    .map((g) => ({ country: g.country, city: g.city, applications: Number(g.n), active: Number(g.active) }));
  const stages = (await db.query<{ stage: string; n: number; v: string }>(`SELECT a.stage, count(*)::int AS n, coalesce(sum(a.estimated_value_minor), 0)::bigint AS v ${A} GROUP BY a.stage`, P))
    .map((s) => ({ stage: s.stage, label: PN_STAGE_LABEL[s.stage as PnStage], count: Number(s.n), valueMinor: Number(s.v) }));
  const monthly = (await db.query<{ m: string; submitted: number; approved: number }>(`SELECT to_char(d, 'YYYY-MM') AS m,
      (SELECT count(*)::int FROM pn_applications a WHERE a.stage <> 'draft' AND date_trunc('month', a.submitted_at) = d AND ($3::text IS NULL OR $3 = ANY(a.categories))) AS submitted,
      (SELECT count(*)::int FROM pn_applications a WHERE a.decision = 'approved' AND date_trunc('month', a.decided_at) = d AND ($3::text IS NULL OR $3 = ANY(a.categories))) AS approved
    FROM generate_series(date_trunc('month', $1::date), date_trunc('month', $2::date), interval '1 month') d ORDER BY d`, P))
    .map((x) => ({ month: x.m, submitted: Number(x.submitted), approved: Number(x.approved) }));
  const revenueMonthly = (await db.query<{ m: string; v: string }>(`SELECT to_char(date_trunc('month', r.on_date), 'YYYY-MM') AS m, coalesce(sum(r.amount_minor), 0)::bigint AS v ${R} AND r.direction = 'in' AND r.status <> 'invoiced' GROUP BY 1 ORDER BY 1`, P))
    .map((x) => ({ month: x.m, realisedMinor: Number(x.v) }));
  const renewals = (await db.query(`SELECT g.id, g.title, g.ends_on, g.renewal_notice_days, g.auto_renew, g.contracted_value_minor, o.id AS org_id, o.name AS org_name
    FROM pn_agreements g JOIN pn_organisations o ON o.id = g.org_id WHERE g.status IN ('signed', 'active') AND g.ends_on IS NOT NULL AND g.ends_on <= current_date + (g.renewal_notice_days + 30) * interval '1 day' ORDER BY g.ends_on`))
    .map((g) => ({ id: g.id as string, title: g.title as string, endsOn: day(g.ends_on)!, autoRenew: Boolean(g.auto_renew), contractedValueMinor: Number(g.contracted_value_minor), orgId: g.org_id as string, orgName: g.org_name as string, daysLeft: Math.round((Date.parse(day(g.ends_on)!) - Date.now()) / 86_400_000), due: Date.parse(day(g.ends_on)!) - Date.now() <= Number(g.renewal_notice_days) * 86_400_000 }));
  const top = (await db.query(`SELECT o.id, o.name, o.city, coalesce(sum(r.amount_minor) FILTER (WHERE r.direction = 'in' AND r.status <> 'invoiced'), 0)::bigint AS realised,
      (SELECT count(*)::int FROM partner_bookings b WHERE b.partner_id = o.partner_id AND b.created_at::date BETWEEN $1::date AND $2::date) AS bookings,
      (SELECT count(*)::int FROM partner_redemptions x JOIN partner_member_offers po ON po.id = x.offer_id WHERE po.partner_id = o.partner_id) AS redemptions
    FROM pn_organisations o LEFT JOIN pn_revenue r ON r.org_id = o.id AND r.on_date BETWEEN $1::date AND $2::date WHERE o.status = 'approved' GROUP BY o.id ORDER BY realised DESC LIMIT 10`, [f.from, f.to]))
    .map((t) => ({ id: t.id as string, name: t.name as string, city: t.city as string, realisedMinor: Number(t.realised), bookings: Number(t.bookings), redemptions: Number(t.redemptions) }));
  const attention = (await db.query(`${APP_SQL} WHERE a.stage IN ('submitted', 'management_approval') OR (a.info_requested IS NULL AND a.stage NOT IN ('draft', 'active', 'renewal', 'closed', 'rejected', 'withdrawn') AND a.stage_changed_at < now() - interval '14 days') ORDER BY a.stage_changed_at LIMIT 12`))
    .map((r) => { const a = toApp(r) as Row; delete a.qeraAssessment; return a; });
  return {
    filters: f,
    kpis: {
      registeredTotal: Number(c.registered_total ?? 0), registeredInPeriod: Number(c.registered_in_period ?? 0), newApplications: Number(c.new_applications ?? 0), underAssessment: Number(c.under_assessment ?? 0),
      approved: Number(c.approved ?? 0), declined: Number(c.declined ?? 0), active: Number(c.active ?? 0), conversionRate: decided ? Number(c.approved ?? 0) / decided : null,
      avgProcessingDays: c.avg_days === null || c.avg_days === undefined ? null : Math.round(Number(c.avg_days) * 10) / 10, avgQeraScore: c.avg_score === null || c.avg_score === undefined ? null : Math.round(Number(c.avg_score)),
      // Three different things, never added together: an estimate, a commitment, and money actually received.
      estimatedPipelineMinor: Number(c.pipeline_minor ?? 0), weightedPipelineMinor: Number(c.weighted_pipeline_minor ?? 0), contractedMinor: Number(contracted), realisedRevenueMinor: Number(money?.realised ?? 0),
      invoicedOutstandingMinor: Number(money?.invoiced ?? 0), settledToPartnersMinor: Number(money?.settled_out ?? 0),
      renewalsDue: renewals.filter((r) => r.due).length,
    },
    stages, byCategory: catRows, geography, monthly, revenueMonthly, renewals, topPartners: top, attention,
  };
}

/** The executive report, for PDF, Excel or CSV through the Finance Centre's renderers. */
export async function report(db: Queryable, ctx: RequestContext, q: Record<string, string | undefined>): Promise<Report> {
  const a = await analytics(db, ctx, q);
  const k = a.kpis;
  const catName = a.filters.category ? (await categoryNames(db))[a.filters.category] : null;
  return {
    kind: 'partnership_network', title: `Partnership Network${catName ? `: ${catName}` : ''}`, category: 'commercial', entity: 'Quintara', from: a.filters.from, to: a.filters.to,
    periodLabel: `${a.filters.from} to ${a.filters.to}`, currency: 'ZAR', basis: 'provisional', generatedAt: new Date().toISOString(),
    kpis: [
      { label: 'Registered organisations', value: k.registeredTotal, format: 'count', note: `${k.registeredInPeriod} in the period` },
      { label: 'New applications', value: k.newApplications, format: 'count' },
      { label: 'Under assessment', value: k.underAssessment, format: 'count' },
      { label: 'Approved', value: k.approved, format: 'count' },
      { label: 'Active partnerships', value: k.active, format: 'count' },
      { label: 'Conversion rate', value: k.conversionRate, format: 'pct', note: 'Approved of those decided in the period' },
      { label: 'Average processing (days)', value: k.avgProcessingDays, format: 'count' },
      { label: 'Estimated pipeline value', value: k.estimatedPipelineMinor, format: 'money', note: 'An estimate: not contracted or received' },
      { label: 'Contracted value', value: k.contractedMinor, format: 'money', note: 'Signed and active agreements' },
      { label: 'Realised revenue', value: k.realisedRevenueMinor, format: 'money', note: 'Received in the period' },
    ],
    tables: [
      { title: 'Pipeline by stage', columns: [{ label: 'Stage', format: 'text' }, { label: 'Applications', format: 'count' }, { label: 'Estimated value', format: 'money' }],
        rows: [...PN_STAGES, 'rejected', 'withdrawn'].map((s) => a.stages.find((x) => x.stage === s)).filter(Boolean).map((s) => ({ cells: [s!.label, s!.count, s!.valueMinor] })) },
      { title: 'By category', columns: [{ label: 'Category', format: 'text' }, { label: 'Open applications', format: 'count' }, { label: 'Estimated pipeline', format: 'money' }, { label: 'Realised revenue', format: 'money' }],
        rows: [...a.byCategory.map((c) => ({ cells: [c.name, c.applications, c.pipelineMinor, c.realisedMinor] as (string | number)[] })), { cells: ['Total', a.byCategory.reduce((s, c) => s + c.applications, 0), a.byCategory.reduce((s, c) => s + c.pipelineMinor, 0), a.byCategory.reduce((s, c) => s + c.realisedMinor, 0)], style: 'total' as const }],
        note: 'An application in several categories is counted in each.' },
      { title: 'By geography', columns: [{ label: 'Country', format: 'text' }, { label: 'City', format: 'text' }, { label: 'Applications', format: 'count' }, { label: 'Active', format: 'count' }], rows: a.geography.map((g) => ({ cells: [g.country, g.city || '—', g.applications, g.active] })) },
      { title: 'Applications and approvals by month', columns: [{ label: 'Month', format: 'text' }, { label: 'Submitted', format: 'count' }, { label: 'Approved', format: 'count' }], rows: a.monthly.map((m) => ({ cells: [m.month, m.submitted, m.approved] })) },
      { title: 'Top partners by realised revenue', columns: [{ label: 'Partner', format: 'text' }, { label: 'City', format: 'text' }, { label: 'Realised', format: 'money' }, { label: 'Bookings', format: 'count' }, { label: 'Redemptions', format: 'count' }], rows: a.topPartners.map((t) => ({ cells: [t.name, t.city, t.realisedMinor, t.bookings, t.redemptions] })) },
      { title: 'Renewals', columns: [{ label: 'Partner', format: 'text' }, { label: 'Agreement', format: 'text' }, { label: 'Ends', format: 'date' }, { label: 'Contracted value', format: 'money' }, { label: 'Auto-renews', format: 'text' }], rows: a.renewals.map((r) => ({ cells: [r.orgName, r.title, r.endsOn, r.contractedValueMinor, r.autoRenew ? 'Yes' : 'No'] })) },
    ],
    notes: ['Estimated pipeline value is the applicants’ indicative budgets and the team’s estimates: it is not contracted or received.', 'Contracted value is the value of signed and active agreements. Realised revenue is money received in the period, as recorded by Finance.', 'QÉRA’s scores are indicative assessments, not decisions.'],
  };
}

/** Everything held for a person through the Partnership Network, for their data export. */
export async function exportPartnershipData(db: Queryable, userId: string) {
  const orgs = await db.query(`SELECT o.id, o.name, o.status, o.created_at FROM pn_organisations o JOIN pn_org_users u ON u.org_id = o.id WHERE u.user_id = $1`, [userId]);
  const messages = await db.query(`SELECT body, created_at FROM pn_messages WHERE author_id = $1 AND from_partner`, [userId]);
  return { partnershipOrganisations: orgs, partnershipMessages: messages };
}

/** One organisation in the partner database: its proposals, arrangements, agreements and money. */
export async function getOrganisation(db: Queryable, ctx: RequestContext, id: string) {
  canView(ctx);
  if (!UUID.test(id)) throw notFound('There is no such organisation.');
  const o = (await db.query('SELECT * FROM pn_organisations WHERE id = $1', [id]))[0];
  if (!o) throw notFound('There is no such organisation.');
  const [apps, terms, agreements, revenue] = await Promise.all([
    db.query(`${APP_SQL} WHERE a.org_id = $1 ORDER BY a.created_at DESC`, [id]),
    db.query('SELECT * FROM pn_commercial_terms WHERE org_id = $1 ORDER BY created_at', [id]),
    db.query('SELECT g.*, c.number AS contract_number, c.status AS contract_status FROM pn_agreements g LEFT JOIN legal_contracts c ON c.id = g.contract_id WHERE g.org_id = $1 ORDER BY g.created_at DESC', [id]),
    db.query('SELECT * FROM pn_revenue WHERE org_id = $1 ORDER BY on_date DESC', [id]),
  ]);
  return { organisation: toOrg(o), applications: apps.map((r) => { const a = toApp(r) as Row; delete a.qeraAssessment; return a; }), terms: terms.map(toTerm), agreements: agreements.map(toAgreement), revenue: revenue.map(toRevenue) };
}
