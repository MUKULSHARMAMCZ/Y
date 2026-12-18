'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Edit3,
  ExternalLink,
  Flag,
  Heart,
  Link2,
  MessageSquare,
  MoreHorizontal,
  Quote,
  Repeat2,
  Trash2,
} from 'lucide-react';
import type { HydratedPost } from '../services/post.service';
import { apiFetch, formatRelativeTime } from '../lib/client-api';
import { useApp } from './AppProvider';
import {
  EASE_OUT,
  DURATION,
  SPRING_SNAPPY,
} from '../lib/motion-tokens';

interface PostCardProps {
  post: HydratedPost;
  onUpdated?: (updated: HydratedPost) => void;
  onDeleted?: (postId: string) => void;
  onQuote?: (post: HydratedPost) => void;
  onReport?: (post: HydratedPost) => void;
  onSelectHashtag?: (tag: string) => void;
  showFullTimestamp?: boolean;
}

function renderRichText(
  text: string,
  onSelectHashtag?: (tag: string) => void
): React.ReactNode {
  const parts = text.split(/(#[a-zA-Z0-9_]{2,40}|@[a-zA-Z0-9_]{3,30}|https?:\/\/[^\s]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('#') && part.length > 2) {
      const cleanTag = part.slice(1).toLowerCase();
      if (onSelectHashtag) {
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onSelectHashtag(cleanTag)}
            className="text-[#1E40AF] dark:text-[#60A5FA] hover:underline font-medium"
          >
            {part}
          </button>
        );
      }
      return (
        <Link
          key={idx}
          href={`/search?q=${encodeURIComponent(part)}`}
          className="text-[#1E40AF] dark:text-[#60A5FA] hover:underline font-medium"
        >
          {part}
        </Link>
      );
    }
    if (part.startsWith('@') && part.length > 3) {
      const uname = part.slice(1).toLowerCase();
      return (
        <Link
          key={idx}
          href={`/u/${uname}`}
          className="text-[#1E40AF] dark:text-[#60A5FA] hover:underline font-medium"
        >
          {part}
        </Link>
      );
    }
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="text-[#1E40AF] dark:text-[#60A5FA] underline underline-offset-2 break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function BurstDots() {
  const dots = Array.from({ length: 6 }, (_, i) => i);
  return (
    <>
      {dots.map((_, i) => {
        const angle = (i / 6) * Math.PI * 2;
        const distance = 12;
        const x = Math.cos(angle) * distance;
        const y = Math.sin(angle) * distance;
        return (
          <motion.span
            key={i}
            className="w-[3px] h-[3px] rounded-full bg-[#C2410C] dark:bg-[#F97316] pointer-events-none"
            initial={{ scale: 0, opacity: 1 }}
            animate={{ x, y, scale: 1, opacity: 0 }}
            transition={{ duration: 0.45, ease: EASE_OUT }}
            style={{ left: '50%', top: '50%', marginLeft: -1.5, marginTop: -1.5 }}
          />
        );
      })}
    </>
  );
}

function CountDisplay({
  count,
}: {
  count: number;
}) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={count}
        initial={{ y: 8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: -8, opacity: 0 }}
        transition={{ duration: DURATION.fast, ease: EASE_OUT }}
        className="inline-grid tabular-nums text-xs"
        style={{ overflow: 'hidden', minWidth: '1ch' }}
      >
        {count}
      </motion.span>
    </AnimatePresence>
  );
}

export function PostCard({
  post,
  onUpdated,
  onDeleted,
  onQuote,
  onReport,
  onSelectHashtag,
  showFullTimestamp = false,
}: PostCardProps) {
  const { user } = useApp();
  const [localPost, setLocalPost] = useState<HydratedPost>(post);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(post.content);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [likeAnimKey, setLikeAnimKey] = useState(0);
  const [bookmarkAnimKey, setBookmarkAnimKey] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const initials = localPost.author.displayName
    .split(' ')
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    if (!moreOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (
        moreMenuRef.current &&
        !moreMenuRef.current.contains(e.target as Node)
      ) {
        setMoreOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreOpen]);

  const handleInteract = async (type: 'LIKE' | 'REPOST' | 'BOOKMARK') => {
    if (!user) {
      setActionError('Sign in to interact.');
      return;
    }
    if (busyAction) return;
    setBusyAction(type);
    setActionError(null);

    const res = await apiFetch<{
      ok: boolean;
      active: boolean;
      count: number;
    }>(`/api/posts/${localPost.id}/interact`, {
      method: 'POST',
      body: JSON.stringify({ type }),
    });

    setBusyAction(null);
    if (!res.ok) {
      setActionError(res.data.error || 'Action failed.');
      return;
    }

    const updated: HydratedPost = {
      ...localPost,
      likesCount: type === 'LIKE' ? res.data.count : localPost.likesCount,
      repostsCount: type === 'REPOST' ? res.data.count : localPost.repostsCount,
      bookmarksCount:
        type === 'BOOKMARK' ? res.data.count : localPost.bookmarksCount,
      viewerState: {
        ...localPost.viewerState,
        liked: type === 'LIKE' ? res.data.active : localPost.viewerState.liked,
        reposted:
          type === 'REPOST' ? res.data.active : localPost.viewerState.reposted,
        bookmarked:
          type === 'BOOKMARK'
            ? res.data.active
            : localPost.viewerState.bookmarked,
      },
    };
    if (type === 'LIKE' && res.data.active && !localPost.viewerState.liked) {
      setLikeAnimKey((k) => k + 1);
    }
    if (
      type === 'BOOKMARK' &&
      res.data.active &&
      !localPost.viewerState.bookmarked
    ) {
      setBookmarkAnimKey((k) => k + 1);
    }
    setLocalPost(updated);
    onUpdated?.(updated);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDraft.trim()) {
      setActionError('Post content cannot be empty.');
      return;
    }
    setBusyAction('EDIT');
    setActionError(null);

    const res = await apiFetch<{ ok: boolean; post: HydratedPost }>(
      `/api/posts/${localPost.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ content: editDraft }),
      }
    );

    setBusyAction(null);
    if (!res.ok || !res.data.post) {
      setActionError(res.data.error || 'Unable to update post.');
      return;
    }
    setLocalPost(res.data.post);
    onUpdated?.(res.data.post);
    setEditing(false);
  };

  const handleDelete = async () => {
    setBusyAction('DELETE');
    setActionError(null);
    const res = await apiFetch(`/api/posts/${localPost.id}`, {
      method: 'DELETE',
    });
    setBusyAction(null);
    if (!res.ok) {
      setActionError(res.data.error || 'Unable to delete post.');
      return;
    }
    onDeleted?.(localPost.id);
  };

  const handleShare = async () => {
    const url = `${window.location.origin}/post/${localPost.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <article
      data-testid="post-card"
      className="px-4 sm:px-6 py-5 border-b border-[#E6E3DC] dark:border-[#24262B] bg-transparent hover:bg-white/60 dark:hover:bg-[#14161A]/60 transition-colors"
    >
      <div className="flex items-start gap-3.5">
        <Link
          href={`/u/${localPost.author.username}`}
          className="w-10 h-10 rounded-full overflow-hidden shrink-0 bg-[#E6E3DC] dark:bg-[#23262D] flex items-center justify-center text-xs font-semibold text-[#3F3E3B] dark:text-[#D4D3CE]"
          aria-label={`View ${localPost.author.displayName}'s profile`}
        >
          {localPost.author.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={localPost.author.avatarUrl}
              alt={localPost.author.displayName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <span>{initials}</span>
          )}
        </Link>

        <div className="flex-1 min-w-0">
          {/* Clean unboxed editorial metadata row (Zero-Pill Discipline) */}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
            <Link
              href={`/u/${localPost.author.username}`}
              className="font-semibold text-[#141413] dark:text-[#F2F1ED] hover:underline truncate max-w-[180px] sm:max-w-none"
            >
              {localPost.author.displayName}
            </Link>
            <Link
              href={`/u/${localPost.author.username}`}
              className="text-xs text-[#6B6A65] dark:text-[#969691] truncate"
            >
              @{localPost.author.username}
            </Link>
            <span aria-hidden="true" className="text-xs text-[#A3A19B]">
              ·
            </span>
            <Link
              href={`/post/${localPost.id}`}
              className="text-xs text-[#6B6A65] dark:text-[#969691] hover:underline tabular-nums whitespace-nowrap"
              title={new Date(localPost.createdAt).toLocaleString()}
            >
              {showFullTimestamp
                ? new Date(localPost.createdAt).toLocaleString()
                : formatRelativeTime(localPost.createdAt)}
            </Link>
            {localPost.editedAt && (
              <>
                <span aria-hidden="true" className="text-xs text-[#A3A19B]">
                  ·
                </span>
                <span className="text-xs text-[#787771] dark:text-[#8E8E88]">
                  Edited
                </span>
              </>
            )}
            {localPost.author.role !== 'USER' && (
              <>
                <span aria-hidden="true" className="text-xs text-[#A3A19B]">
                  ·
                </span>
                <span className="text-xs font-medium text-[#1E40AF] dark:text-[#60A5FA]">
                  {localPost.author.role === 'ADMIN' ? 'Governance' : 'Moderator'}
                </span>
              </>
            )}
          </div>

          {/* Transparent Human Moderation Warning Label (if applied) */}
          {localPost.moderationStatus === 'WARNING_LABEL' && (
            <div className="mt-2.5 p-3 rounded-lg bg-[#FEF3C7]/60 dark:bg-[#451A03]/40 border border-[#F59E0B]/40 text-xs text-[#92400E] dark:text-[#FCD34D] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Human Moderation Notice: </span>
                <span>{localPost.moderationReason || 'Flagged for sensitive content under platform policy.'}</span>
              </div>
            </div>
          )}

          {/* Post Body or Inline Edit Form */}
          {editing ? (
            <form onSubmit={handleSaveEdit} className="mt-2.5 space-y-2.5">
              <label htmlFor={`edit-${localPost.id}`} className="sr-only">
                Edit post content
              </label>
              <textarea
                id={`edit-${localPost.id}`}
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                rows={4}
                maxLength={1000}
                className="w-full rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#14161A] p-3 text-sm text-[#141413] dark:text-[#F2F1ED] focus:outline-none focus:border-[#1E40AF]"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setEditDraft(localPost.content);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'EDIT'}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10]"
                >
                  {busyAction === 'EDIT' ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            </form>
          ) : (
            <p className="mt-2 text-[15px] leading-[1.65] text-[#1C1B19] dark:text-[#EAE9E4] whitespace-pre-wrap break-words">
              {renderRichText(localPost.content, onSelectHashtag)}
            </p>
          )}

          {/* Media Attachments */}
          {localPost.media.length > 0 && (
            <div
              className={`mt-3 grid gap-2 ${
                localPost.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
              }`}
            >
              {localPost.media.map((m) => (
                <div
                  key={m.id}
                  className="rounded-lg overflow-hidden border border-[#E6E3DC] dark:border-[#262930] bg-[#EFECE6] dark:bg-[#181A1F]"
                >
                  {m.mediaType === 'VIDEO' ? (
                    <video
                      src={m.url}
                      controls
                      preload="metadata"
                      className="w-full max-h-[420px] object-contain bg-black"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={m.url}
                      alt={m.altText || `Attachment by @${localPost.author.username}`}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[420px] object-cover"
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Quoted Post Reference */}
          {localPost.quotedPost && (
            <Link
              href={`/post/${localPost.quotedPost.id}`}
              className="mt-3 block p-3.5 rounded-lg border border-[#E6E3DC] dark:border-[#262930] bg-white dark:bg-[#14161A] hover:border-[#C9C5BC] dark:hover:border-[#3A3E48] transition-colors"
            >
              <div className="text-xs text-[#6B6A65] dark:text-[#969691] flex items-center gap-1.5">
                <span className="font-semibold text-[#141413] dark:text-[#F2F1ED]">
                  {localPost.quotedPost.authorDisplayName}
                </span>
                <span>@{localPost.quotedPost.authorUsername}</span>
                <span aria-hidden="true">·</span>
                <span>{formatRelativeTime(localPost.quotedPost.createdAt)}</span>
              </div>
              <p className="mt-1 text-sm text-[#2E2D2A] dark:text-[#D5D4CF] line-clamp-3">
                {localPost.quotedPost.content}
              </p>
            </Link>
          )}

          {/* Safe Link Preview */}
          {localPost.linkPreviewUrl && (
            <a
              href={localPost.linkPreviewUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="mt-3 flex items-center justify-between gap-3 p-3 rounded-lg border border-[#E6E3DC] dark:border-[#262930] bg-white dark:bg-[#14161A] hover:border-[#C9C5BC] dark:hover:border-[#3A3E48] transition-colors"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#141413] dark:text-[#F2F1ED] truncate">
                  {localPost.linkPreviewTitle || localPost.linkPreviewUrl}
                </p>
                {localPost.linkPreviewDescription && (
                  <p className="text-xs text-[#6B6A65] dark:text-[#969691] truncate mt-0.5">
                    {localPost.linkPreviewDescription}
                  </p>
                )}
              </div>
              <ExternalLink className="w-4 h-4 text-[#787771] shrink-0" />
            </a>
          )}

          {actionError && (
            <p role="alert" className="mt-2 text-xs text-[#9A3412] dark:text-[#F87171]">
              {actionError}
            </p>
          )}

          {/* Action Bar - Single row on mobile: primary left, secondary right */}
          <div className="mt-3 flex items-center justify-between gap-2 text-[#6B6A65] dark:text-[#969691]">
            <div className="flex items-center gap-0 sm:gap-2">
              <Link
                href={`/post/${localPost.id}`}
                aria-label={`Reply to ${localPost.author.username} (${localPost.repliesCount} replies)`}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors text-xs tabular-nums px-2 active:scale-[0.9]"
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <CountDisplay count={localPost.repliesCount} />
              </Link>

              <motion.button
                type="button"
                onClick={() => handleInteract('REPOST')}
                disabled={busyAction === 'REPOST'}
                aria-pressed={localPost.viewerState.reposted}
                aria-label={`Repost ${localPost.author.username}'s post (${localPost.repostsCount})`}
                className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg transition-colors text-xs tabular-nums px-2 ${
                  localPost.viewerState.reposted
                    ? 'text-[#15803D] dark:text-[#4ADE80] font-semibold'
                    : 'hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white'
                }`}
                whileTap={{ scale: 0.9 }}
              >
                <motion.span
                  animate={{ rotate: localPost.viewerState.reposted ? 180 : 0 }}
                  transition={SPRING_SNAPPY}
                >
                  <Repeat2 className="w-4 h-4 shrink-0" />
                </motion.span>
                <CountDisplay count={localPost.repostsCount} />
              </motion.button>

              <motion.button
                type="button"
                onClick={() => handleInteract('LIKE')}
                disabled={busyAction === 'LIKE'}
                aria-pressed={localPost.viewerState.liked}
                aria-label={`Like ${localPost.author.username}'s post (${localPost.likesCount})`}
                className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg transition-colors text-xs tabular-nums px-2 ${
                  localPost.viewerState.liked
                    ? 'text-[#9A3412] dark:text-[#FB7185] font-semibold'
                    : 'hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white'
                }`}
                whileTap={{ scale: 0.9 }}
              >
                <span className="relative inline-flex">
                  <motion.span
                    key={likeAnimKey}
                    initial={{ scale: 1 }}
                    animate={
                      likeAnimKey > 0 && localPost.viewerState.liked
                        ? { scale: [1, 1.25, 0.95, 1] }
                        : { scale: 1 }
                    }
                    transition={{
                      duration: 0.42,
                      ease: EASE_OUT,
                      times: [0, 0.3, 0.6, 1],
                    }}
                    style={{ display: 'inline-flex' }}
                  >
                    <Heart
                      className={`w-4 h-4 shrink-0 ${
                        localPost.viewerState.liked ? 'fill-current' : ''
                      }`}
                    />
                  </motion.span>
                  {likeAnimKey > 0 && localPost.viewerState.liked && (
                    <span
                      key={likeAnimKey}
                      className="absolute inset-0 pointer-events-none"
                    >
                      <BurstDots />
                    </span>
                  )}
                </span>
                <CountDisplay count={localPost.likesCount} />
              </motion.button>

              <motion.button
                type="button"
                onClick={() => handleInteract('BOOKMARK')}
                disabled={busyAction === 'BOOKMARK'}
                aria-pressed={localPost.viewerState.bookmarked}
                aria-label={`Bookmark post by ${localPost.author.username}`}
                className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg transition-colors text-xs ${
                  localPost.viewerState.bookmarked
                    ? 'text-[#1E40AF] dark:text-[#60A5FA] font-semibold'
                    : 'hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white'
                }`}
                whileTap={{ scale: 0.9 }}
              >
                <motion.span
                  key={bookmarkAnimKey}
                  initial={{ scale: 1 }}
                  animate={
                    bookmarkAnimKey > 0 && localPost.viewerState.bookmarked
                      ? { scale: [1, 1.18, 1] }
                      : { scale: 1 }
                  }
                  transition={{ duration: DURATION.base, ease: EASE_OUT }}
                  style={{ display: 'inline-flex' }}
                >
                  <Bookmark
                    className={`w-4 h-4 shrink-0 ${
                      localPost.viewerState.bookmarked ? 'fill-current' : ''
                    }`}
                  />
                </motion.span>
              </motion.button>

              {onQuote && user && (
                <motion.button
                  type="button"
                  onClick={() => onQuote(localPost)}
                  aria-label={`Quote ${localPost.author.username}'s post`}
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors text-xs whitespace-nowrap px-2"
                  whileTap={{ scale: 0.9 }}
                >
                  <Quote className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Quote</span>
                </motion.button>
              )}
            </div>

            <div className="flex items-center gap-0.5">
              <motion.button
                type="button"
                onClick={handleShare}
                aria-label="Copy link to post"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors"
                whileTap={{ scale: 0.9 }}
              >
                {copied ? (
                  <Check className="w-4 h-4 text-[#15803D]" />
                ) : (
                  <Link2 className="w-4 h-4" />
                )}
              </motion.button>

              <div className="hidden sm:flex items-center gap-0.5">
                {localPost.viewerState.isAuthor && (
                  <>
                    <motion.button
                      type="button"
                      onClick={() => setEditing((v) => !v)}
                      aria-label="Edit post"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors"
                      whileTap={{ scale: 0.9 }}
                    >
                      <Edit3 className="w-4 h-4" />
                    </motion.button>
                    <motion.button
                      type="button"
                      onClick={handleDelete}
                      disabled={busyAction === 'DELETE'}
                      aria-label="Delete post"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#FEE2E2] dark:hover:bg-[#3F1515] hover:text-[#9A3412] dark:hover:text-[#F87171] transition-colors"
                      whileTap={{ scale: 0.9 }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </motion.button>
                  </>
                )}

                {onReport && user && !localPost.viewerState.isAuthor && (
                  <motion.button
                    type="button"
                    onClick={() => onReport(localPost)}
                    aria-label={`Report post by ${localPost.author.username}`}
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#FEE2E2] dark:hover:bg-[#3F1515] hover:text-[#9A3412] dark:hover:text-[#F87171] transition-colors"
                    whileTap={{ scale: 0.9 }}
                  >
                    <Flag className="w-4 h-4" />
                  </motion.button>
                )}
              </div>

              {(localPost.viewerState.isAuthor ||
                (onReport && user && !localPost.viewerState.isAuthor)) && (
                <div ref={moreMenuRef} className="relative sm:hidden">
                  <motion.button
                    type="button"
                    onClick={() => setMoreOpen((v) => !v)}
                    aria-label="More actions"
                    aria-haspopup="menu"
                    aria-expanded={moreOpen}
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors"
                    whileTap={{ scale: 0.9 }}
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </motion.button>

                  <AnimatePresence>
                    {moreOpen && (
                      <motion.div
                        role="menu"
                        initial={{ opacity: 0, y: -4, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -4, scale: 0.98 }}
                        transition={{ duration: DURATION.fast, ease: EASE_OUT }}
                        className="absolute right-0 top-full z-20 min-w-[176px] rounded-xl border border-[#E6E3DC] dark:border-[#24262B] bg-[#FAF9F6] dark:bg-[#15171A] shadow-lg py-1"
                      >
                        {localPost.viewerState.isAuthor && (
                          <>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMoreOpen(false);
                                setEditing((v) => !v);
                              }}
                              className="w-full min-h-[44px] px-3 inline-flex items-center gap-2.5 text-sm text-[#141413] dark:text-[#F3F4F6] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] transition-colors text-left"
                            >
                              <Edit3 className="w-4 h-4 shrink-0" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMoreOpen(false);
                                handleDelete();
                              }}
                              disabled={busyAction === 'DELETE'}
                              className="w-full min-h-[44px] px-3 inline-flex items-center gap-2.5 text-sm text-[#9A3412] dark:text-[#F87171] hover:bg-[#FEE2E2] dark:hover:bg-[#3F1515] transition-colors text-left"
                            >
                              <Trash2 className="w-4 h-4 shrink-0" />
                              <span>Delete</span>
                            </button>
                          </>
                        )}

                        {onReport && user && !localPost.viewerState.isAuthor && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMoreOpen(false);
                              onReport(localPost);
                            }}
                            className="w-full min-h-[44px] px-3 inline-flex items-center gap-2.5 text-sm text-[#9A3412] dark:text-[#F87171] hover:bg-[#FEE2E2] dark:hover:bg-[#3F1515] transition-colors text-left"
                          >
                            <Flag className="w-4 h-4 shrink-0" />
                            <span>Report</span>
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}