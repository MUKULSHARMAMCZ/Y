'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Loader2, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { AppShell } from '../../../src/components/AppShell';
import { useApp } from '../../../src/components/AppProvider';
import { apiFetch } from '../../../src/lib/client-api';
import { DURATION, EASE_OUT } from '../../../src/lib/motion-tokens';

const inputClass =
  'w-full px-3.5 py-2.5 pr-10 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-base sm:text-sm';
const primaryButton =
  'w-full min-h-[44px] py-3 px-4 rounded-lg bg-[#141413] hover:bg-[#292926] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50';

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token')?.trim() ?? '';
  const { refreshAuth } = useApp();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const isInvalidOrExpiredError =
    error !== null && /(invalid|expired)/i.test(error);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 10) {
      setError('Password must be at least 10 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch('/api/auth/password/reset', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });

      if (!res.ok) {
        setError(res.data.error || 'Could not reset password.');
        return;
      }

      await refreshAuth();
      setDone(true);
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-sm text-[#9A3412] dark:text-[#F87171]">
          This reset link is incomplete.
        </p>
        <Link
          href="/auth?mode=forgot"
          className="inline-block text-sm font-medium text-[#141413] dark:text-[#F2F1ED] underline underline-offset-4"
        >
          Request a new link
        </Link>
      </div>
    );
  }

  if (done) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: DURATION.base, ease: EASE_OUT }}
            className="shrink-0 mt-0.5 text-[#141413] dark:text-[#F2F1ED]"
          >
            <CheckCircle2 className="w-5 h-5" />
          </motion.div>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: DURATION.base, delay: 0.08, ease: EASE_OUT }}
            className="text-sm text-[#141413] dark:text-[#F2F1ED]"
          >
            Your password has been reset.
          </motion.p>
        </div>
        <Link href="/auth" className={primaryButton}>
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <AnimatePresence>
        {error && (
          <motion.div
            key="reset-error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: DURATION.fast, ease: EASE_OUT }}
            className="space-y-2"
          >
            <p role="alert" className="text-xs text-[#9A3412] dark:text-[#F87171]">
              {error}
            </p>
            {isInvalidOrExpiredError && (
              <Link
                href="/auth?mode=forgot"
                className="inline-block text-xs font-medium text-[#141413] dark:text-[#F2F1ED] underline underline-offset-4"
              >
                Request a new link
              </Link>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-1.5">
        <label
          htmlFor="new-password"
          className="block text-xs font-medium text-[#575652] dark:text-[#A1A19D]"
        >
          New password
        </label>
        <div className="relative">
          <input
            id="new-password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={10}
            className={inputClass}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#575652] dark:text-[#A1A19D] hover:text-[#141413] dark:hover:text-[#F2F1ED]"
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="confirm-password"
          className="block text-xs font-medium text-[#575652] dark:text-[#A1A19D]"
        >
          Confirm password
        </label>
        <div className="relative">
          <input
            id="confirm-password"
            type={showConfirmPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={10}
            className={inputClass}
          />
          <button
            type="button"
            onClick={() => setShowConfirmPassword((prev) => !prev)}
            aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#575652] dark:text-[#A1A19D] hover:text-[#141413] dark:hover:text-[#F2F1ED]"
          >
            {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <motion.button
        type="submit"
        disabled={busy}
        whileTap={{ scale: 0.98 }}
        className={primaryButton}
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
        Reset password
      </motion.button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AppShell>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: DURATION.base, ease: EASE_OUT }}
        className="px-4 sm:px-8 py-8 space-y-6 max-w-lg w-full"
      >
        <div className="space-y-2 border-b border-[#E6E3DC] dark:border-[#24262B] pb-6">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#141413] dark:text-[#F2F1ED]">
            Choose a new password
          </h1>
          <p className="text-sm text-[#575652] dark:text-[#A1A19D] leading-relaxed">
            Pick something you have not used here before. Every device will be signed out.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="flex items-center gap-2 text-sm text-[#575652] dark:text-[#A1A19D]">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading...
            </div>
          }
        >
          <ResetPasswordContent />
        </Suspense>
      </motion.div>
    </AppShell>
  );
}
