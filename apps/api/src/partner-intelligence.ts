/**
 * QÉRA Intelligence for partners: what Quintara can tell a partner from the bookings made through it.
 *
 * The rules:
 *  - Figures come only from Quintara's own records (booking requests, privilege uses, experiences nearby). Where
 *    Quintara does not hold something (a partner's bills, their own reviews), it says so rather than estimating.
 *  - Customer insights are aggregated, and a figure drawn from fewer than MIN_GROUP members is not shown.
 *  - Campaigns and descriptions are drafts. QÉRA never sends anything: Quintara staff approve each one.
 *  - Read in the console by staff who look after partners, on the partner's behalf. A partner sign-in of their own is
 *    the next step; until then partners answer booking requests from the secure link in their email.
 */
import type { RequestContext } from './context.ts';
import { audit, requireStaff } from './context.ts';
import type { Db, Row } from './db.ts';
import { HttpError, notFound, validation } from './errors.ts';
import { loadSettings } from './qera-gateway/model.ts';
import { costMicro } from './qera-gateway/pricing.ts';
import type { LlmProvider, ProviderName } from './qera-gateway/providers.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MIN_GROUP = 5;
const iso = (v: unknown) => new Date(v as string).toISOString();
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface PartnerSummary { id: string; name: string; category: string; area: string; status: string; requests: number; confirmed: number; privilegeUses: number }
export interface PartnerCampaign { id: string; goal: string; audience: string; title: string; body: string; status: 'draft' | 'approved' | 'rejected'; createdAt: string }
export interface PartnerIntelligence {
  partner: { id: string; name: string; category: string; area: string; offer: string; summary: string; bookable: boolean };
  kpis: { requests90: number; confirmed90: number; confirmRate: number | null; guests90: number; privilegeUses90: number; avgParty: number | null; responseHours: number | null };
  forecast: { date: string; label: string; expected: number; basis: string }[];
  forecastNote: string;
  weekdays: { day: string; requests: number }[];
  quietSlots: { label: string; detail: string }[];
  inbox: { id: string; member: string; date: string; time: string | null; partySize: number; notes: string; status: string; createdAt: string }[];
  insights: { label: string; value: string }[];
  insightsNote: string;
  crossSell: { label: string; detail: string }[];
  reviews: string;
  revenue: string;
  campaigns: PartnerCampaign[];
  aiAvailable: boolean;
}

export async function listPartnerSummaries(db: Db, ctx: RequestContext): Promise<PartnerSummary[]> {
  requireStaff(ctx, 'admin.providers.manage');
  const rows = await db.query(`SELECT p.id, p.name, p.category, p.area, p.status,
      (SELECT count(*) FROM partner_bookings b WHERE b.partner_id = p.id AND b.created_at > now() - interval '90 days') AS requests,
      (SELECT count(*) FROM partner_bookings b WHERE b.partner_id = p.id AND b.status = 'confirmed' AND b.created_at > now() - interval '90 days') AS confirmed,
      (SELECT count(*) FROM privilege_redemptions r JOIN privileges v ON v.id = r.privilege_id WHERE v.partner_id = p.id AND r.redeemed_at > now() - interval '90 days') AS uses
    FROM partners p WHERE p.market_id = $1 AND p.status <> 'archived' ORDER BY p.name`, [ctx.marketId]);
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, category: r.category as string, area: r.area as string, status: r.status as string, requests: Number(r.requests), confirmed: Number(r.confirmed), privilegeUses: Number(r.uses) }));
}

const toCampaign = (r: Row): PartnerCampaign => ({ id: r.id as string, goal: r.goal as string, audience: r.audience as string, title: r.title as string, body: r.body as string, status: r.status as PartnerCampaign['status'], createdAt: iso(r.created_at) });

export async function getPartnerIntelligence(db: Db, ctx: RequestContext, id: string): Promise<PartnerIntelligence> {
  requireStaff(ctx, 'admin.providers.manage');
  if (!UUID.test(id)) throw notFound('There is no such partner.');
  const p = (await db.query('SELECT * FROM partners WHERE id = $1 AND market_id = $2', [id, ctx.marketId]))[0];
  if (!p) throw notFound('There is no such partner.');
  const bookings = await db.query(`SELECT b.id, b.booking_date, b.booking_time, b.party_size, b.notes, b.status, b.created_at, b.responded_at, b.member_id, split_part(pr.full_name, ' ', 1) || ' ' || left(split_part(pr.full_name, ' ', 2), 1) || '.' AS member
    FROM partner_bookings b JOIN members m ON m.id = b.member_id JOIN profiles pr ON pr.user_id = m.user_id WHERE b.partner_id = $1 ORDER BY b.created_at DESC`, [id]);
  const since = Date.now() - 90 * 86_400_000;
  const recent = bookings.filter((b) => new Date(b.created_at as string).getTime() >= since);
  const confirmed = recent.filter((b) => b.status === 'confirmed');
  const answered = recent.filter((b) => b.responded_at);
  const uses = (await db.query<{ n: string }>(`SELECT count(*) AS n FROM privilege_redemptions r JOIN privileges v ON v.id = r.privilege_id WHERE v.partner_id = $1 AND r.redeemed_at > now() - interval '90 days'`, [id]))[0]!.n;

  // Demand by weekday, from every booking date requested through Quintara.
  const byDay = Array.from({ length: 7 }, () => 0);
  for (const b of bookings) byDay[new Date(`${String(b.booking_date instanceof Date ? (b.booking_date as Date).toISOString() : b.booking_date).slice(0, 10)}T12:00:00Z`).getUTCDay()]!++;
  const weeks = Math.max(1, Math.ceil((Date.now() - Math.min(...bookings.map((b) => new Date(b.created_at as string).getTime()), Date.now())) / (7 * 86_400_000)));
  // Experiences near the partner on a day lift demand.
  const nearby = await db.query<{ d: string; title: string }>(`SELECT to_char(starts_at AT TIME ZONE timezone, 'YYYY-MM-DD') AS d, title FROM experiences WHERE market_id = $1 AND status = 'published' AND starts_at > now() AND starts_at < now() + interval '14 days' AND ($2 = '' OR area ILIKE '%' || $2 || '%')`, [ctx.marketId, p.area ?? '']);
  const forecast = Array.from({ length: 14 }, (_, i) => {
    const date = new Date(Date.now() + i * 86_400_000).toISOString().slice(0, 10);
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    const near = nearby.filter((n) => n.d === date);
    const base = byDay[wd]! / weeks;
    return { date, label: `${WEEKDAYS[wd]!.slice(0, 3)} ${Number(date.slice(8))}`, expected: Math.round((base + near.length * 0.5) * 10) / 10, basis: near.length ? `Quintara experience nearby: ${near[0]!.title}` : '' };
  });
  const quiet = byDay.map((n, i) => ({ i, n })).sort((a, b) => a.n - b.n).slice(0, 2);

  // Customer insights: aggregated, and withheld below MIN_GROUP members.
  const members = new Set(recent.map((b) => b.member_id as string));
  const enough = members.size >= MIN_GROUP;
  const share = (pred: (b: Row) => boolean) => `${Math.round((recent.filter(pred).length / Math.max(1, recent.length)) * 100)}%`;
  const insights = enough ? [
    { label: 'Average party size', value: (recent.reduce((s, b) => s + Number(b.party_size), 0) / recent.length).toFixed(1) },
    { label: 'Ask for 19:00 to 20:59', value: share((b) => /^(19|20):/.test(String(b.booking_time ?? ''))) },
    { label: 'Ask for a window or view', value: share((b) => /window|view|terrace|outside/i.test(String(b.notes))) },
    { label: 'Mention a dietary need', value: share((b) => /vegetarian|vegan|pescatarian|gluten|halal|kosher|allerg|dairy|shellfish/i.test(String(b.notes))) },
    { label: 'Celebrating something', value: share((b) => /birthday|anniversary|celebrat/i.test(String(b.notes))) },
    { label: 'Different members, 90 days', value: String(members.size) },
  ] : [];

  // Cross-selling: what the same members arranged on the same day through Quintara.
  const cross = await db.query<{ name: string; n: string }>(`SELECT s.name, count(*) AS n FROM partner_bookings b JOIN service_requests r ON r.member_id = b.member_id AND r.preferred_date = b.booking_date JOIN lifestyle_services s ON s.id = r.service_id WHERE b.partner_id = $1 GROUP BY s.name ORDER BY count(*) DESC LIMIT 3`, [id]).catch(() => []);
  const crossP = await db.query<{ name: string; n: string }>(`SELECT p2.name, count(*) AS n FROM partner_bookings b JOIN partner_bookings b2 ON b2.member_id = b.member_id AND b2.booking_date = b.booking_date AND b2.partner_id <> b.partner_id JOIN partners p2 ON p2.id = b2.partner_id WHERE b.partner_id = $1 GROUP BY p2.name ORDER BY count(*) DESC LIMIT 3`, [id]);
  const crossSell = [...cross, ...crossP].filter((c) => Number(c.n) >= 2).map((c) => ({ label: c.name, detail: `Booked by the same members on the same day ${c.n} times. A joint offer could suit them.` }));

  const campaigns = (await db.query('SELECT * FROM partner_campaigns WHERE partner_id = $1 ORDER BY created_at DESC LIMIT 10', [id])).map(toCampaign);
  const settings = await loadSettings(db);
  return {
    partner: { id: p.id as string, name: p.name as string, category: p.category as string, area: p.area as string, offer: (p.offer as string) ?? '', summary: p.summary as string, bookable: Boolean(p.contact_email) },
    kpis: {
      requests90: recent.length, confirmed90: confirmed.length, confirmRate: answered.length ? Math.round((confirmed.length / answered.length) * 100) : null,
      guests90: confirmed.reduce((s, b) => s + Number(b.party_size), 0), privilegeUses90: Number(uses), avgParty: recent.length ? Math.round((recent.reduce((s, b) => s + Number(b.party_size), 0) / recent.length) * 10) / 10 : null,
      responseHours: answered.length ? Math.round(answered.reduce((s, b) => s + (new Date(b.responded_at as string).getTime() - new Date(b.created_at as string).getTime()), 0) / answered.length / 3_600_000) : null,
    },
    forecast, forecastNote: bookings.length ? `From ${bookings.length} booking ${bookings.length === 1 ? 'request' : 'requests'} through Quintara by weekday, and Quintara experiences nearby. Indicative only.` : 'No bookings through Quintara yet, so there is nothing to forecast from. The forecast fills in as members book.',
    weekdays: byDay.map((n, i) => ({ day: WEEKDAYS[i]!, requests: n })),
    quietSlots: bookings.length >= 4 ? quiet.map((q) => ({ label: WEEKDAYS[q.i]!, detail: `${q.n} ${q.n === 1 ? 'request' : 'requests'} so far: the quietest day for Quintara members. Offer something to fill it.` })) : [],
    inbox: bookings.filter((b) => b.status === 'requested').slice(0, 20).map((b) => ({ id: b.id as string, member: b.member as string, date: String(b.booking_date instanceof Date ? (b.booking_date as Date).toISOString() : b.booking_date).slice(0, 10), time: (b.booking_time as string) ?? null, partySize: Number(b.party_size), notes: b.notes as string, status: b.status as string, createdAt: iso(b.created_at) })),
    insights, insightsNote: enough ? 'Aggregated from booking requests through Quintara in the last 90 days.' : `Shown once at least ${MIN_GROUP} different members have booked in 90 days, so no one can be singled out.`,
    crossSell,
    reviews: 'Quintara does not yet collect reviews of partners. Review intelligence starts when members can rate a visit.',
    revenue: 'Quintara records bookings, not bills. Revenue through Quintara appears once partners report spend or payments run through Quintara.',
    campaigns, aiAvailable: settings.llmEnabled,
  };
}

async function writeWithModel(db: Db, providers: Partial<Record<ProviderName, LlmProvider>>, userId: string | null, prompt: string, tool: string): Promise<string | null> {
  const s = await loadSettings(db);
  if (!s.llmEnabled) return null;
  for (const name of s.providerOrder) {
    const p = providers[name], model = s.models[name] ?? '';
    if (!p) continue;
    try {
      const out = await p.complete({ model, system: 'You write for Quintara, a Cape Town lifestyle membership: warm, elegant, concise, never exaggerated. Use only the facts given; never invent prices, dates or claims.', messages: [{ role: 'user', text: prompt }], tools: [], maxTokens: 500, timeoutMs: 25_000 });
      await db.query(`INSERT INTO qera_model_calls (user_id, provider, model, ok, input_tokens, output_tokens, cost_micro, tool) VALUES ($1, $2, $3, true, $4, $5, $6, $7)`, [userId, name, model, out.inputTokens, out.outputTokens, costMicro(name, model, out.inputTokens, out.outputTokens), tool]).catch(() => undefined);
      if (out.text) return out.text.trim();
    } catch { /* the next provider, or the template */ }
  }
  return null;
}

const GOALS: Record<string, string> = { fill: 'Fill quieter tables', menu: 'Promote a new menu or offer', private: 'Private dining and events for companies', visitors: 'Welcome international visitors' };
const AUDIENCES: Record<string, string> = { likes: 'Members whose tastes match this partner', area: 'Members who book in this area', visitors: 'International visitors this month', all: 'All members in the city' };

export async function draftCampaign(db: Db, ctx: RequestContext, providers: Partial<Record<ProviderName, LlmProvider>>, id: string, body: unknown): Promise<PartnerCampaign> {
  const userId = requireStaff(ctx, 'admin.providers.manage');
  const b = (body ?? {}) as { goal?: unknown; audience?: unknown; detail?: unknown };
  const goal = GOALS[String(b.goal)], audience = AUDIENCES[String(b.audience)];
  if (!goal || !audience) throw validation([{ path: ['goal'], message: 'Choose a goal and an audience' }]);
  const intel = await getPartnerIntelligence(db, ctx, id);
  const detail = typeof b.detail === 'string' ? b.detail.trim().slice(0, 300) : '';
  const quiet = intel.quietSlots[0]?.label;
  const facts = [`Partner: ${intel.partner.name} (${intel.partner.category}${intel.partner.area ? `, ${intel.partner.area}` : ''}).`, intel.partner.offer ? `What they offer: ${intel.partner.offer}.` : '', intel.partner.summary ? `About: ${intel.partner.summary}.` : '', detail ? `The offer to promote: ${detail}.` : '', quiet && goal === GOALS.fill ? `Their quietest day for Quintara members: ${quiet}.` : ''].filter(Boolean).join(' ');
  const text = await writeWithModel(db, providers, userId, `Write an in-app message for Quintara members. Goal: ${goal}. Audience: ${audience}. Facts: ${facts} Reply with a title on the first line (under 8 words), then a message of at most 60 words.`, 'partner_campaign');
  const [title, ...rest] = (text ?? '').split('\n').filter((l) => l.trim());
  const draft = text ? { title: title!.replace(/^#+\s*|^title:\s*/i, '').slice(0, 120), body: rest.join(' ').slice(0, 800) } : {
    title: goal === GOALS.fill && quiet ? `${quiet} at ${intel.partner.name}` : `${intel.partner.name}, for Quintara members`,
    body: `${detail || intel.partner.offer || intel.partner.summary || `${intel.partner.name} welcomes Quintara members.`}${intel.partner.area ? ` In ${intel.partner.area}.` : ''} Ask QÉRA to request a table, and ${intel.partner.name} will confirm.`,
  };
  const row = (await db.query('INSERT INTO partner_campaigns (partner_id, goal, audience, title, body, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *', [id, goal, audience, draft.title, draft.body, userId]))[0]!;
  await audit(db, userId, 'partner.campaign_drafted', 'partner', id, { goal });
  return toCampaign(row);
}

export async function decideCampaign(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<void> {
  const userId = requireStaff(ctx, 'admin.content.manage');
  const status = (body as { status?: unknown } | null)?.status;
  const b = (body ?? {}) as { title?: unknown; body?: unknown };
  if (!UUID.test(id)) throw notFound('There is no such campaign.');
  if (status !== undefined && status !== 'approved' && status !== 'rejected') throw validation([{ path: ['status'], message: 'Approve or reject' }]);
  const rows = await db.query(`UPDATE partner_campaigns SET status = coalesce($2, status), title = coalesce($3, title), body = coalesce($4, body), decided_by = CASE WHEN $2 IS NULL THEN decided_by ELSE $5::uuid END, updated_at = now() WHERE id = $1 AND status = 'draft' RETURNING partner_id`,
    [id, status ?? null, typeof b.title === 'string' ? b.title.slice(0, 120) : null, typeof b.body === 'string' ? b.body.slice(0, 800) : null, userId]);
  if (!rows[0]) throw new HttpError(409, 'This campaign has already been decided.');
  await audit(db, userId, `partner.campaign_${status ?? 'edited'}`, 'partner', rows[0].partner_id as string);
}

export async function draftDescription(db: Db, ctx: RequestContext, providers: Partial<Record<ProviderName, LlmProvider>>, id: string): Promise<{ text: string; byModel: boolean }> {
  const userId = requireStaff(ctx, 'admin.providers.manage');
  const intel = await getPartnerIntelligence(db, ctx, id);
  const facts = `${intel.partner.name}, ${intel.partner.category}${intel.partner.area ? ` in ${intel.partner.area}` : ''}. ${intel.partner.summary} ${intel.partner.offer}`.trim();
  const text = await writeWithModel(db, providers, userId, `Write a description of this partner for its page in the Quintara app, in at most 70 words, from these facts only: ${facts}`, 'partner_description');
  return text ? { text, byModel: true } : { text: `${intel.partner.name} is a ${intel.partner.category.toLowerCase()}${intel.partner.area ? ` in ${intel.partner.area}` : ''}. ${intel.partner.summary || intel.partner.offer}`.trim(), byModel: false };
}
