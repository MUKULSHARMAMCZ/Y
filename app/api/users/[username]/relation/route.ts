import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  enforceRateLimit,
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../../../src/lib/security/rate-limit.ts';
import {
  toggleBlockUser,
  toggleFollowUser,
  toggleMuteUser,
} from '../../../../../src/services/user.service.ts';

const RelationSchema = z.object({
  action: z.enum(['FOLLOW', 'BLOCK', 'MUTE']),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ username: string }> }
) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const limited = await enforceRateLimit(
    req,
    'relation',
    RATE_LIMIT_POLICIES.GENERAL_MUTATION,
    authRes.auth.userId
  );
  if (limited) return limited;

  const { username } = await context.params;
  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = RelationSchema.safeParse(bodyRes.data);
  if (!parsed.success) return jsonError('Invalid relation action.', 400);

  if (parsed.data.action === 'FOLLOW') {
    const res = await toggleFollowUser(authRes.auth.userId, username);
    if (!res.ok) return jsonError(res.error || 'Follow action failed.', 400);
    return NextResponse.json(res);
  }

  if (parsed.data.action === 'BLOCK') {
    const res = await toggleBlockUser(authRes.auth.userId, username);
    if (!res.ok) return jsonError(res.error || 'Block action failed.', 400);
    return NextResponse.json(res);
  }

  const res = await toggleMuteUser(authRes.auth.userId, username);
  if (!res.ok) return jsonError(res.error || 'Mute action failed.', 400);
  return NextResponse.json(res);
}
