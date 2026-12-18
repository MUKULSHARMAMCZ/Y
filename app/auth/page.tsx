'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Loader2, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { AppShell } from '../../src/components/AppShell';
import { useApp } from '../../src/components/AppProvider';
import { apiFetch } from '../../src/lib/client-api';
import { DURATION, EASE_OUT, SPRING_SOFT } from '../../src/lib/motion-tokens';

type AuthView = 'SIGN_IN' | 'REGISTER' | 'FORGOT';

const VIEW_COPY: Record<AuthView, { title: string; subtitle: string }> = {
  SIGN_IN: {
    title: 'Sign in to Project y',
    subtitle: 'Welcome back. Pick up the conversation where you left it.',
  },
  REGISTER: {
    title: 'Create your account',
    subtitle: 'Join the conversation. It takes less than a minute.',
  },
  FORGOT: {
    title: 'Reset your password',
    subtitle: 'Enter the email you signed up with and we will send you a reset link.',
  },
};

function getInitialView(mode: string | null): AuthView {
  if (mode === 'register') return 'REGISTER';
  if (mode === 'forgot') return 'FORGOT';
  return 'SIGN_IN';
}

function AuthPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, refreshAuth } = useApp();

  const [view, setView] = useState<AuthView>(() => getInitialView(searchParams.get('mode')));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCount, setErrorCount] = useState(0);
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);

  useEffect(() => {
    if (user) router.replace('/');
  }, [user, router]);

  const switchView = (next: AuthView) => {
    setView(next);
    setError(null);
    setForgotMessage(null);
    setShowPassword(false);
  };

  const finishSignIn = async () => {
    await refreshAuth();
    router.replace('/');
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.data.error || 'Sign-in failed.');
      setErrorCount((c) => c + 1);
      return;
    }
    await finishSignIn();
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, username, displayName, ageConfirmed }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.data.error || 'Could not create your account.');
      setErrorCount((c) => c + 1);
      return;
    }
    await finishSignIn();
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await apiFetch<{ ok?: boolean; message?: string }>('/api/auth/password/forgot', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.data.error || 'Could not process your request.');
      setErrorCount((c) => c + 1);
      return;
    }
    setForgotMessage(
      res.data.message || 'If an account exists for that email, we sent a password reset link.'
    );
  };

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-base sm:text-sm';
  const primaryButton =
    'w-full min-h-[44px] py-3 px-4 rounded-lg bg-[#141413] hover:bg-[#292926] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50';
  const linkButtonClass =
    'text-xs font-semibold text-[#141413] dark:text-[#F2F1ED] underline underline-offset-2 min-h-[44px] inline-flex items-center';

  const { title, subtitle } = VIEW_COPY[view];

  return (
    <AppShell>
      <motion.div
        layout
        transition={SPRING_SOFT}
        className="px-4 sm:px-8 py-8 space-y-6 max-w-lg w-full"
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={view}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: DURATION.base, ease: EASE_OUT }}
            className="space-y-6"
          >
            <div className="space-y-2 border-b border-[#E6E3DC] dark:border-[#24262B] pb-6">
              <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#141413] dark:text-[#F2F1ED]">
                {title}
              </h1>
              <p className="text-sm text-[#575652] dark:text-[#A1A19D] leading-relaxed">{subtitle}</p>
            </div>

            <AnimatePresence>
              {error && (
                <motion.p
                  key="auth-error"
                  role="alert"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: DURATION.fast, ease: EASE_OUT }}
                  className="text-xs text-[#9A3412] dark:text-[#F87171]"
                >
                  {error}
                </motion.p>
              )}
            </AnimatePresence>

            {view === 'SIGN_IN' && (
          <form onSubmit={handleSignIn} className="space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="signin-email" className="block text-xs font-semibold">
                Email
              </label>
              <input
                id="signin-email"
                type="email"
                inputMode="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="signin-password" className="block text-xs font-semibold">
                Password
              </label>
              <div className="relative">
                <input
                  id="signin-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClass} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-0 top-0 h-full min-w-[44px] inline-flex items-center justify-center text-[#575652] dark:text-[#A1A19D]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <motion.button
              key={`signin-${errorCount}`}
              type="submit"
              disabled={busy}
              whileTap={{ scale: 0.98 }}
              animate={errorCount > 0 ? { x: [0, -6, 6, -4, 4, 0] } : undefined}
              transition={{ duration: 0.36 }}
              className={primaryButton}
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{busy ? 'Signing in…' : 'Sign in'}</span>
            </motion.button>

            <div className="flex items-center justify-between gap-4">
              <button type="button" onClick={() => switchView('FORGOT')} className={linkButtonClass}>
                Forgot password?
              </button>
              <button type="button" onClick={() => switchView('REGISTER')} className={linkButtonClass}>
                Create an account
              </button>
            </div>
          </form>
        )}

        {view === 'REGISTER' && (
          <form onSubmit={handleRegister} className="space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="reg-email" className="block text-xs font-semibold">
                Email
              </label>
              <input
                id="reg-email"
                type="email"
                inputMode="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-username" className="block text-xs font-semibold">
                Username
              </label>
              <input
                id="reg-username"
                type="text"
                required
                minLength={3}
                maxLength={24}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                placeholder="your_name"
                autoComplete="username"
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-display" className="block text-xs font-semibold">
                Display name
              </label>
              <input
                id="reg-display"
                type="text"
                required
                minLength={2}
                maxLength={50}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-password" className="block text-xs font-semibold">
                Password
              </label>
              <div className="relative">
                <input
                  id="reg-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClass} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-0 top-0 h-full min-w-[44px] inline-flex items-center justify-center text-[#575652] dark:text-[#A1A19D]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-xs text-[#575652] dark:text-[#A1A19D]">At least 10 characters.</p>
            </div>

            <label htmlFor="reg-age" className="flex items-start gap-3 min-h-[44px] text-xs cursor-pointer">
              <input
                id="reg-age"
                type="checkbox"
                required
                checked={ageConfirmed}
                onChange={(e) => setAgeConfirmed(e.target.checked)}
                className="mt-0.5 w-4 h-4 shrink-0"
              />
              <span>
                I confirm I am at least 18 years old and agree to the{' '}
                <Link href="/policy" className="underline font-semibold">
                  content policy
                </Link>
                , including the ban on all nudity and zero tolerance for child sexual exploitation.
              </span>
            </label>

            <motion.button
              key={`register-${errorCount}`}
              type="submit"
              disabled={busy}
              whileTap={{ scale: 0.98 }}
              animate={errorCount > 0 ? { x: [0, -6, 6, -4, 4, 0] } : undefined}
              transition={{ duration: 0.36 }}
              className={primaryButton}
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{busy ? 'Creating account…' : 'Create account'}</span>
            </motion.button>

            <div>
              <button type="button" onClick={() => switchView('SIGN_IN')} className={linkButtonClass}>
                Already have an account? Sign in
              </button>
            </div>
          </form>
        )}

        {view === 'FORGOT' &&
          (forgotMessage ? (
            <div className="space-y-5">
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
                  className="text-sm text-[#141413] dark:text-[#F2F1ED] leading-relaxed"
                >
                  {forgotMessage}
                </motion.p>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => switchView('SIGN_IN')}
                className={primaryButton}
              >
                Back to sign in
              </motion.button>
            </div>
          ) : (
            <form onSubmit={handleForgot} className="space-y-5">
              <div className="space-y-1.5">
                <label htmlFor="forgot-email" className="block text-xs font-semibold">
                  Email
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  inputMode="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={inputClass}
                />
              </div>

              <motion.button
                key={`forgot-${errorCount}`}
                type="submit"
                disabled={busy}
                whileTap={{ scale: 0.98 }}
                animate={errorCount > 0 ? { x: [0, -6, 6, -4, 4, 0] } : undefined}
                transition={{ duration: 0.36 }}
                className={primaryButton}
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{busy ? 'Sending link…' : 'Send reset link'}</span>
              </motion.button>

              <div>
                <button type="button" onClick={() => switchView('SIGN_IN')} className={linkButtonClass}>
                  Back to sign in
                </button>
              </div>
            </form>
          ))}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </AppShell>
  );
}

export default function AuthPage() {
  return (
    <Suspense>
      <AuthPageInner />
    </Suspense>
  );
}
