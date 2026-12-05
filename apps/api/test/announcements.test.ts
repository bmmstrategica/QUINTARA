/** Announcements: staff broadcast from the console to everyone, or to members only, in one city or every city. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServer } from './harness.ts';

test('announcements reach the right people: everyone, or signed-in members only; drafts, future and ended ones are hidden', async () => {
  const s = await startServer();
  try {
    const admin = await s.staff('admin@example.com');
    const visitor = s.client();
    const member = s.client();
    await member.signIn({ email: 'thandi@example.com' });
    const guest = s.client();
    await guest.createGuestAccount({ fullName: 'Lerato Guest', email: 'lerato.announcements@example.org' });
    assert.deepEqual(await visitor.listAnnouncements(), [], 'none until staff publish one');

    const open = await admin('POST', '/admin/v1/announcements', { title: 'Applications for The Penthouse Sessions close on 15 December.', linkUrl: '/experiences', linkLabel: 'See the evening' });
    assert.equal(open.status, 200, JSON.stringify(open.body));
    assert.equal(open.body.audience, 'everyone', 'everyone unless staff choose members');
    assert.equal(open.body.marketId, null, 'every city unless staff choose one');
    const club = (await admin('POST', '/admin/v1/announcements', { title: 'The members’ summer party is on 20 December.', audience: 'members' })).body;

    const titles = async (api: typeof visitor) => (await api.listAnnouncements()).map((a) => a.title);
    assert.deepEqual(await titles(visitor), [open.body.title], 'a visitor sees only the one for everyone');
    assert.deepEqual(await titles(guest), [open.body.title], 'so does a guest');
    assert.deepEqual((await titles(member)).sort(), [club.title, open.body.title].sort(), 'a member sees both');
    const shown = (await visitor.listAnnouncements())[0]!;
    assert.equal(shown.linkUrl, '/experiences');
    assert.equal(shown.linkLabel, 'See the evening');

    // Unpublished, not started, or ended: shown to nobody. Staff still see them all.
    await admin('PATCH', `/admin/v1/announcements/${club.id}`, { isPublished: false });
    assert.deepEqual(await titles(member), [open.body.title]);
    await admin('PATCH', `/admin/v1/announcements/${club.id}`, { isPublished: true, startsAt: new Date(Date.now() + 86_400_000).toISOString() });
    assert.deepEqual(await titles(member), [open.body.title], 'not before it starts');
    await admin('PATCH', `/admin/v1/announcements/${club.id}`, { startsAt: null, endsAt: new Date(Date.now() - 60_000).toISOString() });
    assert.deepEqual(await titles(member), [open.body.title], 'not after it ends');
    assert.equal((await admin('GET', '/admin/v1/announcements')).body.length, 2);

    // One city only: shown in that city, not in another.
    const local = (await admin('POST', '/admin/v1/announcements', { title: 'Cape Town: the Winelands lunch is full.', allCities: false })).body;
    assert.ok(local.marketId, 'kept for the city chosen in the console');
    assert.ok((await titles(visitor)).includes(local.title), 'shown in that city');
    const elsewhere = await s.app.inject({ method: 'GET', url: '/v1/announcements', headers: { 'x-quintara-market': 'johannesburg' } });
    assert.deepEqual(JSON.parse(elsewhere.body).map((a: { title: string }) => a.title), [open.body.title], 'not in another city');

    // Checks: a title, a link that is a page of the site or an https address, an end after the start, staff only.
    assert.equal((await admin('POST', '/admin/v1/announcements', { title: '' })).status, 422);
    assert.equal((await admin('POST', '/admin/v1/announcements', { title: 'Bad link', linkUrl: 'javascript:alert(1)' })).status, 422);
    assert.equal((await admin('POST', '/admin/v1/announcements', { title: 'Plain web', linkUrl: 'http://example.com' })).status, 422);
    assert.equal((await admin('POST', '/admin/v1/announcements', { title: 'Backwards', startsAt: '2027-01-02T10:00:00Z', endsAt: '2027-01-01T10:00:00Z' })).status, 422);
    assert.equal((await admin('PATCH', `/admin/v1/announcements/${open.body.id}`, { endsAt: '2000-01-01T00:00:00Z', startsAt: '2001-01-01T00:00:00Z' })).status, 422);
    const concierge = await s.staff('desk@example.com');
    assert.equal((await concierge('POST', '/admin/v1/announcements', { title: 'Not mine' })).status, 403);
    assert.equal((await concierge('GET', '/admin/v1/announcements')).status, 403);

    assert.equal((await admin('DELETE', `/admin/v1/announcements/${local.id}`)).status, 204);
    assert.equal((await admin('DELETE', `/admin/v1/announcements/${local.id}`)).status, 404);
    const audit = await s.db.query<{ action: string }>(`SELECT action FROM audit_logs WHERE entity_type = 'announcement'`);
    assert.ok(['announcement.created', 'announcement.updated', 'announcement.deleted'].every((a) => audit.some((x) => x.action === a)), 'audited');
  } finally {
    await s.close();
  }
});
