/**
 * QÉRA Social Studio, end to end on sandbox accounts: connecting with OAuth state, brands kept apart, the three
 * autonomy levels, the publishing queue (confirmed once, never twice, retried, failed, held by the emergency pause),
 * platforms that confirm later, QÉRA preparing a plan from an instruction, Pinterest mood boards, analytics that keep
 * simulations apart from measurements, reports, and the console seeing aggregates only.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adaptForPlatform, buildMoodBoard, parseSocialInstruction, sensitiveReasons, splitThread } from '@quintara/domain';
import { invalidateFlags } from '../src/features.ts';
import { runSocialJobs, syncMetrics } from '../src/social/publisher.ts';
import type { SocialDeps } from '../src/social/service.ts';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';

const social = { tokenKey: 'test-social-token-key-of-at-least-32-characters', apiUrl: 'http://api.test', webUrl: 'https://app.quintara.test', apps: {} };
const deps: SocialDeps = { config: social, providers: {} };

async function as(s: TestServer, email: string, staff = false) {
  const signIn = await s.app.inject({ method: 'POST', url: staff ? '/admin/v1/session' : '/v1/session', payload: { email } });
  const cookie = signIn.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  return async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await s.app.inject({ method: method as 'GET', url, headers: { cookie, ...headers }, ...(body === undefined ? {} : Buffer.isBuffer(body) ? { payload: body } : { payload: body as object }) });
    let parsed: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    try { parsed = r.json(); } catch { parsed = r.body; }
    return { status: r.statusCode, body: parsed, headers: r.headers, raw: r.rawPayload };
  };
}

test('the engine: instructions, adaptation, threads, sensitive subjects and mood boards', () => {
  const i = parseSocialInstruction('Schedule three TikTok videos every week for the next month.', '2026-12-09');
  assert.deepEqual([i.kind, i.platforms, i.perWeek, i.days], ['series', ['tiktok'], 3, 30]);
  const one = parseSocialInstruction('Create an Instagram post announcing our upcoming event and publish it on Friday at 6 PM.', '2026-12-09');
  assert.deepEqual([one.kind, one.date, one.time], ['single', '2026-12-11', '18:00']);
  assert.equal(parseSocialInstruction('Publish this announcement across all my connected social media platforms.', '2026-12-09').kind, 'publish_now');
  const long = 'A long announcement. '.repeat(30);
  const x = adaptForPlatform('x', { text: long });
  assert.equal(x.format, 'thread');
  assert.ok(x.thread.every((t) => t.length <= 280));
  assert.ok(splitThread(long).length > 1);
  assert.ok(adaptForPlatform('instagram', { text: 'Hello' }).warnings.some((w) => /needs an image/.test(w)));
  assert.ok(sensitiveReasons('Guaranteed returns of 20% on this investment opportunity').length > 0);
  assert.equal(sensitiveReasons('A quiet dinner with friends').length, 0);
  const mb = buildMoodBoard({ event: 'Garden wedding' }, [{ id: '1', title: 'Garden wedding florals', description: 'romantic blush', board: 'Wedding', imageUrl: 'u', link: null, dominantColor: '#E8BEBA', createdAt: null }]);
  assert.ok(mb.pins.length === 1 && mb.palette[0]?.name === 'Blush' && mb.themes.length > 0);
});

test('Social Studio: connect, approve, publish once, retry, pause, separate brands, plan, mood boards, analytics, console', async () => {
  const s = await startServer({ social, socialAutoPublish: false });
  try {
    await s.db.query(`UPDATE qera_features SET stage = 'live', enabled = true WHERE key LIKE 'social_%' AND key <> 'social_media_generation'`);
    await s.db.query(`UPDATE qera_plans SET limits = jsonb_set(limits, '{social}', (limits->'social') || '{"autonomous": true, "brands": 5, "accounts": 12}'::jsonb)`);
    invalidateFlags(s.db);
    const me = await as(s, 'thandi@example.com');
    const other = await as(s, 'sipho@example.com');
    const desk = await as(s, 'admin@example.com', true);

    const o = await me('GET', '/v1/qera/social');
    assert.equal(o.status, 200);
    assert.ok(o.body.platforms.every((p: { live: boolean }) => !p.live), 'no live platform apps in tests');

    const personal = (await me('POST', '/v1/qera/social/brands', { name: 'Thandi', kind: 'personal', pillars: ['Leadership', 'Community'], hashtags: ['Leadership'] })).body.id;
    const corporate = (await me('POST', '/v1/qera/social/brands', { name: 'Ndaba Holdings', kind: 'corporate', pillars: ['Announcements'] })).body.id;

    // Connecting: the OAuth state is single-use and tied to the person.
    const connect = async (platform: string, brandId: string) => {
      const start = await me('POST', `/v1/qera/social/connect/${platform}`, { brandId, sandbox: true });
      assert.equal(start.status, 200); assert.equal(start.body.mode, 'sandbox');
      const path = start.body.url.replace('http://api.test', '');
      const cb = await me('GET', path);
      assert.equal(cb.status, 302); assert.match(String(cb.headers.location), /result=connected/);
      assert.match(String((await other('GET', path)).headers.location), /result=failed/, 'a state cannot be used twice, or by someone else');
    };
    await connect('linkedin', personal); await connect('instagram', personal); await connect('x', corporate); await connect('pinterest', personal); await connect('tiktok', personal);
    const accounts = (await me('GET', '/v1/qera/social')).body.accounts as { id: string; platform: string; brandId: string }[];
    const li = accounts.find((a) => a.platform === 'linkedin')!, ig = accounts.find((a) => a.platform === 'instagram')!, xa = accounts.find((a) => a.platform === 'x')!, tt = accounts.find((a) => a.platform === 'tiktok')!;
    const stored = (await s.db.query<{ access_sealed: string }>('SELECT access_sealed FROM social_accounts WHERE id = $1', [li.id]))[0]!;
    assert.ok(!stored.access_sealed.startsWith('sandbox-'), 'tokens are sealed at rest');
    assert.equal((await other('GET', '/v1/qera/social')).body.accounts.length, 0, 'another person sees none of it');

    // Strict separation: a corporate account cannot carry a personal post.
    assert.equal((await me('POST', '/v1/qera/social/posts', { brandId: personal, body: 'Hello', accountIds: [xa.id] })).status, 422);

    // Media for Instagram.
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    const up = await me('POST', '/v1/qera/social/media?name=cover.png', png, { 'content-type': 'image/png' });
    assert.equal(up.status, 200);

    // Level 1 (assisted): approval does not publish; the person presses Publish.
    const p1 = (await me('POST', '/v1/qera/social/posts', { brandId: personal, title: 'Leadership note', body: 'Three lessons on leading with care.', accountIds: [li.id, ig.id], mediaIds: [up.body.id], date: '2027-01-15', time: '09:00' })).body.ids[0];
    assert.equal((await me('POST', '/v1/qera/social/approve', { postIds: [p1] })).body.approved, 2);
    await runSocialJobs(s.db, deps);
    let vs = await s.db.query<{ status: string; external_id: string; sandbox: boolean }>('SELECT status, external_id, sandbox FROM social_variants WHERE post_id = $1', [p1]);
    assert.ok(vs.every((v) => v.status === 'awaiting_user'), 'assisted mode waits for the person');
    assert.equal((await me('POST', `/v1/qera/social/posts/${p1}/publish`)).body.queued, 2);
    await runSocialJobs(s.db, deps);
    vs = await s.db.query<{ status: string; external_id: string; sandbox: boolean }>('SELECT status, external_id, sandbox FROM social_variants WHERE post_id = $1', [p1]);
    assert.ok(vs.every((v) => v.status === 'published' && v.external_id && v.sandbox), 'published in the sandbox, each with the platform’s id');
    const note = (await s.db.query<{ title: string }>(`SELECT title FROM notifications WHERE title LIKE 'Sandbox:%' ORDER BY created_at DESC LIMIT 1`))[0];
    assert.match(note!.title, /Nothing was posted/, 'the person is told it was a simulation');
    // Never twice.
    const before = await s.db.query<{ n: string }>('SELECT count(*)::text AS n FROM social_publish_attempts');
    await me('POST', `/v1/qera/social/posts/${p1}/publish`);
    await runSocialJobs(s.db, deps);
    assert.equal((await s.db.query<{ n: string }>('SELECT count(*)::text AS n FROM social_publish_attempts'))[0]!.n, before[0]!.n);
    // The media was given a public address only for the platform.
    const tok = (await s.db.query<{ public_token: string }>('SELECT public_token FROM social_media WHERE id = $1', [up.body.id]))[0]!.public_token;
    assert.equal((await s.app.inject({ method: 'GET', url: `/v1/social/m/${tok}` })).statusCode, 200);
    assert.equal((await s.app.inject({ method: 'GET', url: '/v1/social/m/not-a-token' })).statusCode, 404);

    // Level 2: approved posts publish at their time; outages are retried; refusals fail and are reported.
    assert.equal((await me('PUT', `/v1/qera/social/brands/${corporate}/autonomy`, { level: 2 })).status, 200);
    const mk = async (body: string) => (await me('POST', '/v1/qera/social/posts', { brandId: corporate, body, accountIds: [xa.id], date: '2027-02-01', time: '10:00' })).body.ids[0] as string;
    const ok = await mk('Our quarterly update is live.'), retry = await mk('Testing [sandbox:retry] please'), fail = await mk('Testing [sandbox:fail] please');
    await me('POST', '/v1/qera/social/approve', { postIds: [ok, retry, fail] });
    assert.equal((await s.db.query<{ status: string }>('SELECT status FROM social_variants WHERE post_id = $1', [ok]))[0]!.status, 'scheduled');
    await s.db.query(`UPDATE social_variants SET next_attempt_at = now() - interval '1 minute' WHERE post_id = ANY($1::uuid[])`, [[ok, retry, fail]]);
    await runSocialJobs(s.db, deps);
    const st = async (id: string) => (await s.db.query<{ status: string; attempts: number; last_error: string | null }>('SELECT status, attempts, last_error FROM social_variants WHERE post_id = $1', [id]))[0]!;
    assert.equal((await st(ok)).status, 'published');
    assert.equal((await st(retry)).status, 'scheduled'); assert.equal((await st(retry)).attempts, 1); assert.match(String((await st(retry)).last_error), /Trying again/);
    assert.equal((await st(fail)).status, 'failed');
    assert.ok((await s.db.query(`SELECT 1 FROM notifications WHERE title LIKE 'Not published on X%'`)).length);

    // Emergency pause: what is scheduled is held; nothing goes out; resuming releases it.
    const later = await mk('Holiday greetings from the team.');
    await me('POST', '/v1/qera/social/approve', { postIds: [later] });
    await me('POST', '/v1/qera/social/settings/pause', { paused: true, reason: 'Reviewing tone' });
    assert.equal((await st(later)).status, 'held');
    assert.equal((await me('POST', `/v1/qera/social/posts/${later}/publish`)).status, 409);
    await me('POST', '/v1/qera/social/settings/pause', { paused: false });
    assert.equal((await st(later)).status, 'scheduled');

    // A platform that confirms later (TikTok): processing until it says the post is complete.
    const vid = await me('POST', '/v1/qera/social/media?name=clip.mp4', Buffer.alloc(2048, 1), { 'content-type': 'video/mp4' });
    const tp = (await me('POST', '/v1/qera/social/posts', { brandId: personal, body: 'Behind the scenes.', accountIds: [tt.id], mediaIds: [vid.body.id] })).body.ids[0];
    await me('POST', `/v1/qera/social/posts/${tp}/publish`);
    await runSocialJobs(s.db, deps);
    assert.equal((await st(tp)).status, 'processing', 'not reported as published before the platform confirms');
    await s.db.query(`UPDATE social_variants SET next_attempt_at = now() - interval '1 second' WHERE post_id = $1`, [tp]);
    await runSocialJobs(s.db, deps);
    assert.equal((await st(tp)).status, 'published');

    // QÉRA prepares from an instruction; posts wait for approval at levels 1 and 2.
    const plan = await me('POST', '/v1/qera/social/prepare', { instruction: 'Prepare my LinkedIn content for the next two weeks.', brandId: personal });
    assert.equal(plan.status, 200);
    assert.ok(plan.body.posts.length >= 4 && plan.body.posts.every((p: { status: string; platforms: string[] }) => p.status === 'pending_approval' && p.platforms[0] === 'linkedin'));
    // Level 3 needs explicit consent and a scope; within it, QÉRA schedules on its own.
    assert.equal((await me('PUT', `/v1/qera/social/brands/${personal}/autonomy`, { level: 3, scope: { pillars: ['Leadership', 'Community'], accounts: [li.id], maxPerDay: 2, maxPerWeek: 10 } })).status, 422);
    assert.equal((await me('PUT', `/v1/qera/social/brands/${personal}/autonomy`, { level: 3, consent: true, scope: { pillars: ['Leadership', 'Community'], accounts: [li.id], maxPerDay: 2, maxPerWeek: 10 } })).status, 200);
    const auto = await me('POST', '/v1/qera/social/prepare', { instruction: 'Create a LinkedIn post about leadership tomorrow at 9am', brandId: personal });
    assert.equal(auto.body.posts[0].status, 'scheduled');
    // Sensitive subjects still wait for a person.
    const sens = await me('POST', '/v1/qera/social/prepare', { instruction: 'Create a LinkedIn post tomorrow at 9am', brandId: personal, text: 'Guaranteed returns of 20% for early investors.' });
    assert.equal(sens.body.posts[0].status, 'pending_approval');

    // Pinterest mood boards from the person's own saves (sample pins in the sandbox).
    const mb = await me('POST', '/v1/qera/social/moodboards', { event: 'Garden wedding reception', guests: 80, saveToPinterest: true });
    assert.equal(mb.status, 200);
    assert.ok(mb.body.board.pins.length > 0 && mb.body.board.palette.length > 0 && mb.body.sandbox && mb.body.pinterest.saved > 0);

    // Analytics keep simulations apart from measurements.
    await syncMetrics(s.db, deps);
    const a = await me('GET', '/v1/qera/social/analytics?days=30');
    assert.equal(a.status, 200); assert.equal(a.body.measuredPosts, 0); assert.ok(a.body.simulatedPosts > 0); assert.equal(a.body.source, 'sandbox');
    const pdf = await me('GET', '/v1/qera/social/report?format=pdf&period=week');
    assert.equal(pdf.status, 200); assert.equal(pdf.raw.subarray(0, 5).toString(), '%PDF-');
    assert.equal((await me('GET', '/v1/qera/social/report?format=xlsx')).raw.subarray(0, 2).toString(), 'PK');

    // The console: aggregates, never content or tokens; members are refused.
    const c = await desk('GET', '/admin/v1/social');
    assert.equal(c.status, 200);
    assert.ok(c.body.platforms.find((p: { platform: string }) => p.platform === 'x').publishing.published >= 1);
    assert.doesNotMatch(JSON.stringify(c.body), /quarterly update|access_sealed|sandbox-[0-9a-f]{12}/);
    assert.ok([401, 403].includes((await me('GET', '/admin/v1/social')).status), 'a member session has no console access');
    assert.equal((await desk('PUT', '/admin/v1/social/flags/social_tiktok', { stage: 'off' })).status, 200);
    invalidateFlags(s.db);
    assert.equal((await me('POST', '/v1/qera/social/connect/tiktok', { sandbox: true })).status, 403, 'a platform switched off cannot be connected');

    // Disconnecting revokes access, deletes tokens and cancels what was queued.
    const queued = (await me('POST', '/v1/qera/social/posts', { brandId: personal, body: 'Queued for later.', accountIds: [li.id], date: '2027-03-01', time: '09:00' })).body.ids[0];
    await me('POST', '/v1/qera/social/approve', { postIds: [queued] });
    assert.equal((await me('DELETE', `/v1/qera/social/accounts/${li.id}`)).status, 200);
    assert.equal((await st(queued)).status, 'cancelled');
    assert.equal((await s.db.query<{ access_sealed: string | null }>('SELECT access_sealed FROM social_accounts WHERE id = $1', [li.id]))[0]!.access_sealed, null);
  } finally { await s.close(); }
});
