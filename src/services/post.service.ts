import { and, desc, eq, gt, ilike, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  blocks,
  bookmarks,
  follows,
  hashtags,
  likes,
  mutes,
  notifications,
  postHashtags,
  postMedia,
  posts,
  profiles,
  reposts,
  users,
} from '../db/schema.ts';
import {
  canUserCreateContent,
  extractHashtags,
  extractMentions,
  extractSafePublicUrl,
  validatePostContent,
  type AccountStatus,
} from '../lib/domain/policy.ts';
import { createNotification, recordAuditLog } from './audit.service.ts';

export interface HydratedPost {
  id: string;
  content: string;
  createdAt: string;
  editedAt: string | null;
  isDraft: boolean;
  replyToPostId: string | null;
  rootPostId: string | null;
  quotePostId: string | null;
  linkPreviewUrl: string | null;
  linkPreviewTitle: string | null;
  linkPreviewDescription: string | null;
  moderationStatus: string;
  moderationReason: string | null;
  likesCount: number;
  repliesCount: number;
  repostsCount: number;
  bookmarksCount: number;
  author: {
    userId: string;
    publicId: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    role: string;
  };
  media: Array<{
    id: string;
    url: string;
    mimeType: string;
    mediaType: string;
    altText: string;
    width: number | null;
    height: number | null;
  }>;
  quotedPost: {
    id: string;
    content: string;
    createdAt: string;
    authorUsername: string;
    authorDisplayName: string;
  } | null;
  viewerState: {
    liked: boolean;
    reposted: boolean;
    bookmarked: boolean;
    isAuthor: boolean;
  };
}

async function getExcludedAuthorIds(viewerUserId?: string | null): Promise<string[]> {
  if (!viewerUserId) return [];
  const [myBlocks, blockedMe, myMutes] = await Promise.all([
    db
      .select({ id: blocks.blockedId })
      .from(blocks)
      .where(eq(blocks.blockerId, viewerUserId)),
    db
      .select({ id: blocks.blockerId })
      .from(blocks)
      .where(eq(blocks.blockedId, viewerUserId)),
    db
      .select({ id: mutes.mutedId })
      .from(mutes)
      .where(eq(mutes.muterId, viewerUserId)),
  ]);
  return Array.from(
    new Set([
      ...myBlocks.map((r) => r.id),
      ...blockedMe.map((r) => r.id),
      ...myMutes.map((r) => r.id),
    ])
  );
}

async function getBlockedAndMutedAuthorIds(viewerUserId?: string | null): Promise<string[]> {
  if (!viewerUserId) return [];
  const [myBlocks, blockedMe, myMutes] = await Promise.all([
    db
      .select({ id: blocks.blockedId })
      .from(blocks)
      .where(eq(blocks.blockerId, viewerUserId)),
    db
      .select({ id: blocks.blockerId })
      .from(blocks)
      .where(eq(blocks.blockedId, viewerUserId)),
    db
      .select({ id: mutes.mutedId })
      .from(mutes)
      .where(eq(mutes.muterId, viewerUserId)),
  ]);
  return Array.from(
    new Set([
      ...myBlocks.map((r) => r.id),
      ...blockedMe.map((r) => r.id),
      ...myMutes.map((r) => r.id),
    ])
  );
}

async function areUsersBlockingEachOther(userId1: string, userId2: string): Promise<boolean> {
  const block = await db
    .select({ id: blocks.id })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, userId1), eq(blocks.blockedId, userId2)),
        and(eq(blocks.blockerId, userId2), eq(blocks.blockedId, userId1))
      )
    )
    .limit(1);
  return block.length > 0;
}

async function doesUserFollow(followerId: string, followingId: string): Promise<boolean> {
  const follow = await db
    .select({ id: follows.id })
    .from(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followingId, followingId)))
    .limit(1);
  return follow.length > 0;
}

async function applyPublishCounters(
  tx: typeof db,
  postId: string,
  authorId: string,
  content: string,
  parentPostId: string | null
): Promise<void> {
  // Increment author's postsCount
  await tx
    .update(profiles)
    .set({ postsCount: sql`${profiles.postsCount} + 1` })
    .where(eq(profiles.userId, authorId));

  // Handle reply: increment parent repliesCount
  if (parentPostId) {
    await tx
      .update(posts)
      .set({ repliesCount: sql`${posts.repliesCount} + 1` })
      .where(eq(posts.id, parentPostId));
  }

  // Handle hashtags
  const tags = extractHashtags(content);
  for (const tag of tags) {
    const [tagRow] = await tx
      .insert(hashtags)
      .values({ tag, usageCount: 1, lastUsedAt: new Date() })
      .onConflictDoUpdate({
        target: hashtags.tag,
        set: {
          usageCount: sql`${hashtags.usageCount} + 1`,
          lastUsedAt: new Date(),
        },
      })
      .returning();

    await tx
      .insert(postHashtags)
      .values({ postId, hashtagId: tagRow.id })
      .onConflictDoNothing();
  }
}

async function sendPublishNotifications({
  postId,
  authorId,
  content,
  parentAuthorId,
}: {
  postId: string;
  authorId: string;
  content: string;
  parentAuthorId: string | null;
}): Promise<void> {
  // Get author profile for notifications
  const [authorProfile] = await db
    .select({ username: profiles.username, displayName: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.userId, authorId))
    .limit(1);

  if (!authorProfile) return;

  // Handle reply notification
  if (parentAuthorId && parentAuthorId !== authorId) {
    // Check if either user blocks the other
    const isBlocked = await areUsersBlockingEachOther(authorId, parentAuthorId);
    if (!isBlocked) {
      await createNotification({
        userId: parentAuthorId,
        actorId: authorId,
        type: 'REPLY',
        postId,
        title: `${authorProfile.displayName} replied to your post`,
        body: content.slice(0, 140),
      });
    }
  }

  // Handle mentions
  const mentions = extractMentions(content);
  if (mentions.length > 0) {
    const mentionedProfiles = await db
      .select({
        userId: profiles.userId,
        allowMentions: profiles.allowMentions,
      })
      .from(profiles)
      .where(inArray(profiles.username, mentions));

    for (const mp of mentionedProfiles) {
      if (mp.userId === authorId) continue; // Don't notify self
      if (mp.allowMentions === 'NONE') continue;

      // Check if either user blocks the other
      const isBlocked = await areUsersBlockingEachOther(authorId, mp.userId);
      if (isBlocked) continue;

      // If allowMentions is 'FOLLOWING', only notify if mentioned user follows the author
      if (mp.allowMentions === 'FOLLOWING') {
        const followsAuthor = await doesUserFollow(mp.userId, authorId);
        if (!followsAuthor) continue;
      }

      await createNotification({
        userId: mp.userId,
        actorId: authorId,
        type: 'MENTION',
        postId,
        title: `${authorProfile.displayName} mentioned you`,
        body: content.slice(0, 140),
      });
    }
  }
}

async function hydratePosts(
  rawPosts: Array<{
    post: typeof posts.$inferSelect;
    authorUser: typeof users.$inferSelect;
    authorProfile: typeof profiles.$inferSelect;
  }>,
  viewerUserId?: string | null
): Promise<HydratedPost[]> {
  if (rawPosts.length === 0) return [];

  const postIds = rawPosts.map((r) => r.post.id);
  const quoteIds = rawPosts
    .map((r) => r.post.quotePostId)
    .filter((id): id is string => Boolean(id));

  const [mediaRows, likedRows, repostedRows, bookmarkedRows, quotedRows] =
    await Promise.all([
      db
        .select()
        .from(postMedia)
        .where(and(inArray(postMedia.postId, postIds), eq(postMedia.scanStatus, 'CLEARED'))),
      viewerUserId
        ? db
            .select({ postId: likes.postId })
            .from(likes)
            .where(
              and(eq(likes.userId, viewerUserId), inArray(likes.postId, postIds))
            )
        : Promise.resolve([]),
      viewerUserId
        ? db
            .select({ postId: reposts.postId })
            .from(reposts)
            .where(
              and(
                eq(reposts.userId, viewerUserId),
                inArray(reposts.postId, postIds)
              )
            )
        : Promise.resolve([]),
      viewerUserId
        ? db
            .select({ postId: bookmarks.postId })
            .from(bookmarks)
            .where(
              and(
                eq(bookmarks.userId, viewerUserId),
                inArray(bookmarks.postId, postIds)
              )
            )
        : Promise.resolve([]),
      quoteIds.length > 0
        ? db
            .select({
              id: posts.id,
              content: posts.content,
              createdAt: posts.createdAt,
              deletedAt: posts.deletedAt,
              moderationStatus: posts.moderationStatus,
              authorUsername: profiles.username,
              authorDisplayName: profiles.displayName,
            })
            .from(posts)
            .innerJoin(profiles, eq(posts.authorId, profiles.userId))
            .where(inArray(posts.id, quoteIds))
        : Promise.resolve([]),
    ]);

  const mediaByPost = new Map<string, HydratedPost['media']>();
  for (const m of mediaRows) {
    if (!m.postId) continue;
    const arr = mediaByPost.get(m.postId) ?? [];
    arr.push({
      id: m.id,
      url: m.url,
      mimeType: m.mimeType,
      mediaType: m.mediaType,
      altText: m.altText,
      width: m.width,
      height: m.height,
    });
    mediaByPost.set(m.postId, arr);
  }

  const likedSet = new Set(likedRows.map((r) => r.postId));
  const repostedSet = new Set(repostedRows.map((r) => r.postId));
  const bookmarkedSet = new Set(bookmarkedRows.map((r) => r.postId));
  const quotedMap = new Map(
    quotedRows
      .filter((q) => !q.deletedAt && q.moderationStatus !== 'REMOVED')
      .map((q) => [
        q.id,
        {
          id: q.id,
          content: q.content,
          createdAt: q.createdAt.toISOString(),
          authorUsername: q.authorUsername,
          authorDisplayName: q.authorDisplayName,
        },
      ])
  );

  return rawPosts.map(({ post, authorUser, authorProfile }) => ({
    id: post.id,
    content: post.content,
    createdAt: post.createdAt.toISOString(),
    editedAt: post.editedAt ? post.editedAt.toISOString() : null,
    isDraft: post.isDraft,
    replyToPostId: post.replyToPostId,
    rootPostId: post.rootPostId,
    quotePostId: post.quotePostId,
    linkPreviewUrl: post.linkPreviewUrl,
    linkPreviewTitle: post.linkPreviewTitle,
    linkPreviewDescription: post.linkPreviewDescription,
    moderationStatus: post.moderationStatus,
    moderationReason: post.moderationReason,
    likesCount: post.likesCount,
    repliesCount: post.repliesCount,
    repostsCount: post.repostsCount,
    bookmarksCount: post.bookmarksCount,
    author: {
      userId: authorUser.id,
      publicId: authorUser.publicId,
      username: authorProfile.username,
      displayName: authorProfile.displayName,
      avatarUrl: authorProfile.avatarUrl,
      role: authorUser.role,
    },
    media: mediaByPost.get(post.id) ?? [],
    quotedPost: post.quotePostId ? quotedMap.get(post.quotePostId) ?? null : null,
    viewerState: {
      liked: likedSet.has(post.id),
      reposted: repostedSet.has(post.id),
      bookmarked: bookmarkedSet.has(post.id),
      isAuthor: Boolean(viewerUserId && viewerUserId === authorUser.id),
    },
  }));
}

export async function getFeedPosts(params: {
  tab: 'latest' | 'following' | 'trending' | 'bookmarks' | 'drafts';
  viewerUserId?: string | null;
  cursor?: string | null;
  limit?: number;
  hashtag?: string | null;
  authorUsername?: string | null;
  profileTab?: 'posts' | 'replies' | 'likes' | 'reposts';
}) {
  const limit = Math.min(Math.max(params.limit ?? 15, 1), 50);
  const excludedAuthors = await getExcludedAuthorIds(params.viewerUserId);

  const baseConditions = [
    isNull(posts.deletedAt),
    isNull(users.deletedAt),
    ne(posts.moderationStatus, 'REMOVED'),
  ];

  if (params.tab === 'drafts') {
    if (!params.viewerUserId) return { items: [], nextCursor: null };
    baseConditions.push(eq(posts.authorId, params.viewerUserId));
    baseConditions.push(eq(posts.isDraft, true));
  } else {
    baseConditions.push(eq(posts.isDraft, false));
  }

  // Handle profile feed (authorUsername)
  let authorUserId: string | null = null;
  if (params.authorUsername) {
    const [targetProfile] = await db
      .select({ userId: profiles.userId })
      .from(profiles)
      .where(eq(profiles.username, params.authorUsername.toLowerCase()))
      .limit(1);
    if (!targetProfile) return { items: [], nextCursor: null };
    authorUserId = targetProfile.userId;

    // Check mutual block between viewer and author
    if (params.viewerUserId && authorUserId) {
      const mutualBlock = await areUsersBlockingEachOther(params.viewerUserId, authorUserId);
      if (mutualBlock) return { items: [], nextCursor: null };
    }

    const pTab = params.profileTab ?? 'posts';
    if (pTab === 'posts') {
      baseConditions.push(eq(posts.authorId, authorUserId));
      baseConditions.push(isNull(posts.replyToPostId));
    } else if (pTab === 'replies') {
      baseConditions.push(eq(posts.authorId, authorUserId));
      baseConditions.push(sql`${posts.replyToPostId} IS NOT NULL`);
    } else if (pTab === 'likes') {
      const likedIds = await db
        .select({ postId: likes.postId })
        .from(likes)
        .where(eq(likes.userId, authorUserId))
        .orderBy(desc(likes.createdAt))
        .limit(100);
      if (likedIds.length === 0) return { items: [], nextCursor: null };
      baseConditions.push(
        inArray(
          posts.id,
          likedIds.map((r) => r.postId)
        )
      );
    } else if (pTab === 'reposts') {
      const repostIds = await db
        .select({ postId: reposts.postId })
        .from(reposts)
        .where(eq(reposts.userId, authorUserId))
        .orderBy(desc(reposts.createdAt))
        .limit(100);
      if (repostIds.length === 0) return { items: [], nextCursor: null };
      baseConditions.push(
        inArray(
          posts.id,
          repostIds.map((r) => r.postId)
        )
      );
    }
  } else if (params.tab === 'following') {
    if (!params.viewerUserId) return { items: [], nextCursor: null };
    const followingRows = await db
      .select({ followingId: follows.followingId })
      .from(follows)
      .where(eq(follows.followerId, params.viewerUserId));
    const allowedIds = [
      params.viewerUserId,
      ...followingRows.map((r) => r.followingId),
    ];
    baseConditions.push(inArray(posts.authorId, allowedIds));
    baseConditions.push(isNull(posts.replyToPostId));
  } else if (params.tab === 'bookmarks') {
    if (!params.viewerUserId) return { items: [], nextCursor: null };
    const bmRows = await db
      .select({ postId: bookmarks.postId })
      .from(bookmarks)
      .where(eq(bookmarks.userId, params.viewerUserId))
      .orderBy(desc(bookmarks.createdAt))
      .limit(100);
    if (bmRows.length === 0) return { items: [], nextCursor: null };
    baseConditions.push(
      inArray(
        posts.id,
        bmRows.map((r) => r.postId)
      )
    );
  } else if (params.hashtag) {
    const cleanTag = params.hashtag.replace(/^#/, '').toLowerCase();
    const [tagRow] = await db
      .select({ id: hashtags.id })
      .from(hashtags)
      .where(eq(hashtags.tag, cleanTag))
      .limit(1);
    if (!tagRow) return { items: [], nextCursor: null };
    const matching = await db
      .select({ postId: postHashtags.postId })
      .from(postHashtags)
      .where(eq(postHashtags.hashtagId, tagRow.id));
    if (matching.length === 0) return { items: [], nextCursor: null };
    baseConditions.push(
      inArray(
        posts.id,
        matching.map((r) => r.postId)
      )
    );
  } else if (params.tab === 'latest' || params.tab === 'trending') {
    baseConditions.push(isNull(posts.replyToPostId));
  }

  if (excludedAuthors.length > 0 && !params.authorUsername) {
    baseConditions.push(sql`${posts.authorId} NOT IN (${sql.join(
      excludedAuthors.map((id) => sql`${id}`),
      sql`, `
    )})`);
  }

  // Transparent non-AI ordering:
  // 'latest' = strict reverse chronological
  // 'trending' = transparent engagement sum (replies*2 + reposts*2 + likes) over active discussions
  const orderByClause =
    params.tab === 'trending'
      ? [
          desc(
            sql`(${posts.repliesCount} * 2 + ${posts.repostsCount} * 2 + ${posts.likesCount})`
          ),
          desc(posts.createdAt),
        ]
      : [desc(posts.createdAt)];

  let rows: Array<{
    post: typeof posts.$inferSelect;
    authorUser: typeof users.$inferSelect;
    authorProfile: typeof profiles.$inferSelect;
  }>;
  let nextCursor: string | null = null;

  if (params.tab === 'trending') {
    // Trending uses OFFSET-based pagination
    const offset = params.cursor ? parseInt(params.cursor, 10) : 0;
    const safeOffset = Number.isNaN(offset) || offset < 0 ? 0 : Math.min(offset, 10000);

    rows = await db
      .select({
        post: posts,
        authorUser: users,
        authorProfile: profiles,
      })
      .from(posts)
      .innerJoin(users, eq(posts.authorId, users.id))
      .innerJoin(profiles, eq(users.id, profiles.userId))
      .where(and(...baseConditions))
      .orderBy(...orderByClause)
      .limit(limit + 1)
      .offset(safeOffset);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const hydrated = await hydratePosts(pageRows, params.viewerUserId);
    nextCursor = hasMore && pageRows.length > 0 ? String(safeOffset + pageRows.length) : null;
    return { items: hydrated, nextCursor };
  } else {
    // Other tabs use cursor-based pagination (createdAt)
    if (params.cursor) {
      const cursorDate = new Date(params.cursor);
      if (!Number.isNaN(cursorDate.getTime())) {
        baseConditions.push(lt(posts.createdAt, cursorDate));
      }
    }

    rows = await db
      .select({
        post: posts,
        authorUser: users,
        authorProfile: profiles,
      })
      .from(posts)
      .innerJoin(users, eq(posts.authorId, users.id))
      .innerJoin(profiles, eq(users.id, profiles.userId))
      .where(and(...baseConditions))
      .orderBy(...orderByClause)
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const hydrated = await hydratePosts(pageRows, params.viewerUserId);
    nextCursor =
      hasMore && pageRows.length > 0
        ? pageRows[pageRows.length - 1].post.createdAt.toISOString()
        : null;

    return { items: hydrated, nextCursor };
  }
}

export async function getPostThread(postId: string, viewerUserId?: string | null) {
  const rows = await db
    .select({
      post: posts,
      authorUser: users,
      authorProfile: profiles,
    })
    .from(posts)
    .innerJoin(users, eq(posts.authorId, users.id))
    .innerJoin(profiles, eq(users.id, profiles.userId))
    .where(
      and(
        eq(posts.id, postId),
        isNull(posts.deletedAt),
        isNull(users.deletedAt),
        ne(posts.moderationStatus, 'REMOVED')
      )
    )
    .limit(1);

  if (rows.length === 0) return null;

  const rootPost = rows[0];
  // If root post is a draft and viewer is not the author, treat as not found
  if (rootPost.post.isDraft && rootPost.authorUser.id !== viewerUserId) {
    return null;
  }

  const [mainPost] = await hydratePosts(rows, viewerUserId);

  // Get blocked/muted author IDs for filtering replies
  const excludedReplyAuthors = await getBlockedAndMutedAuthorIds(viewerUserId);

  const replyConditions = [
    eq(posts.replyToPostId, postId),
    eq(posts.isDraft, false),
    isNull(posts.deletedAt),
    isNull(users.deletedAt),
    ne(posts.moderationStatus, 'REMOVED'),
  ];

  if (excludedReplyAuthors.length > 0) {
    replyConditions.push(
      sql`${posts.authorId} NOT IN (${sql.join(
        excludedReplyAuthors.map((id) => sql`${id}`),
        sql`, `
      )})`
    );
  }

  const replyRows = await db
    .select({
      post: posts,
      authorUser: users,
      authorProfile: profiles,
    })
    .from(posts)
    .innerJoin(users, eq(posts.authorId, users.id))
    .innerJoin(profiles, eq(users.id, profiles.userId))
    .where(and(...replyConditions))
    .orderBy(posts.createdAt)
    .limit(100);

  const replies = await hydratePosts(replyRows, viewerUserId);
  return { post: mainPost, replies };
}

export async function createPost(params: {
  authorId: string;
  authorStatus: AccountStatus;
  suspendedUntil: Date | null;
  content: string;
  replyToPostId?: string | null;
  quotePostId?: string | null;
  mediaIds?: string[];
  isDraft?: boolean;
}) {
  const statusCheck = canUserCreateContent(params.authorStatus, params.suspendedUntil);
  if (!statusCheck.allowed) {
    return { ok: false, error: statusCheck.reason };
  }

  const mediaIds = (params.mediaIds ?? []).slice(0, 4);
  const validation = validatePostContent(params.content, mediaIds.length > 0);
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }

  let parentPost: typeof posts.$inferSelect | null = null;
  if (params.replyToPostId) {
    const [found] = await db
      .select()
      .from(posts)
      .where(
        and(
          eq(posts.id, params.replyToPostId),
          isNull(posts.deletedAt),
          ne(posts.moderationStatus, 'REMOVED')
        )
      )
      .limit(1);

    if (!found) {
      return { ok: false, error: 'Cannot reply to a deleted or nonexistent post.' };
    }
    if (found.isDraft) {
      return { ok: false, error: 'You cannot reply to or quote this post.' };
    }

    // Check block between replier and parent post author
    const blocked = await db
      .select({ id: blocks.id })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, found.authorId), eq(blocks.blockedId, params.authorId)),
          and(eq(blocks.blockerId, params.authorId), eq(blocks.blockedId, found.authorId))
        )
      )
      .limit(1);

    if (blocked.length > 0) {
      return { ok: false, error: 'You cannot reply to this conversation due to a block.' };
    }
    parentPost = found;
  }

  if (params.quotePostId) {
    const [quoted] = await db
      .select({ id: posts.id, isDraft: posts.isDraft })
      .from(posts)
      .where(
        and(
          eq(posts.id, params.quotePostId),
          isNull(posts.deletedAt),
          ne(posts.moderationStatus, 'REMOVED')
        )
      )
      .limit(1);
    if (!quoted) {
      return { ok: false, error: 'Quoted post not found or was deleted.' };
    }
    if (quoted.isDraft) {
      return { ok: false, error: 'You cannot reply to or quote this post.' };
    }
  }

  const safeUrl = extractSafePublicUrl(validation.sanitized);
  let linkPreviewTitle: string | null = null;
  let linkPreviewDescription: string | null = null;
  if (safeUrl) {
    try {
      const parsed = new URL(safeUrl);
      linkPreviewTitle = parsed.hostname.replace(/^www\./, '');
      linkPreviewDescription = `External reference at ${parsed.hostname}${parsed.pathname.slice(0, 60)}`;
    } catch {
      // Ignore malformed preview
    }
  }

  const isDraft = Boolean(params.isDraft);
  const tags = isDraft ? [] : extractHashtags(validation.sanitized);
  const mentions = isDraft ? [] : extractMentions(validation.sanitized);

  const created = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(posts)
      .values({
        authorId: params.authorId,
        content: validation.sanitized,
        replyToPostId: parentPost?.id ?? null,
        rootPostId: parentPost ? parentPost.rootPostId ?? parentPost.id : null,
        quotePostId: params.quotePostId ?? null,
        isDraft,
        linkPreviewUrl: safeUrl,
        linkPreviewTitle,
        linkPreviewDescription,
      })
      .returning();

    let mediaAttachedCount = 0;
    if (mediaIds.length > 0) {
      // Only attach media uploaded by this exact user (prevents IDOR media hijacking!)
      const result = await tx
        .update(postMedia)
        .set({ postId: inserted.id })
        .where(
          and(
            inArray(postMedia.id, mediaIds),
            eq(postMedia.uploaderId, params.authorId),
            isNull(postMedia.postId),
            eq(postMedia.scanStatus, 'CLEARED')
          )
        )
        .returning({ id: postMedia.id });
      mediaAttachedCount = result.length;
    }

    // If no text content and no media attached, reject
    if (!validation.sanitized.trim() && mediaAttachedCount === 0) {
      return { ok: false as const, error: 'Attached media is not available.', inserted: null as typeof inserted | null };
    }

    if (!isDraft) {
      await applyPublishCounters(
        tx,
        inserted.id,
        params.authorId,
        validation.sanitized,
        parentPost?.id ?? null
      );
    }

    return { ok: true as const, inserted };
  });

  if (!created.ok) {
    return { ok: false, error: created.error };
  }

  if (!isDraft) {
    await sendPublishNotifications({
      postId: created.inserted.id,
      authorId: params.authorId,
      content: validation.sanitized,
      parentAuthorId: parentPost?.authorId ?? null,
    });
  }

  const hydrated = await getPostThread(created.inserted.id, params.authorId);
  return { ok: true, post: hydrated?.post ?? null, rawId: created.inserted.id };
}

export async function editPost(params: {
  postId: string;
  actorId: string;
  content: string;
  publishDraft?: boolean;
}) {
  const [existing] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, params.postId), isNull(posts.deletedAt)))
    .limit(1);

  if (!existing) return { ok: false, error: 'Post not found.' };
  if (existing.authorId !== params.actorId) {
    return { ok: false, error: 'You do not have permission to edit this post.' };
  }

  // Refuse to edit or publish a post whose moderationStatus is 'REMOVED'
  if (existing.moderationStatus === 'REMOVED') {
    return { ok: false, error: 'This post was removed by moderators and cannot be edited.' };
  }

  // Load author's account status and check canUserCreateContent
  const [author] = await db
    .select({ accountStatus: users.accountStatus, suspendedUntil: users.suspendedUntil })
    .from(users)
    .where(eq(users.id, params.actorId))
    .limit(1);

  if (!author) {
    return { ok: false, error: 'Author account not found.' };
  }

  const statusCheck = canUserCreateContent(author.accountStatus as AccountStatus, author.suspendedUntil);
  if (!statusCheck.allowed) {
    return { ok: false, error: statusCheck.reason };
  }

  const validation = validatePostContent(params.content, false);
  if (!validation.valid) return { ok: false, error: validation.error };

  const now = new Date();
  const becomingPublished = existing.isDraft && Boolean(params.publishDraft);

  await db.transaction(async (tx) => {
    await tx
      .update(posts)
      .set({
        content: validation.sanitized,
        isDraft: becomingPublished ? false : existing.isDraft,
        editedAt: now,
        updatedAt: now,
      })
      .where(eq(posts.id, existing.id));

    if (becomingPublished) {
      // Get parent post if this is a reply
      let parentPostId: string | null = null;
      if (existing.replyToPostId) {
        const [found] = await tx
          .select({ id: posts.id, authorId: posts.authorId })
          .from(posts)
          .where(
            and(
              eq(posts.id, existing.replyToPostId),
              isNull(posts.deletedAt),
              ne(posts.moderationStatus, 'REMOVED')
            )
          )
          .limit(1);
        if (found) parentPostId = found.id;
      }

      await applyPublishCounters(
        tx,
        existing.id,
        params.actorId,
        validation.sanitized,
        parentPostId
      );
    }
  });

  if (becomingPublished) {
    let parentAuthorId: string | null = null;
    if (existing.replyToPostId) {
      const [found] = await db
        .select({ authorId: posts.authorId })
        .from(posts)
        .where(
          and(
            eq(posts.id, existing.replyToPostId),
            isNull(posts.deletedAt),
            ne(posts.moderationStatus, 'REMOVED')
          )
        )
        .limit(1);
      if (found) parentAuthorId = found.authorId;
    }

    await sendPublishNotifications({
      postId: existing.id,
      authorId: params.actorId,
      content: validation.sanitized,
      parentAuthorId,
    });
  }

  const hydrated = await getPostThread(existing.id, params.actorId);
  return { ok: true, post: hydrated?.post ?? null };
}

export async function deletePost(params: {
  postId: string;
  actorId: string;
  actorRole: string;
}) {
  const [existing] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, params.postId), isNull(posts.deletedAt)))
    .limit(1);

  if (!existing) return { ok: false, error: 'Post not found.' };
  if (
    existing.authorId !== params.actorId &&
    params.actorRole !== 'ADMIN' &&
    params.actorRole !== 'MODERATOR'
  ) {
    return { ok: false, error: 'You do not have permission to delete this post.' };
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(posts)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(posts.id, existing.id));

    if (!existing.isDraft) {
      await tx
        .update(profiles)
        .set({ postsCount: sql`GREATEST(0, ${profiles.postsCount} - 1)` })
        .where(eq(profiles.userId, existing.authorId));

      if (existing.replyToPostId) {
        await tx
          .update(posts)
          .set({ repliesCount: sql`GREATEST(0, ${posts.repliesCount} - 1)` })
          .where(eq(posts.id, existing.replyToPostId));
      }
    }

    // Remove notifications pointing to deleted post to prevent ghost references
    await tx.delete(notifications).where(eq(notifications.postId, existing.id));
  });

  await recordAuditLog({
    actorUserId: params.actorId,
    targetUserId: existing.authorId,
    category: 'ACCOUNT',
    eventType: 'POST_DELETED',
    metadata: { postId: existing.id },
  });

  return { ok: true };
}

export async function togglePostInteraction(params: {
  userId: string;
  postId: string;
  type: 'LIKE' | 'REPOST' | 'BOOKMARK';
}): Promise<{ ok: boolean; active?: boolean; count?: number; error?: string }> {
  const [postRow] = await db
    .select()
    .from(posts)
    .where(
      and(
        eq(posts.id, params.postId),
        eq(posts.isDraft, false),
        isNull(posts.deletedAt),
        ne(posts.moderationStatus, 'REMOVED')
      )
    )
    .limit(1);

  if (!postRow) {
    return { ok: false, error: 'Cannot interact with a deleted or unavailable post.' };
  }

  // Enforce block checks for Likes and Reposts
  if (params.type !== 'BOOKMARK' && postRow.authorId !== params.userId) {
    const blocked = await db
      .select({ id: blocks.id })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, postRow.authorId), eq(blocks.blockedId, params.userId)),
          and(eq(blocks.blockerId, params.userId), eq(blocks.blockedId, postRow.authorId))
        )
      )
      .limit(1);

    if (blocked.length > 0) {
      return { ok: false, error: 'Interaction blocked by account privacy settings.' };
    }
  }

  const table =
    params.type === 'LIKE'
      ? likes
      : params.type === 'REPOST'
        ? reposts
        : bookmarks;

  const result = await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.userId, params.userId), eq(table.postId, params.postId)))
      .limit(1);

    if (existing.length > 0) {
      const removed = await tx
        .delete(table)
        .where(eq(table.id, existing[0].id))
        .returning({ id: table.id });

      if (removed.length > 0) {
        if (params.type === 'LIKE') {
          await tx
            .update(posts)
            .set({ likesCount: sql`GREATEST(0, ${posts.likesCount} - 1)` })
            .where(eq(posts.id, params.postId));
        } else if (params.type === 'REPOST') {
          await tx
            .update(posts)
            .set({ repostsCount: sql`GREATEST(0, ${posts.repostsCount} - 1)` })
            .where(eq(posts.id, params.postId));
        } else {
          await tx
            .update(posts)
            .set({
              bookmarksCount: sql`GREATEST(0, ${posts.bookmarksCount} - 1)`,
            })
            .where(eq(posts.id, params.postId));
        }
      }

      const [updated] = await tx
        .select({
          likesCount: posts.likesCount,
          repostsCount: posts.repostsCount,
          bookmarksCount: posts.bookmarksCount,
        })
        .from(posts)
        .where(eq(posts.id, params.postId));

      const count =
        params.type === 'LIKE'
          ? updated.likesCount
          : params.type === 'REPOST'
            ? updated.repostsCount
            : updated.bookmarksCount;

      return { active: false, count };
    }

    const inserted = await tx
      .insert(table)
      .values({ userId: params.userId, postId: params.postId })
      .onConflictDoNothing()
      .returning({ id: table.id });

    if (inserted.length > 0) {
      if (params.type === 'LIKE') {
        await tx
          .update(posts)
          .set({ likesCount: sql`${posts.likesCount} + 1` })
          .where(eq(posts.id, params.postId));
      } else if (params.type === 'REPOST') {
        await tx
          .update(posts)
          .set({ repostsCount: sql`${posts.repostsCount} + 1` })
          .where(eq(posts.id, params.postId));
      } else {
        await tx
          .update(posts)
          .set({ bookmarksCount: sql`${posts.bookmarksCount} + 1` })
          .where(eq(posts.id, params.postId));
      }
    }

    const [updated] = await tx
      .select({
        likesCount: posts.likesCount,
        repostsCount: posts.repostsCount,
        bookmarksCount: posts.bookmarksCount,
      })
      .from(posts)
      .where(eq(posts.id, params.postId));

    const count =
      params.type === 'LIKE'
        ? updated.likesCount
        : params.type === 'REPOST'
          ? updated.repostsCount
          : updated.bookmarksCount;

    return { active: true, count };
  });

  if (result.active && (params.type === 'LIKE' || params.type === 'REPOST')) {
    const [actor] = await db
      .select({ displayName: profiles.displayName })
      .from(profiles)
      .where(eq(profiles.userId, params.userId))
      .limit(1);

    if (actor) {
      await createNotification({
        userId: postRow.authorId,
        actorId: params.userId,
        type: params.type,
        postId: postRow.id,
        title:
          params.type === 'LIKE'
            ? `${actor.displayName} liked your post`
            : `${actor.displayName} reposted your post`,
        body: postRow.content.slice(0, 120),
      });
    }
  }

  return { ok: true, ...result };
}

export async function searchPlatform(params: {
  query: string;
  type: 'all' | 'posts' | 'users' | 'hashtags';
  viewerUserId?: string | null;
  limit?: number;
}) {
  const q = params.query.trim();
  if (q.length < 1 || q.length > 100) {
    return { posts: [], users: [], hashtags: [] };
  }

  const limit = Math.min(Math.max(params.limit ?? 20, 1), 40);
  const pattern = `%${q.replace(/[%_]/g, '\\$&')}%`;
  const excluded = await getExcludedAuthorIds(params.viewerUserId);

  const [foundPosts, foundUsers, foundTags] = await Promise.all([
    params.type === 'all' || params.type === 'posts'
      ? db
          .select({
            post: posts,
            authorUser: users,
            authorProfile: profiles,
          })
          .from(posts)
          .innerJoin(users, eq(posts.authorId, users.id))
          .innerJoin(profiles, eq(users.id, profiles.userId))
          .where(
            and(
              ilike(posts.content, pattern),
              eq(posts.isDraft, false),
              isNull(posts.deletedAt),
              isNull(users.deletedAt),
              ne(posts.moderationStatus, 'REMOVED')
            )
          )
          .orderBy(desc(posts.createdAt))
          .limit(limit)
      : Promise.resolve([]),
    params.type === 'all' || params.type === 'users'
      ? db
          .select({
            userId: users.id,
            publicId: users.publicId,
            username: profiles.username,
            displayName: profiles.displayName,
            bio: profiles.bio,
            avatarUrl: profiles.avatarUrl,
            followersCount: profiles.followersCount,
            role: users.role,
          })
          .from(profiles)
          .innerJoin(users, eq(profiles.userId, users.id))
          .where(
            and(
              isNull(users.deletedAt),
              or(
                ilike(profiles.username, pattern),
                ilike(profiles.displayName, pattern),
                ilike(profiles.bio, pattern)
              )
            )
          )
          .orderBy(desc(profiles.followersCount))
          .limit(limit)
      : Promise.resolve([]),
    params.type === 'all' || params.type === 'hashtags'
      ? db
          .select()
          .from(hashtags)
          .where(ilike(hashtags.tag, `%${q.replace(/^#/, '').toLowerCase()}%`))
          .orderBy(desc(hashtags.usageCount))
          .limit(limit)
      : Promise.resolve([]),
  ]);

  const filteredPosts = foundPosts.filter((r) => !excluded.includes(r.authorUser.id));
  const hydratedPosts = await hydratePosts(filteredPosts, params.viewerUserId);

  return {
    posts: hydratedPosts,
    users: foundUsers.filter((u) => !excluded.includes(u.userId)),
    hashtags: foundTags,
  };
}

export async function getTrendingHashtags(limit = 8) {
  return db
    .select({
      id: hashtags.id,
      tag: hashtags.tag,
      usageCount: hashtags.usageCount,
      lastUsedAt: hashtags.lastUsedAt,
    })
    .from(hashtags)
    .where(gt(hashtags.usageCount, 0))
    .orderBy(desc(hashtags.usageCount), desc(hashtags.lastUsedAt))
    .limit(limit);
}