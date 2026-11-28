import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { PoolClient } from 'pg';
import { withActorTx } from './db';
import { getSupabasePublicConfig, isSupabaseConfigured } from './env';
import { AppError } from './errors';

const LOCAL_DEMO_OPERATOR = {
  userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'operator.a@orderflow.local',
};

export interface AuthenticatedActor {
  userId: string;
  email: string | null;
  workspaceId: string;
  workspaceName: string;
  timezone: 'Asia/Kolkata';
  currency: 'INR';
}

export async function createSupabaseServerClient() {
  const { url, anonKey } = getSupabasePublicConfig();
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called inside Server Component where cookies cannot be mutated.
        }
      },
    },
  });
}

export async function requireSessionUser(): Promise<{
  userId: string;
  email: string | null;
}> {
  if (!isSupabaseConfigured()) {
    return LOCAL_DEMO_OPERATOR;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      console.error('requireSessionUser_failed', error?.status ?? 'no_user', error?.message ?? '');
      throw new AppError(401, 'UNAUTHORIZED', 'Sign in required.');
    }
    return {
      userId: data.user.id,
      email: data.user.email ?? null,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication session expired or invalid.');
  }
}

export async function resolveActorWorkspaceInTx(
  client: PoolClient,
  userId: string,
  email: string | null,
): Promise<AuthenticatedActor> {
  const res = await client.query<{
    workspace_id: string;
    workspace_name: string;
    timezone: 'Asia/Kolkata';
    currency: 'INR';
  }>(
    `SELECT w.id AS workspace_id, w.name AS workspace_name, w.timezone, w.currency
     FROM orderflow.members m
     JOIN orderflow.workspaces w ON w.id = m.workspace_id
     WHERE m.user_id = $1
     LIMIT 1`,
    [userId],
  );

  const row = res.rows[0];
  if (!row) {
    throw new AppError(401, 'UNAUTHORIZED', 'Operator is not assigned to a workspace.');
  }

  return {
    userId,
    email,
    workspaceId: row.workspace_id,
    workspaceName: row.workspace_name,
    timezone: row.timezone,
    currency: row.currency,
  };
}

/**
 * Verifies the active Supabase session server-side and resolves workspace membership
 * inside a transaction-local RLS context.
 */
export async function requireAuthenticatedActor(): Promise<AuthenticatedActor> {
  const { userId, email } = await requireSessionUser();
  return withActorTx(userId, (client) =>
    resolveActorWorkspaceInTx(client, userId, email),
  );
}
