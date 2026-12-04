/** Changing a decision while the approved applicant has still to pay: another offer, Charter, or the approval withdrawn. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_APPLICATION } from '@quintara/domain';
import { TestCheckoutProvider } from '../src/payments.ts';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';

const told = async (s: TestServer, email: string, pattern: RegExp) =>
  (await s.db.query<{ title: string }>(`SELECT n.title FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = $1`, [email])).some((n) => pattern.test(n.title));

async function approved(s: TestServer, name: string) {
  const api = s.client();
  const plans = await api.listMembershipPlans();
  const plan = plans.find((p) => p.residency === 'resident' && p.termMonths === 12)!;
  const email = `${name.toLowerCase().replace(/\W+/g, '.')}@example.com`;
  await api.submitApplication({ ...EMPTY_APPLICATION, email, fullName: name, city: 'Cape Town', position: 'Director', industry: 'Art', motivation: 'I would like to host gallery evenings for members.', socialPlatform: 'tiktok' as const, socialHandle: 'gallery', phone: '+27 82 555 0123', planId: plan.id });
  const admin = await s.staff('admin@example.com');
  const app = (await admin('GET', '/admin/v1/applications?status=submitted')).body.find((a: any) => a.data.fullName === name);
  assert.equal((await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: plan.id })).status, 204);
  const tiers = (await admin('GET', '/admin/v1/tiers')).body;
  return { api, admin, app, plan, tiers };
}

test('staff change the offer before payment: a checkout already open cannot pay the old amount; the new one charges the new fee', async () => {
  const provider = new TestCheckoutProvider({ apiUrl: 'http://api.test', secret: 'decision-change-secret-of-some-length' });
  const s = await startServer({ payments: provider });
  try {
    const { api, admin, app, plan } = await approved(s, 'Offer Changed');
    const listed = (await admin('GET', '/admin/v1/applications?status=payment_pending')).body.find((a: any) => a.id === app.id);
    assert.deepEqual([listed.offer.tierId, listed.offer.priceMinor, listed.offer.discountMinor], [plan.id, plan.priceMinor, 0], 'the console shows the offer');

    const old = await api.startCheckout({ purpose: 'membership', returnUrl: 'http://localhost:3000/payments/return' });
    // The committee changes its mind: a 20% discount.
    const r = await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: plan.id, discount: { kind: 'percent', value: 20, reason: 'Founding circle' } });
    assert.equal(r.status, 204, JSON.stringify(r.body));
    const due = plan.priceMinor - Math.round(plan.priceMinor * 0.2);
    assert.equal((await api.getApplication())!.fee!.dueMinor, due);
    assert.equal((await s.db.query<{ status: string }>('SELECT status FROM payments WHERE id = $1', [old.paymentId]))[0]!.status, 'failed', 'the old attempt is closed');
    assert.ok(await told(s, 'offer.changed@example.com', /offer has been updated/), 'the applicant is told');

    // The old checkout is paid anyway: the money goes back, and the membership waits for the right amount.
    const ref = old.url.split('/test-checkout/')[1]!;
    await s.app.inject({ method: 'GET', url: `/v1/payments/test-checkout/${ref}/complete?outcome=paid` });
    assert.equal((await s.db.query<{ status: string }>('SELECT status FROM payments WHERE id = $1', [old.paymentId]))[0]!.status, 'refunded');
    assert.equal((await api.getApplication())!.status, 'payment_pending');

    // The new checkout charges the new amount and admits them.
    const fresh = await api.startCheckout({ purpose: 'membership', returnUrl: 'http://localhost:3000/payments/return' });
    assert.notEqual(fresh.paymentId, old.paymentId);
    assert.equal([...provider.checkouts.values()].find((c) => c.request.paymentId === fresh.paymentId)!.request.amountMinor, due);
    await s.app.inject({ method: 'GET', url: `/v1/payments/test-checkout/${fresh.url.split('/test-checkout/')[1]}/complete?outcome=paid` });
    assert.equal((await api.getApplication())!.status, 'active');

    // Once paid, the decision stands.
    assert.equal((await admin('POST', `/admin/v1/applications/${app.id}/approve`, { tierId: plan.id })).status, 409);
    assert.equal((await admin('POST', `/admin/v1/applications/${app.id}/review`, { status: 'declined' })).status, 409);
    const audit = await s.db.query<{ action: string }>(`SELECT action FROM audit_logs WHERE entity_id = $1`, [app.id]);
    assert.ok(audit.some((a) => a.action === 'application.decision_changed'));
  } finally { await s.close(); }
});

test('an approval awaiting payment becomes a Charter admission, or is withdrawn back to review or declined', async () => {
  const s = await startServer();
  try {
    // To Charter: admitted at once, nothing charged.
    const one = await approved(s, 'Made Charter');
    const charter = one.tiers.find((t: any) => t.isCharter);
    const before = s.payments.charges.length;
    assert.equal((await one.admin('POST', `/admin/v1/applications/${one.app.id}/approve`, { tierId: charter.id, charterMonths: 6 })).status, 204);
    assert.equal((await one.api.getApplication())!.status, 'active');
    assert.equal(s.payments.charges.length, before);

    // Back to review: nothing is due, the offer is cleared, then approved again as usual.
    const two = await approved(s, 'Back To Review');
    const back = await two.admin('POST', `/admin/v1/applications/${two.app.id}/review`, { status: 'under_review' });
    assert.equal(back.status, 204, JSON.stringify(back.body));
    const reviewed = await two.api.getApplication();
    assert.equal(reviewed!.status, 'under_review');
    await assert.rejects(two.api.payMembershipFee(), /no membership fee to pay/i);
    assert.equal((await two.admin('GET', '/admin/v1/applications?status=under_review')).body.find((a: any) => a.id === two.app.id).offer, null);
    assert.ok(await told(s, 'back.to.review@example.com', /Nothing is due for now/));
    assert.equal((await two.admin('POST', `/admin/v1/applications/${two.app.id}/approve`, { tierId: two.plan.id })).status, 204);

    // Declined.
    const three = await approved(s, 'Approval Withdrawn');
    assert.equal((await three.admin('POST', `/admin/v1/applications/${three.app.id}/review`, { status: 'declined' })).status, 204);
    assert.equal((await three.api.getApplication())!.status, 'declined');
    await assert.rejects(three.api.payMembershipFee(), /no membership fee to pay/i);
  } finally { await s.close(); }
});
