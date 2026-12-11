'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bookmark, Loader2 } from 'lucide-react';
import { AppShell } from '../../src/components/AppShell';
import { useApp } from '../../src/components/AppProvider';
import { PostCard } from '../../src/components/PostCard';
import { apiFetch } from '../../src/lib/client-api';
import type { HydratedPost } from '../../src/services/post.service';

export default function BookmarksPage() {
  const { user } = useApp();
  const [posts, setPosts] = useState<HydratedPost[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      queueMicrotask(() => {
        if (!cancelled) setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }
    apiFetch<{ ok: boolean; items: HydratedPost[] }>('/api/posts?tab=bookmarks&limit=50').then(
      (res) => {
        if (cancelled) return;
        setLoading(false);
        if (res.ok) setPosts(res.data.items ?? []);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [user]);

  return (
    <AppShell>
      <div className="px-4 sm:px-6 py-5 border-b border-[#E6E3DC] dark:border-[#24262B]">
        <h1 className="font-display text-2xl font-semibold">Bookmarks</h1>
        <p className="text-xs text-[#6B6A65] dark:text-[#969691] mt-0.5">
          Private reading list saved to your account
        </p>
      </div>

      {!user ? (
        <div className="p-8 text-center space-y-3">
          <p className="text-sm text-[#6B6A65]">Sign in to view your saved bookmarks.</p>
          <Link
            href="/auth"
            className="inline-block px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
          >
            Sign in
          </Link>
        </div>
      ) : loading ? (
        <div className="py-14 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
        </div>
      ) : posts.length === 0 ? (
        <div className="py-16 px-6 text-center space-y-2">
          <Bookmark className="w-6 h-6 mx-auto text-[#8A8983]" />
          <p className="text-sm text-[#6B6A65]">No bookmarked posts yet.</p>
        </div>
      ) : (
        posts.map((p) => (
          <PostCard
            key={p.id}
            post={p}
            onUpdated={(updated) => {
              if (!updated.viewerState.bookmarked) {
                setPosts((prev) => prev.filter((item) => item.id !== updated.id));
              }
            }}
          />
        ))
      )}
    </AppShell>
  );
}
