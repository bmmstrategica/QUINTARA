/** Passwords: sign in with an email address and password, and two-factor that members choose (and staff must use). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPassword, hashPassword } from '../src/passwords.ts';
import { currentStep, fromBase32, totp } from '../src/two-factor.ts';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';

function browser(s: TestServer) {
  const jar = new Map<string, string>();
  const call = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await s.app.inject({ method: method as 'GET', url, headers: { origin: 'http://localhost:3000', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers }, payload: body as object | undefined });
    for (const c of response.cookies) c.value ? jar.set(c.name, c.value) : jar.delete(c.name);
    return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
  };
  return { call };
}

test('passwords: only a salted hash is stored, and it checks', async () => {
  const a = await hashPassword('Supper under the vines'), b = await hashPassword('Supper under the vines');
  assert.notEqual(a, b);
  assert.ok(a.startsWith('scrypt$') && !a.includes('Supper'));
  assert.equal(await checkPassword('Supper under the vines', a), true);
  assert.equal(await checkPassword('supper under the vines', a), false);
});

test('passwords: add one, sign in with it, change it with the current one, remove it; wrong ones are refused and paused', async () => {
  const s = await startServer({ signInLimit: 500 });
  try {
    const me = browser(s);
    assert.equal((await me.call('POST', '/v1/session', { email: 'thandi@example.com' })).status, 200);
    assert.deepEqual((await me.call('GET', '/v1/auth/password')).body, { set: false, setAt: null });
    // Rules for a new one.
    assert.equal((await me.call('PUT', '/v1/auth/password', { password: 'short' })).status, 422);
    assert.equal((await me.call('PUT', '/v1/auth/password', { password: 'thandi@example.com' })).status, 422);
    assert.equal((await me.call('PUT', '/v1/auth/password', { password: 'aaaaaaaaaaaa' })).status, 422);
    assert.equal((await me.call('PUT', '/v1/auth/password', { password: 'Supper under the vines' })).status, 204);
    assert.equal((await me.call('GET', '/v1/auth/password')).body.set, true);
    assert.ok(s.email.sent.some((m) => m.to === 'thandi@example.com' && /password was added/i.test(m.subject)));
    const stored = (await s.db.query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE email = 'thandi@example.com'`))[0]!.password_hash;
    assert.ok(!stored.includes('Supper'));

    // Signing in elsewhere: a wrong password and an unknown address get the same answer; the right one signs in.
    const other = browser(s);
    const wrong = await other.call('POST', '/v1/auth/password', { email: 'thandi@example.com', password: 'Supper under the pines' });
    const unknown = await other.call('POST', '/v1/auth/password', { email: 'nobody@example.com', password: 'Supper under the vines' });
    assert.deepEqual([wrong.status, wrong.body.message], [unknown.status, unknown.body.message]);
    assert.equal(wrong.status, 401);
    const right = await other.call('POST', '/v1/auth/password', { email: 'Thandi@Example.com', password: 'Supper under the vines' });
    assert.equal(right.status, 200);
    assert.equal(right.body.session.fullName, 'Thandi Mokoena');
    assert.equal(right.body.twoFactor, null);
    assert.equal((await other.call('GET', '/v1/session')).body.email, 'thandi@example.com');

    // Changing needs the current password (or a code by email).
    assert.equal((await me.call('PUT', '/v1/auth/password', { password: 'A longer evening ahead' })).status, 422);
    assert.equal((await me.call('PUT', '/v1/auth/password', { password: 'A longer evening ahead', currentPassword: 'not it at all' })).status, 422);
    assert.equal((await me.call('PUT', '/v1/auth/password', { password: 'A longer evening ahead', currentPassword: 'Supper under the vines' })).status, 204);
    assert.equal((await browser(s).call('POST', '/v1/auth/password', { email: 'thandi@example.com', password: 'Supper under the vines' })).status, 401);

    // Ten wrong passwords in a row pause password sign-in, even for the right one; a code by email still works.
    const guesser = browser(s);
    assert.equal((await guesser.call('POST', '/v1/auth/password', { email: 'thandi@example.com', password: 'A longer evening ahead' })).status, 200);   // a right one starts the count again
    for (let i = 0; i < 10; i++) assert.equal((await guesser.call('POST', '/v1/auth/password', { email: 'thandi@example.com', password: `guess number ${i}` })).status, 401);
    assert.equal((await guesser.call('POST', '/v1/auth/password', { email: 'thandi@example.com', password: 'A longer evening ahead' })).status, 429);
    await s.db.query(`UPDATE users SET password_locked_until = now() - interval '1 minute' WHERE email = 'thandi@example.com'`);
    assert.equal((await guesser.call('POST', '/v1/auth/password', { email: 'thandi@example.com', password: 'A longer evening ahead' })).status, 200);

    // Removed: back to codes by email.
    assert.equal((await me.call('POST', '/v1/auth/password/remove', {})).status, 422);
    { const r = await me.call('POST', '/v1/auth/password/remove', { currentPassword: 'A longer evening ahead' }); assert.equal(r.status, 204, JSON.stringify(r.body)); }
    assert.equal((await browser(s).call('POST', '/v1/auth/password', { email: 'thandi@example.com', password: 'A longer evening ahead' })).status, 401);

    // Nobody signed in cannot set one.
    assert.equal((await browser(s).call('PUT', '/v1/auth/password', { password: 'Supper under the vines' })).status, 401);
  } finally { await s.close(); }
});

test('two-factor is the member’s choice (set up, then turned off) while staff must use it; a password is followed by it when on', async () => {
  const s = await startServer({ signInLimit: 500, twoFactor: { policy: 'optional', staffPolicy: 'required', key: 'test-two-factor-key-of-at-least-32-chars' }, webOrigins: ['http://localhost:3000', 'http://localhost:3001'] });
  try {
    // Staff: required.
    const staff = await browser(s).call('POST', '/admin/v1/session', { email: 'admin@example.com' }, { origin: 'http://localhost:3001' });
    assert.equal(staff.body.twoFactor, 'enrol');

    // A member: not asked, until they choose to set it up.
    const me = browser(s);
    const first = await me.call('POST', '/v1/session', { email: 'thandi@example.com' });
    assert.equal(first.body.twoFactor, undefined);
    assert.equal((await me.call('GET', '/v1/auth/2fa')).body.required, false);
    { const r = await me.call('PUT', '/v1/auth/password', { password: 'Supper under the vines' }); assert.equal(r.status, 204, JSON.stringify(r.body)); }
    const setup = await me.call('POST', '/v1/auth/2fa/setup', {});
    const secret = setup.body.secret.replace(/\s/g, '');
    assert.equal((await me.call('POST', '/v1/auth/2fa/confirm', { code: totp(fromBase32(secret), currentStep()) })).status, 200);

    // Now the password is followed by the authenticator.
    const other = browser(s);
    const signIn = await other.call('POST', '/v1/auth/password', { email: 'thandi@example.com', password: 'Supper under the vines' });
    assert.deepEqual([signIn.status, signIn.body.twoFactor, signIn.body.session], [200, 'verify', null]);
    assert.equal((await other.call('GET', '/v1/session')).body, null);
    assert.equal((await other.call('POST', '/v1/auth/2fa/verify', { code: totp(fromBase32(secret), currentStep() + 1) })).status, 200);
    assert.equal((await other.call('GET', '/v1/session')).body.email, 'thandi@example.com');

    // Turned off with a current code: the password alone signs in again. (A code is never accepted twice, nor one
    // older than the last used: the clock is moved on rather than waiting thirty seconds.)
    await s.db.query(`UPDATE user_mfa SET last_step = 0`);
    assert.equal((await me.call('POST', '/v1/auth/2fa/disable', { code: totp(fromBase32(secret), currentStep() - 1) })).status, 204);
    const again = await browser(s).call('POST', '/v1/auth/password', { email: 'thandi@example.com', password: 'Supper under the vines' });
    assert.deepEqual([again.status, again.body.twoFactor], [200, null]);
  } finally { await s.close(); }
});
