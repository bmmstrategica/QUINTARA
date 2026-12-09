/** Rand, dollar and euro: reference rates from the ECB, a person's display currency, and prices shown approximately. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertMinor, formatMoney, setDisplayCurrency } from '@quintara/domain';
import { refreshEcbRates } from '../src/currency.ts';
import { startServer } from './harness.ts';

const XML = `<gesmes:Envelope><Cube><Cube time='2026-12-08'><Cube currency='USD' rate='1.0500'/><Cube currency='ZAR' rate='19.4250'/></Cube></Cube></gesmes:Envelope>`;

test('formatting: exact in its own currency, approximate in the chosen one', () => {
  assert.equal(convertMinor(1850_00, 'ZAR', 'USD', { USD: 18.5 }), 100_00);
  setDisplayCurrency({ currency: 'USD', zarPer: { USD: 18.5, EUR: 19.4 } });
  assert.equal(formatMoney(1850_00, 'ZAR'), '≈ $100');
  assert.match(formatMoney(1850_00, 'ZAR', 'en-ZA', { exact: true }), /^R\s?1[\s ,]?850$/);
  assert.equal(formatMoney(5000, 'USD'), '$50');
  assert.match(formatMoney(194_00, 'ZAR'), /^≈ \$10$/);
  setDisplayCurrency(null);
  assert.match(formatMoney(5000, 'EUR'), /€50/);
});

test('currencies: ECB rates stored once a day, the preference kept on the account', async () => {
  const s = await startServer();
  try {
    const r = await refreshEcbRates(s.db, async () => ({ status: 200, text: async () => XML }));
    assert.deepEqual(r, { date: '2026-12-08', EUR: 19.425, USD: 18.5 });
    // A rate staff entered for the day is kept.
    await s.db.query(`UPDATE fin_fx_rates SET rate = 18.6, source = 'Bank' WHERE currency = 'USD' AND rate_date = '2026-12-08'`);
    await refreshEcbRates(s.db, async () => ({ status: 200, text: async () => XML }));
    assert.equal(Number((await s.db.query<{ rate: string }>(`SELECT rate FROM fin_fx_rates WHERE currency = 'USD' AND rate_date = '2026-12-08'`))[0]!.rate), 18.6);
    const pub = await s.app.inject({ method: 'GET', url: '/v1/currencies' });
    assert.equal(pub.statusCode, 200);
    assert.deepEqual(pub.json().currencies, ['ZAR', 'USD', 'EUR']);
    assert.equal(pub.json().rates.zarPer.EUR, 19.425);
    const signIn = await s.app.inject({ method: 'POST', url: '/v1/session', payload: { email: 'thandi@example.com' } });
    const cookie = signIn.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    assert.equal((await s.app.inject({ method: 'PUT', url: '/v1/me/currency', headers: { cookie }, payload: { currency: 'EUR' } })).statusCode, 200);
    assert.equal((await s.app.inject({ method: 'GET', url: '/v1/currencies', headers: { cookie } })).json().preferred, 'EUR');
    assert.equal((await s.app.inject({ method: 'PUT', url: '/v1/me/currency', headers: { cookie }, payload: { currency: 'GBP' } })).statusCode, 422);
  } finally { await s.close(); }
});
