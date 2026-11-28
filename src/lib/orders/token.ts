import crypto from 'node:crypto';
import { getSigningConfig } from '@/lib/env';
import { AppError } from '@/lib/errors';

export const PREVIEW_TOKEN_TTL_MS = 10 * 60 * 1000;

export interface ReviewedOrderLine {
  position: number;
  productId: string;
  sku: string;
  name: string;
  variantLabel: string;
  sellUnit: string;
  quantity: number;
  unitPricePaise: string;
  grossPaise: string;
  discountPaise: string;
  netPaise: string;
}

export interface ReviewedOrderContent {
  version: 1;
  workspaceId: string;
  draftId: string;
  customer: {
    id: string;
    name: string;
    locality: string;
  };
  deliveryDate: string | null;
  timeInstruction: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  discountRequested: boolean;
  discountBps: number;
  grossPaise: string;
  discountPaise: string;
  totalPaise: string;
  lines: ReviewedOrderLine[];
}

export interface PreviewTokenPayload {
  v: 1;
  keyId: string;
  actorId: string;
  expiresAt: string;
  reviewedDigest: string;
  content: ReviewedOrderContent;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(',')}}`;
}

export function computeReviewedDigest(content: ReviewedOrderContent): string {
  return crypto
    .createHash('sha256')
    .update(canonicalJson(content), 'utf8')
    .digest('hex');
}

function signEncodedPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');
}

export function createSignedPreviewToken(
  params: {
    actorId: string;
    content: ReviewedOrderContent;
    now?: Date;
  },
  signingOverride?: { secret: string; keyId: string },
): { token: string; expiresAt: string; reviewedDigest: string } {
  const { secret, keyId } = signingOverride ?? getSigningConfig();
  const now = params.now ?? new Date();
  const expiresAt = new Date(now.getTime() + PREVIEW_TOKEN_TTL_MS).toISOString();
  const reviewedDigest = computeReviewedDigest(params.content);

  const payload: PreviewTokenPayload = {
    v: 1,
    keyId,
    actorId: params.actorId,
    expiresAt,
    reviewedDigest,
    content: params.content,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signEncodedPayload(encodedPayload, secret);

  return {
    token: `v1.${encodedPayload}.${signature}`,
    expiresAt,
    reviewedDigest,
  };
}

export function verifySignedPreviewToken(
  token: string,
  expectedActorId: string,
  expectedWorkspaceId: string,
  now: Date = new Date(),
  signingOverride?: { secret: string; keyId: string },
): { payload: PreviewTokenPayload; isExpired: boolean } {
  const { secret } = signingOverride ?? getSigningConfig();

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new AppError(400, 'INVALID_ENVELOPE', 'Malformed preview token.');
  }

  const encodedPayload = parts[1]!;
  const providedSig = parts[2]!;
  const expectedSig = signEncodedPayload(encodedPayload, secret);

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Invalid preview token signature.');
  }

  let payload: PreviewTokenPayload;
  try {
    payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as PreviewTokenPayload;
  } catch {
    throw new AppError(400, 'INVALID_ENVELOPE', 'Unreadable preview token payload.');
  }

  if (
    !payload ||
    payload.v !== 1 ||
    !payload.actorId ||
    !payload.expiresAt ||
    !payload.reviewedDigest ||
    !payload.content
  ) {
    throw new AppError(400, 'INVALID_ENVELOPE', 'Incomplete preview token.');
  }

  if (
    payload.actorId !== expectedActorId ||
    payload.content.workspaceId !== expectedWorkspaceId
  ) {
    throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Preview token does not belong to this operator.');
  }

  const recomputedDigest = computeReviewedDigest(payload.content);
  if (recomputedDigest !== payload.reviewedDigest) {
    throw new AppError(400, 'INVALID_ENVELOPE', 'Preview token digest mismatch.');
  }

  const expiresMs = Date.parse(payload.expiresAt);
  if (!Number.isFinite(expiresMs)) {
    throw new AppError(400, 'INVALID_ENVELOPE', 'Preview token expiry is invalid.');
  }

  return {
    payload,
    isExpired: now.getTime() > expiresMs,
  };
}
