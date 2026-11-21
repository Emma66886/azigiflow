import { sql } from 'drizzle-orm';
import { createDatabase } from '../../src/infrastructure/database/client.js';
import { runMigrations } from '../../src/infrastructure/database/migrate.js';
import { testEnv } from './test-env.js';

/** Rebuilds the test schema from migrations once per run, so tests also verify the migrations. */
export default async function setup() {
  const url = testEnv().DATABASE_URL!;
  const handle = createDatabase(url, 1);
  try {
    await handle.db.execute(sql`drop schema if exists public cascade`);
    await handle.db.execute(sql`drop schema if exists drizzle cascade`);
    await handle.db.execute(sql`create schema public`);
  } finally {
    await handle.close();
  }
  await runMigrations(url);
}
