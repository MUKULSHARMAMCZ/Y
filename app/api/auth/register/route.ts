import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { enforceRateLimit, jsonError, parseJsonBody } from '../../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../../src/lib/security/rate-limit.ts';
import { registerWithPassword, setSessionCookies, verifyCsrfToken } from '../../../../src/services/auth.service.ts';

const RegisterSchema = z.object({
  email: z.string().max(254),
  password: z.string().max(128),
  username: z.string().min(3).max(24),
  displayName: z.string().min(2).max(50),
  ageConfirmed: z.literal(true, { message: 'You must confirm that you are at least 18 years old.' }),
});

export async function POST(req: NextRequest) {
  if (!verifyCsrfToken(req)) return jsonError('Invalid request origin.', 403);

  const limited = await enforceRateLimit(req, 'auth_register', RATE_LIMIT_POLICIES.AUTH_REGISTER);
  if (limited) return limited;

  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;
  const parsed = RegisterSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid registration details.', 400);
  }

  const res = await registerWithPassword({ req, ...parsed.data });
  if (!res.ok) return jsonError(res.error, 400);

  await setSessionCookies(res.rawToken, res.rawCsrf, res.expiresAt);
  return NextResponse.json({ ok: true, username: res.username }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
