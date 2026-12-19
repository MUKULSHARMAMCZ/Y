import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  enforceRateLimit,
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../../../src/lib/security/rate-limit.ts';
import { changePassword } from '../../../../../src/services/auth.service.ts';

const ChangeSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().max(128),
});

export async function POST(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;
  const auth = authRes.auth;

  const limited = await enforceRateLimit(req, 'password_change', RATE_LIMIT_POLICIES.PASSWORD_CHANGE, auth.userId);
  if (limited) return limited;

  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;
  const parsed = ChangeSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid password change payload.', 400);
  }

  const res = await changePassword({ auth, currentPassword: parsed.data.currentPassword, newPassword: parsed.data.newPassword, req });
  if (!res.ok) return jsonError(res.error, 400);

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
