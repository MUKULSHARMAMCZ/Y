'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, RefreshCw, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { DURATION, EASE_OUT, SPRING_SNAPPY } from '../src/lib/motion-tokens';
import { AppShell, type TrendingTag } from '../src/components/AppShell';
import { useApp } from '../src/components/AppProvider';
import { PostCard } from '../src/components/PostCard';
import { PostComposer } from '../src/components/PostComposer';
import { ReportModal } from '../src/components/ReportModal';
import { apiFetch } from '../src/lib/client-api';
import { getCached, invalidateCache, setCached } from '../src/lib/client-cache';
import type { HydratedPost } from '../src/services/post.service';

type FeedTab = 'latest' | 'following' | 'trending' | 'drafts';

interface FeedCachePayload {
  items: HydratedPost[];
  nextCursor: string | null;
  trendingHashtags: TrendingTag[];
}

function feedCacheKey(tab: FeedTab, hashtag: string | null): string {
  return `feed:${tab}:${hashtag ?? ''}`;
}

export default function HomePage() {
  const { user } = useApp();
  const [tab, setTab] = useState<FeedTab>('latest');
  const [activeHashtag, setActiveHashtag] = useState<string | null>(null);

  const initialCache = getCached<FeedCachePayload>(feedCacheKey('latest', null));
  const [posts, setPosts] = useState<HydratedPost[]>(initialCache?.items ?? []);
  const [trendingTags, setTrendingTags] = useState<TrendingTag[]>(
    initialCache?.trendingHashtags ?? []
  );
  const [nextCursor, setNextCursor] = useState<string | null>(
    initialCache?.nextCursor ?? null
  );
  const [loading, setLoading] = useState(!initialCache);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quotedPost, setQuotedPost] = useState<HydratedPost | null>(null);
  const [reportingPost, setReportingPost] = useState<HydratedPost | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [animatedTabs, setAnimatedTabs] = useState<Set<FeedTab>>(new Set());
  const [newPostIds, setNewPostIds] = useState<Set<string>>(new Set());

  const loadFeed = useCallback(
    async (opts?: { cursor?: string | null; append?: boolean; silent?: boolean }) => {
      if (!opts?.append) {
        abortRef.current?.abort();
        abortRef.current = new AbortController();
      }
      const signal = opts?.append ? undefined : abortRef.current?.signal;

      const cacheKey = feedCacheKey(tab, activeHashtag);
      const cached = !opts?.append && !opts?.silent ? getCached<FeedCachePayload>(cacheKey) : null;

      if (opts?.append) {
        setLoadingMore(true);
      } else if (cached) {
        setPosts(cached.items);
        setNextCursor(cached.nextCursor);
        if (cached.trendingHashtags.length > 0) {
          setTrendingTags(cached.trendingHashtags);
        }
        setLoading(false);
        setRefreshing(true);
      } else if (opts?.silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      const params = new URLSearchParams({ tab, limit: '15' });
      if (opts?.cursor) params.set('cursor', opts.cursor);
      if (activeHashtag) params.set('hashtag', activeHashtag);

      const res = await apiFetch<{
        ok: boolean;
        items: HydratedPost[];
        nextCursor: string | null;
        trendingHashtags: TrendingTag[];
      }>(`/api/posts?${params.toString()}`, { signal });

      if (signal?.aborted) return;

      setLoading(false);
      setLoadingMore(false);
      setRefreshing(false);

      if (!res.ok) {
        if (!cached) {
          setError(res.data.error || 'Could not load feed.');
        }
        return;
      }

      const freshTags = res.data.trendingHashtags ?? [];
      const freshItems = res.data.items ?? [];
      const freshCursor = res.data.nextCursor ?? null;

      setTrendingTags(freshTags);
      setNextCursor(freshCursor);
      if (opts?.append) {
        setPosts((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const merged = [...prev];
          for (const item of freshItems) {
            if (!existingIds.has(item.id)) merged.push(item);
          }
          setCached<FeedCachePayload>(cacheKey, {
            items: merged,
            nextCursor: freshCursor,
            trendingHashtags: freshTags,
          });
          return merged;
        });
      } else {
        setPosts(freshItems);
        setCached<FeedCachePayload>(cacheKey, {
          items: freshItems,
          nextCursor: freshCursor,
          trendingHashtags: freshTags,
        });
      }
    },
    [tab, activeHashtag]
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadFeed();
    });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [loadFeed]);

  useEffect(() => {
    if (!loading && posts.length > 0 && !animatedTabs.has(tab)) {
      void Promise.resolve().then(() => {
        setAnimatedTabs((prev) => {
          if (prev.has(tab)) return prev;
          return new Set(prev).add(tab);
        });
      });
    }
  }, [loading, posts.length, tab, animatedTabs]);

  const handlePublishDraft = async (draft: HydratedPost) => {
    const res = await apiFetch<{ ok: boolean }>(`/api/posts/${draft.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ content: draft.content, publishDraft: true }),
    });
    if (res.ok) {
      invalidateCache('feed:');
      setTab('latest');
      void loadFeed({ silent: true });
    }
  };

  return (
    <AppShell
      trendingHashtags={trendingTags}
      onSelectHashtag={(tag) => {
        setActiveHashtag(tag);
        setTab('latest');
      }}
    >
      {/* Editorial Header & Transparent Feed Tabs */}
      <div className="sticky top-[52px] lg:top-0 z-20 bg-[#FAF9F6]/95 dark:bg-[#0D0E10]/95 backdrop-blur-md border-b border-[#E6E3DC] dark:border-[#24262B]">
        <div className="px-4 sm:px-6 pt-5 pb-3 flex items-baseline justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-[26px] font-semibold tracking-tight text-[#141413] dark:text-[#F2F1ED]">
              Public Square
            </h1>
            <p className="text-xs text-[#6B6A65] dark:text-[#969691] mt-0.5">
              Chronological open discourse · No algorithmic ranking · Human moderation
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadFeed({ silent: true })}
            aria-label="Refresh feed"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#575652] dark:text-[#A1A19D] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] transition-colors shrink-0"
          >
            <motion.span
              animate={refreshing ? { rotate: 360 } : { rotate: 0 }}
              transition={
                refreshing
                  ? { duration: 0.6, ease: 'linear', repeat: Infinity }
                  : { duration: 0 }
              }
              className="inline-flex"
            >
              <RefreshCw className="w-4 h-4" />
            </motion.span>
          </button>
        </div>

        {/* Interactive Feed Filter Tabs */}
        <div
          role="tablist"
          aria-label="Feed ordering"
          className="px-4 sm:px-6 flex items-center gap-5 overflow-x-auto"
        >
          {(
            [
              { id: 'latest', label: 'Latest', authOnly: false },
              { id: 'following', label: 'Following', authOnly: true },
              { id: 'trending', label: 'Active Debates', authOnly: false },
              { id: 'drafts', label: 'Drafts', authOnly: true },
            ] as const
          )
            .filter((t) => !t.authOnly || Boolean(user))
            .map((t) => {
              const active = tab === t.id && !activeHashtag;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveHashtag(null);
                    setTab(t.id);
                  }}
                  className={`relative py-3 text-sm whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'font-semibold text-[#141413] dark:text-white'
                      : 'text-[#6B6A65] dark:text-[#969691] hover:text-[#141413] dark:hover:text-white'
                  }`}
                >
                  {t.label}
                  {active && (
                    <motion.span
                      layoutId="feed-tab-underline"
                      transition={SPRING_SNAPPY}
                      className="absolute bottom-0 inset-x-0 h-[2px] bg-[#141413] dark:bg-[#F2F1ED]"
                    />
                  )}
                </button>
              );
            })}
        </div>

        {activeHashtag && (
          <div className="px-4 sm:px-6 py-2.5 bg-[#EFECE6]/70 dark:bg-[#17191E] border-t border-[#E6E3DC] dark:border-[#24262B] flex items-center justify-between gap-2 text-xs">
            <span>
              Filtering topic <strong className="font-semibold">#{activeHashtag}</strong>
            </span>
            <button
              type="button"
              onClick={() => setActiveHashtag(null)}
              className="inline-flex items-center gap-1 text-[#1E40AF] dark:text-[#60A5FA] font-medium hover:underline"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>

      {/* Composer */}
      {tab !== 'drafts' && (
        <PostComposer
          quotedPost={quotedPost}
          onClearQuote={() => setQuotedPost(null)}
          onPublished={(newPost) => {
            invalidateCache('feed:');
            setNewPostIds((prev) => new Set(prev).add(newPost.id));
            setPosts((prev) => [newPost, ...prev]);
          }}
        />
      )}

      {/* Feed Content */}
      {loading ? (
        <div
          aria-label="Loading posts"
          className="divide-y divide-[#E6E3DC] dark:divide-[#24262B]"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="px-4 sm:px-6 py-5 flex gap-3.5 animate-pulse">
              <div className="w-10 h-10 rounded-full bg-[#ECEAE4] dark:bg-[#1E2026] shrink-0" />
              <div className="flex-1 space-y-2.5">
                <div className="h-3.5 w-40 rounded bg-[#ECEAE4] dark:bg-[#1E2026]" />
                <div className="h-3.5 w-full rounded bg-[#ECEAE4] dark:bg-[#1E2026]" />
                <div className="h-3.5 w-4/5 rounded bg-[#ECEAE4] dark:bg-[#1E2026]" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="m-6 p-5 rounded-lg border border-[#F59E0B]/40 bg-white dark:bg-[#15171A] text-sm space-y-3"
        >
          <p className="font-semibold text-[#9A3412] dark:text-[#F87171]">
            Unable to load posts
          </p>
          <p className="text-[#575652] dark:text-[#A1A19D]">{error}</p>
          <button
            type="button"
            onClick={() => loadFeed()}
            className="px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
          >
            Try again
          </button>
        </div>
      ) : posts.length === 0 ? (
        <div className="py-16 px-6 text-center space-y-3">
          <p className="font-display text-lg font-semibold text-[#141413] dark:text-[#F2F1ED]">
            {tab === 'following'
              ? 'Your Following timeline is quiet'
              : tab === 'drafts'
                ? 'No saved drafts yet'
                : 'No posts match this view yet'}
          </p>
          <p className="text-sm text-[#6B6A65] dark:text-[#969691] max-w-md mx-auto">
            {tab === 'following'
              ? 'Follow voices from the Latest stream or Search to build your chronological feed.'
              : 'Be the first to open a discussion or explore active topics.'}
          </p>
          {tab === 'following' && (
            <button
              type="button"
              onClick={() => setTab('latest')}
              className="px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
            >
              Browse Latest
            </button>
          )}
        </div>
      ) : (
        <motion.div
          key={tab}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: DURATION.fast, ease: EASE_OUT }}
        >
          <AnimatePresence initial={false}>
            {posts.map((post, index) => {
              const isNewPost = newPostIds.has(post.id);
              const shouldStagger = !animatedTabs.has(tab);
              return (
                <motion.div
                  key={post.id}
                  layout
                  initial={
                    isNewPost
                      ? { opacity: 0, y: -8 }
                      : shouldStagger
                        ? { opacity: 0, y: 8 }
                        : false
                  }
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: DURATION.base,
                    ease: EASE_OUT,
                    delay: !isNewPost && shouldStagger && index < 8 ? index * 0.035 : 0,
                  }}
                >
                  {tab === 'drafts' && (
                <div className="px-4 sm:px-6 pt-3 flex items-center justify-between text-xs text-[#6B6A65] dark:text-[#969691]">
                  <span>Saved Draft</span>
                  <button
                    type="button"
                    onClick={() => handlePublishDraft(post)}
                    className="text-[#1E40AF] dark:text-[#60A5FA] font-semibold hover:underline"
                  >
                    Publish now
                  </button>
                </div>
              )}
              <PostCard
                post={post}
                onSelectHashtag={(tag) => {
                  setActiveHashtag(tag);
                  setTab('latest');
                }}
                onQuote={(p) => {
                  setQuotedPost(p);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onReport={(p) => setReportingPost(p)}
                onUpdated={(updated) => {
                  invalidateCache('feed:');
                  setPosts((prev) =>
                    prev.map((item) => (item.id === updated.id ? updated : item))
                  );
                }}
                onDeleted={(deletedId) => {
                  invalidateCache('feed:');
                  setPosts((prev) => prev.filter((item) => item.id !== deletedId));
                }}
              />
                </motion.div>
              );
            })}
          </AnimatePresence>

          {nextCursor && (
            <div className="py-6 flex justify-center">
              <button
                type="button"
                onClick={() => loadFeed({ cursor: nextCursor, append: true })}
                disabled={loadingMore}
                className="px-5 py-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] text-xs font-semibold transition-colors inline-flex items-center gap-2"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{loadingMore ? 'Loading...' : 'Load earlier posts'}</span>
              </button>
            </div>
          )}

          {!nextCursor && (
            <div className="py-8 text-center text-xs text-[#787771] dark:text-[#8A8983]">
              You have reached the end of this chronological stream.{' '}
              <Link href="/policy" className="underline underline-offset-4">
                Read our open-expression charter
              </Link>
              .
            </div>
          )}
        </motion.div>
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
