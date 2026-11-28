import type { NextRequest } from 'next/server';
import { requireAuthenticatedActor } from '@/lib/auth';
import { withActorTx } from '@/lib/db';
import { createRequestId, toErrorResponseBody } from '@/lib/errors';
import { searchWorkspaceCustomers } from '@/lib/orders/catalog';
import { privateJsonResponse } from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const requestId = createRequestId();

  try {
    const actor = await requireAuthenticatedActor();
    const q = request.nextUrl.searchParams.get('q') ?? '';
    const cursor = request.nextUrl.searchParams.get('cursor');

    const result = await withActorTx(actor.userId, (client) =>
      searchWorkspaceCustomers(client, actor.workspaceId, q, cursor, 25),
    );

    return privateJsonResponse({ requestId, ...result }, 200, requestId);
  } catch (err) {
    const { status, body } = toErrorResponseBody(err, requestId);
    return privateJsonResponse(body, status, requestId);
  }
}
