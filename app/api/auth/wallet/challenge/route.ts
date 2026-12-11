import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { enforceRateLimit, jsonError, parseJsonBody } from '../../../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../../../src/lib/security/rate-limit.ts';
import { createWalletChallenge } from '../../../../../src/services/auth.service.ts';

const ChallengeSchema = z.object({ walletAddress: z.string().min(32).max(44) });

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, 'wallet_challenge', RATE_LIMIT_POLICIES.WALLET_CHALLENGE);
  if (limited) return limited;

  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;
  const parsed = ChallengeSchema.safeParse(bodyRes.data);
  if (!parsed.success) return jsonError('Invalid wallet address.', 400);

  const res = await createWalletChallenge({ req, walletAddress: parsed.data.walletAddress });
  if (!res.ok) return jsonError(res.error || 'Could not start wallet sign-in.', 400);

  return NextResponse.json(
    { ok: true, challengeId: res.challengeId, message: res.message },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
