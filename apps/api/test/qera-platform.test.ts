/**
 * The QÉRA platform: the Cape Town Intelligence Engine (verified, sourced, fresh), emergencies first, the Life Manager
 * with Journey and Landing, Resolve from request to completion, Command with honest statuses, feature flags, the
 * Visitor Pass held back until approved, impact analytics and privacy.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ApiError } from '@quintara/api-client';
import { EMERGENCY_REPLY } from '@quintara/domain';
import type { CityEntity, CityToday, LifeItem, LifeOverview, QeraCommand, QeraImpact, ResolveCase } from '@quintara/domain';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';
import { runCitySources } from '../src/city.ts';
import { runLifeReminders } from '../src/platform.ts';

const MEMBER = { email: 'thandi@example.com' };
const fails = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;
let server: TestServer;
let admin: Awaited<ReturnType<TestServer['staff']>>;
before(async () => { server = await startServer({ qeraLimit: 1000 }); admin = await server.staff('admin@example.com'); });
after(async () => { await server.close(); });

const fakeFetch = (routes: Record<string, () => Response>) => (async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input);
  const key = Object.keys(routes).find((k) => url.includes(k));
  return key ? routes[key]!() : new Response('not found', { status: 404 });
}) as typeof fetch;

describe('the Cape Town Intelligence Engine', () => {
  test('safety is open to everyone, signed in or not', async () => {
    const visitor = server.client();
    const s = await visitor.call<{ numbers: { number: string }[] }>('GET', '/v1/city/safety');
    assert.ok(s.numbers.some((n) => n.number === '112'));
    assert.ok(s.numbers.some((n) => n.number === '10111'));
  });

  test('staff records carry source and verification; only verified records reach the public', async () => {
    const verified = await admin('POST', '/admin/v1/city', { domain: 'city_services', kind: 'provider', category: 'plumber', name: 'Atlantic Plumbing', summary: 'Geysers, leaks and burst pipes, 24 hours.', area: 'Sea Point', phone: '021 000 0000', verify: true });
    assert.equal(verified.status, 200, JSON.stringify(verified.body));
    assert.equal(verified.body.freshness, 'current');
    assert.equal(verified.body.source.key, 'staff');
    const draft = await admin('POST', '/admin/v1/city', { domain: 'business', kind: 'workspace', category: 'coworking', name: 'Unchecked Hub', summary: 'Not yet visited.', attributes: { wifiMbps: 200 } });
    assert.equal(draft.body.freshness, 'unverified');
    const visitor = server.client();
    const all = await visitor.call<CityEntity[]>('GET', '/v1/city?q=plumbing');
    assert.ok(all.some((e) => e.name === 'Atlantic Plumbing'));
    assert.ok(!(await visitor.call<CityEntity[]>('GET', '/v1/city?kind=workspace')).some((e) => e.name === 'Unchecked Hub'), 'unverified stays with staff');
    await assert.rejects(visitor.call('GET', `/v1/city/${draft.body.id}`), fails('not_found'));
    // Verified, it appears, and Work Anywhere filters by measured speed.
    assert.equal((await admin('POST', `/admin/v1/city/${draft.body.id}/verification`, { verification: 'verified' })).body.freshness, 'current');
    assert.ok((await visitor.call<CityEntity[]>('GET', '/v1/city?kind=workspace&minMbps=100')).some((e) => e.name === 'Unchecked Hub'));
    assert.ok(!(await visitor.call<CityEntity[]>('GET', '/v1/city?kind=workspace&minMbps=500')).some((e) => e.name === 'Unchecked Hub'));
    // The knowledge graph: the workspace is near the plumber's area record.
    assert.equal((await admin('POST', '/admin/v1/city-relations', { fromId: draft.body.id, toId: verified.body.id, kind: 'near' })).status, 204);
    assert.equal((await visitor.call<CityEntity>('GET', `/v1/city/${draft.body.id}`)).related?.[0]?.name, 'Atlantic Plumbing');
  });

  test('connectors: Open-Meteo weather with outdoor suitability, a notices feed, and honest status for what is not configured', async () => {
    const fetcher = fakeFetch({
      'api.open-meteo.com': () => Response.json({ current: { temperature_2m: 24.4, wind_speed_10m: 48, wind_gusts_10m: 70, precipitation: 0, weather_code: 1 }, daily: { temperature_2m_max: [27], temperature_2m_min: [17], precipitation_probability_max: [5], wind_gusts_10m_max: [75] } }),
      'feeds.example.gov': () => new Response(`<rss><channel><item><title>Burst water main: Sea Point</title><description>Water supply interrupted on Main Road until 18:00.</description><guid>n-1</guid><pubDate>${new Date().toUTCString()}</pubDate><link>https://feeds.example.gov/n-1</link></item></channel></rss>`),
    });
    assert.equal((await admin('PATCH', '/admin/v1/city-sources/city-of-cape-town', { url: 'https://feeds.example.gov/notices.xml', status: 'active' })).status, 200);
    const out = await runCitySources(server.db, fetcher, {});
    assert.ok(out.find((r) => r.key === 'open-meteo')?.ok, JSON.stringify(out));
    assert.ok(out.find((r) => r.key === 'city-of-cape-town')?.ok, JSON.stringify(out));
    const visitor = server.client();
    const today = await visitor.call<CityToday>('GET', '/v1/city/today?area=Sea%20Point');
    assert.ok(today.weather, 'weather is there');
    assert.equal(today.weather!.outdoors.beach, 'poor', 'a 75 km/h gust is no beach day');
    assert.equal(today.weather!.outdoors.cableway, 'likely_closed');
    assert.match(today.weather!.source, /Open-Meteo/);
    const notice = today.notices.find((n) => n.name.startsWith('Burst water main'));
    assert.ok(notice, 'the notice arrived');
    assert.equal(notice!.category, 'water');
    assert.equal(notice!.source.name, 'City of Cape Town (notices feed)');
    const sources = (await admin('GET', '/admin/v1/city-sources')).body as { key: string; status: string }[];
    assert.equal(sources.find((s) => s.key === 'eskomsepush')?.status, 'not_configured', 'no token, so not live');
    assert.equal(sources.find((s) => s.key === 'acsa')?.status, 'pending_agreement');
  });
});

describe('weather fallback', () => {
  test('when Open-Meteo refuses, MET Norway supplies the weather, attributed to it', async () => {
    const own = await startServer();
    const fetcher = fakeFetch({
      'api.open-meteo.com': () => new Response('Too many requests', { status: 429 }),
      'api.met.no': () => Response.json({ properties: { timeseries: [
        { time: new Date().toISOString(), data: { instant: { details: { air_temperature: 22.1, wind_speed: 4 } }, next_1_hours: { summary: { symbol_code: 'clearsky_day' }, details: { precipitation_amount: 0 } } } },
        { time: new Date().toISOString(), data: { instant: { details: { air_temperature: 25, wind_speed: 6 } } } },
      ] } }),
    });
    const out = await runCitySources(own.db, fetcher, {}, 'open-meteo');
    assert.ok(out[0]?.ok, JSON.stringify(out));
    const today = await own.client().call<CityToday>('GET', '/v1/city/today');
    assert.match(today.weather!.source, /MET Norway/);
    assert.equal(today.weather!.windKmh, 14);
    assert.match(today.weather!.summary, /^Clearsky, 22°C \(high 25°C\)/);
    await own.close();
  });
});

describe('QÉRA in conversation', () => {
  test('an emergency is answered with the numbers at once, for anyone', async () => {
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Emma Visitor', email: 'emma.visitor@example.com' });
    const reply = (await guest.sendQeraMessage('Help, someone is breaking in to our villa')).messages.at(-1)!.text;
    assert.equal(reply, EMERGENCY_REPLY);
  });

  test('the city, with its source: weather and verified providers', async () => {
    const api = server.client();
    await api.signIn(MEMBER);
    const weather = (await api.sendQeraMessage('Is it windy today? Thinking of the beach')).messages.at(-1)!.text;
    assert.match(weather, /Beach: poor/);
    assert.match(weather, /Open-Meteo/);
    const plumber = (await api.sendQeraMessage('I need a plumber in Sea Point')).messages.at(-1)!.text;
    assert.match(plumber, /Atlantic Plumbing/);
    assert.match(plumber, /Verified/);
  });
});

describe('personas and the Life Manager', () => {
  test('a recurring responsibility renews itself when done; reminders go once', async () => {
    const api = server.client();
    await api.signIn(MEMBER);
    assert.equal((await api.call<{ persona: string }>('PUT', '/v1/qera/persona', { persona: 'resident', homeArea: 'Sea Point' })).persona, 'resident');
    const due = new Date(Date.now() + 3_600_000).toISOString();
    const item = await api.call<LifeItem>('POST', '/v1/qera/life', { kind: 'household', title: 'Pool service', recur: 'fortnightly', dueAt: due, remindDays: 1 });
    assert.equal(item.when, 'today');
    assert.ok((await runLifeReminders(server.db)) >= 1);
    assert.equal(await runLifeReminders(server.db), 0, 'once per due date');
    await api.call('PATCH', `/v1/qera/life/${item.id}`, { status: 'done' });
    const life = await api.call<LifeOverview>('GET', '/v1/qera/life');
    const next = [...life.week, ...life.later].find((i) => i.title === 'Pool service' && i.status === 'open');
    assert.ok(next, 'the next one is there');
    assert.ok(new Date(next!.dueAt!).getTime() > Date.now() + 13 * 86_400_000);
  });

  test('a visitor starts QÉRA Journey; a nomad starts QÉRA Landing', async () => {
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Lukas Nomad', email: 'lukas.nomad@example.com' });
    const arrival = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10), departure = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const journey = await guest.call<LifeItem[]>('POST', '/v1/qera/journey', { arrival, departure });
    assert.equal(journey.length, 12);
    const landing = await guest.call<LifeItem[]>('POST', '/v1/qera/landing', {});
    assert.equal(landing.length, 12);
    assert.equal((await guest.call<LifeItem[]>('POST', '/v1/qera/landing', {})).length, 12, 'starting twice does not duplicate');
  });
});

describe('QÉRA Resolve and Command', () => {
  test('a repair goes from request to completion, and nothing is assumed', async () => {
    const api = server.client();
    await api.signIn(MEMBER);
    const urgent = await api.call<{ emergency: boolean }>('POST', '/v1/qera/resolve', { scenario: 'other', title: 'My house is on fire' });
    assert.equal(urgent.emergency, true, 'emergencies go to the emergency services');
    const opened = await api.call<{ emergency: boolean; case: ResolveCase }>('POST', '/v1/qera/resolve', { scenario: 'urgent_repair', title: 'Burst geyser in the roof', area: 'Sea Point', urgency: 'urgent' });
    assert.equal(opened.case.status, 'finding_providers');
    assert.equal(opened.case.matches[0]?.name, 'Atlantic Plumbing');
    const id = opened.case.id;
    const provider = opened.case.matches[0]!.id;
    // Staff cannot schedule before the member approves.
    assert.equal((await admin('POST', `/admin/v1/resolve/${id}`, { action: 'schedule', scheduledFor: new Date(Date.now() + 7_200_000).toISOString() })).status, 409);
    assert.equal((await admin('POST', `/admin/v1/resolve/${id}`, { action: 'quote', providerId: provider, amountMinor: 185000, available: 'Within two hours' })).status, 200);
    let c = await api.call<ResolveCase>('GET', `/v1/qera/resolve/${id}`);
    assert.equal(c.status, 'quotes_ready');
    assert.equal(c.quotes[0]!.verified, true);
    c = await api.call<ResolveCase>('POST', `/v1/qera/resolve/${id}`, { action: 'accept', quoteId: c.quotes[0]!.id });
    assert.equal(c.status, 'approved');
    assert.equal((await admin('POST', `/admin/v1/resolve/${id}`, { action: 'schedule', scheduledFor: new Date(Date.now() + 7_200_000).toISOString() })).body.status, 'scheduled');
    c = await api.call<ResolveCase>('POST', `/v1/qera/resolve/${id}`, { action: 'complete', rating: 5, minutesSaved: 90 });
    assert.equal(c.status, 'completed');
    assert.equal((await server.client().call<CityEntity>('GET', `/v1/city/${provider}`)).reliability?.completed, 1);
  });

  test('Command proposes, the member approves, and each step follows what really happens', async () => {
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Ana Guest', email: 'ana.guest@example.com' });
    await assert.rejects(guest.call('POST', '/v1/qera/commands', { instruction: 'Handle my weekend' }), fails('forbidden'));
    const api = server.client();
    await api.signIn(MEMBER);
    const cmd = await api.call<QeraCommand>('POST', '/v1/qera/commands', { instruction: 'My friends are arriving from London on Friday. Handle everything for their weekend in Cape Town.', partySize: 3 });
    assert.match(cmd.title, /London/);
    assert.ok(cmd.steps.every((s) => s.status === 'proposed'));
    assert.ok(cmd.steps.some((s) => s.kind === 'transfer'));
    const approved = await api.call<QeraCommand>('POST', `/v1/qera/commands/${cmd.id}`, { action: 'approve' });
    assert.equal(approved.status, 'in_progress');
    const transfer = approved.steps.find((s) => s.kind === 'transfer')!;
    assert.equal(transfer.status, 'pending', 'with the Lifestyle Curator, not confirmed');
    assert.equal(transfer.link?.type, 'case');
    assert.ok(!approved.steps.some((s) => s.status === 'confirmed' || s.status === 'completed'));
    await admin('POST', `/admin/v1/resolve/${transfer.link!.id}`, { action: 'status', status: 'completed', note: 'Driver met them at arrivals.' });
    const now = (await api.call<QeraCommand[]>('GET', '/v1/qera/commands')).find((x) => x.id === cmd.id)!;
    assert.equal(now.steps.find((s) => s.id === transfer.id)!.status, 'completed');
  });
});

describe('flags, Visitor Pass, impact and privacy', () => {
  test('a feature turned off is closed; turned on, it is back', async () => {
    const api = server.client();
    await api.signIn(MEMBER);
    assert.equal((await admin('PATCH', '/admin/v1/qera/features/resolve', { enabled: false })).status, 200);
    await assert.rejects(api.call('POST', '/v1/qera/resolve', { scenario: 'courier', title: 'Send documents to Stellenbosch' }), fails('forbidden'));
    await admin('PATCH', '/admin/v1/qera/features/resolve', { enabled: true });
    assert.equal((await api.call<{ emergency: boolean }>('POST', '/v1/qera/resolve', { scenario: 'courier', title: 'Send documents to Stellenbosch' })).emergency, false);
  });

  test('the Visitor Pass is not sold until approved with a price and released', async () => {
    assert.deepEqual(await server.client().call('GET', '/v1/qera/passes'), { available: false, products: [] });
    const { products } = (await admin('GET', '/admin/v1/qera/passes')).body as { products: { id: string; days: number; name: string; inclusions: string[] }[] };
    assert.deepEqual(products.map((p) => p.days), [1, 3, 7, 14, 30]);
    const week = products.find((p) => p.days === 7)!;
    assert.equal((await admin('PUT', `/admin/v1/qera/passes/${week.id}`, { name: week.name, priceMinor: null, inclusions: week.inclusions, status: 'approved' })).status, 422);
  });

  test('impact: completed responsibilities per active user, and no unauthorised transactions', async () => {
    const r = await admin('GET', '/admin/v1/qera/impact?days=30');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const i = r.body as QeraImpact;
    assert.ok(i.activeUsers >= 1);
    assert.ok(i.completed.cases >= 2);
    assert.ok(i.completed.lifeItems >= 1);
    assert.ok(i.completedPerActiveUser > 0);
    assert.equal(i.unauthorisedTransactions, 0);
    assert.ok(i.providers.verified >= 1);
    assert.ok(i.minutesSaved.reported >= 90);
    const member = server.client();
    await member.signIn(MEMBER);
    await assert.rejects(member.call('GET', '/v1/qera/life/impact'));
  });

  test('the export includes the Life Manager, Resolve and Command', async () => {
    const api = server.client();
    await api.signIn(MEMBER);
    const data = await api.call<Record<string, unknown[]>>('GET', '/v1/me/data-export');
    assert.ok((data.qeraLifeManager ?? []).length >= 1);
    assert.ok((data.qeraResolve ?? []).length >= 1);
    assert.ok((data.qeraCommand ?? []).length >= 1);
  });
});
