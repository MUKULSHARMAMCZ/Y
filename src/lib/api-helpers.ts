import { NextRequest, NextResponse } from 'next/server';
import {
  extractRequestMeta,
  getAuthenticatedSession,
  verifyCsrfToken,
  type AuthenticatedContext,
} from '../services/auth.service.ts';
import {
  checkSharedRateLimit,
  type RateLimitPolicy,
} from './security/rate-limit.ts';

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json(
    { error: message, ...(extra ?? {}) },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}

export async function enforceRateLimit(
  req: NextRequest,
  bucketPrefix: string,
  policy: RateLimitPolicy,
  customSubject?: string
): Promise<NextResponse | null> {
  const { ipAddress } = extractRequestMeta(req);
  const subject = customSubject || ipAddress;
  const result = await checkSharedRateLimit(`${bucketPrefix}:${subject}`, policy);
  if (!result.allowed) {
    return NextResponse.json(
      {
        error: `Too many requests. Please wait ${result.retryAfterSeconds} seconds before retrying.`,
        retryAfterSeconds: result.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(result.retryAfterSeconds),
          'Cache-Control': 'no-store',
        },
      }
    );
  }
  return null;
}

export async function requireAuth(
  req: NextRequest,
  options?: {
    requireModerator?: boolean;
    requireAdmin?: boolean;
    skipCsrf?: boolean;
  }
): Promise<{ auth: AuthenticatedContext } | { response: NextResponse }> {
  if (!options?.skipCsrf && !verifyCsrfToken(req)) {
    return {
      response: jsonError('Invalid or missing CSRF verification token.', 403),
    };
  }

  const auth = await getAuthenticatedSession(req);
  if (!auth) {
    return { response: jsonError('Authentication required.', 401) };
  }

  if (options?.requireAdmin && auth.role !== 'ADMIN') {
    return { response: jsonError('Administrator privileges required.', 403) };
  }

  if (
    options?.requireModerator &&
    auth.role !== 'MODERATOR' &&
    auth.role !== 'ADMIN'
  ) {
    return {
      response: jsonError('Authorized human moderator access required.', 403),
    };
  }

  return { auth };
}

export async function parseJsonBody<T>(
  req: NextRequest,
  maxBytes = 64 * 1024
): Promise<{ data?: T; error?: NextResponse }> {
  const contentLength = Number(req.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    return { error: jsonError('Request payload exceeds maximum allowed size.', 413) };
  }
  try {
    const text = await req.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      return { error: jsonError('Request payload exceeds maximum allowed size.', 413) };
    }
    const parsed = JSON.parse(text) as T;
    return { data: parsed };
  } catch {
    return { error: jsonError('Malformed JSON payload.', 400) };
  }
}
