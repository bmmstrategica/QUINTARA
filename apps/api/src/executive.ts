/**
 * The Executive Group Chat (see packages/domain/src/executive.ts). Only accounts the Super Administrator has added
 * may read or write; to anyone else the room does not exist (404). Photographs shared here are served only to the
 * room's members, never from the public media address.
 */
import { COMPANY_DEPARTMENTS, execKpiSchema, execKpiUpdateSchema, execMemberSchema, execMessageSchema, kpiStatus } from '@quintara/domain';
import type { ExecKpi, ExecMember, ExecMessage, ExecRoom } from '@quintara/domain';
import { audit } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable, Row } from './db.ts';
import { HttpError, notFound, validation } from './errors.ts';
import { readImage, storeUserImage } from './media.ts';
import type { MediaStore } from './media.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => new Date(v as string).toISOString();
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const NAME = `coalesce(nullif(pr.full_name, ''), nullif(s.full_name, ''), nullif(g.full_name, ''), split_part(u.email, '@', 1))`;
const PEOPLE = `JOIN users u ON u.id = x.user_id LEFT JOIN profiles pr ON pr.user_id = u.id LEFT JOIN staff_accounts s ON s.user_id = u.id LEFT JOIN guest_accounts g ON g.user_id = u.id`;
const HISTORY = 200;

/** The signed-in person, if they are in the room. */
async function inRoom(db: Queryable, ctx: RequestContext): Promise<string> {
  if (!ctx.userId) throw new HttpError(401, 'Please sign in.');
  if (!(await db.query('SELECT 1 FROM exec_chat_members WHERE user_id = $1', [ctx.userId]))[0]) throw notFound('There is nothing here.');
  return ctx.userId;
}
/** Whether to show the room in The Club: true only for its members. */
export async function access(db: Queryable, ctx: RequestContext): Promise<{ member: boolean; unread: number }> {
  if (!ctx.userId) throw new HttpError(401, 'Please sign in.');
  const r = (await db.query(`SELECT x.last_read, (SELECT count(*) FROM exec_chat_messages m WHERE m.created_at > x.last_read AND m.deleted_at IS NULL AND m.user_id IS DISTINCT FROM x.user_id) AS unread FROM exec_chat_members x WHERE x.user_id = $1`, [ctx.userId]))[0];
  return { member: Boolean(r), unread: r ? Number(r.unread) : 0 };
}

const toMember = (r: Row): ExecMember => ({ userId: r.user_id as string, name: r.name as string, initials: initials(r.name as string), title: r.title as string, division: r.division as string, addedAt: iso(r.added_at) });
async function members(db: Queryable): Promise<ExecMember[]> {
  return (await db.query(`SELECT x.user_id, x.title, x.division, x.added_at, ${NAME} AS name FROM exec_chat_members x ${PEOPLE} ORDER BY x.added_at`)).map(toMember);
}
const toKpi = (r: Row): ExecKpi => {
  const target = Number(r.target), actual = r.actual === null ? null : Number(r.actual), direction = r.direction as 'higher' | 'lower';
  return { id: r.id as string, division: r.division as string, name: r.name as string, period: r.period as string, target, actual, unit: r.unit as string, direction,
    ownerId: (r.owner_id as string | null) ?? null, ownerName: (r.owner_name as string) ?? '', note: r.note as string, ...kpiStatus({ target, actual, direction }), updatedAt: iso(r.updated_at), updatedBy: (r.updated_name as string) ?? '' };
};
async function kpis(db: Queryable): Promise<ExecKpi[]> {
  return (await db.query(`SELECT k.*, ${NAME.replace(/\b(pr|s|g|u)\./g, 'o$1.')} AS owner_name, ${NAME.replace(/\b(pr|s|g|u)\./g, 'e$1.')} AS updated_name FROM exec_kpis k
    LEFT JOIN users ou ON ou.id = k.owner_id LEFT JOIN profiles opr ON opr.user_id = ou.id LEFT JOIN staff_accounts os ON os.user_id = ou.id LEFT JOIN guest_accounts og ON og.user_id = ou.id
    LEFT JOIN users eu ON eu.id = k.updated_by LEFT JOIN profiles epr ON epr.user_id = eu.id LEFT JOIN staff_accounts es ON es.user_id = eu.id LEFT JOIN guest_accounts eg ON eg.user_id = eu.id
    WHERE k.archived_at IS NULL ORDER BY k.division, k.period DESC, k.name`)).map(toKpi);
}

export async function getRoom(db: Db, ctx: RequestContext): Promise<ExecRoom> {
  const userId = await inRoom(db, ctx);
  const [all, rows, k] = await Promise.all([
    members(db),
    db.query(`SELECT * FROM (SELECT m.*, ${NAME} AS name, x.title FROM exec_chat_messages m LEFT JOIN users u ON u.id = m.user_id LEFT JOIN profiles pr ON pr.user_id = u.id LEFT JOIN staff_accounts s ON s.user_id = u.id LEFT JOIN guest_accounts g ON g.user_id = u.id LEFT JOIN exec_chat_members x ON x.user_id = m.user_id
      WHERE m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT ${HISTORY}) recent ORDER BY created_at`),
    kpis(db),
  ]);
  await db.query('UPDATE exec_chat_members SET last_read = now() WHERE user_id = $1', [userId]);
  const messages: ExecMessage[] = rows.map((r) => ({
    id: r.id as string, kind: r.kind as ExecMessage['kind'], body: r.body as string, division: r.division as string, createdAt: iso(r.created_at), mine: r.user_id === userId,
    imagePath: r.image_id ? `/v1/executive/media/${r.image_id as string}` : null,
    author: r.user_id ? { userId: r.user_id as string, name: (r.name as string) ?? 'Former member', initials: initials((r.name as string) ?? '?'), title: (r.title as string) ?? '' } : null,
  }));
  return { me: all.find((m) => m.userId === userId)!, members: all, messages, kpis: k, divisions: [...COMPANY_DEPARTMENTS] };
}

export async function postMessage(db: Db, ctx: RequestContext, body: unknown): Promise<void> {
  const userId = await inRoom(db, ctx);
  const parsed = execMessageSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const m = parsed.data;
  // Only a photograph this person uploaded to the room can be attached.
  if (m.imageId && !(await db.query('SELECT 1 FROM media WHERE id = $1 AND uploaded_by = $2', [m.imageId, userId]))[0]) throw validation([{ path: ['imageId'], message: 'Add the photograph again' }]);
  await db.query(`INSERT INTO exec_chat_messages (user_id, kind, body, image_id, division) VALUES ($1, 'message', $2, $3, $4)`, [userId, m.body, m.imageId, m.division]);
}
export async function deleteMessage(db: Db, ctx: RequestContext, id: string): Promise<void> {
  const userId = await inRoom(db, ctx);
  const done = UUID.test(id) ? await db.query(`UPDATE exec_chat_messages SET deleted_at = now() WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING id`, [id, userId]) : [];
  if (!done[0]) throw notFound('You can remove only your own messages.');
}
export async function uploadPhoto(db: Db, store: MediaStore, ctx: RequestContext, body: unknown): Promise<{ id: string }> {
  const userId = await inRoom(db, ctx);
  return { id: await storeUserImage(store, userId, body) };
}
/** A photograph from the room, for its members only. */
export async function readPhoto(db: Db, store: MediaStore, ctx: RequestContext, id: string, width?: string, accept?: string) {
  await inRoom(db, ctx);
  if (!UUID.test(id) || !(await db.query('SELECT 1 FROM exec_chat_messages WHERE image_id = $1 AND deleted_at IS NULL', [id]))[0]) throw notFound('This photograph is not available.');
  return readImage(store, id, width, accept);
}

const kpiLine = (k: ExecKpi) => `${k.division} · ${k.name} (${k.period}): ${k.actual === null ? 'no figure yet' : `${fmt(k.actual)}${k.unit ? ` ${k.unit}` : ''}`} against ${fmt(k.target)}${k.unit ? ` ${k.unit}` : ''}${k.progress === null ? '' : `, ${k.progress}%`}`;
const fmt = (n: number) => new Intl.NumberFormat('en-ZA', { maximumFractionDigits: 2 }).format(n);
async function oneKpi(db: Queryable, id: string) { return (await kpis(db)).find((k) => k.id === id)!; }

export async function createKpi(db: Db, ctx: RequestContext, body: unknown): Promise<ExecKpi> {
  const userId = await inRoom(db, ctx);
  const parsed = execKpiSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const k = parsed.data;
  const id = (await db.query<{ id: string }>(`INSERT INTO exec_kpis (division, name, period, target, actual, unit, direction, owner_id, note, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id`,
    [k.division, k.name, k.period, k.target, k.actual, k.unit, k.direction, k.ownerId, k.note, userId]))[0]!.id;
  const made = await oneKpi(db, id);
  await db.query(`INSERT INTO exec_chat_messages (user_id, kind, body, division) VALUES ($1, 'kpi', $2, $3)`, [userId, `New KPI · ${kpiLine(made)}`, k.division]);
  return made;
}
export async function updateKpi(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<ExecKpi> {
  const userId = await inRoom(db, ctx);
  const parsed = execKpiUpdateSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  if (!UUID.test(id)) throw notFound('There is no such KPI.');
  const u = parsed.data;
  const row = (await db.query(`UPDATE exec_kpis SET target = coalesce($2, target), actual = CASE WHEN $3::boolean THEN $4 ELSE actual END, note = coalesce($5, note), name = coalesce($6, name),
      owner_id = CASE WHEN $7::boolean THEN $8::uuid ELSE owner_id END, updated_by = $9, updated_at = now() WHERE id = $1 AND archived_at IS NULL RETURNING id`,
  [id, u.target ?? null, u.actual !== undefined, u.actual ?? null, u.note ?? null, u.name ?? null, u.ownerId !== undefined, u.ownerId ?? null, userId]))[0];
  if (!row) throw notFound('There is no such KPI.');
  const k = await oneKpi(db, id);
  await db.query(`INSERT INTO exec_chat_messages (user_id, kind, body, division) VALUES ($1, 'kpi', $2, $3)`, [userId, `Updated · ${kpiLine(k)}${u.note ? `. ${u.note}` : ''}`, k.division]);
  return k;
}
export async function archiveKpi(db: Db, ctx: RequestContext, id: string): Promise<void> {
  const userId = await inRoom(db, ctx);
  const row = UUID.test(id) ? (await db.query(`UPDATE exec_kpis SET archived_at = now(), updated_by = $2 WHERE id = $1 AND archived_at IS NULL RETURNING division, name, period`, [id, userId]))[0] : undefined;
  if (!row) throw notFound('There is no such KPI.');
  await db.query(`INSERT INTO exec_chat_messages (user_id, kind, body, division) VALUES ($1, 'kpi', $2, $3)`, [userId, `Closed · ${row.division as string} · ${row.name as string} (${row.period as string})`, row.division]);
}

/* ---------- The Super Administrator chooses who is in the room ---------- */

function superAdmin(ctx: RequestContext): string {
  if (!ctx.userId || !ctx.staffRoles.includes('admin')) throw new HttpError(403, 'Only the Super Administrator manages the Executive Group Chat.');
  return ctx.userId;
}
export async function listMembersForAdmin(db: Queryable, ctx: RequestContext) {
  superAdmin(ctx);
  return (await db.query(`SELECT x.user_id, x.title, x.division, x.added_at, ${NAME} AS name, u.email FROM exec_chat_members x ${PEOPLE} ORDER BY x.added_at`)).map((r) => ({ ...toMember(r), email: (r.email as string) ?? '' }));
}
export async function addMember(db: Db, ctx: RequestContext, body: unknown): Promise<void> {
  const adminId = superAdmin(ctx);
  const parsed = execMemberSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const user = (await db.query<{ id: string }>(`SELECT id FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL AND status IN ('active', 'pending')`, [parsed.data.email]))[0];
  if (!user) throw validation([{ path: ['email'], message: 'No Quintara account uses this email address. They can create one first (a guest account will do).' }]);
  await db.query(`INSERT INTO exec_chat_members (user_id, title, division, added_by) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO UPDATE SET title = $2, division = $3`, [user.id, parsed.data.title, parsed.data.division, adminId]);
  const name = (await db.query<{ name: string }>(`SELECT ${NAME} AS name FROM (SELECT $1::uuid AS user_id) x ${PEOPLE}`, [user.id]))[0]?.name ?? 'A new member';
  await db.query(`INSERT INTO exec_chat_messages (user_id, kind, body) VALUES (NULL, 'system', $1)`, [`${name}${parsed.data.title ? `, ${parsed.data.title},` : ''} has joined the Executive Group.`]);
  await db.query(`INSERT INTO notifications (user_id, category, title) VALUES ($1, 'message', 'You have been added to the Executive Group Chat. Find it under The Club.')`, [user.id]);
  await audit(db, adminId, 'executive.member_added', 'user', user.id);
}
export async function removeMember(db: Db, ctx: RequestContext, userId: string): Promise<void> {
  const adminId = superAdmin(ctx);
  if (!UUID.test(userId)) throw notFound('There is no such member.');
  const name = (await db.query<{ name: string }>(`SELECT ${NAME} AS name FROM exec_chat_members x ${PEOPLE} WHERE x.user_id = $1`, [userId]))[0]?.name;
  const gone = await db.query('DELETE FROM exec_chat_members WHERE user_id = $1 RETURNING user_id', [userId]);
  if (!gone[0]) throw notFound('There is no such member.');
  await db.query(`INSERT INTO exec_chat_messages (user_id, kind, body) VALUES (NULL, 'system', $1)`, [`${name ?? 'A member'} has left the Executive Group.`]);
  await audit(db, adminId, 'executive.member_removed', 'user', userId);
}
