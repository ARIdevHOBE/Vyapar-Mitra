import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { AppError, toErrorResponseBody } from '@/lib/errors';
import { assertSameOrigin } from '@/lib/security';

describe('HTTP origin checks and error envelope', () => {
  it('rejects mutation requests with missing or foreign Origin header', () => {
    const missingOrigin = new NextRequest('http://localhost:3000/api/preview', {
      method: 'POST',
      headers: { host: 'localhost:3000' },
    });
    expect(() => assertSameOrigin(missingOrigin)).toThrowError(AppError);

    const foreignOrigin = new NextRequest('http://localhost:3000/api/confirm', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://evil.example.com',
      },
    });
    expect(() => assertSameOrigin(foreignOrigin)).toThrowError(AppError);

    const sameOrigin = new NextRequest('http://localhost:3000/api/confirm', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
      },
    });
    expect(() => assertSameOrigin(sameOrigin)).not.toThrow();
  });

  it('formats error responses with code, field/lineIndex, and requestId without leaking internals', () => {
    const err = new AppError(409, 'STALE_REVIEW', 'Stock changed.', {
      field: 'lines',
      lineIndex: 1,
    });
    const out = toErrorResponseBody(err, 'req-123');
    expect(out.status).toBe(409);
    expect(out.body).toEqual({
      error: {
        code: 'STALE_REVIEW',
        message: 'Stock changed.',
        field: 'lines',
        lineIndex: 1,
        requestId: 'req-123',
      },
    });
  });
});
