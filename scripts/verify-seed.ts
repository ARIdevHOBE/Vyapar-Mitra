import { Pool } from 'pg';
import { formatInrPaise } from '../src/lib/money';
import { getPgSslConfig, withActorTx } from '../src/lib/db';

try {
  process.loadEnvFile('.env');
} catch {
  // Ignore if .env is absent and env vars are injected externally.
}

const ACTOR_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACTOR_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

async function main() {
  const connectionString = process.env.DATABASE_RUNTIME_URL;
  if (!connectionString) {
    throw new Error('DATABASE_RUNTIME_URL is required.');
  }

  const pool = new Pool({
    connectionString,
    ssl: getPgSslConfig(connectionString),
    max: 2,
  });

  try {
    // 1. Unset actor must see zero rows across workspace tables.
    const unsetCounts = await withActorTx(
      null,
      async (c) => {
        const res = await c.query<{ products: string; customers: string }>(
          `SELECT
             (SELECT count(*) FROM orderflow.products)::text AS products,
             (SELECT count(*) FROM orderflow.customers)::text AS customers`,
        );
        return res.rows[0]!;
      },
      pool,
    );
    if (unsetCounts.products !== '0' || unsetCounts.customers !== '0') {
      throw new Error(`RLS check failed: unset actor saw ${JSON.stringify(unsetCounts)}`);
    }
    console.log('RLS unset-actor isolation: PASS (0 rows)');

    // 2. Actor A fixtures & opening balances.
    const actorAProducts = await withActorTx(
      ACTOR_A,
      async (c) => {
        const res = await c.query<{
          sku: string;
          name: string;
          sell_unit: string;
          unit_price_paise: string;
          opening_qty: number;
          on_hand: number;
        }>(
          `SELECT p.sku, p.name, p.sell_unit, p.unit_price_paise::text, s.opening_qty, s.on_hand
           FROM orderflow.products p
           JOIN orderflow.stock s ON s.workspace_id = p.workspace_id AND s.product_id = p.id
           ORDER BY p.sku`,
        );
        return res.rows;
      },
      pool,
    );

    console.log('Actor A seeded products & opening balances:');
    for (const row of actorAProducts) {
      console.log(
        `  ${row.sku} | ${row.name} | ${row.sell_unit} | ${formatInrPaise(row.unit_price_paise)} | opening=${row.opening_qty} on_hand=${row.on_hand}`,
      );
    }

    // 3. Actor B isolation check on same pool connection.
    const actorBCheck = await withActorTx(
      ACTOR_B,
      async (c) => {
        const res = await c.query<{ workspace_id: string; count: string }>(
          `SELECT workspace_id::text, count(*)::text FROM orderflow.products GROUP BY workspace_id`,
        );
        return res.rows;
      },
      pool,
    );
    if (
      actorBCheck.length !== 1 ||
      actorBCheck[0]?.workspace_id !== '22222222-2222-4222-8222-222222222222'
    ) {
      throw new Error(`Tenant isolation failed for Actor B: ${JSON.stringify(actorBCheck)}`);
    }
    console.log('RLS tenant isolation on shared connection pool: PASS');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Verify seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
