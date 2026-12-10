import pg from 'pg';

export type PgPool = pg.Pool;

export function createPool(connectionString: string): pg.Pool {
  // Production connections use sslmode=verify-full and the provider's CA.
  return new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
    query_timeout: 12000
  });
}
