/** The one-time import of the redesign's experiences, partners and services: complete, editable, and safe to repeat. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { addDefaultPlans } from '../src/application-form.ts';
import { createMemoryDb } from '../src/db.ts';
import type { Db } from '../src/db.ts';
import { importContent } from '../src/import-content-cli.ts';
import { migrate } from '../src/migrate.ts';
import { startServer } from './harness.ts';

/** As production is: migrated, and first-run done (Cape Town and one administrator), with one experience of its own. */
async function productionLike(): Promise<Db> {
  const db = createMemoryDb();
  await migrate(db);
  await db.tx(async (tx) => {
    const one = async (sql: string, params: unknown[] = []) => (await tx.query<{ id: string }>(sql, params))[0]!.id;
    await tx.query(`INSERT INTO currencies (code, name) VALUES ('ZAR', 'South African rand') ON CONFLICT DO NOTHING`);
    await tx.query(`INSERT INTO countries (code, name) VALUES ('ZA', 'South Africa') ON CONFLICT DO NOTHING`);
    const city = await one(`INSERT INTO cities (country_code, name, timezone) VALUES ('ZA', 'Cape Town', 'Africa/Johannesburg') RETURNING id`);
    const market = await one(`INSERT INTO markets (city_id, slug, name, currency_code, is_active, opened_at) VALUES ($1, 'cape-town', 'Cape Town', 'ZAR', true, now()) RETURNING id`, [city]);
    await addDefaultPlans(tx, market, 'ZAR');
    const admin = await one(`INSERT INTO users (email, status) VALUES ('admin@example.com', 'active') RETURNING id`);
    await tx.query(`INSERT INTO user_roles (user_id, role_key) VALUES ($1, 'admin')`, [admin]);
    await tx.query(`INSERT INTO staff_accounts (user_id, full_name, title) VALUES ($1, 'Admin', 'Administrator')`, [admin]);
    await tx.query(`INSERT INTO experiences (market_id, title, category, starts_at, timezone, capacity, currency_code, admission, status) VALUES ($1, 'Costa Convivio', 'Retreats', '2027-03-01T08:00:00Z', 'Africa/Johannesburg', 40, 'ZAR', 'open', 'published')`, [market]);
  });
  return db;
}

const photo = async (art: string) => ({ bytes: await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: art.length * 9, g: 90, b: 70 } } }).jpeg().toBuffer(), type: 'image/jpeg', from: 'test' });

test('the import adds every experience, partner and service with its photograph, leaves the rest alone, and runs again harmlessly', async () => {
  const db = await productionLike();
  const s = await startServer({}, { db, prepared: true });
  try {
    const dry = await importContent(s.db, { dry: true, photo });
    const counts = async () => (await s.db.query<{ n: string }>(`SELECT (SELECT count(*) FROM experiences) + (SELECT count(*) FROM partners) + (SELECT count(*) FROM lifestyle_services) + (SELECT count(*) FROM photographs) + (SELECT count(*) FROM markets) AS n`))[0]!.n;
    const empty = await counts();
    await importContent(s.db, { dry: true, photo });
    assert.equal(await counts(), empty, 'a dry run writes nothing');
    assert.ok(dry.some((l) => l.startsWith('would add the experience')));

    const before = await s.db.query<{ id: string; title: string; updated_at: string }>(`SELECT id, title, updated_at::text FROM experiences ORDER BY id`);
    const log = await importContent(s.db, { photo });
    assert.equal(log.filter((l) => l.startsWith('added the experience')).length, 14);
    assert.equal(log.filter((l) => l.startsWith('added the partner')).length, 8);
    assert.equal(log.filter((l) => l.startsWith('added the service')).length, 3);
    assert.equal(log.filter((l) => l.startsWith('added the collection')).length, 9);
    assert.deepEqual((await s.client().listUpcomingCities()).map((c) => `${c.name}, ${c.openingLabel}`), ['London, Spring 2027', 'Lisbon, Summer 2027', 'Dubai, Autumn 2027', 'Mauritius, 2028']);
    const curated = await s.client().listHomeCollections();
    assert.deepEqual(curated.map((c) => [c.title, c.category]), [['The Winelands Edit', 'Retreats'], ['Atlantic Evenings', 'Networking'], ['The House Table', 'Fine dining']], 'Cape Town\'s, in order');
    assert.ok(curated.every((c) => c.src?.startsWith('/v1/media/') && c.altText), 'each with its photograph');

    // Maison Quintara: nine pieces with photographs, member prices and options; the courier; made to order.
    const pieces = await s.db.query<any>(`SELECT title, price_minor, member_price_minor, members_only, options, stock, image_id, status FROM products ORDER BY title`);
    assert.equal(pieces.length, 9);
    assert.ok(pieces.every((p) => p.image_id && p.status === 'published' && p.stock === null));
    const weekender = pieces.find((p) => p.title === 'Hand-stitched weekender');
    assert.deepEqual([Number(weekender.price_minor), Number(weekender.member_price_minor), weekender.options], [1450000, 1300000, ['Tan', 'Black']]);
    assert.equal(pieces.find((p) => p.title.startsWith('Cederberg print')).members_only, true);
    const courier = (await s.db.query<any>(`SELECT name, fee_minor, free_over_minor FROM delivery_options`))[0];
    assert.deepEqual([courier.name, Number(courier.fee_minor), Number(courier.free_over_minor)], ['Courier', 15000, 500000]);

    // Quintara TV: five series with their pictures; episodes with running times, open or for members, films to come.
    const series = await s.db.query<any>(`SELECT s.title, s.image_id, count(e.id) AS episodes, bool_and(e.audience = 'members') AS members, bool_and(e.video_url IS NULL) AS no_film
      FROM tv_series s JOIN tv_episodes e ON e.series_id = s.id GROUP BY s.id ORDER BY s.title`);
    assert.deepEqual(series.map((x) => [x.title, Number(x.episodes), x.members, Boolean(x.image_id), x.no_film]), [
      ['Cederberg, Three Days', 1, false, true, true], ['Founder Stories', 2, true, true, true], ['The Penthouse Sessions', 1, true, true, true],
      ['The Quintara Table', 3, false, true, true], ['Three Cities', 3, false, true, true]]);

    // The members shown: in the directory, in their cities, with their business role, and no address to write to.
    const people = await s.db.query<any>(`SELECT p.full_name, p.city, p.show_in_directory, u.email, m.status, k.slug,
        ARRAY(SELECT role_key FROM user_roles r WHERE r.user_id = u.id ORDER BY role_key) AS roles
      FROM profiles p JOIN users u ON u.id = p.user_id JOIN members m ON m.user_id = u.id JOIN markets k ON k.id = m.home_market_id ORDER BY p.full_name`);
    assert.equal(people.length, 10);
    assert.ok(people.every((p) => p.show_in_directory && p.email === null && p.status === 'active'));
    assert.deepEqual(people.find((p) => p.full_name === 'Sipho Ndlovu') && [people.find((p) => p.full_name === 'Sipho Ndlovu').slug, people.find((p) => p.full_name === 'Sipho Ndlovu').roles], ['johannesburg', ['founder', 'member']]);
    assert.deepEqual(await s.db.query(`SELECT id, title, updated_at::text FROM experiences WHERE id = ANY($1) ORDER BY id`, [before.map((e) => e.id)]), before, 'existing experiences are untouched');

    // Cape Town as it was; the new cities prepared closed, for staff to open under Cities.
    const cities = await s.db.query<{ slug: string; is_active: boolean }>(`SELECT slug, is_active FROM markets ORDER BY position`);
    assert.deepEqual(cities.map((c) => [c.slug, c.is_active]), [['cape-town', true], ['johannesburg', false], ['durban', false]]);

    // An experience reads as it did in the redesign, and is real: its own seats, prices and admission.
    const dinner = (await s.db.query<any>(`SELECT * FROM experiences WHERE title = 'Epísimo Dípno'`))[0];
    assert.deepEqual([dinner.status, dinner.admission, Number(dinner.capacity), Number(dinner.seats_held), Number(dinner.price_minor), dinner.venue_name, dinner.area], ['published', 'members_only', 18, 0, 240000, 'A private dining room', 'De Waterkant']);
    assert.equal(new Date(dinner.starts_at).toISOString(), '2026-12-17T17:30:00.000Z', '19:30 in South Africa');
    assert.match(dinner.description, /^One beautifully appointed table[^]*\n\nThe programme\n19:30  Champagne in the courtyard[^]*\n\nIncluded\n· Seven-course menu/);

    // Every new item has exactly one photograph, with a description for people who cannot see it.
    const unphotographed = await s.db.query(`
      SELECT x.title FROM (SELECT id, title FROM experiences UNION ALL SELECT id, name FROM partners UNION ALL SELECT id, name FROM lifestyle_services) x
       WHERE NOT EXISTS (SELECT 1 FROM photographs p WHERE p.subject_id = x.id) AND x.title IN ('Epísimo Dípno', 'Kelp & Stone Spa', 'Suné Photography', 'Gallery Night, Parkwood')`);
    assert.deepEqual(unphotographed, []);
    assert.equal((await s.db.query<{ alt_text: string }>(`SELECT p.alt_text FROM photographs p JOIN partners x ON x.id = p.subject_id WHERE x.name = 'Kelp & Stone Spa'`))[0]!.alt_text, 'A still indoor pool opening onto a garden');

    // A partner comes with its member privilege; a service with packages priced on request.
    const privilege = (await s.db.query<any>(`SELECT v.title, v.status, v.uses_per_member FROM privileges v JOIN partners p ON p.id = v.partner_id WHERE p.name = 'Kelp & Stone Spa'`))[0];
    assert.deepEqual([privilege.title, privilege.status, Number(privilege.uses_per_member)], ['Complimentary thermal circuit with any treatment', 'published', 0]);
    const packages = await s.db.query<any>(`SELECT k.name, k.price_minor FROM service_packages k JOIN lifestyle_services v ON v.id = k.service_id WHERE v.name = 'Suné Photography' ORDER BY k.position`);
    assert.deepEqual(packages.map((k) => [k.name, k.price_minor]), [['Portraits', null], ['Events', null], ['Brand content', null]]);

    // Staff see and edit it in the console like anything else.
    const admin = await s.staff('admin@example.com');
    const listed = (await admin('GET', '/admin/v1/experiences')).body.find((e: any) => e.title === 'House Feast');
    assert.ok(listed, 'listed in the console');
    const edit = await admin('PATCH', `/admin/v1/experiences/${listed.id}`, { title: 'House Feast, Bantry Bay' });
    assert.ok(edit.status < 300, JSON.stringify(edit.body));
    assert.ok((await s.client().listExperiences()).some((e) => e.title === 'House Feast, Bantry Bay'), 'visitors see the edit');

    // Every imported experience, partner and service, in every city (closed Durban too), is in the console and editable.
    const kinds = [['experience', 'experiences', 'title', '/admin/v1/experiences'], ['partner', 'partners', 'name', '/admin/v1/partners'], ['service', 'lifestyle_services', 'name', '/admin/v1/services']] as const;
    for (const [kind, table, field, path] of kinds) {
      const rows = await s.db.query<{ id: string; label: string; slug: string }>(`SELECT x.id, x.${field} AS label, m.slug FROM ${table} x JOIN markets m ON m.id = x.market_id
        WHERE x.id IN (SELECT entity_id FROM audit_logs WHERE action = 'content.imported' AND entity_type = $1)`, [kind]);
      assert.ok(rows.length > 0, kind);
      for (const row of rows) {
        const city = { 'x-quintara-market': row.slug };
        const list = (await admin('GET', path, undefined, city)).body as any[];
        assert.ok(list.some((x) => x.id === row.id), `${kind} "${row.label}" is listed in the console for ${row.slug}`);
        const changed = await admin('PATCH', `${path}/${row.id}`, { summary: `Edited: ${row.label}`.slice(0, 200) }, city);
        assert.ok(changed.status < 300, `${kind} "${row.label}" (${row.slug}) can be edited: ${JSON.stringify(changed.body)}`);
      }
    }

    // Running again adds nothing, and does not bring back what staff renamed.
    const again = await importContent(s.db, { photo });
    assert.equal(again.filter((l) => l.startsWith('added')).length, 0);
    assert.equal(again.filter((l) => l.startsWith('kept')).length, 63);
    assert.equal(Number((await s.db.query<{ n: string }>(`SELECT count(*) AS n FROM experiences WHERE title LIKE 'House Feast%'`))[0]!.n), 1);

  } finally {
    await s.close();
  }
});

test('a run stopped between adding an experience and its photograph is finished by the next run, once', async () => {
  const db = await productionLike();
  try {
    const failing = async (art: string) => { if (art === 'golf') throw new Error('download failed'); return photo(art); };
    await assert.rejects(importContent(db, { photo: failing }), /download failed/);
    const golf = (await db.query<{ id: string }>(`SELECT id FROM experiences WHERE title = 'Quintara Golf Invitational'`))[0]!;
    assert.equal(Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM photographs WHERE subject_id = $1', [golf.id]))[0]!.n), 0);
    const lines: string[] = [];
    await importContent(db, { photo, onLine: (line) => lines.push(line) });
    assert.ok(lines.some((l) => l.startsWith('kept the existing experience "Quintara Golf Invitational", photograph added')), lines.join('\n'));
    assert.equal(Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM photographs WHERE subject_id = $1', [golf.id]))[0]!.n), 1);
    // The experience of the house's own (Costa Convivio, no photograph) is not given one.
    assert.equal(Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM photographs p JOIN experiences e ON e.id = p.subject_id WHERE e.title = 'Costa Convivio'`))[0]!.n), 0);
    const third = await importContent(db, { photo });
    assert.ok(!third.some((l) => l.includes('photograph added')));
    assert.equal(third.filter((l) => l.startsWith('added')).length, 0);
  } finally {
    await db.close();
  }
});

test('a TV series or episode keeps the picture given when it is created; an unknown picture is refused plainly', async () => {
  const s = await startServer();
  try {
    const admin = await s.staff('admin@example.com');
    const image = (await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#223344' } }).jpeg().toBuffer()).toString('base64');
    const picture = (await admin('POST', '/admin/v1/media', { contentType: 'image/jpeg', dataBase64: image })).body;
    const series = await admin('POST', '/admin/v1/tv/series', { title: 'Pictured series', status: 'published', imageId: picture.id });
    assert.ok(series.status < 300, JSON.stringify(series.body));
    const episode = await admin('POST', `/admin/v1/tv/series/${series.body.id}/episodes`, { title: 'Pictured episode', durationSeconds: 600, audience: 'public', status: 'published', imageId: picture.id });
    assert.ok(episode.status < 300, JSON.stringify(episode.body));
    const listed = (await s.client().listTvSeries()).find((x) => x.title === 'Pictured series')!;
    assert.equal(listed.imagePath, `/v1/media/${picture.id}`);
    assert.equal(listed.episodes[0]!.imagePath, `/v1/media/${picture.id}`);
    const ghost = '00000000-0000-4000-8000-000000000000';
    assert.equal((await admin('POST', '/admin/v1/tv/series', { title: 'Ghost series', imageId: ghost })).status, 422);
    assert.equal((await admin('PATCH', `/admin/v1/tv/series/${series.body.id}`, { imageId: ghost })).status, 422);
  } finally {
    await s.close();
  }
});
