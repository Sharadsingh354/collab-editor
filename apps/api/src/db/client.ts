import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

/**
 * What repositories need from a database. A transaction exposes the same query methods, so a
 * repository built on `Executor` works against the pool and inside `db.transaction(...)`.
 */
export type Executor = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;

export function createDatabase(pool: Pool): Database {
  return drizzle(pool, { schema });
}
