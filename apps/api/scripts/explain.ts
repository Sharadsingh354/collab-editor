/**
 * Shows the query plans for the application's hot queries against a realistic amount of data.
 *
 *   pnpm --filter @collab/api explain
 *
 * It loads synthetic rows inside a transaction, runs EXPLAIN (ANALYZE, BUFFERS) for each query, and
 * rolls everything back, so the database is left exactly as it was. Read the plans for "Seq Scan"
 * on large tables, "Sort" nodes on the hot paths, and rows removed by filters.
 */
import pg from 'pg';
import { loadEnv } from '../src/config/env';

const env = loadEnv();
const client = new pg.Client({ connectionString: env.DATABASE_URL });
await client.connect();

async function explain(title: string, sql: string, values: unknown[] = []): Promise<void> {
  const { rows } = await client.query({ text: `EXPLAIN (ANALYZE, BUFFERS) ${sql}`, values });
  console.log(`\n=== ${title} ===`);
  for (const row of rows) console.log(row['QUERY PLAN']);
}

try {
  await client.query('BEGIN');

  console.log('Seeding synthetic data (rolled back at the end)...');
  await client.query(`
    INSERT INTO users (id, email, display_name, password_hash)
    SELECT gen_random_uuid(), 'explain-' || g || '@example.test', 'Explain User ' || g, 'x'
    FROM generate_series(1, 200) g`);

  await client.query(`
    WITH u AS (
      SELECT id, row_number() OVER (ORDER BY email) AS n FROM users WHERE email LIKE 'explain-%'
    )
    INSERT INTO documents (id, owner_id, title, created_at, updated_at)
    SELECT gen_random_uuid(), u.id, 'Doc ' || g || ' ' || md5(g::text),
           now() - (g || ' minutes')::interval, now() - (g || ' minutes')::interval
    FROM generate_series(1, 20000) g JOIN u ON u.n = (g % 200) + 1`);

  await client.query(`
    INSERT INTO document_permissions (document_id, user_id, role)
    SELECT id, owner_id, 'owner' FROM documents WHERE title LIKE 'Doc %'`);

  const { rows: me } = await client.query(
    `SELECT id FROM users WHERE email = 'explain-1@example.test'`,
  );
  const userId: string = me[0].id;

  // The user also collaborates on 3,000 documents owned by other people.
  await client.query(
    `INSERT INTO document_permissions (document_id, user_id, role)
     SELECT id, $1, 'editor' FROM documents WHERE owner_id <> $1 AND title LIKE 'Doc %' LIMIT 3000`,
    [userId],
  );

  const { rows: docs } = await client.query(
    `SELECT id FROM documents WHERE owner_id = $1 ORDER BY created_at LIMIT 1`,
    [userId],
  );
  const documentId: string = docs[0].id;

  await client.query(
    `INSERT INTO document_updates (document_id, update)
     SELECT $1, decode(repeat('ab', 100), 'hex') FROM generate_series(1, 300)`,
    [documentId],
  );
  await client.query(
    `INSERT INTO document_versions (document_id, snapshot, reason, created_by, created_at)
     SELECT $1, decode(repeat('cd', 200), 'hex'), 'auto', $2, now() - (g || ' hours')::interval
     FROM generate_series(1, 500) g`,
    [documentId, userId],
  );
  await client.query(
    `INSERT INTO document_share_links (document_id, role, created_by) VALUES ($1, 'viewer', $2)`,
    [documentId, userId],
  );
  for (const table of [
    'users',
    'documents',
    'document_permissions',
    'document_updates',
    'document_versions',
  ]) {
    await client.query(`ANALYZE ${table}`);
  }

  await explain(
    'Dashboard: first page of documents the user can open',
    `SELECT d.*, p.role, u.display_name
       FROM document_permissions p
       JOIN documents d ON d.id = p.document_id
       JOIN users u ON u.id = d.owner_id
      WHERE p.user_id = $1 AND d.deleted_at IS NULL
      ORDER BY d.updated_at DESC, d.id DESC
      LIMIT 21`,
    [userId],
  );

  await explain(
    'Dashboard: second page (keyset)',
    `SELECT d.*, p.role, u.display_name
       FROM document_permissions p
       JOIN documents d ON d.id = p.document_id
       JOIN users u ON u.id = d.owner_id
      WHERE p.user_id = $1 AND d.deleted_at IS NULL
        AND (d.updated_at, d.id) < (now() - interval '300 minutes', 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)
      ORDER BY d.updated_at DESC, d.id DESC
      LIMIT 21`,
    [userId],
  );

  await explain(
    'Dashboard: title search',
    `SELECT d.*, p.role, u.display_name
       FROM document_permissions p
       JOIN documents d ON d.id = p.document_id
       JOIN users u ON u.id = d.owner_id
      WHERE p.user_id = $1 AND d.deleted_at IS NULL AND d.title ILIKE '%ab12%'
      ORDER BY d.updated_at DESC, d.id DESC
      LIMIT 21`,
    [userId],
  );

  await explain(
    'Access check (runs on every document request)',
    `SELECT d.*, p.role, u.display_name
       FROM document_permissions p
       JOIN documents d ON d.id = p.document_id
       JOIN users u ON u.id = d.owner_id
      WHERE p.document_id = $1 AND p.user_id = $2 AND d.deleted_at IS NULL
      LIMIT 1`,
    [documentId, userId],
  );

  await explain(
    'Loading a document: its update log',
    `SELECT update FROM document_updates WHERE document_id = $1 ORDER BY id`,
    [documentId],
  );

  await explain(
    'Version history list',
    `SELECT v.id, v.created_at, v.reason, v.restored_from, u.id, u.display_name
       FROM document_versions v LEFT JOIN users u ON u.id = v.created_by
      WHERE v.document_id = $1
      ORDER BY v.created_at DESC, v.id DESC
      LIMIT 100`,
    [documentId],
  );

  await explain(
    'Latest version time (read when a document is opened)',
    `SELECT created_at FROM document_versions WHERE document_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
    [documentId],
  );

  await explain(
    'Active share link',
    `SELECT * FROM document_share_links WHERE document_id = $1 AND disabled_at IS NULL ORDER BY created_at DESC LIMIT 1`,
    [documentId],
  );

  await explain(
    "Owner's permission list",
    `SELECT u.id, u.email, u.display_name, p.role
       FROM document_permissions p JOIN users u ON u.id = p.user_id
      WHERE p.document_id = $1 ORDER BY p.role, u.display_name`,
    [documentId],
  );
} finally {
  await client.query('ROLLBACK');
  await client.end();
  console.log('\nRolled back; no data was kept.');
}
