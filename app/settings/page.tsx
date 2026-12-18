'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Download,
  Loader2,
  Monitor,
  Scale,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { AppShell } from '../../src/components/AppShell';
import { useApp } from '../../src/components/AppProvider';
import { apiFetch } from '../../src/lib/client-api';
import { motion, AnimatePresence } from 'motion/react';
import {
  DURATION,
  EASE_OUT,
  SPRING_SNAPPY,
} from '../../src/lib/motion-tokens';

interface SecurityOverview {
  currentSessionId: string;
  currentDeviceId: string;
  devices: Array<{
    id: string;
    deviceType: string;
    deviceName: string;
    platform: string;
    browser: string;
    isTrusted: boolean;
    lastSeenAt: string;
    revokedAt: string | null;
    revokedReason: string | null;
  }>;
  sessions: Array<{
    id: string;
    deviceId: string;
    sessionType: string;
    ipAddress: string;
    expiresAt: string;
    revokedAt: string | null;
    revokedReason: string | null;
    createdAt: string;
  }>;
  loginHistory: Array<{
    id: string;
    category: string;
    eventType: string;
    ipAddress: string;
    createdAt: string;
  }>;
  moderationHistory: Array<{
    id: string;
    actionType: string;
    policyClause: string;
    publicExplanation: string;
    durationHours: number | null;
    createdAt: string;
  }>;
  appeals: Array<{
    id: string;
    moderationActionId: string;
    statement: string;
    status: string;
    decisionExplanation: string | null;
    createdAt: string;
  }>;
}

type SettingsTab = 'profile' | 'privacy' | 'devices' | 'moderation' | 'data';

export default function SettingsPage() {
  const router = useRouter();
  const { user, refreshAuth } = useApp();
  const [tab, setTab] = useState<SettingsTab>('profile');

  const tabRefs = useRef<Map<SettingsTab, HTMLButtonElement>>(new Map());
  useEffect(() => {
    if (tab) tabRefs.current.get(tab)?.scrollIntoView({ inline: 'nearest' });
  }, [tab]);

  // Profile & preferences state
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [website, setWebsite] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [allowMentions, setAllowMentions] = useState<'EVERYONE' | 'FOLLOWING' | 'NONE'>('EVERYONE');
  const [notifyFollows, setNotifyFollows] = useState(true);
  const [notifyLikes, setNotifyLikes] = useState(true);
  const [notifyReplies, setNotifyReplies] = useState(true);
  const [notifyReposts, setNotifyReposts] = useState(true);
  const [notifyMentions, setNotifyMentions] = useState(true);

  const [security, setSecurity] = useState<SecurityOverview | null>(null);
  const [loadingSec, setLoadingSec] = useState(false);

  const [appealTargetId, setAppealTargetId] = useState<string | null>(null);
  const [appealText, setAppealText] = useState('');

  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.profile) return;
    const p = user.profile;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setDisplayName(p.displayName);
      setBio(p.bio);
      setLocation(p.location);
      setWebsite(p.website);
      setIsPrivate(p.isPrivate);
      setAllowMentions(p.allowMentions);
      setNotifyFollows(p.notifyFollows);
      setNotifyLikes(p.notifyLikes);
      setNotifyReplies(p.notifyReplies);
      setNotifyReposts(p.notifyReposts);
      setNotifyMentions(p.notifyMentions);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const loadSecurity = useCallback(async () => {
    if (!user) return;
    setLoadingSec(true);
    const res = await apiFetch<SecurityOverview & { ok: boolean }>(
      '/api/auth/devices'
    );
    setLoadingSec(false);
    if (res.ok) setSecurity(res.data);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadSecurity();
    });
    return () => {
      cancelled = true;
    };
  }, [user, loadSecurity]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    const res = await apiFetch('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        displayName,
        bio,
        location,
        website,
        isPrivate,
        allowMentions,
        notifyFollows,
        notifyLikes,
        notifyReplies,
        notifyReposts,
        notifyMentions,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.data.error || 'Could not save settings.');
      return;
    }
    await refreshAuth();
    setMessage('Settings updated.');
  };

  const handleRevoke = async (payload: { deviceId?: string; sessionId?: string }) => {
    setError(null);
    setMessage(null);
    const res = await apiFetch('/api/auth/devices', {
      method: 'DELETE',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      setError(res.data.error || 'Unable to revoke.');
      return;
    }
    setMessage('Access revoked.');
    await loadSecurity();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);
    if (newPassword.length < 10) {
      setPasswordError('New password must be at least 10 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }
    setChangingPassword(true);
    try {
      const res = await apiFetch('/api/auth/password/change', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res.ok) {
        setPasswordError(res.data.error || 'Unable to change password.');
        return;
      }
      setPasswordSuccess('Password changed. Other devices were signed out.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await loadSecurity();
    } finally {
      setChangingPassword(false);
    }
  };

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealTargetId) return;
    setError(null);
    setMessage(null);
    const res = await apiFetch('/api/appeals', {
      method: 'POST',
      body: JSON.stringify({
        moderationActionId: appealTargetId,
        statement: appealText,
      }),
    });
    if (!res.ok) {
      setError(res.data.error || 'Appeal submission failed.');
      return;
    }
    setAppealTargetId(null);
    setAppealText('');
    setMessage('Appeal submitted for independent human review.');
    await loadSecurity();
  };

  const handleExportData = async () => {
    const res = await apiFetch<Record<string, unknown>>('/api/settings');
    if (!res.ok) {
      setError(res.data.error || 'Export failed.');
      return;
    }
    const blob = new Blob([JSON.stringify(res.data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `project-y-export-${user?.username || 'account'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage('Account data archive downloaded.');
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch('/api/settings', {
      method: 'DELETE',
      body: JSON.stringify({ confirmUsername: deleteConfirm, password: deletePassword }),
    });
    setDeletePassword('');
    if (!res.ok) {
      setError(res.data.error || 'Deletion failed.');
      return;
    }
    await refreshAuth();
    router.push('/');
  };

  if (!user) {
    return (
      <AppShell>
        <div className="p-8 text-center space-y-3">
          <h1 className="font-display text-2xl font-semibold">Account Settings</h1>
          <p className="text-sm text-[#6B6A65]">
            Sign in to manage your profile, sessions, and data.
          </p>
          <Link
            href="/auth"
            className="inline-block px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
          >
            Sign in
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="px-4 sm:px-6 pt-6 pb-3 border-b border-[#E6E3DC] dark:border-[#24262B] space-y-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Account & Security</h1>
          <p className="text-xs text-[#6B6A65] dark:text-[#969691] mt-0.5">
            @{user.username} · {user.emailMasked} · {user.deviceName}
          </p>
        </div>

        <div role="tablist" className="flex items-center gap-5 overflow-x-auto snap-x">
          {(
            [
              { id: 'profile', label: 'Profile' },
              { id: 'privacy', label: 'Privacy & Alerts' },
              { id: 'devices', label: 'Security' },
              { id: 'moderation', label: 'Moderation & Appeals' },
              { id: 'data', label: 'Export & Delete' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              ref={(el) => {
                if (el) tabRefs.current.set(t.id, el);
              }}
              onClick={() => {
                setTab(t.id);
                setError(null);
                setMessage(null);
              }}
              className={`relative min-h-[44px] pb-2.5 text-xs sm:text-sm whitespace-nowrap shrink-0 snap-start transition-colors ${
                tab === t.id
                  ? 'font-semibold text-[#141413] dark:text-white'
                  : 'text-[#6B6A65] dark:text-[#969691]'
              }`}
            >
              {t.label}
              {tab === t.id && (
                <motion.span
                  layoutId="settings-tab-underline"
                  transition={SPRING_SNAPPY}
                  className="absolute left-0 bottom-0 h-0.5 w-full bg-[#141413] dark:bg-[#F2F1ED]"
                />
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-6">
        {message && (
          <p
            role="status"
            className="p-3 rounded-lg bg-[#F0FDF4] dark:bg-[#052E16]/40 border border-[#15803D]/30 text-xs text-[#166534] dark:text-[#86EFAC]"
          >
            {message}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#3B1212]/40 border border-[#9A3412]/30 text-xs text-[#9A3412] dark:text-[#FCA5A5]"
          >
            {error}
          </p>
        )}

        <AnimatePresence mode="wait">
        {tab === 'profile' && (
          <motion.div
            key="profile"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: DURATION.base, ease: EASE_OUT }}
          >
            <form onSubmit={handleSaveSettings} className="space-y-4 max-w-lg">
              <div className="space-y-1.5">
                <label htmlFor="set-display" className="block text-xs font-semibold">
                  Display Name
                </label>
                <input
                  id="set-display"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-sm min-h-[44px]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="set-bio" className="block text-xs font-semibold">
                  Bio (max 280 characters)
                </label>
                <textarea
                  id="set-bio"
                  rows={3}
                  maxLength={280}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-sm min-h-[44px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="set-loc" className="block text-xs font-semibold">
                    Location
                  </label>
                  <input
                    id="set-loc"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-sm min-h-[44px]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="set-web" className="block text-xs font-semibold">
                    Website URL
                  </label>
                  <input
                    id="set-web"
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://example.org"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-sm min-h-[44px]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold min-h-[44px]"
              >
                {saving ? 'Saving...' : 'Save Profile'}
              </button>
            </form>
          </motion.div>
        )}

        {tab === 'privacy' && (
          <motion.div
            key="privacy"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: DURATION.base, ease: EASE_OUT }}
          >
            <form onSubmit={handleSaveSettings} className="space-y-5 max-w-lg">
              <div className="space-y-3">
                <h2 className="font-display text-lg font-semibold">Privacy Controls</h2>
                <label className="flex items-start gap-3 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                    className="mt-1 rounded"
                  />
                  <span>
                    <strong className="block text-xs font-semibold">Private Profile</strong>
                    <span className="text-xs text-[#6B6A65] dark:text-[#969691]">
                      Mark profile as private in public headers. Your email address is never shown publicly regardless of this setting.
                    </span>
                  </span>
                </label>

                <div className="space-y-1.5">
                  <label htmlFor="set-mentions" className="block text-xs font-semibold">
                    Who can mention you
                  </label>
                  <select
                    id="set-mentions"
                    value={allowMentions}
                    onChange={(e) =>
                      setAllowMentions(e.target.value as 'EVERYONE' | 'FOLLOWING' | 'NONE')
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-sm min-h-[44px]"
                  >
                    <option value="EVERYONE">Everyone</option>
                    <option value="FOLLOWING">Accounts you follow</option>
                    <option value="NONE">No one</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2.5 pt-4 border-t border-[#E6E3DC] dark:border-[#24262B]">
                <h2 className="font-display text-lg font-semibold">Notification Preferences</h2>
                {[
                  { label: 'New followers', val: notifyFollows, set: setNotifyFollows },
                  { label: 'Post likes', val: notifyLikes, set: setNotifyLikes },
                  { label: 'Replies to your threads', val: notifyReplies, set: setNotifyReplies },
                  { label: 'Reposts', val: notifyReposts, set: setNotifyReposts },
                  { label: 'Mentions', val: notifyMentions, set: setNotifyMentions },
                ].map((item) => (
                  <label key={item.label} className="flex items-center gap-2.5 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={item.val}
                      onChange={(e) => item.set(e.target.checked)}
                      className="rounded"
                    />
                    <span className="text-xs">{item.label}</span>
                  </label>
                ))}
                <p className="text-xs text-[#6B6A65] dark:text-[#969691] pt-1">
                  Security sign-in and moderation notifications stay active for account protection.
                </p>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold min-h-[44px]"
              >
                {saving ? 'Saving...' : 'Save Preferences'}
              </button>
            </form>
          </motion.div>
        )}

        {tab === 'devices' && (
          <motion.div
            key="devices"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: DURATION.base, ease: EASE_OUT }}
          >
            <div className="space-y-6">
              <section className="space-y-3">
                <h2 className="font-display text-lg font-semibold">
                  Change password
                </h2>
                <form
                  onSubmit={handleChangePassword}
                  className="border-y border-[#E6E3DC] dark:border-[#24262B] py-4 space-y-3 max-w-md"
                >
                  <AnimatePresence>
                    {passwordError && (
                      <motion.p
                        key="password-error"
                        role="alert"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: DURATION.base, ease: EASE_OUT }}
                        className="text-xs font-medium text-[#9A3412] dark:text-[#FCA5A5]"
                      >
                        {passwordError}
                      </motion.p>
                    )}
                    {passwordSuccess && (
                      <motion.p
                        key="password-success"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: DURATION.base, ease: EASE_OUT }}
                        className="text-xs font-medium text-[#166534] dark:text-[#86EFAC]"
                      >
                        {passwordSuccess}
                      </motion.p>
                    )}
                  </AnimatePresence>
                  <div className="space-y-1">
                    <label htmlFor="sec-current-password" className="block text-xs font-semibold">
                      Current password
                    </label>
                    <input
                      id="sec-current-password"
                      type="password"
                      autoComplete="current-password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-lg border border-[#E6E3DC] dark:border-[#24262B] bg-transparent text-base sm:text-sm min-h-[44px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="sec-new-password" className="block text-xs font-semibold">
                      New password
                    </label>
                    <input
                      id="sec-new-password"
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-lg border border-[#E6E3DC] dark:border-[#24262B] bg-transparent text-base sm:text-sm min-h-[44px]"
                    />
                    <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
                      At least 10 characters.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="sec-confirm-password" className="block text-xs font-semibold">
                      Confirm new password
                    </label>
                    <input
                      id="sec-confirm-password"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-lg border border-[#E6E3DC] dark:border-[#24262B] bg-transparent text-base sm:text-sm min-h-[44px]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={changingPassword}
                    className="px-4 py-2 rounded-lg bg-[#1E40AF] text-white text-xs font-semibold hover:bg-[#1E3A8A] disabled:opacity-50 min-h-[44px]"
                  >
                    {changingPassword ? 'Changing…' : 'Change password'}
                  </button>
                </form>
              </section>

              {loadingSec || !security ? (
                <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
              ) : (
                <>
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="font-display text-lg font-semibold">
                        Registered Devices
                      </h2>
                    </div>
                    <div className="divide-y divide-[#E6E3DC] dark:divide-[#24262B] border-y border-[#E6E3DC] dark:border-[#24262B]">
                      <AnimatePresence>
                        {security.devices.map((d) => (
                          <motion.div
                            key={d.id}
                            layout
                            exit={{ opacity: 0, x: -12 }}
                            transition={{ duration: DURATION.base }}
                            className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                          >
                              <div className="flex items-start gap-3">
                                {d.platform === 'iOS' || d.platform === 'Android' ? (
                                  <Smartphone className="w-4 h-4 mt-0.5 text-[#6B6A65]" />
                                ) : (
                                  <Monitor className="w-4 h-4 mt-0.5 text-[#6B6A65]" />
                                )}
                                <div>
                                  <p className="text-sm font-semibold">
                                    {d.deviceName}
                                    {d.id === security.currentDeviceId ? ' (This device)' : ''}
                                  </p>
                                  <AnimatePresence mode="wait">
                                    <motion.p
                                      key={d.revokedAt ? `revoked:${d.revokedReason || 'revoked'}` : 'active'}
                                      initial={{ opacity: 0 }}
                                      animate={{ opacity: 1 }}
                                      exit={{ opacity: 0 }}
                                      transition={{ duration: DURATION.base, ease: EASE_OUT }}
                                      className="text-xs text-[#6B6A65] dark:text-[#969691]"
                                    >
                                      {d.browser} · {d.platform} ·{' '}
                                      {d.revokedAt ? `Revoked (${d.revokedReason || 'revoked'})` : 'Active'}
                                    </motion.p>
                                  </AnimatePresence>
                                </div>
                              </div>
                              {!d.revokedAt && d.id !== security.currentDeviceId && (
                                <button
                                  type="button"
                                  onClick={() => handleRevoke({ deviceId: d.id })}
                                  className="px-3 py-1.5 rounded-lg border border-[#9A3412]/40 text-xs font-semibold text-[#9A3412] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#3B1212]/40 min-h-[44px]"
                                >
                                  Revoke Device
                                </button>
                              )}
                          </motion.div>
                        ))}
                        </AnimatePresence>
                      </div>
                    </section>

                    <section className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <h2 className="font-display text-lg font-semibold">
                          Active Sessions
                        </h2>
                      </div>
                      <div className="divide-y divide-[#E6E3DC] dark:divide-[#24262B] border-y border-[#E6E3DC] dark:border-[#24262B]">
                        <AnimatePresence>
                          {security.sessions.map((s) => (
                            <motion.div
                              key={s.id}
                              layout
                              exit={{ opacity: 0, x: -12 }}
                              transition={{ duration: DURATION.base }}
                              className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="flex items-start gap-3">
                                <div>
                                  <p className="text-sm font-semibold">
                                    {s.sessionType.replace(/_/g, ' ')}
                                    {s.id === security.currentSessionId ? ' (This session)' : ''}
                                  </p>
                                  <AnimatePresence mode="wait">
                                    <motion.p
                                      key={
                                        s.revokedAt
                                          ? `revoked:${s.revokedReason || 'revoked'}`
                                          : 'active'
                                      }
                                      initial={{ opacity: 0 }}
                                      animate={{ opacity: 1 }}
                                      exit={{ opacity: 0 }}
                                      transition={{ duration: DURATION.base, ease: EASE_OUT }}
                                      className="text-xs text-[#6B6A65] dark:text-[#969691]"
                                    >
                                      {s.ipAddress} ·{' '}
                                      {new Date(s.createdAt).toLocaleString()} ·{' '}
                                      {s.revokedAt
                                        ? `Revoked (${s.revokedReason || 'revoked'})`
                                        : 'Active'}
                                    </motion.p>
                                  </AnimatePresence>
                                </div>
                              </div>
                              {!s.revokedAt && s.id !== security.currentSessionId && (
                                <button
                                  type="button"
                                  onClick={() => handleRevoke({ sessionId: s.id })}
                                  className="px-3 py-1.5 rounded-lg border border-[#9A3412]/40 text-xs font-semibold text-[#9A3412] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#3B1212]/40 min-h-[44px]"
                                >
                                  Revoke Session
                                </button>
                              )}
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    </div>
                  </section>

                  <section className="space-y-3">
                    <h2 className="font-display text-lg font-semibold">
                      Security & Login Audit History
                    </h2>
                    <div className="divide-y divide-[#ECEAE4] dark:divide-[#1F2126] text-xs">
                      {security.loginHistory.map((ev) => (
                        <div
                          key={ev.id}
                          className="py-2.5 flex flex-wrap items-baseline justify-between gap-2"
                        >
                          <span className="font-medium text-[#141413] dark:text-[#F2F1ED]">
                            {ev.eventType.replace(/_/g, ' ')}
                          </span>
                          <span className="font-mono text-[#787771] tabular-nums">
                            {ev.ipAddress} · {new Date(ev.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              )}
            </div>
          </motion.div>
        )}

        {tab === 'moderation' && (
          <motion.div
            key="moderation"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: DURATION.base, ease: EASE_OUT }}
          >
            <div className="space-y-6">
              <div className="space-y-2">
                <h2 className="font-display text-lg font-semibold">
                  Account Moderation History & Appeals
                </h2>
                <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
                  Current account status: <strong>{user.accountStatus}</strong>. Every human
                  moderation action includes a cited policy clause and an appeal path.
                </p>
              </div>

              {!security || security.moderationHistory.length === 0 ? (
                <div className="p-5 rounded-xl border border-[#E6E3DC] dark:border-[#262930] bg-white dark:bg-[#15171A] text-sm text-[#575652] dark:text-[#A1A19D] flex items-center gap-3">
                  <Scale className="w-5 h-5 text-[#15803D] shrink-0" />
                  <span>Your account is in good standing with zero moderation actions.</span>
                </div>
              ) : (
                <div className="space-y-4">
                  {security.moderationHistory.map((m) => {
                    const existingAppeal = security.appeals.find(
                      (a) => a.moderationActionId === m.id
                    );
                    return (
                      <div
                        key={m.id}
                        className="p-5 rounded-xl border border-[#E6E3DC] dark:border-[#262930] bg-white dark:bg-[#15171A] space-y-3"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-[#9A3412] dark:text-[#FCA5A5]">
                            {m.actionType.replace(/_/g, ' ')}
                          </span>
                          <span className="text-xs font-mono text-[#787771]">
                            {new Date(m.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-[#141413] dark:text-[#F2F1ED]">
                          {m.policyClause}
                        </p>
                        <p className="text-sm text-[#3F3E3B] dark:text-[#D5D4CF]">
                          {m.publicExplanation}
                        </p>

                        {existingAppeal ? (
                          <div className="pt-3 border-t border-[#ECEAE4] dark:border-[#22252B] text-xs space-y-1">
                            <p className="font-semibold">
                              Appeal status: {existingAppeal.status.replace(/_/g, ' ')}
                            </p>
                            <p className="text-[#6B6A65] dark:text-[#969691]">
                              Your statement: {existingAppeal.statement}
                            </p>
                            {existingAppeal.decisionExplanation && (
                              <p className="text-[#141413] dark:text-[#F2F1ED]">
                                Reviewer explanation: {existingAppeal.decisionExplanation}
                              </p>
                            )}
                          </div>
                        ) : appealTargetId === m.id ? (
                          <form onSubmit={handleSubmitAppeal} className="pt-3 border-t border-[#ECEAE4] dark:border-[#22252B] space-y-2.5">
                            <label htmlFor={`appeal-${m.id}`} className="block text-xs font-semibold">
                              Explain why this decision should be overturned
                            </label>
                            <textarea
                              id={`appeal-${m.id}`}
                              rows={3}
                              required
                              value={appealText}
                              onChange={(e) => setAppealText(e.target.value)}
                              className="w-full p-3 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-[#FAF9F6] dark:bg-[#0D0E10] text-sm min-h-[44px]"
                            />
                            <div className="flex gap-2">
                              <button
                                type="submit"
                                className="px-4 py-2 rounded-lg bg-[#1E40AF] text-white text-xs font-semibold min-h-[44px]"
                              >
                                Submit Appeal
                              </button>
                              <button
                                type="button"
                                onClick={() => setAppealTargetId(null)}
                                className="px-4 py-2 rounded-lg border border-[#D8D4CB] text-xs min-h-[44px]"
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setAppealTargetId(m.id)}
                            className="text-xs font-semibold text-[#1E40AF] dark:text-[#60A5FA] hover:underline min-h-[44px]"
                          >
                            Submit Human Appeal
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}

        {tab === 'data' && (
          <motion.div
            key="data"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: DURATION.base, ease: EASE_OUT }}
          >
            <div className="space-y-8 max-w-lg">
              <section className="space-y-3">
                <h2 className="font-display text-lg font-semibold">
                  Export Your Data Archive
                </h2>
                <p className="text-xs text-[#575652] dark:text-[#A1A19D] leading-relaxed">
                  Download a structured JSON archive containing your profile, posts,
                  bookmarks, registered devices, security logs, and moderation history.
                </p>
                <button
                  type="button"
                  onClick={handleExportData}
                  className="px-4 py-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] text-xs font-semibold inline-flex items-center gap-2 min-h-[44px]"
                >
                  <Download className="w-4 h-4" />
                  <span>Download JSON Export</span>
                </button>
              </section>

              <section className="pt-6 border-t border-[#E6E3DC] dark:border-[#24262B] space-y-3">
                <h2 className="font-display text-lg font-semibold text-[#9A3412] dark:text-[#FCA5A5]">
                  Delete Account Permanently
                </h2>
                <p className="text-xs text-[#575652] dark:text-[#A1A19D] leading-relaxed">
                  Permanently erases your account, profile, posts, devices,
                  and sessions with full relational cascade and
                  counter reconciliation. This action cannot be undone.
                </p>
                <form onSubmit={handleDeleteAccount} className="space-y-3">
                  <label htmlFor="delete-confirm" className="block text-xs font-semibold">
                    Type <code>{user.username}</code> to confirm permanent deletion
                  </label>
                  <input
                    id="delete-confirm"
                    type="text"
                    required
                    value={deleteConfirm}
                    onChange={(e) => setDeleteConfirm(e.target.value)}
                    placeholder={user.username}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#9A3412]/40 bg-white dark:bg-[#15171A] text-sm min-h-[44px]"
                  />
                  <div className="space-y-1">
                    <label htmlFor="delete-password" className="block text-xs font-semibold">
                      Current password
                    </label>
                    <input
                      id="delete-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#9A3412]/40 bg-white dark:bg-[#15171A] text-base sm:text-sm min-h-[44px]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2.5 rounded-lg bg-[#9A3412] hover:bg-[#7C2D12] text-white text-xs font-semibold inline-flex items-center gap-2 min-h-[44px]"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete My Account Permanently</span>
                  </button>
                </form>
              </section>
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </div>
    </AppShell>
  );
}
