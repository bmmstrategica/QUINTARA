/**
 * The Quintara Partnership Network, end to end: an organisation registers without membership, proposes a partnership
 * with documents, and follows it in the Partner Portal; Quintara assesses it (QÉRA scores it, never decides), runs due
 * diligence, negotiates, and management approves; the agreement is signed, the partnership goes live with its partner
 * record and tools, Finance records revenue once (with commission), and the executive analytics and reports add up.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ApiError } from '@quintara/api-client';
import { assessPartnership, PN_DEFAULT_WEIGHTS } from '@quintara/domain';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';

const fails = (code: string) => (error: unknown) => error instanceof ApiError && error.code === code;
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');

let s: TestServer;
type Call = Awaited<ReturnType<TestServer['staff']>>;
let dealmaker: Call, ceo: Call, finance: Call, dealmakerId: string;

async function staffWith(email: string, role: string, name: string) {
  const id = (await s.db.query<{ id: string }>(`INSERT INTO users (email, status) VALUES ($1, 'active') RETURNING id`, [email]))[0]!.id;
  await s.db.query('INSERT INTO user_roles (user_id, role_key) VALUES ($1, $2)', [id, role]);
  await s.db.query('INSERT INTO staff_accounts (user_id, full_name, title) VALUES ($1, $2, $3)', [id, name, role]);
  return { call: await s.staff(email), userId: id };
}
const guest = async (email: string, fullName: string) => { const api = s.client(); await api.createGuestAccount({ fullName, email }); return api; };
const org = {
  name: 'Atlantic House Hotels', description: 'A boutique group of five-star luxury hotels and private villas on the Atlantic Seaboard, with award-winning fine dining, a heritage wine estate and a curated wellness spa. We welcome discerning guests from around the world and are known for bespoke, refined hospitality.',
  industry: 'Hospitality', registrationNo: '2015/123456/07', country: 'South Africa', city: 'Cape Town', markets: ['Cape Town', 'Johannesburg', 'London'], website: 'https://atlantichouse.example',
  socials: { instagram: '@atlantichouse' }, repName: 'Lerato Mokoena', repTitle: 'Commercial Director', repEmail: 'lerato@atlantichouse.example', repPhone: '+27 21 000 0000',
};
const proposal = {
  title: 'Member privileges and signature dinners', categories: ['lifestyle_hospitality', 'member_benefits'],
  reasons: 'Quintara members are exactly the guests we wish to welcome, and we share a commitment to refined hospitality.',
  proposal: 'Preferential rates, complimentary upgrades and priority bookings for members across our portfolio, with four signature dinners a year.',
  valueForMembers: 'Members receive exclusive preferential rates of 15% off, complimentary room upgrades, early access to new villas, private dining in our wine cellar and a reserved allocation of suites over the festive season, booked through the concierge.',
  expectations: 'Featured placement in the app and a quarterly review.',
  commercialStructure: 'A 10% booking commission on member stays, and a sponsorship fee for the signature dinners.',
  budgetMinor: 30_000_000, startOn: '2027-03-01', outcomes: '200 member nights in the first year; 4 dinners; a satisfaction score above 9.',
};

before(async () => {
  s = await startServer();
  const d = await staffWith('dealmaker@example.com', 'partnerships', 'Sizwe Dealmaker');
  dealmaker = d.call; dealmakerId = d.userId;
  ceo = (await staffWith('ceo@example.com', 'ceo', 'Ayanda CEO')).call;
  finance = (await staffWith('finance@example.com', 'finance', 'Fatima Finance')).call;
});
after(async () => { await s.close(); });

describe('QÉRA’s assessment', () => {
  test('a weighted score out of 100 with its evidence; a thin application scores low and lists what is missing', () => {
    const base = { quintaraCities: ['Cape Town'], categoryNames: { lifestyle_hospitality: 'Lifestyle & Hospitality' }, documents: [{ kind: 'company_profile' }, { kind: 'proposal' }] };
    const strong = assessPartnership({ ...base, org: { ...org, vatNo: '' } as never, proposal: proposal as never }, PN_DEFAULT_WEIGHTS, new Date('2026-12-01'));
    assert.ok(strong.score >= 70, `strong ${strong.score}`);
    assert.equal(strong.criteria.reduce((sum, c) => sum + c.weight, 0), 100);
    assert.ok(strong.criteria.every((c) => c.evidence.length));
    assert.match(strong.disclaimer, /not a decision/);
    const thin = assessPartnership({ ...base, documents: [], org: { name: 'X Co', description: '', industry: '', registrationNo: '', country: 'South Africa', city: '', markets: [], website: '', socials: {}, repName: 'A B', repTitle: '' }, proposal: { title: 'Idea', categories: ['other_commercial'], reasons: '', proposal: 'An idea.', valueForMembers: '', expectations: 'Exclusivity', commercialStructure: '', budgetMinor: null, startOn: null, outcomes: '' } });
    assert.ok(thin.score < 25, `thin ${thin.score}`);
    assert.ok(thin.missing.length >= 5);
    assert.ok(thin.risks.some((r) => /exclusivity/.test(r)));
    // The weights are configurable: putting everything on revenue changes the score.
    assert.notEqual(assessPartnership({ ...base, org: org as never, proposal: proposal as never }, { brand: 0, member_value: 0, revenue: 100, strategic: 0, scalability: 0, feasibility: 0 }).score, strong.score);
  });
});

describe('the Partnership Network', () => {
  let partner: Awaited<ReturnType<typeof guest>>;
  let appId = '';
  let orgId = '';

  test('public: the network and its eight categories, open to everyone', async () => {
    const r = await s.client().call<{ categories: { key: string }[] }>('GET', '/v1/partnerships');
    assert.equal(r.categories.length, 8);
  });

  test('registration without membership, with privacy consent; registration is not approval', async () => {
    partner = await guest('lerato@atlantichouse.example', 'Lerato Mokoena');
    const empty = await partner.call<{ organisation: null }>('GET', '/v1/partnerships/portal');
    assert.equal(empty.organisation, null);
    await assert.rejects(partner.call('PUT', '/v1/partnerships/organisation', org), fails('validation'));
    const r = await partner.call<{ id: string; created: boolean }>('PUT', '/v1/partnerships/organisation', { ...org, privacyConsent: true });
    assert.ok(r.created); orgId = r.id;
    const p = await partner.call<{ organisation: { status: string }; approved: boolean; partnership: unknown; notifications: unknown[] }>('GET', '/v1/partnerships/portal');
    assert.equal(p.organisation.status, 'registered');
    assert.equal(p.approved, false);
    assert.equal(p.partnership, null);
    assert.ok(p.notifications.length >= 1);
  });

  test('a proposal is saved as a draft, documents are checked and sealed, and submission needs everything', async () => {
    const d = await partner.call<{ id: string; number: string }>('POST', '/v1/partnerships/applications', { title: 'Member privileges', categories: ['lifestyle_hospitality'] });
    appId = d.id;
    assert.match(d.number, /^PN-\d{4}-\d{4}$/);
    await assert.rejects(partner.call('PATCH', `/v1/partnerships/applications/${appId}`, { categories: ['made_up'] }), fails('validation'));
    await assert.rejects(partner.call('POST', `/v1/partnerships/applications/${appId}/submit`, { privacyConsent: true }), fails('validation'));
    await partner.call('PATCH', `/v1/partnerships/applications/${appId}`, proposal);
    // Documents: a real PDF is accepted; a file pretending to be a PDF, or an executable type, is not.
    await assert.rejects(partner.call('POST', '/v1/partnerships/documents', { applicationId: appId, kind: 'proposal', title: 'Fake', fileName: 'x.pdf', mime: 'application/pdf', data: Buffer.from('MZ not a pdf').toString('base64') }), fails('validation'));
    await assert.rejects(partner.call('POST', '/v1/partnerships/documents', { kind: 'other', title: 'Script', fileName: 'x.exe', mime: 'application/x-msdownload', data: pdf }), fails('validation'));
    await partner.call('POST', '/v1/partnerships/documents', { applicationId: appId, kind: 'proposal', title: 'Our proposal', fileName: 'proposal.pdf', mime: 'application/pdf', data: pdf });
    await partner.call('POST', '/v1/partnerships/documents', { kind: 'company_profile', title: 'Company profile', fileName: 'profile.pdf', mime: 'application/pdf', data: pdf });
    const sealed = (await s.db.query<{ sealed: Uint8Array }>('SELECT sealed FROM pn_documents LIMIT 1'))[0]!;
    assert.ok(!Buffer.from(sealed.sealed).toString().includes('%PDF'), 'documents are encrypted at rest');
    await assert.rejects(partner.call('POST', `/v1/partnerships/applications/${appId}/submit`, {}), fails('validation'));
    const r = await partner.call<{ stage: string }>('POST', `/v1/partnerships/applications/${appId}/submit`, { privacyConsent: true });
    assert.equal(r.stage, 'submitted');
    await assert.rejects(partner.call('PATCH', `/v1/partnerships/applications/${appId}`, { title: 'Changed' }), fails('conflict'));
  });

  test('another account sees none of it; a member is not staff', async () => {
    const other = await guest('someone@else.example', 'Some One');
    await assert.rejects(other.call('POST', `/v1/partnerships/applications/${appId}/withdraw`), fails('not_found'));
    const doc = (await s.db.query<{ id: string }>('SELECT id FROM pn_documents LIMIT 1'))[0]!.id;
    await assert.rejects(other.call('GET', `/v1/partnerships/documents/${doc}`), fails('not_found'));
    const member = await s.staff('thandi@example.com');
    assert.ok([401, 403].includes((await member('GET', '/admin/v1/partnerships/applications')).status));
  });

  test('the team works the pipeline: assessment, a request for information, due diligence and negotiation', async () => {
    const list = await dealmaker('GET', '/admin/v1/partnerships/applications');
    assert.equal(list.status, 200);
    assert.equal(list.body.applications.length, 1);
    const detail = (await dealmaker('GET', `/admin/v1/partnerships/applications/${appId}`)).body;
    assert.ok(detail.application.qeraScore >= 60, `score ${detail.application.qeraScore}`);
    assert.ok(detail.application.qeraAssessment.brief.includes('Atlantic House Hotels'));
    assert.equal(detail.documents.length, 2);

    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/stage`, { to: 'negotiation' })).status, 409, 'no skipping stages');
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/stage`, { to: 'under_review' })).status, 200);
    assert.equal((await dealmaker('PATCH', `/admin/v1/partnerships/applications/${appId}`, { managerId: dealmakerId, estimatedValueMinor: 50_000_000, probability: 60 })).status, 200);

    // A request for information reaches the partner, who answers; internal notes never do.
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/messages`, { kind: 'info_request', body: 'Please share last year’s occupancy figures.' })).status, 200);
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/messages`, { kind: 'note', body: 'Strong brand; check the spa licence.' })).status, 200);
    let portal = await partner.call<{ applications: { infoRequested: string | null; stageLabel: string }[]; messages: { body: string }[] }>('GET', '/v1/partnerships/portal');
    assert.match(portal.applications[0]!.infoRequested!, /occupancy/);
    assert.ok(!portal.messages.some((m) => /spa licence/.test(m.body)), 'internal notes stay internal');
    await partner.call('POST', `/v1/partnerships/applications/${appId}/answer`, { body: 'Occupancy was 82%; the figures are attached.' });
    portal = await partner.call('GET', '/v1/partnerships/portal');
    assert.equal(portal.applications[0]!.infoRequested, null);

    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/stage`, { to: 'due_diligence' })).status, 200);
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/stage`, { to: 'negotiation' })).status, 200);
    const opp = (await s.db.query<{ opportunity_id: string | null }>('SELECT opportunity_id FROM pn_applications WHERE id = $1', [appId]))[0]!;
    assert.ok(opp.opportunity_id, 'negotiation opens the Dealmaker’s pipeline entry');
    // Management approval waits for due diligence.
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/stage`, { to: 'management_approval' })).status, 409);
    for (const item of detail.checklist) assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/due-diligence`, { item, done: true, note: 'Checked.' })).status, 200);
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/stage`, { to: 'management_approval' })).status, 200);
    // A meeting, proposed by the team and confirmed by the partner.
    const m = await dealmaker('POST', '/admin/v1/partnerships/meetings', { applicationId: appId, title: 'Discovery meeting', startsAt: '2027-01-12T09:00:00+02:00', location: 'Quintara House' });
    assert.equal(m.status, 200);
    await partner.call('POST', `/v1/partnerships/meetings/${m.body.id}/respond`, { accept: true });
  });

  test('only management approves; QÉRA and the relationship manager cannot', async () => {
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/decision`, { decision: 'approved' })).status, 403);
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/stage`, { to: 'active' })).status, 409);
    const r = await ceo('POST', `/admin/v1/partnerships/applications/${appId}/decision`, { decision: 'approved', note: 'A strong fit.' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const app = (await s.db.query<{ stage: string; decision: string }>('SELECT stage, decision FROM pn_applications WHERE id = $1', [appId]))[0]!;
    assert.deepEqual(app, { stage: 'contracting', decision: 'approved' });
  });

  test('contracting to an active partnership: one partner identity with the partner tools', async () => {
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/stage`, { to: 'active' })).status, 409, 'not without a signed agreement');
    const t = await dealmaker('POST', `/admin/v1/partnerships/organisations/${orgId}/terms`, { applicationId: appId, kind: 'booking_commission', ratePct: 10, frequency: 'per_booking' });
    assert.equal(t.status, 200);
    const g = await dealmaker('POST', `/admin/v1/partnerships/organisations/${orgId}/agreements`, { applicationId: appId, title: 'Partnership agreement 2027', startsOn: '2027-03-01', endsOn: '2027-12-31', contractedValueMinor: 40_000_000, status: 'signed' });
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${appId}/stage`, { to: 'active' })).status, 200);
    const o = (await s.db.query<{ status: string; partner_id: string }>('SELECT status, partner_id FROM pn_organisations WHERE id = $1', [orgId]))[0]!;
    assert.equal(o.status, 'approved');
    assert.ok(o.partner_id);
    const portalUser = await s.db.query('SELECT 1 FROM partner_portal_users WHERE partner_id = $1', [o.partner_id]);
    assert.equal(portalUser.length, 1, 'the same account opens the partner tools');
    const p = await partner.call<{ approved: boolean; partnership: { agreements: unknown[]; terms: { label: string }[] } }>('GET', '/v1/partnerships/portal');
    assert.ok(p.approved);
    assert.equal(p.partnership.agreements.length, 1);
    assert.equal(p.partnership.terms[0]!.label, 'Booking commission');
  });

  test('Finance records revenue once, in the Commercial ledger; the analytics keep estimates, contracts and money apart', async () => {
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/organisations/${orgId}/money`, { applicationId: appId, status: 'received', kind: 'booking_commission', description: 'December commissions', amountMinor: 1_200_000, onDate: new Date().toISOString().slice(0, 10) })).status, 403);
    const r = await finance('POST', `/admin/v1/partnerships/organisations/${orgId}/money`, { applicationId: appId, status: 'received', kind: 'booking_commission', description: 'December commissions', amountMinor: 1_200_000, onDate: new Date().toISOString().slice(0, 10) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.comRevenueId);
    assert.equal((await s.db.query('SELECT 1 FROM com_revenue WHERE id = $1', [r.body.comRevenueId])).length, 1);

    const res0 = await finance('GET', '/admin/v1/partnerships/analytics');
    assert.equal(res0.status, 200, JSON.stringify(res0.body));
    const a = res0.body;
    assert.equal(a.kpis.active, 1);
    assert.equal(a.kpis.approved, 1);
    assert.equal(a.kpis.conversionRate, 1);
    assert.equal(a.kpis.realisedRevenueMinor, 1_200_000);
    assert.equal(a.kpis.contractedMinor, 40_000_000);
    assert.equal(a.kpis.estimatedPipelineMinor, 0, 'an active partnership is no longer pipeline');
    const cat = (await finance('GET', '/admin/v1/partnerships/analytics?category=maison_retail')).body;
    assert.equal(cat.kpis.realisedRevenueMinor, 0);
    for (const f of ['pdf', 'xlsx', 'csv']) {
      const res = await s.app.inject({ method: 'GET', url: `/admin/v1/partnerships/report.${f}`, headers: { cookie: (await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email: 'finance@example.com' } })).cookies.map((c) => `${c.name}=${c.value}`).join('; ') } });
      assert.equal(res.statusCode, 200, f);
      assert.ok(res.rawPayload.length > 100);
    }
  });

  test('declining needs a reason; the applicant is told kindly; the weights must add up to 100', async () => {
    const d = await partner.call<{ id: string }>('POST', '/v1/partnerships/applications', { ...proposal, title: 'A pop-up at Maison', categories: ['maison_retail'] });
    await partner.call('POST', `/v1/partnerships/applications/${d.id}/submit`, { privacyConsent: true });
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${d.id}/stage`, { to: 'rejected' })).status, 422);
    assert.equal((await dealmaker('POST', `/admin/v1/partnerships/applications/${d.id}/stage`, { to: 'rejected', note: 'Not this season.' })).status, 200);
    const p = await partner.call<{ applications: { id: string; stageLabel: string }[] }>('GET', '/v1/partnerships/portal');
    assert.equal(p.applications.find((x) => x.id === d.id)!.stageLabel, 'Not progressed');
    assert.equal((await dealmaker('PUT', '/admin/v1/partnerships/settings', { weights: { brand: 50 } })).status, 422);
    assert.equal((await dealmaker('PUT', '/admin/v1/partnerships/settings', { weights: { brand: 20, member_value: 30 } })).status, 200);
    assert.equal((await dealmaker('PUT', '/admin/v1/partnerships/categories/wellness', { name: 'Wellness Partnerships', active: true })).status, 200);
    assert.equal((await s.client().call<{ categories: unknown[] }>('GET', '/v1/partnerships')).categories.length, 9);
  });
});
