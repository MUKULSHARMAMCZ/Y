import { and, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appeals,
  auditLogs,
  blocks,
  bookmarks,
  devices,
  follows,
  likes,
  moderationActions,
  mutes,
  notifications,
  postMedia,
  posts,
  profiles,
  reposts,
  safetyCases,
  sessions,
  users,
} from '../db/schema.ts';
import { MAX_BIO_LENGTH } from '../lib/domain/policy.ts';
import { verifyPassword } from '../lib/security/credentials.ts';
import { createNotification, recordAuditLog } from './audit.service.ts';

export async function getPublicProfileByUsername(
  username: string,
  viewerUserId?: string | null
) {
  const normalized = username.trim().toLowerCase();
  const rows = await db
    .select({
      userId: users.id,
      publicId: users.publicId,
      role: users.role,
      accountStatus: users.accountStatus,
      joinedAt: users.createdAt,
      username: profiles.username,
      displayName: profiles.displayName,
      bio: profiles.bio,
      avatarUrl: profiles.avatarUrl,
      coverUrl: profiles.coverUrl,
      location: profiles.location,
      website: profiles.website,
      isPrivate: profiles.isPrivate,
      allowMentions: profiles.allowMentions,
      followersCount: profiles.followersCount,
      followingCount: profiles.followingCount,
      postsCount: profiles.postsCount,
    })
    .from(profiles)
    .innerJoin(users, eq(profiles.userId, users.id))
    .where(and(eq(profiles.username, normalized), isNull(users.deletedAt)))
    .limit(1);

  const profile = rows[0];
  if (!profile) return null;

  let isFollowing = false;
  let isBlocked = false;
  let isBlockedBy = false;
  let isMuted = false;

  if (viewerUserId && viewerUserId !== profile.userId) {
    const [followRow, blockRow, blockedByRow, muteRow] = await Promise.all([
      db
        .select({ id: follows.id })
        .from(follows)
        .where(
          and(
            eq(follows.followerId, viewerUserId),
            eq(follows.followingId, profile.userId)
          )
        )
        .limit(1),
      db
        .select({ id: blocks.id })
        .from(blocks)
        .where(
          and(
            eq(blocks.blockerId, viewerUserId),
            eq(blocks.blockedId, profile.userId)
          )
        )
        .limit(1),
      db
        .select({ id: blocks.id })
        .from(blocks)
        .where(
          and(
            eq(blocks.blockerId, profile.userId),
            eq(blocks.blockedId, viewerUserId)
          )
        )
        .limit(1),
      db
        .select({ id: mutes.id })
        .from(mutes)
        .where(
          and(
            eq(mutes.muterId, viewerUserId),
            eq(mutes.mutedId, profile.userId)
          )
        )
        .limit(1),
    ]);

    isFollowing = followRow.length > 0;
    isBlocked = blockRow.length > 0;
    isBlockedBy = blockedByRow.length > 0;
    isMuted = muteRow.length > 0;
  }

  // Strictly omit private email, hashes, internal notes, or sessions
  return {
    ...profile,
    isFollowing,
    isBlocked,
    isBlockedBy,
    isMuted,
  };
}

export async function toggleFollowUser(
  followerId: string,
  targetUsername: string
): Promise<{ ok: boolean; following?: boolean; followersCount?: number; error?: string }> {
  const [target] = await db
    .select({
      userId: profiles.userId,
      username: profiles.username,
      followersCount: profiles.followersCount,
      deletedAt: users.deletedAt,
      accountStatus: users.accountStatus,
    })
    .from(profiles)
    .innerJoin(users, eq(profiles.userId, users.id))
    .where(eq(profiles.username, targetUsername.toLowerCase()))
    .limit(1);

  if (!target || target.deletedAt || target.accountStatus === 'DELETED') {
    return { ok: false, error: 'User not found.' };
  }

  if (target.userId === followerId) {
    return { ok: false, error: 'You cannot follow yourself.' };
  }

  // Check if either user has blocked the other
  const blocked = await db
    .select({ id: blocks.id })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, followerId), eq(blocks.blockedId, target.userId)),
        and(eq(blocks.blockerId, target.userId), eq(blocks.blockedId, followerId))
      )
    )
    .limit(1);

  if (blocked.length > 0) {
    return { ok: false, error: 'Cannot follow due to an active block between accounts.' };
  }

  const [followerProfile] = await db
    .select({ username: profiles.username, displayName: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.userId, followerId))
    .limit(1);

  const result = await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: follows.id })
      .from(follows)
      .where(
        and(
          eq(follows.followerId, followerId),
          eq(follows.followingId, target.userId)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      const deleted = await tx
        .delete(follows)
        .where(eq(follows.id, existing[0].id))
        .returning({ id: follows.id });

      if (deleted.length > 0) {
        await tx
          .update(profiles)
          .set({
            followersCount: sql`GREATEST(0, ${profiles.followersCount} - 1)`,
          })
          .where(eq(profiles.userId, target.userId));
        await tx
          .update(profiles)
          .set({
            followingCount: sql`GREATEST(0, ${profiles.followingCount} - 1)`,
          })
          .where(eq(profiles.userId, followerId));
      }
      const [updated] = await tx
        .select({ followersCount: profiles.followersCount })
        .from(profiles)
        .where(eq(profiles.userId, target.userId));
      return { following: false, followersCount: updated?.followersCount ?? 0 };
    }

    const inserted = await tx
      .insert(follows)
      .values({ followerId, followingId: target.userId, status: 'ACTIVE' })
      .onConflictDoNothing()
      .returning({ id: follows.id });

    if (inserted.length > 0) {
      await tx
        .update(profiles)
        .set({ followersCount: sql`${profiles.followersCount} + 1` })
        .where(eq(profiles.userId, target.userId));
      await tx
        .update(profiles)
        .set({ followingCount: sql`${profiles.followingCount} + 1` })
        .where(eq(profiles.userId, followerId));
    }

    const [updated] = await tx
      .select({ followersCount: profiles.followersCount })
      .from(profiles)
      .where(eq(profiles.userId, target.userId));

    return { following: true, followersCount: updated?.followersCount ?? 0 };
  });

  if (result.following && followerProfile) {
    await createNotification({
      userId: target.userId,
      actorId: followerId,
      type: 'FOLLOW',
      title: `${followerProfile.displayName} followed you`,
      body: `@${followerProfile.username} is now following your posts.`,
    });
  }

  return { ok: true, ...result };
}

export async function toggleBlockUser(
  blockerId: string,
  targetUsername: string
): Promise<{ ok: boolean; blocked?: boolean; error?: string }> {
  const [target] = await db
    .select({ userId: profiles.userId })
    .from(profiles)
    .innerJoin(users, eq(profiles.userId, users.id))
    .where(and(eq(profiles.username, targetUsername.toLowerCase()), isNull(users.deletedAt)))
    .limit(1);

  if (!target) return { ok: false, error: 'User not found.' };
  if (target.userId === blockerId) return { ok: false, error: 'You cannot block yourself.' };

  const blocked = await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: blocks.id })
      .from(blocks)
      .where(and(eq(blocks.blockerId, blockerId), eq(blocks.blockedId, target.userId)))
      .limit(1);

    if (existing.length > 0) {
      await tx.delete(blocks).where(eq(blocks.id, existing[0].id));
      return false;
    }

    await tx
      .insert(blocks)
      .values({ blockerId, blockedId: target.userId })
      .onConflictDoNothing();

    // Remove mutual follows cleanly and reconcile counts
    const removedA = await tx
      .delete(follows)
      .where(and(eq(follows.followerId, blockerId), eq(follows.followingId, target.userId)))
      .returning({ id: follows.id });
    if (removedA.length > 0) {
      await tx
        .update(profiles)
        .set({ followingCount: sql`GREATEST(0, ${profiles.followingCount} - 1)` })
        .where(eq(profiles.userId, blockerId));
      await tx
        .update(profiles)
        .set({ followersCount: sql`GREATEST(0, ${profiles.followersCount} - 1)` })
        .where(eq(profiles.userId, target.userId));
    }

    const removedB = await tx
      .delete(follows)
      .where(and(eq(follows.followerId, target.userId), eq(follows.followingId, blockerId)))
      .returning({ id: follows.id });
    if (removedB.length > 0) {
      await tx
        .update(profiles)
        .set({ followingCount: sql`GREATEST(0, ${profiles.followingCount} - 1)` })
        .where(eq(profiles.userId, target.userId));
      await tx
        .update(profiles)
        .set({ followersCount: sql`GREATEST(0, ${profiles.followersCount} - 1)` })
        .where(eq(profiles.userId, blockerId));
    }

    return true;
  });

  return { ok: true, blocked };
}

export async function toggleMuteUser(
  muterId: string,
  targetUsername: string
): Promise<{ ok: boolean; muted?: boolean; error?: string }> {
  const [target] = await db
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.username, targetUsername.toLowerCase()))
    .limit(1);

  if (!target) return { ok: false, error: 'User not found.' };
  if (target.userId === muterId) return { ok: false, error: 'You cannot mute yourself.' };

  const existing = await db
    .select({ id: mutes.id })
    .from(mutes)
    .where(and(eq(mutes.muterId, muterId), eq(mutes.mutedId, target.userId)))
    .limit(1);

  if (existing.length > 0) {
    await db.delete(mutes).where(eq(mutes.id, existing[0].id));
    return { ok: true, muted: false };
  }

  await db
    .insert(mutes)
    .values({ muterId, mutedId: target.userId })
    .onConflictDoNothing();
  return { ok: true, muted: true };
}

export async function updateUserSettings(
  userId: string,
  payload: {
    displayName?: string;
    bio?: string;
    location?: string;
    website?: string;
    avatarUrl?: string | null;
    coverUrl?: string | null;
    isPrivate?: boolean;
    allowMentions?: 'EVERYONE' | 'FOLLOWING' | 'NONE';
    notifyFollows?: boolean;
    notifyLikes?: boolean;
    notifyReplies?: boolean;
    notifyReposts?: boolean;
    notifyMentions?: boolean;
    notifySecurity?: boolean;
    notifyModeration?: boolean;
  }
) {
  const updateData: Record<string, unknown> = { updatedAt: new Date() };

  if (payload.displayName !== undefined) {
    const trimmed = payload.displayName.trim();
    if (trimmed.length < 2 || trimmed.length > 50) {
      return { ok: false, error: 'Display name must be 2–50 characters.' };
    }
    updateData.displayName = trimmed;
  }
  if (payload.bio !== undefined) {
    if (payload.bio.length > MAX_BIO_LENGTH) {
      return { ok: false, error: `Bio cannot exceed ${MAX_BIO_LENGTH} characters.` };
    }
    updateData.bio = payload.bio.trim();
  }
  if (payload.location !== undefined) {
    updateData.location = payload.location.trim().slice(0, 80);
  }
  if (payload.website !== undefined) {
    const site = payload.website.trim().slice(0, 120);
    if (site && !/^https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(site)) {
      return { ok: false, error: 'Website must start with https:// or http://.' };
    }
    updateData.website = site;
  }
  if (payload.avatarUrl !== undefined) {
    if (payload.avatarUrl === null || payload.avatarUrl === '') {
      updateData.avatarUrl = null;
    } else if (payload.avatarUrl.startsWith('/uploads/') || payload.avatarUrl.startsWith('/images/')) {
      updateData.avatarUrl = payload.avatarUrl;
    } else {
      return { ok: false, error: 'Invalid avatar image path.' };
    }
  }
  if (payload.coverUrl !== undefined) {
    if (payload.coverUrl === null || payload.coverUrl === '') {
      updateData.coverUrl = null;
    } else if (payload.coverUrl.startsWith('/uploads/') || payload.coverUrl.startsWith('/images/')) {
      updateData.coverUrl = payload.coverUrl;
    } else {
      return { ok: false, error: 'Invalid cover image path.' };
    }
  }
  if (payload.isPrivate !== undefined) updateData.isPrivate = Boolean(payload.isPrivate);
  if (payload.allowMentions !== undefined) {
    if (!['EVERYONE', 'FOLLOWING', 'NONE'].includes(payload.allowMentions)) {
      return { ok: false, error: 'Invalid mention privacy setting.' };
    }
    updateData.allowMentions = payload.allowMentions;
  }
  if (payload.notifyFollows !== undefined) updateData.notifyFollows = Boolean(payload.notifyFollows);
  if (payload.notifyLikes !== undefined) updateData.notifyLikes = Boolean(payload.notifyLikes);
  if (payload.notifyReplies !== undefined) updateData.notifyReplies = Boolean(payload.notifyReplies);
  if (payload.notifyReposts !== undefined) updateData.notifyReposts = Boolean(payload.notifyReposts);
  if (payload.notifyMentions !== undefined) updateData.notifyMentions = Boolean(payload.notifyMentions);
  if (payload.notifySecurity !== undefined) updateData.notifySecurity = Boolean(payload.notifySecurity);
  if (payload.notifyModeration !== undefined) updateData.notifyModeration = Boolean(payload.notifyModeration);

  const [updated] = await db
    .update(profiles)
    .set(updateData)
    .where(eq(profiles.userId, userId))
    .returning();

  return { ok: true, profile: updated };
}

export async function exportAccountData(
  userId: string,
  ipAddress: string,
  userAgent: string
) {
  const [userRow] = await db
    .select({
      publicId: users.publicId,
      email: users.email,
      role: users.role,
      accountStatus: users.accountStatus,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) return null;

  const [
    profileRows,
    userPosts,
    userLikes,
    userBookmarks,
    userDevices,
    userModActions,
    userAppeals,
    userAudit,
  ] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1),
    db
      .select({
        id: posts.id,
        content: posts.content,
        isDraft: posts.isDraft,
        replyToPostId: posts.replyToPostId,
        createdAt: posts.createdAt,
        editedAt: posts.editedAt,
      })
      .from(posts)
      .where(and(eq(posts.authorId, userId), isNull(posts.deletedAt)))
      .orderBy(desc(posts.createdAt)),
    db
      .select({ postId: likes.postId, createdAt: likes.createdAt })
      .from(likes)
      .where(eq(likes.userId, userId)),
    db
      .select({ postId: bookmarks.postId, createdAt: bookmarks.createdAt })
      .from(bookmarks)
      .where(eq(bookmarks.userId, userId)),
    db
      .select({
        id: devices.id,
        deviceType: devices.deviceType,
        deviceName: devices.deviceName,
        platform: devices.platform,
        browser: devices.browser,
        isTrusted: devices.isTrusted,
        createdAt: devices.createdAt,
        revokedAt: devices.revokedAt,
      })
      .from(devices)
      .where(eq(devices.userId, userId)),
    db
      .select({
        id: moderationActions.id,
        actionType: moderationActions.actionType,
        policyClause: moderationActions.policyClause,
        publicExplanation: moderationActions.publicExplanation,
        createdAt: moderationActions.createdAt,
        // STRICT PRIVACY: never export internalNotes
      })
      .from(moderationActions)
      .where(eq(moderationActions.targetUserId, userId)),
    db
      .select({
        id: appeals.id,
        moderationActionId: appeals.moderationActionId,
        statement: appeals.statement,
        status: appeals.status,
        decisionExplanation: appeals.decisionExplanation,
        createdAt: appeals.createdAt,
      })
      .from(appeals)
      .where(eq(appeals.userId, userId)),
    db
      .select({
        category: auditLogs.category,
        eventType: auditLogs.eventType,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(eq(auditLogs.actorUserId, userId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100),
  ]);

  await recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    category: 'PRIVACY',
    eventType: 'ACCOUNT_DATA_EXPORTED',
    ipAddress,
    userAgent,
  });

  return {
    exportedAt: new Date().toISOString(),
    platform: 'Project y',
    account: userRow,
    profile: profileRows[0] ?? null,
    posts: userPosts,
    likes: userLikes,
    bookmarks: userBookmarks,
    devices: userDevices,
    moderationHistory: userModActions,
    appeals: userAppeals,
    recentSecurityAudit: userAudit,
  };
}

// Complete transactional account deletion: cascades records, decrements neighbor counts, revokes all sessions/devices
export async function deleteAccountPermanently(
  userId: string,
  password: string,
  ipAddress: string,
  userAgent: string
): Promise<{ ok: boolean; error?: string; status?: number }> {
  const [userRow] = await db
    .select({
      id: users.id,
      publicId: users.publicId,
      passwordHash: users.passwordHash,
      accountStatus: users.accountStatus,
    })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);

  if (!userRow) return { ok: false, error: 'Account not found.', status: 404 };

  const passwordValid = await verifyPassword(password, userRow.passwordHash);
  if (!passwordValid) {
    return { ok: false, error: 'Password is incorrect.', status: 403 };
  }

  const [openCase] = await db
    .select({ id: safetyCases.id })
    .from(safetyCases)
    .where(
      and(
        eq(safetyCases.subjectUserId, userId),
        eq(safetyCases.status, 'PENDING_REVIEW')
      )
    )
    .limit(1);

  if (
    userRow.accountStatus === 'BANNED' ||
    userRow.accountStatus === 'RESTRICTED' ||
    openCase
  ) {
    return {
      ok: false,
      error: 'Your account cannot be deleted while a review is open. Contact support.',
      status: 409,
    };
  }

  await recordAuditLog({
    actorUserId: null,
    targetUserId: null,
    category: 'ACCOUNT',
    eventType: 'ACCOUNT_DELETED_PERMANENTLY',
    ipAddress,
    userAgent,
    metadata: { deletedPublicId: userRow.publicId },
  });

  await db.transaction(async (tx) => {
    // Reconcile followers/following counts on other accounts before cascade delete
    const myFollowings = await tx
      .select({ followingId: follows.followingId })
      .from(follows)
      .where(eq(follows.followerId, userId));
    for (const row of myFollowings) {
      await tx
        .update(profiles)
        .set({ followersCount: sql`GREATEST(0, ${profiles.followersCount} - 1)` })
        .where(eq(profiles.userId, row.followingId));
    }

    const myFollowers = await tx
      .select({ followerId: follows.followerId })
      .from(follows)
      .where(eq(follows.followingId, userId));
    for (const row of myFollowers) {
      await tx
        .update(profiles)
        .set({ followingCount: sql`GREATEST(0, ${profiles.followingCount} - 1)` })
        .where(eq(profiles.userId, row.followerId));
    }

    // Reconcile like & repost counts on posts authored by others
    const myLikes = await tx
      .select({ postId: likes.postId })
      .from(likes)
      .where(eq(likes.userId, userId));
    for (const row of myLikes) {
      await tx
        .update(posts)
        .set({ likesCount: sql`GREATEST(0, ${posts.likesCount} - 1)` })
        .where(eq(posts.id, row.postId));
    }

    const myReposts = await tx
      .select({ postId: reposts.postId })
      .from(reposts)
      .where(eq(reposts.userId, userId));
    for (const row of myReposts) {
      await tx
        .update(posts)
        .set({ repostsCount: sql`GREATEST(0, ${posts.repostsCount} - 1)` })
        .where(eq(posts.id, row.postId));
    }

    // Remove notifications pointing to this user's posts to avoid orphan references
    const myPosts = await tx
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.authorId, userId));
    for (const p of myPosts) {
      await tx.delete(notifications).where(eq(notifications.postId, p.id));
    }

    // Delete user -> cascades profiles, devices, sessions, posts, postMedia, likes, reposts, bookmarks, follows, blocks, mutes, notifications
    await tx.delete(users).where(eq(users.id, userId));

    // Reconcile hashtag usage counts & prune orphan 0-usage tags to prevent ghost topic drift
    await tx.execute(sql`
      UPDATE hashtags h
      SET usage_count = (
        SELECT count(*)::int
        FROM post_hashtags ph
        JOIN posts p ON p.id = ph.post_id
        WHERE ph.hashtag_id = h.id AND p.deleted_at IS NULL AND p.is_draft = false
      )
    `);
    await tx.execute(sql`DELETE FROM hashtags WHERE usage_count <= 0`);
  });

  return { ok: true };
}

export async function getSecurityOverview(userId: string) {
  const [userDevices, activeSessions, loginHistory, modHistory] =
    await Promise.all([
      db
        .select({
          id: devices.id,
          deviceType: devices.deviceType,
          deviceName: devices.deviceName,
          platform: devices.platform,
          browser: devices.browser,
          isTrusted: devices.isTrusted,
          lastSeenAt: devices.lastSeenAt,
          revokedAt: devices.revokedAt,
          revokedReason: devices.revokedReason,
          createdAt: devices.createdAt,
        })
        .from(devices)
        .where(eq(devices.userId, userId))
        .orderBy(desc(devices.createdAt)),
      db
        .select({
          id: sessions.id,
          deviceId: sessions.deviceId,
          sessionType: sessions.sessionType,
          ipAddress: sessions.ipAddress,
          userAgent: sessions.userAgent,
          expiresAt: sessions.expiresAt,
          lastActiveAt: sessions.lastActiveAt,
          revokedAt: sessions.revokedAt,
          revokedReason: sessions.revokedReason,
          createdAt: sessions.createdAt,
        })
        .from(sessions)
        .where(eq(sessions.userId, userId))
        .orderBy(desc(sessions.createdAt))
        .limit(25),
      db
        .select({
          id: auditLogs.id,
          category: auditLogs.category,
          eventType: auditLogs.eventType,
          ipAddress: auditLogs.ipAddress,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.actorUserId, userId),
            inArray(auditLogs.category, ['AUTH', 'DEVICE', 'ACCOUNT', 'PRIVACY'])
          )
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(30),
      db
        .select({
          id: moderationActions.id,
          actionType: moderationActions.actionType,
          policyClause: moderationActions.policyClause,
          publicExplanation: moderationActions.publicExplanation,
          durationHours: moderationActions.durationHours,
          expiresAt: moderationActions.expiresAt,
          createdAt: moderationActions.createdAt,
        })
        .from(moderationActions)
        .where(eq(moderationActions.targetUserId, userId))
        .orderBy(desc(moderationActions.createdAt)),
    ]);

  const userAppeals = await db
    .select({
      id: appeals.id,
      moderationActionId: appeals.moderationActionId,
      statement: appeals.statement,
      status: appeals.status,
      decisionExplanation: appeals.decisionExplanation,
      reviewedAt: appeals.reviewedAt,
      createdAt: appeals.createdAt,
    })
    .from(appeals)
    .where(eq(appeals.userId, userId))
    .orderBy(desc(appeals.createdAt));

  return {
    devices: userDevices,
    sessions: activeSessions,
    loginHistory,
    moderationHistory: modHistory,
    appeals: userAppeals,
  };
}
