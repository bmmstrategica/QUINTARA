/**
 * The cities Quintara will open next. Staff announce them in the console; the apps show them as "Opening next", and
 * anyone signed in can ask to hear when one opens. The console shows how many asked.
 */
import { upcomingCityInputSchema } from '@quintara/domain';
import type { StaffUpcomingCity, UpcomingCity } from '@quintara/domain';
import { audit, requireStaff } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Queryable, Row } from './db.ts';
import { conflict, notFound, unauthenticated, validation } from './errors.ts';

const UUID = /^[0-9a-f-]{36}$/i;
const base = (row: Row) => ({ id: row.id as string, name: row.name as string, openingLabel: row.opening_label as string, note: row.note as string });

/** The announced cities, in the order staff set, each saying whether the person asking registered interest. */
export async function listUpcomingCities(db: Queryable, ctx: RequestContext): Promise<UpcomingCity[]> {
  const rows = await db.query(`SELECT c.id, c.name, c.opening_label, c.note,
      EXISTS (SELECT 1 FROM upcoming_city_interest i WHERE i.city_id = c.id AND i.user_id = $1) AS interested
    FROM upcoming_cities c WHERE c.is_published ORDER BY c.position, c.created_at`, [ctx.userId]);
  return rows.map((row) => ({ ...base(row), interested: Boolean(row.interested) }));
}

/** Registers, or withdraws, the caller's interest in a city. Needs a sign-in, so each interest is a real person. */
export async function setInterest(db: Queryable, ctx: RequestContext, id: string, interested: boolean): Promise<UpcomingCity[]> {
  if (!ctx.userId) throw unauthenticated();
  if (!UUID.test(id) || !(await db.query('SELECT 1 FROM upcoming_cities WHERE id = $1 AND is_published', [id]))[0]) throw notFound('This city is not announced.');
  if (interested) await db.query('INSERT INTO upcoming_city_interest (city_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, ctx.userId]);
  else await db.query('DELETE FROM upcoming_city_interest WHERE city_id = $1 AND user_id = $2', [id, ctx.userId]);
  return listUpcomingCities(db, ctx);
}

const STAFF_SELECT = `SELECT c.*, (SELECT count(*) FROM upcoming_city_interest i WHERE i.city_id = c.id) AS interest_count FROM upcoming_cities c`;
const toStaff = (row: Row): StaffUpcomingCity => ({ ...base(row), position: Number(row.position), isPublished: Boolean(row.is_published), interestCount: Number(row.interest_count) });

export async function listUpcomingCitiesForStaff(db: Queryable, ctx: RequestContext): Promise<StaffUpcomingCity[]> {
  requireStaff(ctx, 'admin.markets.manage');
  return (await db.query(`${STAFF_SELECT} ORDER BY c.position, c.created_at`)).map(toStaff);
}

const duplicate = (error: unknown) => (error as { code?: string }).code === '23505';

export async function createUpcomingCity(db: Queryable, ctx: RequestContext, body: unknown): Promise<StaffUpcomingCity> {
  const staffId = requireStaff(ctx, 'admin.markets.manage');
  const parsed = upcomingCityInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const d = parsed.data;
  // Added last unless staff placed it.
  const position = d.position || Number((await db.query<{ n: string }>('SELECT COALESCE(max(position), 0) + 10 AS n FROM upcoming_cities'))[0]!.n);
  let id: string;
  try {
    id = (await db.query<{ id: string }>('INSERT INTO upcoming_cities (name, opening_label, note, position, is_published) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [d.name, d.openingLabel, d.note, position, d.isPublished]))[0]!.id;
  } catch (error) {
    if (duplicate(error)) throw conflict('That city is already announced.');
    throw error;
  }
  await audit(db, staffId, 'upcoming_city.created', 'upcoming_city', id, { name: d.name, openingLabel: d.openingLabel });
  return toStaff((await db.query(`${STAFF_SELECT} WHERE c.id = $1`, [id]))[0]!);
}

const COLUMNS = { name: 'name', openingLabel: 'opening_label', note: 'note', position: 'position', isPublished: 'is_published' } as const;

export async function updateUpcomingCity(db: Queryable, ctx: RequestContext, id: string, body: unknown): Promise<StaffUpcomingCity> {
  const staffId = requireStaff(ctx, 'admin.markets.manage');
  if (!UUID.test(id)) throw notFound('This city is not announced.');
  const parsed = upcomingCityInputSchema.partial().safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  // Only the fields sent are changed (zod fills defaults for the others).
  const sent = body && typeof body === 'object' ? Object.keys(body) : [];
  const entries = (Object.entries(parsed.data) as [keyof typeof COLUMNS, unknown][]).filter(([k, v]) => v !== undefined && sent.includes(k) && k in COLUMNS);
  if (entries.length) {
    let done: Row[];
    try {
      done = await db.query(`UPDATE upcoming_cities SET ${entries.map(([k], i) => `${COLUMNS[k]} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...entries.map(([, v]) => v)]);
    } catch (error) {
      if (duplicate(error)) throw conflict('That city is already announced.');
      throw error;
    }
    if (!done[0]) throw notFound('This city is not announced.');
    await audit(db, staffId, 'upcoming_city.updated', 'upcoming_city', id, Object.fromEntries(entries));
  }
  const row = (await db.query(`${STAFF_SELECT} WHERE c.id = $1`, [id]))[0];
  if (!row) throw notFound('This city is not announced.');
  return toStaff(row);
}

/** Removes an announcement, and with it the record of who asked about it. */
export async function deleteUpcomingCity(db: Queryable, ctx: RequestContext, id: string): Promise<void> {
  const staffId = requireStaff(ctx, 'admin.markets.manage');
  const row = UUID.test(id) ? (await db.query<{ name: string }>('DELETE FROM upcoming_cities WHERE id = $1 RETURNING name', [id]))[0] : undefined;
  if (!row) throw notFound('This city is not announced.');
  await audit(db, staffId, 'upcoming_city.deleted', 'upcoming_city', id, { name: row.name });
}
