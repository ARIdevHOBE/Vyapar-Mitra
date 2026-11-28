import { Client } from 'pg';
import { getPgSslConfig } from '../src/lib/db';

try {
  process.loadEnvFile('.env');
} catch {
  // Ignore
}

const DEMO_WORKSPACE_A = '11111111-1111-4111-8111-111111111111';
const DEMO_WORKSPACE_B = '22222222-2222-4222-8222-222222222222';

async function main() {
  const connectionString =
    process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_MIGRATION_URL is required.');
  }

  const client = new Client({
    connectionString,
    ssl: getPgSslConfig(connectionString),
  });
  await client.connect();

  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM orderflow.stock_movements WHERE workspace_id IN ($1, $2)`,
      [DEMO_WORKSPACE_A, DEMO_WORKSPACE_B],
    );
    await client.query(
      `DELETE FROM orderflow.order_lines WHERE workspace_id IN ($1, $2)`,
      [DEMO_WORKSPACE_A, DEMO_WORKSPACE_B],
    );
    await client.query(
      `DELETE FROM orderflow.orders WHERE workspace_id IN ($1, $2)`,
      [DEMO_WORKSPACE_A, DEMO_WORKSPACE_B],
    );
    await client.query(
      `DELETE FROM orderflow.extraction_usage WHERE workspace_id IN ($1, $2)`,
      [DEMO_WORKSPACE_A, DEMO_WORKSPACE_B],
    );
    await client.query(
      `UPDATE orderflow.stock SET on_hand = opening_qty, updated_at = now() WHERE workspace_id IN ($1, $2)`,
      [DEMO_WORKSPACE_A, DEMO_WORKSPACE_B],
    );
    await client.query('COMMIT');
    console.log('Reset synthetic demo workspaces A and B to clean opening balances.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Demo reset failed:', err);
  process.exit(1);
});
