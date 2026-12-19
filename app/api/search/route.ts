import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit, jsonError } from '../../../src/lib/api-helpers.ts';
import { RATE_LIMIT_POLICIES } from '../../../src/lib/security/rate-limit.ts';
import { getAuthenticatedSession } from '../../../src/services/auth.service.ts';
import {
  getTrendingHashtags,
  searchPlatform,
} from '../../../src/services/post.service.ts';
import { ensureSeedData } from '../../../src/services/seed.service.ts';

export async function GET(req: NextRequest) {
  await ensureSeedData();
  const limited = await enforceRateLimit(req, 'search', RATE_LIMIT_POLICIES.SEARCH);
  if (limited) return limited;

  const q = req.nextUrl.searchParams.get('q')?.trim() || '';
  const rawType = req.nextUrl.searchParams.get('type') || 'all';
  const type = (
    ['all', 'posts', 'users', 'hashtags'].includes(rawType) ? rawType : 'all'
  ) as 'all' | 'posts' | 'users' | 'hashtags';

  if (q.length > 100) {
    return jsonError('Search query cannot exceed 100 characters.', 400);
  }

  const auth = await getAuthenticatedSession(req);
  const [results, trendingHashtags] = await Promise.all([
    q
      ? searchPlatform({
          query: q,
          type,
          viewerUserId: auth?.userId ?? null,
        })
      : Promise.resolve({ posts: [], users: [], hashtags: [] }),
    getTrendingHashtags(10),
  ]);

  return NextResponse.json({
    ok: true,
    query: q,
    ...results,
    trendingHashtags,
  });
}
