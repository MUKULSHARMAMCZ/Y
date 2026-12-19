import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  enforceRateLimit,
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../../../src/lib/security/rate-limit.ts';
import { togglePostInteraction } from '../../../../../src/services/post.service.ts';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const InteractSchema = z.object({
  type: z.enum(['LIKE', 'REPOST', 'BOOKMARK']),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const limited = await enforceRateLimit(
    req,
    'interact',
    RATE_LIMIT_POLICIES.GENERAL_MUTATION,
    authRes.auth.userId
  );
  if (limited) return limited;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) return jsonError('Invalid post identifier.', 400);

  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = InteractSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError('Invalid interaction type.', 400);
  }

  const res = await togglePostInteraction({
    userId: authRes.auth.userId,
    postId: id,
    type: parsed.data.type,
  });

  if (!res.ok) {
    return jsonError(res.error || 'Interaction failed.', 400);
  }

  return NextResponse.json({
    ok: true,
    type: parsed.data.type,
    active: res.active,
    count: res.count,
  });
}
