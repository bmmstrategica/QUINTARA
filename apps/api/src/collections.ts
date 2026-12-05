/**
 * Collections, "curated by the house": cards on the home page, each a theme of the city's calendar that opens the
 * experiences of one type. Staff write them in the console (Home page), one list per city.
 */
import { homeCollectionInputSchema } from '@quintara/domain';
import type { HomeCollection, StaffHomeCollection } from '@quintara/domain';
import { audit, requireStaff } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Queryable, Row } from './db.ts';
import { conflict, HttpError, notFound, validation } from './errors.ts';
import { mediaPath, dropIfUnused } from './media.ts';

const UUID = /^[0-9a-f-]{36}$/i;
const MAX_PER_CITY = 12;

const toCollection = (row: Row): HomeCollection => ({
  id: row.id as string, title: row.title as string, subtitle: row.subtitle as string, category: row.category as string,
  src: row.media_id ? mediaPath(row.media_id as string) : null, altText: row.alt_text as string,
});
const toStaff = (row: Row): StaffHomeCollection => ({ ...toCollection(row), imageId: (row.media_id as string | null) ?? null, position: Number(row.position), isActive: Boolean(row.is_active) });

export async function listCollections(db: Queryable, marketId: string): Promise<HomeCollection[]> {
  return (await db.query('SELECT * FROM home_collections WHERE is_active AND market_id = $1 ORDER BY position, created_at LIMIT $2', [marketId, MAX_PER_CITY])).map(toCollection);
}

export async function listCollectionsForStaff(db: Queryable, ctx: RequestContext): Promise<StaffHomeCollection[]> {
  requireStaff(ctx, 'admin.content.manage');
  return (await db.query('SELECT * FROM home_collections WHERE market_id = $1 ORDER BY position, created_at', [ctx.marketId])).map(toStaff);
}

/** The types of experience in the city being worked in (not cancelled), offered as what a collection opens. */
export async function listCollectionCategories(db: Queryable, ctx: RequestContext): Promise<string[]> {
  requireStaff(ctx, 'admin.content.manage');
  return (await db.query<{ category: string }>(`SELECT DISTINCT category FROM experiences WHERE market_id = $1 AND status <> 'cancelled' ORDER BY category`, [ctx.marketId])).map((r) => r.category);
}

async function checkImage(db: Queryable, imageId: string | null | undefined) {
  if (imageId && !(await db.query('SELECT 1 FROM media WHERE id = $1', [imageId]))[0]) throw new HttpError(422, 'That photograph was not found.', { imageId: 'Not found' });
}

export async function createCollection(db: Queryable, ctx: RequestContext, marketId: string, body: unknown): Promise<StaffHomeCollection> {
  const staffId = requireStaff(ctx, 'admin.content.manage');
  const parsed = homeCollectionInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const d = parsed.data;
  await checkImage(db, d.imageId);
  const count = Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM home_collections WHERE market_id = $1', [marketId]))[0]!.n);
  if (count >= MAX_PER_CITY) throw conflict(`The home page holds up to ${MAX_PER_CITY} collections for each city. Remove one first.`);
  const position = d.position || Number((await db.query<{ n: string }>('SELECT COALESCE(max(position), 0) + 10 AS n FROM home_collections WHERE market_id = $1', [marketId]))[0]!.n);
  const row = (await db.query(`INSERT INTO home_collections (market_id, title, subtitle, category, media_id, alt_text, position, is_active)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`, [marketId, d.title, d.subtitle, d.category, d.imageId, d.altText, position, d.isActive]))[0]!;
  await audit(db, staffId, 'home_collection.created', 'home_collection', row.id as string, { title: d.title, category: d.category });
  return toStaff(row);
}

const COLUMNS = { title: 'title', subtitle: 'subtitle', category: 'category', imageId: 'media_id', altText: 'alt_text', position: 'position', isActive: 'is_active' } as const;

/** Changes only the fields sent. `imageId: null` goes back to the house photograph for the collection's type. */
export async function updateCollection(db: Queryable, ctx: RequestContext, id: string, body: unknown): Promise<StaffHomeCollection> {
  const staffId = requireStaff(ctx, 'admin.content.manage');
  if (!UUID.test(id)) throw notFound('This collection does not exist.');
  const parsed = homeCollectionInputSchema.partial().safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const sent = body && typeof body === 'object' ? Object.keys(body) : [];
  const entries = (Object.entries(parsed.data) as [keyof typeof COLUMNS, unknown][]).filter(([k, v]) => v !== undefined && sent.includes(k) && k in COLUMNS);
  await checkImage(db, parsed.data.imageId);
  // Staff work in one city at a time: a collection of another city is not theirs to change from here.
  const where = 'WHERE id = $1 AND market_id = $2';
  const before = entries.some(([k]) => k === 'imageId') ? (await db.query<{ media_id: string | null }>('SELECT media_id FROM home_collections WHERE id = $1 AND market_id = $2', [id, ctx.marketId]))[0] : undefined;
  if (entries.length) {
    const done = await db.query(`UPDATE home_collections SET ${entries.map(([k], i) => `${COLUMNS[k]} = $${i + 3}`).join(', ')}, updated_at = now() ${where} RETURNING id`, [id, ctx.marketId, ...entries.map(([, v]) => v)]);
    if (!done[0]) throw notFound('This collection does not exist.');
    await audit(db, staffId, 'home_collection.updated', 'home_collection', id, Object.fromEntries(entries));
    // A replaced (or removed) photograph is deleted at once, unless it is used somewhere else too.
    if (before?.media_id && before.media_id !== parsed.data.imageId) await dropIfUnused(db, [before.media_id]);
  }
  const row = (await db.query(`SELECT * FROM home_collections ${where}`, [id, ctx.marketId]))[0];
  if (!row) throw notFound('This collection does not exist.');
  return toStaff(row);
}

export async function deleteCollection(db: Queryable, ctx: RequestContext, id: string): Promise<void> {
  const staffId = requireStaff(ctx, 'admin.content.manage');
  const row = UUID.test(id) ? (await db.query<{ title: string; media_id: string | null }>('DELETE FROM home_collections WHERE id = $1 AND market_id = $2 RETURNING title, media_id', [id, ctx.marketId]))[0] : undefined;
  if (!row) throw notFound('This collection does not exist.');
  await audit(db, staffId, 'home_collection.deleted', 'home_collection', id, { title: row.title });
  await dropIfUnused(db, [row.media_id]);
}
