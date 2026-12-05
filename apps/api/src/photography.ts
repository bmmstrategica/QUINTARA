/**
 * Photography: the photographs staff add for experiences, partners and services, and a library of photographs kept
 * for later. Uploading itself is done by media.ts (checked, cleaned, resized); this module records where each
 * photograph is used, in what order, with its description for screen readers, caption and credit.
 *
 * Who may do what follows what the photograph illustrates: experiences need admin.experiences.manage or
 * admin.content.manage, partners and services admin.providers.manage, and the library any of these. The apps receive an item's photographs with
 * the item itself, so a photograph is only ever shown to someone who can already see what it illustrates.
 */
import { z } from 'zod';
import { SCENES } from '@quintara/design-tokens';
import { PHOTO_AREAS, staffCanAny } from '@quintara/domain';
import type { HousePhotos, PhotoArea, PhotoSubjectArea, SitePhoto, StaffPermission } from '@quintara/domain';
import { audit, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Queryable, Row } from './db.ts';
import { HttpError, notFound, validation } from './errors.ts';
import { dropIfUnused, mediaPath } from './media.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Enough for a full gallery, few enough that a page stays quick. */
export const MAX_PHOTOS_PER_ITEM = 24;

export const AREA_PERMISSION: Record<PhotoArea, readonly StaffPermission[]> = {
  experience: ['admin.experiences.manage', 'admin.content.manage'], partner: ['admin.providers.manage'], service: ['admin.providers.manage'],
  library: ['admin.content.manage', 'admin.experiences.manage', 'admin.providers.manage'],
  house: ['admin.content.manage'],
};
/** The table each area's photographs illustrate, and the column naming the item. */
const SUBJECTS: Record<PhotoSubjectArea, { table: string; name: string }> = {
  experience: { table: 'experiences', name: 'title' }, partner: { table: 'partners', name: 'name' }, service: { table: 'lifestyle_services', name: 'name' },
};

export interface StaffPhotograph extends SitePhoto {
  area: PhotoArea; subjectId: string | null; subjectName: string | null; scene: string | null; position: number; isActive: boolean;
  width: number | null; height: number | null; createdAt: string;
}

const toSitePhoto = (row: Row): SitePhoto => ({ id: row.id as string, src: mediaPath(row.media_id as string), alt: row.alt_text as string, caption: row.caption as string, credit: row.credit as string, focusX: Number(row.focus_x ?? 50), focusY: Number(row.focus_y ?? 50) });

/** The photographs shown with each of these items, cover first. Items without any are left out of the map. */
export async function photosFor(db: Queryable, area: PhotoSubjectArea, ids: string[]): Promise<Map<string, SitePhoto[]>> {
  const map = new Map<string, SitePhoto[]>();
  if (!ids.length) return map;
  const rows = await db.query(`SELECT id, subject_id, media_id, alt_text, caption, credit, focus_x, focus_y FROM photographs
     WHERE area = $1 AND is_active AND subject_id = ANY($2::uuid[]) ORDER BY position, created_at`, [area, ids]);
  for (const row of rows) {
    const list = map.get(row.subject_id as string) ?? [];
    if (list.length < MAX_PHOTOS_PER_ITEM) list.push(toSitePhoto(row));
    map.set(row.subject_id as string, list);
  }
  return map;
}

/** Adds each item's photographs to it (an empty list when it has none). */
export async function withPhotos<T extends { id: string }>(db: Queryable, area: PhotoSubjectArea, items: T[]): Promise<(T & { photos: SitePhoto[] })[]> {
  const photos = await photosFor(db, area, items.map((item) => item.id));
  return items.map((item) => ({ ...item, photos: photos.get(item.id) ?? [] }));
}

const filterSchema = z.object({ area: z.enum(PHOTO_AREAS).optional(), subjectId: z.uuid().optional() });

/** Every photograph in the staff member's city that their role lets them manage, newest first, with the name of what it illustrates. */
export async function listPhotographs(db: Queryable, ctx: RequestContext, query: unknown): Promise<StaffPhotograph[]> {
  requireStaffAny(ctx, AREA_PERMISSION.library);
  const parsed = filterSchema.safeParse(query ?? {});
  if (!parsed.success) throw validation(parsed.error.issues);
  const { area, subjectId } = parsed.data;
  if (area) requireStaffAny(ctx, AREA_PERMISSION[area]);
  const allowed = PHOTO_AREAS.filter((a) => (area ? a === area : true)).filter((a) => staffCanAny(ctx.staffRoles, AREA_PERMISSION[a]));
  const rows = await db.query(`
    SELECT p.*, m.width, m.height,
           CASE p.area WHEN 'experience' THEN (SELECT title FROM experiences WHERE id = p.subject_id)
                       WHEN 'partner' THEN (SELECT name FROM partners WHERE id = p.subject_id)
                       WHEN 'service' THEN (SELECT name FROM lifestyle_services WHERE id = p.subject_id) END AS subject_name
      FROM photographs p JOIN media m ON m.id = p.media_id
     WHERE p.market_id = $1 AND p.area = ANY($2::text[]) AND ($3::uuid IS NULL OR p.subject_id = $3)
     ORDER BY ${subjectId ? 'p.position, p.created_at' : 'p.created_at DESC'} LIMIT 500`, [ctx.marketId, allowed, subjectId ?? null]);
  return rows.map((row) => ({
    ...toSitePhoto(row), area: row.area as PhotoArea, subjectId: (row.subject_id as string | null) ?? null, subjectName: (row.subject_name as string | null) ?? null, scene: (row.scene as string | null) ?? null,
    position: Number(row.position), isActive: Boolean(row.is_active), width: row.width === null ? null : Number(row.width), height: row.height === null ? null : Number(row.height),
    createdAt: new Date(row.created_at as string).toISOString(),
  }));
}

/** What photographs can be attached to in the staff member's city, for each area their role manages: newest experiences first. */
export async function listSubjects(db: Queryable, ctx: RequestContext) {
  requireStaffAny(ctx, AREA_PERMISSION.library);
  const out: Partial<Record<PhotoSubjectArea, { id: string; name: string; detail: string }[]>> = {};
  if (staffCanAny(ctx.staffRoles, AREA_PERMISSION.experience)) {
    out.experience = (await db.query(`SELECT id, title, status, starts_at, timezone FROM experiences WHERE market_id = $1 AND status <> 'cancelled' ORDER BY starts_at DESC LIMIT 300`, [ctx.marketId]))
      .map((r) => ({ id: r.id as string, name: r.title as string, detail: `${new Date(r.starts_at as string).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: r.timezone as string })}${r.status === 'published' ? '' : `, ${r.status as string}`}` }));
  }
  if (staffCanAny(ctx.staffRoles, AREA_PERMISSION.partner)) {
    for (const area of ['partner', 'service'] as const) {
      out[area] = (await db.query(`SELECT id, name, status FROM ${SUBJECTS[area].table} WHERE market_id = $1 ORDER BY name LIMIT 300`, [ctx.marketId]))
        .map((r) => ({ id: r.id as string, name: r.name as string, detail: r.status === 'published' ? '' : String(r.status) }));
    }
  }
  return out;
}

const textFields = {
  altText: z.string().trim().max(200), caption: z.string().trim().max(160), credit: z.string().trim().max(120),
  position: z.number().int().min(0).max(10000), isActive: z.boolean(),
  focusX: z.number().int().min(0).max(100), focusY: z.number().int().min(0).max(100),
};
const createSchema = z.object({ area: z.enum(PHOTO_AREAS), subjectId: z.uuid().nullable().optional(), scene: z.enum(SCENES).optional(), imageId: z.uuid(), ...textFields }).partial({ altText: true, caption: true, credit: true, position: true, isActive: true, focusX: true, focusY: true });
const updateSchema = z.object({ ...textFields, area: z.enum(PHOTO_AREAS), subjectId: z.uuid().nullable(), imageId: z.uuid() }).partial();

/** The item a photograph illustrates must exist in the staff member's city; the library takes none. */
async function checkSubject(db: Queryable, marketId: string, area: PhotoArea, subjectId: string | null | undefined): Promise<string | null> {
  if (area === 'library' || area === 'house') {
    if (subjectId) throw new HttpError(422, 'Library photographs are not attached to anything.', { subjectId: 'Not for the library' });
    return null;
  }
  if (!subjectId) throw new HttpError(422, `Choose the ${area} this photograph is for.`, { subjectId: 'Required' });
  const { table } = SUBJECTS[area];
  if (!(await db.query(`SELECT 1 FROM ${table} WHERE id = $1 AND market_id = $2`, [subjectId, marketId]))[0]) throw new HttpError(422, `That ${area} was not found.`, { subjectId: 'Not found' });
  return subjectId;
}

async function checkImage(db: Queryable, imageId: string) {
  if (!(await db.query('SELECT 1 FROM media WHERE id = $1', [imageId]))[0]) throw new HttpError(422, 'That photograph was not found. Upload it again.', { imageId: 'Not found' });
}

async function checkRoom(db: Queryable, area: PhotoArea, subjectId: string | null) {
  if (!subjectId) return;
  const n = Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM photographs WHERE area = $1 AND subject_id = $2', [area, subjectId]))[0]!.n);
  if (n >= MAX_PHOTOS_PER_ITEM) throw new HttpError(409, `Each ${area} holds up to ${MAX_PHOTOS_PER_ITEM} photographs. Remove one first.`, { subjectId: 'Full' });
}

/** Records an uploaded photograph against an experience, partner or service, or in the library. Added last unless an order is given. */
export async function createPhotograph(db: Queryable, ctx: RequestContext, body: unknown): Promise<{ id: string }> {
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const d = parsed.data;
  const staffId = requireStaffAny(ctx, AREA_PERMISSION[d.area]);
  if ((d.area === 'house') !== (d.scene !== undefined)) throw new HttpError(422, d.area === 'house' ? 'Choose the house photograph this replaces.' : 'Only house photographs replace a scene.', { scene: d.area === 'house' ? 'Required' : 'Not for this area' });
  if (d.area === 'house') return replaceHousePhoto(db, ctx.marketId, staffId, d.scene!, d);
  const subjectId = await checkSubject(db, ctx.marketId, d.area, d.subjectId);
  await checkImage(db, d.imageId);
  await checkRoom(db, d.area, subjectId);
  const position = d.position ?? (subjectId
    ? Number((await db.query<{ next: string }>('SELECT COALESCE(max(position) + 10, 0) AS next FROM photographs WHERE area = $1 AND subject_id = $2', [d.area, subjectId]))[0]!.next)
    : 0);
  const id = (await db.query<{ id: string }>(`INSERT INTO photographs (market_id, area, subject_id, media_id, alt_text, caption, credit, position, is_active, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [ctx.marketId, d.area, subjectId, d.imageId, d.altText ?? '', d.caption ?? '', d.credit ?? '', Math.min(position, 10000), d.isActive ?? true, staffId]))[0]!.id;
  await audit(db, staffId, 'photograph.added', 'photograph', id, { area: d.area, subjectId });
  return { id };
}

/** A city has one replacement per scene: adding another replaces the photograph and its wording in place. */
async function replaceHousePhoto(db: Queryable, marketId: string, staffId: string, scene: string, d: { imageId: string; altText?: string; caption?: string; credit?: string; isActive?: boolean }): Promise<{ id: string }> {
  await checkImage(db, d.imageId);
  const current = (await db.query<{ id: string; media_id: string }>(`SELECT id, media_id FROM photographs WHERE market_id = $1 AND area = 'house' AND scene = $2`, [marketId, scene]))[0];
  if (current) {
    await db.query(`UPDATE photographs SET media_id = $2, alt_text = $3, caption = $4, credit = $5, is_active = $6, focus_x = 50, focus_y = 50, updated_at = now() WHERE id = $1`,
      [current.id, d.imageId, d.altText ?? '', d.caption ?? '', d.credit ?? '', d.isActive ?? true]);
    await audit(db, staffId, 'photograph.updated', 'photograph', current.id, { area: 'house', scene, imageId: d.imageId });
    if (current.media_id !== d.imageId) await dropUnused(db, current.media_id);
    return { id: current.id };
  }
  const id = (await db.query<{ id: string }>(`INSERT INTO photographs (market_id, area, scene, media_id, alt_text, caption, credit, is_active, created_by)
     VALUES ($1, 'house', $2, $3, $4, $5, $6, $7, $8) RETURNING id`, [marketId, scene, d.imageId, d.altText ?? '', d.caption ?? '', d.credit ?? '', d.isActive ?? true, staffId]))[0]!.id;
  await audit(db, staffId, 'photograph.added', 'photograph', id, { area: 'house', scene });
  return { id };
}

/** The city's replacements for the house photography, by scene, for the apps. Hidden ones are left out. */
export async function housePhotos(db: Queryable, marketId: string): Promise<HousePhotos> {
  const rows = await db.query(`SELECT id, scene, media_id, alt_text, caption, credit, focus_x, focus_y FROM photographs WHERE market_id = $1 AND area = 'house' AND is_active`, [marketId]);
  return Object.fromEntries(rows.map((row) => [row.scene as string, toSitePhoto(row)]));
}

async function findPhotograph(db: Queryable, ctx: RequestContext, id: string) {
  const row = UUID.test(id) ? (await db.query<{ area: PhotoArea; subject_id: string | null; media_id: string }>('SELECT area, subject_id, media_id FROM photographs WHERE id = $1 AND market_id = $2', [id, ctx.marketId]))[0] : undefined;
  if (!row) throw notFound('This photograph does not exist.');
  return row;
}

/**
 * Changes a photograph's description, caption, credit, order or visibility, swaps in a recropped copy (`imageId`), or
 * moves it to another item or area (from the library to an experience, say). Moving needs the right for both areas.
 */
export async function updatePhotograph(db: Queryable, ctx: RequestContext, id: string, body: unknown): Promise<void> {
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const d = parsed.data;
  const current = await findPhotograph(db, ctx, id);
  const staffId = requireStaffAny(ctx, AREA_PERMISSION[current.area]);
  const moving = d.area !== undefined || d.subjectId !== undefined;
  if (moving && (current.area === 'house' || d.area === 'house') && (d.area ?? current.area) !== current.area) throw new HttpError(422, 'House photographs stay with the scene they replace. Add a new one there instead.', { area: 'Cannot move' });
  let area = current.area, subjectId = current.subject_id;
  if (moving) {
    area = d.area ?? current.area;
    requireStaffAny(ctx, AREA_PERMISSION[area]);
    subjectId = await checkSubject(db, ctx.marketId, area, d.subjectId === undefined ? (area === current.area ? current.subject_id : null) : d.subjectId);
    if (area !== current.area || subjectId !== current.subject_id) await checkRoom(db, area, subjectId);
  }
  if (d.imageId) await checkImage(db, d.imageId);
  await db.query(`UPDATE photographs SET area = $2, subject_id = $3, alt_text = COALESCE($4, alt_text), caption = COALESCE($5, caption), credit = COALESCE($6, credit),
       position = COALESCE($7, position), is_active = COALESCE($8, is_active), media_id = COALESCE($9, media_id),
       focus_x = COALESCE($10, focus_x), focus_y = COALESCE($11, focus_y), updated_at = now() WHERE id = $1`,
    [id, area, subjectId, d.altText ?? null, d.caption ?? null, d.credit ?? null, d.position ?? null, d.isActive ?? null, d.imageId ?? null, d.focusX ?? null, d.focusY ?? null]);
  await audit(db, staffId, 'photograph.updated', 'photograph', id, { ...d, ...(moving ? { from: { area: current.area, subjectId: current.subject_id } } : {}) });
  if (d.imageId && d.imageId !== current.media_id) await dropUnused(db, current.media_id);
}

/** Removes a photograph. Its file is deleted too, unless it is also used somewhere else (on the home page, say). */
export async function deletePhotograph(db: Queryable, ctx: RequestContext, id: string): Promise<void> {
  const current = await findPhotograph(db, ctx, id);
  const staffId = requireStaffAny(ctx, AREA_PERMISSION[current.area]);
  await db.query('DELETE FROM photographs WHERE id = $1', [id]);
  await audit(db, staffId, 'photograph.removed', 'photograph', id, { area: current.area, subjectId: current.subject_id });
  await dropUnused(db, current.media_id);
}

const dropUnused = (db: Queryable, mediaId: string) => dropIfUnused(db, [mediaId]);
