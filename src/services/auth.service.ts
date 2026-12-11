import crypto from 'node:crypto';
import { and, desc, eq, gt, isNull, lte } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { db } from '../db/index.ts';
import { devices, profiles, sessions, users, walletChallenges } from '../db/schema.ts';
import {
  computeDeviceFingerprintHash,
  generateOpaqueToken,
  generatePublicId,
  hmacHash,
} from '../lib/security/crypto.ts';
import {
  buildWalletSignInMessage,
  isValidSolanaAddress,
  maskWalletAddress,
  verifySolanaSignature,
} from '../lib/security/solana.ts';
import { validateUsername, type AccountStatus, type UserRole } from '../lib/domain/policy.ts';
import { createNotification, recordAuditLog } from './audit.service.ts';
import { getWalletBan } from './safety.service.ts';

export const SESSION_COOKIE_NAME = 'projecty_session';
export const CSRF_COOKIE_NAME = 'projecty_csrf';

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_ACTIVE_SESSIONS_PER_USER = 5;
const WALLET_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const REGISTRATION_WINDOW_MS = 15 * 60 * 1000;

export interface AuthenticatedContext {
  userId: string;
  publicId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  suspendedUntil: Date | null;
  suspensionReason: string | null;
  walletAddressMasked: string;
  sessionId: string;
  deviceId: string;
  deviceName: string;
}

export function extractRequestMeta(req: NextRequest): {
  ipAddress: string;
  userAgent: string;
  browser: string;
  platform: string;
} {
  const forwarded = req.headers.get('x-forwarded-for');
  const ipAddress = forwarded
    ? forwarded.split(',')[0].trim()
    : req.headers.get('x-real-ip') || '127.0.0.1';
  const userAgent = req.headers.get('user-agent') || 'Unknown Browser';

  let browser = 'Web Browser';
  if (/Edg\//i.test(userAgent)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(userAgent) && !/Chromium/i.test(userAgent)) browser = 'Chrome';
  else if (/Firefox\//i.test(userAgent)) browser = 'Firefox';
  else if (/Safari\//i.test(userAgent) && !/Chrome/i.test(userAgent)) browser = 'Safari';

  let platform = 'Desktop';
  if (/iPhone|iPad|iOS/i.test(userAgent)) platform = 'iOS';
  else if (/Android/i.test(userAgent)) platform = 'Android';
  else if (/Mac OS X/i.test(userAgent)) platform = 'macOS';
  else if (/Windows/i.test(userAgent)) platform = 'Windows';
  else if (/Linux/i.test(userAgent)) platform = 'Linux';

  return { ipAddress, userAgent, browser, platform };
}

export function verifyCsrfToken(req: NextRequest): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  // Always validate Origin header when present to block cross-site state mutations
  const origin = req.headers.get('origin');
  if (origin) {
    const allowedHosts = new Set<string>();
    const host = req.headers.get('host');
    const fwdHost = req.headers.get('x-forwarded-host');
    if (host) allowedHosts.add(host.toLowerCase());
    if (fwdHost) allowedHosts.add(fwdHost.split(',')[0].trim().toLowerCase());
    if (process.env.APP_URL) {
      try {
        allowedHosts.add(new URL(process.env.APP_URL).host.toLowerCase());
      } catch {
        // Ignore malformed APP_URL
      }
    }
    try {
      const parsedOrigin = new URL(origin);
      if (allowedHosts.size > 0 && !allowedHosts.has(parsedOrigin.host.toLowerCase())) {
        return false;
      }
    } catch {
      return false;
    }
  }

  const hasSessionCookie = Boolean(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!hasSessionCookie) return true;

  const cookieCsrf = req.cookies.get(CSRF_COOKIE_NAME)?.value;
  const headerCsrf = req.headers.get('x-csrf-token');
  if (!cookieCsrf || !headerCsrf) {
    return false;
  }

  const expected = Buffer.from(cookieCsrf, 'utf8');
  const actual = Buffer.from(headerCsrf, 'utf8');
  if (expected.length !== actual.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, actual);
}

export async function setSessionCookies(
  rawSessionToken: string,
  rawCsrfToken: string,
  expiresAt: Date
): Promise<void> {
  const cookieStore = await cookies();
  const isProd = process.env.NODE_ENV === 'production';

  cookieStore.set(SESSION_COOKIE_NAME, rawSessionToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });

  cookieStore.set(CSRF_COOKIE_NAME, rawCsrfToken, {
    httpOnly: false, // Readable by same-origin JS for X-CSRF-Token header
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export async function clearSessionCookies(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(CSRF_COOKIE_NAME);
}

export async function createSessionRecord(params: {
  userId: string;
  deviceId: string;
  ipAddress: string;
  userAgent: string;
}) {
  const rawToken = generateOpaqueToken(32);
  const rawCsrf = generateOpaqueToken(24);
  const tokenHash = hmacHash(rawToken, 'session_token');
  const csrfTokenHash = hmacHash(rawCsrf, 'csrf_token');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  // Enforce simultaneous session cap by revoking oldest active sessions beyond limit
  const activeSessions = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, params.userId),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date())
      )
    )
    .orderBy(desc(sessions.createdAt));

  if (activeSessions.length >= MAX_ACTIVE_SESSIONS_PER_USER) {
    const toRevoke = activeSessions.slice(MAX_ACTIVE_SESSIONS_PER_USER - 1);
    for (const old of toRevoke) {
      await db
        .update(sessions)
        .set({
          revokedAt: new Date(),
          revokedReason: 'SESSION_LIMIT_EXCEEDED',
        })
        .where(eq(sessions.id, old.id));
    }
  }

  const [created] = await db
    .insert(sessions)
    .values({
      userId: params.userId,
      deviceId: params.deviceId,
      tokenHash,
      csrfTokenHash,
      sessionType: 'WALLET',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      expiresAt,
    })
    .returning();

  return { session: created, rawToken, rawCsrf, expiresAt };
}

export async function getAuthenticatedSession(
  req?: NextRequest
): Promise<AuthenticatedContext | null> {
  try {
    let rawToken: string | undefined;
    if (req) {
      rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    } else {
      const cookieStore = await cookies();
      rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    }
    if (!rawToken) return null;

    const tokenHash = hmacHash(rawToken, 'session_token');
    const now = new Date();

    const rows = await db
      .select({
        session: sessions,
        user: users,
        profile: profiles,
        device: devices,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .innerJoin(profiles, eq(users.id, profiles.userId))
      .innerJoin(devices, eq(sessions.deviceId, devices.id))
      .where(
        and(
          eq(sessions.tokenHash, tokenHash),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now),
          isNull(devices.revokedAt),
          isNull(users.deletedAt)
        )
      )
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    // Auto-lift expired temporary suspensions/restrictions cleanly
    let effectiveStatus = row.user.accountStatus as AccountStatus;
    if (
      (effectiveStatus === 'SUSPENDED' || effectiveStatus === 'RESTRICTED') &&
      row.user.suspendedUntil &&
      row.user.suspendedUntil <= now
    ) {
      effectiveStatus = 'ACTIVE';
      await db
        .update(users)
        .set({ accountStatus: 'ACTIVE', suspendedUntil: null, updatedAt: now })
        .where(eq(users.id, row.user.id));
    }

    // Update lastActiveAt periodically (throttled to >5m intervals to reduce writes)
    if (now.getTime() - row.session.lastActiveAt.getTime() > 5 * 60 * 1000) {
      await db
        .update(sessions)
        .set({ lastActiveAt: now })
        .where(eq(sessions.id, row.session.id));
      await db
        .update(devices)
        .set({ lastSeenAt: now })
        .where(eq(devices.id, row.device.id));
    }

    return {
      userId: row.user.id,
      publicId: row.user.publicId,
      username: row.profile.username,
      displayName: row.profile.displayName,
      avatarUrl: row.profile.avatarUrl,
      role: row.user.role as UserRole,
      accountStatus: effectiveStatus,
      suspendedUntil: row.user.suspendedUntil,
      suspensionReason: row.user.suspensionReason,
      walletAddressMasked: row.user.walletAddress ? maskWalletAddress(row.user.walletAddress) : '',
      sessionId: row.session.id,
      deviceId: row.device.id,
      deviceName: row.device.deviceName,
    };
  } catch (error) {
    console.error('Session lookup error:', error);
    return null;
  }
}


function adminWallets(): Set<string> {
  return new Set(
    (process.env.ADMIN_WALLET_ADDRESSES ?? '')
      .split(',')
      .map((a) => a.trim())
      .filter((a) => isValidSolanaAddress(a))
  );
}

function resolveSignInDomain(req: NextRequest): { domain: string; uri: string } {
  if (process.env.APP_URL) {
    try {
      const url = new URL(process.env.APP_URL);
      return { domain: url.host, uri: url.origin };
    } catch {
      // Fall through to the request host
    }
  }
  return { domain: req.nextUrl.host, uri: req.nextUrl.origin };
}

export async function createWalletChallenge(params: {
  req: NextRequest;
  walletAddress: string;
}): Promise<{ ok: boolean; error?: string; challengeId?: string; message?: string }> {
  const walletAddress = params.walletAddress.trim();
  if (!isValidSolanaAddress(walletAddress)) {
    return { ok: false, error: 'Invalid Solana wallet address.' };
  }

  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + WALLET_CHALLENGE_TTL_MS);
  const { domain, uri } = resolveSignInDomain(params.req);
  const message = buildWalletSignInMessage({
    domain,
    uri,
    address: walletAddress,
    nonce: generateOpaqueToken(16),
    issuedAt,
    expiresAt,
  });

  const [challenge] = await db
    .insert(walletChallenges)
    .values({ walletAddress, message, expiresAt })
    .returning({ id: walletChallenges.id });

  return { ok: true, challengeId: challenge.id, message };
}

async function findOrCreateWalletDevice(userId: string, userAgent: string, browser: string, platform: string) {
  const fingerprintHash = computeDeviceFingerprintHash(userAgent, platform);
  const [existing] = await db
    .select({ id: devices.id })
    .from(devices)
    .where(and(eq(devices.userId, userId), eq(devices.fingerprintHash, fingerprintHash), isNull(devices.revokedAt)))
    .limit(1);
  if (existing) return existing.id;

  const [created] = await db
    .insert(devices)
    .values({
      userId,
      deviceType: 'WALLET',
      deviceName: `${browser} on ${platform}`,
      platform: platform.slice(0, 40),
      browser: browser.slice(0, 40),
      fingerprintHash,
      isTrusted: true,
    })
    .returning({ id: devices.id });
  return created.id;
}

async function issueWalletSession(params: {
  userId: string;
  walletAddress: string;
  req: NextRequest;
  eventType: 'WALLET_SIGN_IN' | 'WALLET_ACCOUNT_CREATED';
}) {
  const { ipAddress, userAgent, browser, platform } = extractRequestMeta(params.req);

  if (adminWallets().has(params.walletAddress)) {
    await db.update(users).set({ role: 'ADMIN', updatedAt: new Date() }).where(eq(users.id, params.userId));
  }

  const deviceId = await findOrCreateWalletDevice(params.userId, userAgent, browser, platform);
  const session = await createSessionRecord({ userId: params.userId, deviceId, ipAddress, userAgent });

  await recordAuditLog({
    actorUserId: params.userId,
    targetUserId: params.userId,
    category: 'AUTH',
    eventType: params.eventType,
    ipAddress,
    userAgent,
    metadata: { deviceId, wallet: maskWalletAddress(params.walletAddress) },
  });

  return session;
}

export type WalletVerifyResult =
  | { status: 'SIGNED_IN'; rawToken: string; rawCsrf: string; expiresAt: Date }
  | { status: 'REGISTRATION_REQUIRED'; registrationToken: string }
  | { status: 'REJECTED'; httpStatus: 400 | 401 | 403; error: string };

export async function verifyWalletChallenge(params: {
  req: NextRequest;
  challengeId: string;
  signature: Uint8Array;
}): Promise<WalletVerifyResult> {
  const now = new Date();
  // Atomic single use: only one request can consume a challenge.
  const [challenge] = await db
    .update(walletChallenges)
    .set({ verifiedAt: now })
    .where(
      and(
        eq(walletChallenges.id, params.challengeId),
        isNull(walletChallenges.verifiedAt),
        gt(walletChallenges.expiresAt, now)
      )
    )
    .returning();

  if (!challenge) {
    return { status: 'REJECTED', httpStatus: 401, error: 'Sign-in request expired or already used. Please try again.' };
  }
  if (!verifySolanaSignature(challenge.walletAddress, challenge.message, params.signature)) {
    return { status: 'REJECTED', httpStatus: 401, error: 'Wallet signature could not be verified.' };
  }

  const ban = await getWalletBan(challenge.walletAddress);
  if (ban?.reason === 'CSAM') {
    return { status: 'REJECTED', httpStatus: 403, error: 'This wallet is permanently banned from Project y.' };
  }

  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.walletAddress, challenge.walletAddress), isNull(users.deletedAt)))
    .limit(1);

  if (user) {
    await db.update(walletChallenges).set({ consumedAt: now }).where(eq(walletChallenges.id, challenge.id));
    const session = await issueWalletSession({
      userId: user.id,
      walletAddress: challenge.walletAddress,
      req: params.req,
      eventType: 'WALLET_SIGN_IN',
    });
    return { status: 'SIGNED_IN', rawToken: session.rawToken, rawCsrf: session.rawCsrf, expiresAt: session.expiresAt };
  }

  if (ban) {
    return { status: 'REJECTED', httpStatus: 403, error: 'This wallet cannot be used to create an account.' };
  }

  const registrationToken = generateOpaqueToken(32);
  await db
    .update(walletChallenges)
    .set({ registrationTokenHash: hmacHash(registrationToken, 'wallet_registration') })
    .where(eq(walletChallenges.id, challenge.id));
  return { status: 'REGISTRATION_REQUIRED', registrationToken };
}

export async function registerWalletAccount(params: {
  req: NextRequest;
  registrationToken: string;
  username: string;
  displayName: string;
  ageConfirmed: boolean;
}): Promise<
  | { ok: true; rawToken: string; rawCsrf: string; expiresAt: Date; username: string }
  | { ok: false; error: string }
> {
  if (params.ageConfirmed !== true) {
    return { ok: false, error: 'You must confirm that you are at least 18 years old.' };
  }
  const usernameCheck = validateUsername(params.username);
  if (!usernameCheck.valid) return { ok: false, error: usernameCheck.error ?? 'Invalid username.' };
  const displayName = params.displayName.trim();
  if (displayName.length < 2 || displayName.length > 50) {
    return { ok: false, error: 'Display name must be between 2 and 50 characters.' };
  }

  const now = new Date();
  const [challenge] = await db
    .select()
    .from(walletChallenges)
    .where(eq(walletChallenges.registrationTokenHash, hmacHash(params.registrationToken, 'wallet_registration')))
    .limit(1);
  if (
    !challenge ||
    challenge.consumedAt ||
    !challenge.verifiedAt ||
    now.getTime() - challenge.verifiedAt.getTime() > REGISTRATION_WINDOW_MS
  ) {
    return { ok: false, error: 'Your wallet sign-in expired. Please sign in with Phantom again.' };
  }
  if (await getWalletBan(challenge.walletAddress)) {
    return { ok: false, error: 'This wallet cannot be used to create an account.' };
  }
  const [walletOwner] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.walletAddress, challenge.walletAddress))
    .limit(1);
  if (walletOwner) {
    return { ok: false, error: 'This wallet already has an account. Sign in with Phantom instead.' };
  }

  try {
    const userId = await db.transaction(async (tx) => {
      const consumed = await tx
        .update(walletChallenges)
        .set({ consumedAt: now })
        .where(and(eq(walletChallenges.id, challenge.id), isNull(walletChallenges.consumedAt)))
        .returning({ id: walletChallenges.id });
      if (consumed.length === 0) throw new Error('CHALLENGE_CONSUMED');

      const [taken] = await tx
        .select({ userId: profiles.userId })
        .from(profiles)
        .where(eq(profiles.username, usernameCheck.normalized))
        .limit(1);
      if (taken) throw new Error('USERNAME_TAKEN');

      const [newUser] = await tx
        .insert(users)
        .values({
          publicId: generatePublicId('usr'),
          walletAddress: challenge.walletAddress,
          role: 'USER',
          accountStatus: 'ACTIVE',
          ageConfirmedAt: now,
        })
        .returning({ id: users.id });

      await tx.insert(profiles).values({
        userId: newUser.id,
        username: usernameCheck.normalized,
        displayName,
        bio: '',
      });
      return newUser.id;
    });

    const session = await issueWalletSession({
      userId,
      walletAddress: challenge.walletAddress,
      req: params.req,
      eventType: 'WALLET_ACCOUNT_CREATED',
    });
    return { ok: true, ...session, username: usernameCheck.normalized };
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'USERNAME_TAKEN') return { ok: false, error: 'Username is already taken.' };
    if (code === 'CHALLENGE_CONSUMED') {
      return { ok: false, error: 'This sign-in was already used. Please sign in with Phantom again.' };
    }
    // Unique violation on wallet_address or username from a concurrent request.
    const dbError = error as { code?: string; cause?: { code?: string } };
    if (dbError?.code === '23505' || dbError?.cause?.code === '23505') {
      return { ok: false, error: 'This wallet or username is already registered.' };
    }
    throw error;
  }
}

export async function revokeDeviceOrSession(params: {
  auth: AuthenticatedContext;
  targetDeviceId?: string;
  targetSessionId?: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: boolean; error?: string }> {
  const now = new Date();

  if (params.targetSessionId) {
    const [target] = await db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.id, params.targetSessionId),
          eq(sessions.userId, params.auth.userId)
        )
      )
      .limit(1);

    if (!target) return { ok: false, error: 'Session not found.' };

    await db
      .update(sessions)
      .set({ revokedAt: now, revokedReason: 'REVOKED_BY_USER' })
      .where(eq(sessions.id, target.id));

    await recordAuditLog({
      actorUserId: params.auth.userId,
      targetUserId: params.auth.userId,
      category: 'DEVICE',
      eventType: 'SESSION_REVOKED',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { sessionId: target.id },
    });

    return { ok: true };
  }

  if (params.targetDeviceId) {
    const [target] = await db
      .select()
      .from(devices)
      .where(
        and(
          eq(devices.id, params.targetDeviceId),
          eq(devices.userId, params.auth.userId)
        )
      )
      .limit(1);

    if (!target) return { ok: false, error: 'Device not found.' };
    if (target.id === params.auth.deviceId) {
      return { ok: false, error: 'Use Sign out to end the session on this device.' };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(devices)
        .set({ revokedAt: now, isTrusted: false, revokedReason: 'REVOKED_BY_OWNER' })
        .where(eq(devices.id, target.id));

      await tx
        .update(sessions)
        .set({ revokedAt: now, revokedReason: 'DEVICE_REVOKED' })
        .where(eq(sessions.deviceId, target.id));
    });

    await recordAuditLog({
      actorUserId: params.auth.userId,
      targetUserId: params.auth.userId,
      category: 'DEVICE',
      eventType: 'DEVICE_REVOKED',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { revokedDeviceId: target.id, deviceName: target.deviceName },
    });

    await createNotification({
      userId: params.auth.userId,
      type: 'SECURITY_DEVICE_REVOKED',
      title: 'Device access revoked',
      body: `${target.deviceName} (${target.browser}) was disconnected and all its sessions were invalidated.`,
    });

    return { ok: true };
  }

  return { ok: false, error: 'Specify a sessionId or deviceId to revoke.' };
}


export async function cleanupExpiredAuthArtifacts() {
  const now = new Date();
  const expiredChallenges = await db
    .delete(walletChallenges)
    .where(lte(walletChallenges.expiresAt, new Date(now.getTime() - REGISTRATION_WINDOW_MS)))
    .returning({ id: walletChallenges.id });

  const expiredSessions = await db
    .update(sessions)
    .set({ revokedAt: now, revokedReason: 'EXPIRED_CLEANUP' })
    .where(and(isNull(sessions.revokedAt), lte(sessions.expiresAt, now)))
    .returning({ id: sessions.id });

  return {
    expiredChallengeCount: expiredChallenges.length,
    expiredSessionsCount: expiredSessions.length,
  };
}
