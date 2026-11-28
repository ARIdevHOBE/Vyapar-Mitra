import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireAuthenticatedActor } from '@/lib/auth';
import { withActorTx } from '@/lib/db';
import { AppError, createRequestId, toErrorResponseBody } from '@/lib/errors';
import { getWorkspaceOrderById } from '@/lib/orders/catalog';
import { privateJsonResponse } from '@/lib/security';

export const dynamic = 'force-dynamic';

const IdSchema = z.string().uuid();

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId();

  try {
    const actor = await requireAuthenticatedActor();
    const { id } = await context.params;
    if (!IdSchema.safeParse(id).success) {
      throw new AppError(404, 'NOT_FOUND', 'Order not found.');
    }

    const order = await withActorTx(actor.userId, (client) =>
      getWorkspaceOrderById(client, actor.workspaceId, id),
    );

    if (!order) {
      throw new AppError(404, 'NOT_FOUND', 'Order not found.');
    }

    return privateJsonResponse({ requestId, order }, 200, requestId);
  } catch (err) {
    const { status, body } = toErrorResponseBody(err, requestId);
    return privateJsonResponse(body, status, requestId);
  }
}
