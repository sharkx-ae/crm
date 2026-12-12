import pg from 'pg';
import { beforeEach } from 'vitest';
import { getTestDbUrl } from '../../src/lib/env.ts';

// Login, reset, invite and OAuth limits are counted in Postgres for the whole suite. Each test starts from zero
// so a later test is not answered 429 because an earlier one used the same user or address.
const pool = new pg.Pool({ connectionString: getTestDbUrl(), max: 1 });

beforeEach(async () => {
  await pool.query('delete from rate_limits');
});
