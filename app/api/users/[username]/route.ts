import { NextRequest, NextResponse } from 'next/server';
import { jsonError } from '../../../../src/lib/api-helpers.ts';
import { getAuthenticatedSession } from '../../../../src/services/auth.service.ts';
import { ensureSeedData } from '../../../../src/services/seed.service.ts';
import { getPublicProfileByUsername } from '../../../../src/services/user.service.ts';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ username: string }> }
) {
  await ensureSeedData();
  const { username } = await context.params;
  if (!username || username.length > 32) {
    return jsonError('Invalid username.', 400);
  }

  const auth = await getAuthenticatedSession(req);
  const profile = await getPublicProfileByUsername(
    username,
    auth?.userId ?? null
  );

  if (!profile) {
    return jsonError('Profile not found.', 404);
  }

  return NextResponse.json({ ok: true, profile });
}
