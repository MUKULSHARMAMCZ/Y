import test from 'node:test';
import assert from 'node:assert/strict';

process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.SQL_HOST;

let checkSharedRateLimit: typeof import('../../src/lib/security/rate-limit.ts').checkSharedRateLimit;

test.before(async () => {
  const mod = await import('../../src/lib/security/rate-limit.ts');
  checkSharedRateLimit = mod.checkSharedRateLimit;
});

test('checkSharedRateLimit: allows up to limit calls, then blocks', async () => {
  const policy = { limit: 3, windowMs: 1000 };
  const suffix = Math.random().toString(36).slice(2);
  const key = `test:${suffix}:basic`;
  const t0 = Date.now();

  for (let i = 0; i < 3; i++) {
    const result = await checkSharedRateLimit(key, policy, t0);
    assert.ok(result.allowed, `call ${i + 1} should be allowed`);
    assert.equal(result.remaining, 2 - i);
  }

  const blocked = await checkSharedRateLimit(key, policy, t0);
  assert.ok(!blocked.allowed, '4th call should be blocked');
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1, 'retryAfterSeconds should be >= 1');
});

test('checkSharedRateLimit: different key is independent', async () => {
  const policy = { limit: 3, windowMs: 1000 };
  const suffix = Math.random().toString(36).slice(2);
  const key = `test:${suffix}:independent`;
  const t0 = Date.now();

  const r1 = await checkSharedRateLimit(key, policy, t0);
  assert.ok(r1.allowed);
  assert.equal(r1.remaining, 2);
});

test('checkSharedRateLimit: allows again after window expires', async () => {
  const policy = { limit: 3, windowMs: 1000 };
  const suffix = Math.random().toString(36).slice(2);
  const key = `test:${suffix}:window`;
  const t0 = Date.now();

  for (let i = 0; i < 3; i++) {
    const result = await checkSharedRateLimit(key, policy, t0);
    assert.ok(result.allowed);
  }

  const afterWindow = await checkSharedRateLimit(key, policy, t0 + 1001);
  assert.ok(afterWindow.allowed, 'call after window should be allowed');
  assert.equal(afterWindow.remaining, 2);
});