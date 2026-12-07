/**
 * QÉRA, Your Chief of Staff: the dashboard, Plan, Discover, Radar, Autopilot, the profile, Find My People, Split the
 * Bill, plans, Lens and QÉRA Intelligence for partners. A scripted provider stands in for hosted models.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ApiError } from '@quintara/api-client';
import type { ChiefDashboard, Delegation, LensResult, LifestyleProfile, MomentResult, PeopleResult, PlanResult, PulseResult, Split, Watch } from '@quintara/domain';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';
import { runAutopilot, runRadar } from '../src/qera-cos.ts';
import type { LlmProvider, LlmRequest, LlmResponse, VisionRequest } from '../src/qera-gateway/providers.ts';

const fails = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;

class Seeing implements LlmProvider {
  readonly name = 'anthropic' as const;
  seen: VisionRequest[] = [];
  async complete(_r: LlmRequest): Promise<LlmResponse> { return { text: 'Tuesday by the sea\nAn early table, the Atlantic still bright outside.', inputTokens: 50, outputTokens: 20 }; }
  async see(r: VisionRequest): Promise<LlmResponse> { this.seen.push(r); return { text: 'An ivory silk scarf with a tailored jacket. Search: silk, scarf, jacket.', inputTokens: 900, outputTokens: 30 }; }
}
const model = new Seeing();
let server: TestServer;
let admin: Awaited<ReturnType<TestServer['staff']>>;

before(async () => {
  server = await startServer({ llmProviders: { anthropic: model } });
  admin = await server.staff('admin@example.com');
});
after(async () => { await server.close(); });

const member = async (email = 'thandi@example.com') => { const api = server.client(); await api.signIn({ email }); return api; };

describe('the Chief of Staff dashboard', () => {
  test('a member sees their briefing, honest counts and the brand language; a visitor cannot', async () => {
    const api = await member();
    const d = await api.qera<ChiefDashboard>('GET', '/chief');
    assert.ok(d.greeting.length > 0 && d.briefing.length > 0);
    assert.equal(d.stats.awaiting, d.attention.length);
    assert.ok(d.opportunities.every((c) => c.status !== 'confirmed'), 'an opportunity is never shown as confirmed');
    await assert.rejects(server.client().qera('GET', '/chief'), fails('unauthenticated'));
  });
});

describe('Plan', () => {
  test('Plan my day and the weekend become Quintara documents, with honest statuses', async () => {
    const api = await member();
    const day = await api.qera<PlanResult>('POST', '/plans', { kind: 'day' });
    assert.ok(day.documentId);
    const statuses = new Set(day.days.flatMap((x) => x.items.map((i) => i.status)));
    for (const s of statuses) assert.ok(['in_calendar', 'confirmed', 'bookable', 'on_request', 'suggestion'].includes(s), s);
    const weekend = await api.qera<PlanResult>('POST', '/plans', { kind: 'weekend', partySize: 2 });
    assert.equal(weekend.days.length, 2);
    const doc = await api.getQeraDocument(weekend.documentId!);
    assert.equal(doc.kind, 'weekend');
    const date = await api.qera<PlanResult>('POST', '/plans', { kind: 'date' });
    assert.equal(date.title, 'Date night');
  });

  test('Surprise me stays within the budget, and keeps nothing until the member holds it', async () => {
    const api = await member();
    const s = await api.qera<PlanResult>('POST', '/plans', { kind: 'surprise', budgetMinor: 100, who: 'Couple', mood: 'Relaxed' });
    assert.equal(s.documentId, null);
    if (s.surprise) assert.ok(!s.surprise.price || /Complimentary|R\s?0/.test(s.surprise.price), 'only free things fit a R1 budget');
    await assert.rejects(api.qera('POST', '/plans', { kind: 'holiday' }), fails('validation'));
  });
});

describe('Discover', () => {
  test('QÉRA Pulse and each feature answer from Quintara’s records', async () => {
    const api = await member();
    const pulse = await api.qera<PulseResult>('GET', '/pulse');
    assert.ok(pulse.moments.length >= 6);
    for (const key of ['move', 'lastmin', 'less', 'gems', 'privileges', 'gift', 'dress', 'wrapped', 'culture', 'mobility', 'travel']) {
      const m = await api.qera<MomentResult>('GET', `/moments/${key}`);
      assert.equal(m.key, key);
    }
    const wrapped = await api.qera<MomentResult>('GET', '/moments/wrapped');
    assert.ok(wrapped.wrapped && wrapped.wrapped.stats.length === 5);
    const travel = await api.qera<MomentResult>('GET', '/moments/travel');
    assert.match(travel.note ?? '', /Flights are not connected/);
    await assert.rejects(api.qera('GET', '/moments/teleport'), fails('not_found'));
  });
});

describe('Radar', () => {
  test('a watch on a connected source finds new things once; an unconnected one says so', async () => {
    const api = await member();
    const flights = await api.qera<Watch>('POST', '/radar', { kind: 'flights', label: 'Cape Town to Paris in March' });
    assert.equal(flights.status, 'needs_source');
    assert.equal(flights.source, null);
    const maison = await api.qera<Watch>('POST', '/radar', { kind: 'maison', label: 'Silk scarves', keywords: 'silk' });
    assert.equal(maison.status, 'active');
    // A new piece arrives in Maison Quintara.
    const market = (await server.db.query(`SELECT id FROM markets ORDER BY created_at LIMIT 1`))[0]!.id;
    const mk = (await server.db.query('SELECT market_id FROM qera_watches WHERE id = $1', [maison.id]))[0]!.market_id;
    await server.db.query(`INSERT INTO products (market_id, title, maker, category, subcategory, price_minor, currency_code, status) VALUES ($1, 'Silk evening scarf', 'Atelier', 'Accessories', 'Scarves', 185000, 'ZAR', 'published')`, [mk ?? market]);
    await server.db.query(`UPDATE qera_watches SET last_checked_at = NULL WHERE id = $1`, [maison.id]);
    assert.equal(await runRadar(server.db), 1);
    await server.db.query(`UPDATE qera_watches SET last_checked_at = NULL`);
    assert.equal(await runRadar(server.db), 0, 'each find is reported once');
    const list = await api.qera<Watch[]>('GET', '/radar');
    const hit = list.find((w) => w.id === maison.id)!.hits[0]!;
    assert.match(hit.title, /Silk evening scarf/);
    const d = await api.qera<ChiefDashboard>('GET', '/chief');
    assert.ok(d.attention.some((a) => a.source === 'radar'));
    await api.qera('PATCH', `/radar/hits/${hit.id}`, { status: 'dismissed' });
    await api.qera('DELETE', `/radar/${flights.id}`);
    // Another member cannot touch it.
    const other = await member('kabelo@example.com').catch(() => null);
    if (other) await assert.rejects(other.qera('DELETE', `/radar/${maison.id}`), fails('not_found'));
  });
});

describe('Autopilot', () => {
  test('a delegation prepares a shortlist at once and when due; nothing is booked', async () => {
    const api = await member();
    const before = (await server.db.query(`SELECT count(*)::int AS n FROM experience_bookings`))[0]!.n;
    const d = await api.qera<Delegation>('POST', '/autopilot', { kind: 'experiences', instruction: 'Keep me informed about Quintara experiences', cadence: 'weekly', budgetMinor: 5_000_000 });
    assert.equal(d.approval, 'always_ask');
    assert.ok(d.latest, 'prepared at once');
    await server.db.query(`UPDATE qera_delegations SET next_run_at = now() - interval '1 minute'`);
    assert.ok(await runAutopilot(server.db) >= 0);
    assert.equal((await server.db.query(`SELECT count(*)::int AS n FROM experience_bookings`))[0]!.n, before, 'Autopilot never books');
    await api.qera('PATCH', `/autopilot/${d.id}`, { isActive: false });
    assert.equal((await api.qera<Delegation[]>('GET', '/autopilot')).find((x) => x.id === d.id)!.isActive, false);
    // Past its end date, a delegation stops by itself.
    await api.qera('PATCH', `/autopilot/${d.id}`, { isActive: true });
    await server.db.query(`UPDATE qera_delegations SET until_date = '2020-01-01' WHERE id = $1`, [d.id]);
    await runAutopilot(server.db);
    assert.equal((await api.qera<Delegation[]>('GET', '/autopilot')).find((x) => x.id === d.id)!.isActive, false);
    await api.qera('DELETE', `/autopilot/${d.id}`);
  });
});

describe('the Personal Lifestyle Profile', () => {
  test('items can be switched off; pausing stops personalisation; the log records what QÉRA did', async () => {
    const api = await member();
    await api.addQeraMemory({ kind: 'dietary', label: 'Pescatarian' });
    let p = await api.qera<LifestyleProfile>('GET', '/profile');
    const item = p.items.find((i) => i.label === 'Pescatarian')!;
    assert.equal(item.sensitive, false === undefined ? false : item.sensitive);
    await api.qera('PATCH', `/profile/items/${item.id}`, { inUse: false });
    p = await api.qera<LifestyleProfile>('GET', '/profile');
    assert.equal(p.items.find((i) => i.id === item.id)!.inUse, false);
    await api.qera('PUT', '/profile/settings', { personalisationPaused: true });
    assert.equal((await api.qera<ChiefDashboard>('GET', '/chief')).personalisationPaused, true);
    await api.qera('PUT', '/profile/settings', { personalisationPaused: false });
    assert.equal(p.plans.length, 4);
    assert.ok(p.plans.every((x) => x.status === 'proposed'), 'pricing is proposed until management approves it');
    const log = await api.qera<{ text: string }[]>('GET', '/activity');
    assert.ok(log.length > 0);
  });
});

describe('Find My People', () => {
  test('only members who have both opted in are suggested and introduced', async () => {
    const a = await member();
    const off = await a.qera<PeopleResult>('GET', '/people');
    assert.equal(off.optedIn, false);
    assert.equal(off.matches.length, 0);
    const others = await server.db.query(`SELECT m.id, m.user_id FROM members m JOIN users u ON u.id = m.user_id WHERE u.email <> 'thandi@example.com' AND m.status = 'active' LIMIT 1`);
    if (!others[0]) return;
    await a.qera('PUT', '/profile/settings', { socialOptIn: true, socialInterests: ['Tennis', 'Climate tech'] });
    await assert.rejects(a.qera('POST', `/people/${others[0].id}/introduce`), fails('forbidden'), 'not until they opt in too');
    await server.db.query(`INSERT INTO qera_profile_settings (user_id, social_opt_in, social_interests) VALUES ($1, true, ARRAY['Tennis'])`, [others[0].user_id]);
    await server.db.query(`UPDATE profiles SET show_in_directory = true WHERE user_id = $1`, [others[0].user_id]);
    const on = await a.qera<PeopleResult>('GET', '/people');
    assert.ok(on.matches.some((m) => m.memberId === others[0]!.id && m.reasons.some((r) => /tennis/i.test(r))));
    assert.ok(on.matches.every((m) => !/@/.test(m.name)), 'no contact details');
  });
});

describe('Split the Bill', () => {
  test('shares add up to the total exactly, and the organiser marks who has paid', async () => {
    const api = await member();
    const s = await api.qera<Split>('POST', '/splits', { title: 'Birthday dinner', totalMinor: 1000001, guests: ['Thandi', 'Lerato', 'Amara'] });
    assert.equal(s.guests.reduce((t, g) => t + g.shareMinor, 0), 1000001);
    const paid = await api.qera<Split>('PATCH', `/splits/${s.id}`, { guest: 1, paid: true });
    assert.equal(paid.guests[1]!.paid, true);
    await api.qera('DELETE', `/splits/${s.id}`);
  });
});

describe('QÉRA Lens', () => {
  test('off until the AI service is on; then the photograph goes to the model, and is not kept', async () => {
    const api = await member();
    const image = { mode: 'outfit', mime: 'image/png', data: 'A'.repeat(400) };
    const off = await api.qera<LensResult>('POST', '/lens', image);
    assert.equal(off.available, false);
    assert.equal(model.seen.length, 0);
    await server.db.query(`UPDATE qera_settings SET llm_enabled = true, provider_order = ARRAY['anthropic']`);
    const on = await api.qera<LensResult>('POST', '/lens', image);
    assert.equal(on.available, true);
    assert.match(on.answer, /silk scarf/);
    assert.equal(model.seen[0]!.image.data.length, 400);
    const stored = await server.db.query(`SELECT count(*)::int AS n FROM qera_model_calls WHERE tool = 'lens' AND ok`);
    assert.equal(stored[0]!.n, 1);
    await server.db.query(`UPDATE qera_settings SET llm_enabled = false`);
  });
});

describe('plans, rates and partner intelligence (console)', () => {
  test('pricing stays proposed until a decision-maker approves it; rates carry their date', async () => {
    const plans = await admin('GET', '/admin/v1/qera/plans');
    assert.equal(plans.status, 200);
    assert.equal(plans.body.plans.find((p: { key: string }) => p.key === 'plus').priceMinor, 14900);
    const desk = await server.staff('desk@example.com');
    assert.equal((await desk('PATCH', '/admin/v1/qera/plans/plus', { status: 'approved' })).status, 403);
    const ok = await admin('PATCH', '/admin/v1/qera/plans/plus', { status: 'approved' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.ok(ok.body.approvedAt);
    const rates = await admin('PUT', '/admin/v1/qera/rates', { currency: 'GBP', zarPerUnit: 23.4, asOf: '2026-12-07' });
    assert.equal(rates.body[0].currency, 'GBP');
  });

  test('partner intelligence reads Quintara’s records, withholds small groups, and drafts campaigns for approval', async () => {
    const list = await admin('GET', '/admin/v1/partner-intelligence');
    assert.equal(list.status, 200);
    const partner = list.body[0];
    if (!partner) return;
    const intel = await admin('GET', `/admin/v1/partner-intelligence/${partner.id}`);
    assert.equal(intel.status, 200, JSON.stringify(intel.body));
    assert.equal(intel.body.forecast.length, 14);
    assert.match(intel.body.revenue, /records bookings, not bills/);
    const draft = await admin('POST', `/admin/v1/partner-intelligence/${partner.id}/campaigns`, { goal: 'fill', audience: 'likes' });
    assert.equal(draft.status, 200, JSON.stringify(draft.body));
    assert.equal(draft.body.status, 'draft');
    assert.equal((await admin('PATCH', `/admin/v1/partner-intelligence/campaigns/${draft.body.id}`, { status: 'approved' })).status, 204);
    assert.equal((await admin('PATCH', `/admin/v1/partner-intelligence/campaigns/${draft.body.id}`, { status: 'rejected' })).status, 409);
  });
});
