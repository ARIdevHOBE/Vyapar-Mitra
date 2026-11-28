import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { AppError } from './errors';
import { getRuntimeDatabaseUrl } from './env';

const globalForPg = globalThis as unknown as {
  __orderflowPool?: Pool;
};

export function getPgSslConfig(connectionString: string): PoolConfig['ssl'] {
  if (
    connectionString.includes('supabase.com') ||
    connectionString.includes('supabase.co') ||
    connectionString.includes('sslmode=require')
  ) {
    return { rejectUnauthorized: false };
  }
  return undefined;
}

export function getPool(): Pool {
  if (!globalForPg.__orderflowPool) {
    const connectionString = getRuntimeDatabaseUrl();
    globalForPg.__orderflowPool = new Pool({
      connectionString,
      ssl: getPgSslConfig(connectionString),
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
    });
  }
  return globalForPg.__orderflowPool;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs a callback inside a PostgreSQL transaction with transaction-local `app.actor_id`.
 * Uses `set_config(..., true)` so connection pool reuse never leaks actor identity.
 */
export async function withActorTx<T>(
  actorId: string | null,
  fn: (client: PoolClient) => Promise<T>,
  pool: Pool = getPool(),
): Promise<T> {
  if (actorId !== null && !UUID_RE.test(actorId)) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid actor identity.');
  }

  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch {
    throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database connection unavailable.');
  }

  try {
    await client.query('BEGIN');
    if (process.env.DATABASE_RUNTIME_SET_ROLE === 'orderflow_runtime') {
      await client.query('SET LOCAL ROLE orderflow_runtime');
    }
    if (actorId !== null) {
      await client.query(`SELECT set_config('app.actor_id', $1, true)`, [actorId]);
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors when surfacing original failure.
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (globalForPg.__orderflowPool) {
    const p = globalForPg.__orderflowPool;
    globalForPg.__orderflowPool = undefined;
    await p.end();
  }
}
