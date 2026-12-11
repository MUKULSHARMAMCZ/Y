'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Hash, Loader2, Search as SearchIcon } from 'lucide-react';
import { AppShell, type TrendingTag } from '../../src/components/AppShell';
import { PostCard } from '../../src/components/PostCard';
import { apiFetch } from '../../src/lib/client-api';
import { getCached, setCached } from '../../src/lib/client-cache';
import type { HydratedPost } from '../../src/services/post.service';

interface SearchUser {
  userId: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  followersCount: number;
  role: string;
}

interface SearchCachePayload {
  posts: HydratedPost[];
  users: SearchUser[];
  hashtags: TrendingTag[];
  trendingHashtags: TrendingTag[];
}

function SearchContent() {
  const sp = useSearchParams();
  const initialQ = sp.get('q') || '';

  const [query, setQuery] = useState(initialQ);
  const [filter, setFilter] = useState<'all' | 'posts' | 'users' | 'hashtags'>('all');
  const cachedInit = getCached<SearchCachePayload>(`search:${initialQ.trim()}:all`);
  const [posts, setPosts] = useState<HydratedPost[]>(cachedInit?.posts ?? []);
  const [users, setUsers] = useState<SearchUser[]>(cachedInit?.users ?? []);
  const [hashtags, setHashtags] = useState<TrendingTag[]>(cachedInit?.hashtags ?? []);
  const [trending, setTrending] = useState<TrendingTag[]>(cachedInit?.trendingHashtags ?? []);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(Boolean(initialQ.trim()));
  const abortRef = useRef<AbortController | null>(null);

  const runSearch = useCallback(
    async (q: string, type: 'all' | 'posts' | 'users' | 'hashtags') => {
      abortRef.current?.abort();
      abortRef.current = new AbortController();
      const signal = abortRef.current.signal;

      const cacheKey = `search:${q.trim()}:${type}`;
      const cached = getCached<SearchCachePayload>(cacheKey);
      if (cached) {
        setPosts(cached.posts);
        setUsers(cached.users);
        setHashtags(cached.hashtags);
        setTrending(cached.trendingHashtags);
        setSearched(Boolean(q.trim()));
      } else {
        setLoading(true);
      }

      const params = new URLSearchParams({ q: q.trim(), type });
      const res = await apiFetch<{
        ok: boolean;
        posts: HydratedPost[];
        users: SearchUser[];
        hashtags: TrendingTag[];
        trendingHashtags: TrendingTag[];
      }>(`/api/search?${params.toString()}`, { signal });
      if (signal.aborted) return;

      setLoading(false);
      setSearched(Boolean(q.trim()));
      if (res.ok) {
        const payload: SearchCachePayload = {
          posts: res.data.posts ?? [],
          users: res.data.users ?? [],
          hashtags: res.data.hashtags ?? [],
          trendingHashtags: res.data.trendingHashtags ?? [],
        };
        setPosts(payload.posts);
        setUsers(payload.users);
        setHashtags(payload.hashtags);
        setTrending(payload.trendingHashtags);
        setCached(cacheKey, payload);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setQuery(initialQ);
      void runSearch(initialQ, filter);
    });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [initialQ, filter, runSearch]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query, filter);
  };

  return (
    <AppShell
      trendingHashtags={trending}
      onSelectHashtag={(tag) => {
        const next = `#${tag}`;
        setQuery(next);
        runSearch(next, filter);
      }}
    >
      <div className="px-4 sm:px-6 pt-6 pb-4 border-b border-[#E6E3DC] dark:border-[#24262B] space-y-4">
        <h1 className="font-display text-2xl font-semibold text-[#141413] dark:text-[#F2F1ED]">
          Search Discourse
        </h1>

        <form onSubmit={handleSubmit} className="flex gap-2">
          <label htmlFor="main-search-input" className="sr-only">
            Search users, posts, and hashtags
          </label>
          <div className="relative flex-1">
            <SearchIcon className="w-4 h-4 text-[#787771] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="main-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={100}
              placeholder="Search posts and people"
              className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-white dark:bg-[#15171A] border border-[#D8D4CB] dark:border-[#2E3138] text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold whitespace-nowrap"
          >
            Search
          </button>
        </form>

        <div className="flex items-center gap-4 overflow-x-auto">
          {(['all', 'posts', 'users', 'hashtags'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilter(t)}
              className={`pb-2 text-xs font-medium capitalize border-b-2 transition-colors whitespace-nowrap ${
                filter === t
                  ? 'border-[#141413] dark:border-[#F2F1ED] text-[#141413] dark:text-white font-semibold'
                  : 'border-transparent text-[#6B6A65] dark:text-[#969691]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="py-14 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
        </div>
      ) : !searched ? (
        <div className="p-6 space-y-5">
          <h2 className="font-display text-lg font-semibold">Active Hashtags</h2>
          <div className="divide-y divide-[#ECEAE4] dark:divide-[#1F2126]">
            {trending.map((tag) => (
              <button
                key={tag.id}
                type="button"
                onClick={() => {
                  setQuery(`#${tag.tag}`);
                  runSearch(`#${tag.tag}`, 'posts');
                }}
                className="w-full py-3 flex items-center justify-between text-left hover:text-[#1E40AF] dark:hover:text-[#60A5FA]"
              >
                <span className="text-sm font-medium inline-flex items-center gap-2">
                  <Hash className="w-4 h-4 text-[#787771]" />
                  <span>{tag.tag}</span>
                </span>
                <span className="text-xs font-mono text-[#787771] tabular-nums">
                  {tag.usageCount} posts
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : posts.length === 0 && users.length === 0 && hashtags.length === 0 ? (
        <div className="py-14 px-6 text-center text-sm text-[#6B6A65]">
          No results found for &ldquo;{query}&rdquo;.
        </div>
      ) : (
        <div className="divide-y divide-[#E6E3DC] dark:divide-[#24262B]">
          {users.length > 0 && (
            <section className="p-4 sm:p-6 space-y-3">
              <h2 className="font-display text-base font-semibold">People</h2>
              <div className="divide-y divide-[#ECEAE4] dark:divide-[#1F2126]">
                {users.map((u) => (
                  <Link
                    key={u.userId}
                    href={`/u/${u.username}`}
                    className="py-3 flex items-start justify-between gap-3 group"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold group-hover:underline">
                        {u.displayName}{' '}
                        <span className="font-normal text-xs text-[#6B6A65]">
                          @{u.username}
                        </span>
                      </p>
                      {u.bio && (
                        <p className="text-xs text-[#575652] dark:text-[#A1A19D] mt-0.5 line-clamp-2">
                          {u.bio}
                        </p>
                      )}
                    </div>
                    <span className="text-xs font-mono text-[#787771] tabular-nums shrink-0">
                      {u.followersCount} followers
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {hashtags.length > 0 && (
            <section className="p-4 sm:p-6 space-y-2">
              <h2 className="font-display text-base font-semibold">Topics</h2>
              <div className="flex flex-wrap gap-3">
                {hashtags.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      setQuery(`#${h.tag}`);
                      runSearch(`#${h.tag}`, 'posts');
                    }}
                    className="text-sm font-medium text-[#1E40AF] dark:text-[#60A5FA] hover:underline"
                  >
                    #{h.tag} ({h.usageCount})
                  </button>
                ))}
              </div>
            </section>
          )}

          {posts.length > 0 && (
            <section>
              <div className="px-4 sm:px-6 py-3 text-xs font-semibold text-[#6B6A65]">
                Matching Posts ({posts.length})
              </div>
              {posts.map((p) => (
                <PostCard key={p.id} post={p} />
              ))}
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      }
    >
      <SearchContent />
    </Suspense>
  );
}
