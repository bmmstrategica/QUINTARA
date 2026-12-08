/**
 * Passwords: an account may add one and then sign in with its email address and password, without waiting for a
 * code by email. The code by email keeps working (for a forgotten password, say).
 *
 * How it is kept safe:
 *  - Only a scrypt hash with its own random salt is stored; the password itself never is.
 *  - A wrong address and a wrong password get the same answer, in about the same time, so addresses cannot be tested.
 *  - Ten wrong passwords in a row pause password sign-in for that account for fifteen minutes; sign-in is also
 *    limited per connection by the routes.
 *  - Changing a password needs the current one, or a fresh code by email (for a forgotten one). The person is told
 *    by email whenever it is added, changed or removed.
 *  - Two-factor, where the person has turned it on, still follows the password: a password alone does not pass it.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { audit } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable } from './db.ts';
import type { EmailProvider } from './email.ts';
import { HttpError, unauthenticated, validation } from './errors.ts';
import * as auth from './auth.ts';

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number, options: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>;
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;
const LOCK_AFTER = 10;
const LOCK_MINUTES = 15;
export const MIN_LENGTH = 10;
export const WRONG_PASSWORD = 'The email address or password is not correct, or there is no account with this email address.';

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, PARAMS);
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const want = Buffer.from(key, 'base64');
  const got = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), want.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: PARAMS.maxmem });
  return got.length === want.length && timingSafeEqual(got, want);
}
/** Spent on an unknown address, so it takes as long as a known one. */
const DUMMY = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

/** A new password: long enough, not the address, not one character repeated. */
export function readNewPassword(value: unknown, email: string | null): string {
  const password = typeof value === 'string' ? value : '';
  const problem = password.length < MIN_LENGTH ? `Use at least ${MIN_LENGTH} characters.`
    : password.length > 200 ? 'Use at most 200 characters.'
    : email && password.trim().toLowerCase() === email.trim().toLowerCase() ? 'Choose something other than your email address.'
    : /^(.)\1*$/.test(password) ? 'Choose something less easy to guess.'
    : null;
  if (problem) throw new HttpError(422, problem, { password: problem });
  return password;
}

/** The account for this address and password, or a 401 with the same answer for every kind of mismatch. */
export async function signInWithPassword(db: Queryable, body: unknown): Promise<string> {
  const email = auth.readEmail(body);
  const password = String((body as { password?: unknown } | null)?.password ?? '');
  if (!password || password.length > 200) throw new HttpError(401, WRONG_PASSWORD);
  const user = (await db.query<{ id: string; password_hash: string | null; locked: boolean }>(
    `SELECT id, password_hash, COALESCE(password_locked_until > now(), false) AS locked FROM users
      WHERE lower(email) = lower($1) AND status IN ('active', 'pending') AND deleted_at IS NULL`, [email]))[0];
  if (!user?.password_hash) { await checkPassword(password, DUMMY); throw new HttpError(401, WRONG_PASSWORD); }
  if (user.locked) throw new HttpError(429, `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes, or sign in with a code by email.`);
  if (!(await checkPassword(password, user.password_hash))) {
    // Both columns read the row as it was: the tenth wrong password in a row starts the pause and resets the count.
    await db.query(`UPDATE users SET
        password_locked_until = CASE WHEN password_failed + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE password_locked_until END,
        password_failed = CASE WHEN password_failed + 1 >= $2 THEN 0 ELSE password_failed + 1 END WHERE id = $1`, [user.id, LOCK_AFTER, LOCK_MINUTES]);
    await audit(db, user.id, 'auth.password_wrong', 'user', user.id);
    throw new HttpError(401, WRONG_PASSWORD);
  }
  await db.query('UPDATE users SET password_failed = 0, password_locked_until = NULL WHERE id = $1', [user.id]);
  return user.id;
}

export interface PasswordStatus { set: boolean; setAt: string | null }

export async function passwordStatus(db: Queryable, ctx: RequestContext): Promise<PasswordStatus> {
  if (!ctx.userId) throw unauthenticated();
  const row = (await db.query<{ set: boolean; password_set_at: string | null }>('SELECT password_hash IS NOT NULL AS set, password_set_at FROM users WHERE id = $1', [ctx.userId]))[0];
  return { set: Boolean(row?.set), setAt: row?.password_set_at ? new Date(row.password_set_at).toISOString() : null };
}

const changeSchema = z.object({ password: z.unknown().optional(), currentPassword: z.string().max(200).optional(), code: z.string().max(12).optional() });

/** Proves it is the account holder before a password is replaced or removed: the current password, or a code by email. */
async function proveHolder(db: Db, review: auth.ReviewAccount | null | undefined, user: { id: string; email: string; password_hash: string | null }, currentPassword?: string, code?: string) {
  if (!user.password_hash) return;
  if (currentPassword && (await checkPassword(currentPassword, user.password_hash))) return;
  if (code && (await auth.checkCode(db, review, user.email, auth.readCode({ code }), 'sign_in'))) return;
  throw new HttpError(422, currentPassword ? 'Your current password is not right.' : 'Enter your current password, or the code we email you.', currentPassword ? { currentPassword: 'Not right' } : { currentPassword: 'Required' });
}

async function holder(db: Queryable, ctx: RequestContext) {
  if (!ctx.userId) throw unauthenticated();
  const user = (await db.query<{ id: string; email: string | null; password_hash: string | null }>('SELECT id, email, password_hash FROM users WHERE id = $1', [ctx.userId]))[0];
  if (!user?.email) throw new HttpError(422, 'Only an account with an email address can have a password.');
  return user as { id: string; email: string; password_hash: string | null };
}

/** Adds a password, or replaces it (with the current one or a code by email). */
export async function setPassword(db: Db, mail: EmailProvider, review: auth.ReviewAccount | null | undefined, ctx: RequestContext, body: unknown): Promise<void> {
  const parsed = changeSchema.safeParse(body ?? {});
  if (!parsed.success) throw validation(parsed.error.issues);
  const user = await holder(db, ctx);
  const password = readNewPassword(parsed.data.password, user.email);
  await proveHolder(db, review, user, parsed.data.currentPassword, parsed.data.code);
  const changed = Boolean(user.password_hash);
  await db.query('UPDATE users SET password_hash = $2, password_set_at = now(), password_failed = 0, password_locked_until = NULL WHERE id = $1', [user.id, await hashPassword(password)]);
  await audit(db, user.id, changed ? 'auth.password_changed' : 'auth.password_added', 'user', user.id);
  await tell(mail, user.email, changed ? 'Your Quintara password was changed' : 'A password was added to your Quintara account',
    `${changed ? 'The password for your Quintara account was just changed.' : 'A password was just added to your Quintara account: you can now sign in with your email address and password.'} If this was not you, sign in with a code by email, change it at once and contact the Quintara desk.`);
}

/** Removes the password: sign-in is by code by email again. */
export async function removePassword(db: Db, mail: EmailProvider, review: auth.ReviewAccount | null | undefined, ctx: RequestContext, body: unknown): Promise<void> {
  const parsed = changeSchema.safeParse(body ?? {});
  if (!parsed.success) throw validation(parsed.error.issues);
  const user = await holder(db, ctx);
  if (!user.password_hash) return;
  await proveHolder(db, review, user, parsed.data.currentPassword, parsed.data.code);
  await db.query('UPDATE users SET password_hash = NULL, password_set_at = NULL, password_failed = 0, password_locked_until = NULL WHERE id = $1', [user.id]);
  await audit(db, user.id, 'auth.password_removed', 'user', user.id);
  await tell(mail, user.email, 'Your Quintara password was removed', 'The password was removed from your Quintara account: you sign in with a code by email again. If this was not you, contact the Quintara desk at once.');
}

async function tell(mail: EmailProvider, to: string, subject: string, text: string) {
  try { await mail.send({ to, subject, text: `${text}\n\nQuintara` }); } catch { /* the change stands; the notice is best effort */ }
}
