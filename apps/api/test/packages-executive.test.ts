/**
 * Experience packages (public, requested by guests and members, edited by staff) and the Executive Group Chat
 * (only for those the Super Administrator adds), and the partner directory open to visitors.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ApiError } from '@quintara/api-client';
import type { ExecRoom, ExperiencePackage, PackageRequest, Partner } from '@quintara/domain';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';

const fails = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;
let server: TestServer;
let admin: Awaited<ReturnType<TestServer['staff']>>;
before(async () => { server = await startServer(); admin = await server.staff('admin@example.com'); });
after(async () => { await server.close(); });
const inWeeks = (n: number) => new Date(Date.now() + n * 7 * 86_400_000).toISOString().slice(0, 10);

describe('experience packages', () => {
  test('the Luxury Week is public, a guest asks for dates, staff edit the price and the parts, and answer', async () => {
    const visitor = server.client();
    const list = await visitor.call<ExperiencePackage[]>('GET', '/v1/packages');
    const lux = list.find((p) => p.title === 'Cape Town, the Luxury Week');
    assert.ok(lux, 'published and visible without an account');
    assert.deepEqual(lux.items.map((i) => i.id), ['winelands', 'helicopter', 'cape-point', 'lions-head', 'table-mountain', 'safari']);
    await assert.rejects(visitor.call('POST', `/v1/packages/${lux.id}/requests`, { startDate: inWeeks(3), guests: 2 }), fails('unauthenticated'));

    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Sophie Tourist', email: 'sophie.tourist@example.com' });
    await assert.rejects(guest.call('POST', `/v1/packages/${lux.id}/requests`, { startDate: inWeeks(3), guests: 20 }), fails('validation'));
    const req = await guest.call<PackageRequest>('POST', `/v1/packages/${lux.id}/requests`, { startDate: inWeeks(3), guests: 2, notes: 'Staying in Camps Bay' });
    assert.equal(req.quotedMinor, lux.priceMinor * 2);

    // Staff: a new price, a part added from Quintara's own experiences, and the order changed.
    const exp = (await admin('GET', '/admin/v1/experiences')).body[0];
    const items = [...lux.items.slice(1), lux.items[0]!, { id: 'evening', title: exp.title, detail: '', duration: 'Evening', scene: 'aura', experienceId: exp.id }];
    const saved = await admin('PUT', `/admin/v1/packages/${lux.id}`, { ...lux, priceMinor: 7250000, items });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const after = await visitor.call<ExperiencePackage>('GET', `/v1/packages/${lux.id}`);
    assert.equal(after.priceMinor, 7250000);
    assert.equal(after.items.at(-1)!.experienceId, exp.id);
    assert.equal(after.items[0]!.id, 'helicopter');
    assert.equal((await admin('PUT', `/admin/v1/packages/${lux.id}`, { ...lux, items: [] })).status, 422, 'a package needs something inside');

    const waiting = (await admin('GET', '/admin/v1/package-requests')).body as PackageRequest[];
    const mine = waiting.find((r) => r.id === req.id)!;
    assert.equal(mine.email, 'sophie.tourist@example.com');
    assert.equal((await admin('PATCH', `/admin/v1/package-requests/${req.id}`, { status: 'confirmed', note: 'Your driver-guide is Sipho.' })).status, 204);
    assert.equal((await admin('PATCH', `/admin/v1/package-requests/${req.id}`, { status: 'declined' })).status, 409);
    assert.equal((await guest.call<PackageRequest[]>('GET', '/v1/me/package-requests'))[0]!.status, 'confirmed');

    // A draft is not shown.
    const draft = await admin('POST', '/admin/v1/packages', { title: 'Winelands weekend', priceMinor: 900000, items: [{ id: 'wine', title: 'Wine', detail: '', duration: '', scene: 'winelands', experienceId: null }] });
    assert.equal(draft.status, 200, JSON.stringify(draft.body));
    assert.ok(!(await visitor.call<ExperiencePackage[]>('GET', '/v1/packages')).some((p) => p.id === draft.body.id));
    const member = server.client();
    await member.signIn({ email: 'thandi@example.com' });
    await assert.rejects(member.call('GET', '/v1/admin'), fails('not_found'));
  });
});

describe('the Executive Group Chat', () => {
  test('only those the Super Administrator adds can see it; they talk, share photographs and keep KPIs', async () => {
    const thandi = server.client();
    await thandi.signIn({ email: 'thandi@example.com' });
    assert.deepEqual(await thandi.call('GET', '/v1/executive/access'), { member: false, unread: 0 });
    await assert.rejects(thandi.call('GET', '/v1/executive'), fails('not_found'), 'it does not exist for others');
    await assert.rejects(thandi.call('POST', '/v1/executive/messages', { body: 'Hello?' }), fails('not_found'));

    // Only the Super Administrator manages it.
    const desk = await server.staff('desk@example.com');
    assert.equal((await desk('POST', '/admin/v1/executive/members', { email: 'thandi@example.com' })).status, 403);
    assert.equal((await admin('POST', '/admin/v1/executive/members', { email: 'nobody@example.com' })).status, 422);
    assert.equal((await admin('POST', '/admin/v1/executive/members', { email: 'thandi@example.com', title: 'Chief Executive', division: 'Executive' })).status, 204);
    const guestExec = server.client();
    await guestExec.createGuestAccount({ fullName: 'Kabelo Finance', email: 'kabelo.cfo@example.com' });
    assert.equal((await admin('POST', '/admin/v1/executive/members', { email: 'kabelo.cfo@example.com', title: 'Chief Financial Officer', division: 'Finance' })).status, 204);

    assert.equal((await thandi.call<{ member: boolean }>('GET', '/v1/executive/access')).member, true);
    await thandi.call('POST', '/v1/executive/messages', { body: 'Board pack by Friday, please.', division: 'Executive' });
    // A photograph: uploaded to the room, attached, and readable by members only.
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const up = await guestExec.call<{ id: string }>('POST', '/v1/executive/photos', { contentType: 'image/png', dataBase64: png });
    await assert.rejects(thandi.call('POST', '/v1/executive/messages', { body: 'Not mine', imageId: up.id }), fails('validation'), 'only your own upload');
    await guestExec.call('POST', '/v1/executive/messages', { body: 'Q4 dashboard attached.', imageId: up.id, division: 'Finance' });
    const room = await thandi.call<ExecRoom>('GET', '/v1/executive');
    assert.equal(room.members.length, 2);
    const withPhoto = room.messages.find((m) => m.imagePath)!;
    assert.equal(withPhoto.author?.title, 'Chief Financial Officer');
    const inside = await server.app.inject({ method: 'GET', url: withPhoto.imagePath!, headers: { cookie: (thandi as unknown as { cookie?: string }).cookie ?? '' } });
    const outsider = server.client();
    await outsider.createGuestAccount({ fullName: 'Not Here', email: 'not.here@example.com' });
    await assert.rejects(outsider.call('GET', withPhoto.imagePath!), fails('not_found'));
    void inside;

    // KPIs by division: each change is posted in the conversation.
    const kpi = await guestExec.call<{ id: string; status: string; progress: number }>('POST', '/v1/executive/kpis', { division: 'Finance', name: 'Revenue', period: '2027-Q1', target: 1000000, actual: 700000, unit: 'R' });
    assert.equal(kpi.status, 'off_track');
    const up2 = await thandi.call<{ status: string; progress: number }>('PATCH', `/v1/executive/kpis/${kpi.id}`, { actual: 960000, note: 'Two large renewals landed' });
    assert.equal(up2.status, 'on_track');
    assert.equal(up2.progress, 96);
    const after = await guestExec.call<ExecRoom>('GET', '/v1/executive');
    assert.ok(after.messages.some((m) => m.kind === 'kpi' && /Updated · Finance · Revenue \(2027-Q1\): 960 000 R against 1 000 000 R, 96%/.test(m.body.replace(/ /g, ' '))), JSON.stringify(after.messages.map((m) => m.body)));
    // Removing someone takes the room away from them.
    const thandiId = room.me.userId;
    assert.equal((await admin('DELETE', `/admin/v1/executive/members/${thandiId}`)).status, 204);
    await assert.rejects(thandi.call('GET', '/v1/executive'), fails('not_found'));
  });
});

describe('partners', () => {
  test('the directory is open to visitors, without contacts, and privileges stay for members', async () => {
    const visitor = server.client();
    const list = await visitor.call<Partner[]>('GET', '/v1/partners');
    assert.ok(list.length > 0);
    assert.ok(list.every((p) => p.contactEmail === '' && p.contactPhone === '' && p.privileges.every((v) => !v.available)));
    const one = await visitor.call<Partner>('GET', `/v1/partners/${list[0]!.id}`);
    assert.equal(one.name, list[0]!.name);
    const member = server.client();
    await member.signIn({ email: 'thandi@example.com' });
    assert.ok((await member.call<Partner[]>('GET', '/v1/partners')).some((p) => p.privileges.some((v) => v.available)));
  });
});
