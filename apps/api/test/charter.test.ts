/** Quintara Charter Members: a tier only staff assign on approval, with no fee, admitting the applicant at once. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_APPLICATION } from '@quintara/domain';
import { runRenewals } from '../src/renewals.ts';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';

async function applicant(s: TestServer, name: string, termMonths = 6) {
  const api = s.client();
  const plans = await api.listMembershipPlans();
  assert.ok(!plans.some((p) => /charter/i.test(p.name)), 'applicants are never offered the Charter tier');
  const plan = plans.find((p) => p.residency === 'resident' && p.termMonths === termMonths)!;
  const email = `${name.toLowerCase().replace(/\W+/g, '.')}@example.com`;
  await api.submitApplication({ ...EMPTY_APPLICATION, email, fullName: name, city: 'Cape Town', position: 'Director', industry: 'Art', motivation: 'I would like to host gallery evenings for members.', socialPlatform: 'tiktok' as const, socialHandle: 'gallery', phone: '+27 82 555 0123', planId: plan.id });
  const admin = await s.staff('admin@example.com');
  const app = (await admin('GET', '/admin/v1/applications?status=submitted')).body.find((a: any) => a.data.fullName === name);
  const charter = (await admin('GET', '/admin/v1/tiers')).body.find((t: any) => t.isCharter);
  return { api, app, admin, plan, charter };
}

test('the committee admits an applicant as a Charter Member: active at once, nothing charged, fee waived for the term applied for', async () => {
  const s = await startServer();
  try {
    const { api, app, admin, plan, charter } = await applicant(s, 'Charter Admit');
    assert.ok(charter, 'every market has the Charter tier');
    assert.deepEqual([charter.name, charter.priceMinor], ['Quintara Charter Members', 0]);
    const before = s.payments.charges.length;
    const r = await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: charter.id });
    assert.equal(r.status, 204, JSON.stringify(r.body));
    assert.equal((await api.getApplication())!.status, 'active');
    assert.equal(s.payments.charges.length, before, 'nothing is charged');
    assert.equal(Number((await s.db.query<{ n: string }>(`SELECT count(*) AS n FROM payments WHERE application_id = $1`, [app.id]))[0]!.n), 0);

    const m = await api.getMembership();
    assert.equal(m.tierName, 'Quintara Charter Members');
    assert.equal(m.renewalTierName, plan.name);
    assert.deepEqual([m.priceMinor, m.termMonths], [plan.priceMinor, plan.termMonths], 'renewal is onto the plan applied for');
    const months = (Date.parse(m.termEndsAt!) - Date.now()) / (30.44 * 86_400_000);
    assert.ok(Math.abs(months - plan.termMonths) < 0.2, `the waived term is the plan's ${plan.termMonths} months, got ${months}`);

    const audited = (await s.db.query<{ changes: { charter: boolean; freeMonths: number; appliedPriceMinor: number } }>(`SELECT changes FROM audit_logs WHERE action = 'application.approved' AND entity_id = $1`, [app.id]))[0]!;
    assert.deepEqual([audited.changes.charter, audited.changes.freeMonths, audited.changes.appliedPriceMinor], [true, plan.termMonths, plan.priceMinor]);
  } finally { await s.close(); }
});

test('Charter Members take no discount, the Charter fee cannot be set, and it is hidden from applicants', async () => {
  const s = await startServer();
  try {
    const { app, admin, charter } = await applicant(s, 'Charter Rules');
    assert.equal((await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: charter.id, discount: { kind: 'percent', value: 10, reason: 'Not needed' } })).status, 422);
    assert.equal((await admin('PATCH', `/admin/v1/tiers/${charter.id}`, { priceMinor: 100_000 })).status, 409);
    assert.ok((await admin('PATCH', `/admin/v1/tiers/${charter.id}`, { name: 'Quintara Charter Members' })).status < 300, 'the name can still be edited');
    // An applicant cannot apply for it directly, even knowing its id.
    const sneaky = s.client();
    await assert.rejects(sneaky.submitApplication({ ...EMPTY_APPLICATION, email: 'sneaky@example.com', fullName: 'Sneaky', city: 'Cape Town', position: 'Director', industry: 'Art', motivation: 'I would like to host gallery evenings for members.', socialPlatform: 'tiktok' as const, socialHandle: 'sneak', phone: '+27 82 555 0124', planId: charter.id, residency: 'resident' }));
  } finally { await s.close(); }
});

test('when the waived term ends, the Charter Member renews onto the plan applied for, at its fee', async () => {
  const s = await startServer();
  try {
    const { api, app, admin, plan, charter } = await applicant(s, 'Charter Renew', 3);
    assert.equal((await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: charter.id })).status, 204);
    await api.saveCard('test_card_visa');
    await api.setAutoRenew(true);
    await s.db.query(`UPDATE members m SET term_ends_at = now() - interval '1 hour' FROM membership_applications a WHERE a.id = $1 AND m.user_id = a.user_id`, [app.id]);
    const before = s.payments.charges.length;
    assert.equal((await runRenewals(s.db, s.payments)).renewed, 1);
    assert.equal(s.payments.charges.length, before + 1);
    assert.equal(s.payments.charges.at(-1)!.amountMinor, plan.priceMinor);
    const m = await api.getMembership();
    assert.deepEqual([m.tierName, m.renewalTierName, m.state], [plan.name, null, 'active']);
  } finally { await s.close(); }
});

test('the team can set the free period: an applicant who chose 12 months can be admitted free for 6', async () => {
  const s = await startServer();
  try {
    const { api, app, admin, plan, charter } = await applicant(s, 'Charter Six', 12);
    assert.equal(app.requestedTier.termMonths, 12);
    assert.equal((await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: charter.id, charterMonths: 0 })).status, 422);
    assert.equal((await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: charter.id, charterMonths: 61 })).status, 422);
    assert.equal((await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: plan.id, charterMonths: 6 })).status, 422, 'a free period is only for Charter Members');
    assert.equal((await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: charter.id, charterMonths: 6 })).status, 204);
    const m = await api.getMembership();
    const months = (Date.parse(m.termEndsAt!) - Date.now()) / (30.44 * 86_400_000);
    assert.ok(Math.abs(months - 6) < 0.2, `free for 6 months, got ${months}`);
    assert.equal(m.renewalTierName, plan.name, 'then renews onto the 12-month plan applied for');
    const audited = (await s.db.query<{ changes: { freeMonths: number; appliedTermMonths: number } }>(`SELECT changes FROM audit_logs WHERE action = 'application.approved' AND entity_id = $1`, [app.id]))[0]!;
    assert.deepEqual([audited.changes.freeMonths, audited.changes.appliedTermMonths], [6, 12]);
  } finally { await s.close(); }
});
