/**
 * Announcements: the channel staff use from the console to broadcast to the public and to members. Each is for
 * everyone (members, guests and visitors) or for members only, in one city or every city, and shows between its
 * optional start and end. Members-only announcements are never sent to anyone who is not a signed-in member.
 */
import { announcementChangesSchema, announcementInputSchema } from '@quintara/domain';
import type { Announcement, AnnouncementAudience, StaffAnnouncement } from '@quintara/domain';
import { audit, requireStaff } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Queryable, Row } from './db.ts';
import { notFound, validation } from './errors.ts';

const UUID = /^[0-9a-f-]{36}$/i;
const iso = (v: unknown) => (v ? new Date(v as string | Date).toISOString() : null);

const toPublic = (row: Row): Announcement => ({
  id: row.id as string, title: row.title as string, body: row.body as string, audience: row.audience as AnnouncementAudience,
  linkUrl: (row.link_url as string) || null, linkLabel: row.link_label as string,
  publishedAt: iso(row.starts_at ?? row.published_at ?? row.created_at)!,
});

/** What the person asking may see now, in the city they are viewing: newest first, at most five. */
export async function listAnnouncements(db: Queryable, ctx: RequestContext): Promise<Announcement[]> {
  const member = Boolean(ctx.session);
  const rows = await db.query(`SELECT * FROM announcements
     WHERE is_published AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now())
       AND (market_id IS NULL OR market_id = $1) AND (audience = 'everyone' OR $2)
     ORDER BY COALESCE(starts_at, published_at, created_at) DESC LIMIT 5`, [ctx.marketId ?? null, member]);
  return rows.map(toPublic);
}

const STAFF_SELECT = 'SELECT a.*, m.name AS market_name FROM announcements a LEFT JOIN markets m ON m.id = a.market_id';
const toStaff = (row: Row): StaffAnnouncement => ({
  ...toPublic(row), marketId: (row.market_id as string | null) ?? null, marketName: (row.market_name as string | null) ?? null,
  isPublished: Boolean(row.is_published), startsAt: iso(row.starts_at), endsAt: iso(row.ends_at), createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)!,
});

/** Every announcement, newest first: those for every city, and those for the city chosen in the console. */
export async function listAnnouncementsForStaff(db: Queryable, ctx: RequestContext): Promise<StaffAnnouncement[]> {
  requireStaff(ctx, 'admin.content.manage');
  return (await db.query(`${STAFF_SELECT} WHERE a.market_id IS NULL OR a.market_id = $1 ORDER BY a.created_at DESC`, [ctx.marketId ?? null])).map(toStaff);
}

async function one(db: Queryable, id: string): Promise<StaffAnnouncement> {
  const row = (await db.query(`${STAFF_SELECT} WHERE a.id = $1`, [id]))[0];
  if (!row) throw notFound('This announcement is not there.');
  return toStaff(row);
}

export async function createAnnouncement(db: Queryable, ctx: RequestContext, body: unknown): Promise<StaffAnnouncement> {
  const staffId = requireStaff(ctx, 'admin.content.manage');
  const parsed = announcementInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const d = parsed.data;
  if (!d.allCities && !ctx.marketId) throw validation([{ path: ['allCities'], message: 'Choose a city in the console first, or send it to every city' }]);
  const id = (await db.query<{ id: string }>(
    `INSERT INTO announcements (market_id, title, body, audience, link_url, link_label, is_published, starts_at, ends_at, published_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $7 THEN now() END, $10) RETURNING id`,
    [d.allCities ? null : ctx.marketId, d.title, d.body, d.audience, d.linkUrl, d.linkLabel, d.isPublished, d.startsAt, d.endsAt, staffId]))[0]!.id;
  await audit(db, staffId, 'announcement.created', 'announcement', id, { title: d.title, audience: d.audience, allCities: d.allCities, isPublished: d.isPublished });
  return one(db, id);
}

const COLUMNS = { title: 'title', body: 'body', audience: 'audience', linkUrl: 'link_url', linkLabel: 'link_label', isPublished: 'is_published', startsAt: 'starts_at', endsAt: 'ends_at' } as const;

export async function updateAnnouncement(db: Queryable, ctx: RequestContext, id: string, body: unknown): Promise<StaffAnnouncement> {
  const staffId = requireStaff(ctx, 'admin.content.manage');
  if (!UUID.test(id)) throw notFound('This announcement is not there.');
  const parsed = announcementChangesSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  // Only the fields sent are changed (zod fills defaults for the others).
  const sent = body && typeof body === 'object' ? Object.keys(body) : [];
  const set: string[] = [], values: unknown[] = [];
  for (const [key, column] of Object.entries(COLUMNS) as [keyof typeof COLUMNS, string][]) {
    if (!sent.includes(key) || parsed.data[key] === undefined) continue;
    values.push(parsed.data[key]); set.push(`${column} = $${values.length + 1}`);
  }
  if (sent.includes('allCities') && parsed.data.allCities !== undefined) {
    if (!parsed.data.allCities && !ctx.marketId) throw validation([{ path: ['allCities'], message: 'Choose a city in the console first, or send it to every city' }]);
    values.push(parsed.data.allCities ? null : ctx.marketId); set.push(`market_id = $${values.length + 1}`);
  }
  if (set.length) {
    // The first time it is published, that moment is kept as its date.
    let done: Row[];
    try {
      done = await db.query(`UPDATE announcements SET ${set.join(', ')}, updated_at = now(),
          published_at = CASE WHEN published_at IS NULL AND is_published THEN now() ELSE published_at END WHERE id = $1 RETURNING id`, [id, ...values]);
    } catch (error) {
      // A start or end sent on its own must still fit the one already stored (the table's own check).
      if ((error as { code?: string }).code === '23514') throw validation([{ path: ['endsAt'], message: 'End after it starts' }]);
      throw error;
    }
    if (!done[0]) throw notFound('This announcement is not there.');
    await audit(db, staffId, 'announcement.updated', 'announcement', id, Object.fromEntries(sent.filter((k) => k in COLUMNS || k === 'allCities').map((k) => [k, (parsed.data as Record<string, unknown>)[k]])));
  }
  return one(db, id);
}

export async function deleteAnnouncement(db: Queryable, ctx: RequestContext, id: string): Promise<void> {
  const staffId = requireStaff(ctx, 'admin.content.manage');
  const row = UUID.test(id) ? (await db.query<{ title: string }>('DELETE FROM announcements WHERE id = $1 RETURNING title', [id]))[0] : undefined;
  if (!row) throw notFound('This announcement is not there.');
  await audit(db, staffId, 'announcement.deleted', 'announcement', id, { title: row.title });
}
