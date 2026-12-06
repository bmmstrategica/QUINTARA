/**
 * The Finance Centre: the ledger posts genuine records once each and always balances; posted journals cannot be
 * changed; approvals need a second person; closed and locked periods refuse postings; bank statements import and
 * reconcile; every report builds and exports; saved reports keep their figures; roles see only what they may.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';
import { syncLedger, today } from '../src/finance/ledger.ts';
import { REPORTS } from '../src/finance/reports.ts';

async function staffWith(s: TestServer, email: string, role: string, name: string) {
  const id = (await s.db.query<{ id: string }>(`INSERT INTO users (email, status) VALUES ($1, 'active') RETURNING id`, [email]))[0]!.id;
  await s.db.query('INSERT INTO user_roles (user_id, role_key) VALUES ($1, $2)', [id, role]);
  await s.db.query('INSERT INTO staff_accounts (user_id, full_name, title) VALUES ($1, $2, $3)', [id, name, role]);
  return s.staff(email);
}

async function pay(s: TestServer, purpose: string, amount: number, daysAgo: number, refunded = 0, key = `${purpose}-${amount}-${daysAgo}-${Math.random()}`) {
  const u = (await s.db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'thandi@example.com'`))[0]!.id;
  const m = (await s.db.query<{ id: string }>(`SELECT id FROM markets WHERE slug = 'cape-town'`))[0]!.id;
  return (await s.db.query<{ id: string }>(`INSERT INTO payments (user_id, market_id, purpose, amount_minor, refunded_minor, currency_code, status, provider, idempotency_key, paid_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, 'ZAR', $6, 'mock', $7, now() - make_interval(days => $8), now() - make_interval(days => $8)) RETURNING id`, [u, m, purpose, amount, refunded, refunded >= amount && refunded > 0 ? 'refunded' : 'paid', key, daysAgo]))[0]!.id;
}

const trial = async (s: TestServer) => (await s.db.query<{ dr: string; cr: string }>(`SELECT COALESCE(sum(debit_minor), 0)::text AS dr, COALESCE(sum(credit_minor), 0)::text AS cr FROM fin_lines l JOIN fin_journals j ON j.id = l.journal_id WHERE j.status = 'posted'`))[0]!;
const balance = async (s: TestServer, code: string) => Number((await s.db.query<{ n: string }>(`SELECT COALESCE(sum(l.credit_minor - l.debit_minor), 0)::text AS n FROM fin_lines l JOIN fin_journals j ON j.id = l.journal_id AND j.status = 'posted' JOIN fin_accounts a ON a.id = l.account_id WHERE a.code = $1`, [code]))[0]!.n);

test('payments post once each: VAT split, memberships deferred and recognised monthly, boutique at once, refunds reversed', async () => {
  const s = await startServer();
  try {
    await s.db.query(`UPDATE fin_entities SET vat_registered = true`);
    const before = await trial(s);
    await pay(s, 'membership', 1_150_000, 75);
    await pay(s, 'boutique', 23_000, 5);
    await pay(s, 'concierge', 11_500, 3, 11_500);
    const first = await syncLedger(s.db);
    assert.ok(first.posted > 0);
    const again = await syncLedger(s.db);
    assert.equal(again.posted, 0, 'nothing is posted twice');
    const tb = await trial(s);
    assert.equal(tb.dr, tb.cr, 'the ledger balances');
    assert.ok(Number(tb.dr) > Number(before.dr));
    // R11 500 incl. 15% VAT: R1 500 VAT, R10 000 deferred, recognised a twelfth a month (three months so far).
    const membershipJournal = (await s.db.query<{ id: string }>(`SELECT j.id FROM fin_journals j JOIN fin_lines l ON l.journal_id = j.id WHERE j.source = 'payment' AND l.debit_minor = 1150000`))[0]!.id;
    const lines = await s.db.query<{ code: string; dr: number; cr: number }>(`SELECT a.code, l.debit_minor AS dr, l.credit_minor AS cr FROM fin_lines l JOIN fin_accounts a ON a.id = l.account_id WHERE l.journal_id = $1 ORDER BY l.line_no`, [membershipJournal]);
    assert.deepEqual(lines.map((l) => [l.code, Number(l.dr), Number(l.cr)]), [['1100', 1150000, 0], ['2300', 0, 1000000], ['2200', 0, 150000]]);
    const recognised = await s.db.query<{ n: string }>(`SELECT count(*)::text AS n FROM fin_journals j WHERE j.source = 'recognition' AND j.source_key = (SELECT source_key FROM fin_journals WHERE id = $1)`, [membershipJournal]);
    assert.ok(Number(recognised[0]!.n) >= 3 && Number(recognised[0]!.n) <= 4);
    // Boutique: revenue at once (R230 incl. VAT = R200 + R30).
    assert.ok(await balance(s, '4200') >= 20_000);
    // Concierge fully refunded: revenue out again through Refunds, VAT reversed, clearing back to nil for it.
    const concierge = await s.db.query<{ code: string; dr: string; cr: string }>(`SELECT a.code, sum(l.debit_minor)::text AS dr, sum(l.credit_minor)::text AS cr FROM fin_lines l JOIN fin_journals j ON j.id = l.journal_id JOIN fin_accounts a ON a.id = l.account_id
      WHERE j.source_key IN (SELECT id::text FROM payments WHERE purpose = 'concierge' AND amount_minor = 11500) GROUP BY a.code ORDER BY a.code`);
    const by = Object.fromEntries(concierge.map((r) => [r.code, Number(r.dr) - Number(r.cr)]));
    assert.equal(by['1100'], 0);
    assert.equal(by['2200'], 0);
    assert.equal(by['4400']! + by['4900']!, 0);
  } finally { await s.close(); }
});

test('posted journals cannot be changed or deleted, unbalanced journals never post, and the chain detects tampering', async () => {
  const s = await startServer();
  try {
    await pay(s, 'boutique', 50_000, 2);
    await syncLedger(s.db);
    await assert.rejects(s.db.query(`UPDATE fin_journals SET description = 'changed' WHERE status = 'posted'`), /cannot be changed/);
    await assert.rejects(s.db.query(`DELETE FROM fin_journals WHERE status = 'posted'`), /cannot be deleted/);
    await assert.rejects(s.db.query(`UPDATE fin_lines SET debit_minor = debit_minor + 1 WHERE debit_minor > 0`), /cannot be changed/);
    const entity = (await s.db.query<{ id: string }>('SELECT id FROM fin_entities LIMIT 1'))[0]!.id;
    const j = (await s.db.query<{ id: string }>(`INSERT INTO fin_journals (entity_id, date, period, description, source) VALUES ($1, CURRENT_DATE, '', 'bad', 'manual') RETURNING id`, [entity]))[0]!.id;
    await s.db.query(`INSERT INTO fin_lines (journal_id, line_no, account_id, debit_minor) SELECT $1, 1, id, 100 FROM fin_accounts WHERE code = '1000'`, [j]);
    await s.db.query(`INSERT INTO fin_lines (journal_id, line_no, account_id, credit_minor) SELECT $1, 2, id, 99 FROM fin_accounts WHERE code = '4950'`, [j]);
    await assert.rejects(s.db.query(`UPDATE fin_journals SET status = 'posted' WHERE id = $1`, [j]), /does not balance/);

    const admin = await s.staff('admin@example.com');
    const ok = await admin('GET', '/admin/v1/finance/chain');
    assert.equal(ok.status, 200);
    assert.equal(ok.body.ok, true);
    assert.ok(ok.body.checked >= 1);
    // Someone with the database owner's rights edits a posted line around the API: the chain shows it.
    await s.ownerDb.exec(`ALTER TABLE fin_lines DISABLE TRIGGER fin_lines_guard; UPDATE fin_lines SET credit_minor = credit_minor + 100, debit_minor = 0 WHERE line_no = 2 AND credit_minor > 0; ALTER TABLE fin_lines ENABLE TRIGGER fin_lines_guard;`);
    const broken = await admin('GET', '/admin/v1/finance/chain');
    assert.equal(broken.body.ok, false);
  } finally { await s.close(); }
});

test('manual journals: entered by the accountant, approved by someone else, reversed not edited; closed and locked periods refuse them', async () => {
  const s = await startServer();
  try {
    const accountant = await staffWith(s, 'books@example.com', 'accountant', 'Ayanda Books');
    const cfo = await staffWith(s, 'cfo@example.com', 'cfo', 'Zanele CFO');
    const day = today();
    const lines = [{ account: '6400', division: 'corporate', debit: 2_500_000, description: 'Office rent' }, { account: '1000', credit: 2_500_000 }];
    const draft = await accountant('POST', '/admin/v1/finance/journals', { date: day, description: 'Rent for the month', lines, submit: true });
    assert.equal(draft.status, 200, JSON.stringify(draft.body));
    // The accountant cannot approve at all; the CFO cannot approve their own.
    assert.equal((await accountant('POST', `/admin/v1/finance/journals/${draft.body.id}/approve`)).status, 403);
    const own = await cfo('POST', '/admin/v1/finance/journals', { date: day, description: 'Own entry', lines, submit: true });
    assert.equal((await cfo('POST', `/admin/v1/finance/journals/${own.body.id}/approve`)).status, 403);
    // An unbalanced journal is refused before it is saved.
    assert.equal((await accountant('POST', '/admin/v1/finance/journals', { date: day, description: 'Wrong', lines: [lines[0], { account: '1000', credit: 1 }] })).status, 400);
    const approved = await cfo('POST', `/admin/v1/finance/journals/${draft.body.id}/approve`);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const j = (await cfo('GET', `/admin/v1/finance/journals/${draft.body.id}`)).body;
    assert.equal(j.status, 'posted');
    assert.match(j.number, /^J\d{6}$/);
    assert.equal(j.approvedBy, 'Zanele CFO');
    // A posted journal is put right by reversing it.
    assert.equal((await accountant('PUT', `/admin/v1/finance/journals/${draft.body.id}`, { date: day, description: 'x', lines })).status, 409);
    const rev = await cfo('POST', `/admin/v1/finance/journals/${draft.body.id}/reverse`, { reason: 'Entered twice' });
    assert.equal(rev.status, 200, JSON.stringify(rev.body));
    assert.equal((await cfo('POST', `/admin/v1/finance/journals/${draft.body.id}/reverse`, { reason: 'Again' })).status, 409);
    assert.equal(await balance(s, '6400'), 0);

    // Close last month: nothing posts into it; lock it: it never reopens.
    const last = new Date(); last.setUTCDate(1); last.setUTCMonth(last.getUTCMonth() - 1);
    const month = last.toISOString().slice(0, 7);
    assert.equal((await accountant('PUT', `/admin/v1/finance/periods/${month}`, { status: 'closed' })).status, 403);
    assert.equal((await cfo('PUT', `/admin/v1/finance/periods/${month}`, { status: 'closed' })).status, 200);
    const late = await accountant('POST', '/admin/v1/finance/journals', { date: `${month}-15`, description: 'Late entry', lines, submit: true });
    const refused = await cfo('POST', `/admin/v1/finance/journals/${late.body.id}/approve`);
    assert.equal(refused.status, 409);
    assert.match(refused.body.error?.message ?? JSON.stringify(refused.body), /closed/);
    await cfo('POST', `/admin/v1/finance/journals/${late.body.id}/reject`, { reason: 'Period closed' });
    const earlier = await s.db.query<{ p: string }>(`SELECT DISTINCT period AS p FROM fin_journals WHERE status = 'posted' AND period < $1`, [month]);
    for (const e of earlier) await cfo('PUT', `/admin/v1/finance/periods/${e.p}`, { status: 'locked' });
    assert.equal((await cfo('PUT', `/admin/v1/finance/periods/${month}`, { status: 'locked' })).status, 200);
    assert.equal((await cfo('PUT', `/admin/v1/finance/periods/${month}`, { status: 'open' })).status, 409);
    // Every step is in the audit log.
    const actions = (await s.db.query<{ action: string }>(`SELECT action FROM audit_logs WHERE action LIKE 'finance.%'`)).map((r) => r.action);
    for (const a of ['finance.journal.submitted', 'finance.journal.approved', 'finance.journal.reversed', 'finance.period.closed', 'finance.period.locked']) assert.ok(actions.includes(a), a);
  } finally { await s.close(); }
});

test('bank statements import once, match the ledger, post by rule, and reconcile to nil', async () => {
  const s = await startServer();
  try {
    const admin = await s.staff('admin@example.com');
    const cfo = await staffWith(s, 'cfo2@example.com', 'cfo', 'Zanele CFO');
    const bank = await admin('POST', '/admin/v1/finance/bank-accounts', { name: 'FNB Business Cheque', institution: 'FNB', mask: '••4821', glCode: '1000' });
    assert.equal(bank.status, 200, JSON.stringify(bank.body));
    const day = today();
    // Money in from shareholders recorded first, so the statement line matches it.
    const holder = (await cfo('POST', '/admin/v1/finance/shareholders', { name: 'Founders Trust', kind: 'trust' })).body.id;
    const cls = (await cfo('POST', '/admin/v1/finance/share-classes', { name: 'Ordinary', parMicro: 10000 })).body.id;
    const issue = await cfo('POST', '/admin/v1/finance/share-issues', { shareholderId: holder, classId: cls, date: day, shares: 1000, consideration: 100_000_000, bankAccountId: bank.body.id });
    assert.equal(issue.status, 200, JSON.stringify(issue.body));
    await cfo('POST', '/admin/v1/finance/bank-rules', { pattern: 'AWS', account: '6200', division: 'corporate' });
    const csv = ['Date,Description,Reference,Amount,Balance', `${day},Share subscription Founders Trust,EFT001,"1,000,000.00",1000000.00`, `${day},AWS EMEA monthly,INV-77,-1 840.50,998159.50`, `${day},Unknown deposit,,250.00,998409.50`].join('\n');
    const imported = await admin('POST', `/admin/v1/finance/bank-accounts/${bank.body.id}/import`, { csv });
    assert.equal(imported.status, 200, JSON.stringify(imported.body));
    assert.deepEqual([imported.body.added, imported.body.matched, imported.body.categorised], [3, 1, 1]);
    const again = await admin('POST', `/admin/v1/finance/bank-accounts/${bank.body.id}/import`, { csv });
    assert.equal(again.body.added, 0, 'a statement imported twice adds nothing');
    const banking = (await admin('GET', `/admin/v1/finance/banking?account=${bank.body.id}`)).body;
    assert.equal(banking.lines.length, 1);
    const left = banking.lines[0];
    assert.equal(left.amount, 25_000);
    assert.equal((await admin('POST', `/admin/v1/finance/bank-lines/${left.id}/post`, { account: '4950', division: 'corporate' })).status, 200);
    const recon = await admin('GET', `/admin/v1/finance/reports/bank_reconciliation?from=${day.slice(0, 7)}-01&to=${day}`);
    const table = recon.body.tables.find((t: any) => t.title.startsWith('FNB'));
    assert.equal(table.rows.at(-1).cells[1], 0, 'difference is nil');
    assert.equal(await balance(s, '3000') + await balance(s, '3100'), 100_000_000);
  } finally { await s.close(); }
});

test('every report builds, balances where it should, and exports as PDF, Excel, CSV and ZIP packs', async () => {
  const s = await startServer();
  try {
    await s.db.query(`UPDATE fin_entities SET vat_registered = true`);
    await pay(s, 'membership', 1_150_000, 200);
    await pay(s, 'experience', 345_000, 40);
    await pay(s, 'boutique', 23_000, 10, 5_750);
    await s.db.query(`INSERT INTO fin_fx_rates (currency, rate_date, rate, source) VALUES ('USD', '2020-01-01', 18.25, 'test')`);
    const admin = await s.staff('admin@example.com');
    const day = today();
    const from = `${Number(day.slice(0, 4)) - 1}${day.slice(4, 7)}-01`;
    for (const r of REPORTS) {
      const res = await admin('GET', `/admin/v1/finance/reports/${r.kind}?from=${from}&to=${day}&compare=prior_period`);
      assert.equal(res.status, 200, `${r.kind}: ${JSON.stringify(res.body).slice(0, 300)}`);
      assert.equal(res.body.kind, r.kind);
      assert.ok(Array.isArray(res.body.tables));
    }
    const tb = (await admin('GET', `/admin/v1/finance/reports/trial_balance?from=${from}&to=${day}`)).body;
    assert.equal(tb.kpis.find((k: any) => k.label === 'Difference').value, 0);
    const bs = (await admin('GET', `/admin/v1/finance/reports/balance_sheet?from=${from}&to=${day}`)).body;
    assert.match(bs.notes[0], /balances/);
    const is = (await admin('GET', `/admin/v1/finance/reports/income_statement?from=${from}&to=${day}`)).body;
    assert.ok(is.kpis[0].value > 0);
    assert.equal(is.basis, 'provisional');

    const get = (url: string) => s.app.inject({ method: 'GET', url, headers: { cookie: '' } });
    void get;
    const signIn = await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email: 'admin@example.com' } });
    const cookie = signIn.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const file = (url: string) => s.app.inject({ method: 'GET', url, headers: { cookie } });
    const pdf = await file(`/admin/v1/finance/reports/income_statement?from=${from}&to=${day}&format=pdf`);
    assert.equal(pdf.statusCode, 200);
    assert.equal(pdf.rawPayload.subarray(0, 4).toString(), '%PDF');
    const xlsx = await file(`/admin/v1/finance/reports/balance_sheet?from=${from}&to=${day}&format=xlsx`);
    const book = unzipSync(new Uint8Array(xlsx.rawPayload));
    assert.ok(book['xl/workbook.xml'] && book['xl/worksheets/sheet1.xml']);
    assert.match(Buffer.from(book['xl/worksheets/sheet1.xml']!).toString(), /Total assets/);
    const csv = await file(`/admin/v1/finance/reports/vat201?from=${from}&to=${day}&format=csv`);
    assert.match(csv.body, /Standard-rated supplies/);
    const pack = await file(`/admin/v1/finance/pack?category=statements&from=${from}&to=${day}`);
    assert.equal(pack.statusCode, 200);
    const files = Object.keys(unzipSync(new Uint8Array(pack.rawPayload)));
    assert.ok(files.some((f) => f.endsWith('.pdf')) && files.some((f) => f.endsWith('.xlsx')) && files.some((f) => f.endsWith('.csv')));
    const room = await file(`/admin/v1/finance/data-room?from=${from}&to=${day}`);
    const roomFiles = Object.keys(unzipSync(new Uint8Array(room.rawPayload)));
    assert.ok(roomFiles.includes('00 Index.txt'));
    assert.ok(roomFiles.filter((f) => f.endsWith('.pdf')).length >= REPORTS.length);
    void inflateSync;
  } finally { await s.close(); }
});

test('saved reports keep their figures and move from provisional to approved to audited, by different people', async () => {
  const s = await startServer();
  try {
    await pay(s, 'boutique', 40_000, 3);
    const accountant = await staffWith(s, 'books2@example.com', 'accountant', 'Ayanda Books');
    const cfo = await staffWith(s, 'cfo3@example.com', 'cfo', 'Zanele CFO');
    const auditor = await staffWith(s, 'audit@example.com', 'auditor', 'Ext Auditor');
    const investor = await staffWith(s, 'investor-staff@example.com', 'shareholder', 'An Investor');
    const day = today(), from = `${day.slice(0, 7)}-01`;
    const saved = await accountant('POST', '/admin/v1/finance/reports/investor_report/snapshots', { from, to: day });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    // Investors see nothing until it is approved, and never the live books.
    assert.equal((await investor('GET', `/admin/v1/finance/snapshots/${saved.body.id}`)).status, 403);
    assert.equal((await investor('GET', '/admin/v1/finance/dashboard')).status, 403);
    assert.equal((await investor('GET', `/admin/v1/finance/reports/income_statement?from=${from}&to=${day}`)).status, 403);
    assert.equal((await auditor('POST', `/admin/v1/finance/snapshots/${saved.body.id}/audit`)).status, 409, 'not yet approved');
    assert.equal((await accountant('POST', `/admin/v1/finance/snapshots/${saved.body.id}/approve`)).status, 403);
    assert.equal((await cfo('POST', `/admin/v1/finance/snapshots/${saved.body.id}/approve`)).status, 200);
    assert.equal((await auditor('POST', `/admin/v1/finance/snapshots/${saved.body.id}/audit`)).status, 200);
    const seen = await investor('GET', `/admin/v1/finance/snapshots/${saved.body.id}`);
    assert.equal(seen.status, 200);
    assert.equal(seen.body.basis, 'audited');
    const list = (await investor('GET', '/admin/v1/finance/reports')).body;
    assert.deepEqual(list.categories.map((c: any) => c.key), ['investor']);
    assert.ok(list.saved.every((x: any) => ['approved', 'audited'].includes(x.status)));
    // The figures stay as signed off.
    await assert.rejects(s.db.query(`UPDATE fin_reports SET data = '{}'::jsonb WHERE id = $1`, [saved.body.id]), /cannot be changed/);
    await assert.rejects(s.db.query(`UPDATE fin_reports SET status = 'provisional' WHERE id = $1`, [saved.body.id]), /only moves forward/);
    // Other console roles have no way in.
    const content = await s.staff('content@example.com');
    assert.equal((await content('GET', '/admin/v1/finance/dashboard')).status, 403);
    assert.equal((await content('GET', '/admin/v1/finance/reports')).status, 403);
  } finally { await s.close(); }
});

test('the dashboard reads the ledger; documents are encrypted at rest; bills and payroll wait for approval', async () => {
  const s = await startServer();
  try {
    await pay(s, 'boutique', 115_000, 1);
    const admin = await s.staff('admin@example.com');
    const cfo = await staffWith(s, 'cfo4@example.com', 'cfo', 'Zanele CFO');
    const accountant = await staffWith(s, 'books3@example.com', 'accountant', 'Ayanda Books');
    const d = await admin('GET', '/admin/v1/finance/dashboard');
    assert.equal(d.status, 200, JSON.stringify(d.body).slice(0, 300));
    assert.ok(d.body.kpis.revenueMtd >= 100_000 || d.body.kpis.revenueLastMonth >= 100_000);
    assert.equal(d.body.monthly.length, 12);
    assert.ok(d.body.kpis.cash >= 115_000);

    const day = today();
    const bill = await accountant('POST', '/admin/v1/finance/invoices', { kind: 'payable', number: 'B-100', counterparty: 'Cape Linen Co', issueDate: day, dueDate: day, account: '5000', division: 'experiences', net: 100_000, vat: 15_000 });
    assert.equal(bill.status, 200, JSON.stringify(bill.body));
    assert.equal((await cfo('POST', `/admin/v1/finance/journals/${bill.body.journalId}/approve`)).status, 200);
    const bills = (await cfo('GET', '/admin/v1/finance/invoices?kind=payable')).body;
    assert.equal(bills[0].status, 'approved');
    assert.equal(await balance(s, '2000'), 115_000);
    const payroll = await accountant('POST', '/admin/v1/finance/payroll', { period: day.slice(0, 7), payDate: day, headcount: 4, gross: 18_000_000, paye: 3_200_000, uifEmployee: 70_800, uifEmployer: 70_800, sdl: 180_000 });
    assert.equal(payroll.status, 200, JSON.stringify(payroll.body));
    assert.equal((await cfo('POST', `/admin/v1/finance/journals/${payroll.body.journalId}/approve`)).status, 200);
    const emp = (await cfo('GET', `/admin/v1/finance/reports/payroll?from=${day.slice(0, 7)}-01&to=${day}`)).body;
    assert.equal(emp.tables[0].rows[0].cells[5], 3_200_000 + 141_600 + 180_000);

    const secret = 'Bank statement: confidential';
    const up = await accountant('POST', '/admin/v1/finance/documents', { name: 'statement.txt', mime: 'text/plain', data: Buffer.from(secret).toString('base64'), category: 'statement' });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    const stored = (await s.db.query<{ sealed: Uint8Array }>('SELECT sealed FROM fin_documents WHERE id = $1', [up.body.id]))[0]!.sealed;
    assert.ok(!Buffer.from(stored).toString('latin1').includes('confidential'), 'not stored in the clear');
    const signIn = await s.app.inject({ method: 'POST', url: '/admin/v1/session', payload: { email: 'cfo4@example.com' } });
    const down = await s.app.inject({ method: 'GET', url: `/admin/v1/finance/documents/${up.body.id}`, headers: { cookie: signIn.cookies.map((c) => `${c.name}=${c.value}`).join('; ') } });
    assert.equal(down.body, secret);
  } finally { await s.close(); }
});
