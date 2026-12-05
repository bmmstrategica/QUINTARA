/** The Photography section: photographs for experiences, partners and services, and a library kept for later. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { startServer } from './harness.ts';

const jpeg = (r: number) => sharp({ create: { width: 900, height: 600, channels: 3, background: { r, g: 120, b: 90 } } }).jpeg().toBuffer();

test('photography: staff add, order, describe, hide, move and remove photographs; the apps show them with what they illustrate', async () => {
  const s = await startServer();
  try {
    const cookieFor = async (email: string) => (await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email } })).cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const content = await s.staff('content@example.com');   // Content Manager: content and providers, not experiences.manage
    const desk = await s.staff('desk@example.com');         // Concierge Manager: experiences and providers, not content
    const upload = async (cookie: string, r: number) => {
      const response = await s.app.inject({ method: 'POST', url: '/admin/v1/photos', headers: { cookie, 'content-type': 'image/jpeg' }, payload: await jpeg(r) });
      assert.equal(response.statusCode, 200, response.body);
      return response.json() as { id: string; path: string };
    };
    const contentCookie = await cookieFor('content@example.com');

    // A member and a visitor, and the experience they can both see (open to guests).
    const member = s.client();
    await member.signIn({ email: 'thandi@example.com' });
    const visitor = s.client();
    const open = (await visitor.listExperiences())[0]!;
    assert.deepEqual(open.photos, []);

    // Photographs for the experience: added in order, the first is the cover.
    const a = await upload(contentCookie, 10), b = await upload(contentCookie, 200);
    const first = await content('POST', '/admin/v1/photographs', { area: 'experience', subjectId: open.id, imageId: a.id, altText: 'Guests at a long table under the vines', caption: 'Harvest supper', credit: 'Suné Photography' });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const second = await content('POST', '/admin/v1/photographs', { area: 'experience', subjectId: open.id, imageId: b.id });
    assert.equal(second.status, 200);
    let shown = (await visitor.getExperience(open.id)).photos!;
    assert.deepEqual(shown.map((p) => p.id), [first.body.id, second.body.id]);
    assert.equal(shown[0]!.src, a.path);
    assert.equal(shown[0]!.alt, 'Guests at a long table under the vines');
    assert.equal(shown[0]!.credit, 'Suné Photography');
    assert.deepEqual((await member.listExperiences()).find((e) => e.id === open.id)!.photos!.map((p) => p.id), [first.body.id, second.body.id]);

    // Reordered: the second becomes the cover. Hidden: no longer shown, still listed for staff.
    assert.equal((await content('PATCH', `/admin/v1/photographs/${second.body.id}`, { position: 0 })).status, 204);
    assert.equal((await content('PATCH', `/admin/v1/photographs/${first.body.id}`, { position: 5 })).status, 204);
    assert.deepEqual((await visitor.getExperience(open.id)).photos!.map((p) => p.id), [second.body.id, first.body.id]);
    assert.equal((await content('PATCH', `/admin/v1/photographs/${first.body.id}`, { isActive: false })).status, 204);
    assert.deepEqual((await visitor.getExperience(open.id)).photos!.map((p) => p.id), [second.body.id]);
    const listed = (await content('GET', `/admin/v1/photographs?area=experience&subjectId=${open.id}`)).body as any[];
    assert.deepEqual(listed.map((p) => [p.id, p.isActive, p.subjectName]), [[second.body.id, true, open.title], [first.body.id, false, open.title]]);
    assert.equal(listed[0].width, 900);

    // Checks: an area needs its item, the library takes none, the item and the photograph must exist, text has limits.
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'experience', imageId: a.id })).status, 422);
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'library', subjectId: open.id, imageId: a.id })).status, 422);
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'partner', subjectId: open.id, imageId: a.id })).status, 422);   // an experience id is not a partner
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'experience', subjectId: open.id, imageId: '00000000-0000-4000-8000-000000000000' })).status, 422);
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'experience', subjectId: open.id, imageId: a.id, caption: 'x'.repeat(161) })).status, 422);
    assert.equal((await content('PATCH', '/admin/v1/photographs/not-an-id', { caption: 'x' })).status, 404);

    // The library: kept for later, shown nowhere, then moved onto a service.
    const c = await upload(contentCookie, 40);
    const kept = await content('POST', '/admin/v1/photographs', { area: 'library', imageId: c.id, caption: 'Table setting' });
    assert.equal(kept.status, 200);
    const service = (await visitor.listLifestyleServices())[0]!;
    assert.deepEqual(service.photos, []);
    assert.equal((await content('PATCH', `/admin/v1/photographs/${kept.body.id}`, { area: 'service', subjectId: service.id })).status, 204);
    assert.deepEqual((await visitor.getLifestyleService(service.id)).photos!.map((p) => p.caption), ['Table setting']);
    assert.equal((await content('PATCH', `/admin/v1/photographs/${kept.body.id}`, { area: 'library' })).status, 204);
    assert.deepEqual((await visitor.getLifestyleService(service.id)).photos, []);

    // Partners: members see them with the partner.
    const partner = (await member.listPartners())[0]!;
    const d = await upload(contentCookie, 70);
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'partner', subjectId: partner.id, imageId: d.id, altText: 'The terrace' })).status, 200);
    assert.deepEqual((await member.getPartner(partner.id)).photos!.map((p) => p.alt), ['The terrace']);

    // Roles: an Experiences Manager handles experience photographs and the library, not partners or services;
    // the concierge desk handles experience and partner photographs. Members and visitors nothing.
    const id = (await s.db.query<{ id: string }>(`INSERT INTO users (email, status) VALUES ('events@example.com', 'active') RETURNING id`))[0]!.id;
    await s.db.query(`INSERT INTO user_roles (user_id, role_key) VALUES ($1, 'experiences')`, [id]);
    await s.db.query(`INSERT INTO staff_accounts (user_id, full_name, title) VALUES ($1, 'Ayanda Events', 'Experiences')`, [id]);
    const events = await s.staff('events@example.com');
    const theirs = (await events('GET', '/admin/v1/photographs')).body as any[];
    assert.ok(theirs.length > 0 && theirs.every((p) => p.area === 'experience' || p.area === 'library'), JSON.stringify(theirs.map((p) => p.area)));
    assert.equal((await events('GET', '/admin/v1/photographs?area=partner')).status, 403);
    const subjects = (await events('GET', '/admin/v1/photographs/subjects')).body;
    assert.ok(subjects.experience.some((x: any) => x.id === open.id) && !subjects.partner && !subjects.service);
    const all = (await content('GET', '/admin/v1/photographs/subjects')).body;
    assert.ok(all.experience.length && all.partner.some((x: any) => x.id === partner.id) && all.service.some((x: any) => x.id === service.id));
    assert.equal((await events('PATCH', `/admin/v1/photographs/${kept.body.id}`, { area: 'partner', subjectId: partner.id })).status, 403);   // moving needs the right for both
    assert.equal((await events('PATCH', `/admin/v1/photographs/${first.body.id}`, { altText: 'A long table under the vines' })).status, 204);
    assert.equal((await desk('PATCH', `/admin/v1/photographs/${first.body.id}`, { caption: 'Harvest supper, Franschhoek' })).status, 204);
    const memberCookie = (await s.app.inject({ method: 'POST', url: '/v1/session', payload: { email: 'daniel@example.com' } })).cookies.map((x) => `${x.name}=${x.value}`).join('; ');
    assert.equal((await s.app.inject({ method: 'GET', url: '/admin/v1/photographs', headers: { cookie: memberCookie } })).statusCode, 401);
    assert.equal((await s.app.inject({ method: 'POST', url: '/admin/v1/photographs', headers: { cookie: memberCookie }, payload: { area: 'library', imageId: a.id } })).statusCode, 401);

    // A recropped copy replaces the photograph; the old file is deleted with nothing else using it.
    const recrop = await upload(contentCookie, 90);
    assert.equal((await content('PATCH', `/admin/v1/photographs/${second.body.id}`, { imageId: recrop.id })).status, 204);
    assert.equal((await s.app.inject({ method: 'GET', url: b.path })).statusCode, 404);
    assert.equal((await visitor.getExperience(open.id)).photos![0]!.src, recrop.path);

    // Removing: the file goes too, unless it is still used elsewhere (here, on the home page).
    assert.equal((await content('POST', '/admin/v1/home-slides', { kind: 'image', imageId: c.id })).status, 200);
    assert.equal((await content('DELETE', `/admin/v1/photographs/${kept.body.id}`)).status, 204);
    assert.equal((await s.app.inject({ method: 'GET', url: c.path })).statusCode, 200);
    assert.equal((await content('DELETE', `/admin/v1/photographs/${second.body.id}`)).status, 204);
    assert.equal((await s.app.inject({ method: 'GET', url: recrop.path })).statusCode, 404);
    assert.equal((await content('DELETE', `/admin/v1/photographs/${second.body.id}`)).status, 404);

    // Every change is in the audit log.
    const actions = (await s.db.query<{ action: string }>(`SELECT action FROM audit_logs WHERE entity_type = 'photograph'`)).map((r) => r.action);
    for (const action of ['photograph.added', 'photograph.updated', 'photograph.removed']) assert.ok(actions.includes(action), action);
  } finally { await s.close(); }
});

test('photography: a hidden experience keeps its photographs from people who cannot see it', async () => {
  const s = await startServer();
  try {
    const hidden = (await s.db.query<{ id: string }>('SELECT id FROM experiences WHERE is_hidden LIMIT 1'))[0];
    assert.ok(hidden, 'the seed has a hidden experience');
    const content = await s.staff('content@example.com');
    const cookie = (await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email: 'content@example.com' } })).cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const photo = (await s.app.inject({ method: 'POST', url: '/admin/v1/photos', headers: { cookie, 'content-type': 'image/jpeg' }, payload: await jpeg(30) })).json() as { id: string };
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'experience', subjectId: hidden.id, imageId: photo.id })).status, 200);
    const visitor = s.client();
    assert.ok(!(await visitor.listExperiences()).some((e) => e.id === hidden.id));
    assert.ok(!JSON.stringify(await visitor.listExperiences()).includes(photo.id));
  } finally { await s.close(); }
});

test('house photographs: content staff replace a photograph the apps come with, per city; restoring brings the original back', async () => {
  const s = await startServer();
  try {
    const cookieFor = async (email: string) => (await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email } })).cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const content = await s.staff('content@example.com');   // Content Manager
    const desk = await s.staff('desk@example.com');         // Concierge Manager: no content.manage
    const cookie = await cookieFor('content@example.com');
    const upload = async (r: number) => (await s.app.inject({ method: 'POST', url: '/admin/v1/photos', headers: { cookie, 'content-type': 'image/jpeg' }, payload: await jpeg(r) })).json() as { id: string; path: string };
    const visitor = s.client();
    assert.deepEqual(await visitor.getHousePhotos(), {});

    const a = await upload(30);
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'house', imageId: a.id })).status, 422, 'the scene is required');
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'house', scene: 'not-a-scene', imageId: a.id })).status, 422);
    assert.equal((await content('POST', '/admin/v1/photographs', { area: 'library', scene: 'lounge', imageId: a.id })).status, 422, 'only house photographs take a scene');
    assert.equal((await desk('POST', '/admin/v1/photographs', { area: 'house', scene: 'lounge', imageId: a.id })).status, 403);
    const added = await content('POST', '/admin/v1/photographs', { area: 'house', scene: 'lounge', imageId: a.id, altText: 'The members’ lounge at dusk' });
    assert.equal(added.status, 200, JSON.stringify(added.body));
    let house = await visitor.getHousePhotos();
    assert.deepEqual(Object.keys(house), ['lounge']);
    assert.deepEqual([house.lounge!.src, house.lounge!.alt], [a.path, 'The members’ lounge at dusk']);

    // Adding another for the same scene replaces it in place (one per scene), and the old file goes.
    const b = await upload(220);
    const again = await content('POST', '/admin/v1/photographs', { area: 'house', scene: 'lounge', imageId: b.id });
    assert.equal(again.body.id, added.body.id);
    assert.equal((await visitor.getHousePhotos()).lounge!.src, b.path);
    assert.equal((await s.db.query('SELECT 1 FROM media WHERE id = $1', [a.id])).length, 0);

    // Listed for staff with its scene; it cannot be moved onto an item.
    const listed = (await content('GET', '/admin/v1/photographs?area=house')).body as any[];
    assert.deepEqual(listed.map((p) => [p.scene, p.area]), [['lounge', 'house']]);
    assert.equal((await content('PATCH', `/admin/v1/photographs/${added.body.id}`, { area: 'library' })).status, 422);

    // Hidden: the original shows again. Removed ("Restore the original"): gone for good.
    assert.equal((await content('PATCH', `/admin/v1/photographs/${added.body.id}`, { isActive: false })).status, 204);
    assert.deepEqual(await visitor.getHousePhotos(), {});
    assert.equal((await content('PATCH', `/admin/v1/photographs/${added.body.id}`, { isActive: true })).status, 204);
    assert.equal((await content('DELETE', `/admin/v1/photographs/${added.body.id}`)).status, 204);
    house = await visitor.getHousePhotos();
    assert.deepEqual(house, {});
  } finally { await s.close(); }
});

test('photography: staff set the point a photograph is held on; replaced and unused pictures are deleted to free space', async () => {
  const s = await startServer();
  try {
    const content = await s.staff('content@example.com');
    const cookie = (await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email: 'content@example.com' } })).cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const upload = async (r: number) => (await s.app.inject({ method: 'POST', url: '/admin/v1/photos', headers: { cookie, 'content-type': 'image/jpeg' }, payload: await jpeg(r) })).json() as { id: string; path: string };
    const visitor = s.client();
    const open = (await visitor.listExperiences())[0]!;
    const a = await upload(30);
    const added = await content('POST', '/admin/v1/photographs', { area: 'experience', subjectId: open.id, imageId: a.id });
    // Centred to begin with; then held on the point staff chose, for the apps and for the console.
    assert.deepEqual(((await visitor.getExperience(open.id)).photos![0]! as any).focusX, 50);
    assert.equal((await content('PATCH', `/admin/v1/photographs/${added.body.id}`, { focusX: 20, focusY: 85 })).status, 204);
    const shown = (await visitor.getExperience(open.id)).photos![0]!;
    assert.deepEqual([shown.focusX, shown.focusY], [20, 85]);
    assert.deepEqual(((await content('GET', `/admin/v1/photographs?area=experience&subjectId=${open.id}`)).body as any[]).map((p) => [p.focusX, p.focusY]), [[20, 85]]);
    assert.equal((await content('PATCH', `/admin/v1/photographs/${added.body.id}`, { focusX: 101 })).status, 422);
    assert.equal((await content('PATCH', `/admin/v1/photographs/${added.body.id}`, { focusY: -1 })).status, 422);

    // A home page slide whose photograph is replaced, then removed: each picture it no longer uses is deleted at once.
    const one = await upload(60), two = await upload(90);
    const slide = await content('POST', '/admin/v1/home-slides', { kind: 'image', imageId: one.id });
    assert.equal(slide.status, 200);
    assert.equal((await content('PATCH', `/admin/v1/home-slides/${slide.body.id}`, { imageId: two.id })).status, 204);
    assert.equal((await s.app.inject({ method: 'GET', url: one.path })).statusCode, 404);
    assert.equal((await content('DELETE', `/admin/v1/home-slides/${slide.body.id}`)).status, 204);
    assert.equal((await s.app.inject({ method: 'GET', url: two.path })).statusCode, 404);

    // Uploaded and never used: kept for an hour to be attached, then swept away. Pictures in use are never touched.
    const { sweepUnusedMedia } = await import('../src/media.ts');
    const stray = await upload(120);
    assert.equal(await sweepUnusedMedia(s.db), 0);
    await s.db.query(`UPDATE media SET created_at = now() - interval '2 hours' WHERE id = ANY($1::uuid[])`, [[stray.id, a.id]]);
    assert.equal(await sweepUnusedMedia(s.db), 1);
    assert.equal((await s.app.inject({ method: 'GET', url: stray.path })).statusCode, 404);
    assert.equal((await s.app.inject({ method: 'GET', url: a.path })).statusCode, 200);
  } finally { await s.close(); }
});
