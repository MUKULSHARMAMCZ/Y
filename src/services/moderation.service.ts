import { and, desc, eq, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appeals,
  auditLogs,
  devices,
  follows,
  likes,
  moderationActions,
  notifications,
  postMedia,
  posts,
  profiles,
  reports,
  reposts,
  sessions,
  users,
} from '../db/schema.ts';
import {
  canPerformModerationAction,
  getReportPriority,
  PROHIBITED_CATEGORIES,
  type ModerationActionType,
  type ReportCategoryCode,
  type UserRole,
} from '../lib/domain/policy.ts';
import { createNotification, recordAuditLog } from './audit.service.ts';
import {
  HIDDEN_PENDING_SAFETY_REVIEW,
  hasPendingSafetyCaseForReport,
  isChildSafetyAction,
  preserveReportedPostMedia,
  revertNudityCaseForOverturnedAction,
} from './safety.service.ts';

const AUTO_HIDE_REPORT_CATEGORIES: ReadonlySet<string> = new Set(['CSAM_EXPLOITATION', 'MINOR_GROOMING']);

export async function submitReport(params: {
  reporterId: string;
  targetType: 'POST' | 'USER';
  targetPostId?: string | null;
  targetUsername?: string | null;
  category: ReportCategoryCode;
  details: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: boolean; reportId?: string; priority?: string; error?: string }> {
  const details = params.details.trim();
  if (details.length < 10 || details.length > 1000) {
    return {
      ok: false,
      error: 'Please provide 10–1000 characters explaining the specific policy concern.',
    };
  }

  const validCategory = PROHIBITED_CATEGORIES.find((c) => c.code === params.category);
  if (!validCategory) {
    return { ok: false, error: 'Invalid report category.' };
  }

  let targetPostId: string | null = null;
  let targetUserId: string | null = null;
  let evidenceSnapshot: Record<string, unknown> = {
    capturedAt: new Date().toISOString(),
    redactionPolicy: 'PRIVATE_ACCOUNT_AND_DEVICE_METADATA_REDACTED',
  };

  if (params.targetType === 'POST') {
    if (!params.targetPostId) {
      return { ok: false, error: 'Target post ID is required.' };
    }
    const rows = await db
      .select({
        post: posts,
        profile: profiles,
        user: users,
      })
      .from(posts)
      .innerJoin(users, eq(posts.authorId, users.id))
      .innerJoin(profiles, eq(users.id, profiles.userId))
      .where(eq(posts.id, params.targetPostId))
      .limit(1);

    if (rows.length === 0) {
      return { ok: false, error: 'Reported post not found.' };
    }
    const target = rows[0];
    targetPostId = target.post.id;
    targetUserId = target.user.id;

    const media = await db
      .select({ id: postMedia.id, mediaType: postMedia.mediaType, sha256: postMedia.sha256 })
      .from(postMedia)
      .where(eq(postMedia.postId, target.post.id));

    evidenceSnapshot = {
      ...evidenceSnapshot,
      targetType: 'POST',
      postId: target.post.id,
      authorPublicId: target.user.publicId,
      authorUsername: target.profile.username,
      contentAtReportTime: target.post.content,
      createdAt: target.post.createdAt.toISOString(),
      mediaHashes: media,
    };
  } else {
    if (!params.targetUsername) {
      return { ok: false, error: 'Target username is required.' };
    }
    const rows = await db
      .select({ profile: profiles, user: users })
      .from(profiles)
      .innerJoin(users, eq(profiles.userId, users.id))
      .where(eq(profiles.username, params.targetUsername.toLowerCase()))
      .limit(1);

    if (rows.length === 0) {
      return { ok: false, error: 'Reported user not found.' };
    }
    targetUserId = rows[0].user.id;
    evidenceSnapshot = {
      ...evidenceSnapshot,
      targetType: 'USER',
      targetPublicId: rows[0].user.publicId,
      username: rows[0].profile.username,
      displayName: rows[0].profile.displayName,
      bioAtReportTime: rows[0].profile.bio,
    };
  }

  const priority = getReportPriority(params.category);

  const [created] = await db
    .insert(reports)
    .values({
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetPostId,
      targetUserId,
      category: params.category,
      details,
      evidenceSnapshotJson: JSON.stringify(evidenceSnapshot),
      priority,
      status: priority === 'CRITICAL_LEGAL' ? 'ESCALATED_LEGAL' : 'OPEN',
    })
    .returning();

  // Child-safety reports hide the post at once; a moderator restores it if no violation is found.
  if (targetPostId && targetUserId && AUTO_HIDE_REPORT_CATEGORIES.has(params.category)) {
    await db
      .update(posts)
      .set({ moderationStatus: 'REMOVED', moderationReason: HIDDEN_PENDING_SAFETY_REVIEW, updatedAt: new Date() })
      .where(and(eq(posts.id, targetPostId), ne(posts.moderationStatus, 'REMOVED')));
    if (params.category === 'CSAM_EXPLOITATION') {
      await preserveReportedPostMedia({
        reportId: created.id,
        postId: targetPostId,
        authorUserId: targetUserId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
    }
  }

  await recordAuditLog({
    actorUserId: params.reporterId,
    targetUserId,
    category: 'MODERATION',
    eventType: 'REPORT_SUBMITTED',
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: {
      reportId: created.id,
      category: params.category,
      priority,
    },
  });

  return { ok: true, reportId: created.id, priority };
}

export async function getModerationDashboardData() {
  const [queueRows, appealRows, recentActions, auditTrail] = await Promise.all([
    db
      .select({
        report: reports,
        reporterUsername: profiles.username,
      })
      .from(reports)
      .innerJoin(profiles, eq(reports.reporterId, profiles.userId))
      .orderBy(
        sql`CASE ${reports.priority} WHEN 'CRITICAL_LEGAL' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END`,
        desc(reports.createdAt)
      )
      .limit(60),
    db
      .select({
        appeal: appeals,
        action: moderationActions,
        appellantUsername: profiles.username,
        appellantDisplayName: profiles.displayName,
      })
      .from(appeals)
      .innerJoin(
        moderationActions,
        eq(appeals.moderationActionId, moderationActions.id)
      )
      .innerJoin(profiles, eq(appeals.userId, profiles.userId))
      .orderBy(desc(appeals.createdAt))
      .limit(40),
    db
      .select({
        action: moderationActions,
        targetUsername: profiles.username,
      })
      .from(moderationActions)
      .innerJoin(profiles, eq(moderationActions.targetUserId, profiles.userId))
      .orderBy(desc(moderationActions.createdAt))
      .limit(40),
    db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.category, 'MODERATION'))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50),
  ]);

  // Attach target account summary WITHOUT private account data
  const targetIds = Array.from(
    new Set(
      queueRows
        .map((r) => r.report.targetUserId)
        .filter((id): id is string => Boolean(id))
    )
  );
  const targetProfiles =
    targetIds.length > 0
      ? await db
          .select({
            userId: users.id,
            publicId: users.publicId,
            role: users.role,
            accountStatus: users.accountStatus,
            username: profiles.username,
            displayName: profiles.displayName,
          })
          .from(users)
          .innerJoin(profiles, eq(users.id, profiles.userId))
          .where(inArray(users.id, targetIds))
      : [];

  const targetMap = new Map(targetProfiles.map((t) => [t.userId, t]));

  return {
    reports: queueRows.map((r) => ({
      ...r.report,
      reporterUsername: r.reporterUsername,
      targetUser: r.report.targetUserId
        ? targetMap.get(r.report.targetUserId) ?? null
        : null,
      evidence: JSON.parse(r.report.evidenceSnapshotJson),
    })),
    appeals: appealRows.map((a) => ({
      ...a.appeal,
      actionType: a.action.actionType,
      policyClause: a.action.policyClause,
      publicExplanation: a.action.publicExplanation,
      appellantUsername: a.appellantUsername,
      appellantDisplayName: a.appellantDisplayName,
    })),
    recentActions: recentActions.map((a) => ({
      ...a.action,
      targetUsername: a.targetUsername,
    })),
    auditTrail,
  };
}

export async function executeModerationAction(params: {
  moderatorId: string;
  moderatorRole: UserRole;
  reportId?: string | null;
  targetUserId: string;
  targetPostId?: string | null;
  actionType: ModerationActionType;
  policyClause: string;
  publicExplanation: string;
  internalNotes?: string;
  durationHours?: number | null;
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: boolean; actionId?: string; error?: string }> {
  const [targetUser] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, params.targetUserId), isNull(users.deletedAt)))
    .limit(1);

  if (!targetUser) return { ok: false, error: 'Target account not found.' };

  if (params.targetPostId) {
    const [targetPost] = await db
      .select({ authorId: posts.authorId })
      .from(posts)
      .where(eq(posts.id, params.targetPostId))
      .limit(1);
    if (!targetPost || targetPost.authorId !== params.targetUserId) {
      return { ok: false, error: 'Post does not belong to the target account.' };
    }
  }

  if (params.reportId && (await hasPendingSafetyCaseForReport(params.reportId))) {
    return {
      ok: false,
      error: 'This report has preserved child-safety evidence. Decide it in the Safety Cases tab.',
    };
  }

  const perm = canPerformModerationAction(
    params.moderatorRole,
    targetUser.role as UserRole,
    params.actionType
  );
  if (!perm.allowed) {
    return { ok: false, error: perm.reason };
  }

  const publicExplanation = params.publicExplanation.trim();
  if (publicExplanation.length < 10) {
    return {
      ok: false,
      error:
        'A clear policy-based public explanation (at least 10 characters) is mandatory for every moderation decision.',
    };
  }

  const now = new Date();
  const durationHours =
    params.durationHours && params.durationHours > 0
      ? Math.min(params.durationHours, 24 * 365)
      : null;
  const expiresAt = durationHours
    ? new Date(now.getTime() + durationHours * 60 * 60 * 1000)
    : null;

  const created = await db.transaction(async (tx) => {
    const [action] = await tx
      .insert(moderationActions)
      .values({
        reportId: params.reportId ?? null,
        moderatorId: params.moderatorId,
        targetUserId: params.targetUserId,
        targetPostId: params.targetPostId ?? null,
        actionType: params.actionType,
        policyClause: params.policyClause.trim() || 'Published Platform Policy',
        publicExplanation,
        internalNotes: (params.internalNotes ?? '').trim().slice(0, 2000),
        durationHours,
        expiresAt,
      })
      .returning();

    // Update target post if specified
    if (params.targetPostId) {
      if (params.actionType === 'NO_VIOLATION') {
        await tx
          .update(posts)
          .set({ moderationStatus: 'VISIBLE', moderationReason: null, updatedAt: now })
          .where(
            and(
              eq(posts.id, params.targetPostId),
              eq(posts.moderationReason, HIDDEN_PENDING_SAFETY_REVIEW)
            )
          );
      } else if (params.actionType === 'CONTENT_WARNING') {
        await tx
          .update(posts)
          .set({
            moderationStatus: 'WARNING_LABEL',
            moderationReason: publicExplanation,
            updatedAt: now,
          })
          .where(eq(posts.id, params.targetPostId));
      } else if (
        params.actionType === 'CONTENT_REMOVAL' ||
        params.actionType === 'LEGAL_ESCALATION'
      ) {
        await tx
          .update(posts)
          .set({
            moderationStatus: 'REMOVED',
            moderationReason: publicExplanation,
            updatedAt: now,
          })
          .where(eq(posts.id, params.targetPostId));
      }
    }

    // Apply account status transition
    if (params.actionType === 'ACCOUNT_WARNING') {
      await tx
        .update(users)
        .set({ accountStatus: 'WARNED', updatedAt: now })
        .where(eq(users.id, params.targetUserId));
    } else if (params.actionType === 'TEMP_RESTRICTION') {
      await tx
        .update(users)
        .set({
          accountStatus: 'RESTRICTED',
          suspendedUntil: expiresAt ?? new Date(now.getTime() + 24 * 3600 * 1000),
          suspensionReason: publicExplanation,
          updatedAt: now,
        })
        .where(eq(users.id, params.targetUserId));
    } else if (params.actionType === 'TEMP_SUSPENSION') {
      await tx
        .update(users)
        .set({
          accountStatus: 'SUSPENDED',
          suspendedUntil: expiresAt ?? new Date(now.getTime() + 72 * 3600 * 1000),
          suspensionReason: publicExplanation,
          updatedAt: now,
        })
        .where(eq(users.id, params.targetUserId));
    } else if (
      params.actionType === 'PERMANENT_BAN' ||
      params.actionType === 'LEGAL_ESCALATION'
    ) {
      await tx
        .update(users)
        .set({
          accountStatus: 'BANNED',
          suspendedUntil: null,
          suspensionReason: publicExplanation,
          updatedAt: now,
        })
        .where(eq(users.id, params.targetUserId));

      // Immediately revoke active sessions on permanent ban
      await tx
        .update(sessions)
        .set({ revokedAt: now, revokedReason: 'ACCOUNT_PERMANENTLY_BANNED' })
        .where(
          and(eq(sessions.userId, params.targetUserId), isNull(sessions.revokedAt))
        );
    } else if (params.actionType === 'RESTORE_ACCOUNT') {
      await tx
        .update(users)
        .set({
          accountStatus: 'ACTIVE',
          suspendedUntil: null,
          suspensionReason: null,
          updatedAt: now,
        })
        .where(eq(users.id, params.targetUserId));
    }

    if (params.reportId) {
      const nextReportStatus =
        params.actionType === 'NO_VIOLATION'
          ? 'RESOLVED_NO_VIOLATION'
          : params.actionType === 'LEGAL_ESCALATION'
            ? 'ESCALATED_LEGAL'
            : 'RESOLVED_ACTIONED';
      await tx
        .update(reports)
        .set({
          status: nextReportStatus,
          assignedModeratorId: params.moderatorId,
          updatedAt: now,
        })
        .where(eq(reports.id, params.reportId));
    }

    return action;
  });

  await recordAuditLog({
    actorUserId: params.moderatorId,
    targetUserId: params.targetUserId,
    category: 'MODERATION',
    eventType: `MOD_ACTION_${params.actionType}`,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: {
      actionId: created.id,
      reportId: params.reportId ?? null,
      policyClause: params.policyClause,
    },
  });

  if (params.actionType !== 'NO_VIOLATION') {
    await createNotification({
      userId: params.targetUserId,
      type: 'MODERATION_ACTION',
      postId: params.targetPostId ?? null,
      title: `Moderation notice: ${params.actionType.replace(/_/g, ' ')}`,
      body: `${params.policyClause} — ${publicExplanation}`,
      metadata: { moderationActionId: created.id },
    });
  }

  return { ok: true, actionId: created.id };
}

export async function submitAppeal(params: {
  userId: string;
  moderationActionId: string;
  statement: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: boolean; appealId?: string; error?: string }> {
  const statement = params.statement.trim();
  if (statement.length < 15 || statement.length > 1500) {
    return {
      ok: false,
      error: 'Appeal statement must be between 15 and 1500 characters.',
    };
  }

  const [action] = await db
    .select()
    .from(moderationActions)
    .where(eq(moderationActions.id, params.moderationActionId))
    .limit(1);

  if (!action || action.targetUserId !== params.userId) {
    return { ok: false, error: 'Moderation action not found for your account.' };
  }

  if (await isChildSafetyAction(action.id)) {
    return { ok: false, error: 'Decisions under Policy §1.1 (child sexual exploitation) are final and cannot be appealed.' };
  }

  const existing = await db
    .select({ id: appeals.id })
    .from(appeals)
    .where(
      and(
        eq(appeals.moderationActionId, action.id),
        eq(appeals.userId, params.userId)
      )
    )
    .limit(1);

  if (existing.length > 0) {
    return { ok: false, error: 'An appeal has already been submitted for this decision.' };
  }

  let created: typeof appeals.$inferSelect;
  try {
    const [inserted] = await db
      .insert(appeals)
      .values({
        moderationActionId: action.id,
        userId: params.userId,
        statement,
        status: 'PENDING',
      })
      .returning();
    created = inserted;
  } catch (error) {
    const pgErr = error as { code?: string; cause?: { code?: string } };
    if (pgErr.code === '23505' || pgErr.cause?.code === '23505') {
      return { ok: false, error: 'An appeal has already been submitted for this decision.' };
    }
    throw error;
  }

  await recordAuditLog({
    actorUserId: params.userId,
    targetUserId: params.userId,
    category: 'MODERATION',
    eventType: 'APPEAL_SUBMITTED',
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: { appealId: created.id, moderationActionId: action.id },
  });

  return { ok: true, appealId: created.id };
}

export async function decideAppeal(params: {
  appealId: string;
  reviewerId: string;
  decision: 'APPROVED_OVERTURNED' | 'DENIED';
  explanation: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: boolean; error?: string }> {
  const explanation = params.explanation.trim();
  if (explanation.length < 10) {
    return { ok: false, error: 'Provide a clear written explanation for the appeal decision.' };
  }

  const [appealRow] = await db
    .select({
      appeal: appeals,
      action: moderationActions,
    })
    .from(appeals)
    .innerJoin(
      moderationActions,
      eq(appeals.moderationActionId, moderationActions.id)
    )
    .where(eq(appeals.id, params.appealId))
    .limit(1);

  if (!appealRow) return { ok: false, error: 'Appeal not found.' };
  if (appealRow.appeal.status !== 'PENDING') {
    return { ok: false, error: 'Appeal has already been decided.' };
  }

  const now = new Date();
  let alreadyDecided = false;
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(appeals)
      .set({
        status: params.decision,
        reviewerId: params.reviewerId,
        decisionExplanation: explanation,
        reviewedAt: now,
      })
      .where(and(eq(appeals.id, appealRow.appeal.id), eq(appeals.status, 'PENDING')))
      .returning({ id: appeals.id });

    if (updated.length === 0) {
      alreadyDecided = true;
      return;
    }

    if (params.decision === 'APPROVED_OVERTURNED') {
      await revertNudityCaseForOverturnedAction(tx, appealRow.action.id);
      await tx
        .update(users)
        .set({
          accountStatus: 'ACTIVE',
          suspendedUntil: null,
          suspensionReason: null,
          updatedAt: now,
        })
        .where(eq(users.id, appealRow.appeal.userId));

      if (appealRow.action.targetPostId) {
        await tx
          .update(posts)
          .set({
            moderationStatus: 'VISIBLE',
            moderationReason: null,
            updatedAt: now,
          })
          .where(eq(posts.id, appealRow.action.targetPostId));
      }
    }
  });

  if (alreadyDecided) {
    return { ok: false, error: 'This appeal was already decided.' };
  }

  await recordAuditLog({
    actorUserId: params.reviewerId,
    targetUserId: appealRow.appeal.userId,
    category: 'MODERATION',
    eventType: `APPEAL_${params.decision}`,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: { appealId: appealRow.appeal.id },
  });

  await createNotification({
    userId: appealRow.appeal.userId,
    type: 'APPEAL_DECISION',
    title:
      params.decision === 'APPROVED_OVERTURNED'
        ? 'Your moderation appeal was approved'
        : 'Your moderation appeal was denied',
    body: explanation,
  });

  return { ok: true };
}

// Ghost / Orphan State Integrity Auditor & Cleanup Procedure
export async function runGhostIntegrityCheck() {
  const now = new Date();

  const [
    expiredActiveSessions,
    revokedDeviceSessions,
    orphanMedia,
    deletedPostNotifications,
    likeCountMismatches,
    followerCountMismatches,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(sessions)
      .where(and(isNull(sessions.revokedAt), lte(sessions.expiresAt, now))),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(sessions)
      .innerJoin(devices, eq(sessions.deviceId, devices.id))
      .where(and(isNull(sessions.revokedAt), sql`${devices.revokedAt} IS NOT NULL`)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(postMedia)
      .where(
        and(
          isNull(postMedia.postId),
          lte(postMedia.createdAt, new Date(now.getTime() - 24 * 3600 * 1000))
        )
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .innerJoin(posts, eq(notifications.postId, posts.id))
      .where(sql`${posts.deletedAt} IS NOT NULL`),
    db
      .select({
        id: posts.id,
        stored: posts.likesCount,
        actual: sql<number>`(SELECT count(*)::int FROM likes WHERE likes.post_id = ${posts.id})`,
      })
      .from(posts)
      .where(
        and(
          isNull(posts.deletedAt),
          ne(
            posts.likesCount,
            sql`(SELECT count(*)::int FROM likes WHERE likes.post_id = ${posts.id})`
          )
        )
      ),
    db
      .select({
        userId: profiles.userId,
        stored: profiles.followersCount,
        actual: sql<number>`(SELECT count(*)::int FROM follows WHERE follows.following_id = ${profiles.userId})`,
      })
      .from(profiles)
      .where(
        ne(
          profiles.followersCount,
          sql`(SELECT count(*)::int FROM follows WHERE follows.following_id = ${profiles.userId})`
        )
      ),
  ]);

  return {
    expiredActiveSessions: expiredActiveSessions[0]?.count ?? 0,
    revokedDeviceSessions: revokedDeviceSessions[0]?.count ?? 0,
    staleUnattachedMedia: orphanMedia[0]?.count ?? 0,
    deletedPostNotifications: deletedPostNotifications[0]?.count ?? 0,
    likeCountMismatches: likeCountMismatches.length,
    followerCountMismatches: followerCountMismatches.length,
    healthy:
      (expiredActiveSessions[0]?.count ?? 0) === 0 &&
      (revokedDeviceSessions[0]?.count ?? 0) === 0 &&
      (deletedPostNotifications[0]?.count ?? 0) === 0 &&
      likeCountMismatches.length === 0 &&
      followerCountMismatches.length === 0,
  };
}

export async function reconcileGhostStates() {
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(sessions)
      .set({ revokedAt: now, revokedReason: 'GHOST_CLEANUP_EXPIRED' })
      .where(and(isNull(sessions.revokedAt), lte(sessions.expiresAt, now)));

    await tx.execute(sql`
      UPDATE sessions s
      SET revoked_at = NOW(), revoked_reason = 'GHOST_CLEANUP_REVOKED_DEVICE'
      FROM devices d
      WHERE s.device_id = d.id AND s.revoked_at IS NULL AND d.revoked_at IS NOT NULL
    `);

    await tx.execute(sql`
      DELETE FROM notifications n
      USING posts p
      WHERE n.post_id = p.id AND p.deleted_at IS NOT NULL
    `);

    await tx.execute(sql`
      UPDATE posts p
      SET
        likes_count = (SELECT count(*)::int FROM likes l WHERE l.post_id = p.id),
        reposts_count = (SELECT count(*)::int FROM reposts r WHERE r.post_id = p.id),
        bookmarks_count = (SELECT count(*)::int FROM bookmarks b WHERE b.post_id = p.id)
      WHERE p.deleted_at IS NULL
    `);

    await tx.execute(sql`
      UPDATE profiles pr
      SET
        followers_count = (SELECT count(*)::int FROM follows f WHERE f.following_id = pr.user_id),
        following_count = (SELECT count(*)::int FROM follows f WHERE f.follower_id = pr.user_id)
    `);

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

  return runGhostIntegrityCheck();
}
