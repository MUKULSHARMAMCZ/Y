import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, notifications, profiles } from '../db/schema.ts';
import { sanitizeAuditMetadata } from '../lib/security/crypto.ts';

export type AuditCategory =
  | 'AUTH'
  | 'DEVICE'
  | 'RECOVERY'
  | 'MODERATION'
  | 'PRIVACY'
  | 'ACCOUNT'
  | 'SECURITY';

export type NotificationType =
  | 'FOLLOW'
  | 'LIKE'
  | 'REPLY'
  | 'REPOST'
  | 'MENTION'
  | 'SECURITY_LOGIN'
  | 'SECURITY_RECOVERY'
  | 'SECURITY_DEVICE_REVOKED'
  | 'MODERATION_ACTION'
  | 'APPEAL_DECISION';

export async function recordAuditLog(params: {
  actorUserId?: string | null;
  targetUserId?: string | null;
  category: AuditCategory;
  eventType: string;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const safeMetadata = sanitizeAuditMetadata(params.metadata ?? {});
    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId ?? null,
      targetUserId: params.targetUserId ?? null,
      category: params.category,
      eventType: params.eventType,
      ipAddress: (params.ipAddress ?? 'unknown').slice(0, 128),
      userAgent: (params.userAgent ?? 'unknown').slice(0, 256),
      metadataJson: JSON.stringify(safeMetadata),
    });
  } catch (error) {
    console.error('Failed to record audit log:', error);
  }
}

export async function createNotification(params: {
  userId: string;
  actorId?: string | null;
  type: NotificationType;
  postId?: string | null;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    // Do not notify a user of their own social interactions
    if (
      params.actorId &&
      params.actorId === params.userId &&
      !params.type.startsWith('SECURITY_') &&
      !params.type.startsWith('MODERATION_') &&
      params.type !== 'APPEAL_DECISION'
    ) {
      return;
    }

    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, params.userId))
      .limit(1);

    if (profile) {
      if (params.type === 'FOLLOW' && !profile.notifyFollows) return;
      if (params.type === 'LIKE' && !profile.notifyLikes) return;
      if (params.type === 'REPLY' && !profile.notifyReplies) return;
      if (params.type === 'REPOST' && !profile.notifyReposts) return;
      if (params.type === 'MENTION' && !profile.notifyMentions) return;
      // Security & moderation notifications are always delivered unless explicitly opted out where allowed
      if (params.type.startsWith('SECURITY_') && !profile.notifySecurity) return;
      if (
        (params.type === 'MODERATION_ACTION' || params.type === 'APPEAL_DECISION') &&
        !profile.notifyModeration
      ) {
        return;
      }
    }

    const safeMeta = sanitizeAuditMetadata(params.metadata ?? {});
    await db.insert(notifications).values({
      userId: params.userId,
      actorId: params.actorId ?? null,
      type: params.type,
      postId: params.postId ?? null,
      title: params.title.slice(0, 160),
      body: params.body.slice(0, 500),
      metadataJson: JSON.stringify(safeMeta),
    });
  } catch (error) {
    console.error('Failed to create notification:', error);
  }
}
