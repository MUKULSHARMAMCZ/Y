import crypto from 'node:crypto';
import { and, desc, eq, gt, gte, isNull, lte, ne } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { db } from '../db/index.ts';
import { devices, passwordResetTokens, profiles, sessions, users } from '../db/schema.ts';
import {
  computeDeviceFingerprintHash,
  generateOpaqueToken,
  generatePublicId,
  hmacHash,
} from '../lib/security/crypto.ts';
import {
  hashPassword,
  maskEmail,
  normalizeEmail,
  validatePassword,
  verifyPassword,
} from '../lib/security/credentials.ts';
import { buildPasswordResetEmail, sendEmail } from '../lib/email/mailer.ts';
import { validateUsername, type AccountStatus, type UserRole } from '../lib/domain/policy.ts';
import { createNotification, recordAuditLog } from './audit.service.ts';
import { getEmailBan } from './safety.service.ts';

export const SESSION_COOKIE_NAME = 'projecty_session';
export const CSRF_COOKIE_NAME = 'projecty_csrf';

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_ACTIVE_SESSIONS_PER_USER = 5;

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
  emailMasked: string;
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
      sessionType: 'PASSWORD',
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
      emailMasked: row.user.email ? maskEmail(row.user.email) : '',
      sessionId: row.session.id,
      deviceId: row.device.id,
      deviceName: row.device.deviceName,
    };
  } catch (error) {
    console.error('Session lookup error:', error);
    return null;
  }
}

function adminEmails(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((e) => normalizeEmail(e.trim()))
      .filter((e): e is string => e !== null)
  );
}

async function findOrCreateBrowserDevice(
  userId: string,
  userAgent: string,
  browser: string,
  platform: string
): Promise<string> {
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
      deviceType: 'BROWSER',
      deviceName: `${browser} on ${platform}`,
      platform: platform.slice(0, 40),
      browser: browser.slice(0, 40),
      fingerprintHash,
      isTrusted: true,
    })
    .returning({ id: devices.id });
  return created.id;
}

async function issuePasswordSession(params: {
  userId: string;
  email: string;
  req: NextRequest;
  eventType: 'PASSWORD_SIGN_IN' | 'ACCOUNT_CREATED';
}) {
  const { ipAddress, userAgent, browser, platform } = extractRequestMeta(params.req);

  const normalized = normalizeEmail(params.email);
  if (normalized && adminEmails().has(normalized)) {
    await db.update(users).set({ role: 'ADMIN', updatedAt: new Date() }).where(eq(users.id, params.userId));
  }

  const deviceId = await findOrCreateBrowserDevice(params.userId, userAgent, browser, platform);
  const session = await createSessionRecord({ userId: params.userId, deviceId, ipAddress, userAgent });

  await recordAuditLog({
    actorUserId: params.userId,
    targetUserId: params.userId,
    category: 'AUTH',
    eventType: params.eventType,
    ipAddress,
    userAgent,
    metadata: { deviceId, email: maskEmail(params.email) },
  });

  return session;
}

export async function registerWithPassword(params: {
  req: NextRequest;
  email: string;
  password: string;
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

  const email = normalizeEmail(params.email);
  if (!email) {
    return { ok: false, error: 'Enter a valid email address.' };
  }

  const passwordCheck = validatePassword(params.password);
  if (!passwordCheck.valid) {
    return { ok: false, error: passwordCheck.error ?? 'Invalid password.' };
  }

  const usernameCheck = validateUsername(params.username);
  if (!usernameCheck.valid) {
    return { ok: false, error: usernameCheck.error ?? 'Invalid username.' };
  }

  const displayName = params.displayName.trim();
  if (displayName.length < 2 || displayName.length > 50) {
    return { ok: false, error: 'Display name must be between 2 and 50 characters.' };
  }

  if (await getEmailBan(email)) {
    return { ok: false, error: 'This email cannot be used to create an account.' };
  }

  const passwordHash = await hashPassword(params.password);
  const now = new Date();

  try {
    const userId = await db.transaction(async (tx) => {
      const [takenUsername] = await tx
        .select({ userId: profiles.userId })
        .from(profiles)
        .where(eq(profiles.username, usernameCheck.normalized))
        .limit(1);
      if (takenUsername) throw new Error('USERNAME_TAKEN');

      const [takenEmail] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, email), isNull(users.deletedAt)))
        .limit(1);
      if (takenEmail) throw new Error('EMAIL_TAKEN');

      const [newUser] = await tx
        .insert(users)
        .values({
          publicId: generatePublicId('usr'),
          email,
          passwordHash,
          passwordChangedAt: now,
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

    const session = await issuePasswordSession({
      userId,
      email,
      req: params.req,
      eventType: 'ACCOUNT_CREATED',
    });
    return { ok: true, ...session, username: usernameCheck.normalized };
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'USERNAME_TAKEN') return { ok: false, error: 'Username is already taken.' };
    if (code === 'EMAIL_TAKEN') {
      return { ok: false, error: 'An account with this email already exists. Sign in or reset your password.' };
    }
    const dbError = error as { code?: string; cause?: { code?: string } };
    if (dbError?.code === '23505' || dbError?.cause?.code === '23505') {
      return { ok: false, error: 'This email or username is already registered.' };
    }
    throw error;
  }
}

export async function signInWithPassword(params: {
  req: NextRequest;
  email: string;
  password: string;
}): Promise<
  | { ok: true; rawToken: string; rawCsrf: string; expiresAt: Date }
  | { ok: false; httpStatus: 401 | 403; error: string }
> {
  const email = normalizeEmail(params.email);
  if (!email) {
    return { ok: false, httpStatus: 401, error: 'Email or password is incorrect.' };
  }

  const [user] = await db
    .select({ id: users.id, passwordHash: users.passwordHash, accountStatus: users.accountStatus, email: users.email })
    .from(users)
    .where(and(eq(users.email, email), isNull(users.deletedAt)))
    .limit(1);

  const passwordValid = await verifyPassword(params.password, user?.passwordHash ?? null);

  if (!user || !passwordValid) {
    if (user) {
      await recordAuditLog({
        actorUserId: user.id,
        targetUserId: user.id,
        category: 'AUTH',
        eventType: 'PASSWORD_SIGN_IN_FAILED',
        ipAddress: extractRequestMeta(params.req).ipAddress,
        userAgent: extractRequestMeta(params.req).userAgent,
        metadata: { email: maskEmail(email) },
      });
    }
    return { ok: false, httpStatus: 401, error: 'Email or password is incorrect.' };
  }

  if (user.accountStatus === 'BANNED' || (await getEmailBan(email))?.reason === 'CSAM') {
    return { ok: false, httpStatus: 403, error: 'This account has been permanently banned.' };
  }

  const session = await issuePasswordSession({
    userId: user.id,
    email,
    req: params.req,
    eventType: 'PASSWORD_SIGN_IN',
  });
  return { ok: true, rawToken: session.rawToken, rawCsrf: session.rawCsrf, expiresAt: session.expiresAt };
}

export async function requestPasswordReset(params: { req: NextRequest; email: string }): Promise<void> {
  const email = normalizeEmail(params.email);
  if (!email) return;

  const [user] = await db
    .select({ id: users.id, accountStatus: users.accountStatus, passwordHash: users.passwordHash })
    .from(users)
    .where(and(eq(users.email, email), isNull(users.deletedAt)))
    .limit(1);

  if (!user || !user.passwordHash || user.accountStatus === 'BANNED') return;

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentTokens = await db
    .select({ id: passwordResetTokens.id })
    .from(passwordResetTokens)
    .where(and(eq(passwordResetTokens.userId, user.id), gte(passwordResetTokens.createdAt, oneHourAgo)))
    .limit(3);
  if (recentTokens.length >= 3) return;

  const now = new Date();
  await db
    .update(passwordResetTokens)
    .set({ usedAt: now })
    .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));

  const rawToken = generateOpaqueToken(32);
  const tokenHash = hmacHash(rawToken, 'password_reset');
  const { ipAddress } = extractRequestMeta(params.req);

  await db.insert(passwordResetTokens).values({
    userId: user.id,
    tokenHash,
    expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
    requestedIp: ipAddress,
  });

  let baseUrl: string;
  if (process.env.APP_URL) {
    try {
      baseUrl = new URL(process.env.APP_URL).origin;
    } catch {
      baseUrl = params.req.nextUrl.origin;
    }
  } else {
    baseUrl = params.req.nextUrl.origin;
  }
  const resetLink = `${baseUrl}/auth/reset?token=${encodeURIComponent(rawToken)}`;

  void sendEmail({ to: email, ...buildPasswordResetEmail(resetLink) }).catch((error) => {
    console.error('Password reset email failed:', error);
  });

  await recordAuditLog({
    actorUserId: user.id,
    targetUserId: user.id,
    category: 'AUTH',
    eventType: 'PASSWORD_RESET_REQUESTED',
    ipAddress,
    userAgent: extractRequestMeta(params.req).userAgent,
    metadata: { email: maskEmail(email) },
  });
}

export async function resetPasswordWithToken(params: {
  req: NextRequest;
  token: string;
  newPassword: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const passwordCheck = validatePassword(params.newPassword);
  if (!passwordCheck.valid) {
    return { ok: false, error: passwordCheck.error ?? 'Invalid password.' };
  }

  const passwordHash = await hashPassword(params.newPassword);
  const now = new Date();

  try {
    let userId: string;
    await db.transaction(async (tx) => {
      const tokenHash = hmacHash(params.token, 'password_reset');
      const [resetToken] = await tx
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(and(eq(passwordResetTokens.tokenHash, tokenHash), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, now)))
        .returning({ userId: passwordResetTokens.userId });

      if (!resetToken) throw new Error('TOKEN_INVALID');
      userId = resetToken.userId;

      await tx
        .update(users)
        .set({ passwordHash, passwordChangedAt: now, updatedAt: now })
        .where(and(eq(users.id, userId), isNull(users.deletedAt)));

      await tx
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(and(eq(passwordResetTokens.userId, userId), isNull(passwordResetTokens.usedAt)));

      await tx
        .update(sessions)
        .set({ revokedAt: now, revokedReason: 'PASSWORD_RESET' })
        .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
    });

    await recordAuditLog({
      actorUserId: userId!,
      targetUserId: userId!,
      category: 'AUTH',
      eventType: 'PASSWORD_RESET_COMPLETED',
      ipAddress: extractRequestMeta(params.req).ipAddress,
      userAgent: extractRequestMeta(params.req).userAgent,
      metadata: {},
    });

    await createNotification({
      userId: userId!,
      type: 'SECURITY_RECOVERY',
      title: 'Your password was reset',
      body: 'Your password was changed using a reset link and every session was signed out. If this was not you, reset your password again right away.',
    });

    return { ok: true };
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'TOKEN_INVALID') {
      return { ok: false, error: 'This reset link is invalid or has expired. Request a new one.' };
    }
    throw error;
  }
}

export async function changePassword(params: {
  auth: AuthenticatedContext;
  currentPassword: string;
  newPassword: string;
  req: NextRequest;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const [user] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, params.auth.userId))
    .limit(1);

  if (!user || !(await verifyPassword(params.currentPassword, user.passwordHash ?? null))) {
    return { ok: false, error: 'Current password is incorrect.' };
  }

  const passwordCheck = validatePassword(params.newPassword);
  if (!passwordCheck.valid) {
    return { ok: false, error: passwordCheck.error ?? 'Invalid password.' };
  }

  if (params.newPassword === params.currentPassword) {
    return { ok: false, error: 'Choose a password different from your current one.' };
  }

  const passwordHash = await hashPassword(params.newPassword);
  const now = new Date();

  await db
    .update(users)
    .set({ passwordHash, passwordChangedAt: now, updatedAt: now })
    .where(eq(users.id, params.auth.userId));

  await db
    .update(sessions)
    .set({ revokedAt: now, revokedReason: 'PASSWORD_CHANGED' })
    .where(and(eq(sessions.userId, params.auth.userId), isNull(sessions.revokedAt), ne(sessions.id, params.auth.sessionId)));

  await recordAuditLog({
    actorUserId: params.auth.userId,
    targetUserId: params.auth.userId,
    category: 'AUTH',
    eventType: 'PASSWORD_CHANGED',
    ipAddress: extractRequestMeta(params.req).ipAddress,
    userAgent: extractRequestMeta(params.req).userAgent,
    metadata: { sessionId: params.auth.sessionId },
  });

  await createNotification({
    userId: params.auth.userId,
    type: 'SECURITY_LOGIN',
    title: 'Your password was changed',
    body: 'Your password was updated and other sessions were signed out. If this was not you, change your password immediately.',
  });

  return { ok: true };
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
      .where(and(eq(sessions.id, params.targetSessionId), eq(sessions.userId, params.auth.userId)))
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
      .where(and(eq(devices.id, params.targetDeviceId), eq(devices.userId, params.auth.userId)))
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
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const expiredResetTokens = await db
    .delete(passwordResetTokens)
    .where(lte(passwordResetTokens.expiresAt, oneDayAgo))
    .returning({ id: passwordResetTokens.id });

  const expiredSessions = await db
    .update(sessions)
    .set({ revokedAt: now, revokedReason: 'EXPIRED_CLEANUP' })
    .where(and(isNull(sessions.revokedAt), lte(sessions.expiresAt, now)))
    .returning({ id: sessions.id });

  return {
    expiredResetTokenCount: expiredResetTokens.length,
    expiredSessionsCount: expiredSessions.length,
  };
}