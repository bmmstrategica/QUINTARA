/**
 * The Cape Town Intelligence Engine (see packages/domain/src/qera-platform.ts).
 *
 * Records come from three places: staff in the console (verified by a named person), trusted sources run on a
 * schedule (Open-Meteo weather; the City's notices feed and EskomSePush once configured), and partners. Every record
 * keeps its source, verification and last update; a record past its freshness window is shown as needing a check,
 * and unverified records are never shown to members or used by QÉRA as fact. The same tables serve any city: every
 * record belongs to a market.
 */
import { cityEntityInputSchema, CITY_DOMAINS, CITY_KINDS, EMERGENCY_NUMBERS, freshnessOf, outdoorsFrom } from '@quintara/domain';
import type { CityDomain, CityEntity, CityKind, CitySource, CityToday, Verification } from '@quintara/domain';
import { audit, requireStaff, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable, Row } from './db.ts';
import { HttpError, notFound, validation } from './errors.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
export type Fetcher = typeof fetch;

const SELECT = `SELECT e.*, s.name AS src_name, s.trusted AS src_trusted FROM city_entities e JOIN city_sources s ON s.key = e.source_key`;

export function toEntity(r: Row): CityEntity {
  const base = {
    verification: r.verification as Verification, verifiedAt: iso(r.verified_at), updatedAt: iso(r.updated_at)!, freshnessDays: Number(r.freshness_days), validUntil: iso(r.valid_until),
  };
  return {
    id: r.id as string, domain: r.domain as CityDomain, kind: r.kind as CityKind, category: r.category as string, name: r.name as string, summary: r.summary as string, body: r.body as string,
    attributes: (r.attributes as Record<string, unknown>) ?? {}, area: r.area as string, lat: r.lat === null ? null : Number(r.lat), lng: r.lng === null ? null : Number(r.lng), tags: (r.tags as string[]) ?? [],
    phone: r.phone as string, email: r.email as string, website: r.website as string, address: r.address as string, partnerId: (r.partner_id as string | null) ?? null,
    severity: r.severity as CityEntity['severity'], audience: r.audience as CityEntity['audience'],
    source: { key: r.source_key as string, name: (r.source_name as string) || (r.src_name as string), url: r.source_url as string, trusted: Boolean(r.src_trusted) },
    ...base, validFrom: iso(r.valid_from), freshness: freshnessOf(base),
  };
}

/** Who is asking: staff see everything; members see member-only records; everyone else what is for everyone. */
const viewer = (ctx: RequestContext) => ({ staff: ctx.staffRoles.length > 0, member: Boolean(ctx.session) });

export interface CityQuery { q?: string; domain?: string; kind?: string; category?: string; area?: string; limit?: number; includeUnverified?: boolean; filters?: Record<string, string | undefined> }

/**
 * Search the city: by words, domain, kind, category and area. Verified, current records first; records near the area
 * asked for next. Unverified records only for staff. Expired notices never.
 */
export async function searchCity(db: Queryable, ctx: RequestContext, query: CityQuery): Promise<CityEntity[]> {
  const v = viewer(ctx);
  const params: unknown[] = [ctx.marketId];
  const where = [`e.market_id = $1`, `e.verification <> 'retired'`, `(e.valid_until IS NULL OR e.valid_until > now())`];
  if (!(v.staff && query.includeUnverified)) where.push(`e.verification = 'verified'`);
  if (!v.member && !v.staff) where.push(`e.audience = 'everyone'`);
  if (query.domain && (CITY_DOMAINS as readonly string[]).includes(query.domain)) { params.push(query.domain); where.push(`e.domain = $${params.length}`); }
  if (query.kind && (CITY_KINDS as readonly string[]).includes(query.kind)) { params.push(query.kind); where.push(`e.kind = $${params.length}`); }
  if (query.category) { params.push(query.category.toLowerCase()); where.push(`lower(e.category) = $${params.length}`); }
  const words = (query.q ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 3).slice(0, 6);
  let score = '0';
  if (words.length) {
    const parts = words.map((w) => { params.push(`%${w}%`); const p = `$${params.length}`; return `(CASE WHEN lower(e.name) LIKE ${p} THEN 3 ELSE 0 END + CASE WHEN lower(e.category) LIKE ${p} OR lower(array_to_string(e.tags, ' ')) LIKE ${p} THEN 2 ELSE 0 END + CASE WHEN lower(e.summary) LIKE ${p} OR lower(e.area) LIKE ${p} THEN 1 ELSE 0 END)`; });
    score = parts.join(' + ');
    where.push(`(${score}) > 0`);
  }
  let near = '0';
  if (query.area) { params.push(query.area.toLowerCase()); near = `CASE WHEN lower(e.area) = $${params.length} THEN 2 WHEN e.area = '' THEN 1 ELSE 0 END`; }
  // Workspace filters (QÉRA Work Anywhere): measured speed, backup power, quiet for calls, price.
  const f = query.filters ?? {};
  if (f.minMbps && Number(f.minMbps) > 0) { params.push(Number(f.minMbps)); where.push(`coalesce((e.attributes->>'wifiMbps')::numeric, 0) >= $${params.length}`); }
  if (f.backupPower === 'true') where.push(`(e.attributes->>'backupPower') IN ('generator', 'inverter', 'solar', 'yes', 'true')`);
  if (f.calls === 'true') where.push(`(e.attributes->>'callSuitable') IN ('yes', 'true', 'booths')`);
  if (f.maxDay && Number(f.maxDay) > 0) { params.push(Math.round(Number(f.maxDay) * 100)); where.push(`coalesce((e.attributes->>'dayPriceMinor')::numeric, 0) <= $${params.length}`); }
  const limit = Math.min(Math.max(query.limit ?? 30, 1), 100);
  const rows = await db.query(`${SELECT} WHERE ${where.join(' AND ')}
    ORDER BY ${score === '0' ? '' : `(${score}) DESC, `}${near === '0' ? '' : `(${near}) DESC, `}CASE e.severity WHEN 'critical' THEN 3 WHEN 'warning' THEN 2 WHEN 'advisory' THEN 1 ELSE 0 END DESC, e.updated_at DESC LIMIT ${limit}`, params);
  const list = rows.map(toEntity);
  // A record that is verified but past its window is still shown, marked "Needs re-checking"; QÉRA says so.
  return list;
}

/** One record, with its neighbours in the knowledge graph and, for providers, how they have done. */
export async function getEntity(db: Queryable, ctx: RequestContext, id: string): Promise<CityEntity> {
  if (!UUID.test(id)) throw notFound('There is no such record.');
  const v = viewer(ctx);
  const r = (await db.query(`${SELECT} WHERE e.id = $1 AND e.market_id = $2`, [id, ctx.marketId]))[0];
  if (!r || (!v.staff && (r.verification !== 'verified' || (r.audience === 'members' && !v.member)))) throw notFound('There is no such record.');
  const e = toEntity(r);
  const related = await db.query(`SELECT x.id, x.name, x.kind, rel.kind AS relation FROM city_relations rel JOIN city_entities x ON x.id = CASE WHEN rel.from_id = $1 THEN rel.to_id ELSE rel.from_id END
    WHERE (rel.from_id = $1 OR rel.to_id = $1) AND (x.verification = 'verified' OR $2) ORDER BY rel.weight DESC LIMIT 12`, [id, v.staff]);
  e.related = related.map((x) => ({ id: x.id as string, name: x.name as string, kind: x.kind as CityKind, relation: x.relation as string }));
  if (e.kind === 'provider') e.reliability = (await providerReliability(db, [id]))[id] ?? { completed: 0, rating: null };
  return e;
}

/** How providers have done on Resolve requests: completed jobs and the average rating members gave. */
export async function providerReliability(db: Queryable, ids: string[]): Promise<Record<string, { completed: number; rating: number | null }>> {
  if (!ids.length) return {};
  const rows = await db.query(`SELECT provider_id, count(*) FILTER (WHERE status = 'completed') AS done, avg(rating) FILTER (WHERE rating IS NOT NULL) AS rating FROM qera_cases WHERE provider_id = ANY($1::uuid[]) GROUP BY provider_id`, [ids]);
  return Object.fromEntries(rows.map((r) => [r.provider_id as string, { completed: Number(r.done), rating: r.rating === null ? null : Math.round(Number(r.rating) * 10) / 10 }]));
}

/** Verified providers of a kind, near an area first, the most reliable first. Used by QÉRA Resolve. */
export async function matchProviders(db: Queryable, marketId: string, category: string, area: string, limit = 3): Promise<{ id: string; name: string; area: string; rating: number | null }[]> {
  const rows = await db.query(`SELECT e.id, e.name, e.area, (SELECT avg(rating) FROM qera_cases c WHERE c.provider_id = e.id AND c.rating IS NOT NULL) AS rating,
      (SELECT count(*) FROM qera_cases c WHERE c.provider_id = e.id AND c.status = 'completed') AS done
    FROM city_entities e WHERE e.market_id = $1 AND e.kind = 'provider' AND e.verification = 'verified' AND lower(e.category) = lower($2)
      AND (e.valid_until IS NULL OR e.valid_until > now())
    ORDER BY CASE WHEN $3 <> '' AND (lower(e.area) = lower($3) OR lower(array_to_string(e.tags, ' ')) LIKE '%' || lower($3) || '%') THEN 0 ELSE 1 END, coalesce((SELECT avg(rating) FROM qera_cases c WHERE c.provider_id = e.id AND c.rating IS NOT NULL), 3.5) DESC, e.name LIMIT $4`,
  [marketId, category, area, limit]);
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, area: r.area as string, rating: r.rating === null ? null : Math.round(Number(r.rating) * 10) / 10 }));
}

/** Safety: the official emergency numbers and current safety notices. Open to everyone, always. */
export async function safety(db: Queryable, ctx: RequestContext): Promise<{ numbers: typeof EMERGENCY_NUMBERS; contacts: CityEntity[]; alerts: CityEntity[] }> {
  const rows = await db.query(`${SELECT} WHERE e.market_id = $1 AND e.verification = 'verified' AND (e.kind = 'emergency' OR (e.domain = 'safety' AND e.kind IN ('notice', 'guidance'))) AND (e.valid_until IS NULL OR e.valid_until > now()) ORDER BY e.kind, e.severity DESC, e.name`, [ctx.marketId]);
  const all = rows.map(toEntity);
  return { numbers: EMERGENCY_NUMBERS, contacts: all.filter((e) => e.kind === 'emergency'), alerts: all.filter((e) => e.kind !== 'emergency') };
}

/** The city today: the weather and what it allows, and the notices that matter in the area given. */
export async function cityToday(db: Queryable, ctx: RequestContext, area = ''): Promise<CityToday> {
  const w = (await db.query(`${SELECT} WHERE e.market_id = $1 AND e.kind = 'weather' AND e.verification = 'verified' ORDER BY e.updated_at DESC LIMIT 1`, [ctx.marketId]))[0];
  let weather: CityToday['weather'] = null;
  if (w) {
    const a = (w.attributes as Record<string, number | string>) ?? {};
    const fresh = Date.now() - new Date(w.updated_at as string).getTime() < 6 * 3_600_000;
    if (fresh) {
      const t = Number(a.temperatureC), wind = Number(a.windKmh), gust = Number(a.gustKmh);
      weather = { summary: String(w.summary), temperatureC: t, windKmh: wind, gustKmh: gust, outdoors: outdoorsFrom({ temperatureC: t, windKmh: wind, gustKmh: gust, precipitationMm: Number(a.precipitationMm ?? 0), rainChance: a.rainChance === undefined ? null : Number(a.rainChance) }), source: (w.source_name as string) || 'Open-Meteo', updatedAt: iso(w.updated_at)! };
    }
  }
  const params: unknown[] = [ctx.marketId];
  let areaClause = '';
  if (area) { params.push(area.toLowerCase()); areaClause = `AND (e.area = '' OR lower(e.area) = $2 OR lower(array_to_string(e.tags, ' ')) LIKE '%' || $2 || '%')`; }
  const notices = (await db.query(`${SELECT} WHERE e.market_id = $1 AND e.kind = 'notice' AND e.verification = 'verified' AND (e.valid_from IS NULL OR e.valid_from <= now() + interval '2 days') AND (e.valid_until IS NULL OR e.valid_until > now()) ${areaClause}
    ORDER BY CASE e.severity WHEN 'critical' THEN 3 WHEN 'warning' THEN 2 WHEN 'advisory' THEN 1 ELSE 0 END DESC, e.updated_at DESC LIMIT 8`, params)).map(toEntity);
  return { weather, notices, area };
}

/* ---------- Staff: records, verification, the graph and sources ---------- */

const PERM = 'admin.content.manage' as const;
const canCity = (ctx: RequestContext) => { if (ctx.staffRoles.includes('admin') || ctx.staffRoles.includes('concierge') || ctx.staffRoles.includes('content') || ctx.staffRoles.includes('executive_admin')) return ctx.userId!; return requireStaff(ctx, PERM); };

// Reading the city's knowledge is for whoever the console shows City Intelligence to; changing it stays with canCity.
const readCity = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.qera.view', 'admin.content.manage']);

export async function listForStaff(db: Queryable, ctx: RequestContext, query: CityQuery & { state?: string }) {
  readCity(ctx);
  const list = await searchCity(db, ctx, { ...query, includeUnverified: true, limit: 100 });
  const state = query.state;
  return state ? list.filter((e) => (state === 'stale' ? e.freshness === 'stale' : state === 'unverified' ? e.freshness === 'unverified' : e.freshness === 'current')) : list;
}

export async function saveEntity(db: Db, ctx: RequestContext, id: string | null, body: unknown): Promise<CityEntity> {
  const staffId = canCity(ctx);
  const parsed = cityEntityInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const e = parsed.data;
  const values = [e.domain, e.kind, e.category, e.name, e.summary, e.body, JSON.stringify(e.attributes), e.area, e.lat, e.lng, e.tags, e.phone, e.email, e.website, e.address, e.partnerId, e.severity, e.audience, e.sourceName, e.sourceUrl, e.freshnessDays, e.validFrom, e.validUntil, staffId];
  let row: Row | undefined;
  if (id) {
    if (!UUID.test(id)) throw notFound('There is no such record.');
    row = (await db.query(`UPDATE city_entities SET domain = $1, kind = $2, category = $3, name = $4, summary = $5, body = $6, attributes = $7::jsonb, area = $8, lat = $9, lng = $10, tags = $11, phone = $12, email = $13, website = $14, address = $15,
        partner_id = $16, severity = $17, audience = $18, source_name = $19, source_url = $20, freshness_days = $21, valid_from = $22, valid_until = $23, updated_by = $24, updated_at = now(),
        verification = CASE WHEN $26::boolean THEN 'verified' ELSE verification END, verified_at = CASE WHEN $26::boolean THEN now() ELSE verified_at END, verified_by = CASE WHEN $26::boolean THEN $24 ELSE verified_by END
      WHERE id = $25 AND market_id = $27 RETURNING id`, [...values, id, e.verify, ctx.marketId]))[0];
    if (!row) throw notFound('There is no such record.');
  } else {
    row = (await db.query(`INSERT INTO city_entities (domain, kind, category, name, summary, body, attributes, area, lat, lng, tags, phone, email, website, address, partner_id, severity, audience, source_name, source_url, freshness_days, valid_from, valid_until, updated_by, market_id, source_key, verification, verified_at, verified_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, 'staff', CASE WHEN $26::boolean THEN 'verified' ELSE 'unverified' END, CASE WHEN $26::boolean THEN now() END, CASE WHEN $26::boolean THEN $24::uuid END) RETURNING id`,
    [...values, ctx.marketId, e.verify]))[0];
  }
  await audit(db, staffId, id ? 'city.updated' : 'city.created', 'city_entity', row!.id as string, { verified: e.verify });
  return getEntity(db, ctx, row!.id as string);
}

/** Verify (a named person checked it now), dispute, or retire a record. */
export async function setVerification(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<CityEntity> {
  const staffId = canCity(ctx);
  const to = (body as { verification?: unknown } | null)?.verification;
  if (to !== 'verified' && to !== 'disputed' && to !== 'retired' && to !== 'unverified') throw validation([{ path: ['verification'], message: 'Verify, dispute or retire' }]);
  const done = UUID.test(id) ? await db.query(`UPDATE city_entities SET verification = $2, verified_at = CASE WHEN $2 = 'verified' THEN now() ELSE verified_at END, verified_by = CASE WHEN $2 = 'verified' THEN $3::uuid ELSE verified_by END, updated_at = now(), updated_by = $3 WHERE id = $1 AND market_id = $4 RETURNING id`, [id, to, staffId, ctx.marketId]) : [];
  if (!done[0]) throw notFound('There is no such record.');
  await audit(db, staffId, `city.${to}`, 'city_entity', id);
  return getEntity(db, ctx, id);
}

export async function relate(db: Db, ctx: RequestContext, body: unknown): Promise<void> {
  const staffId = canCity(ctx);
  const b = (body ?? {}) as { fromId?: string; toId?: string; kind?: string; remove?: boolean };
  const kinds = ['located_in', 'near', 'serves', 'hosts', 'part_of', 'offers', 'alternative_to', 'affects'];
  if (!b.fromId || !b.toId || !UUID.test(b.fromId) || !UUID.test(b.toId) || !kinds.includes(b.kind ?? '') || b.fromId === b.toId) throw validation([{ path: ['kind'], message: 'Choose two records and how they relate' }]);
  if (b.remove) await db.query('DELETE FROM city_relations WHERE from_id = $1 AND to_id = $2 AND kind = $3', [b.fromId, b.toId, b.kind]);
  else await db.query('INSERT INTO city_relations (from_id, to_id, kind) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [b.fromId, b.toId, b.kind]);
  await audit(db, staffId, b.remove ? 'city.unrelated' : 'city.related', 'city_entity', b.fromId, { to: b.toId, kind: b.kind });
}

const toSource = (r: Row): CitySource => ({ key: r.key as string, name: r.name as string, kind: r.kind as CitySource['kind'], url: r.url as string, trusted: Boolean(r.trusted), status: r.status as CitySource['status'], everyMinutes: Number(r.every_minutes), lastRunAt: iso(r.last_run_at), lastOkAt: iso(r.last_ok_at), lastError: r.last_error as string, records: Number(r.records), notes: r.notes as string });
export async function listSources(db: Queryable, ctx: RequestContext): Promise<CitySource[]> {
  readCity(ctx);
  return (await db.query('SELECT * FROM city_sources ORDER BY (status = \'active\') DESC, name')).map(toSource);
}
export async function updateSource(db: Db, ctx: RequestContext, key: string, body: unknown): Promise<CitySource> {
  const staffId = canCity(ctx);
  const b = (body ?? {}) as { url?: unknown; status?: unknown; everyMinutes?: unknown };
  const url = typeof b.url === 'string' ? b.url.trim().slice(0, 500) : null;
  if (url && !/^https:\/\//.test(url)) throw validation([{ path: ['url'], message: 'Use an https address' }]);
  const status = b.status === 'active' || b.status === 'paused' ? b.status : null;
  const every = typeof b.everyMinutes === 'number' && b.everyMinutes >= 5 && b.everyMinutes <= 10080 ? Math.round(b.everyMinutes) : null;
  const row = (await db.query(`UPDATE city_sources SET url = coalesce($2, url), status = coalesce($3, status), every_minutes = coalesce($4, every_minutes), updated_at = now() WHERE key = $1 RETURNING *`, [key, url, status, every]))[0];
  if (!row) throw notFound('There is no such source.');
  await audit(db, staffId, 'city.source_updated', 'city_source', null, { key, status });
  return toSource(row);
}

/* ---------- Connectors: trusted sources run on a schedule ---------- */

async function upsert(db: Queryable, marketId: string, sourceKey: string, externalId: string, e: { domain: CityDomain; kind: CityKind; category: string; name: string; summary: string; body?: string; attributes?: Record<string, unknown>; area?: string; severity?: string; sourceName: string; sourceUrl: string; freshnessDays: number; validFrom?: string | null; validUntil?: string | null; trusted: boolean }) {
  await db.query(`INSERT INTO city_entities (market_id, source_key, external_id, domain, kind, category, name, summary, body, attributes, area, severity, source_name, source_url, freshness_days, valid_from, valid_until, verification, verified_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15, $16, $17, CASE WHEN $18::boolean THEN 'verified' ELSE 'unverified' END, CASE WHEN $18::boolean THEN now() END)
    ON CONFLICT (source_key, external_id) DO UPDATE SET name = EXCLUDED.name, summary = EXCLUDED.summary, body = EXCLUDED.body, attributes = EXCLUDED.attributes, area = EXCLUDED.area, severity = EXCLUDED.severity,
      source_url = EXCLUDED.source_url, valid_from = EXCLUDED.valid_from, valid_until = EXCLUDED.valid_until, updated_at = now(),
      verified_at = CASE WHEN city_entities.verification = 'verified' AND $18::boolean THEN now() ELSE city_entities.verified_at END`,
  [marketId, sourceKey, externalId, e.domain, e.kind, e.category, e.name.slice(0, 160), e.summary.slice(0, 600), (e.body ?? '').slice(0, 6000), JSON.stringify(e.attributes ?? {}), e.area ?? '', e.severity ?? 'info', e.sourceName, e.sourceUrl, e.freshnessDays, e.validFrom ?? null, e.validUntil ?? null, e.trusted]);
}

const WEATHER_CODES: Record<number, string> = { 0: 'Clear', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 95: 'Thunderstorms' };

/** Open-Meteo: current conditions and today's forecast for the city's centre. Keyless; attribution kept. */
export async function runOpenMeteo(db: Queryable, fetcher: Fetcher, market: { id: string; lat: number; lng: number }): Promise<number> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${market.lat}&longitude=${market.lng}&current=temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_gusts_10m_max&timezone=auto&forecast_days=1`;
  const r = await fetcher(url, { headers: { accept: 'application/json', 'user-agent': 'QuintaraQERA/1.0 (+https://quintaraapp.com)' }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`Open-Meteo answered ${r.status}`);
  const d = await r.json() as { current?: Record<string, number>; daily?: Record<string, number[]> };
  const c = d.current;
  if (!c || typeof c.temperature_2m !== 'number') throw new Error('Open-Meteo sent no current conditions');
  const daily = d.daily ?? {};
  const attrs = { temperatureC: c.temperature_2m, windKmh: c.wind_speed_10m ?? 0, gustKmh: Math.max(c.wind_gusts_10m ?? 0, 0), precipitationMm: c.precipitation ?? 0, weatherCode: c.weather_code,
    maxC: daily.temperature_2m_max?.[0] ?? null, minC: daily.temperature_2m_min?.[0] ?? null, rainChance: daily.precipitation_probability_max?.[0] ?? null, maxGustKmh: daily.wind_gusts_10m_max?.[0] ?? null };
  const out = outdoorsFrom({ temperatureC: attrs.temperatureC, windKmh: attrs.windKmh, gustKmh: Math.max(attrs.gustKmh, attrs.maxGustKmh ?? 0), precipitationMm: attrs.precipitationMm, rainChance: attrs.rainChance });
  const sky = WEATHER_CODES[c.weather_code ?? -1] ?? 'Conditions';
  const summary = `${sky}, ${Math.round(attrs.temperatureC)}°C${attrs.maxC !== null ? ` (high ${Math.round(attrs.maxC)}°C)` : ''}, wind ${Math.round(attrs.windKmh)} km/h${attrs.maxGustKmh ? ` gusting ${Math.round(attrs.maxGustKmh)} km/h` : ''}${attrs.rainChance !== null ? `, ${attrs.rainChance}% chance of rain` : ''}.`;
  await upsert(db, market.id, 'open-meteo', `weather:${market.id}`, { domain: 'weather', kind: 'weather', category: 'weather', name: 'Weather today', summary, attributes: { ...attrs, outdoors: out }, sourceName: 'Open-Meteo (CC BY 4.0)', sourceUrl: 'https://open-meteo.com', freshnessDays: 1, trusted: true });
  return 1;
}

/** MET Norway's Locationforecast (keyless; identifies Quintara as its terms ask). The fallback for weather. */
export async function runMetNorway(db: Queryable, fetcher: Fetcher, market: { id: string; lat: number; lng: number }): Promise<number> {
  const r = await fetcher(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${market.lat.toFixed(4)}&lon=${market.lng.toFixed(4)}`, { headers: { accept: 'application/json', 'user-agent': 'QuintaraQERA/1.0 https://quintaraapp.com' }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`MET Norway answered ${r.status}`);
  const d = await r.json() as { properties?: { timeseries?: { time: string; data: { instant: { details: Record<string, number> }; next_1_hours?: { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } }; next_6_hours?: { details?: { air_temperature_max?: number; precipitation_amount?: number } } } }[] } };
  const series = d.properties?.timeseries ?? [];
  const now = series[0];
  if (!now || typeof now.data.instant.details.air_temperature !== 'number') throw new Error('MET Norway sent no current conditions');
  const t = now.data.instant.details.air_temperature!, wind = Math.round((now.data.instant.details.wind_speed ?? 0) * 3.6);
  const today = series.slice(0, 12).map((x) => x.data.instant.details);
  const maxWind = Math.round(Math.max(...today.map((x) => x.wind_speed ?? 0)) * 3.6);
  const maxC = Math.max(...today.map((x) => x.air_temperature ?? t));
  const rain = now.data.next_1_hours?.details?.precipitation_amount ?? 0;
  const symbol = (now.data.next_1_hours?.summary?.symbol_code ?? '').replace(/_(day|night|polartwilight)$/, '').replace(/_/g, ' ');
  // MET's compact forecast has no gust figure: the strongest sustained wind today is used, and said to be so.
  const out = outdoorsFrom({ temperatureC: t, windKmh: wind, gustKmh: maxWind, precipitationMm: rain, rainChance: null });
  const summary = `${symbol ? symbol.charAt(0).toUpperCase() + symbol.slice(1) : 'Conditions'}, ${Math.round(t)}°C (high ${Math.round(maxC)}°C), wind ${wind} km/h, up to ${maxWind} km/h today.`;
  await upsert(db, market.id, 'open-meteo', `weather:${market.id}`, { domain: 'weather', kind: 'weather', category: 'weather', name: 'Weather today', summary, attributes: { temperatureC: t, windKmh: wind, gustKmh: maxWind, precipitationMm: rain, maxC, rainChance: null, outdoors: out }, sourceName: 'MET Norway (CC BY 4.0)', sourceUrl: 'https://api.met.no', freshnessDays: 1, trusted: true });
  return 1;
}

/** An RSS or Atom feed of official notices: each item becomes a notice, verified because the source is trusted. */
export async function runNoticeFeed(db: Queryable, fetcher: Fetcher, source: { key: string; name: string; url: string; trusted: boolean }, marketId: string): Promise<number> {
  const r = await fetcher(source.url, { headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml', 'user-agent': 'QuintaraQERA/1.0 (+https://quintaraapp.com)' }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`${source.name} answered ${r.status}`);
  const xml = (await r.text()).slice(0, 2_000_000);
  const items = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/g)].slice(0, 40).map((m) => m[0]);
  const tag = (s: string, t: string) => { const x = new RegExp(`<${t}[^>]*>([\\s\\S]*?)<\\/${t}>`).exec(s)?.[1] ?? ''; return x.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim(); };
  const link = (s: string) => /<link[^>]*href="([^"]+)"/.exec(s)?.[1] ?? tag(s, 'link');
  let n = 0;
  for (const it of items) {
    const title = tag(it, 'title'); if (title.length < 3) continue;
    const text = `${title} ${tag(it, 'description') || tag(it, 'summary')}`.toLowerCase();
    const category = /water|pipe|burst|supply/.test(text) ? 'water' : /electric|power|outage|load.?shedding/.test(text) ? 'electricity' : /refuse|waste|collection|bin/.test(text) ? 'refuse' : /road|closure|traffic|detour/.test(text) ? 'road_closure' : /myciti|bus|train|transport/.test(text) ? 'public_transport' : 'municipal';
    const domain: CityDomain = category === 'road_closure' || category === 'public_transport' ? 'mobility' : 'city_services';
    const published = tag(it, 'pubDate') || tag(it, 'updated') || tag(it, 'published');
    const at = published && !Number.isNaN(Date.parse(published)) ? new Date(published) : new Date();
    const id = tag(it, 'guid') || tag(it, 'id') || link(it) || title;
    await upsert(db, marketId, source.key, id.slice(0, 300), { domain, kind: 'notice', category, name: title, summary: (tag(it, 'description') || tag(it, 'summary')).slice(0, 600), sourceName: source.name, sourceUrl: link(it).slice(0, 500), freshnessDays: 7, validFrom: at.toISOString(), validUntil: new Date(at.getTime() + 7 * 86_400_000).toISOString(), severity: /burst|outage|urgent|emergency/.test(text) ? 'warning' : 'advisory', trusted: source.trusted });
    n++;
  }
  return n;
}

/** EskomSePush: the national load-shedding status. Needs a business API token on the server. */
export async function runEskomSePush(db: Queryable, fetcher: Fetcher, token: string, marketId: string): Promise<number> {
  const r = await fetcher('https://developer.sepush.co.za/business/2.0/status', { headers: { token, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`EskomSePush answered ${r.status}`);
  const d = await r.json() as { status?: { capetown?: { stage?: string; name?: string }; eskom?: { stage?: string } } };
  const stage = Number(d.status?.capetown?.stage ?? d.status?.eskom?.stage ?? 0);
  await upsert(db, marketId, 'eskomsepush', `status:${marketId}`, { domain: 'city_services', kind: 'notice', category: 'load_shedding', name: stage > 0 ? `Load-shedding: stage ${stage}` : 'No load-shedding at the moment', summary: stage > 0 ? `${d.status?.capetown?.name ?? 'Cape Town'} is on stage ${stage}. Check your area's schedule.` : 'There is no load-shedding at the moment.', attributes: { stage }, severity: stage >= 4 ? 'warning' : stage > 0 ? 'advisory' : 'info', sourceName: 'EskomSePush', sourceUrl: 'https://sepush.co.za', freshnessDays: 1, validUntil: new Date(Date.now() + 6 * 3_600_000).toISOString(), trusted: true });
  return 1;
}

/** Runs every source that is due. Failures are recorded on the source and never stop the others. */
export async function runCitySources(db: Db, fetcher: Fetcher = fetch, env: Record<string, string | undefined> = process.env, force: string | null = null): Promise<{ key: string; ok: boolean; records: number; error?: string }[]> {
  const sources = (await db.query(`SELECT * FROM city_sources WHERE ${force ? 'key = $1' : `status IN ('active', 'error', 'not_configured') AND (last_run_at IS NULL OR last_run_at < now() - make_interval(mins => every_minutes))`}`, force ? [force] : [])).map(toSource);
  const markets = await db.query<{ id: string; slug: string }>('SELECT id, slug FROM markets WHERE is_active');
  const CENTRES: Record<string, [number, number]> = { 'cape-town': [-33.9249, 18.4241], johannesburg: [-26.2041, 28.0473], durban: [-29.8587, 31.0218] };
  const out: { key: string; ok: boolean; records: number; error?: string }[] = [];
  for (const s of sources) {
    let records = 0, configured = true;
    try {
      if (s.key === 'open-meteo') {
        // Open-Meteo first; when it refuses (it rate-limits shared cloud addresses), MET Norway's forecast instead.
        for (const m of markets) {
          const c = CENTRES[m.slug] ?? (m.slug.includes('cape') ? CENTRES['cape-town'] : null);
          if (!c) continue;
          try { records += await runOpenMeteo(db, fetcher, { id: m.id, lat: c[0], lng: c[1] }); }
          catch (first) { try { records += await runMetNorway(db, fetcher, { id: m.id, lat: c[0], lng: c[1] }); } catch { throw first; } }
        }
      } else if (s.key === 'eskomsepush') {
        const token = (env.ESP_API_TOKEN ?? '').trim();
        if (!token) configured = false;
        else for (const m of markets.filter((x) => x.slug.includes('cape'))) records += await runEskomSePush(db, fetcher, token, m.id);
      } else if (s.kind === 'feed' && s.url) {
        for (const m of markets.filter((x) => x.slug.includes('cape'))) records += await runNoticeFeed(db, fetcher, s, m.id);
      } else configured = s.kind === 'manual' || s.kind === 'partner';
      if (!configured) { if (s.status !== 'pending_agreement') await db.query(`UPDATE city_sources SET status = 'not_configured', last_run_at = now() WHERE key = $1`, [s.key]); continue; }
      if (s.kind === 'manual' || s.kind === 'partner') { await db.query(`UPDATE city_sources SET last_run_at = now(), records = (SELECT count(*) FROM city_entities WHERE source_key = $1) WHERE key = $1`, [s.key]); continue; }
      await db.query(`UPDATE city_sources SET status = 'active', last_run_at = now(), last_ok_at = now(), last_error = '', records = (SELECT count(*) FROM city_entities WHERE source_key = $1) WHERE key = $1`, [s.key]);
      out.push({ key: s.key, ok: true, records });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 300) : 'Failed';
      await db.query(`UPDATE city_sources SET status = 'error', last_run_at = now(), last_error = $2 WHERE key = $1`, [s.key, message]);
      out.push({ key: s.key, ok: false, records, error: message });
    }
  }
  return out;
}

export async function runSourceNow(db: Db, ctx: RequestContext, key: string, fetcher: Fetcher = fetch) {
  const staffId = canCity(ctx);
  const done = await runCitySources(db, fetcher, process.env, key);
  await audit(db, staffId, 'city.source_run', 'city_source', null, { key });
  if (!done.length) throw new HttpError(409, 'This source has nothing to run until it is configured or agreed.');
  return done[0];
}

/** The official emergency contacts as city records (Safety), so they sit in the graph with everything else. */
export async function addCityBasics(db: Queryable, marketId: string): Promise<void> {
  const rows: [string, string, string, string][] = [
    ['e-112', 'Emergency from any mobile: 112', 'Free from any mobile phone, even without airtime; routes to the right service.', '112'],
    ['e-saps', 'Police (SAPS): 10111', 'Crime in progress, break-ins and hijacking.', '10111'],
    ['e-ambulance', 'Ambulance: 10177', 'Medical emergencies.', '10177'],
    ['e-coct', 'City of Cape Town emergencies: 107', 'Fire, rescue and City emergencies: 107 from a landline, 021 480 7700 from a mobile.', '021 480 7700'],
    ['e-nsri', 'Sea rescue (NSRI): 087 094 9774', 'Emergencies at sea or on the coast.', '087 094 9774'],
    ['e-wsar', 'Mountain rescue: 021 937 0300', 'Wilderness Search and Rescue: lost or injured on Table Mountain or the mountains.', '021 937 0300'],
  ];
  for (const [id, name, summary, phone] of rows) {
    await db.query(`INSERT INTO city_entities (market_id, source_key, external_id, domain, kind, category, name, summary, phone, source_name, freshness_days, verification, verified_at)
      VALUES ($1, 'staff', $2, 'safety', 'emergency', 'safety', $3, $4, $5, 'Official emergency numbers', 365, 'verified', now()) ON CONFLICT (source_key, external_id) DO NOTHING`, [marketId, `${marketId}:${id}`, name, summary, phone]);
  }
}
