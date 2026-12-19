import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  enforceRateLimit,
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../src/lib/security/rate-limit.ts';
import { getAuthenticatedSession } from '../../../src/services/auth.service.ts';
import {
  createPost,
  getFeedPosts,
  getTrendingHashtags,
} from '../../../src/services/post.service.ts';
import { ensureSeedData } from '../../../src/services/seed.service.ts';

const CreatePostSchema = z.object({
  content: z.string().max(1000).default(''),
  replyToPostId: z.string().uuid().nullable().optional(),
  quotePostId: z.string().uuid().nullable().optional(),
  mediaIds: z.array(z.string().uuid()).max(4).optional(),
  isDraft: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  await ensureSeedData();
  const auth = await getAuthenticatedSession(req);
  const sp = req.nextUrl.searchParams;

  const rawTab = sp.get('tab') || 'latest';
  const tab = (
    ['latest', 'following', 'trending', 'bookmarks', 'drafts'].includes(rawTab)
      ? rawTab
      : 'latest'
  ) as 'latest' | 'following' | 'trending' | 'bookmarks' | 'drafts';

  if (
    (tab === 'following' || tab === 'bookmarks' || tab === 'drafts') &&
    !auth
  ) {
    return jsonError('Sign in to view this feed.', 401);
  }

  const limit = Number(sp.get('limit') || '15');
  const cursor = sp.get('cursor');
  const hashtag = sp.get('hashtag');
  const authorUsername = sp.get('author');
  const rawProfileTab = sp.get('profileTab') || 'posts';
  const profileTab = (
    ['posts', 'replies', 'likes', 'reposts'].includes(rawProfileTab)
      ? rawProfileTab
      : 'posts'
  ) as 'posts' | 'replies' | 'likes' | 'reposts';

  try {
    const [feed, trendingHashtags] = await Promise.all([
      getFeedPosts({
        tab,
        viewerUserId: auth?.userId ?? null,
        cursor,
        limit: Number.isFinite(limit) ? limit : 15,
        hashtag,
        authorUsername,
        profileTab,
      }),
      getTrendingHashtags(8),
    ]);

    return NextResponse.json({
      ok: true,
      items: feed.items,
      nextCursor: feed.nextCursor,
      trendingHashtags,
    });
  } catch (error) {
    console.error('Feed error:', error);
    return jsonError('Failed to load feed.', 500);
  }
}

export async function POST(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const limited = await enforceRateLimit(
    req,
    'post_create',
    RATE_LIMIT_POLICIES.POST_CREATE,
    authRes.auth.userId
  );
  if (limited) return limited;

  const bodyRes = await parseJsonBody<unknown>(req, 32 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = CreatePostSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid post data.', 400);
  }

  const res = await createPost({
    authorId: authRes.auth.userId,
    authorStatus: authRes.auth.accountStatus,
    suspendedUntil: authRes.auth.suspendedUntil,
    ...parsed.data,
  });

  if (!res.ok) {
    return jsonError(res.error || 'Unable to publish post.', 400);
  }

  return NextResponse.json({ ok: true, post: res.post, id: res.rawId }, { status: 201 });
}
