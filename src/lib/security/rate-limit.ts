import { db } from '../../db/index.ts';
import { rateLimitBuckets } from '../../db/schema.ts';
import { sql } from 'drizzle-orm';

export interface RateLimitPolicy {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export const RATE_LIMIT_POLICIES = {
  AUTH_LOGIN: { limit: 10, windowMs: 10 * 60 * 1000 },
  AUTH_REGISTER: { limit: 10, windowMs: 10 * 60 * 1000 },
  PASSWORD_FORGOT: { limit: 5, windowMs: 15 * 60 * 1000 },
  PASSWORD_RESET: { limit: 10, windowMs: 15 * 60 * 1000 },
  PASSWORD_CHANGE: { limit: 10, windowMs: 15 * 60 * 1000 },
  POST_CREATE: { limit: 30, windowMs: 5 * 60 * 1000 },
  SEARCH: { limit: 60, windowMs: 60 * 1000 },
  REPORT_SUBMIT: { limit: 15, windowMs: 10 * 60 * 1000 },
  MEDIA_UPLOAD: { limit: 20, windowMs: 10 * 60 * 1000 },
  GENERAL_MUTATION: { limit: 120, windowMs: 60 * 1000 },
} as const;

interface Bucket {
  count: number;
  resetAt: number;
}

declare global {
  var _projectyRateLimits: Map<string, Bucket> | undefined;
  var _projectyRateLimitsLastSweep: number | undefined;
}

const SWEEP_INTERVAL_MS = 60_000;
const MAX_BUCKETS = 50_000;

function getStore(): Map<string, Bucket> {
  if (!global._projectyRateLimits) {
    global._projectyRateLimits = new Map<string, Bucket>();
  }
  return global._projectyRateLimits;
}

function sweepExpiredBuckets(store: Map<string, Bucket>, now: number): void {
  const lastSweep = global._projectyRateLimitsLastSweep ?? 0;
  if (now - lastSweep < SWEEP_INTERVAL_MS) {
    return;
  }
  global._projectyRateLimitsLastSweep = now;

  for (const [key, bucket] of store.entries()) {
    if (bucket.resetAt <= now) {
      store.delete(key);
    }
  }

  if (store.size > MAX_BUCKETS) {
    const sorted = Array.from(store.entries()).sort((a, b) => a[1].resetAt - b[1].resetAt);
    const toDelete = store.size - MAX_BUCKETS + 1;
    for (let i = 0; i < toDelete; i += 1) {
      store.delete(sorted[i][0]);
    }
  }
}

export function checkRateLimit(
  key: string,
  policy: RateLimitPolicy,
  now = Date.now()
): RateLimitResult {
  const store = getStore();
  sweepExpiredBuckets(store, now);
  const existing = store.get(key);

  if (!existing || existing.resetAt <= now) {
    const resetAt = now + policy.windowMs;
    store.set(key, { count: 1, resetAt });
    return {
      allowed: true,
      remaining: Math.max(0, policy.limit - 1),
      resetAt,
      retryAfterSeconds: 0,
    };
  }

  if (existing.count >= policy.limit) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAt - now) / 1000)
    );
    return {
      allowed: false,
      remaining: 0,
      resetAt: existing.resetAt,
      retryAfterSeconds,
    };
  }

  existing.count += 1;
  store.set(key, existing);
  return {
    allowed: true,
    remaining: Math.max(0, policy.limit - existing.count),
    resetAt: existing.resetAt,
    retryAfterSeconds: 0,
  };
}

export function resetRateLimits(prefix?: string): void {
  const store = getStore();
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

export async function checkSharedRateLimit(
  key: string,
  policy: RateLimitPolicy,
  now = Date.now()
): Promise<RateLimitResult> {
  const nowDate = new Date(now);
  const resetAtDate = new Date(now + policy.windowMs);

  try {
    const result = await db
      .insert(rateLimitBuckets)
      .values({
        key,
        count: 1,
        resetAt: resetAtDate,
      })
      .onConflictDoUpdate({
        target: rateLimitBuckets.key,
        set: {
          count: sql`CASE WHEN ${rateLimitBuckets.resetAt} <= ${nowDate} THEN 1 ELSE ${rateLimitBuckets.count} + 1 END`,
          resetAt: sql`CASE WHEN ${rateLimitBuckets.resetAt} <= ${nowDate} THEN ${resetAtDate} ELSE ${rateLimitBuckets.resetAt} END`,
        },
      })
      .returning({ count: rateLimitBuckets.count, resetAt: rateLimitBuckets.resetAt });

    const { count, resetAt } = result[0];
    const resetAtMs = resetAt.getTime();
    const allowed = count <= policy.limit;
    const remaining = Math.max(0, policy.limit - count);
    const retryAfterSeconds = allowed
      ? 0
      : Math.max(1, Math.ceil((resetAtMs - now) / 1000));

    // Housekeeping: ~1 in 200 calls, delete expired rows older than 1 hour
    if (Math.random() < 0.005) {
      db.delete(rateLimitBuckets)
        .where(sql`${rateLimitBuckets.resetAt} < ${new Date(now - 3600_000)}`)
        .catch(() => {});
    }

    return { allowed, remaining, resetAt: resetAtMs, retryAfterSeconds };
  } catch (error) {
    console.error('Rate limit store unavailable, using memory fallback:', error);
    return checkRateLimit(key, policy, now);
  }
}
