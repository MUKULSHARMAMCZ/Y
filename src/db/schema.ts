import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// 1. Core Accounts & Private Auth Identity (never exposed publicly)
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    publicId: text('public_id').notNull().unique(),
    email: text('email').unique(),
    passwordHash: text('password_hash'),
    passwordChangedAt: timestamp('password_changed_at'),
    role: text('role').notNull().default('USER'), // USER | MODERATOR | ADMIN
    accountStatus: text('account_status').notNull().default('ACTIVE'), // ACTIVE | WARNED | RESTRICTED | SUSPENDED | BANNED | DELETED
    suspendedUntil: timestamp('suspended_until'),
    suspensionReason: text('suspension_reason'),
    ageConfirmedAt: timestamp('age_confirmed_at'),
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_status').on(table.accountStatus),
    index('idx_users_role').on(table.role),
  ]
);

// 2. Public Profiles & User Preferences (strictly separated from private auth records)
export const profiles = pgTable(
  'profiles',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    username: text('username').notNull().unique(),
    displayName: text('display_name').notNull(),
    bio: text('bio').notNull().default(''),
    avatarUrl: text('avatar_url'),
    coverUrl: text('cover_url'),
    location: text('location').notNull().default(''),
    website: text('website').notNull().default(''),
    isPrivate: boolean('is_private').notNull().default(false),
    allowMentions: text('allow_mentions').notNull().default('EVERYONE'), // EVERYONE | FOLLOWING | NONE
    notifyFollows: boolean('notify_follows').notNull().default(true),
    notifyLikes: boolean('notify_likes').notNull().default(true),
    notifyReplies: boolean('notify_replies').notNull().default(true),
    notifyReposts: boolean('notify_reposts').notNull().default(true),
    notifyMentions: boolean('notify_mentions').notNull().default(true),
    notifySecurity: boolean('notify_security').notNull().default(true),
    notifyModeration: boolean('notify_moderation').notNull().default(true),
    followersCount: integer('followers_count').notNull().default(0),
    followingCount: integer('following_count').notNull().default(0),
    postsCount: integer('posts_count').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_profiles_username').on(table.username)]
);

// 3. Trusted & Desktop Devices
export const devices = pgTable(
  'devices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceType: text('device_type').notNull(), // BROWSER
    deviceName: text('device_name').notNull(),
    platform: text('platform').notNull(),
    browser: text('browser').notNull(),
    fingerprintHash: text('fingerprint_hash').notNull(),
    isTrusted: boolean('is_trusted').notNull().default(false),
    revokedAt: timestamp('revoked_at'),
    revokedReason: text('revoked_reason'),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_devices_user').on(table.userId)]
);

// 4. Secure Server-Side Sessions
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    csrfTokenHash: text('csrf_token_hash').notNull(),
    sessionType: text('session_type').notNull(), // PASSWORD
    ipAddress: text('ip_address').notNull().default('unknown'),
    userAgent: text('user_agent').notNull().default('unknown'),
    expiresAt: timestamp('expires_at').notNull(),
    rotatedAt: timestamp('rotated_at').defaultNow().notNull(),
    revokedAt: timestamp('revoked_at'),
    revokedReason: text('revoked_reason'),
    lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_sessions_user').on(table.userId),
    index('idx_sessions_device').on(table.deviceId),
    index('idx_sessions_expires').on(table.expiresAt),
  ]
);

// 5. Password Reset Tokens
export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    requestedIp: text('requested_ip').notNull().default('unknown'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_password_reset_user').on(table.userId),
    index('idx_password_reset_expires').on(table.expiresAt),
  ]
);

// 6. Posts, Replies, Quote Posts & Drafts
export const posts = pgTable(
  'posts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    replyToPostId: uuid('reply_to_post_id'),
    rootPostId: uuid('root_post_id'),
    quotePostId: uuid('quote_post_id'),
    isDraft: boolean('is_draft').notNull().default(false),
    linkPreviewUrl: text('link_preview_url'),
    linkPreviewTitle: text('link_preview_title'),
    linkPreviewDescription: text('link_preview_description'),
    likesCount: integer('likes_count').notNull().default(0),
    repliesCount: integer('replies_count').notNull().default(0),
    repostsCount: integer('reposts_count').notNull().default(0),
    bookmarksCount: integer('bookmarks_count').notNull().default(0),
    editedAt: timestamp('edited_at'),
    deletedAt: timestamp('deleted_at'),
    moderationStatus: text('moderation_status').notNull().default('VISIBLE'), // VISIBLE | WARNING_LABEL | REMOVED
    moderationReason: text('moderation_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_posts_author_created').on(table.authorId, table.createdAt),
    index('idx_posts_reply_to').on(table.replyToPostId),
    index('idx_posts_created').on(table.createdAt),
  ]
);

// 7. Validated Post Media Attachments
export const postMedia = pgTable(
  'post_media',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    postId: uuid('post_id').references(() => posts.id, { onDelete: 'cascade' }),
    uploaderId: uuid('uploader_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    storageKey: text('storage_key').notNull().unique(),
    url: text('url').notNull(),
    mimeType: text('mime_type').notNull(),
    mediaType: text('media_type').notNull(), // IMAGE | VIDEO
    sizeBytes: integer('size_bytes').notNull(),
    width: integer('width'),
    height: integer('height'),
    altText: text('alt_text').notNull().default(''),
    sha256: text('sha256').notNull(),
    scanStatus: text('scan_status').notNull().default('PENDING'), // PENDING | CLEARED | HELD_NUDITY | HELD_CSAM_REVIEW | BLOCKED_NUDITY | BLOCKED_CSAM
    scanProvider: text('scan_provider'),
    scannedAt: timestamp('scanned_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_post_media_post').on(table.postId),
    index('idx_post_media_uploader').on(table.uploaderId),
    index('idx_post_media_sha256').on(table.sha256),
  ]
);

// 8. Interactions (Likes, Reposts, Bookmarks, Follows, Blocks, Mutes)
export const likes = pgTable(
  'likes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_likes_user_post').on(table.userId, table.postId),
    index('idx_likes_post').on(table.postId),
  ]
);

export const reposts = pgTable(
  'reposts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_reposts_user_post').on(table.userId, table.postId),
    index('idx_reposts_post').on(table.postId),
  ]
);

export const bookmarks = pgTable(
  'bookmarks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_bookmarks_user_post').on(table.userId, table.postId),
  ]
);

export const follows = pgTable(
  'follows',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    followerId: uuid('follower_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    followingId: uuid('following_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | PENDING
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_follows_pair').on(table.followerId, table.followingId),
    index('idx_follows_following').on(table.followingId),
  ]
);

export const blocks = pgTable(
  'blocks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_blocks_pair').on(table.blockerId, table.blockedId),
  ]
);

export const mutes = pgTable(
  'mutes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    muterId: uuid('muter_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mutedId: uuid('muted_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_mutes_pair').on(table.muterId, table.mutedId)]
);

// 9. Hashtags
export const hashtags = pgTable(
  'hashtags',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tag: text('tag').notNull().unique(),
    usageCount: integer('usage_count').notNull().default(0),
    lastUsedAt: timestamp('last_used_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_hashtags_usage').on(table.usageCount)]
);

export const postHashtags = pgTable(
  'post_hashtags',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    hashtagId: uuid('hashtag_id')
      .notNull()
      .references(() => hashtags.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('uq_post_hashtags').on(table.postId, table.hashtagId),
  ]
);

// 10. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    type: text('type').notNull(), // FOLLOW | LIKE | REPLY | REPOST | MENTION | SECURITY_LOGIN | SECURITY_RECOVERY | SECURITY_DEVICE_REVOKED | MODERATION_ACTION | APPEAL_DECISION
    postId: uuid('post_id').references(() => posts.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    metadataJson: text('metadata_json').notNull().default('{}'),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_notifications_user_created').on(table.userId, table.createdAt),
  ]
);

// 11. Policy-Based Human Moderation, Reports, Actions & Appeals
export const reports = pgTable(
  'reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reporterId: uuid('reporter_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetType: text('target_type').notNull(), // POST | USER
    targetPostId: uuid('target_post_id').references(() => posts.id, {
      onDelete: 'set null',
    }),
    targetUserId: uuid('target_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    category: text('category').notNull(), // CSAM_EXPLOITATION | MINOR_GROOMING | EXPLICIT_NSFW | NCII | CREDIBLE_VIOLENCE_THREAT | ILLEGAL_CONTENT | IMPERSONATION_SPAM | OTHER
    details: text('details').notNull(),
    evidenceSnapshotJson: text('evidence_snapshot_json').notNull(), // Preserved redacted snapshot
    priority: text('priority').notNull().default('NORMAL'), // CRITICAL_LEGAL | HIGH | NORMAL
    status: text('status').notNull().default('OPEN'), // OPEN | IN_REVIEW | RESOLVED_ACTIONED | RESOLVED_NO_VIOLATION | ESCALATED_LEGAL
    assignedModeratorId: uuid('assigned_moderator_id').references(
      () => users.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_reports_status_priority').on(table.status, table.priority),
  ]
);

export const moderationActions = pgTable(
  'moderation_actions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportId: uuid('report_id').references(() => reports.id, {
      onDelete: 'set null',
    }),
    moderatorId: uuid('moderator_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetUserId: uuid('target_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetPostId: uuid('target_post_id').references(() => posts.id, {
      onDelete: 'set null',
    }),
    actionType: text('action_type').notNull(), // NO_VIOLATION | CONTENT_WARNING | CONTENT_REMOVAL | ACCOUNT_WARNING | TEMP_RESTRICTION | TEMP_SUSPENSION | PERMANENT_BAN | LEGAL_ESCALATION | RESTORE_ACCOUNT
    policyClause: text('policy_clause').notNull(),
    publicExplanation: text('public_explanation').notNull(),
    internalNotes: text('internal_notes').notNull().default(''),
    durationHours: integer('duration_hours'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_mod_actions_target_user').on(table.targetUserId),
    index('idx_mod_actions_created').on(table.createdAt),
  ]
);

export const appeals = pgTable(
  'appeals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    moderationActionId: uuid('moderation_action_id')
      .notNull()
      .references(() => moderationActions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    statement: text('statement').notNull(),
    status: text('status').notNull().default('PENDING'), // PENDING | APPROVED_OVERTURNED | DENIED
    reviewerId: uuid('reviewer_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    decisionExplanation: text('decision_explanation'),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_appeals_status').on(table.status),
    uniqueIndex('uq_appeals_action_user').on(
      table.moderationActionId,
      table.userId
    ),
  ]
);

// 12. Immutable Security & Moderation Audit Trail (strictly sanitized — never stores secrets)
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    targetUserId: uuid('target_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    category: text('category').notNull(), // AUTH | DEVICE | RECOVERY | MODERATION | PRIVACY | ACCOUNT | SECURITY
    eventType: text('event_type').notNull(),
    ipAddress: text('ip_address').notNull().default('unknown'),
    userAgent: text('user_agent').notNull().default('unknown'),
    metadataJson: text('metadata_json').notNull().default('{}'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_category_created').on(table.category, table.createdAt),
    index('idx_audit_actor').on(table.actorUserId),
  ]
);

// 13. Persistent Rate-Limit Buckets (PostgreSQL fallback when Redis is not attached)
export const rateLimitBuckets = pgTable('rate_limit_buckets', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  resetAt: timestamp('reset_at').notNull(),
});

// 14. Child Safety & Nudity Enforcement
// Subject and media ids are stored without foreign keys on purpose: evidence must
// survive account deletion (legal preservation duty), so no cascade may reach it.
export const safetyCases = pgTable(
  'safety_cases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kind: text('kind').notNull(), // CSAM_HASH_MATCH | CSAM_SUSPECTED | CSAM_REPORTED | NUDITY_FLAGGED
    status: text('status').notNull().default('PENDING_REVIEW'), // PENDING_REVIEW | CONFIRMED | CLEARED
    mediaId: uuid('media_id'),
    mediaSha256: text('media_sha256').notNull(),
    mediaMimeType: text('media_mime_type').notNull(),
    evidencePath: text('evidence_path'),
    subjectUserId: uuid('subject_user_id').notNull(),
    subjectSnapshotJson: text('subject_snapshot_json').notNull(),
    detectionSource: text('detection_source').notNull(), // HASH_LIST | CLASSIFIER | LOCAL_BLOCKLIST | USER_REPORT
    detectionDetailJson: text('detection_detail_json').notNull().default('{}'),
    reportId: uuid('report_id'),
    moderationActionId: uuid('moderation_action_id'),
    reviewedByUserId: uuid('reviewed_by_user_id'),
    reviewNotes: text('review_notes').notNull().default(''),
    reviewedAt: timestamp('reviewed_at'),
    legalReportStatus: text('legal_report_status').notNull().default('NOT_APPLICABLE'), // NOT_APPLICABLE | PENDING | SUBMITTED
    legalReportReference: text('legal_report_reference'),
    legalReportedAt: timestamp('legal_reported_at'),
    retainUntil: timestamp('retain_until'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_safety_cases_status_created').on(table.status, table.createdAt),
    index('idx_safety_cases_subject').on(table.subjectUserId),
    index('idx_safety_cases_media').on(table.mediaId),
  ]
);

export const mediaHashVerdicts = pgTable('media_hash_verdicts', {
  sha256: text('sha256').primaryKey(),
  verdict: text('verdict').notNull(), // BLOCK_CSAM | BLOCK_NUDITY | ALLOW_NUDITY_FALSE_POSITIVE
  safetyCaseId: uuid('safety_case_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bannedEmails = pgTable('banned_emails', {
  email: text('email').primaryKey(),
  reason: text('reason').notNull(), // CSAM | NUDITY
  safetyCaseId: uuid('safety_case_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Drizzle Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [users.id],
    references: [profiles.userId],
  }),
  devices: many(devices),
  sessions: many(sessions),
  posts: many(posts),
}));

export const profilesRelations = relations(profiles, ({ one }) => ({
  user: one(users, {
    fields: [profiles.userId],
    references: [users.id],
  }),
}));

export const postsRelations = relations(posts, ({ one, many }) => ({
  author: one(users, {
    fields: [posts.authorId],
    references: [users.id],
  }),
  media: many(postMedia),
}));

export const postMediaRelations = relations(postMedia, ({ one }) => ({
  post: one(posts, {
    fields: [postMedia.postId],
    references: [posts.id],
  }),
}));
