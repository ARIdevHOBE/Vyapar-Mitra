import type { NextRequest } from 'next/server';
import { requireAuthenticatedActor } from '@/lib/auth';
import { withActorTx } from '@/lib/db';
import { createRequestId, toErrorResponseBody } from '@/lib/errors';
import { listWorkspaceOrders } from '@/lib/orders/catalog';
import { privateJsonResponse } from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const requestId = createRequestId();

  try {
    const actor = await requireAuthenticatedActor();
    const cursor = request.nextUrl.searchParams.get('cursor');

    const result = await withActorTx(actor.userId, (client) =>
      listWorkspaceOrders(client, actor.workspaceId, cursor, 25),
    );

    return privateJsonResponse({ requestId, ...result }, 200, requestId);
  } catch (err) {
    const { status, body } = toErrorResponseBody(err, requestId);
    return privateJsonResponse(body, status, requestId);
  }
}
