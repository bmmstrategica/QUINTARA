/**
 * Admin & HR and Legal Affairs: people with job descriptions and salaries (seen only by HR managers), recruitment
 * through to hiring (which makes a draft contract of employment filled with the new person's details), tasks and
 * KPIs, contracts that cannot change once signed, and a data room whose documents are encrypted and shown by role.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync } from 'fflate';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';

async function staffWith(s: TestServer, email: string, role: string, name: string) {
  const id = (await s.db.query<{ id: string }>(`INSERT INTO users (email, status) VALUES ($1, 'active') RETURNING id`, [email]))[0]!.id;
  await s.db.query('INSERT INTO user_roles (user_id, role_key) VALUES ($1, $2)', [id, role]);
  await s.db.query('INSERT INTO staff_accounts (user_id, full_name, title) VALUES ($1, $2, $3)', [id, name, role]);
  return s.staff(email);
}
const file = async (s: TestServer, email: string, url: string) => {
  const signIn = await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email } });
  return s.app.inject({ method: 'GET', url, headers: { cookie: signIn.cookies.map((c) => `${c.name}=${c.value}`).join('; ') } });
};

test('hiring: a job description, a vacancy, a candidate hired becomes an employee with a salary and a filled draft contract', async () => {
  const s = await startServer();
  try {
    const hr = await staffWith(s, 'hr@example.com', 'hr', 'Naledi HR');
    const legal = await staffWith(s, 'counsel@example.com', 'legal', 'Thabo Counsel');
    await legal('PUT', '/admin/v1/legal/company', { legalName: 'Quintara Lifestyle (Pty) Ltd', registrationNo: '2024/123456/07', address: '1 Kloof Street, Gardens, Cape Town', signatoryName: 'Nomsa Admin', signatoryTitle: 'Director' });
    const job = await hr('POST', '/admin/v1/hr/jobs', { title: 'Experiences Manager', department: 'Experiences', reportsTo: 'Head of Experiences', purpose: 'Runs Quintara’s experiences from idea to the last guest.',
      responsibilities: ['Plan the calendar of experiences', 'Manage partners on the night'], kpis: ['Member satisfaction above 90%'], salaryMinMinor: 3_500_000, salaryMaxMinor: 4_500_000 });
    assert.equal(job.status, 200, JSON.stringify(job.body));
    const vacancy = await hr('POST', '/admin/v1/hr/vacancies', { jobId: job.body.id, title: 'Experiences Manager', department: 'Experiences', location: 'Cape Town' });
    const cand = await hr('POST', '/admin/v1/hr/candidates', { vacancyId: vacancy.body.id, fullName: 'Lwazi Dlamini', email: 'lwazi@example.com', source: 'referral', stage: 'interview', rating: 5 });
    assert.equal(cand.status, 200, JSON.stringify(cand.body));
    const hired = await hr('POST', `/admin/v1/hr/candidates/${cand.body.id}/hire`, { startDate: '2027-01-04', salary: { amountMinor: 4_000_000, period: 'month' }, idNumber: '9001015009087', address: '12 Long Street, Cape Town' });
    assert.equal(hired.status, 200, JSON.stringify(hired.body));
    assert.ok(hired.body.employeeId && hired.body.contractId);

    const rec = (await hr('GET', '/admin/v1/hr/recruitment')).body;
    assert.equal(rec.vacancies[0].status, 'filled');
    const emp = (await hr('GET', `/admin/v1/hr/employees/${hired.body.employeeId}`)).body;
    assert.equal(emp.status, 'onboarding');
    assert.equal(emp.salary.amountMinor, 4_000_000);
    assert.equal(emp.idNumber, '9001015009087');
    assert.equal(emp.contracts.length, 1);

    // The contract has the people, the job and the salary in it; nothing is left to fill except what was not given.
    const contract = (await legal('GET', `/admin/v1/legal/contracts/${hired.body.contractId}`)).body;
    for (const text of ['Quintara Lifestyle (Pty) Ltd', '2024/123456/07', 'Lwazi Dlamini', '9001015009087', 'Experiences Manager', 'R 40', 'Plan the calendar of experiences', '4 January 2027']) assert.ok(contract.body.includes(text), text);
    assert.equal(contract.status, 'draft');
    // The identity number is stored encrypted.
    const stored = (await s.db.query<{ id_number_sealed: string }>('SELECT id_number_sealed FROM hr_employees WHERE id = $1', [hired.body.employeeId]))[0]!.id_number_sealed;
    assert.ok(!stored.includes('9001015009087'));

    // Salaries and identity numbers are for HR managers only: Legal Counsel see people without them.
    const asLegal = (await legal('GET', `/admin/v1/hr/employees/${hired.body.employeeId}`)).body;
    assert.equal(asLegal.salary, null);
    assert.equal(asLegal.salaries.length, 0);
    assert.notEqual(asLegal.idNumber, '9001015009087');
    assert.equal((await legal('POST', `/admin/v1/hr/employees/${hired.body.employeeId}/salary`, { amountMinor: 1, effectiveFrom: '2027-01-01' })).status, 403);
    const content = await s.staff('content@example.com');
    assert.equal((await content('GET', '/admin/v1/hr/dashboard')).status, 403);

    // Signed: the contract's words are fixed, and the new starter becomes active.
    assert.equal((await legal('PATCH', `/admin/v1/legal/contracts/${hired.body.contractId}`, { status: 'sent' })).status, 200);
    assert.equal((await legal('PATCH', `/admin/v1/legal/contracts/${hired.body.contractId}`, { status: 'signed' })).status, 400);
    assert.equal((await legal('PATCH', `/admin/v1/legal/contracts/${hired.body.contractId}`, { status: 'signed', signedOn: '2026-12-10', signedByQuintara: 'Nomsa Admin', signedByCounterparty: 'Lwazi Dlamini' })).status, 200);
    assert.equal((await hr('GET', `/admin/v1/hr/employees/${hired.body.employeeId}`)).body.status, 'active');
    assert.equal((await legal('PATCH', `/admin/v1/legal/contracts/${hired.body.contractId}`, { body: 'Something else entirely, rewritten after signing.' })).status, 409);
    await assert.rejects(s.db.query(`UPDATE legal_contracts SET body = 'changed' WHERE id = $1`, [hired.body.contractId]), /cannot be changed/);
    const pdf = await file(s, 'counsel@example.com', `/admin/v1/legal/contracts/${hired.body.contractId}/pdf`);
    assert.equal(pdf.statusCode, 200);
    assert.equal(pdf.rawPayload.subarray(0, 4).toString(), '%PDF');
  } finally { await s.close(); }
});

test('tasks and KPIs feed the dashboard; people move their own tasks along', async () => {
  const s = await startServer();
  try {
    const hr = await staffWith(s, 'hr2@example.com', 'hr', 'Naledi HR');
    // Palesa (the concierge desk) is an employee too, linked to her console account by her email.
    const emp = await hr('POST', '/admin/v1/hr/employees', { fullName: 'Palesa Makam', email: 'desk@example.com', title: 'Lifestyle Curator', department: 'Concierge', startDate: '2026-01-05', salary: { amountMinor: 3_000_000, period: 'month' } });
    assert.equal(emp.status, 200, JSON.stringify(emp.body));
    assert.ok(emp.body.contractId, 'a contract of employment is drafted');
    const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    const late = await hr('POST', '/admin/v1/hr/tasks', { employeeId: emp.body.id, title: 'Confirm the Aura Enclave suppliers', dueDate: yesterday, priority: 'high' });
    await hr('POST', '/admin/v1/hr/tasks', { employeeId: emp.body.id, title: 'Plan the January calendar', status: 'done' });
    const q = (await hr('GET', '/admin/v1/hr/kpis')).body.period;
    await hr('POST', '/admin/v1/hr/kpis', { employeeId: emp.body.id, period: q, name: 'Requests closed within 24 hours', target: 90, actual: 81, unit: '%' });
    await hr('POST', '/admin/v1/hr/kpis', { employeeId: emp.body.id, period: q, name: 'Complaints', target: 2, actual: 1, direction: 'lower' });
    const d = (await hr('GET', '/admin/v1/hr/dashboard')).body;
    assert.equal(d.kpis.headcount, 1);
    assert.equal(d.kpis.tasksOverdue, 1);
    assert.equal(d.kpis.payrollMonthlyMinor, 3_000_000);
    const row = d.people.find((p: any) => p.id === emp.body.id);
    assert.equal(row.overdue, 1);
    assert.equal(row.done30, 1);
    // (0.9 + 1.5 capped) / 2 = 1.2
    assert.ok(Math.abs(row.kpiAttainment - 1.2) < 0.001, String(row.kpiAttainment));

    // Palesa sees her own tasks and moves one along; she cannot reassign or retitle it.
    const desk = await s.staff('desk@example.com');
    const mine = (await desk('GET', '/admin/v1/hr/tasks?mine=1')).body;
    assert.equal(mine.length, 1);
    assert.equal((await desk('PATCH', `/admin/v1/hr/tasks/${late.body.id}`, { status: 'done' })).status, 200);
    assert.equal((await desk('PATCH', `/admin/v1/hr/tasks/${late.body.id}`, { title: 'Something else' })).status, 403);
    assert.equal((await desk('GET', '/admin/v1/hr/dashboard')).status, 403);
  } finally { await s.close(); }
});

test('partner contracts fill from the directory; the data room is encrypted, versioned and shown by role', async () => {
  const s = await startServer();
  try {
    const legal = await staffWith(s, 'counsel2@example.com', 'legal', 'Thabo Counsel');
    const board = await staffWith(s, 'board@example.com', 'board', 'Board Member');
    const partner = (await s.db.query<{ id: string; name: string }>(`SELECT id, name FROM partners WHERE offer <> '' LIMIT 1`))[0]!;
    const c = await legal('POST', '/admin/v1/legal/contracts', { kind: 'partner', counterpartyType: 'partner', partnerId: partner.id, startDate: '2027-01-01' });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const body = (await legal('GET', `/admin/v1/legal/contracts/${c.body.id}`)).body.body as string;
    assert.ok(body.includes(partner.name));
    assert.ok(body.includes('POPIA'));

    const text = 'Memorandum of Incorporation: confidential';
    const up = await legal('POST', '/admin/v1/data-room/documents', { category: 'incorporation', title: 'Memorandum of Incorporation', fileName: 'moi.txt', mime: 'text/plain', data: Buffer.from(text).toString('base64') });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    const v2 = await legal('POST', '/admin/v1/data-room/documents', { category: 'incorporation', title: 'Memorandum of Incorporation', fileName: 'moi-2.txt', mime: 'text/plain', data: Buffer.from(`${text} v2`).toString('base64'), supersedesId: up.body.id });
    assert.equal(v2.body.version, 2);
    await legal('POST', '/admin/v1/data-room/documents', { category: 'board', title: 'Board minutes (restricted)', fileName: 'm.txt', mime: 'text/plain', data: Buffer.from('secret').toString('base64'), confidentiality: 'restricted' });
    await legal('POST', '/admin/v1/data-room/documents', { category: 'hr', title: 'Payroll policy', fileName: 'p.txt', mime: 'text/plain', data: Buffer.from('hr').toString('base64') });
    const sealed = (await s.db.query<{ sealed: Uint8Array }>('SELECT sealed FROM company_documents WHERE id = $1', [up.body.id]))[0]!.sealed;
    assert.ok(!Buffer.from(sealed).toString('latin1').includes('Memorandum'));

    // The board reads the data room, but not restricted documents or HR files; only the current version shows.
    const seen = (await board('GET', '/admin/v1/data-room')).body.documents.map((d: any) => d.title);
    assert.deepEqual(seen, ['Memorandum of Incorporation']);
    assert.equal((await board('POST', '/admin/v1/data-room/documents', { category: 'other', title: 'x', fileName: 'x.txt', mime: 'text/plain', data: 'eA==' })).status, 403);
    const down = await file(s, 'board@example.com', `/admin/v1/data-room/documents/${v2.body.id}`);
    assert.equal(down.body, `${text} v2`);
    assert.equal((await file(s, 'board@example.com', `/admin/v1/data-room/documents/${up.body.id}`)).statusCode, 200, 'earlier versions stay readable');
    const zip = await file(s, 'counsel2@example.com', '/admin/v1/data-room/export');
    const names = Object.keys(unzipSync(new Uint8Array(zip.rawPayload)));
    assert.ok(names.includes('00 Index.txt'));
    assert.ok(names.some((n) => n.startsWith('01 Incorporation')));
    assert.ok(names.some((n) => n.includes('Board minutes')), 'Legal Counsel export restricted documents too');
  } finally { await s.close(); }
});
