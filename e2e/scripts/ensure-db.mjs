// Creates the end-to-end database if it does not exist yet, so a fresh checkout needs no setup.
import pg from 'pg';

const target = new URL(process.env.DATABASE_URL ?? '');
const name = target.pathname.slice(1);
if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`Unexpected database name: ${name}`);

const admin = new URL(target);
admin.pathname = '/postgres';

const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
if (existing.rowCount === 0) {
  await client.query(`CREATE DATABASE "${name}"`);
  console.log(`Created database ${name}`);
}
await client.end();
