/**
 * Social Studio analytics and reports: what the platforms measured (never mixed with simulations), publishing
 * consistency, the best content and hours, campaigns, and QÉRA's recommendations, which are labelled as estimates.
 * Reports download as a branded PDF and an Excel workbook.
 */
import { platformLabel } from '@quintara/domain';
import type { StudioPlatform } from '@quintara/domain';
import { z } from 'zod';
import type { RequestContext } from '../context.ts';
import type { Db, Row } from '../db.ts';
import { validation } from '../errors.ts';
import { reportsXlsx } from '../finance/render.ts';
import type { Report } from '../finance/reports.ts';
import { BRAND, quintaraDocument } from '../pdf-brand.ts';
import { requireSocial, socialLimits } from './service.ts';

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const rate = (x: { impressions: number; likes: number; comments: number; shares: number; saves: number; clicks: number }) => (x.impressions ? (x.likes + x.comments + x.shares + x.saves + x.clicks) / x.impressions : null);

export async function analytics(db: Db, ctx: RequestContext, query: unknown) {
  const { userId } = await requireSocial(db, ctx);
  const q = z.object({ brandId: z.uuid().optional(), days: z.coerce.number().int().min(7).max(365).default(30) }).safeParse(query ?? {});
  if (!q.success) throw validation(q.error.issues);
  const { limits } = await socialLimits(db, ctx);
  const brandIds = (await db.query<{ id: string }>(`SELECT b.id FROM social_brands b LEFT JOIN social_brand_members m ON m.brand_id = b.id AND m.user_id = $1 WHERE (b.user_id = $1 OR m.user_id IS NOT NULL) ${q.data.brandId ? 'AND b.id = $2' : ''}`, q.data.brandId ? [userId, q.data.brandId] : [userId])).map((r) => r.id);
  const since = `${q.data.days} days`;
  // The latest snapshot of each published version in the period.
  const posts = await db.query<Row>(`SELECT DISTINCT ON (v.id) v.id, v.platform, v.external_url, v.published_at, v.sandbox, p.title, p.campaign_id, p.brand_id, x.source,
      x.impressions, x.reach, x.likes, x.comments, x.shares, x.saves, x.video_views, x.clicks
    FROM social_variants v JOIN social_posts p ON p.id = v.post_id LEFT JOIN social_metrics x ON x.variant_id = v.id
    WHERE p.brand_id = ANY($1::uuid[]) AND v.status = 'published' AND v.published_at > now() - $2::interval ORDER BY v.id, x.day DESC NULLS LAST`, [brandIds, since]);
  const followers = await db.query<Row>(`SELECT a.id, a.platform, a.mode, a.display_name, a.handle, a.followers,
      (SELECT followers FROM social_metrics m WHERE m.account_id = a.id AND m.variant_id IS NULL AND m.day >= (now() - $2::interval)::date AND m.followers IS NOT NULL ORDER BY day LIMIT 1) AS start_followers
    FROM social_accounts a WHERE a.brand_id = ANY($1::uuid[]) AND a.status <> 'revoked'`, [brandIds, since]);
  const measured = posts.filter((p) => p.source === 'platform'), simulated = posts.filter((p) => p.source === 'sandbox' || p.sandbox);
  const sum = (rows: Row[]) => {
    const t = { impressions: 0, reach: 0, likes: 0, comments: 0, shares: 0, saves: 0, videoViews: 0, clicks: 0 };
    for (const r of rows) { t.impressions += n(r.impressions); t.reach += n(r.reach); t.likes += n(r.likes); t.comments += n(r.comments); t.shares += n(r.shares); t.saves += n(r.saves); t.videoViews += n(r.video_views); t.clicks += n(r.clicks); }
    return { ...t, engagementRate: rate(t) };
  };
  const byPlatform = [...new Set(posts.map((p) => p.platform as StudioPlatform))].map((pl) => ({ platform: pl, label: platformLabel(pl), published: posts.filter((p) => p.platform === pl).length, ...sum(measured.filter((p) => p.platform === pl)) }));
  const top = measured.map((p) => ({ id: String(p.id), title: String(p.title), platform: p.platform as StudioPlatform, url: p.external_url as string | null, publishedAt: String(p.published_at), impressions: n(p.impressions), engagementRate: rate({ impressions: n(p.impressions), likes: n(p.likes), comments: n(p.comments), shares: n(p.shares), saves: n(p.saves), clicks: n(p.clicks) }) }))
    .sort((a, b) => (b.engagementRate ?? 0) - (a.engagementRate ?? 0) || b.impressions - a.impressions).slice(0, 8);
  // Publishing consistency: weeks that met the brands' chosen frequency.
  const freq = (await db.query<{ f: string }>(`SELECT coalesce(sum(frequency_per_week), 0)::text AS f FROM social_brands WHERE id = ANY($1::uuid[])`, [brandIds]))[0]!.f;
  const weeks = await db.query<{ week: string; published: string }>(`SELECT to_char(date_trunc('week', v.published_at), 'YYYY-MM-DD') AS week, count(DISTINCT v.post_id)::text AS published FROM social_variants v JOIN social_posts p ON p.id = v.post_id
    WHERE p.brand_id = ANY($1::uuid[]) AND v.status = 'published' AND v.published_at > now() - $2::interval GROUP BY 1 ORDER BY 1`, [brandIds, since]);
  const target = Number(freq);
  const met = weeks.filter((w) => Number(w.published) >= target).length;
  const totalWeeks = Math.max(1, Math.round(q.data.days / 7));
  // Best hours, from the account's own measured engagement.
  const hours: Record<string, { hour: number; rate: number }[]> = {};
  for (const pl of [...new Set(measured.map((p) => String(p.platform)))]) {
    const byHour = new Map<number, { e: number; i: number }>();
    for (const p of measured.filter((x) => x.platform === pl)) { const h = new Date(String(p.published_at)).getUTCHours() + 2; const cur = byHour.get(h % 24) ?? { e: 0, i: 0 }; cur.e += n(p.likes) + n(p.comments) + n(p.shares) + n(p.saves) + n(p.clicks); cur.i += n(p.impressions); byHour.set(h % 24, cur); }
    hours[pl] = [...byHour].filter(([, v]) => v.i > 0).map(([hour, v]) => ({ hour, rate: v.e / v.i })).sort((a, b) => b.rate - a.rate).slice(0, 3);
  }
  const campaigns = await db.query<Row>(`SELECT c.id, c.name, c.status, count(DISTINCT p.id)::int AS posts FROM social_campaigns c LEFT JOIN social_posts p ON p.campaign_id = c.id WHERE c.brand_id = ANY($1::uuid[]) GROUP BY c.id ORDER BY c.created_at DESC LIMIT 20`, [brandIds]);
  const campaignRows = campaigns.map((c) => { const rows = measured.filter((p) => String(p.campaign_id) === String(c.id)); return { id: String(c.id), name: String(c.name), status: String(c.status), posts: Number(c.posts), ...sum(rows) }; });
  const audience = (await db.query<{ audience: unknown }>(`SELECT audience FROM social_metrics WHERE user_id = $1 AND audience IS NOT NULL ORDER BY day DESC LIMIT 1`, [userId]))[0]?.audience ?? null;
  const totals = sum(measured);
  // QÉRA's recommendations: estimates, built on the measured figures where they exist.
  const recs: { text: string; basis: 'measured' | 'estimate' }[] = [];
  const best = byPlatform.filter((p) => p.engagementRate !== null).sort((a, b) => (b.engagementRate ?? 0) - (a.engagementRate ?? 0));
  if (best.length > 1) recs.push({ text: `${best[0]!.label} engages best (${((best[0]!.engagementRate ?? 0) * 100).toFixed(1)}%). Lead campaigns there and adapt to the others.`, basis: 'measured' });
  for (const [pl, hs] of Object.entries(hours)) if (hs[0]) recs.push({ text: `On ${platformLabel(pl as StudioPlatform)}, your posts around ${String(hs[0].hour).padStart(2, '0')}:00 perform best. QÉRA will favour that time.`, basis: 'measured' });
  if (met < totalWeeks) recs.push({ text: `You met your publishing rhythm in ${met} of ${totalWeeks} weeks. Approving a two-week calendar at a time keeps it steady.`, basis: 'estimate' });
  if (!measured.length) recs.push({ text: simulated.length ? 'Only simulated (sandbox) publications so far: connect a live account to measure real performance.' : 'Publish a few posts and QÉRA will learn what works for your audience.', basis: 'estimate' });
  const weak = campaignRows.filter((c) => c.engagementRate !== null && totals.engagementRate && c.engagementRate < totals.engagementRate * 0.5);
  for (const c of weak) recs.push({ text: `“${c.name}” engages at under half your average: refresh the creative, or move it to your best-performing platform.`, basis: 'measured' });
  const adv = limits.advancedAnalytics;
  return {
    days: q.data.days, advanced: adv, source: measured.length ? 'platform' : simulated.length ? 'sandbox' : 'none',
    totals, published: posts.length, measuredPosts: measured.length, simulatedPosts: simulated.length,
    followers: followers.map((f) => ({ accountId: String(f.id), platform: f.platform, label: `${platformLabel(f.platform as StudioPlatform)} · ${f.display_name || f.handle}`, sandbox: f.mode === 'sandbox', now: f.followers === null ? null : Number(f.followers), start: f.start_followers === null ? null : Number(f.start_followers) })),
    byPlatform, top: adv ? top : top.slice(0, 3), consistency: { target, weeks: weeks.map((w) => ({ week: w.week, published: Number(w.published) })), met, of: totalWeeks },
    bestHours: adv ? hours : {}, campaigns: adv ? campaignRows : [], audience: adv ? audience : null,
    simulated: simulated.length ? sum(simulated) : null, recommendations: recs,
  };
}

/* ---------- Reports ---------- */

export async function reportFile(db: Db, ctx: RequestContext, query: unknown): Promise<{ name: string; mime: string; body: Buffer }> {
  const q = z.object({ format: z.enum(['pdf', 'xlsx']).default('pdf'), period: z.enum(['week', 'month']).default('month'), brandId: z.uuid().optional() }).parse(query ?? {});
  const a = await analytics(db, ctx, { brandId: q.brandId, days: q.period === 'week' ? 7 : 30 });
  const day = new Date().toISOString().slice(0, 10);
  const title = `Social media ${q.period === 'week' ? 'weekly' : 'monthly'} report`;
  const name = `QERA_Social_${q.period === 'week' ? 'Weekly' : 'Monthly'}_${day}`;
  const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(2)}%`);
  if (q.format === 'xlsx') {
    const base = { category: 'commercial' as const, entity: 'QÉRA Social Studio', from: day, to: day, periodLabel: `Last ${a.days} days`, currency: 'ZAR' as const, basis: 'provisional' as const, generatedAt: new Date().toISOString() };
    const reports: Report[] = [
      { ...base, kind: 'social_summary', title: `${title}: summary`, kpis: [], notes: [`Figures measured by the platforms: ${a.measuredPosts} posts. Simulated (sandbox) publications are excluded from every measured figure.`, 'Recommendations are QÉRA’s estimates, not measurements.'],
        tables: [
          { title: 'By platform (measured)', columns: [{ label: 'Platform', format: 'text' }, { label: 'Published', format: 'count' }, { label: 'Impressions', format: 'count' }, { label: 'Reach', format: 'count' }, { label: 'Likes', format: 'count' }, { label: 'Comments', format: 'count' }, { label: 'Shares', format: 'count' }, { label: 'Clicks', format: 'count' }, { label: 'Video views', format: 'count' }, { label: 'Engagement rate', format: 'pct' }],
            rows: a.byPlatform.map((p) => ({ cells: [p.label, p.published, p.impressions, p.reach, p.likes, p.comments, p.shares, p.clicks, p.videoViews, p.engagementRate] })) },
          { title: 'Followers (measured)', columns: [{ label: 'Account', format: 'text' }, { label: 'Start', format: 'count' }, { label: 'Now', format: 'count' }, { label: 'Growth', format: 'count' }], rows: a.followers.filter((f) => !f.sandbox).map((f) => ({ cells: [f.label, f.start, f.now, f.now !== null && f.start !== null ? f.now - f.start : null] })) },
          { title: 'Best content (measured)', columns: [{ label: 'Post', format: 'text' }, { label: 'Platform', format: 'text' }, { label: 'Published', format: 'text' }, { label: 'Impressions', format: 'count' }, { label: 'Engagement rate', format: 'pct' }], rows: a.top.map((t) => ({ cells: [t.title, platformLabel(t.platform), t.publishedAt.slice(0, 10), t.impressions, t.engagementRate] })) },
          { title: 'Campaigns (measured)', columns: [{ label: 'Campaign', format: 'text' }, { label: 'Status', format: 'text' }, { label: 'Posts', format: 'count' }, { label: 'Impressions', format: 'count' }, { label: 'Engagement rate', format: 'pct' }], rows: a.campaigns.map((c) => ({ cells: [c.name, c.status, c.posts, c.impressions, c.engagementRate] })) },
          { title: 'Publishing consistency', columns: [{ label: 'Week of', format: 'text' }, { label: 'Published', format: 'count' }, { label: 'Target', format: 'count' }], rows: a.consistency.weeks.map((w) => ({ cells: [w.week, w.published, a.consistency.target] })) },
          { title: 'QÉRA recommendations (estimates)', columns: [{ label: 'Recommendation', format: 'text' }, { label: 'Based on', format: 'text' }], rows: a.recommendations.map((r) => ({ cells: [r.text, r.basis === 'measured' ? 'Measured data' : 'QÉRA estimate'] })) },
        ] },
    ];
    return { name: `${name}.xlsx`, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: Buffer.from(reportsXlsx(reports)) };
  }
  const d = quintaraDocument({ eyebrow: 'QÉRA · Social Studio', title, subtitle: `The last ${a.days} days`, meta: [['Measured posts', String(a.measuredPosts)], ['Generated', day]], reference: `SOCIAL-${day}`, classification: 'Private · for you', author: 'QÉRA, for Quintara',
    cover: { mark: 'qera', kicker: 'QÉRA  ·  Social Studio', title, accent: `The last ${a.days} days`, lede: a.source === 'platform' ? 'Measured by the platforms, with QÉRA’s recommendations kept apart from the measurements.' : 'Nothing measured yet: only simulated or no publications in this period. Simulated figures are never mixed with measured ones.',
      strip: [['Published', String(a.published)], ['Measured posts', String(a.measuredPosts)], ['Classification', 'Private, for you']] } });
  let y = d.y;
  const { doc, fonts } = d;
  const kpi: [string, string][] = [['Published', String(a.published)], ['Impressions', a.totals.impressions.toLocaleString('en-ZA')], ['Engagement', pct(a.totals.engagementRate)], ['Consistency', `${a.consistency.met}/${a.consistency.of} weeks`]];
  const w = (d.width - 30) / 4;
  kpi.forEach(([l, v], i) => { const x = d.left + i * (w + 10); doc.save().roundedRect(x, y, w, 50, 6).fill(BRAND.panel).restore(); doc.fillColor(BRAND.muted).font(fonts.bodyMedium).fontSize(7).text(l.toUpperCase(), x + 10, y + 9, { width: w - 20, characterSpacing: 0.6 }); doc.fillColor(BRAND.emerald).font(fonts.body).fontSize(16).text(v, x + 10, y + 22, { width: w - 20 }); });
  y += 66;
  y = d.paragraph(a.source === 'platform' ? 'Every figure below was measured by the platforms. Simulated (sandbox) publications are left out.' : a.source === 'sandbox' ? 'Only simulated (sandbox) publications in this period: there are no measured figures yet.' : 'Nothing was published in this period.', y, { italic: true, colour: BRAND.muted, size: 8.6 }) + 6;
  y = d.heading('By platform', y, 14);
  for (const p of a.byPlatform) y = d.paragraph(`${p.label}: ${p.published} published · ${p.impressions.toLocaleString('en-ZA')} impressions · ${p.likes} likes · ${p.comments} comments · ${p.shares} shares · ${p.clicks} clicks · engagement ${pct(p.engagementRate)}`, y, { size: 9 });
  y = d.heading('Followers', y, 14);
  for (const f of a.followers) y = d.paragraph(`${f.label}${f.sandbox ? ' (sandbox)' : ''}: ${f.now ?? '–'}${f.start !== null && f.now !== null ? ` (${f.now - f.start >= 0 ? '+' : ''}${f.now - f.start} in the period)` : ''}`, y, { size: 9 });
  if (a.top.length) { y = d.heading('Best-performing content', y, 14); for (const t of a.top) y = d.paragraph(`${platformLabel(t.platform)} · ${t.publishedAt.slice(0, 10)} · “${t.title}” — ${t.impressions.toLocaleString('en-ZA')} impressions, ${pct(t.engagementRate)} engagement`, y, { size: 9 }); }
  if (a.campaigns.length) { y = d.heading('Campaigns', y, 14); for (const c of a.campaigns) y = d.paragraph(`${c.name} (${c.status}): ${c.posts} posts · ${c.impressions.toLocaleString('en-ZA')} impressions · ${pct(c.engagementRate)}`, y, { size: 9 }); }
  y = d.heading('QÉRA’s recommendations', y, 14);
  y = d.paragraph('These are QÉRA’s estimates and suggestions, not measurements.', y, { italic: true, colour: BRAND.muted, size: 8.4 });
  for (const r of a.recommendations) y = d.paragraph(`•  ${r.text}${r.basis === 'measured' ? ' (based on measured data)' : ' (estimate)'}`, y, { size: 9 });
  return { name: `${name}.pdf`, mime: 'application/pdf', body: await d.finish() };
}
