import React from 'react';
import Link from 'next/link';
import { AppShell } from '../../src/components/AppShell';
import {
  ALLOWED_EXPRESSION_PRINCIPLES,
  PROHIBITED_CATEGORIES,
} from '../../src/lib/domain/policy';

export default function PolicyCharterPage() {
  return (
    <AppShell>
      <article className="px-4 sm:px-8 py-8 space-y-10 max-w-prose">
        <header className="space-y-3 border-b border-[#E6E3DC] dark:border-[#24262B] pb-6">
          <p className="text-xs font-mono text-[#6B6A65] dark:text-[#969691]">
            Project y Public Charter · Policy-Based Human Governance
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#141413] dark:text-[#F2F1ED]">
            Open Expression &amp; Cryptographic Ownership
          </h1>
          <p className="text-sm text-[#575652] dark:text-[#A1A19D] leading-relaxed">
            Project y is engineered so citizens can debate controversial political,
            social, cultural, and ideological subjects openly without arbitrary
            censorship or black-box AI suppression.
          </p>
        </header>

        <section className="space-y-3">
          <h2 className="font-display text-2xl font-semibold text-[#141413] dark:text-[#F2F1ED]">
            01. Protected Speech &amp; Permitted Discourse
          </h2>
          <p className="text-sm text-[#575652] dark:text-[#A1A19D] leading-relaxed">
            Human moderators will never suspend or penalize an account for
            unpopular opinions, political dissent, or forceful criticism. The
            following expression is explicitly protected:
          </p>
          <ul className="space-y-2 text-sm text-[#1C1B19] dark:text-[#E5E4DF] list-disc pl-5">
            {ALLOWED_EXPRESSION_PRINCIPLES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="space-y-4 pt-6 border-t border-[#E6E3DC] dark:border-[#24262B]">
          <h2 className="font-display text-2xl font-semibold text-[#141413] dark:text-[#F2F1ED]">
            02. Strictly Prohibited Content
          </h2>
          <p className="text-sm text-[#575652] dark:text-[#A1A19D] leading-relaxed">
            Prohibitions are narrow, objective, and enforced strictly by human
            reviewers with preserved redacted evidence, written policy citations,
            and transparent appeal rights:
          </p>
          <div className="divide-y divide-[#E6E3DC] dark:divide-[#24262B] border-y border-[#E6E3DC] dark:border-[#24262B]">
            {PROHIBITED_CATEGORIES.map((cat) => (
              <div key={cat.code} className="py-4 space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#141413] dark:text-[#F2F1ED]">
                    {cat.label}
                  </h3>
                  <span className="text-xs font-mono text-[#6B6A65] dark:text-[#969691]">
                    {cat.clause}
                  </span>
                </div>
                <p className="text-xs text-[#575652] dark:text-[#A1A19D] leading-relaxed">
                  {cat.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3 pt-6 border-t border-[#E6E3DC] dark:border-[#24262B]">
          <h2 className="font-display text-2xl font-semibold text-[#141413] dark:text-[#F2F1ED]">
            03. Wallet Sign-In &amp; Account Recovery
          </h2>
          <p className="text-sm text-[#575652] dark:text-[#A1A19D] leading-relaxed">
            You sign in only with your Phantom (Solana) wallet. Signing in asks your
            wallet to sign a one-time, five-minute message; it never sends a
            blockchain transaction or costs fees. Your wallet address is kept private
            and is never shown on your public profile.
          </p>
          <p className="text-sm text-[#575652] dark:text-[#A1A19D] leading-relaxed">
            <strong>Recovery Disclosure:</strong> Your wallet is your account.
            Project y holds no password or recovery phrase for you. If you lose
            access to your wallet and its secret recovery phrase, Project y cannot
            restore the account.
          </p>
        </section>

        <footer className="pt-6 border-t border-[#E6E3DC] dark:border-[#24262B] flex flex-wrap gap-4 text-xs">
          <Link href="/" className="text-[#1E40AF] dark:text-[#60A5FA] font-semibold hover:underline">
            Return to Public Square
          </Link>
          <Link href="/auth" className="underline underline-offset-4">
            Sign in with Phantom
          </Link>
        </footer>
      </article>
    </AppShell>
  );
}
