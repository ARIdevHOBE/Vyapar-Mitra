import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireSessionUser, resolveActorWorkspaceInTx } from '@/lib/auth';
import { withActorTx } from '@/lib/db';
import { AppError, createRequestId, toErrorResponseBody } from '@/lib/errors';
import { MAX_LINE_QUANTITY, MAX_ORDER_LINES } from '@/lib/money';
import { buildOrderPreview } from '@/lib/orders/preview';
import { assertSameOrigin, privateJsonResponse } from '@/lib/security';

export const dynamic = 'force-dynamic';

const PreviewRequestSchema = z
  .object({
    draftId: z.string().uuid(),
    customerId: z.string().uuid().nullable(),
    discountRequest: z.enum(['none', 'usual', 'other']),
    deliveryDate: z.string().max(40).nullable(),
    deliveryTimeText: z.string().max(240).nullable(),
    deliveryAddress: z.string().max(240).nullable(),
    notes: z.string().max(240).nullable(),
    lines: z
      .array(
        z
          .object({
            clientLineId: z.string().min(1).max(80),
            productId: z.string().uuid().nullable(),
            quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY).nullable(),
            unitText: z.string().max(80).nullable().optional(),
          })
          .strict(),
      )
      .max(MAX_ORDER_LINES),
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

    const parsed = PreviewRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_ENVELOPE', 'Invalid preview request payload.');
    }

    const preview = await withActorTx(session.userId, async (client) => {
      const actor = await resolveActorWorkspaceInTx(client, session.userId, session.email);
      return buildOrderPreview(client, {
        actorId: actor.userId,
        workspaceId: actor.workspaceId,
        input: parsed.data,
      });
    });

    if (!preview.valid) {
      const firstIssue = preview.issues[0];
      return privateJsonResponse(
        {
          requestId,
          preview,
          error: {
            code: 'BUSINESS_VALIDATION',
            message: firstIssue?.message ?? 'Resolve order issues before confirming.',
            field: firstIssue?.field,
            lineIndex: firstIssue?.lineIndex,
            requestId,
          },
        },
        422,
        requestId,
      );
    }

    return privateJsonResponse({ requestId, preview }, 200, requestId);
  } catch (err) {
    const { status, body } = toErrorResponseBody(err, requestId);
    console.error('preview_error', status, body.error.code, body.error.message);
    return privateJsonResponse(body, status, requestId);
  }
}
