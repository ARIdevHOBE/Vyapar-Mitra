import fs from 'node:fs/promises';
import path from 'node:path';
import { Client } from 'pg';
import { getPgSslConfig } from '../src/lib/db';

try {
  process.loadEnvFile('.env');
} catch {
  // Ignore if .env is absent and env vars are injected externally.
}

async function main() {
  const connectionString =
    process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_MIGRATION_URL or DATABASE_URL is required.');
  }

  const client = new Client({
    connectionString,
    ssl: getPgSslConfig(connectionString),
  });
  await client.connect();

  try {
    // Check whether Supabase auth.users exists; if not, optionally set up local stub when --local-auth is passed.
    const authCheck = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'auth' AND table_name = 'users'
       ) AS exists`,
    );

    if (!authCheck.rows[0]?.exists) {
      if (process.argv.includes('--local-auth')) {
        const stubSql = await fs.readFile(
          path.resolve(process.cwd(), 'db/local-dev-auth-setup.sql'),
          'utf8',
        );
        await client.query(stubSql);
        console.log('Applied db/local-dev-auth-setup.sql');
      } else {
        throw new Error(
          'auth.users does not exist. Run against Supabase or pass --local-auth for local PostgreSQL.',
        );
      }
    }

    const migrationDir = path.resolve(process.cwd(), 'db/migrations');
    const files = (await fs.readdir(migrationDir))
      .filter((f) => f.endsWith('.sql') && f !== '0002_seed_fixtures.sql')
      .sort();

    for (const file of files) {
      const version = file.replace(/\.sql$/, '');
      const checkSchema = await client.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'orderflow' AND table_name = 'schema_migrations'
         ) AS exists`,
      );

      let alreadyApplied = false;
      if (checkSchema.rows[0]?.exists) {
        const appliedRes = await client.query(
          `SELECT 1 FROM orderflow.schema_migrations WHERE version = $1`,
          [version],
        );
        alreadyApplied = (appliedRes.rowCount ?? 0) > 0;
      }

      if (alreadyApplied) {
        console.log(`Skipping already applied migration ${file}`);
        continue;
      }

      const sql = await fs.readFile(path.join(migrationDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('COMMIT');
        console.log(`Applied migration ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
