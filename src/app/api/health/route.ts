import { getPool } from '@/lib/db';
import { privateJsonResponse } from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const pool = getPool();
    const res = await pool.query<{ version: string }>(
      `SELECT version FROM orderflow.schema_migrations ORDER BY version DESC LIMIT 1`,
    );
    return privateJsonResponse({
      status: 'ok',
      migrationVersion: res.rows[0]?.version ?? 'none',
    });
  } catch {
    return privateJsonResponse(
      { status: 'degraded', migrationVersion: null },
      503,
    );
  }
}
