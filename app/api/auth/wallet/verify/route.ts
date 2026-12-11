import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { enforceRateLimit, jsonError, parseJsonBody } from '../../../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../../../src/lib/security/rate-limit.ts';
import { setSessionCookies, verifyWalletChallenge } from '../../../../../src/services/auth.service.ts';

const VerifySchema = z.object({
  challengeId: z.string().uuid(),
  signature: z.string().min(80).max(100), // base64 of a 64-byte Ed25519 signature
});

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, 'wallet_verify', RATE_LIMIT_POLICIES.WALLET_VERIFY);
  if (limited) return limited;

  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;
  const parsed = VerifySchema.safeParse(bodyRes.data);
  if (!parsed.success) return jsonError('Invalid sign-in payload.', 400);

  const result = await verifyWalletChallenge({
    req,
    challengeId: parsed.data.challengeId,
    signature: Buffer.from(parsed.data.signature, 'base64'),
  });

  if (result.status === 'REJECTED') return jsonError(result.error, result.httpStatus);
  if (result.status === 'REGISTRATION_REQUIRED') {
    return NextResponse.json(
      { ok: true, status: result.status, registrationToken: result.registrationToken },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  await setSessionCookies(result.rawToken, result.rawCsrf, result.expiresAt);
  return NextResponse.json({ ok: true, status: result.status }, { headers: { 'Cache-Control': 'no-store' } });
}
