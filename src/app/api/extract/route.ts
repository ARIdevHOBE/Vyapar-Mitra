import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireSessionUser, resolveActorWorkspaceInTx } from '@/lib/auth';
import { getKolkataDateString } from '@/lib/dates';
import { withActorTx } from '@/lib/db';
import { AppError, createRequestId, toErrorResponseBody } from '@/lib/errors';
import { extractOrderWithFallback } from '@/lib/intelligence/extractor';
import { applyExtractionToDraft, type ProposedDraftLine } from '@/lib/intelligence/resolver';
import { validateUtteranceText } from '@/lib/normalize';
import { getCachedWorkspaceCatalog } from '@/lib/orders/catalog';
import { checkAndIncrementExtractionQuota } from '@/lib/orders/quota';
import { assertSameOrigin, privateJsonResponse } from '@/lib/security';

export const dynamic = 'force-dynamic';

const ExtractRequestSchema = z
  .object({
    draftId: z.string().uuid(),
    text: z.string(),
    anchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    activeRowIndex: z.number().int().min(0).max(19).nullable().optional(),
    existingDraft: z
      .object({
        customerId: z.string().uuid().nullable(),
        customerName: z.string().max(240).nullable().optional(),
        deliveryDate: z.string().nullable(),
        deliveryDateText: z.string().nullable(),
        deliveryTimeText: z.string().nullable(),
        deliveryAddress: z.string().nullable(),
        notes: z.string().nullable(),
        discountRequest: z.enum(['none', 'usual', 'other']),
        lines: z.array(z.any()).max(20),
      })
      .optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  const requestId = createRequestId();
  const startedAt = Date.now();
  let failureCode: string | null = null;

  try {
    assertSameOrigin(request);
    const session = await requireSessionUser();

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      throw new AppError(400, 'INVALID_ENVELOPE', 'Request body must be valid JSON.');
    }

    const parsedBody = ExtractRequestSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      throw new AppError(400, 'INVALID_ENVELOPE', 'Invalid extraction request payload.');
    }

    const textCheck = validateUtteranceText(parsedBody.data.text);
    if (!textCheck.ok) {
      throw new AppError(400, 'INVALID_ENVELOPE', textCheck.message, { field: 'text' });
    }

    // 1. Atomically enforce quota and read workspace customers/products inside one DB transaction.
    const { customers, products } = await withActorTx(session.userId, async (client) => {
      const actor = await resolveActorWorkspaceInTx(client, session.userId, session.email);
      await checkAndIncrementExtractionQuota(client, actor.workspaceId, actor.userId);
      return getCachedWorkspaceCatalog(client, actor.workspaceId, actor.userId);
    });

    const existingLines = (parsedBody.data.existingDraft?.lines ?? []) as ProposedDraftLine[];
    const activeRowIndex = parsedBody.data.activeRowIndex ?? null;
    const activeRowLabel =
      activeRowIndex !== null && existingLines[activeRowIndex]
        ? existingLines[activeRowIndex]!.name ??
          existingLines[activeRowIndex]!.productText ??
          `Row ${activeRowIndex + 1}`
        : null;

    // 2. Call model/local extraction outside open DB transaction so pool connections are never held across model latency.
    const outcome = await extractOrderWithFallback({
      text: textCheck.trimmed,
      customers,
      products,
      context: {
        activeRowIndex,
        activeRowLabel,
        existingCustomerName: parsedBody.data.existingDraft?.customerName ?? null,
        existingLines: existingLines.map((l, idx) => ({
          position: idx + 1,
          label: l.name ?? l.productText,
          quantity: l.quantity,
          sellUnit: l.sellUnit,
        })),
      },
    });

    // 3. Deterministic workspace resolution & date anchoring.
    const anchorIsoDate = parsedBody.data.anchorDate ?? getKolkataDateString();
    const applied = applyExtractionToDraft({
      extraction: outcome.extraction,
      submittedText: textCheck.trimmed,
      anchorIsoDate,
      customers,
      products,
      existingDraft: parsedBody.data.existingDraft
        ? {
            ...parsedBody.data.existingDraft,
            lines: existingLines,
          }
        : undefined,
      activeRowIndex,
      localDiagnostics: outcome.localDiagnostics,
    });

    const issueCount =
      applied.basketIssues.length +
      applied.lines.reduce((sum, l) => sum + l.issues.length, 0);

    // Log ONLY metadata (no prompts, text, addresses, API keys, or tokens).
    console.info(
      JSON.stringify({
        event: 'extract_complete',
        requestId,
        providerUsed: outcome.providerUsed ?? 'local',
        fallbackUsed: Boolean(outcome.fallbackUsed),
        fallbackReason: outcome.fallbackReason ?? null,
        model: outcome.model,
        elapsedMs: outcome.elapsedMs,
        totalMs: Date.now() - startedAt,
        inputTokens: outcome.inputTokens,
        outputTokens: outcome.outputTokens,
        lineCount: applied.lines.length,
        issueCount,
      }),
    );

    return privateJsonResponse(
      {
        requestId,
        anchorDate: anchorIsoDate,
        extraction: outcome.extraction,
        draft: applied,
        meta: {
          providerUsed: outcome.providerUsed ?? 'local',
          fallbackUsed: Boolean(outcome.fallbackUsed),
          fallbackReason: outcome.fallbackReason ?? null,
          model: outcome.model,
          elapsedMs: outcome.elapsedMs,
          normalizedTranscript: outcome.localDiagnostics?.normalizedTranscript ?? null,
        },
      },
      200,
      requestId,
    );
  } catch (err) {
    const { status, body } = toErrorResponseBody(err, requestId);
    failureCode = body.error.code;
    console.info(
      JSON.stringify({
        event: 'extract_failed',
        requestId,
        elapsedMs: Date.now() - startedAt,
        failureCode,
      }),
    );
    return privateJsonResponse(body, status, requestId);
  }
}
