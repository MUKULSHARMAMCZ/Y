import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { enforceRateLimit, jsonError, parseJsonBody } from '../../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../../src/lib/security/rate-limit.ts';
import { setSessionCookies, signInWithPassword, verifyCsrfToken } from '../../../../src/services/auth.service.ts';

const LoginSchema = z.object({
  email: z.string().max(254),
  password: z.string().min(1).max(128),
});

export async function POST(req: NextRequest) {
  if (!verifyCsrfToken(req)) return jsonError('Invalid request origin.', 403);

  const limited = await enforceRateLimit(req, 'auth_login', RATE_LIMIT_POLICIES.AUTH_LOGIN);
  if (limited) return limited;

  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;
  const parsed = LoginSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid login details.', 400);
  }

  const email = parsed.data.email.trim().toLowerCase();
  const limitedEmail = await enforceRateLimit(req, 'auth_login_email', RATE_LIMIT_POLICIES.AUTH_LOGIN, email);
  if (limitedEmail) return limitedEmail;

  const res = await signInWithPassword({ req, email: parsed.data.email, password: parsed.data.password });
  if (!res.ok) return jsonError(res.error, res.httpStatus);

  await setSessionCookies(res.rawToken, res.rawCsrf, res.expiresAt);
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
