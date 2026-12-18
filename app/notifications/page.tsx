'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  CheckCheck,
  KeyRound,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../../src/components/AppShell';
import { useApp } from '../../src/components/AppProvider';
import { apiFetch, formatRelativeTime } from '../../src/lib/client-api';
import { getCached, setCached } from '../../src/lib/client-cache';
import { motion } from 'motion/react';
import {
  DURATION,
  EASE_OUT,
  SPRING_SNAPPY,
} from '../../src/lib/motion-tokens';

interface NotificationItem {
  id: string;
  type: string;
  postId: string | null;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  actor: {
    username: string;
    displayName: string;
    avatarUrl: string | null;
  } | null;
}

export default function NotificationsPage() {
  const { user, refreshNotificationsCount } = useApp();
  const cachedItems = getCached<NotificationItem[]>('notifications:list');
  const [items, setItems] = useState<NotificationItem[]>(cachedItems ?? []);
  const [loading, setLoading] = useState(!cachedItems);
  const [marking, setMarking] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    const existing = getCached<NotificationItem[]>('notifications:list');
    if (existing) {
      setItems(existing);
      setLoading(false);
    } else {
      setLoading(true);
    }
    const res = await apiFetch<{ ok: boolean; items: NotificationItem[] }>(
      '/api/notifications'
    );
    setLoading(false);
    if (res.ok) {
      const fresh = res.data.items ?? [];
      setItems(fresh);
      setCached('notifications:list', fresh);
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadNotifications();
    });
    return () => {
      cancelled = true;
    };
  }, [loadNotifications]);

  const markAllRead = async () => {
    setMarking(true);
    await apiFetch('/api/notifications', {
      method: 'PATCH',
      body: JSON.stringify({ all: true }),
    });
    setMarking(false);
    setItems((prev) =>
      prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() }))
    );
    await refreshNotificationsCount();
  };

  return (
    <AppShell>
      <div className="px-4 sm:px-6 py-5 border-b border-[#E6E3DC] dark:border-[#24262B] flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Notifications</h1>
          <p className="text-xs text-[#6B6A65] dark:text-[#969691] mt-0.5">
            Social interactions, sign-in alerts, recovery notices, and moderation updates
          </p>
        </div>
        {user && items.some((n) => !n.readAt) && (
          <button
            type="button"
            disabled={marking}
            onClick={markAllRead}
            className="min-h-[38px] px-3 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] whitespace-nowrap"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      {!user ? (
        <div className="p-8 text-center space-y-3">
          <p className="text-sm text-[#6B6A65]">
            Sign in to view your notifications and security alerts.
          </p>
          <Link
            href="/auth"
            className="inline-block px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
          >
            Sign in
          </Link>
        </div>
      ) : loading ? (
        <div className="py-14 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
        </div>
      ) : items.length === 0 ? (
        <div className="py-16 px-6 text-center space-y-2">
          <Bell className="w-6 h-6 mx-auto text-[#8A8983]" />
          <p className="text-sm text-[#6B6A65]">You are all caught up.</p>
        </div>
      ) : (
        <div className="divide-y divide-[#E6E3DC] dark:divide-[#24262B]">
          {items.map((n, index) => {
            const isSecurity = n.type.startsWith('SECURITY_');
            const isMod = n.type.startsWith('MODERATION_') || n.type === 'APPEAL_DECISION';
            const entranceDelay = index < 10 ? index * 0.03 : 0;
            return (
              <motion.div
                key={n.id}
                className={`relative px-4 sm:px-6 py-4 flex items-start gap-3.5 ${
                  !n.readAt ? 'bg-white dark:bg-[#15171A]' : ''
                }`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: DURATION.base, ease: EASE_OUT, delay: entranceDelay }}
              >
                <motion.div
                  aria-hidden="true"
                  className="absolute left-0 top-0 bottom-0 w-[3px] bg-[#1E40AF] dark:bg-[#60A5FA]"
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: n.readAt ? 0 : 1 }}
                  transition={n.readAt ? { duration: DURATION.base, ease: EASE_OUT } : SPRING_SNAPPY}
                />
                <div className="mt-0.5 text-[#575652] dark:text-[#A1A19D] shrink-0">
                  {isSecurity ? (
                    <KeyRound className="w-4 h-4 text-[#1E40AF] dark:text-[#60A5FA]" />
                  ) : isMod ? (
                    <ShieldAlert className="w-4 h-4 text-[#9A3412] dark:text-[#F87171]" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#6B6A65]" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-[#141413] dark:text-[#F2F1ED]">
                      {n.title}
                    </p>
                    <span className="text-xs font-mono text-[#787771] shrink-0 tabular-nums">
                      {formatRelativeTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-[#575652] dark:text-[#A1A19D] leading-relaxed">
                    {n.body}
                  </p>
                  <div className="flex items-center gap-3 pt-1 text-xs">
                    {n.postId && (
                      <Link
                        href={`/post/${n.postId}`}
                        className="text-[#1E40AF] dark:text-[#60A5FA] hover:underline"
                      >
                        View post
                      </Link>
                    )}
                    {isSecurity && (
                      <Link
                        href="/settings"
                        className="text-[#1E40AF] dark:text-[#60A5FA] hover:underline"
                      >
                        Review devices
                      </Link>
                    )}
                    {isMod && (
                      <Link
                        href="/settings"
                        className="text-[#9A3412] dark:text-[#F87171] hover:underline"
                      >
                        Review decision or appeal
                      </Link>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
