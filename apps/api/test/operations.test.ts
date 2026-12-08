/**
 * The Founding Operations Team: the organigram and job descriptions, South African payroll prepared by one person and
 * authorised by another (and posted to the Finance Centre), leave decided by the line manager, each role seeing only
 * its own dashboards, experience planning with budget approval, the commercial pipeline with executive sign-off and
 * commission paid through payroll, technology releases, QÉRA drafts that need a person, and the branded documents.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annualIncomeTax, monthlyPay, SA_TAX_2025, staffingBudget } from '@quintara/domain';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';

async function staffWith(s: TestServer, email: string, role: string, name: string) {
  const id = (await s.db.query<{ id: string }>(`INSERT INTO users (email, status) VALUES ($1, 'active') RETURNING id`, [email]))[0]!.id;
  await s.db.query('INSERT INTO user_roles (user_id, role_key) VALUES ($1, $2)', [id, role]);
  await s.db.query('INSERT INTO staff_accounts (user_id, full_name, title) VALUES ($1, $2, $3)', [id, name, role]);
  return { call: await s.staff(email), userId: id };
}

async function employ(s: TestServer, hr: Awaited<ReturnType<TestServer['staff']>>, email: string, name: string, title: string, department: string, managerId: string | null = null) {
  const r = await hr('POST', '/admin/v1/hr/employees', { fullName: name, email, title, department, startDate: '2026-11-01', managerId, salary: { amountMinor: 2_000_000, period: 'month' }, generateContract: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id as string;
}

test('the payroll arithmetic: R20,000 a month under the SARS tables', () => {
  assert.equal(Math.round(annualIncomeTax(240_000, SA_TAX_2025) * 100) / 100, 26_197);
  const f = monthlyPay(2_000_000, SA_TAX_2025);
  assert.deepEqual([f.payeMinor, f.uifEmployeeMinor, f.uifEmployerMinor, f.sdlMinor, f.netMinor, f.employerCostMinor], [218_308, 17_712, 17_712, 20_000, 1_763_980, 2_037_712]);
  const b = staffingBudget(SA_TAX_2025);
  assert.equal(b.monthly.grossMinor, 8_000_000);
  assert.equal(b.annual.grossMinor, 96_000_000);
  assert.equal(b.monthly.employerCostMinor, 8_150_848);
  assert.equal(b.annual.employerCostMinor, 97_810_176);
  assert.ok(b.sdlLiable);
  // Below the UIF ceiling the contribution is 1% of pay; below the SDL threshold there is no SDL.
  const small = monthlyPay(1_000_000, SA_TAX_2025, { sdlLiable: false });
  assert.equal(small.uifEmployeeMinor, 10_000);
  assert.equal(small.sdlMinor, 0);
});

test('organigram, payroll with two signatures, payslips, leave and what each role sees', async () => {
  const s = await startServer();
  try {
    const hr = (await staffWith(s, 'hr@example.com', 'hr', 'Naledi HR')).call;
    const ceo = (await staffWith(s, 'ceo@example.com', 'ceo', 'Ayanda CEO')).call;
    const ops = await staffWith(s, 'ops@example.com', 'operations', 'Sipho Operator');
    const deal = await staffWith(s, 'deal@example.com', 'partnerships', 'Lindiwe Dealmaker');
    const host = await staffWith(s, 'host@example.com', 'member_experiences', 'Zanele Host');
    const tech = await staffWith(s, 'tech@example.com', 'technology', 'Kagiso Innovator');

    // The organigram: executive management, brand, and the four positions with their personas and reporting lines.
    const org = (await ops.call('GET', '/admin/v1/ops/organigram')).body;
    assert.equal(org.positions.length, 6);
    const hostPos = org.positions.find((p: { key: string }) => p.key === 'membership_experiences_manager');
    assert.equal(hostPos.reportsTo, 'head_operations');
    assert.equal(hostPos.persona, 'The Host');
    assert.equal(org.positions.find((p: { key: string }) => p.key === 'head_partnerships').dottedTo, 'head_operations');
    assert.equal(org.positions.find((p: { key: string }) => p.key === 'technology_manager').pathway, 'Chief Technology Officer (CTO)');
    // The job descriptions are seeded in Admin & HR, in full.
    const jobs = (await hr('GET', '/admin/v1/hr/jobs')).body;
    const tj = jobs.find((j: { title: string }) => j.title === 'Technology & Product Manager');
    assert.ok(tj.responsibilities.length > 40);
    assert.ok(tj.responsibilities.some((r: string) => r.includes('Paystack')));

    // Employees in the positions, linked to their console accounts.
    const opsEmp = await employ(s, hr, 'ops@example.com', 'Sipho Operator', 'Head of Operations & Administration', 'Operations & Corporate Administration');
    const hostEmp = await employ(s, hr, 'host@example.com', 'Zanele Host', 'Membership & Experiences Manager', 'Membership & Experiences', opsEmp);
    const dealEmp = await employ(s, hr, 'deal@example.com', 'Lindiwe Dealmaker', 'Head of Partnerships & Business Development', 'Commercial & Strategic Partnerships');
    await employ(s, hr, 'tech@example.com', 'Kagiso Innovator', 'Technology & Product Manager', 'Technology, Product & Innovation');
    assert.equal((await hr('PATCH', '/admin/v1/ops/positions/membership_experiences_manager', { employeeId: hostEmp })).status, 200);
    assert.equal((await ops.call('GET', '/admin/v1/ops/organigram')).body.positions.find((p: { key: string }) => p.key === 'membership_experiences_manager').holder, 'Zanele Host');

    // Each role sees its own dashboard and not the others'.
    assert.equal((await ops.call('GET', '/admin/v1/ops/operations')).status, 200);
    assert.equal((await deal.call('GET', '/admin/v1/ops/commercial')).status, 200);
    assert.equal((await host.call('GET', '/admin/v1/ops/experiences')).status, 200);
    assert.equal((await tech.call('GET', '/admin/v1/ops/technology')).status, 200);
    assert.equal((await deal.call('GET', '/admin/v1/ops/technology')).status, 403);
    assert.equal((await tech.call('GET', '/admin/v1/ops/commercial')).status, 403);
    assert.equal((await host.call('GET', '/admin/v1/ops/operations')).status, 403);
    assert.equal((await deal.call('GET', '/admin/v1/hr/payroll/batches')).status, 403);
    assert.equal((await host.call('GET', '/admin/v1/hr/employees')).status, 403);
    // The Head of Partnerships can win and manage corporate accounts.
    assert.equal((await deal.call('GET', '/admin/v1/membership/corporate')).status, 200);

    // Commission: proposed by HR, approved by executive management; revenue recorded by Operations, not by the earner.
    const plan = await hr('POST', '/admin/v1/ops/commission-plans', { employeeId: dealEmp, rates: { sponsorship: 5, partnership: 3 }, effectiveFrom: '2026-11-01' });
    assert.equal(plan.status, 200, JSON.stringify(plan.body));
    assert.equal((await hr('POST', `/admin/v1/ops/commission-plans/${plan.body.id}/approve`)).status, 403);
    assert.equal((await ceo('POST', `/admin/v1/ops/commission-plans/${plan.body.id}/approve`)).status, 200);
    const opp = await deal.call('POST', '/admin/v1/ops/opportunities', { name: 'Delaire Graff Estate', kind: 'sponsorship', sector: 'estate', city: 'Stellenbosch', valueMinor: 25_000_000, probability: 60, memberBenefit: 'Private cellar tasting' });
    assert.equal(opp.status, 200, JSON.stringify(opp.body));
    assert.equal((await deal.call('PATCH', `/admin/v1/ops/opportunities/${opp.body.id}`, { stage: 'won' })).status, 403);
    assert.equal((await deal.call('PATCH', `/admin/v1/ops/opportunities/${opp.body.id}`, { stage: 'awaiting_approval' })).status, 200);
    assert.equal((await ceo('POST', `/admin/v1/ops/opportunities/${opp.body.id}/decision`, { decision: 'approve' })).status, 200);
    assert.equal((await deal.call('GET', `/admin/v1/ops/opportunities/${opp.body.id}`)).body.stage, 'won');
    assert.equal((await deal.call('POST', '/admin/v1/ops/revenue', { opportunityId: opp.body.id, kind: 'sponsorship', description: 'Sponsorship, first instalment', receivedOn: '2026-11-15', amountMinor: 10_000_000 })).status, 403);
    const rev = await ops.call('POST', '/admin/v1/ops/revenue', { opportunityId: opp.body.id, kind: 'sponsorship', description: 'Sponsorship, first instalment', receivedOn: '2026-11-15', amountMinor: 10_000_000 });
    assert.equal(rev.status, 200, JSON.stringify(rev.body));
    assert.equal(rev.body.commissionMinor, 500_000);

    // Payroll: the tax table must be confirmed; the preparer cannot authorise.
    const batch = await ops.call('POST', '/admin/v1/hr/payroll/batches', { period: '2026-11', payDate: '2026-11-25' });
    assert.equal(batch.status, 200, JSON.stringify(batch.body));
    let b = (await ops.call('GET', `/admin/v1/hr/payroll/batches/${batch.body.id}`)).body;
    assert.equal(b.headcount, 4);
    const opsSlip = b.slips.find((x: { name: string }) => x.name === 'Sipho Operator');
    assert.deepEqual([opsSlip.gross, opsSlip.paye, opsSlip.uifEmployee, opsSlip.net, opsSlip.employerCost], [2_000_000, 218_308, 17_712, 1_763_980, 2_037_712]);
    // The commission is in the Dealmaker's pay this month.
    const dealSlip = b.slips.find((x: { name: string }) => x.name === 'Lindiwe Dealmaker');
    assert.equal(dealSlip.commission, 500_000);
    assert.equal(dealSlip.gross, 2_500_000);
    assert.equal((await ops.call('POST', `/admin/v1/hr/payroll/batches/${batch.body.id}/submit`)).status, 200);
    assert.equal((await ops.call('POST', `/admin/v1/hr/payroll/batches/${batch.body.id}/authorise`)).status, 403);
    const early = await ceo('POST', `/admin/v1/hr/payroll/batches/${batch.body.id}/authorise`);
    assert.equal(early.status, 409);
    assert.match(early.body.error?.message ?? JSON.stringify(early.body), /confirmed/);
    assert.equal((await ceo('POST', '/admin/v1/hr/payroll/tax-years/2026/27/verify')).status, 200);
    assert.equal((await ceo('POST', `/admin/v1/hr/payroll/batches/${batch.body.id}/authorise`)).status, 200);
    b = (await ops.call('GET', `/admin/v1/hr/payroll/batches/${batch.body.id}`)).body;
    assert.equal(b.status, 'authorised');
    assert.ok(b.financeRunId);
    const run = (await s.db.query<{ gross_minor: string; status: string }>(`SELECT r.gross_minor::text, j.status FROM fin_payroll_runs r JOIN fin_journals j ON j.id = r.journal_id WHERE r.id = $1`, [b.financeRunId]))[0]!;
    assert.equal(Number(run.gross_minor), 8_500_000);
    assert.equal(run.status, 'submitted');
    assert.equal((await s.db.query(`SELECT 1 FROM com_revenue WHERE payslip_id IS NOT NULL`)).length, 1);

    // Each employee sees their own payslip, and only theirs.
    const mine = (await host.call('GET', '/admin/v1/me/workspace')).body;
    assert.equal(mine.employee.name, 'Zanele Host');
    assert.equal(mine.payslips.length, 1);
    assert.equal(mine.position.persona, 'The Host');
    const hostSlipId = mine.payslips[0].id;
    const file = await s.app.inject({ method: 'GET', url: `/admin/v1/hr/payroll/payslips/${hostSlipId}/pdf`, headers: { cookie: (await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email: 'host@example.com' } })).cookies.map((c) => `${c.name}=${c.value}`).join('; ') } });
    assert.equal(file.statusCode, 200);
    assert.ok(file.rawPayload.subarray(0, 4).toString() === '%PDF');
    assert.equal((await tech.call('GET', `/admin/v1/hr/payroll/payslips/${hostSlipId}/pdf`)).status, 404);

    // Leave: the employee asks, their line manager decides, a colleague cannot.
    const leave = await host.call('POST', '/admin/v1/hr/leave', { kind: 'annual', startsOn: '2026-12-14', endsOn: '2026-12-18', days: 5, reason: 'Family' });
    assert.equal(leave.status, 200, JSON.stringify(leave.body));
    assert.equal((await host.call('POST', `/admin/v1/hr/leave/${leave.body.id}/decision`, { decision: 'approved' })).status, 403);
    assert.equal((await tech.call('POST', `/admin/v1/hr/leave/${leave.body.id}/decision`, { decision: 'approved' })).status, 403);
    assert.equal((await ops.call('GET', '/admin/v1/me/workspace')).body.teamLeave.length, 1);
    assert.equal((await ops.call('POST', `/admin/v1/hr/leave/${leave.body.id}/decision`, { decision: 'approved' })).status, 200);
    assert.equal((await host.call('GET', '/admin/v1/me/workspace')).body.leaveBalance.remaining, 10);
    assert.equal((await host.call('POST', '/admin/v1/hr/leave', { kind: 'annual', startsOn: '2026-12-21', endsOn: '2027-01-08', days: 14 })).status, 400);

    // Appraisal: the manager writes and shares it, the employee acknowledges, HR finalises.
    const ap = await ops.call('POST', '/admin/v1/hr/appraisals', { employeeId: hostEmp, period: '2026-PROBATION', rating: 4, strengths: 'A natural host.' });
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    assert.equal((await host.call('GET', '/admin/v1/me/workspace')).body.appraisals.length, 0);
    assert.equal((await ops.call('POST', `/admin/v1/hr/appraisals/${ap.body.id}/move`, { action: 'share' })).status, 200);
    assert.equal((await hr('POST', `/admin/v1/hr/appraisals/${ap.body.id}/move`, { action: 'finalise' })).status, 409);
    assert.equal((await host.call('POST', `/admin/v1/hr/appraisals/${ap.body.id}/move`, { action: 'acknowledge', comment: 'Thank you.' })).status, 200);
    assert.equal((await hr('POST', `/admin/v1/hr/appraisals/${ap.body.id}/move`, { action: 'finalise' })).status, 200);

    // Onboarding: the checklist, with the employee ticking their own steps.
    assert.equal((await hr('POST', `/admin/v1/hr/employees/${hostEmp}/lifecycle`, { kind: 'onboarding' })).status, 200);
    const steps = (await host.call('GET', '/admin/v1/me/workspace')).body.onboarding;
    assert.ok(steps.length >= 8);
    const own = steps.find((x: { owner: string }) => x.owner === 'employee');
    const notOwn = steps.find((x: { owner: string }) => x.owner === 'hr');
    assert.equal((await host.call('PATCH', `/admin/v1/hr/lifecycle/${own.id}`, { done: true })).status, 200);
    assert.equal((await host.call('PATCH', `/admin/v1/hr/lifecycle/${notOwn.id}`, { done: true })).status, 403);
  } finally {
    await s.close();
  }
});

test('experiences, technology releases, QÉRA drafts and the branded documents', async () => {
  const s = await startServer();
  try {
    const ceo = (await staffWith(s, 'ceo@example.com', 'ceo', 'Ayanda CEO')).call;
    const ops = (await staffWith(s, 'ops@example.com', 'operations', 'Sipho Operator')).call;
    const host = (await staffWith(s, 'host@example.com', 'member_experiences', 'Zanele Host')).call;
    const tech = (await staffWith(s, 'tech@example.com', 'technology', 'Kagiso Innovator')).call;
    const x = (await s.db.query<{ id: string }>(`SELECT e.id FROM experiences e JOIN experience_bookings b ON b.experience_id = e.id AND b.status = 'confirmed' LIMIT 1`))[0]!.id;
    await s.db.query(`UPDATE experiences SET starts_at = now() + interval '20 days' WHERE id = $1`, [x]);

    // Planning: the default checklist; committing money waits for an approved budget; the planner cannot approve it.
    assert.equal((await host('PUT', `/admin/v1/ops/experiences/${x}/plan`, { concept: 'An evening in the cellar', stage: 'planning', budgetMinor: 1_500_000 })).status, 200);
    let plan = (await host('GET', `/admin/v1/ops/experiences/${x}`)).body;
    assert.ok(plan.checklist.length >= 12);
    const sup = await host('POST', `/admin/v1/ops/experiences/${x}/suppliers`, { name: 'Cellar Kitchen', kind: 'catering', status: 'quoted' });
    assert.equal(sup.status, 200, JSON.stringify(sup.body));
    const line = await host('POST', `/admin/v1/ops/experiences/${x}/budget`, { category: 'catering', description: 'Five-course dinner', supplierId: sup.body.id, estimateMinor: 900_000 });
    assert.equal(line.status, 200);
    assert.equal((await host('PATCH', `/admin/v1/ops/experiences/${x}/budget/${line.body.id}`, { status: 'committed' })).status, 409);
    assert.equal((await host('POST', `/admin/v1/ops/experiences/${x}/approve-budget`)).status, 403);
    assert.equal((await ops('POST', `/admin/v1/ops/experiences/${x}/approve-budget`)).status, 200);
    assert.equal((await host('PATCH', `/admin/v1/ops/experiences/${x}/budget/${line.body.id}`, { status: 'committed' })).status, 200);
    // Above the Head of Operations' limit, executive management approves.
    assert.equal((await host('PUT', `/admin/v1/ops/experiences/${x}/plan`, { budgetMinor: 6_000_000 })).status, 200);
    assert.equal((await ops('POST', `/admin/v1/ops/experiences/${x}/approve-budget`)).status, 403);
    assert.equal((await ceo('POST', `/admin/v1/ops/experiences/${x}/approve-budget`)).status, 200);

    // Seating and guest relations.
    const table = await host('POST', `/admin/v1/ops/experiences/${x}/tables`, { name: 'Table one', seats: 2 });
    plan = (await host('GET', `/admin/v1/ops/experiences/${x}`)).body;
    const guest = plan.guests.find((g: { status: string }) => g.status === 'confirmed');
    assert.equal((await host('POST', `/admin/v1/ops/experiences/${x}/seats`, { tableId: table.body.id, bookingId: guest.bookingId, seatNo: 1 })).status, 200);
    assert.equal((await host('POST', `/admin/v1/ops/experiences/${x}/seats`, { tableId: table.body.id, guestName: 'A guest of the house', seatNo: 1 })).status, 409);
    assert.equal((await host('PUT', `/admin/v1/ops/experiences/${x}/guests`, { bookingId: guest.bookingId, vip: true, dietary: 'Pescatarian', opportunity: 'partnership' })).status, 200);
    assert.equal((await host('POST', `/admin/v1/ops/experiences/${x}/feedback`, { guestName: 'Guest', rating: 5, recommend: 10 })).status, 200);

    // QÉRA drafts a guest message; it is sent only once a person approves it.
    const draft = await host('POST', '/admin/v1/ops/qera/drafts', { kind: 'guest_message', ref: `experience:${x}` });
    assert.equal(draft.status, 200, JSON.stringify(draft.body));
    assert.ok(draft.body.audienceCount >= 1);
    assert.equal((await host('PATCH', `/admin/v1/ops/qera/drafts/${draft.body.id}`, { action: 'send' })).status, 409);
    assert.equal((await tech('PATCH', `/admin/v1/ops/qera/drafts/${draft.body.id}`, { action: 'approve' })).status, 404);
    assert.equal((await host('PATCH', `/admin/v1/ops/qera/drafts/${draft.body.id}`, { action: 'approve' })).status, 200);
    const before = Number((await s.db.query<{ n: string }>(`SELECT count(*)::text AS n FROM notifications`))[0]!.n);
    const sent = await host('PATCH', `/admin/v1/ops/qera/drafts/${draft.body.id}`, { action: 'send' });
    assert.equal(sent.status, 200);
    assert.equal(Number((await s.db.query<{ n: string }>(`SELECT count(*)::text AS n FROM notifications`))[0]!.n), before + sent.body.sent);
    // The briefing is scoped to the role.
    const brief = (await host('GET', '/admin/v1/ops/qera/briefing')).body;
    assert.ok(brief.sections.some((x: { title: string }) => x.title === 'Membership & Experiences'));
    assert.ok(!brief.sections.some((x: { title: string }) => x.title === 'Commercial' || x.title === 'Technology'));
    assert.equal((await host('POST', '/admin/v1/ops/qera/drafts', { kind: 'management_report' })).status, 403);
    const report = await ops('POST', '/admin/v1/ops/qera/drafts', { kind: 'management_report' });
    assert.equal(report.status, 200, JSON.stringify(report.body));

    // Releases: tested, then approved by someone else, then deployed.
    const rel = await tech('POST', '/admin/v1/ops/releases', { title: 'Membership checkout with Paystack', systems: ['api', 'web'], risk: 'payments' });
    assert.equal(rel.status, 200);
    assert.equal((await tech('POST', `/admin/v1/ops/releases/${rel.body.id}/move`, { action: 'submit' })).status, 400);
    assert.equal((await tech('PATCH', `/admin/v1/ops/releases/${rel.body.id}`, { testsPassed: true, rollbackPlan: 'Switch the provider back to unavailable.' })).status, 200);
    assert.equal((await tech('POST', `/admin/v1/ops/releases/${rel.body.id}/move`, { action: 'submit' })).status, 200);
    assert.equal((await tech('POST', `/admin/v1/ops/releases/${rel.body.id}/move`, { action: 'approve' })).status, 403);
    assert.equal((await tech('POST', `/admin/v1/ops/releases/${rel.body.id}/move`, { action: 'deployed' })).status, 409);
    assert.equal((await ceo('POST', `/admin/v1/ops/releases/${rel.body.id}/move`, { action: 'approve' })).status, 200);
    assert.equal((await tech('POST', `/admin/v1/ops/releases/${rel.body.id}/move`, { action: 'deployed' })).status, 200);
    // Anyone on staff can report an incident; only Technology works it.
    const inc = await host('POST', '/admin/v1/ops/incidents', { kind: 'support', title: 'Check-in list slow to load', system: 'admin' });
    assert.equal(inc.status, 200);
    assert.equal((await host('PATCH', `/admin/v1/ops/incidents/${inc.body.id}`, { status: 'resolved' })).status, 403);
    assert.equal((await tech('PATCH', `/admin/v1/ops/incidents/${inc.body.id}`, { status: 'resolved', resolution: 'Index added.' })).status, 200);

    // The documents: all of them render as Quintara PDFs; the budget only for those who see payroll.
    const list = (await ops('GET', '/admin/v1/ops/documents')).body as { key: string }[];
    assert.ok(list.length >= 10);
    const signIn = async (email: string) => (await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email } })).cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const opsCookie = await signIn('ops@example.com');
    for (const d of list) {
      const r = await s.app.inject({ method: 'GET', url: `/admin/v1/ops/documents/${d.key}`, headers: { cookie: opsCookie } });
      assert.equal(r.statusCode, 200, d.key);
      assert.equal(r.rawPayload.subarray(0, 4).toString(), '%PDF', d.key);
    }
    assert.ok(!((await host('GET', '/admin/v1/ops/documents')).body as { key: string }[]).some((d) => d.key === 'budget'));
    assert.equal((await host('GET', '/admin/v1/ops/documents/budget')).status, 404);
    assert.equal((await s.app.inject({ method: 'GET', url: '/admin/v1/ops/documents/job-technology_manager', headers: { cookie: await signIn('tech@example.com') } })).statusCode, 200);
  } finally {
    await s.close();
  }
});
