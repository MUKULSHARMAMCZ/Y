import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../../src/lib/api-helpers.ts';
import { getAuthenticatedSession } from '../../../../src/services/auth.service.ts';
import {
  deletePost,
  editPost,
  getPostThread,
} from '../../../../src/services/post.service.ts';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EditSchema = z.object({
  content: z.string().min(1).max(1000),
  publishDraft: z.boolean().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) return jsonError('Invalid post identifier.', 400);

  const auth = await getAuthenticatedSession(req);
  const thread = await getPostThread(id, auth?.userId ?? null);
  if (!thread) return jsonError('Post not found.', 404);

  return NextResponse.json({ ok: true, ...thread });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) return jsonError('Invalid post identifier.', 400);

  const bodyRes = await parseJsonBody<unknown>(req, 16 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = EditSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid edit payload.', 400);
  }

  const res = await editPost({
    postId: id,
    actorId: authRes.auth.userId,
    content: parsed.data.content,
    publishDraft: parsed.data.publishDraft,
  });

  if (!res.ok) {
    return jsonError(
      res.error || 'Unable to edit post.',
      res.error?.includes('permission') ? 403 : 400
    );
  }

  return NextResponse.json({ ok: true, post: res.post });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) return jsonError('Invalid post identifier.', 400);

  const res = await deletePost({
    postId: id,
    actorId: authRes.auth.userId,
    actorRole: authRes.auth.role,
  });

  if (!res.ok) {
    return jsonError(
      res.error || 'Unable to delete post.',
      res.error?.includes('permission') ? 403 : 404
    );
  }

  return NextResponse.json({ ok: true });
}
