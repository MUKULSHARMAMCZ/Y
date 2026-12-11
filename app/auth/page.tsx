'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ExternalLink, Loader2, ShieldCheck, Wallet } from 'lucide-react';
import { AppShell } from '../../src/components/AppShell';
import { useApp } from '../../src/components/AppProvider';
import { apiFetch } from '../../src/lib/client-api';

interface PhantomProvider {
  isPhantom?: boolean;
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
  signMessage: (message: Uint8Array, display?: 'utf8') => Promise<{ signature: Uint8Array }>;
}

function getPhantom(): PhantomProvider | null {
  const w = window as unknown as { phantom?: { solana?: PhantomProvider }; solana?: PhantomProvider };
  const provider = w.phantom?.solana ?? w.solana;
  return provider?.isPhantom ? provider : null;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

type Step = 'SIGN_IN' | 'REGISTER';

export default function WalletSignInPage() {
  const router = useRouter();
  const { user, refreshAuth } = useApp();
  const [step, setStep] = useState<Step>('SIGN_IN');
  const [hasPhantom, setHasPhantom] = useState<boolean | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registrationToken, setRegistrationToken] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);

  useEffect(() => {
    // Phantom injects its provider shortly after page load.
    const timer = setTimeout(() => {
      setHasPhantom(Boolean(getPhantom()));
      setIsMobile(/iPhone|iPad|Android/i.test(navigator.userAgent));
    }, 300);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (user) router.replace('/');
  }, [user, router]);

  const finishSignIn = async () => {
    await refreshAuth();
    router.replace('/');
  };

  const handleSignIn = async () => {
    const phantom = getPhantom();
    if (!phantom) return;
    setBusy(true);
    setError(null);
    try {
      const { publicKey } = await phantom.connect();
      const walletAddress = publicKey.toString();

      const challenge = await apiFetch<{ ok: boolean; challengeId: string; message: string }>(
        '/api/auth/wallet/challenge',
        { method: 'POST', body: JSON.stringify({ walletAddress }) }
      );
      if (!challenge.ok) throw new Error(challenge.data.error || 'Could not start sign-in.');

      const { signature } = await phantom.signMessage(new TextEncoder().encode(challenge.data.message), 'utf8');

      const verify = await apiFetch<{ ok: boolean; status: string; registrationToken?: string }>(
        '/api/auth/wallet/verify',
        {
          method: 'POST',
          body: JSON.stringify({ challengeId: challenge.data.challengeId, signature: toBase64(signature) }),
        }
      );
      if (!verify.ok) throw new Error(verify.data.error || 'Sign-in failed.');

      if (verify.data.status === 'REGISTRATION_REQUIRED' && verify.data.registrationToken) {
        setRegistrationToken(verify.data.registrationToken);
        setStep('REGISTER');
      } else {
        await finishSignIn();
      }
    } catch (err) {
      const code = (err as { code?: number })?.code;
      setError(code === 4001 ? 'You declined the request in Phantom.' : (err as Error).message || 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await apiFetch('/api/auth/wallet/register', {
      method: 'POST',
      body: JSON.stringify({ registrationToken, username, displayName, ageConfirmed }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.data.error || 'Could not create your account.');
      return;
    }
    await finishSignIn();
  };

  const openInPhantomUrl =
    typeof window === 'undefined'
      ? '#'
      : `https://phantom.app/ul/browse/${encodeURIComponent(window.location.href)}?ref=${encodeURIComponent(window.location.origin)}`;

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-sm';
  const primaryButton =
    'w-full min-h-[44px] py-3 px-4 rounded-lg bg-[#141413] hover:bg-[#292926] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50';

  return (
    <AppShell>
      <div className="px-4 sm:px-8 py-8 space-y-6 max-w-lg w-full">
        <div className="space-y-2 border-b border-[#E6E3DC] dark:border-[#24262B] pb-6">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#141413] dark:text-[#F2F1ED]">
            {step === 'SIGN_IN' ? 'Sign in with Phantom' : 'Create your account'}
          </h1>
          <p className="text-sm text-[#575652] dark:text-[#A1A19D] leading-relaxed">
            {step === 'SIGN_IN'
              ? 'Your Solana wallet is your account. Signing in only asks Phantom to sign a message — no transaction, no fees.'
              : 'This wallet is new to Project y. Choose how you will appear to others.'}
          </p>
        </div>

        {error && (
          <p role="alert" className="text-xs text-[#9A3412] dark:text-[#F87171]">
            {error}
          </p>
        )}

        {step === 'SIGN_IN' && (
          <div className="space-y-4">
            {hasPhantom === null ? (
              <div className="py-6 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
              </div>
            ) : hasPhantom ? (
              <button type="button" onClick={handleSignIn} disabled={busy} className={primaryButton}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />}
                <span>{busy ? 'Waiting for Phantom…' : 'Sign in with Phantom'}</span>
              </button>
            ) : isMobile ? (
              <a href={openInPhantomUrl} className={primaryButton}>
                <ExternalLink className="w-4 h-4" />
                <span>Open in Phantom</span>
              </a>
            ) : (
              <a href="https://phantom.app/download" target="_blank" rel="noopener noreferrer" className={primaryButton}>
                <ExternalLink className="w-4 h-4" />
                <span>Install Phantom to continue</span>
              </a>
            )}
            <p className="text-xs text-[#6B6A65] dark:text-[#969691] flex items-start gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>Your wallet address is never shown on your public profile.</span>
            </p>
          </div>
        )}

        {step === 'REGISTER' && (
          <form onSubmit={handleRegister} className="space-y-5">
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
            <button type="submit" disabled={busy} className={primaryButton}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>{busy ? 'Creating account…' : 'Create account'}</span>
            </button>
          </form>
        )}
      </div>
    </AppShell>
  );
}
