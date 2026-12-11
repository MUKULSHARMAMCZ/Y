import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../../src/lib/api-helpers.ts';
import {
  extractRequestMeta,
  revokeDeviceOrSession,
} from '../../../../src/services/auth.service.ts';
import { getSecurityOverview } from '../../../../src/services/user.service.ts';

const RevokeSchema = z.object({
  deviceId: z.string().uuid().optional(),
  sessionId: z.string().uuid().optional(),
});

export async function GET(req: NextRequest) {
  const authRes = await requireAuth(req, { skipCsrf: true });
  if ('response' in authRes) return authRes.response;

  const overview = await getSecurityOverview(authRes.auth.userId);
  return NextResponse.json(
    {
      ok: true,
      currentSessionId: authRes.auth.sessionId,
      currentDeviceId: authRes.auth.deviceId,
      ...overview,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function DELETE(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const bodyRes = await parseJsonBody<unknown>(req, 8 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = RevokeSchema.safeParse(bodyRes.data);
  if (!parsed.success || (!parsed.data.deviceId && !parsed.data.sessionId)) {
    return jsonError('Provide a valid deviceId or sessionId to revoke.', 400);
  }

  const { ipAddress, userAgent } = extractRequestMeta(req);
  const res = await revokeDeviceOrSession({
    auth: authRes.auth,
    targetDeviceId: parsed.data.deviceId,
    targetSessionId: parsed.data.sessionId,
    ipAddress,
    userAgent,
  });

  if (!res.ok) {
    return jsonError(res.error || 'Failed to revoke session or device.', 400);
  }

  return NextResponse.json({ ok: true });
}
