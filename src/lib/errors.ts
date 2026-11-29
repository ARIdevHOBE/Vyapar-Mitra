import crypto from 'node:crypto';

export type ErrorCode =
  | 'INVALID_ENVELOPE'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN_ORIGIN'
  | 'NOT_FOUND'
  | 'CONFLICT_DRAFT'
  | 'STALE_REVIEW'
  | 'PREVIEW_EXPIRED'
  | 'BUSINESS_VALIDATION'
  | 'DUPLICATE_CUSTOMER'
  | 'POTENTIAL_DUPLICATE'
  | 'RATE_LIMIT_EXCEEDED'
  | 'EXTRACTION_TIMEOUT'
  | 'EXTRACTION_INVALID'
  | 'PROVIDER_UNAVAILABLE'
  | 'DATABASE_UNAVAILABLE';

export interface ApiErrorDetail {
  code: ErrorCode;
  message: string;
  field?: string;
  lineIndex?: number;
  existingOrderId?: string;
  requestId: string;
}

export class AppError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;
  public readonly field?: string;
  public readonly lineIndex?: number;
  public readonly existingOrderId?: string;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    opts?: { field?: string; lineIndex?: number; existingOrderId?: string },
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.field = opts?.field;
    this.lineIndex = opts?.lineIndex;
    this.existingOrderId = opts?.existingOrderId;
  }
}

export function createRequestId(): string {
  return crypto.randomUUID();
}

export function toErrorResponseBody(err: unknown, requestId: string): {
  status: number;
  body: { error: ApiErrorDetail };
} {
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: {
        error: {
          code: err.code,
          message: err.message,
          ...(err.field !== undefined ? { field: err.field } : {}),
          ...(err.lineIndex !== undefined ? { lineIndex: err.lineIndex } : {}),
          ...(err.existingOrderId !== undefined
            ? { existingOrderId: err.existingOrderId }
            : {}),
          requestId,
        },
      },
    };
  }

  return {
    status: 503,
    body: {
      error: {
        code: 'PROVIDER_UNAVAILABLE',
        message: 'Service temporarily unavailable. Please retry.',
        requestId,
      },
    },
  };
}
