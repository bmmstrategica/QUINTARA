/**
 * A small database interface with two implementations:
 * PostgreSQL through `pg` for real environments, and PGlite (PostgreSQL compiled
 * to WebAssembly, in memory) for local development and tests. Both run the same SQL.
 */
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

export type Row = Record<string, unknown>;

export interface Queryable {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Db extends Queryable {
  /** Runs several statements with no parameters (migrations). */
  exec(sql: string): Promise<void>;
  /** Everything inside commits together or not at all. */
  tx<T>(work: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * Connection settings. With DATABASE_CA_CERT (the PEM certificate of the authority that signs the database's
 * certificate, as hosted databases such as Supabase publish), the connection is encrypted and the server is verified
 * against that authority alone. An sslmode in the address is then dropped, because pg would let it override these
 * settings. Without it, the address decides, as before.
 */
export function postgresConfig(connectionString: string, env: Record<string, string | undefined> = process.env): pg.PoolConfig {
  const ca = env.DATABASE_CA_CERT?.trim().replace(/\\n/g, '\n');
  if (!ca) return { connectionString, max: 10 };
  if (!ca.includes('-----BEGIN CERTIFICATE-----')) throw new Error('DATABASE_CA_CERT must be a PEM certificate (-----BEGIN CERTIFICATE----- ...).');
  const url = new URL(connectionString);
  for (const key of ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
  return { connectionString: url.toString(), max: 10, ssl: { ca, rejectUnauthorized: true } };
}

export function createPostgresDb(connectionString: string): Db {
  const pool = new pg.Pool(postgresConfig(connectionString));
  // A connection that drops while idle (the database restarting, failing over, or an administrator ending it) is
  // reported here. Unhandled, it would end the whole process; the pool replaces the connection on the next query.
  pool.on('error', (error) => { console.error(`PostgreSQL connection lost: ${error.message}`); });
  return {
    async query<T extends Row>(sql: string, params: unknown[] = []) {
      return (await pool.query(sql, params)).rows as T[];
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async tx(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work({ query: async <T extends Row>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as T[] });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

export function createMemoryDb(): Db {
  const lite = new PGlite();
  return {
    async query<T extends Row>(sql: string, params: unknown[] = []) {
      return (await lite.query<T>(sql, params)).rows;
    },
    async exec(sql) {
      await lite.exec(sql);
    },
    tx: (work) =>
      lite.transaction((tx) => work({ query: async <T extends Row>(sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows })) as Promise<never>,
    close: () => lite.close(),
  };
}
