'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Edit3,
  ExternalLink,
  Flag,
  Heart,
  MessageSquare,
  Repeat2,
  Share2,
  Trash2,
} from 'lucide-react';
import type { HydratedPost } from '../services/post.service';
import { apiFetch, formatRelativeTime } from '../lib/client-api';
import { useApp } from './AppProvider';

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

  const initials = localPost.author.displayName
    .split(' ')
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleInteract = async (type: 'LIKE' | 'REPOST' | 'BOOKMARK') => {
    if (!user) {
      setActionError('Sign in with Phantom to interact.');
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

          {/* Action Bar (40px+ touch targets on mobile, tabular counts) */}
          <div className="mt-3 -ml-2 flex flex-wrap items-center justify-between gap-1 text-[#6B6A65] dark:text-[#969691]">
            <div className="flex items-center gap-1 sm:gap-2">
              <Link
                href={`/post/${localPost.id}`}
                aria-label={`Reply to ${localPost.author.username} (${localPost.repliesCount} replies)`}
                className="min-h-[40px] px-2 inline-flex items-center gap-1.5 rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors text-xs tabular-nums"
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span>{localPost.repliesCount}</span>
              </Link>

              <button
                type="button"
                onClick={() => handleInteract('REPOST')}
                disabled={busyAction === 'REPOST'}
                aria-pressed={localPost.viewerState.reposted}
                aria-label={`Repost ${localPost.author.username}'s post (${localPost.repostsCount})`}
                className={`min-h-[40px] px-2 inline-flex items-center gap-1.5 rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] transition-colors text-xs tabular-nums ${
                  localPost.viewerState.reposted
                    ? 'text-[#15803D] dark:text-[#4ADE80] font-semibold'
                    : 'hover:text-[#141413] dark:hover:text-white'
                }`}
              >
                <Repeat2 className="w-4 h-4 shrink-0" />
                <span>{localPost.repostsCount}</span>
              </button>

              <button
                type="button"
                onClick={() => handleInteract('LIKE')}
                disabled={busyAction === 'LIKE'}
                aria-pressed={localPost.viewerState.liked}
                aria-label={`Like ${localPost.author.username}'s post (${localPost.likesCount})`}
                className={`min-h-[40px] px-2 inline-flex items-center gap-1.5 rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] transition-colors text-xs tabular-nums ${
                  localPost.viewerState.liked
                    ? 'text-[#9A3412] dark:text-[#FB7185] font-semibold'
                    : 'hover:text-[#141413] dark:hover:text-white'
                }`}
              >
                <Heart
                  className={`w-4 h-4 shrink-0 ${
                    localPost.viewerState.liked ? 'fill-current' : ''
                  }`}
                />
                <span>{localPost.likesCount}</span>
              </button>

              <button
                type="button"
                onClick={() => handleInteract('BOOKMARK')}
                disabled={busyAction === 'BOOKMARK'}
                aria-pressed={localPost.viewerState.bookmarked}
                aria-label={`Bookmark post by ${localPost.author.username}`}
                className={`min-h-[40px] px-2 inline-flex items-center gap-1.5 rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] transition-colors text-xs ${
                  localPost.viewerState.bookmarked
                    ? 'text-[#1E40AF] dark:text-[#60A5FA] font-semibold'
                    : 'hover:text-[#141413] dark:hover:text-white'
                }`}
              >
                <Bookmark
                  className={`w-4 h-4 shrink-0 ${
                    localPost.viewerState.bookmarked ? 'fill-current' : ''
                  }`}
                />
              </button>

              {onQuote && user && (
                <button
                  type="button"
                  onClick={() => onQuote(localPost)}
                  className="min-h-[40px] px-2 inline-flex items-center rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors text-xs whitespace-nowrap"
                >
                  Quote
                </button>
              )}
            </div>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={handleShare}
                aria-label="Copy link to post"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors"
              >
                {copied ? (
                  <Check className="w-4 h-4 text-[#15803D]" />
                ) : (
                  <Share2 className="w-4 h-4" />
                )}
              </button>

              {localPost.viewerState.isAuthor && (
                <>
                  <button
                    type="button"
                    onClick={() => setEditing((v) => !v)}
                    aria-label="Edit post"
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={busyAction === 'DELETE'}
                    aria-label="Delete post"
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#FEE2E2] dark:hover:bg-[#3F1515] hover:text-[#9A3412] dark:hover:text-[#F87171] transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}

              {onReport && user && !localPost.viewerState.isAuthor && (
                <button
                  type="button"
                  onClick={() => onReport(localPost)}
                  aria-label={`Report post by ${localPost.author.username}`}
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#FEE2E2] dark:hover:bg-[#3F1515] hover:text-[#9A3412] dark:hover:text-[#F87171] transition-colors"
                >
                  <Flag className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
