import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import { notifications, profiles } from '../../../src/db/schema.ts';
import {
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../src/lib/api-helpers.ts';

export async function GET(req: NextRequest) {
  const authRes = await requireAuth(req, { skipCsrf: true });
  if ('response' in authRes) return authRes.response;

  const rows = await db
    .select({
      notification: notifications,
      actorUsername: profiles.username,
      actorDisplayName: profiles.displayName,
      actorAvatarUrl: profiles.avatarUrl,
    })
    .from(notifications)
    .leftJoin(profiles, eq(notifications.actorId, profiles.userId))
    .where(eq(notifications.userId, authRes.auth.userId))
    .orderBy(desc(notifications.createdAt))
    .limit(50);

  const [unreadRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, authRes.auth.userId),
        isNull(notifications.readAt)
      )
    );

  return NextResponse.json(
    {
      ok: true,
      unreadCount: unreadRow?.count ?? 0,
      items: rows.map((r) => ({
        ...r.notification,
        actor: r.actorUsername
          ? {
              username: r.actorUsername,
              displayName: r.actorDisplayName,
              avatarUrl: r.actorAvatarUrl,
            }
          : null,
      })),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function PATCH(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const bodyRes = await parseJsonBody<{ id?: string; all?: boolean }>(req, 4 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const now = new Date();
  if (bodyRes.data?.all) {
    await db
      .update(notifications)
      .set({ readAt: now })
      .where(
        and(
          eq(notifications.userId, authRes.auth.userId),
          isNull(notifications.readAt)
        )
      );
    return NextResponse.json({ ok: true });
  }

  if (bodyRes.data?.id) {
    const parsedId = z.string().uuid().safeParse(bodyRes.data.id);
    if (!parsedId.success) {
      return jsonError('Invalid notification id.', 400);
    }

    await db
      .update(notifications)
      .set({ readAt: now })
      .where(
        and(
          eq(notifications.id, parsedId.data),
          eq(notifications.userId, authRes.auth.userId)
        )
      );
    return NextResponse.json({ ok: true });
  }

  return jsonError('Provide notification id or all: true.', 400);
}
