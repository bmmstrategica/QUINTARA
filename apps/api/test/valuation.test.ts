/**
 * Company valuation: the engine's methods agree with their definitions and never double count; scenarios save with a
 * logged reason; a snapshot is prepared by one person and approved by another, illustrative figures cannot be approved,
 * an independent valuation is recorded apart from the estimate; investors see approved valuations only; reports export.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ILLUSTRATIVE_BASELINE, sensitivity, valuationBridge, valuationIntelligence, valueCompany, VALUATION_PRESETS } from '@quintara/domain';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';

async function raw(s: TestServer, email: string, url: string) {
  const signIn = await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email } });
  const cookie = signIn.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  return s.app.inject({ method: 'GET', url, headers: { cookie } });
}

async function staffWith(s: TestServer, email: string, role: string, name: string) {
  const id = (await s.db.query<{ id: string }>(`INSERT INTO users (email, status) VALUES ($1, 'active') RETURNING id`, [email]))[0]!.id;
  await s.db.query('INSERT INTO user_roles (user_id, role_key) VALUES ($1, $2)', [id, role]);
  await s.db.query('INSERT INTO staff_accounts (user_id, full_name, title) VALUES ($1, $2, $3)', [id, name, role]);
  return s.staff(email);
}

test('the engine: scenarios order, methods follow their definitions, nothing is counted twice', () => {
  const b = { ...ILLUSTRATIVE_BASELINE, asAt: '2026-12-09' };
  const bear = valueCompany(b, VALUATION_PRESETS.bear), base = valueCompany(b, VALUATION_PRESETS.base), bull = valueCompany(b, VALUATION_PRESETS.bull);
  assert.ok(bear.enterpriseValue < base.enterpriseValue && base.enterpriseValue < bull.enterpriseValue, 'bear < base < bull');
  assert.ok(base.low < base.enterpriseValue && base.enterpriseValue < base.high);
  // Weights of the methods in use add to one.
  assert.ok(Math.abs(base.methods.reduce((s, m) => s + m.weight, 0) - 1) < 1e-9);
  // The equity bridge adds cash once and takes debt off once.
  assert.ok(Math.abs(base.equity.equityValue - (base.enterpriseValue + b.cash - b.debt - b.debtLike)) < 1e-6);
  // Sum of the parts: central costs allocated exactly once across the divisions.
  const y1 = base.forecast[0]!;
  assert.ok(Math.abs(base.sotp.reduce((s, x) => s + x.allocatedCosts, 0) - y1.centralCosts) < 1);
  // Internal recharges are eliminated from revenue.
  const gross = Object.values(y1.revenue).reduce((s, n) => s + n, 0);
  assert.ok(Math.abs(y1.totalRevenue - (gross - y1.intercompany)) < 1e-6 && y1.intercompany > 0);
  // DCF: present value of five years plus the discounted terminal value.
  const dcf = base.methods.find((m) => m.method === 'dcf')!;
  assert.ok(Math.abs(dcf.value - (base.dcf.pvForecast + base.dcf.pvTerminal)) < 1e-6);
  // Recalculates on the drivers it should.
  const up = (k: keyof typeof VALUATION_PRESETS.base, d: number) => valueCompany(b, { ...VALUATION_PRESETS.base, [k]: (VALUATION_PRESETS.base[k] as number) + d }).enterpriseValue;
  assert.ok(up('retention', 0.03) > base.enterpriseValue, 'better retention is worth more');
  assert.ok(up('riskFreeRate', 0.02) < base.enterpriseValue, 'higher rates are worth less');
  assert.ok(up('newCapital', 10_000_000) === base.enterpriseValue, 'money raised changes equity, not enterprise value');
  assert.ok(valueCompany(b, { ...VALUATION_PRESETS.base, newCapital: 10_000_000 }).equity.equityValue - base.equity.equityValue === 10_000_000);
  assert.ok(base.health.score >= 0 && base.health.score <= 100);
  // Sensitivity, the bridge and QÉRA.
  const s = sensitivity(b, VALUATION_PRESETS.base);
  assert.equal(s.dcf.values.length, 5); assert.equal(s.operating.values[0]!.length, 5);
  assert.ok(s.dcf.values[0]![2]! > s.dcf.values[4]![2]!, 'a higher WACC lowers the DCF value');
  const bridge = valuationBridge(b, VALUATION_PRESETS.base, VALUATION_PRESETS.bull);
  assert.ok(Math.abs(bridge.start + bridge.steps.reduce((t, x) => t + x.delta, 0) - bull.enterpriseValue) < 1);
  const q = valuationIntelligence(b, VALUATION_PRESETS.base, { label: 'bear case', assumptions: VALUATION_PRESETS.bear });
  assert.match(q.headline, /Estimated enterprise value/);
  assert.ok(q.actions.length > 0 && q.actions.every((x) => x.uplift > 0));
  assert.ok(q.risks.some((r) => r.title === 'Illustrative figures'), 'illustrative figures are called out');
});

test('valuation in the console: scenarios, the log, approval by a second person, verification, investors, reports', async () => {
  const s = await startServer();
  try {
    const cfo = await staffWith(s, 'cfo@example.com', 'cfo', 'Chief Financial Officer');
    const accountant = await staffWith(s, 'books@example.com', 'accountant', 'Accountant');
    const ceo = await staffWith(s, 'ceo@example.com', 'ceo', 'Chief Executive');
    const investor = await staffWith(s, 'holder@example.com', 'shareholder', 'A Shareholder');
    const desk = await s.staff('desk@example.com');

    // The overview: the young test ledger falls back to illustrative figures, and says so.
    const o = await cfo('GET', '/admin/v1/finance/valuation');
    assert.equal(o.status, 200);
    assert.equal(o.body.source, 'illustrative');
    assert.equal(o.body.baseline.source, 'illustrative');
    assert.ok(o.body.actualBaseline, 'the actual figures are still read and offered');
    assert.equal(o.body.history.length, 12);
    assert.equal((await desk('GET', '/admin/v1/finance/valuation')).status, 403, 'not for the concierge desk');

    // Saving assumptions needs a reason, is logged field by field, and only bookkeepers and above may.
    assert.equal((await cfo('PUT', '/admin/v1/finance/valuation/scenarios/base', { assumptions: { retention: 0.86 } })).status, 422);
    const saved = await cfo('PUT', '/admin/v1/finance/valuation/scenarios/base', { assumptions: { retention: 0.86, riskFreeRate: 0.105 }, reason: 'Board workshop, Q4' });
    assert.equal(saved.status, 200); assert.equal(saved.body.changed, 2);
    assert.equal((await ceo('PUT', '/admin/v1/finance/valuation/scenarios/base', { assumptions: { retention: 0.9 }, reason: 'try' })).status, 403);
    const after = (await cfo('GET', '/admin/v1/finance/valuation')).body;
    assert.equal(after.scenarios.base.assumptions.retention, 0.86);
    assert.equal(after.log.length, 2);
    assert.equal(after.log[0].reason, 'Board workshop, Q4');
    // Out-of-range values are held to the model's limits.
    await cfo('PUT', '/admin/v1/finance/valuation/scenarios/bull', { assumptions: { retention: 5 }, reason: 'typo test' });
    assert.equal((await cfo('GET', '/admin/v1/finance/valuation')).body.scenarios.bull.assumptions.retention, 0.98);

    // Illustrative figures can be saved as a snapshot but never approved.
    const demo = await accountant('POST', '/admin/v1/finance/valuation/snapshots', { label: 'Model demonstration', scenario: 'base', source: 'illustrative' });
    assert.equal(demo.status, 200);
    await accountant('POST', `/admin/v1/finance/valuation/snapshots/${demo.body.id}/submit`, {});
    assert.equal((await cfo('POST', `/admin/v1/finance/valuation/snapshots/${demo.body.id}/approve`, {})).status, 409);

    // An actual valuation: prepared by the accountant, not approvable by them, approved by the CFO.
    const snap = await accountant('POST', '/admin/v1/finance/valuation/snapshots', { label: 'Board pack December', scenario: 'base', source: 'actual', purpose: 'board' });
    assert.equal(snap.status, 200);
    const id = snap.body.id;
    assert.equal((await cfo('POST', `/admin/v1/finance/valuation/snapshots/${id}/approve`, {})).status, 409, 'submit first');
    await accountant('POST', `/admin/v1/finance/valuation/snapshots/${id}/submit`, {});
    assert.equal((await accountant('POST', `/admin/v1/finance/valuation/snapshots/${id}/approve`, {})).status, 403);
    assert.equal((await cfo('POST', `/admin/v1/finance/valuation/snapshots/${id}/return`, {})).status, 422, 'a return says why');
    assert.equal((await cfo('POST', `/admin/v1/finance/valuation/snapshots/${id}/approve`, { note: 'For the Board' })).status, 200);
    // Investors see it only once approved, and nothing of the model behind it.
    const inv = await investor('GET', '/admin/v1/finance/valuation');
    assert.equal(inv.status, 200); assert.equal(inv.body.investorView, true);
    assert.equal(inv.body.snapshots.length, 1); assert.equal(inv.body.latest.id, id);
    assert.equal(inv.body.scenarios, undefined);
    assert.equal((await investor('GET', `/admin/v1/finance/valuation/snapshots/${demo.body.id}`)).status, 403);
    assert.equal((await investor('GET', '/admin/v1/finance/valuation/report?format=pdf')).status, 403, 'no live estimate for investors');

    // An independent valuation is recorded apart from the estimate.
    assert.equal((await accountant('POST', `/admin/v1/finance/valuation/snapshots/${id}/verify`, { value: 5e7, firm: 'Independent Valuers Inc.', date: '2026-12-01' })).status, 403);
    assert.equal((await cfo('POST', `/admin/v1/finance/valuation/snapshots/${id}/verify`, { value: 5e7, firm: 'Independent Valuers Inc.', date: '2026-12-01' })).status, 200);
    const full = (await cfo('GET', `/admin/v1/finance/valuation/snapshots/${id}`)).body;
    assert.equal(full.verifiedValue, 5e7); assert.notEqual(full.enterpriseValue, 5e7);

    // QÉRA explains the value.
    const q = await cfo('POST', '/admin/v1/finance/valuation/qera', { scenario: 'bull', compareTo: 'base' });
    assert.equal(q.status, 200); assert.ok(q.body.drivers.length && q.body.actions.length);

    // Reports: a branded PDF and an Excel workbook, live and from the approved snapshot.
    const pdf = await raw(s, 'cfo@example.com', '/admin/v1/finance/valuation/report?format=pdf&scenario=bull');
    assert.equal(pdf.statusCode, 200);
    assert.equal(pdf.rawPayload.subarray(0, 5).toString(), '%PDF-');
    const xlsx = await raw(s, 'cfo@example.com', '/admin/v1/finance/valuation/report?format=xlsx');
    assert.equal(xlsx.statusCode, 200);
    assert.equal(xlsx.rawPayload.subarray(0, 2).toString(), 'PK');
    const invPdf = await raw(s, 'holder@example.com', `/admin/v1/finance/valuation/report?format=pdf&snapshot=${id}`);
    assert.equal(invPdf.statusCode, 200);
    void investor;
  } finally { await s.close(); }
});
