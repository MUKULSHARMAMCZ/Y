'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ImagePlus, Loader2, Save, Send, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { DURATION, EASE_OUT } from '../lib/motion-tokens';
import type { HydratedPost } from '../services/post.service';
import { apiFetch } from '../lib/client-api';
import { MAX_POST_LENGTH } from '../lib/domain/policy';
import { useApp } from './AppProvider';

interface UploadedMediaItem {
  id: string;
  url: string;
  mediaType: string;
  altText: string;
}

interface PostComposerProps {
  replyToPostId?: string | null;
  quotedPost?: HydratedPost | null;
  onClearQuote?: () => void;
  onPublished?: (post: HydratedPost) => void;
  placeholder?: string;
}

export function PostComposer({
  replyToPostId = null,
  quotedPost = null,
  onClearQuote,
  onPublished,
  placeholder = 'Share an argument, report, or observation. Use #hashtags or @mentions...',
}: PostComposerProps) {
  const { user } = useApp();
  const [content, setContent] = useState('');
  const [media, setMedia] = useState<UploadedMediaItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    const handleHash = () => {
      if (window.location.hash === '#compose') {
        rootRef.current?.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
        textareaRef.current?.focus({ preventScroll: true });
      }
    };
    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [prefersReducedMotion]);

  if (!user) {
    return (
      <div
        id="compose"
        className="px-4 sm:px-6 py-5 border-b border-[#E6E3DC] dark:border-[#24262B] bg-white/70 dark:bg-[#131519]/70"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#141413] dark:text-[#F2F1ED]">
              Join the public square
            </h2>
            <p className="text-sm text-[#575652] dark:text-[#A1A19D]">
              Sign in to publish, reply, and curate your feed.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/auth"
              className="min-h-[40px] px-4 py-2.5 rounded-lg bg-[#1E40AF] hover:bg-[#1E3A8A] text-white text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center"
            >
              Sign in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const remaining = MAX_POST_LENGTH - content.length;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (media.length >= 4) {
      setError('You may attach up to 4 media files per post.');
      return;
    }

    setUploading(true);
    setError(null);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('altText', file.name.replace(/\.[^.]+$/, ''));

    const res = await apiFetch<{ ok: boolean; media: UploadedMediaItem }>(
      '/api/media/upload',
      {
        method: 'POST',
        body: formData,
      }
    );

    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';

    if (!res.ok || !res.data.media) {
      setError(res.data.error || 'Media upload rejected.');
      return;
    }

    setMedia((prev) => [...prev, res.data.media]);
  };

  const handleSubmit = async (isDraft: boolean) => {
    setError(null);
    setStatusMessage(null);

    if (!content.trim() && media.length === 0) {
      setError('Write a message or attach media before publishing.');
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{ ok: boolean; post: HydratedPost }>(
      '/api/posts',
      {
        method: 'POST',
        body: JSON.stringify({
          content,
          replyToPostId,
          quotePostId: quotedPost?.id ?? null,
          mediaIds: media.map((m) => m.id),
          isDraft,
        }),
      }
    );
    setSubmitting(false);

    if (!res.ok) {
      setError(res.data.error || 'Could not save post.');
      return;
    }

    setContent('');
    setMedia([]);
    onClearQuote?.();
    if (isDraft) {
      setStatusMessage('Saved to Drafts.');
    } else if (res.data.post) {
      setStatusMessage(replyToPostId ? 'Reply posted.' : 'Published to feed.');
      onPublished?.(res.data.post);
    }
    setTimeout(() => setStatusMessage(null), 3000);
  };

  return (
    <section
      ref={rootRef}
      id="compose"
      aria-label={replyToPostId ? 'Reply composer' : 'Create post'}
      className="px-4 sm:px-6 py-4 border-b border-[#E6E3DC] dark:border-[#24262B] bg-white/80 dark:bg-[#131519]/80"
    >
      {user.accountStatus === 'SUSPENDED' || user.accountStatus === 'BANNED' || user.accountStatus === 'RESTRICTED' ? (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-[#F59E0B]/50 bg-[#FEF3C7]/50 dark:bg-[#451A03]/40 text-sm text-[#92400E] dark:text-[#FCD34D] space-y-1.5"
        >
          <p className="font-semibold">
            Posting disabled: Account status is {user.accountStatus}.
          </p>
          <p className="text-xs">
            {user.suspensionReason || 'Your account is currently restricted under platform policy.'}{' '}
            <Link href="/settings" className="underline font-medium">
              View moderation history & submit an appeal
            </Link>
            .
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <label htmlFor={replyToPostId ? `reply-${replyToPostId}` : 'post-composer-input'} className="sr-only">
            {replyToPostId ? 'Write a reply' : 'Write a new post'}
          </label>
          <textarea
            ref={textareaRef}
            id={replyToPostId ? `reply-${replyToPostId}` : 'post-composer-input'}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={replyToPostId ? 2 : 3}
            maxLength={MAX_POST_LENGTH}
            placeholder={placeholder}
            className={`w-full resize-none bg-transparent text-[15px] leading-relaxed text-[#141413] dark:text-[#F2F1ED] placeholder:text-[#8A8983] focus:outline-none ${
              replyToPostId ? '' : 'sm:min-h-[6.5rem]'
            }`}
          />

          {quotedPost && (
            <div className="p-3 rounded-lg border border-[#E6E3DC] dark:border-[#262930] bg-[#FAF9F6] dark:bg-[#0D0E10] flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
                  Quoting <span className="font-semibold text-[#141413] dark:text-white">@{quotedPost.author.username}</span>
                </p>
                <p className="text-xs text-[#3F3E3B] dark:text-[#D0CFC9] line-clamp-2 mt-0.5">
                  {quotedPost.content}
                </p>
              </div>
              <button
                type="button"
                onClick={onClearQuote}
                aria-label="Remove quote"
                className="p-1 text-[#6B6A65] hover:text-[#141413] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {media.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              <AnimatePresence>
                {media.map((item) => (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: DURATION.fast, ease: EASE_OUT }}
                    className="relative rounded-lg overflow-hidden border border-[#E6E3DC] dark:border-[#262930]"
                  >
                  {item.mediaType === 'VIDEO' ? (
                    <video src={item.url} className="w-full h-32 object-cover" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.url}
                      alt={item.altText || 'Attached upload'}
                      referrerPolicy="no-referrer"
                      className="w-full h-32 object-cover"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setMedia((prev) => prev.filter((m) => m.id !== item.id))
                    }
                    aria-label="Remove attachment"
                    className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-black"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              ))}
              </AnimatePresence>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs text-[#9A3412] dark:text-[#F87171]">
              {error}
            </p>
          )}
          {statusMessage && (
            <p role="status" className="text-xs text-[#15803D] dark:text-[#4ADE80]">
              {statusMessage}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#ECEAE4] dark:border-[#1F2126]">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
                onChange={handleFileChange}
                className="hidden"
                id={replyToPostId ? `media-${replyToPostId}` : 'post-media-upload'}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || media.length >= 4}
                aria-label="Attach photo or video"
                className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#575652] dark:text-[#A1A19D] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] hover:text-[#141413] dark:hover:text-white transition-colors"
              >
                {uploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImagePlus className="w-4 h-4" />
                )}
                <span>{uploading ? 'Validating...' : 'Media'}</span>
              </button>
              <motion.span
                key={remaining <= 40 ? remaining : 'normal'}
                initial={remaining <= 40 ? { scale: 1.08 } : false}
                animate={{ scale: 1 }}
                transition={{ duration: DURATION.fast, ease: EASE_OUT }}
                className={`text-xs font-mono tabular-nums inline-block ${
                  remaining <= 40
                    ? 'text-[#9A3412] dark:text-[#F87171] font-semibold'
                    : 'text-[#8A8983]'
                }`}
              >
                {remaining}
              </motion.span>
            </div>

            <div className="flex items-center gap-2">
              {!replyToPostId && (
                <button
                  type="button"
                  onClick={() => handleSubmit(true)}
                  disabled={submitting}
                  className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] text-xs font-medium text-[#575652] dark:text-[#C4C3BE] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] transition-colors whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Draft</span>
                </button>
              )}
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => handleSubmit(false)}
                disabled={submitting || uploading}
                className="min-h-[40px] px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#141413] hover:bg-[#292926] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] dark:hover:bg-[#DEDCD6] text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Publishing...'
                    : replyToPostId
                      ? 'Reply'
                      : 'Publish'}
                </span>
              </motion.button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
