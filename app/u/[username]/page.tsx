'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Ban,
  Calendar,
  Flag,
  Globe,
  Loader2,
  MapPin,
  VolumeX,
} from 'lucide-react';
import { AppShell } from '../../../src/components/AppShell';
import { useApp } from '../../../src/components/AppProvider';
import { PostCard } from '../../../src/components/PostCard';
import { ReportModal } from '../../../src/components/ReportModal';
import { apiFetch } from '../../../src/lib/client-api';
import type { HydratedPost } from '../../../src/services/post.service';

interface PublicProfile {
  userId: string;
  publicId: string;
  role: string;
  accountStatus: string;
  joinedAt: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  location: string;
  website: string;
  isPrivate: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  isFollowing: boolean;
  isBlocked: boolean;
  isBlockedBy: boolean;
  isMuted: boolean;
}

type ProfileTab = 'posts' | 'replies' | 'reposts' | 'likes';

export default function UserProfilePage() {
  const params = useParams<{ username: string }>();
  const username = params?.username;
  const { user } = useApp();

  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [tab, setTab] = useState<ProfileTab>('posts');
  const [posts, setPosts] = useState<HydratedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [relBusy, setRelBusy] = useState<string | null>(null);
  const [reportingTarget, setReportingTarget] = useState<{
    type: 'POST' | 'USER';
    postId?: string;
    username?: string;
    label: string;
  } | null>(null);

  const loadProfile = useCallback(async () => {
    if (!username) return;
    setLoading(true);
    setError(null);
    const res = await apiFetch<{ ok: boolean; profile: PublicProfile }>(
      `/api/users/${encodeURIComponent(username)}`
    );
    setLoading(false);
    if (!res.ok || !res.data.profile) {
      setError(res.data.error || 'Account not found.');
      return;
    }
    setProfile(res.data.profile);
  }, [username]);

  const loadPosts = useCallback(async () => {
    if (!username) return;
    setLoadingPosts(true);
    const res = await apiFetch<{ ok: boolean; items: HydratedPost[] }>(
      `/api/posts?author=${encodeURIComponent(username)}&profileTab=${tab}&limit=25`
    );
    setLoadingPosts(false);
    if (res.ok) {
      setPosts(res.data.items ?? []);
    }
  }, [username, tab]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadProfile();
    });
    return () => {
      cancelled = true;
    };
  }, [loadProfile]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadPosts();
    });
    return () => {
      cancelled = true;
    };
  }, [loadPosts]);

  const handleRelation = async (action: 'FOLLOW' | 'BLOCK' | 'MUTE') => {
    if (!profile || !user) return;
    setRelBusy(action);
    const res = await apiFetch<{
      ok: boolean;
      following?: boolean;
      followersCount?: number;
      blocked?: boolean;
      muted?: boolean;
    }>(`/api/users/${encodeURIComponent(profile.username)}/relation`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    setRelBusy(null);

    if (!res.ok) {
      setError(res.data.error || 'Action failed.');
      return;
    }

    setProfile((prev) => {
      if (!prev) return prev;
      if (action === 'FOLLOW') {
        return {
          ...prev,
          isFollowing: Boolean(res.data.following),
          followersCount: res.data.followersCount ?? prev.followersCount,
        };
      }
      if (action === 'BLOCK') {
        return {
          ...prev,
          isBlocked: Boolean(res.data.blocked),
          isFollowing: res.data.blocked ? false : prev.isFollowing,
        };
      }
      return { ...prev, isMuted: Boolean(res.data.muted) };
    });
  };

  const isOwnProfile = Boolean(user && profile && user.userId === profile.userId);

  return (
    <AppShell>
      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
        </div>
      ) : !profile ? (
        <div className="p-10 text-center space-y-3">
          <h1 className="font-display text-2xl font-semibold">Profile not found</h1>
          <p className="text-sm text-[#6B6A65]">{error}</p>
          <Link
            href="/"
            className="inline-block px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
          >
            Back to Public Square
          </Link>
        </div>
      ) : (
        <div>
          {/* Cover Image */}
          <div className="h-36 sm:h-48 w-full bg-[#E6E3DC] dark:bg-[#191C21] overflow-hidden relative">
            {profile.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.coverUrl}
                alt={`${profile.displayName}'s cover`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#EBE8E1] to-[#DCD7CC] dark:from-[#16181D] dark:to-[#1F232B]" />
            )}
          </div>

          {/* Profile Identity Header */}
          <div className="px-4 sm:px-6 pb-6 border-b border-[#E6E3DC] dark:border-[#24262B]">
            <div className="flex flex-wrap items-end justify-between gap-4 -mt-10 sm:-mt-12 mb-4">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-4 border-[#FAF9F6] dark:border-[#0D0E10] bg-[#E6E3DC] dark:bg-[#23262D] flex items-center justify-center text-lg font-display font-semibold">
                {profile.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={profile.avatarUrl}
                    alt={profile.displayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>
                    {profile.displayName
                      .split(' ')
                      .map((s) => s[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase()}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-12 sm:pt-0">
                {isOwnProfile ? (
                  <Link
                    href="/settings"
                    className="min-h-[40px] px-4 inline-flex items-center rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22] text-xs font-semibold"
                  >
                    Edit Profile & Security
                  </Link>
                ) : user ? (
                  <>
                    <button
                      type="button"
                      disabled={Boolean(relBusy) || profile.isBlocked}
                      onClick={() => handleRelation('FOLLOW')}
                      className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold transition-colors ${
                        profile.isFollowing
                          ? 'border border-[#D8D4CB] dark:border-[#2E3138] hover:bg-[#EFECE6] dark:hover:bg-[#1C1E22]'
                          : 'bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10]'
                      }`}
                    >
                      {profile.isFollowing ? 'Following' : 'Follow'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(relBusy)}
                      onClick={() => handleRelation('MUTE')}
                      aria-label={profile.isMuted ? 'Unmute user' : 'Mute user'}
                      className={`min-h-[40px] px-3 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] text-xs font-medium inline-flex items-center gap-1.5 ${
                        profile.isMuted ? 'text-[#1E40AF] dark:text-[#60A5FA]' : ''
                      }`}
                    >
                      <VolumeX className="w-3.5 h-3.5" />
                      <span>{profile.isMuted ? 'Muted' : 'Mute'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(relBusy)}
                      onClick={() => handleRelation('BLOCK')}
                      aria-label={profile.isBlocked ? 'Unblock user' : 'Block user'}
                      className={`min-h-[40px] px-3 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] text-xs font-medium inline-flex items-center gap-1.5 ${
                        profile.isBlocked ? 'text-[#9A3412] dark:text-[#F87171]' : ''
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>{profile.isBlocked ? 'Blocked' : 'Block'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setReportingTarget({
                          type: 'USER',
                          username: profile.username,
                          label: `@${profile.username}`,
                        })
                      }
                      aria-label={`Report @${profile.username}`}
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] hover:text-[#9A3412]"
                    >
                      <Flag className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <h1 className="font-display text-2xl font-semibold text-[#141413] dark:text-[#F2F1ED]">
                  {profile.displayName}
                </h1>
                <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
                  @{profile.username}
                  {profile.role !== 'USER' ? ` · ${profile.role}` : ''}
                  {profile.isPrivate ? ' · Private Account' : ''}
                </p>
              </div>

              {profile.bio && (
                <p className="text-sm leading-relaxed text-[#262522] dark:text-[#E2E1DC] max-w-prose">
                  {profile.bio}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B6A65] dark:text-[#969691] pt-1">
                {profile.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{profile.location}</span>
                  </span>
                )}
                {profile.website && (
                  <a
                    href={profile.website}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1 text-[#1E40AF] dark:text-[#60A5FA] hover:underline"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>{profile.website.replace(/^https?:\/\//, '')}</span>
                  </a>
                )}
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>
                    Joined{' '}
                    {new Date(profile.joinedAt).toLocaleDateString('en-US', {
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                </span>
              </div>

              <div className="flex items-center gap-5 pt-2 text-xs tabular-nums">
                <span>
                  <strong className="font-semibold text-[#141413] dark:text-white">
                    {profile.followingCount}
                  </strong>{' '}
                  <span className="text-[#6B6A65] dark:text-[#969691]">Following</span>
                </span>
                <span>
                  <strong className="font-semibold text-[#141413] dark:text-white">
                    {profile.followersCount}
                  </strong>{' '}
                  <span className="text-[#6B6A65] dark:text-[#969691]">Followers</span>
                </span>
                <span>
                  <strong className="font-semibold text-[#141413] dark:text-white">
                    {profile.postsCount}
                  </strong>{' '}
                  <span className="text-[#6B6A65] dark:text-[#969691]">Posts</span>
                </span>
              </div>
            </div>
          </div>

          {/* Profile Tabs */}
          <div
            role="tablist"
            aria-label="Profile sections"
            className="px-4 sm:px-6 flex items-center gap-6 border-b border-[#E6E3DC] dark:border-[#24262B] overflow-x-auto"
          >
            {(
              [
                { id: 'posts', label: 'Posts' },
                { id: 'replies', label: 'Replies' },
                { id: 'reposts', label: 'Reposts' },
                { id: 'likes', label: 'Likes' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`py-3 text-sm whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  tab === t.id
                    ? 'border-[#141413] dark:border-[#F2F1ED] font-semibold text-[#141413] dark:text-white'
                    : 'border-transparent text-[#6B6A65] dark:text-[#969691] hover:text-[#141413] dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {profile.isBlocked ? (
            <div className="py-12 px-6 text-center text-sm text-[#6B6A65]">
              You have blocked @{profile.username}. Unblock them to view their public posts.
            </div>
          ) : loadingPosts ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
            </div>
          ) : posts.length === 0 ? (
            <div className="py-12 px-6 text-center text-sm text-[#6B6A65]">
              No {tab} to display yet.
            </div>
          ) : (
            posts.map((p) => (
              <PostCard
                key={p.id}
                post={p}
                onReport={(target) =>
                  setReportingTarget({
                    type: 'POST',
                    postId: target.id,
                    label: `@${target.author.username}'s post`,
                  })
                }
                onUpdated={(u) =>
                  setPosts((prev) => prev.map((x) => (x.id === u.id ? u : x)))
                }
                onDeleted={(deletedId) =>
                  setPosts((prev) => prev.filter((x) => x.id !== deletedId))
                }
              />
            ))
          )}
        </div>
      )}

      {reportingTarget && (
        <ReportModal
          targetType={reportingTarget.type}
          targetPostId={reportingTarget.postId}
          targetUsername={reportingTarget.username}
          targetLabel={reportingTarget.label}
          onClose={() => setReportingTarget(null)}
        />
      )}
    </AppShell>
  );
}
