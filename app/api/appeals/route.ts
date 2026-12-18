import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../src/lib/api-helpers.ts';
import { extractRequestMeta } from '../../../src/services/auth.service.ts';
import { submitAppeal } from '../../../src/services/moderation.service.ts';

const AppealSchema = z.object({
  moderationActionId: z.string().uuid(),
  statement: z.string().min(15).max(1500),
});

export async function POST(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const bodyRes = await parseJsonBody<unknown>(req, 16 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = AppealSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid appeal statement.', 400);
  }

  const { ipAddress, userAgent } = extractRequestMeta(req);
  const res = await submitAppeal({
    userId: authRes.auth.userId,
    moderationActionId: parsed.data.moderationActionId,
    statement: parsed.data.statement,
    ipAddress,
    userAgent,
  });

  if (!res.ok) {
    const status = res.error?.includes('already been submitted') ? 409 : 400;
    return jsonError(res.error || 'Failed to submit appeal.', status);
  }

  return NextResponse.json({ ok: true, appealId: res.appealId }, { status: 201 });
}
