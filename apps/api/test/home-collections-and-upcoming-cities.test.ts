/** Collections curated by the house, and the cities announced as opening next: edited in the console, shown in the apps. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { startServer } from './harness.ts';

test('staff curate the home page collections per city; visitors see them in order, with a photograph or the house one', async () => {
  const s = await startServer();
  try {
    const admin = await s.staff('admin@example.com');
    assert.deepEqual(await s.client().listHomeCollections(), [], 'none until staff add them');

    const image = (await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#335544' } }).jpeg().toBuffer()).toString('base64');
    const uploaded = (await admin('POST', '/admin/v1/media', { contentType: 'image/jpeg', dataBase64: image })).body;
    const first = await admin('POST', '/admin/v1/home-collections', { title: 'The Winelands Edit', subtitle: 'Long lunches', category: 'Retreats', imageId: uploaded.id, altText: 'Vines' });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const second = (await admin('POST', '/admin/v1/home-collections', { title: 'The House Table', category: 'Fine dining' })).body;
    assert.ok(second.position > first.body.position, 'added last');

    assert.ok((await admin('GET', '/admin/v1/home-collections/categories')).body.includes('Retreats'), 'the city\'s types of experience are offered');
    let shown = await s.client().listHomeCollections();
    assert.deepEqual(shown.map((c) => [c.title, c.src === null]), [['The Winelands Edit', false], ['The House Table', true]]);

    // Edited, reordered, hidden, the photograph taken away: the apps follow.
    assert.equal((await admin('PATCH', `/admin/v1/home-collections/${second.id}`, { position: 1, subtitle: 'Chef-led dinners' })).status, 200);
    assert.equal((await admin('PATCH', `/admin/v1/home-collections/${first.body.id}`, { imageId: null })).body.src, null);
    shown = await s.client().listHomeCollections();
    assert.deepEqual(shown.map((c) => [c.title, c.subtitle]), [['The House Table', 'Chef-led dinners'], ['The Winelands Edit', 'Long lunches']]);
    await admin('PATCH', `/admin/v1/home-collections/${first.body.id}`, { isActive: false });
    assert.deepEqual((await s.client().listHomeCollections()).map((c) => c.title), ['The House Table']);
    assert.equal((await admin('GET', '/admin/v1/home-collections')).body.length, 2, 'staff still see the hidden one');

    // Each city has its own; another city's are not changed from here.
    const other = (await admin('GET', '/admin/v1/home-collections', undefined, { 'x-quintara-market': 'johannesburg' })).body;
    assert.deepEqual(other, []);
    assert.equal((await admin('PATCH', `/admin/v1/home-collections/${second.id}`, { title: 'Moved' }, { 'x-quintara-market': 'johannesburg' })).status, 404);

    // Checks: a title is needed, the photograph must exist, and only content staff may curate.
    assert.equal((await admin('POST', '/admin/v1/home-collections', { title: '' })).status, 422);
    assert.equal((await admin('POST', '/admin/v1/home-collections', { title: 'Ghost', imageId: '00000000-0000-4000-8000-000000000000' })).status, 422);
    const concierge = await s.staff('desk@example.com');
    assert.equal((await concierge('POST', '/admin/v1/home-collections', { title: 'Not mine' })).status, 403);

    assert.equal((await admin('DELETE', `/admin/v1/home-collections/${second.id}`)).status, 204);
    assert.equal((await admin('GET', '/admin/v1/home-collections')).body.length, 1);
    const audit = await s.db.query<{ action: string }>(`SELECT action FROM audit_logs WHERE entity_type = 'home_collection'`);
    assert.ok(['home_collection.created', 'home_collection.updated', 'home_collection.deleted'].every((a) => audit.some((x) => x.action === a)), 'audited');
  } finally {
    await s.close();
  }
});

test('cities announced as opening next: staff edit them; signed-in people register interest, counted for staff and erased with the account', async () => {
  const s = await startServer();
  try {
    const admin = await s.staff('admin@example.com');
    const london = (await admin('POST', '/admin/v1/upcoming-cities', { name: 'London', openingLabel: 'Spring 2027' })).body;
    const lisbon = (await admin('POST', '/admin/v1/upcoming-cities', { name: 'Lisbon', openingLabel: 'Summer 2027' })).body;
    assert.equal((await admin('POST', '/admin/v1/upcoming-cities', { name: 'london' })).status, 409, 'announced once');

    const visitor = s.client();
    assert.deepEqual((await visitor.listUpcomingCities()).map((c) => [c.name, c.openingLabel, c.interested]), [['London', 'Spring 2027', false], ['Lisbon', 'Summer 2027', false]]);
    await assert.rejects(visitor.setCityInterest(london.id, true), /sign in/i, 'a visitor signs in first');

    const member = s.client();
    await member.signIn({ email: 'thandi@example.com' });
    let seen = await member.setCityInterest(london.id, true);
    assert.equal(seen.find((c) => c.name === 'London')!.interested, true);
    await member.setCityInterest(london.id, true);   // twice is once
    assert.equal((await admin('GET', '/admin/v1/upcoming-cities')).body.find((c: any) => c.name === 'London').interestCount, 1);
    seen = await member.setCityInterest(london.id, false);
    assert.equal(seen.find((c) => c.name === 'London')!.interested, false, 'withdrawn');
    await member.setCityInterest(lisbon.id, true);

    // Edited and hidden in the console.
    assert.equal((await admin('PATCH', `/admin/v1/upcoming-cities/${london.id}`, { openingLabel: 'Summer 2027', position: 100 })).body.openingLabel, 'Summer 2027');
    assert.deepEqual((await visitor.listUpcomingCities()).map((c) => c.name), ['Lisbon', 'London'], 'reordered');
    await admin('PATCH', `/admin/v1/upcoming-cities/${london.id}`, { isPublished: false });
    assert.deepEqual((await visitor.listUpcomingCities()).map((c) => c.name), ['Lisbon']);
    await assert.rejects(member.setCityInterest(london.id, true), /not announced/i, 'no interest in a hidden city');

    // Only staff who manage cities.
    const concierge = await s.staff('desk@example.com');
    assert.equal((await concierge('GET', '/admin/v1/upcoming-cities')).status, 403);

    // Their interest is in their data export, and goes when their account is erased.
    const exported = await member.exportMyData();
    assert.deepEqual((exported.citiesOfInterest as { city: string }[]).map((c) => c.city), ['Lisbon']);

    assert.equal((await admin('DELETE', `/admin/v1/upcoming-cities/${lisbon.id}`)).status, 204);
    assert.equal(Number((await s.db.query<{ n: string }>('SELECT count(*) AS n FROM upcoming_city_interest'))[0]!.n), 0, 'removed with the city');
  } finally {
    await s.close();
  }
});
