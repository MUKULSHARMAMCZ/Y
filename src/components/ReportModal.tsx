'use client';

import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ShieldAlert, X } from 'lucide-react';
import {
  PROHIBITED_CATEGORIES,
  type ReportCategoryCode,
} from '../lib/domain/policy';
import { apiFetch } from '../lib/client-api';
import { DURATION, EASE_OUT, SPRING_SOFT } from '../lib/motion-tokens';

interface ReportModalProps {
  targetType: 'POST' | 'USER';
  targetPostId?: string | null;
  targetUsername?: string | null;
  targetLabel: string;
  onClose: () => void;
}

export function ReportModal({
  targetType,
  targetPostId,
  targetUsername,
  targetLabel,
  onClose,
}: ReportModalProps) {
  const [category, setCategory] = useState<ReportCategoryCode>(
    'CREDIBLE_VIOLENCE_THREAT'
  );
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  // sm breakpoint is 640px. Default to mobile on first render, then hydrate
  // from the real media query so the enter animation isn't wrong for one frame.
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 640px)');
    const update = () => setIsDesktop(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  // Lock body scroll while the modal is mounted, restore on unmount.
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (details.trim().length < 10) {
      setError('Please describe the specific policy violation (at least 10 characters).');
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{ ok: boolean; reportId: string; priority: string }>(
      '/api/reports',
      {
        method: 'POST',
        body: JSON.stringify({
          targetType,
          targetPostId: targetPostId ?? null,
          targetUsername: targetUsername ?? null,
          category,
          details,
        }),
      }
    );
    setSubmitting(false);

    if (!res.ok) {
      setError(res.data.error || 'Could not submit report.');
      return;
    }
    setSubmittedId(res.data.reportId);
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: DURATION.base }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={handleBackdropClick}
    >
      <motion.div
        className={`w-full max-h-[${isDesktop ? '92dvh' : '88vh'}] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-xl bg-white dark:bg-[#15171A] border border-[#E6E3DC] dark:border-[#262930] shadow-xl ${isDesktop ? 'max-w-lg' : ''} pb-safe`}
        {...(isDesktop
          ? {
              initial: { opacity: 0, scale: 0.96 },
              animate: { opacity: 1, scale: 1 },
              transition: { duration: DURATION.base, ease: EASE_OUT },
            }
          : {
              initial: { y: '100%' },
              animate: { y: 0 },
              transition: SPRING_SOFT,
              drag: 'y',
              dragConstraints: { top: 0, bottom: 0.4 },
              dragElastic: { top: 0, bottom: 0.4 },
              onDragEnd: (_event, info) => {
                if (info.offset.y > 120 || info.velocity.y > 600) {
                  onClose();
                }
              },
            })}
      >
        <div className="flex justify-center pt-2 pb-1">
          <div className="w-9 h-1 shrink-0 rounded-full bg-[#B9B4AB] dark:bg-[#4A474E]" />
        </div>
        <div className="px-5 py-4 border-b border-[#E6E3DC] dark:border-[#262930] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#9A3412] dark:text-[#F87171]" />
            <h2
              id="report-modal-title"
              className="font-display text-lg font-semibold text-[#141413] dark:text-[#F2F1ED]"
            >
              Report to Human Moderation
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[#EFECE6] dark:hover:bg-[#22252B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          {submittedId ? (
            <div className="space-y-4">
              <p className="text-sm text-[#141413] dark:text-[#F2F1ED] leading-relaxed">
                Your report has been queued for policy-based human review with a
                redacted evidence snapshot preserved. Unpopular opinions and lawful
                criticism are never censored; prohibited statutory violations are
                reviewed promptly.
              </p>
              <p className="text-xs font-mono text-[#6B6A65] dark:text-[#969691]">
                Case reference: {submittedId}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-sm font-semibold"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
                Reporting <span className="font-semibold text-[#141413] dark:text-white">{targetLabel}</span>. Your email address is never shared with moderators.
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="report-category"
                  className="block text-xs font-semibold text-[#141413] dark:text-[#F2F1ED]"
                >
                  Policy Category
                </label>
                <select
                  id="report-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ReportCategoryCode)}
                  className="w-full rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-[#FAF9F6] dark:bg-[#0D0E10] px-3 py-2.5 text-sm text-[#141413] dark:text-[#F2F1ED]"
                >
                  {PROHIBITED_CATEGORIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
                  {PROHIBITED_CATEGORIES.find((c) => c.code === category)?.description}
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="report-details"
                  className="block text-xs font-semibold text-[#141413] dark:text-[#F2F1ED]"
                >
                  Context & Evidence Notes
                </label>
                <textarea
                  id="report-details"
                  rows={4}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  maxLength={1000}
                  placeholder="Describe why this content violates the selected prohibited policy clause..."
                  className="w-full rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-[#FAF9F6] dark:bg-[#0D0E10] p-3 text-sm text-[#141413] dark:text-[#F2F1ED]"
                />
              </div>

              {error && (
                <p role="alert" className="text-xs text-[#9A3412] dark:text-[#F87171]">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-[#9A3412] hover:bg-[#7C2D12] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : 'Submit Report'}
                </button>
              </div>
            </form>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
