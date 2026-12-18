'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  Bell,
  Bookmark,
  Home,
  LogIn,
  LogOut,
  Moon,
  PenSquare,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  User,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { useApp } from './AppProvider';
import { BrandLockup } from './BrandMark';
import { DURATION, EASE_OUT, SPRING_SNAPPY } from '../lib/motion-tokens';

let brandAnimated = false;

export interface TrendingTag {
  id: string;
  tag: string;
  usageCount: number;
}

interface AppShellProps {
  children: React.ReactNode;
  trendingHashtags?: TrendingTag[];
  rightRailExtra?: React.ReactNode;
  onSelectHashtag?: (tag: string) => void;
}

export function AppShell({
  children,
  trendingHashtags = [],
  rightRailExtra,
  onSelectHashtag,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, unreadNotifications, theme, isOnline, toggleTheme, logout } = useApp();
  const [quickQuery, setQuickQuery] = useState('');
  const [pendingNav, setPendingNav] = useState<{ href: string; fromPath: string } | null>(null);
  const effectivePath =
    pendingNav && pendingNav.fromPath === pathname ? pendingNav.href : pathname;

  useEffect(() => {
    brandAnimated = true;
  }, []);

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) {
      router.push('/search');
      return;
    }
    router.push(`/search?q=${encodeURIComponent(q)}`);
  };

  const navItems = [
    { href: '/', label: 'Home', icon: Home, show: true },
    { href: '/search', label: 'Search', icon: Search, show: true },
    {
      href: '/notifications',
      label: 'Notifications',
      icon: Bell,
      show: true,
      badge: unreadNotifications,
    },
    { href: '/bookmarks', label: 'Bookmarks', icon: Bookmark, show: Boolean(user) },
    {
      href: user ? `/u/${user.username}` : '/auth',
      label: 'Profile',
      icon: User,
      show: Boolean(user),
    },
    { href: '/settings', label: 'Settings', icon: Settings, show: Boolean(user) },
    {
      href: '/moderation',
      label: 'Moderation',
      icon: ShieldCheck,
      show: Boolean(user && (user.role === 'MODERATOR' || user.role === 'ADMIN')),
    },
    { href: '/policy', label: 'Charter & Policy', icon: Scale, show: true },
  ].filter((item) => item.show);

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413] dark:bg-[#0D0E10] dark:text-[#F2F1ED]">
      {/* Offline Banner */}
      <AnimatePresence>
        {!isOnline && (
          <motion.div
            key="offline-banner"
            role="status"
            initial={{ y: '-100%', opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '-100%', opacity: 0 }}
            transition={{ duration: DURATION.base, ease: EASE_OUT }}
            className="bg-[#9A3412] text-white px-4 py-2 text-xs font-medium flex items-center justify-center gap-2"
          >
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>You are offline. Changes will not be saved until connection returns.</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Compact Top Header (52px height -> stays well under 15% mobile sticky cap with bottom nav) */}
      <header className="lg:hidden sticky top-0 z-30 box-content h-[52px] pt-safe px-4 bg-[#FAF9F6]/95 dark:bg-[#0D0E10]/95 backdrop-blur-md border-b border-[#E6E3DC] dark:border-[#24262B] flex items-center justify-between gap-4">
        <Link
          href="/"
          aria-label="Project y home"
          className="inline-flex items-center whitespace-nowrap shrink-0"
        >
          <BrandLockup size="sm" animateIn={!brandAnimated} />
        </Link>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[#52524E] dark:text-[#A3A3A0] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          {user ? (
            <Link
              href="/settings"
              aria-label="Account settings"
              className="min-h-[44px] px-2.5 inline-flex items-center gap-2 rounded-lg text-xs font-medium text-[#141413] dark:text-[#F2F1ED] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] transition-colors whitespace-nowrap"
            >
              <span>@{user.username}</span>
            </Link>
          ) : (
            <Link
              href="/auth"
              className="min-h-[38px] px-3.5 inline-flex items-center rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Sign in
            </Link>
          )}
        </div>
      </header>

      {/* Main 3-Column Editorial Desktop Layout */}
      <div className="max-w-[1320px] mx-auto flex min-h-screen">
        {/* Left Navigation Sidebar (Desktop lg+) */}
        <aside
          aria-label="Primary navigation"
          className="hidden lg:flex lg:w-[248px] xl:w-[264px] shrink-0 flex-col justify-between sticky top-0 h-screen py-6 px-5 border-r border-[#E6E3DC] dark:border-[#24262B]"
        >
          <div className="space-y-6">
            <div className="flex items-center justify-between px-2">
              <Link
                href="/"
                aria-label="Project y home"
                className="inline-flex items-center whitespace-nowrap shrink-0"
              >
                <BrandLockup size="md" animateIn={!brandAnimated} />
              </Link>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#575652] dark:text-[#A1A19D] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] transition-colors"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === '/'
                    ? effectivePath === '/'
                    : effectivePath.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
                    onClick={() => {
                      if (item.href !== pathname) {
                        setPendingNav({ href: item.href, fromPath: pathname });
                      }
                    }}
                    className={`relative flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors whitespace-nowrap ${
                      active
                        ? 'font-semibold text-[#141413] dark:text-white'
                        : 'font-medium text-[#575652] dark:text-[#A1A19D] hover:text-[#141413] dark:hover:text-white hover:bg-[#EFECE6]/60 dark:hover:bg-[#1A1C20]/60'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="sidebar-active"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-[#EFECE6] dark:bg-[#1A1C20]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-3 min-w-0">
                      <Icon className="w-[18px] h-[18px] shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge ? (
                      <span className="relative z-10 text-xs font-mono font-semibold text-[#1E40AF] dark:text-[#60A5FA] tabular-nums">
                        {item.badge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>

            {user ? (
              <Link
                href="/#compose"
                className="w-full py-2.5 px-4 rounded-lg bg-[#141413] hover:bg-[#292926] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] dark:hover:bg-[#DEDCD6] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <PenSquare className="w-4 h-4 shrink-0" />
                <span>Compose Post</span>
              </Link>
            ) : (
              <div className="space-y-2 pt-2">
                <Link
                  href="/auth"
                  className="w-full py-2.5 px-4 rounded-lg bg-[#1E40AF] hover:bg-[#1E3A8A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>Sign in</span>
                </Link>
                <Link
                  href="/auth?mode=register"
                  className="w-full py-2 px-4 rounded-lg border border-[#E6E3DC] dark:border-[#24262B] hover:bg-[#EFECE6] dark:hover:bg-[#1A1C20] text-[#141413] dark:text-[#F2F1ED] text-xs font-semibold inline-flex items-center justify-center transition-colors whitespace-nowrap"
                >
                  Create account
                </Link>
              </div>
            )}
          </div>

          {user && (
            <div className="pt-4 border-t border-[#E6E3DC] dark:border-[#24262B] space-y-2">
              <div className="px-2">
                <p className="text-sm font-semibold text-[#141413] dark:text-[#F2F1ED] truncate">
                  {user.displayName}
                </p>
                <p className="text-xs text-[#6B6A65] dark:text-[#969691] truncate">
                  @{user.username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => logout()}
                className="w-full px-3 py-2 rounded-lg text-xs font-medium text-[#6B6A65] dark:text-[#969691] hover:text-[#9A3412] dark:hover:text-[#F87171] hover:bg-[#EFECE6] dark:hover:bg-[#1A1C20] flex items-center gap-2 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>Sign out this session</span>
              </button>
            </div>
          )}
        </aside>

        {/* Central Editorial Stream */}
        <main className="flex-1 min-w-0 max-w-[700px] mx-auto w-full pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-12 border-r-0 xl:border-r border-[#E6E3DC] dark:border-[#24262B]">
          {children}
        </main>

        {/* Right Contextual Rail (Desktop xl+) */}
        <aside
          aria-label="Contextual panel"
          className="hidden xl:block w-[340px] shrink-0 py-6 px-6 space-y-7 sticky top-0 h-screen overflow-y-auto"
        >
          <form onSubmit={handleQuickSearch} role="search" aria-label="Search Project y">
            <label htmlFor="rail-search" className="sr-only">
              Search posts, people, or hashtags
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#787771] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="rail-search"
                type="search"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="Search posts, people, #tags"
                className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg bg-white dark:bg-[#15171A] border border-[#E6E3DC] dark:border-[#262930] text-[#141413] dark:text-[#F2F1ED] placeholder:text-[#8A8983] focus:outline-none focus:border-[#1E40AF] dark:focus:border-[#60A5FA]"
              />
            </div>
          </form>

          {rightRailExtra}

          {trendingHashtags.length > 0 && (
            <section className="space-y-3 pt-2 border-t border-[#E6E3DC] dark:border-[#24262B]">
              <h2 className="font-display text-base font-semibold text-[#141413] dark:text-[#F2F1ED]">
                Active Topics
              </h2>
              <ul className="divide-y divide-[#ECEAE4] dark:divide-[#1F2126]">
                {trendingHashtags.map((tag) => (
                  <li key={tag.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectHashtag) {
                          onSelectHashtag(tag.tag);
                        } else {
                          router.push(`/search?q=${encodeURIComponent('#' + tag.tag)}`);
                        }
                      }}
                      className="w-full py-2.5 flex items-baseline justify-between gap-3 text-left group"
                    >
                      <span className="text-sm font-medium text-[#141413] dark:text-[#F2F1ED] group-hover:text-[#1E40AF] dark:group-hover:text-[#60A5FA] transition-colors truncate">
                        #{tag.tag}
                      </span>
                      <span className="text-xs font-mono text-[#787771] dark:text-[#8C8C87] tabular-nums shrink-0">
                        {tag.usageCount} {tag.usageCount === 1 ? 'post' : 'posts'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="space-y-2.5 pt-4 border-t border-[#E6E3DC] dark:border-[#24262B] text-xs text-[#6B6A65] dark:text-[#969691] leading-relaxed">
            <h2 className="font-display text-sm font-semibold text-[#141413] dark:text-[#F2F1ED]">
              Platform Charter
            </h2>
            <p>
              Chronological feeds without opaque algorithmic ranking.
              {!user && (
                <>
                  {' '}
                  Sign in or create an account to post, reply and follow people.
                </>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
              <Link href="/policy" className="underline underline-offset-4 hover:text-[#141413] dark:hover:text-white">
                Content Policy
              </Link>
              {!user && (
                <Link href="/auth" className="underline underline-offset-4 hover:text-[#141413] dark:hover:text-white">
                  Sign in
                </Link>
              )}
            </div>
            <p className="pt-2">© {new Date().getFullYear()} Project y · By vexdev</p>
          </section>
        </aside>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (56px height, 44px+ touch hitboxes) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 box-content h-[60px] pb-safe bg-[#FAF9F6]/95 dark:bg-[#0D0E10]/95 backdrop-blur-md border-t border-[#E6E3DC] dark:border-[#24262B] grid grid-cols-5 items-center px-1"
      >
        <Link
          href="/"
          prefetch={true}
          onClick={() => {
            if (pathname !== '/') setPendingNav({ href: '/', fromPath: pathname });
          }}
          aria-label="Home feed"
          className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            effectivePath === '/'
              ? 'text-[#1E40AF] dark:text-[#60A5FA]'
              : 'text-[#6B6A65] dark:text-[#969691]'
          }`}
        >
          {effectivePath === '/' && (
            <motion.span
              layoutId="mobile-nav-indicator"
              transition={SPRING_SNAPPY}
              className="absolute top-0 left-1/2 -translate-x-1/2 w-5 h-[3px] rounded-full bg-[#1E40AF] dark:bg-[#60A5FA]"
              aria-hidden="true"
            />
          )}
          <motion.span
            animate={{ y: effectivePath === '/' ? -1 : 0 }}
            transition={SPRING_SNAPPY}
            className="inline-flex"
          >
            <Home className="w-5 h-5" />
          </motion.span>
          <span>Home</span>
        </Link>
        <Link
          href="/search"
          prefetch={true}
          onClick={() => {
            if (!pathname.startsWith('/search')) {
              setPendingNav({ href: '/search', fromPath: pathname });
            }
          }}
          aria-label="Search"
          className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            effectivePath.startsWith('/search')
              ? 'text-[#1E40AF] dark:text-[#60A5FA]'
              : 'text-[#6B6A65] dark:text-[#969691]'
          }`}
        >
          {effectivePath.startsWith('/search') && (
            <motion.span
              layoutId="mobile-nav-indicator"
              transition={SPRING_SNAPPY}
              className="absolute top-0 left-1/2 -translate-x-1/2 w-5 h-[3px] rounded-full bg-[#1E40AF] dark:bg-[#60A5FA]"
              aria-hidden="true"
            />
          )}
          <motion.span
            animate={{ y: effectivePath.startsWith('/search') ? -1 : 0 }}
            transition={SPRING_SNAPPY}
            className="inline-flex"
          >
            <Search className="w-5 h-5" />
          </motion.span>
          <span>Search</span>
        </Link>
        <Link
          href={user ? '/#compose' : '/auth'}
          aria-label={user ? 'Compose a post' : 'Sign in'}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[#141413] dark:text-[#F2F1ED]"
        >
          <motion.span
            whileTap={{ scale: 0.92 }}
            transition={SPRING_SNAPPY}
            className="w-11 h-7 -mt-1 rounded-full inline-flex items-center justify-center bg-[#1E40AF] text-white shadow-sm shadow-[#1E40AF]/30 dark:bg-[#3B82F6]"
          >
            {user ? <PenSquare className="w-[18px] h-[18px]" /> : <LogIn className="w-[18px] h-[18px]" />}
          </motion.span>
          <span>{user ? 'Post' : 'Sign in'}</span>
        </Link>
        <Link
          href="/notifications"
          prefetch={true}
          onClick={() => {
            if (!pathname.startsWith('/notifications')) {
              setPendingNav({ href: '/notifications', fromPath: pathname });
            }
          }}
          aria-label={
            unreadNotifications > 0
              ? `Notifications, ${unreadNotifications} unread`
              : 'Notifications'
          }
          className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            effectivePath.startsWith('/notifications')
              ? 'text-[#1E40AF] dark:text-[#60A5FA]'
              : 'text-[#6B6A65] dark:text-[#969691]'
          }`}
        >
          {effectivePath.startsWith('/notifications') && (
            <motion.span
              layoutId="mobile-nav-indicator"
              transition={SPRING_SNAPPY}
              className="absolute top-0 left-1/2 -translate-x-1/2 w-5 h-[3px] rounded-full bg-[#1E40AF] dark:bg-[#60A5FA]"
              aria-hidden="true"
            />
          )}
          <motion.span
            animate={{ y: effectivePath.startsWith('/notifications') ? -1 : 0 }}
            transition={SPRING_SNAPPY}
            className="relative inline-flex"
          >
            <Bell className="w-5 h-5" />
            {unreadNotifications > 0 && (
              <motion.span
                key={unreadNotifications}
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: [0.6, 1.15, 1], opacity: 1 }}
                transition={{ duration: DURATION.base, ease: EASE_OUT }}
                className="absolute -top-1 -right-2 min-w-[16px] h-4 rounded-full bg-[#9A3412] text-white text-[10px] font-semibold px-1 inline-flex items-center justify-center tabular-nums leading-none"
              >
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </motion.span>
            )}
          </motion.span>
          <span>Alerts</span>
        </Link>
        <Link
          href={user ? `/u/${user.username}` : '/auth?mode=register'}
          prefetch={true}
          onClick={() => {
            const target = user ? `/u/${user.username}` : '/auth?mode=register';
            if (pathname !== target) setPendingNav({ href: target, fromPath: pathname });
          }}
          aria-label={user ? 'My profile' : 'Create account'}
          className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            effectivePath.startsWith('/u/') || effectivePath === '/auth?mode=register'
              ? 'text-[#1E40AF] dark:text-[#60A5FA]'
              : 'text-[#6B6A65] dark:text-[#969691]'
          }`}
        >
          {(effectivePath.startsWith('/u/') || effectivePath === '/auth?mode=register') && (
            <motion.span
              layoutId="mobile-nav-indicator"
              transition={SPRING_SNAPPY}
              className="absolute top-0 left-1/2 -translate-x-1/2 w-5 h-[3px] rounded-full bg-[#1E40AF] dark:bg-[#60A5FA]"
              aria-hidden="true"
            />
          )}
          <motion.span
            animate={{
              y:
                effectivePath.startsWith('/u/') || effectivePath === '/auth?mode=register'
                  ? -1
                  : 0,
            }}
            transition={SPRING_SNAPPY}
            className="inline-flex"
          >
            {user ? <User className="w-5 h-5" /> : <UserPlus className="w-5 h-5" />}
          </motion.span>
          <span>{user ? 'Profile' : 'Join'}</span>
        </Link>
      </nav>
    </div>
    </MotionConfig>
  );
}
