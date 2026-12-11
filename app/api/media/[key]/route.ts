import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '../../../../src/db/index.ts';
import { postMedia, posts } from '../../../../src/db/schema.ts';
import { jsonError } from '../../../../src/lib/api-helpers.ts';
import { readPlainFile } from '../../../../src/lib/safety/private-storage.ts';
import { getAuthenticatedSession } from '../../../../src/services/auth.service.ts';

const STORAGE_KEY_PATTERN = /^[a-f0-9-]{36}\.(jpg|png|gif|webp|mp4|webm)$/;

// Serves only media that passed safety screening. Held or blocked media is never
// served here; moderators review it through the safety case endpoint instead.
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ key: string }> }
) {
  const { key } = await context.params;
  if (!STORAGE_KEY_PATTERN.test(key)) return jsonError('Not found.', 404);

  const [row] = await db
    .select({ media: postMedia, postStatus: posts.moderationStatus, postDeletedAt: posts.deletedAt })
    .from(postMedia)
    .leftJoin(posts, eq(postMedia.postId, posts.id))
    .where(and(eq(postMedia.storageKey, key), eq(postMedia.scanStatus, 'CLEARED')))
    .limit(1);
  if (!row) return jsonError('Not found.', 404);

  if (row.media.postId) {
    if (row.postDeletedAt || row.postStatus === 'REMOVED') return jsonError('Not found.', 404);
  } else {
    // Unattached uploads are only visible to their uploader (composer preview).
    const auth = await getAuthenticatedSession(req);
    if (auth?.userId !== row.media.uploaderId) return jsonError('Not found.', 404);
  }

  let data: Buffer;
  try {
    data = await readPlainFile('media', row.media.storageKey);
  } catch {
    return jsonError('Not found.', 404);
  }

  return new NextResponse(new Uint8Array(data), {
    headers: {
      'Content-Type': row.media.mimeType,
      'Content-Length': String(data.length),
      'Content-Disposition': 'inline',
      // Short private cache so a later removal takes effect quickly.
      'Cache-Control': 'private, max-age=300',
    },
  });
}
