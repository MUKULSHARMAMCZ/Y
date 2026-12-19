import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { enforceRateLimit, jsonError, parseJsonBody } from '../../../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../../../src/lib/security/rate-limit.ts';
import { clearSessionCookies, resetPasswordWithToken, verifyCsrfToken } from '../../../../../src/services/auth.service.ts';

const ResetSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().max(128),
});

export async function POST(req: NextRequest) {
  if (!verifyCsrfToken(req)) return jsonError('Invalid request origin.', 403);

  const limited = await enforceRateLimit(req, 'password_reset', RATE_LIMIT_POLICIES.PASSWORD_RESET);
  if (limited) return limited;

  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;
  const parsed = ResetSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid reset payload.', 400);
  }

  const res = await resetPasswordWithToken({ req, token: parsed.data.token, newPassword: parsed.data.password });
  if (!res.ok) return jsonError(res.error, 400);

  await clearSessionCookies();
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
