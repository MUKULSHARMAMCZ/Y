import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../src/lib/api-helpers.ts';
import {
  clearSessionCookies,
  extractRequestMeta,
} from '../../../src/services/auth.service.ts';
import {
  deleteAccountPermanently,
  exportAccountData,
  updateUserSettings,
} from '../../../src/services/user.service.ts';

const UpdateSettingsSchema = z.object({
  displayName: z.string().min(2).max(50).optional(),
  bio: z.string().max(280).optional(),
  location: z.string().max(80).optional(),
  website: z.string().max(120).optional(),
  avatarUrl: z.string().max(200).nullable().optional(),
  coverUrl: z.string().max(200).nullable().optional(),
  isPrivate: z.boolean().optional(),
  allowMentions: z.enum(['EVERYONE', 'FOLLOWING', 'NONE']).optional(),
  notifyFollows: z.boolean().optional(),
  notifyLikes: z.boolean().optional(),
  notifyReplies: z.boolean().optional(),
  notifyReposts: z.boolean().optional(),
  notifyMentions: z.boolean().optional(),
  notifySecurity: z.boolean().optional(),
  notifyModeration: z.boolean().optional(),
});

const DeleteAccountSchema = z.object({
  confirmUsername: z.string().min(3).max(30),
  password: z.string().min(1).max(128),
});

export async function GET(req: NextRequest) {
  const authRes = await requireAuth(req, { skipCsrf: true });
  if ('response' in authRes) return authRes.response;

  const { ipAddress, userAgent } = extractRequestMeta(req);
  const exported = await exportAccountData(
    authRes.auth.userId,
    ipAddress,
    userAgent
  );
  if (!exported) return jsonError('Account not found.', 404);

  return NextResponse.json(exported, {
    headers: {
      'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="project-y-export-${authRes.auth.username}.json"`,
    },
  });
}

export async function PATCH(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const bodyRes = await parseJsonBody<unknown>(req, 16 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = UpdateSettingsSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid settings update.', 400);
  }

  const res = await updateUserSettings(authRes.auth.userId, parsed.data);
  if (!res.ok) return jsonError(res.error || 'Failed to save settings.', 400);

  return NextResponse.json({ ok: true, profile: res.profile });
}

export async function DELETE(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const bodyRes = await parseJsonBody<unknown>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = DeleteAccountSchema.safeParse(bodyRes.data);
  if (
    !parsed.success ||
    parsed.data.confirmUsername.trim().toLowerCase() !==
      authRes.auth.username.toLowerCase()
  ) {
    return jsonError(
      'Type your exact username to confirm permanent account deletion.',
      400
    );
  }

  const { ipAddress, userAgent } = extractRequestMeta(req);
  const res = await deleteAccountPermanently(
    authRes.auth.userId,
    parsed.data.password,
    ipAddress,
    userAgent
  );
  if (!res.ok) {
    return jsonError(res.error || 'Failed to delete account.', res.status ?? 400);
  }

  await clearSessionCookies();
  return NextResponse.json({ ok: true, deleted: true });
}
