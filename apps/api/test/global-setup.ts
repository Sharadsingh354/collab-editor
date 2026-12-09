import pg from 'pg';
import { createDatabase } from '../src/db/client';
import { runMigrations } from '../src/db/migrator';
import { TEST_DATABASE_URL } from './test-config';

/** Applies migrations to the test database once, before any test file runs. */
export default async function setup(): Promise<void> {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, connectionTimeoutMillis: 3_000 });
  try {
    await runMigrations(createDatabase(pool));
  } catch (cause) {
    throw new Error(
      `Cannot prepare the test database at ${TEST_DATABASE_URL}.\n` +
        'Start it with `pnpm db:up` (use `pnpm db:reset` if collab_test was never created).',
      { cause },
    );
  } finally {
    await pool.end();
  }
}
