#!/usr/bin/env node
/**
 * F15g throwaway scale-seed script (local/scratch Postgres ONLY).
 * Inserts 50 clients and 100,000 leads (2,000 per client) so EXPLAIN (ANALYZE, BUFFERS)
 * can be measured at realistic production scale.
 *
 * Usage:
 *   ALLOW_SCALE_SEED=1 DATABASE_URL=postgres://... node scripts/scale-seed.mjs
 */
import pg from 'pg';

const url = process.env.DATABASE_URL ?? '';
if (process.env.ALLOW_SCALE_SEED !== '1') {
  console.error('Refusing to run: set ALLOW_SCALE_SEED=1 on a local scratch database.');
  process.exit(1);
}
if (!/localhost|127\.0\.0\.1/.test(url)) {
  console.error('Refusing to run: DATABASE_URL must point to localhost / 127.0.0.1.');
  process.exit(1);
}

const CLIENTS = 50;
const LEADS_PER_CLIENT = 2_000;

const pool = new pg.Pool({ connectionString: url, max: 4 });
try {
  console.log(`Scaling scratch DB: ${CLIENTS} projects x ${LEADS_PER_CLIENT} leads...`);
  await pool.query('BEGIN');
  await pool.query(`
    WITH new_projects AS (
      INSERT INTO projects (name, slug, color, timezone)
      SELECT
        'Scale Client ' || g,
        'scale-client-' || g,
        '#4F46E5',
        'UTC'
      FROM generate_series(1, $1) AS g
      ON CONFLICT DO NOTHING
      RETURNING id
    ),
    new_contacts AS (
      INSERT INTO contacts (project_id, name, phone, email)
      SELECT
        p.id,
        'Contact ' || n,
        '+1555' || lpad(((row_number() OVER ()) % 9999999)::text, 7, '0'),
        'contact' || n || '@scale.example'
      FROM new_projects p
      CROSS JOIN generate_series(1, $2) AS n
      RETURNING id, project_id
    )
    INSERT INTO leads (project_id, contact_id, source, status, created_at)
    SELECT
      c.project_id,
      c.id,
      'website',
      'new',
      now() - (random() * interval '180 days')
    FROM new_contacts c
  `, [CLIENTS, LEADS_PER_CLIENT]);
  await pool.query('COMMIT');
  await pool.query('ANALYZE');
  console.log('Done. Run EXPLAIN (ANALYZE, BUFFERS) as the tenant role.');
} catch (err) {
  await pool.query('ROLLBACK').catch(() => undefined);
  console.error(err);
  process.exit(1);
} finally {
  await pool.end();
}
