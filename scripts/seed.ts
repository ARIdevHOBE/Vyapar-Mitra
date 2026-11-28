import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { Client } from 'pg';
import { getPgSslConfig } from '../src/lib/db';

try {
  process.loadEnvFile('.env');
} catch {
  // Ignore if .env is absent and env vars are injected externally.
}

const DEMO_USERS = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    email: 'operator.a@orderflow.local',
    password: process.env.DEMO_OPERATOR_A_PASSWORD || 'OrderFlowDemoA!2026',
  },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    email: 'operator.b@orderflow.local',
    password: process.env.DEMO_OPERATOR_B_PASSWORD || 'OrderFlowDemoB!2026',
  },
];

async function provisionSupabaseUsersIfConfigured() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    console.log('Supabase service role key not set; skipping Supabase Auth user provisioning.');
    return;
  }

  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  for (const u of DEMO_USERS) {
    const existing = await admin.auth.admin.getUserById(u.id);
    if (existing.data.user) {
      console.log(`Supabase Auth user exists: ${u.email}`);
      continue;
    }

    const { error } = await admin.auth.admin.createUser({
      id: u.id,
      email: u.email,
      password: u.password,
      email_confirm: true,
    });
    if (error) {
      throw new Error(`Failed creating Supabase user ${u.email}: ${error.message}`);
    }
    console.log(`Provisioned Supabase Auth user: ${u.email}`);
  }
}

async function main() {
  await provisionSupabaseUsersIfConfigured();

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
    const seedSql = await fs.readFile(
      path.resolve(process.cwd(), 'db/migrations/0002_seed_fixtures.sql'),
      'utf8',
    );
    await client.query('BEGIN');
    await client.query(seedSql);
    await client.query('COMMIT');
    console.log('Seeded Stage A synthetic fixtures successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
