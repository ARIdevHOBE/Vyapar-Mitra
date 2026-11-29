import type { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  requireAuthenticatedActor,
  requireSessionUser,
  resolveActorWorkspaceInTx,
} from '@/lib/auth';
import { withActorTx } from '@/lib/db';
import { AppError, createRequestId, toErrorResponseBody } from '@/lib/errors';
import { normalizeLookupKey } from '@/lib/normalize';
import {
  checkWorkspaceCustomerDuplicates,
  createWorkspaceCustomer,
  invalidateWorkspaceCatalogCache,
  searchWorkspaceCustomers,
} from '@/lib/orders/catalog';
import { assertSameOrigin, privateJsonResponse } from '@/lib/security';

export const dynamic = 'force-dynamic';

const CreateCustomerSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    locality: z.string().trim().min(1).max(160),
    defaultAddress: z.string().trim().max(240).nullable().optional(),
    discountBps: z.number().int().min(0).max(10_000).optional(),
    confirmDuplicate: z.boolean().optional(),
  })
  .strict();

export async function GET(request: NextRequest) {
  const requestId = createRequestId();

  try {
    const actor = await requireAuthenticatedActor();
    const checkName = request.nextUrl.searchParams.get('checkName');
    if (checkName !== null) {
      const locality = request.nextUrl.searchParams.get('locality') ?? '';
      const duplicates = await withActorTx(actor.userId, (client) =>
        checkWorkspaceCustomerDuplicates(client, actor.workspaceId, checkName, locality),
      );
      return privateJsonResponse({ requestId, ...duplicates }, 200, requestId);
    }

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

    const parsed = CreateCustomerSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(
        400,
        'INVALID_ENVELOPE',
        'Enter a valid customer name, locality, and optional discount (0-100%).',
      );
    }

    if (!normalizeLookupKey(parsed.data.name) || !normalizeLookupKey(parsed.data.locality)) {
      throw new AppError(
        400,
        'BUSINESS_VALIDATION',
        'Customer name and locality are required.',
        { field: 'name' },
      );
    }

    const outcome = await withActorTx(session.userId, async (client) => {
      const actor = await resolveActorWorkspaceInTx(client, session.userId, session.email);
      const res = await createWorkspaceCustomer(client, actor.workspaceId, parsed.data);
      return { res, workspaceId: actor.workspaceId };
    });

    if (outcome.res.status === 'exact_duplicate') {
      const existing = outcome.res.existingCustomer;
      return privateJsonResponse(
        {
          requestId,
          existingCustomer: existing,
          error: {
            code: 'DUPLICATE_CUSTOMER' as const,
            message: `Customer "${existing.name}" in "${existing.locality}" already exists in this workspace.`,
            field: 'name',
            requestId,
          },
        },
        409,
        requestId,
      );
    }

    if (outcome.res.status === 'potential_duplicate') {
      return privateJsonResponse(
        {
          requestId,
          potentialDuplicates: outcome.res.potentialDuplicates,
          error: {
            code: 'POTENTIAL_DUPLICATE' as const,
            message: 'Similar customer records already exist. Confirm to create a new record or select an existing customer.',
            field: 'name',
            requestId,
          },
        },
        409,
        requestId,
      );
    }

    invalidateWorkspaceCatalogCache(outcome.workspaceId);

    return privateJsonResponse(
      {
        requestId,
        customer: outcome.res.customer,
      },
      201,
      requestId,
    );
  } catch (err) {
    const { status, body } = toErrorResponseBody(err, requestId);
    return privateJsonResponse(body, status, requestId);
  }
}
