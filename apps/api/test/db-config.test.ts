import assert from 'node:assert/strict';
import { test } from 'node:test';
import { postgresConfig } from '../src/db.ts';

const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';

test('without DATABASE_CA_CERT the address decides, as before', () => {
  assert.deepEqual(postgresConfig('postgres://u:p@db:5432/q?sslmode=require', {}), { connectionString: 'postgres://u:p@db:5432/q?sslmode=require', max: 10 });
});

test('with DATABASE_CA_CERT the server is verified against that authority, and sslmode cannot override it', () => {
  const config = postgresConfig('postgres://u:p@db:5432/q?sslmode=require', { DATABASE_CA_CERT: PEM.replace(/\n/g, '\\n') });
  assert.equal(config.connectionString, 'postgres://u:p@db:5432/q');
  assert.deepEqual(config.ssl, { ca: PEM, rejectUnauthorized: true });
});

test('a DATABASE_CA_CERT that is not a certificate stops the start', () => {
  assert.throws(() => postgresConfig('postgres://u:p@db/q', { DATABASE_CA_CERT: 'not a certificate' }), /PEM certificate/);
});
