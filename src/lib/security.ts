import { NextResponse, type NextRequest } from 'next/server';
import { AppError } from './errors';

/**
 * Validates that cookie-authenticated mutations come strictly from same-origin.
 * Rejects missing or mismatched Origin headers (TESTING.md security gate).
 */
export function assertSameOrigin(request: NextRequest): void {
  const origin = request.headers.get('origin');
  if (!origin) {
    throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Missing Origin header on mutation request.');
  }

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Malformed Origin header.');
  }

  const forwardedHost = request.headers.get('x-forwarded-host');
  const host = forwardedHost || request.headers.get('host');
  const protoHeader = request.headers.get('x-forwarded-proto');
  const requestProtocol = protoHeader
    ? `${protoHeader.split(',')[0]!.trim()}:`
    : request.nextUrl.protocol;

  const expectedOrigins = new Set<string>();
  if (host) {
    expectedOrigins.add(`${requestProtocol}//${host}`);
  }
  if (process.env.NEXT_PUBLIC_APP_URL) {
    try {
      expectedOrigins.add(new URL(process.env.NEXT_PUBLIC_APP_URL).origin);
    } catch {
      // Ignore invalid env URL.
    }
  }

  if (!expectedOrigins.has(originUrl.origin)) {
    throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Cross-origin mutation request rejected.');
  }
}

export function privateJsonResponse<T>(
  data: T,
  status = 200,
  requestId?: string,
): NextResponse<T> {
  const headers: Record<string, string> = {
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
  };
  if (requestId) {
    headers['X-Request-Id'] = requestId;
  }
  return NextResponse.json(data, { status, headers });
}
