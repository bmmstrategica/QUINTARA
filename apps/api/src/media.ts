/**
 * Photographs. Every upload is checked, re-encoded and stored at high quality, with smaller copies for phones.
 *
 * Checks before anything is stored: the declared type must be an allowed image type, the size must be within the
 * limit, the first bytes must really be that kind of image, and the picture may not exceed a pixel limit (so a
 * small file cannot unpack into a huge one). The picture is then decoded and encoded afresh, which also removes
 * everything that is not the picture itself: camera details, GPS location and anything hidden in the file.
 *
 * Staff choose, at upload, how large the stored photograph is (its longest side), how it is framed (a crop),
 * and the quality. From that master, sharper and smaller WebP copies are made at standard widths, and each app
 * asks for the width it needs for the screen in front of it (`?w=`), so a phone gets a crisp picture without
 * downloading the full-size one and a large retina screen gets the full detail.
 *
 * Files are served under an unguessable id with headers that stop a browser treating them as anything but an image.
 */
import sharp from 'sharp';

// The API runs in a small container (512 MB on the current plan). Without these, a large camera original made the
// process run out of memory: libvips kept decoded images in its cache and decoded the photograph once per copy, all
// at the same time. One photograph is now worked on with two threads and nothing cached; the results are the same.
sharp.cache(false);
sharp.concurrency(2);
import { z } from 'zod';
import { audit, requireMember, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Db, Queryable } from './db.ts';
import type { ObjectStore } from './objects.ts';
import { HttpError, notFound, validation } from './errors.ts';

/** The largest file staff can upload: a full-resolution camera or phone original. */
export const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;
/** A member's profile picture. */
export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
/** Kept for the JSON upload route, which carries the file as base64. */
export const MAX_IMAGE_BYTES = MAX_AVATAR_BYTES;
/** About 120 megapixels: larger than any camera in common use, small enough that decoding stays safe. */
const MAX_INPUT_PIXELS = 120_000_000;
/** The longest side a stored photograph can have. */
export const MAX_EDGE = 8000;
/** The widths of the copies made for screens of different sizes. */
export const PHOTO_WIDTHS = [480, 960, 1440, 2048, 2880, 3840] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/tiff'] as const;
type UploadType = (typeof UPLOAD_TYPES)[number];
type StoredType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface StoredImage { contentType: StoredType; bytes: Buffer; width: number; height: number }
/** A photograph ready to store: the master and its smaller copies. */
export interface ProcessedPhoto { master: StoredImage; variants: StoredImage[] }

/** Where image bytes live. The database version below is for development; production swaps in object storage. */
export interface MediaStore {
  put(photo: ProcessedPhoto, uploadedBy: string): Promise<string>;
  /** The best file for a screen `width` pixels wide (null: the master). WebP copies only for callers that accept WebP. */
  get(id: string, want?: { width: number | null; webp: boolean }): Promise<{ contentType: string; bytes: Buffer } | null>;
}

export function createDbMediaStore(db: Queryable): MediaStore {
  return {
    async put({ master, variants }, uploadedBy) {
      const id = (await db.query<{ id: string }>('INSERT INTO media (content_type, byte_size, data_base64, uploaded_by, width, height) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [master.contentType, master.bytes.length, master.bytes.toString('base64'), uploadedBy, master.width, master.height]))[0]!.id;
      for (const v of variants) {
        await db.query('INSERT INTO media_variants (media_id, width, height, content_type, byte_size, data_base64) VALUES ($1, $2, $3, $4, $5, $6)',
          [id, v.width, v.height, v.contentType, v.bytes.length, v.bytes.toString('base64')]);
      }
      return id;
    },
    async get(id, want) {
      if (!UUID.test(id)) return null;
      if (want?.webp) {
        // The smallest copy at least as wide as asked for; without a width, the largest copy.
        const rows = await db.query<{ content_type: string; data_base64: string }>(
          `SELECT content_type, data_base64 FROM media_variants WHERE media_id = $1 AND content_type = 'image/webp'
            ORDER BY ${want.width ? '(width < $2), CASE WHEN width >= $2 THEN width ELSE -width END' : 'width DESC'} LIMIT 1`, want.width ? [id, want.width] : [id]);
        if (rows[0]) return { contentType: rows[0].content_type, bytes: Buffer.from(rows[0].data_base64, 'base64') };
      }
      const row = (await db.query<{ content_type: string; data_base64: string }>('SELECT content_type, data_base64 FROM media WHERE id = $1', [id]))[0];
      return row ? { contentType: row.content_type, bytes: Buffer.from(row.data_base64, 'base64') } : null;
    },
  };
}

const extension = (contentType: string) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[contentType] ?? 'bin';
/** Where a photograph's files live in the bucket: `media/<id>/master` and `media/<id>/<width>.<ext>` for its copies. */
export const objectKeys = { master: (id: string) => `media/${id}/master`, variant: (id: string, width: number, contentType: string) => `media/${id}/${width}.${extension(contentType)}`, prefix: (id: string) => `media/${id}/` };

/**
 * Photographs in object storage: the files go to the bucket, the database keeps their details. Photographs stored in
 * the database before (data_base64 set) are still served from there, so the move can happen at any pace.
 */
export function createObjectMediaStore(db: Db, objects: ObjectStore): MediaStore {
  return {
    async put({ master, variants }, uploadedBy) {
      const id = randomUUID();
      // Files first, then the rows: a row never points at a file that is not there.
      await Promise.all([
        objects.put(objectKeys.master(id), master.bytes, master.contentType),
        ...variants.map((v) => objects.put(objectKeys.variant(id, v.width, v.contentType), v.bytes, v.contentType)),
      ]);
      await db.tx(async (tx) => {
        await tx.query('INSERT INTO media (id, content_type, byte_size, data_base64, uploaded_by, width, height) VALUES ($1, $2, $3, NULL, $4, $5, $6)',
          [id, master.contentType, master.bytes.length, uploadedBy, master.width, master.height]);
        for (const v of variants) {
          await tx.query('INSERT INTO media_variants (media_id, width, height, content_type, byte_size, data_base64) VALUES ($1, $2, $3, $4, $5, NULL)', [id, v.width, v.height, v.contentType, v.bytes.length]);
        }
      });
      return id;
    },
    async get(id, want) {
      if (!UUID.test(id)) return null;
      const fetch = async (row: { content_type: string; data_base64: string | null }, key: string) => {
        const bytes = row.data_base64 !== null ? Buffer.from(row.data_base64, 'base64') : await objects.get(key);
        return bytes ? { contentType: row.content_type, bytes } : null;
      };
      if (want?.webp) {
        const rows = await db.query<{ content_type: string; data_base64: string | null; width: number }>(
          `SELECT content_type, data_base64, width FROM media_variants WHERE media_id = $1 AND content_type = 'image/webp'
            ORDER BY ${want.width ? '(width < $2), CASE WHEN width >= $2 THEN width ELSE -width END' : 'width DESC'} LIMIT 1`, want.width ? [id, want.width] : [id]);
        if (rows[0]) { const found = await fetch(rows[0], objectKeys.variant(id, rows[0].width, rows[0].content_type)); if (found) return found; }
      }
      const row = (await db.query<{ content_type: string; data_base64: string | null }>('SELECT content_type, data_base64 FROM media WHERE id = $1', [id]))[0];
      return row ? fetch(row, objectKeys.master(id)) : null;
    },
  };
}

/** Every column that holds a stored image. An image none of them names is no longer used anywhere. */
const MEDIA_REFERENCES = [
  ['photographs', 'media_id'], ['products', 'image_id'], ['tv_series', 'image_id'], ['tv_episodes', 'image_id'],
  ['profiles', 'avatar_media_id'], ['home_slides', 'media_id'], ['home_collections', 'media_id'],
] as const;
const UNUSED = MEDIA_REFERENCES.map(([table, column]) => `NOT EXISTS (SELECT 1 FROM ${table} r WHERE r.${column} = m.id)`).join(' AND ');

/**
 * Deletes these stored images (with every size kept of them) if nothing uses them any more: called when a photograph
 * is replaced or removed, so the space is freed at once. With object storage, their files follow (purgeDeletedMedia).
 */
export async function dropIfUnused(db: Queryable, ids: (string | null | undefined)[]): Promise<number> {
  const list = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!list.length) return 0;
  try {
    return (await db.query(`DELETE FROM media m WHERE m.id = ANY($1::uuid[]) AND ${UNUSED} RETURNING m.id`, [list])).length;
  } catch (error) {
    if ((error as { code?: string }).code === '23503') return 0; // still used by something added since
    throw error;
  }
}

/**
 * Deletes stored images nothing uses: pictures replaced or removed anywhere (Maison pieces, Quintara TV, the home page,
 * portraits), and uploads never attached to anything. An upload is given `graceMinutes` to be attached first.
 */
export async function sweepUnusedMedia(db: Queryable, graceMinutes = 60): Promise<number> {
  try {
    return (await db.query(`DELETE FROM media m WHERE m.created_at < now() - make_interval(mins => $1) AND ${UNUSED} RETURNING m.id`, [graceMinutes])).length;
  } catch (error) {
    if ((error as { code?: string }).code === '23503') return 0;
    throw error;
  }
}

/** Removes from the bucket the files of photographs deleted from the database (queued by a trigger). */
export async function purgeDeletedMedia(db: Queryable, objects: ObjectStore, batch = 100): Promise<number> {
  const queued = await db.query<{ media_id: string }>('SELECT media_id FROM media_purge ORDER BY deleted_at LIMIT $1', [batch]);
  for (const { media_id: id } of queued) {
    await objects.deletePrefix(objectKeys.prefix(id));
    await db.query('DELETE FROM media_purge WHERE media_id = $1', [id]);
  }
  return queued.length;
}

/** Moves photographs stored in the database to the bucket, a batch at a time. Safe to stop and run again. */
export async function moveMediaToObjects(db: Db, objects: ObjectStore, batch = 20): Promise<number> {
  const rows = await db.query<{ id: string; content_type: string; data_base64: string }>('SELECT id, content_type, data_base64 FROM media WHERE data_base64 IS NOT NULL ORDER BY created_at LIMIT $1', [batch]);
  for (const m of rows) {
    const variants = await db.query<{ width: number; content_type: string; data_base64: string | null }>('SELECT width, content_type, data_base64 FROM media_variants WHERE media_id = $1', [m.id]);
    await objects.put(objectKeys.master(m.id), Buffer.from(m.data_base64, 'base64'), m.content_type);
    for (const v of variants) if (v.data_base64 !== null) await objects.put(objectKeys.variant(m.id, v.width, v.content_type), Buffer.from(v.data_base64, 'base64'), v.content_type);
    // Only once every file is in the bucket are the database copies cleared.
    await db.tx(async (tx) => {
      await tx.query('UPDATE media_variants SET data_base64 = NULL WHERE media_id = $1', [m.id]);
      await tx.query('UPDATE media SET data_base64 = NULL WHERE id = $1', [m.id]);
    });
  }
  return rows.length;
}

/** What the file actually is, judged from its first bytes rather than from what the uploader says. */
export function sniff(bytes: Buffer): UploadType | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length > 12 && bytes.toString('latin1', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(bytes.toString('latin1', 8, 12))) return 'image/avif';
  if (bytes.length > 4 && (bytes.toString('latin1', 0, 4) === 'II*\0' || bytes.toString('latin1', 0, 4) === 'MM\0*')) return 'image/tiff';
  return null;
}

/** How staff want the photograph stored. Sent with the upload. */
export const photoOptionsSchema = z.object({
  /** The longest side, in pixels. Never enlarged: a smaller picture is kept at its own size. */
  maxEdge: z.coerce.number().int().min(320).max(MAX_EDGE).default(4096),
  /** 70 to 100. 92 keeps fine detail with no visible loss. */
  quality: z.coerce.number().int().min(70).max(100).default(92),
  /** The part of the picture to keep, as fractions of its width and height (after it is turned upright). */
  crop: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().gt(0).max(1), height: z.number().gt(0).max(1) })
    .refine((c) => c.x + c.width <= 1.0001 && c.y + c.height <= 1.0001, 'The crop must sit inside the picture').nullable().optional(),
});
export type PhotoOptions = z.infer<typeof photoOptionsSchema>;

/** Reads the options from a query string: maxEdge, quality and crop as "x,y,width,height". */
export function photoOptionsFromQuery(query: Record<string, string | undefined>): PhotoOptions {
  const crop = query.crop ? query.crop.split(',').map(Number) : null;
  const parsed = photoOptionsSchema.safeParse({
    maxEdge: query.maxEdge, quality: query.quality,
    crop: crop && crop.length === 4 && crop.every(Number.isFinite) ? { x: crop[0], y: crop[1], width: crop[2], height: crop[3] } : crop ? { x: -1, y: -1, width: 0, height: 0 } : null,
  });
  if (!parsed.success) throw validation(parsed.error.issues);
  return parsed.data;
}

const tooLarge = (limit: number) => new HttpError(413, `Photographs can be up to ${Math.round(limit / 1024 / 1024)} MB.`, { file: 'Too large' });

/**
 * Memory. Making a master costs about 15 bytes for each of its pixels (20 are allowed, for the copies after it) while it is decoded, resized and encoded (measured:
 * 4096 px about 180 MB, 8000 px about 610 MB). The server's memory limit is read from its container, and a master that
 * would not fit is kept at the largest size that does, so an upload never stops the API. On a server with room enough,
 * nothing is reduced.
 */
const BYTES_PER_MASTER_PIXEL = 20;
const MEMORY_MARGIN = 128 * 1024 * 1024;
let containerLimit: number | null | undefined;
function memoryLimit(): number | null {
  if (containerLimit !== undefined) return containerLimit;
  containerLimit = null;
  // MEMORY_LIMIT_MB sets it by hand (tests, or a host that does not expose its container's limit).
  const set = Number(process.env.MEMORY_LIMIT_MB);
  if (Number.isFinite(set) && set > 0) return (containerLimit = set * 1024 * 1024);
  for (const file of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    try {
      const text = readFileSync(file, 'utf8').trim();
      const n = Number(text);
      // "max", or the huge number cgroup v1 reports for "no limit", means none.
      if (Number.isFinite(n) && n > 0 && n < 2 ** 50) { containerLimit = n; break; }
    } catch { /* not in a container */ }
  }
  return containerLimit;
}
/** The most pixels a master may have right now; Infinity where the server sets no limit. */
export function masterPixelBudget(limit = memoryLimit(), rss = process.memoryUsage().rss): number {
  if (!limit) return Infinity;
  return Math.max(4_000_000, Math.floor((limit - rss - MEMORY_MARGIN) / BYTES_PER_MASTER_PIXEL));
}
/** Copies for screens go up to this width; a larger master is served as it is (its WebP copy alone took 1.4 GB at 8000 px). */
const LARGEST_COPY: number = Math.max(...PHOTO_WIDTHS);

/** One photograph is processed at a time: two at once would need twice the memory. */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

/** Masters up to this many pixels are encoded with mozjpeg; larger ones with the standard encoder (see processPhoto). */
const MOZJPEG_MAX_PIXELS = 12_000_000;
/** How many pixels the master will have: the upright photograph, cropped as asked, fitted inside maxEdge. */
function masterPixels(upright: { width: number; height: number }, options: PhotoOptions) {
  const w = upright.width * (options.crop?.width ?? 1), h = upright.height * (options.crop?.height ?? 1);
  const scale = Math.min(1, options.maxEdge / Math.max(w, h));
  return Math.round(w * scale) * Math.round(h * scale);
}

/** Checks a photograph, turns it upright, crops and resizes it as asked, and makes the screen copies. */
export function processPhoto(bytes: Buffer, declared: string, options: PhotoOptions, limit = MAX_UPLOAD_BYTES): Promise<ProcessedPhoto> {
  return oneAtATime(() => processOne(bytes, declared, options, limit));
}

async function processOne(bytes: Buffer, declared: string, asked: PhotoOptions, limit: number): Promise<ProcessedPhoto> {
  if (bytes.length > limit) throw tooLarge(limit);
  if (!(UPLOAD_TYPES as readonly string[]).includes(declared) || sniff(bytes) !== declared) throw new HttpError(422, 'That file is not a JPEG, PNG, WebP, AVIF or TIFF image.', { file: 'Not an image' });
  const open = () => sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error', sequentialRead: true });
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try { meta = await open().metadata(); } catch { throw new HttpError(422, 'That photograph could not be read. It may be damaged, or too large.', { file: 'Unreadable' }); }
  if (!meta.width || !meta.height) throw new HttpError(422, 'That photograph could not be read.', { file: 'Unreadable' });
  if (meta.width * meta.height > MAX_INPUT_PIXELS) throw new HttpError(422, 'That photograph has too many pixels. Up to 120 megapixels can be uploaded.', { file: 'Too many pixels' });
  // Upright size: phones often store a portrait photograph sideways with a note to turn it.
  const upright = meta.autoOrient ?? { width: meta.width, height: meta.height };
  // Kept within the memory the server has: the longest side is reduced only as far as needed.
  const budget = masterPixelBudget(), wanted = masterPixels(upright, asked);
  const options = wanted <= budget ? asked : { ...asked, maxEdge: Math.max(320, Math.floor(Math.min(asked.maxEdge, Math.max(upright.width * (asked.crop?.width ?? 1), upright.height * (asked.crop?.height ?? 1))) * Math.sqrt(budget / wanted))) };

  let pipeline = open().rotate();
  if (options.crop) {
    const left = Math.min(upright.width - 1, Math.round(options.crop.x * upright.width)), top = Math.min(upright.height - 1, Math.round(options.crop.y * upright.height));
    const width = Math.max(1, Math.min(upright.width - left, Math.round(options.crop.width * upright.width))), height = Math.max(1, Math.min(upright.height - top, Math.round(options.crop.height * upright.height)));
    if (width < 64 || height < 64) throw new HttpError(422, 'That crop is too small. Keep at least 64 pixels each way.', { crop: 'Too small' });
    pipeline = pipeline.extract({ left, top, width, height });
  }
  // The master: the longest side at most maxEdge, never enlarged, Lanczos resampling, converted to sRGB for screens.
  pipeline = pipeline.resize({ width: options.maxEdge, height: options.maxEdge, fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' }).toColourspace('srgb');
  const alpha = Boolean(meta.hasAlpha);
  const encoded = alpha
    ? await pipeline.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer({ resolveWithObject: true })
    // High quality keeps full colour detail (no chroma subsampling) so fabrics, type and edges stay clean.
    // mozjpeg makes a smaller file at the same quality, but holds the whole image's coefficients in memory: above about
    // 12 megapixels the standard encoder (with optimised Huffman tables) is used instead, at the same quality setting.
    : await pipeline.jpeg({ quality: options.quality, chromaSubsampling: options.quality >= 90 ? '4:4:4' : '4:2:0', ...(masterPixels(upright, options) <= MOZJPEG_MAX_PIXELS ? { mozjpeg: true } : { optimiseCoding: true }) }).toBuffer({ resolveWithObject: true });
  const master: StoredImage = { contentType: alpha ? 'image/png' : 'image/jpeg', bytes: encoded.data, width: encoded.info.width, height: encoded.info.height };

  // WebP copies: every standard width smaller than the master, and one at the master's own size.
  const widths = [...new Set([...PHOTO_WIDTHS.filter((w) => w < master.width), Math.min(master.width, LARGEST_COPY)])];
  const webpQuality = Math.min(options.quality, 95);
  // One copy at a time, so only one decoded image is held in memory at once.
  const variants: StoredImage[] = [];
  for (const width of widths) {
    const out = await sharp(master.bytes, { sequentialRead: true }).resize({ width, kernel: 'lanczos3' }).webp({ quality: webpQuality, alphaQuality: 100, smartSubsample: true, effort: 5 }).toBuffer({ resolveWithObject: true });
    variants.push({ contentType: 'image/webp', bytes: out.data, width: out.info.width, height: out.info.height });
  }
  return { master, variants };
}

/** A member's own profile picture: checked and cleaned like a staff upload, kept at 1200 pixels. Returns the stored image's id. */
export async function storeMemberImage(store: MediaStore, ctx: RequestContext, body: unknown): Promise<string> {
  const session = requireMember(ctx, 'profile.edit');
  const { contentType, bytes } = decodeJson(body, MAX_AVATAR_BYTES);
  return store.put(await processPhoto(bytes, contentType, { maxEdge: 1200, quality: 90, crop: null }, MAX_AVATAR_BYTES), session.userId);
}

/** A photograph shared in a private room (the Executive Group Chat): stored for the account that sent it. */
export async function storeUserImage(store: MediaStore, userId: string, body: unknown): Promise<string> {
  const { contentType, bytes } = decodeJson(body, MAX_AVATAR_BYTES);
  return store.put(await processPhoto(bytes, contentType, { maxEdge: 1600, quality: 88, crop: null }, MAX_AVATAR_BYTES), userId);
}

export interface UploadedPhoto { id: string; path: string; width: number; height: number; bytes: number }

/** Photographs are added by whoever manages what they illustrate: content, Maison pieces, partners and services, experiences. */
const PHOTO_PERMISSIONS = ['admin.content.manage', 'admin.boutique.manage', 'admin.providers.manage', 'admin.experiences.manage'] as const;

/** Staff upload with the file sent as base64 JSON (small files, and older clients). */
export async function uploadImage(db: Queryable, store: MediaStore, ctx: RequestContext, body: unknown): Promise<UploadedPhoto> {
  const staffId = requireStaffAny(ctx, PHOTO_PERMISSIONS);
  const { contentType, bytes, options } = decodeJson(body, MAX_IMAGE_BYTES);
  return save(db, store, staffId, await processPhoto(bytes, contentType, options, MAX_IMAGE_BYTES));
}

/** Staff upload with the file sent as it is (the body is the image), and the options in the query string. Up to 40 MB. */
export async function uploadPhoto(db: Queryable, store: MediaStore, ctx: RequestContext, contentType: string | undefined, body: unknown, query: Record<string, string | undefined>): Promise<UploadedPhoto> {
  const staffId = requireStaffAny(ctx, PHOTO_PERMISSIONS);
  if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(422, 'Choose a photograph.', { file: 'Missing' });
  const options = photoOptionsFromQuery(query);
  return save(db, store, staffId, await processPhoto(body, (contentType ?? '').split(';')[0]!.trim().toLowerCase(), options));
}

async function save(db: Queryable, store: MediaStore, staffId: string, photo: ProcessedPhoto): Promise<UploadedPhoto> {
  const id = await store.put(photo, staffId);
  await audit(db, staffId, 'media.uploaded', 'media', id, { width: photo.master.width, height: photo.master.height, bytes: photo.master.bytes.length });
  return { id, path: mediaPath(id), width: photo.master.width, height: photo.master.height, bytes: photo.master.bytes.length };
}

function decodeJson(body: unknown, limit: number) {
  const parsed = z.object({
    contentType: z.enum(UPLOAD_TYPES), dataBase64: z.string().min(16).max(Math.ceil(limit / 3) * 4 + 4).regex(/^[A-Za-z0-9+/]+=*$/),
    options: photoOptionsSchema.optional(),
  }).safeParse(body);
  if (!parsed.success) {
    if (parsed.error.issues.some((i) => i.path[0] === 'dataBase64' && i.code === 'too_big')) throw tooLarge(limit);
    throw validation(parsed.error.issues);
  }
  return { contentType: parsed.data.contentType, bytes: Buffer.from(parsed.data.dataBase64, 'base64'), options: parsed.data.options ?? photoOptionsSchema.parse({}) };
}

export const mediaPath = (id: string) => `/v1/media/${id}`;

export async function readImage(store: MediaStore, id: string, width?: string, accept?: string) {
  const w = width && /^\d{2,4}$/.test(width) ? Math.min(Number(width), MAX_EDGE) : null;
  const found = await store.get(id, { width: w, webp: /image\/webp|\*\/\*/.test(accept ?? '') });
  if (!found) throw notFound('This image is not available.');
  return found;
}
