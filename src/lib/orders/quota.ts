import type { PoolClient } from 'pg';
import { getKolkataDateString } from '@/lib/dates';
import { AppError } from '@/lib/errors';

export const ACTOR_PER_MINUTE_LIMIT = 10;
export const WORKSPACE_PER_DAY_LIMIT = 100;
export const WORKSPACE_SENTINEL_USER_ID = '00000000-0000-0000-0000-000000000000';

/**
 * Atomically checks and increments both minute_actor and day_workspace quotas
 * inside the caller's transaction before model invocation.
 */
export async function checkAndIncrementExtractionQuota(
  client: PoolClient,
  workspaceId: string,
  userId: string,
  now: Date = new Date(),
): Promise<void> {
  const minuteStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString();
  const kolkataDate = getKolkataDateString(now);
  const dayStart = new Date(`${kolkataDate}T00:00:00+05:30`).toISOString();

  // Lock/increment actor minute bucket
  const minuteRes = await client.query<{ count: number }>(
    `INSERT INTO orderflow.extraction_usage (workspace_id, user_id, bucket_start, bucket_kind, count)
     VALUES ($1, $2, $3::timestamptz, 'minute_actor', 1)
     ON CONFLICT (workspace_id, user_id, bucket_kind, bucket_start)
     DO UPDATE SET count = orderflow.extraction_usage.count + 1
     WHERE orderflow.extraction_usage.count < $4
     RETURNING count`,
    [workspaceId, userId, minuteStart, ACTOR_PER_MINUTE_LIMIT],
  );

  if (minuteRes.rowCount === 0) {
    throw new AppError(
      429,
      'RATE_LIMIT_EXCEEDED',
      'Too many extraction requests this minute. Wait a moment or continue manually.',
    );
  }

  // Lock/increment workspace daily bucket
  const dayRes = await client.query<{ count: number }>(
    `INSERT INTO orderflow.extraction_usage (workspace_id, user_id, bucket_start, bucket_kind, count)
     VALUES ($1, $2, $3::timestamptz, 'day_workspace', 1)
     ON CONFLICT (workspace_id, user_id, bucket_kind, bucket_start)
     DO UPDATE SET count = orderflow.extraction_usage.count + 1
     WHERE orderflow.extraction_usage.count < $4
     RETURNING count`,
    [workspaceId, WORKSPACE_SENTINEL_USER_ID, dayStart, WORKSPACE_PER_DAY_LIMIT],
  );

  if (dayRes.rowCount === 0) {
    throw new AppError(
      429,
      'RATE_LIMIT_EXCEEDED',
      'Daily demo extraction limit reached for this workspace. Use manual item selection.',
    );
  }
}
