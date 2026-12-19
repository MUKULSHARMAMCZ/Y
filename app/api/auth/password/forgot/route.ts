import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { enforceRateLimit, jsonError, parseJsonBody } from '../../../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../../../src/lib/security/rate-limit.ts';
import { requestPasswordReset, verifyCsrfToken } from '../../../../../src/services/auth.service.ts';

const ForgotSchema = z.object({
  email: z.string().max(254),
});

export async function POST(req: NextRequest) {
  if (!verifyCsrfToken(req)) return jsonError('Invalid request origin.', 403);

  const limited = await enforceRateLimit(req, 'password_forgot', RATE_LIMIT_POLICIES.PASSWORD_FORGOT);
  if (limited) return limited;

  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;
  const parsed = ForgotSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError('Enter a valid email address.', 400);
  }

  const email = parsed.data.email.trim().toLowerCase();
  const limitedEmail = await enforceRateLimit(req, 'password_forgot_email', RATE_LIMIT_POLICIES.PASSWORD_FORGOT, email);
  if (limitedEmail) return limitedEmail;

  await requestPasswordReset({ req, email: parsed.data.email });

  return NextResponse.json({ ok: true, message: 'If an account exists for that email, a reset link is on its way.' }, { headers: { 'Cache-Control': 'no-store' } });
}
