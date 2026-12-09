/**
 * The membership ecosystem: drafts until approved, Passport bought and activated with credits, couples priced and
 * credentialed, extensions and upgrades without double charging, Plus renewing only with consent, expiry back to
 * Access, partners verifying cards and redeeming credits, campaigns and affiliates, Charter, the dashboard, the
 * ledger and privacy.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ApiError } from '@quintara/api-client';
import type { CredentialCheck, EntitlementSet, HeldMembership, MembershipCard, MembershipProduct, Quote, Wallet } from '@quintara/domain';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';
import { runMembershipLifecycle } from '../src/memberships.ts';

const fails = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;
let server: TestServer;
let admin: Awaited<ReturnType<TestServer['staff']>>;
let products: MembershipProduct[];
const byKey = (k: string) => products.find((p) => p.key === k)!;
// Today in Cape Town (purchases are dated in South African time, which is ahead of UTC late in the evening).
const today = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
before(async () => {
  server = await startServer();
  admin = await server.staff('admin@example.com');
  products = ((await admin('GET', '/admin/v1/membership/products')).body as { products: MembershipProduct[] }).products;
});
after(async () => { await server.close(); });

async function release(...keys: string[]) { for (const k of keys) assert.equal((await admin('PATCH', `/admin/v1/qera/features/${k}`, { enabled: true, audience: 'everyone' })).status, 200); }

describe('the catalogue', () => {
  test('arrives as drafts with the proposed prices; nothing but Access is shown or sold', async () => {
    assert.equal(byKey('access').status, 'active');
    assert.equal(byKey('passport-explorer').status, 'draft');
    assert.equal(byKey('passport-explorer').priceMinor, 75000);
    assert.equal(byKey('passport-nomad').creditsMinor, 35000);
    assert.equal(byKey('plus-monthly').priceMinor, 49900);
    // Quintara Private: the same privileges for every member; Emerald, Platinum and Obsidian differ only by term.
    assert.deepEqual(['private-emerald', 'private-platinum', 'private-obsidian'].map((k) => [byKey(k).priceMinor, byKey(k).durationDays, byKey(k).admission]), [[1000000, 91, 'application'], [1700000, 182, 'application'], [3000000, 365, 'application']]);
    assert.deepEqual(byKey('private-emerald').benefits, byKey('private-obsidian').benefits);
    assert.deepEqual(byKey('private-emerald').entitlements, byKey('private-obsidian').entitlements);
    const terms = await server.db.query<{ name: string; term_months: number; billing_period: string }>(`SELECT DISTINCT name, term_months, billing_period FROM membership_tiers WHERE name IN ('Quintara Emerald', 'Quintara Platinum', 'Quintara Obsidian') ORDER BY term_months`);
    assert.deepEqual(terms.map((t) => [t.name, t.term_months, t.billing_period]), [['Quintara Emerald', 3, 'once'], ['Quintara Platinum', 6, 'once'], ['Quintara Obsidian', 12, 'once']]);
    assert.equal(byKey('residency-quarterly').priceMinor, 1500000);
    const visitor = server.client();
    const cat = await visitor.call<{ products: MembershipProduct[] }>('GET', '/v1/memberships/catalogue');
    assert.deepEqual(cat.products.map((p) => p.key), ['access']);
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Ana Early', email: 'ana.early@example.com' });
    await assert.rejects(guest.call('POST', '/v1/memberships/purchase', { productId: byKey('passport-explorer').id, startDate: today() }), fails('conflict'));
  });

  test('only management approves; an edit by anyone else returns a product to draft; versions are kept', async () => {
    const content = await server.staff('content@example.com');
    assert.equal((await content('POST', `/admin/v1/membership/products/${byKey('plus-monthly').id}/status`, { status: 'active' })).status, 403);
    for (const k of ['passport-explorer', 'passport-voyager', 'passport-nomad', 'passport-resident', 'plus-monthly', 'plus-annual']) {
      assert.equal((await admin('POST', `/admin/v1/membership/products/${byKey(k).id}/status`, { status: 'active' })).status, 200, k);
    }
    const p = byKey('plus-annual');
    const edited = await admin('PUT', `/admin/v1/membership/products/${p.id}`, { ...p, priceMinor: 479000, note: 'Launch price' });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal(edited.body.status, 'active', 'management edits keep it on sale');
    assert.equal(edited.body.version, 2);
    const versions = (await admin('GET', `/admin/v1/membership/products/${p.id}/versions`)).body as { priceMinor: number }[];
    assert.ok(versions.some((v) => v.priceMinor === 499000), 'the earlier price is on record');
    assert.equal((await admin('PUT', `/admin/v1/membership/products/${byKey('private-emerald').id}`, { ...byKey('private-emerald'), admission: 'open' })).status, 422, 'Private cannot be opened to purchase');
    products = ((await admin('GET', '/admin/v1/membership/products')).body as { products: MembershipProduct[] }).products;
  });
});

describe('Quintara Passport', () => {
  test('recommended by stay; bought for a couple; activated with credits and a card each', async () => {
    await release('membership_catalogue', 'passport_sales', 'plus_sales');
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Lena Visitor', email: 'lena.visitor@example.com' });
    const rec = await guest.call<{ key: string; group: string }>('POST', '/v1/memberships/recommend', { living: 'visiting', days: 12, purpose: 'remote_work', companions: 'couple' });
    assert.equal(rec.key, 'passport-voyager');
    assert.equal(rec.group, 'couple');
    const voyager = byKey('passport-voyager');
    const q = await guest.call<Quote>('POST', '/v1/memberships/quote', { productId: voyager.id, group: 'couple', startDate: inDays(3) });
    assert.equal(q.totalMinor, Math.round(125000 * 1.6));
    assert.equal(q.creditsMinor, 40000);
    await assert.rejects(guest.call('POST', '/v1/memberships/quote', { productId: byKey('private-emerald').id, startDate: today() }), fails('conflict'));

    const bought = await guest.call<{ membershipId: string; checkout: string }>('POST', '/v1/memberships/purchase', {
      productId: voyager.id, group: 'couple', startDate: inDays(3), arrivalDate: inDays(3), departureDate: inDays(15), destination: 'Cape Town',
      holders: [{ email: 'tom.visitor@example.com', name: 'Tom Visitor', role: 'partner' }],
    });
    assert.equal(bought.checkout, 'direct');
    const paid = await guest.call<HeldMembership>('POST', `/v1/memberships/${bought.membershipId}/pay`);
    assert.equal(paid.status, 'scheduled', 'begins on the chosen date');
    assert.equal(paid.holders.length, 2);
    assert.equal(paid.autoRenew, false, 'Passport never renews by itself');
    // Before the start date: credits are in the wallet, privileges are not yet.
    assert.equal((await guest.call<Wallet>('GET', '/v1/memberships/wallet')).balanceMinor, 40000);
    assert.equal((await guest.call<EntitlementSet>('GET', '/v1/memberships/entitlements')).category, 'access');
    // The start date arrives.
    await server.db.query(`UPDATE memberships SET starts_at = now() - interval '1 minute' WHERE id = $1`, [bought.membershipId]);
    await runMembershipLifecycle(server.db, server.payments);
    const ent = await guest.call<EntitlementSet>('GET', '/v1/memberships/entitlements');
    assert.equal(ent.category, 'passport');
    assert.equal(ent.qeraPlan, 'plus');
    assert.ok(ent.entitlements.some((e) => e.key === 'airport_transfers'));
    // The partner on the membership has their own card once they sign in.
    const tom = server.client();
    await tom.createGuestAccount({ fullName: 'Tom Visitor', email: 'tom.visitor@example.com' });
    const cards = await tom.call<MembershipCard[]>('GET', '/v1/memberships/cards');
    assert.equal(cards[0]!.category, 'passport');
    const lenaCard = (await guest.call<MembershipCard[]>('GET', '/v1/memberships/cards'))[0]!;
    assert.notEqual(cards[0]!.credentialNo, lenaCard.credentialNo);
  });

  test('an upgrade deducts what was paid; an extension starts when the current one ends', async () => {
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Kai Nomad', email: 'kai.nomad@example.com' });
    const first = await guest.call<{ membershipId: string }>('POST', '/v1/memberships/purchase', { productId: byKey('passport-explorer').id, startDate: today() });
    await guest.call('POST', `/v1/memberships/${first.membershipId}/pay`);
    const up = await guest.call<Quote>('POST', '/v1/memberships/quote', { productId: byKey('passport-nomad').id, startDate: today(), upgradeFromId: first.membershipId });
    assert.equal(up.totalMinor, 195000 - 75000);
    const upgraded = await guest.call<{ membershipId: string }>('POST', '/v1/memberships/purchase', { productId: byKey('passport-nomad').id, startDate: today(), upgradeFromId: first.membershipId });
    await guest.call('POST', `/v1/memberships/${upgraded.membershipId}/pay`);
    const mine = await guest.call<HeldMembership[]>('GET', '/v1/memberships/mine');
    assert.equal(mine.find((m) => m.id === first.membershipId)!.status, 'cancelled', 'replaced, not stacked');
    const now = mine.find((m) => m.id === upgraded.membershipId)!;
    const ext = await guest.call<Quote>('POST', '/v1/memberships/quote', { productId: byKey('passport-voyager').id, startDate: today(), extendsId: now.id });
    assert.equal(ext.startsAt, now.endsAt);
  });
});

describe('Quintara Plus and the lifecycle', () => {
  test('renews only when turned on; ends back on Access with the account kept', async () => {
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Pia Plus', email: 'pia.plus@example.com' });
    const b = await guest.call<{ membershipId: string }>('POST', '/v1/memberships/purchase', { productId: byKey('plus-monthly').id, startDate: today() });
    const m = await guest.call<HeldMembership>('POST', `/v1/memberships/${b.membershipId}/pay`);
    assert.equal(m.status, 'active');
    assert.equal(m.autoRenew, false);
    await assert.rejects(guest.call('POST', `/v1/memberships/${m.id}`, { action: 'renew_on' }), fails('conflict'), 'needs a saved card');
    await server.db.query(`UPDATE memberships SET ends_at = now() - interval '1 minute' WHERE id = $1`, [m.id]);
    await runMembershipLifecycle(server.db, server.payments);
    assert.equal((await guest.call<HeldMembership[]>('GET', '/v1/memberships/mine'))[0]!.status, 'expired');
    assert.equal((await guest.call<EntitlementSet>('GET', '/v1/memberships/entitlements')).category, 'access');
  });
});

describe('partners, credits, campaigns and affiliates', () => {
  test('a partner scans a card, sees only what is needed, applies an offer and takes credits', async () => {
    const partnerId = (await server.db.query<{ id: string }>(`SELECT id FROM partners LIMIT 1`))[0]!.id;
    const owner = server.client();
    await owner.createGuestAccount({ fullName: 'Pat Partner', email: 'pat.partner@example.com' });
    const ownerId = (await server.db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'pat.partner@example.com'`))[0]!.id;
    await server.db.query('INSERT INTO partner_portal_users (partner_id, user_id) VALUES ($1, $2)', [partnerId, ownerId]);
    const offer = await owner.call<{ id: string; status: string }>('POST', `/v1/qera/partner/${partnerId}/offers`, { title: 'Complimentary sundowner', categories: ['passport'], benefit: 'complimentary', usageLimit: 1 });
    assert.equal(offer.status, 'pending');
    assert.equal((await admin('POST', `/admin/v1/membership/partner-offers/${offer.id}`, { status: 'active' })).status, 204);

    const lena = server.client();
    await lena.signIn({ email: 'lena.visitor@example.com' }).catch(() => undefined);
    const lenaUser = (await server.db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'lena.visitor@example.com'`))[0]!.id;
    const card = (await server.db.query<{ credential_no: string }>(`SELECT h.credential_no FROM membership_holders h WHERE h.user_id = $1`, [lenaUser]))[0]!.credential_no;
    const { credentialToken } = await import('../src/memberships.ts');
    const token = await credentialToken(server.db, card);
    const check = await owner.call<CredentialCheck>('POST', `/v1/qera/partner/${partnerId}/verify`, { token });
    assert.equal(check.valid, true);
    assert.equal(check.displayName, 'Lena V.');
    assert.equal(check.offers?.[0]?.title, 'Complimentary sundowner');
    assert.equal((check as unknown as Record<string, unknown>).userId, undefined, 'no identifiers leave the server');
    await owner.call('POST', `/v1/qera/partner/${partnerId}/redeem`, { token, offerId: offer.id, creditsMinor: 15000, reference: 'Table 4' });
    await assert.rejects(owner.call('POST', `/v1/qera/partner/${partnerId}/redeem`, { token, offerId: offer.id }), fails('conflict'), 'used once');
    await assert.rejects(owner.call('POST', `/v1/qera/partner/${partnerId}/redeem`, { token, creditsMinor: 999999 }), fails('conflict'), 'never more than the balance');
    const forged = token.slice(0, -3) + 'abc';
    assert.equal((await owner.call<CredentialCheck>('POST', `/v1/qera/partner/${partnerId}/verify`, { token: forged })).valid, false);
    const stranger = server.client();
    await stranger.createGuestAccount({ fullName: 'No Partner', email: 'no.partner@example.com' });
    await assert.rejects(stranger.call('POST', `/v1/qera/partner/${partnerId}/verify`, { token }), fails('not_found'));
    const wallet = (await admin('GET', `/admin/v1/membership/people/${lenaUser}`)).body.wallet as Wallet;
    assert.equal(wallet.balanceMinor, 40000 - 15000);
  });

  test('a code needs approval; an affiliate earns commission on a sale', async () => {
    const c = await admin('POST', '/admin/v1/membership/campaigns', { name: 'Summer arrivals', code: 'SUMMER10', kind: 'percent_off', value: 10, categories: ['passport'] });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const a = await admin('POST', '/admin/v1/membership/affiliates', { name: 'Atlantic Hotel', kind: 'hotel', code: 'ATLANTIC', commissionType: 'percent', commissionValue: 10 });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Sam Summer', email: 'sam.summer@example.com' });
    await assert.rejects(guest.call('POST', '/v1/memberships/quote', { productId: byKey('passport-explorer').id, startDate: today(), code: 'SUMMER10' }), fails('validation'), 'a draft code does not work');
    await admin('POST', `/admin/v1/membership/campaigns/${c.body.id}/status`, { status: 'active' });
    await admin('POST', `/admin/v1/membership/affiliates/${a.body.id}/status`, { status: 'active' });
    const q = await guest.call<Quote>('POST', '/v1/memberships/quote', { productId: byKey('passport-explorer').id, startDate: today(), code: 'summer10' });
    assert.equal(q.totalMinor, 67500);
    const b = await guest.call<{ membershipId: string }>('POST', '/v1/memberships/purchase', { productId: byKey('passport-explorer').id, startDate: today(), code: 'SUMMER10', affiliate: 'ATLANTIC' });
    await guest.call('POST', `/v1/memberships/${b.membershipId}/pay`);
    const statement = (await admin('GET', `/admin/v1/membership/affiliates/${a.body.id}/statement`)).body as { commissionMinor: number }[];
    assert.equal(statement[0]!.commissionMinor, 6750);
  });
});

describe('Charter, the console and privacy', () => {
  test('Charter is an honour assigned by management, with a number', async () => {
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Cara Charter', email: 'cara.charter@example.com' });
    const id = (await server.db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'cara.charter@example.com'`))[0]!.id;
    const desk = await server.staff('desk@example.com');
    assert.notEqual((await desk('POST', `/admin/v1/membership/people/${id}/charter`, { grant: true })).status, 200);
    const r = await admin('POST', `/admin/v1/membership/people/${id}/charter`, { grant: true, note: 'Founding supporter' });
    assert.match(r.body.charterNo, /^QC-\d{4}$/);
    assert.equal((await guest.call<EntitlementSet>('GET', '/v1/memberships/entitlements')).charter, true);
  });

  test('the dashboard counts what is real; the ledger defers prepaid membership; the export includes it', async () => {
    const d = (await admin('GET', '/admin/v1/membership/dashboard')).body;
    assert.ok(d.activePassports >= 2, JSON.stringify(d));
    assert.ok(d.revenue.yearMinor > 0);
    assert.ok(d.charterMembers >= 1);
    assert.ok(d.catalogue.active >= 6);
    const lena = (await server.db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'lena.visitor@example.com'`))[0]!.id;
    const rows = await server.db.query(`SELECT purpose FROM payments WHERE user_id = $1 AND status = 'paid'`, [lena]);
    assert.equal(rows[0]?.purpose, 'membership_pass');
    const guest = server.client();
    await guest.createGuestAccount({ fullName: 'Exporting Guest', email: 'export.guest@example.com' });
    const b = await guest.call<{ membershipId: string }>('POST', '/v1/memberships/purchase', { productId: byKey('passport-explorer').id, startDate: today() });
    await guest.call('POST', `/v1/memberships/${b.membershipId}/pay`);
    const data = await guest.call<Record<string, unknown[]>>('GET', '/v1/guest/data-export');
    assert.ok((data.quintaraMemberships ?? []).length >= 1);
    assert.ok((data.lifestyleCredits ?? []).length >= 1);
  });
});

describe('QÉRA and the ledger', () => {
  test('QÉRA explains the membership it sees, and never offers to change it', async () => {
    const lena = server.client();
    await lena.signIn({ email: 'lena.visitor@example.com' }).catch(() => undefined);
    const g = server.client();
    await g.createGuestAccount({ fullName: 'Quinn Passport', email: 'quinn.passport@example.com' });
    const b = await g.call<{ membershipId: string }>('POST', '/v1/memberships/purchase', { productId: byKey('passport-nomad').id, startDate: today() });
    await g.call('POST', `/v1/memberships/${b.membershipId}/pay`);
    const reply = (await g.sendQeraMessage('What does my membership include?')).messages.at(-1)!.text;
    assert.match(reply, /Passport Nomad/);
    assert.match(reply, /lifestyle credits/);
    assert.match(reply, /cannot change a membership or take payment/);
  });

  test('a 90-day Passport is deferred and recognised over three months', async () => {
    const { syncLedger } = await import('../src/finance/ledger.ts');
    const g = server.client();
    await g.createGuestAccount({ fullName: 'Rhea Resident', email: 'rhea.resident@example.com' });
    const b = await g.call<{ membershipId: string; paymentId: string }>('POST', '/v1/memberships/purchase', { productId: byKey('passport-resident').id, startDate: today() });
    await g.call('POST', `/v1/memberships/${b.membershipId}/pay`);
    await syncLedger(server.db);
    const lines = await server.db.query(`SELECT a.code, l.credit_minor FROM fin_journals j JOIN fin_lines l ON l.journal_id = j.id JOIN fin_accounts a ON a.id = l.account_id WHERE j.source = 'payment' AND j.source_ref = $1`, [b.paymentId]);
    assert.ok(lines.some((l) => l.code === '2300' && Number(l.credit_minor) > 0), JSON.stringify(lines));
  });
});
