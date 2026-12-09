/**
 * YouTube in QÉRA Social Studio: the copy adapted for YouTube, Google sign-in with PKCE, the resumable upload through
 * the YouTube Data API, publication confirmed only once YouTube has processed the video, and a sandbox channel.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adaptForPlatform, parseSocialInstruction, STUDIO_PLATFORMS } from '@quintara/domain';
import { liveConnector } from '../src/social/connectors.ts';
import type { FetchLike } from '../src/social/connectors.ts';
import { startServer } from './harness.ts';

test('YouTube: adapted copy and instructions', () => {
  assert.ok(STUDIO_PLATFORMS.includes('youtube'));
  const none = adaptForPlatform('youtube', { text: 'Our new film, from the cellar to the table.' });
  assert.equal(none.ready, false);
  assert.match(none.warnings.join(' '), /YouTube publishes video/);
  const ok = adaptForPlatform('youtube', { text: 'Our new film.', mediaKinds: ['video'], link: 'https://quintaraapp.com' });
  assert.equal(ok.ready, true);
  assert.match(ok.text, /https:\/\/quintaraapp\.com/);
  assert.deepEqual(parseSocialInstruction('Prepare a YouTube video for Friday at 6 PM.', '2026-12-09').platforms, ['youtube']);
});

test('YouTube: Google sign-in, a resumable upload, and published only once processed', async () => {
  const calls: { url: string; method: string; headers: Record<string, string>; body?: unknown }[] = [];
  let processed = false;
  const res = (status: number, body: unknown, headers: Record<string, string> = {}) => ({ status, headers: new Headers(headers), json: async () => body, text: async () => JSON.stringify(body) });
  const fetch: FetchLike = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    if (url.startsWith('https://oauth2.googleapis.com/token')) return res(200, { access_token: 'ya29.token', refresh_token: 'refresh', expires_in: 3599, scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly' });
    if (url.includes('/youtube/v3/channels')) return res(200, { items: [{ id: 'UC123', snippet: { title: 'Quintara Films', customUrl: '@quintarafilms' }, statistics: { subscriberCount: '4200' } }] });
    if (url.includes('/upload/youtube/v3/videos')) return res(200, {}, { location: 'https://upload.googleapis.test/session/abc' });
    if (url === 'https://upload.googleapis.test/session/abc') return res(200, { id: 'vid42', status: { privacyStatus: 'private' } });
    if (url.includes('/youtube/v3/videos')) return res(200, { items: [{ id: 'vid42', status: { uploadStatus: processed ? 'processed' : 'uploaded' } }] });
    return res(404, { error: { message: 'not mocked' } });
  };
  const c = liveConnector('youtube', { tokenKey: 'k'.repeat(32), apiUrl: 'http://api.test', webUrl: 'http://web.test', apps: { youtube: { clientId: 'cid', clientSecret: 'secret' } }, fetch })!;
  assert.ok(c, 'configured with a Google client');
  const auth = new URL(c.authorizeUrl('state1', 'challenge1'));
  assert.equal(auth.host, 'accounts.google.com');
  assert.match(auth.searchParams.get('scope')!, /youtube\.upload/);
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(auth.searchParams.get('access_type'), 'offline');

  const { tokens, identities } = await c.exchange('code1', 'verifier1');
  assert.equal(tokens.access, 'ya29.token');
  assert.deepEqual([identities[0]!.externalId, identities[0]!.displayName, identities[0]!.followers], ['UC123', 'Quintara Films', 4200]);
  assert.match(String(calls[0]!.body), /code_verifier=verifier1/);

  const ctx = { token: 'ya29.token', externalId: 'UC123', handle: '@quintarafilms', meta: {}, progress: {} };
  const video = { url: 'https://api.test/v1/social/m/t', kind: 'video' as const, mime: 'video/mp4', load: async () => Buffer.from('video-bytes') };
  await assert.rejects(c.publish(ctx, { text: 'No video here', thread: [], media: [], link: null, title: 'T', format: 'video', options: {} }), /publishes video/);
  const r = await c.publish(ctx, { text: 'From the cellar to the table.\n\nWatch the full story.', thread: [], media: [video], link: null, title: 'The cellar', format: 'video', options: {} });
  assert.equal(r.state, 'processing', 'not reported as published until YouTube has processed it');
  assert.equal(r.state === 'processing' && r.processingId, 'vid42');
  const init = calls.find((x) => x.url.includes('/upload/youtube/v3/videos'))!;
  assert.match(init.url, /uploadType=resumable/);
  assert.equal(init.headers['x-upload-content-type'], 'video/mp4');
  assert.equal(JSON.parse(String(init.body)).snippet.title, 'The cellar');
  assert.equal(calls.find((x) => x.url.startsWith('https://upload.googleapis.test'))!.method, 'PUT');

  assert.equal((await c.check!(ctx, 'vid42')).state, 'processing');
  processed = true;
  const done = await c.check!(ctx, 'vid42');
  assert.deepEqual(done, { state: 'published', externalId: 'vid42', url: 'https://www.youtube.com/watch?v=vid42' });
});

test('YouTube: a sandbox channel connects in Social Studio', async () => {
  const s = await startServer({ social: { tokenKey: 'test-social-token-key-of-at-least-32-characters', apiUrl: 'http://api.test', webUrl: 'https://app.quintara.test', apps: {} }, socialAutoPublish: false });
  try {
    const staff = await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email: 'admin@example.com' } });
    const desk = staff.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    await s.app.inject({ method: 'PUT', url: '/admin/v1/social/flags/social_studio', headers: { cookie: desk }, payload: { stage: 'live' } });
    const signIn = await s.app.inject({ method: 'POST', url: '/v1/session', payload: { email: 'thandi@example.com' } });
    const cookie = signIn.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const ov = (await s.app.inject({ method: 'GET', url: '/v1/qera/social', headers: { cookie } })).json();
    const yt = ov.platforms.find((p: { platform: string }) => p.platform === 'youtube');
    assert.deepEqual([yt.label, yt.live, yt.on, yt.sandbox], ['YouTube', false, true, true]);
    const go = (await s.app.inject({ method: 'POST', url: '/v1/qera/social/connect/youtube', headers: { cookie }, payload: { sandbox: true } })).json();
    const cb = await s.app.inject({ method: 'GET', url: go.url.replace('http://api.test', ''), headers: { cookie } });
    assert.equal(cb.statusCode, 302);
    const after = (await s.app.inject({ method: 'GET', url: '/v1/qera/social', headers: { cookie } })).json();
    const acc = after.accounts.find((a: { platform: string }) => a.platform === 'youtube');
    assert.deepEqual([acc.mode, acc.status], ['sandbox', 'connected']);
  } finally { await s.close(); }
});
