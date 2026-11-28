import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireSessionUser, resolveActorWorkspaceInTx } from '@/lib/auth';
import { withActorTx } from '@/lib/db';
import { AppError, createRequestId, toErrorResponseBody } from '@/lib/errors';
import { confirmOrderTransaction } from '@/lib/orders/confirm';
import { invalidateWorkspaceCatalogCache } from '@/lib/orders/catalog';
import { assertSameOrigin, privateJsonResponse } from '@/lib/security';

export const dynamic = 'force-dynamic';

const ConfirmRequestSchema = z
  .object({
    token: z.string().min(10).max(32_768),
  })
  .strict();

export async function POST(request: NextRequest) {
  const requestId = createRequestId();

  try {
    assertSameOrigin(request);
    const session = await requireSessionUser();

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      throw new AppError(400, 'INVALID_ENVELOPE', 'Request body must be valid JSON.');
    }

    const parsed = ConfirmRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_ENVELOPE', 'Invalid confirmation request.');
    }

    const result = await withActorTx(session.userId, async (client) => {
      const actor = await resolveActorWorkspaceInTx(client, session.userId, session.email);
      const confirmed = await confirmOrderTransaction(client, {
        token: parsed.data.token,
        actorId: actor.userId,
        workspaceId: actor.workspaceId,
      });
      return { ...confirmed, workspaceId: actor.workspaceId };
    });

    invalidateWorkspaceCatalogCache(result.workspaceId);

    return privateJsonResponse(
      {
        requestId,
        replayed: result.replayed,
        order: result.order,
      },
      result.status,
      requestId,
    );
  } catch (err) {
    const { status, body } = toErrorResponseBody(err, requestId);
    return privateJsonResponse(body, status, requestId);
  }
}
