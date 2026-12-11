'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { apiFetch } from '../lib/client-api';
import { invalidateCache } from '../lib/client-cache';

export interface SessionUser {
  userId: string;
  publicId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  accountStatus: string;
  suspendedUntil: string | null;
  suspensionReason: string | null;
  walletAddressMasked: string;
  sessionId: string;
  deviceId: string;
  deviceName: string;
  profile?: {
    username: string;
    displayName: string;
    bio: string;
    avatarUrl: string | null;
    coverUrl: string | null;
    location: string;
    website: string;
    isPrivate: boolean;
    allowMentions: 'EVERYONE' | 'FOLLOWING' | 'NONE';
    notifyFollows: boolean;
    notifyLikes: boolean;
    notifyReplies: boolean;
    notifyReposts: boolean;
    notifyMentions: boolean;
    notifySecurity: boolean;
    notifyModeration: boolean;
    followersCount: number;
    followingCount: number;
    postsCount: number;
  } | null;
}

interface AppContextValue {
  user: SessionUser | null;
  loadingAuth: boolean;
  unreadNotifications: number;
  theme: 'light' | 'dark';
  isOnline: boolean;
  toggleTheme: () => void;
  refreshAuth: () => Promise<void>;
  refreshNotificationsCount: () => Promise<void>;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue>({
  user: null,
  loadingAuth: true,
  unreadNotifications: 0,
  theme: 'light',
  isOnline: true,
  toggleTheme: () => {},
  refreshAuth: async () => {},
  refreshNotificationsCount: async () => {},
  logout: async () => {},
});

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [isOnline, setIsOnline] = useState(true);

  const refreshNotificationsCount = useCallback(async () => {
    const res = await apiFetch<{ unreadCount: number }>('/api/notifications');
    if (res.ok) {
      setUnreadNotifications(res.data.unreadCount ?? 0);
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    setLoadingAuth(true);
    const res = await apiFetch<{ authenticated: boolean; user: SessionUser | null }>(
      '/api/auth/me'
    );
    if (res.ok && res.data.authenticated && res.data.user) {
      setUser(res.data.user);
      const nRes = await apiFetch<{ unreadCount: number }>('/api/notifications');
      if (nRes.ok) setUnreadNotifications(nRes.data.unreadCount ?? 0);
    } else {
      setUser(null);
      setUnreadNotifications(0);
    }
    setLoadingAuth(false);
  }, []);

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/me', { method: 'DELETE' });
    invalidateCache();
    setUser(null);
    setUnreadNotifications(0);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void refreshAuth();
    });
    return () => {
      cancelled = true;
    };
  }, [refreshAuth]);

  useEffect(() => {
    let cancelled = false;
    const saved =
      typeof window !== 'undefined' ? window.localStorage.getItem('projecty_theme') : null;
    const initial: 'light' | 'dark' =
      saved === 'dark' || saved === 'light'
        ? saved
        : typeof window !== 'undefined' &&
            window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    document.documentElement.classList.toggle('dark', initial === 'dark');
    queueMicrotask(() => {
      if (!cancelled) setTheme(initial);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    queueMicrotask(() => {
      if (!cancelled) setIsOnline(navigator.onLine);
    });
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        window.localStorage.setItem('projecty_theme', next);
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  return (
    <AppContext.Provider
      value={{
        user,
        loadingAuth,
        unreadNotifications,
        theme,
        isOnline,
        toggleTheme,
        refreshAuth,
        refreshNotificationsCount,
        logout,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
