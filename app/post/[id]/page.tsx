'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { AppShell } from '../../../src/components/AppShell';
import { PostCard } from '../../../src/components/PostCard';
import { PostComposer } from '../../../src/components/PostComposer';
import { ReportModal } from '../../../src/components/ReportModal';
import { apiFetch } from '../../../src/lib/client-api';
import type { HydratedPost } from '../../../src/services/post.service';

export default function PostThreadPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const postId = params?.id;

  const [post, setPost] = useState<HydratedPost | null>(null);
  const [replies, setReplies] = useState<HydratedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reportingPost, setReportingPost] = useState<HydratedPost | null>(null);

  const loadThread = useCallback(async () => {
    if (!postId) return;
    setLoading(true);
    setError(null);
    const res = await apiFetch<{
      ok: boolean;
      post: HydratedPost;
      replies: HydratedPost[];
    }>(`/api/posts/${postId}`);
    setLoading(false);
    if (!res.ok || !res.data.post) {
      setError(res.data.error || 'Post not found or was deleted.');
      return;
    }
    setPost(res.data.post);
    setReplies(res.data.replies ?? []);
  }, [postId]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadThread();
    });
    return () => {
      cancelled = true;
    };
  }, [loadThread]);

  return (
    <AppShell>
      <div className="sticky top-[52px] lg:top-0 z-20 px-4 sm:px-6 h-14 bg-[#FAF9F6]/95 dark:bg-[#0D0E10]/95 backdrop-blur-md border-b border-[#E6E3DC] dark:border-[#24262B] flex items-center gap-3">
        <Link
          href="/"
          aria-label="Back to feed"
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22]"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <h1 className="font-display text-lg font-semibold">Discussion Thread</h1>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
        </div>
      ) : error || !post ? (
        <div className="p-8 text-center space-y-3">
          <p className="font-display text-lg font-semibold">Thread unavailable</p>
          <p className="text-sm text-[#6B6A65]">{error}</p>
          <Link
            href="/"
            className="inline-block px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
          >
            Return home
          </Link>
        </div>
      ) : (
        <div>
          <PostCard
            post={post}
            showFullTimestamp
            onReport={(p) => setReportingPost(p)}
            onUpdated={(u) => setPost(u)}
            onDeleted={() => router.push('/')}
          />

          <PostComposer
            replyToPostId={post.id}
            placeholder={`Reply to @${post.author.username}...`}
            onPublished={(reply) => {
              setReplies((prev) => [...prev, reply]);
              setPost((prev) =>
                prev ? { ...prev, repliesCount: prev.repliesCount + 1 } : prev
              );
            }}
          />

          <div className="px-4 sm:px-6 py-3 border-b border-[#E6E3DC] dark:border-[#24262B] text-xs font-medium text-[#6B6A65] dark:text-[#969691]">
            {replies.length} {replies.length === 1 ? 'Reply' : 'Replies'} · Chronological order
          </div>

          {replies.length === 0 ? (
            <p className="py-12 px-6 text-center text-sm text-[#6B6A65] dark:text-[#969691]">
              No replies yet. Add a reasoned response above.
            </p>
          ) : (
            replies.map((reply) => (
              <PostCard
                key={reply.id}
                post={reply}
                onReport={(p) => setReportingPost(p)}
                onUpdated={(u) =>
                  setReplies((prev) =>
                    prev.map((item) => (item.id === u.id ? u : item))
                  )
                }
                onDeleted={(deletedId) => {
                  setReplies((prev) => prev.filter((item) => item.id !== deletedId));
                  setPost((prev) =>
                    prev
                      ? { ...prev, repliesCount: Math.max(0, prev.repliesCount - 1) }
                      : prev
                  );
                }}
              />
            ))
          )}
        </div>
      )}

      {reportingPost && (
        <ReportModal
          targetType="POST"
          targetPostId={reportingPost.id}
          targetLabel={`@${reportingPost.author.username}'s post`}
          onClose={() => setReportingPost(null)}
        />
      )}
    </AppShell>
  );
}
