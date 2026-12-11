import { eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../../src/db/index.ts';
import { profiles, sessions } from '../../../../src/db/schema.ts';
import { jsonError, requireAuth } from '../../../../src/lib/api-helpers.ts';
import {
  clearSessionCookies,
  extractRequestMeta,
  getAuthenticatedSession,
} from '../../../../src/services/auth.service.ts';
import { recordAuditLog } from '../../../../src/services/audit.service.ts';
import { ensureSeedData } from '../../../../src/services/seed.service.ts';

export async function GET(req: NextRequest) {
  await ensureSeedData();
  const auth = await getAuthenticatedSession(req);
  if (!auth) {
    return NextResponse.json(
      { authenticated: false, user: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, auth.userId))
    .limit(1);

  return NextResponse.json(
    {
      authenticated: true,
      user: {
        ...auth,
        profile: profile ?? null,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function DELETE(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const { ipAddress, userAgent } = extractRequestMeta(req);
  try {
    await db
      .update(sessions)
      .set({ revokedAt: new Date(), revokedReason: 'USER_LOGOUT' })
      .where(eq(sessions.id, authRes.auth.sessionId));

    await clearSessionCookies();
    await recordAuditLog({
      actorUserId: authRes.auth.userId,
      targetUserId: authRes.auth.userId,
      category: 'AUTH',
      eventType: 'SESSION_LOGOUT',
      ipAddress,
      userAgent,
      metadata: { sessionId: authRes.auth.sessionId },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Logout error:', error);
    return jsonError('Failed to end session.', 500);
  }
}
