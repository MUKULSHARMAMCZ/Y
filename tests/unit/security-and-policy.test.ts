import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDeviceFingerprintHash,
  generateOpaqueToken,
  generatePublicId,
  hmacHash,
  isSafeRedirectUrl,
  sanitizeAuditMetadata,
} from '../../src/lib/security/crypto.ts';
import {
  MAX_IMAGE_BYTES,
  sanitizeFilenameSegment,
  validateUploadedMedia,
} from '../../src/lib/security/media.ts';
import {
  checkRateLimit,
  resetRateLimits,
} from '../../src/lib/security/rate-limit.ts';
import {
  ALLOWED_EXPRESSION_PRINCIPLES,
  MAX_POST_LENGTH,
  PROHIBITED_CATEGORIES,
  canPerformModerationAction,
  canUserCreateContent,
  extractHashtags,
  extractMentions,
  extractSafePublicUrl,
  getReportPriority,
  validatePostContent,
  validateUsername,
} from '../../src/lib/domain/policy.ts';

test('Crypto: HMAC domain separation and opaque token entropy', () => {
  const h1 = hmacHash('secret-val', 'phone');
  const h2 = hmacHash('secret-val', 'session');
  assert.notEqual(h1, h2);
  assert.equal(h1.length, 64);

  const t1 = generateOpaqueToken(32);
  const t2 = generateOpaqueToken(32);
  assert.notEqual(t1, t2);
  assert.ok(t1.length >= 40);

  const pid = generatePublicId('usr');
  assert.match(pid, /^usr_[0-9a-f]{16}$/);
});

test('Crypto: Audit metadata redaction strips secrets recursively', () => {
  const sanitized = sanitizeAuditMetadata({
    actor: 'alice',
    otpCode: '123456',
    recoveryPhrase: 'anchor beacon ...',
    rawToken: 'abc',
    nested: {
      cookie: 'projecty_session=xyz',
      phone_raw: '+15551234567',
      safeField: 'kept',
    },
    longNote: 'x'.repeat(700),
  });

  assert.equal(sanitized.actor, 'alice');
  assert.equal(sanitized.otpCode, '[REDACTED]');
  assert.equal(sanitized.recoveryPhrase, '[REDACTED]');
  assert.equal(sanitized.rawToken, '[REDACTED]');
  assert.deepEqual(sanitized.nested, {
    cookie: '[REDACTED]',
    phone_raw: '[REDACTED]',
    safeField: 'kept',
  });
  assert.equal((sanitized.longNote as string).length, 503);
});

test('Crypto: Open redirect validation & device risk fingerprint', () => {
  assert.equal(isSafeRedirectUrl('/settings'), true);
  assert.equal(isSafeRedirectUrl('/u/elena_vance?tab=posts'), true);
  assert.equal(isSafeRedirectUrl('https://evil.example/phish'), false);
  assert.equal(isSafeRedirectUrl('//evil.example'), false);
  assert.equal(isSafeRedirectUrl('/\\evil.example'), false);
  assert.equal(isSafeRedirectUrl('/ok\r\nSet-Cookie: evil=1'), false);
  assert.equal(isSafeRedirectUrl(''), false);
  assert.equal(isSafeRedirectUrl(null), false);

  const fp = computeDeviceFingerprintHash('UA-1', 'iOS', 'en-US');
  assert.equal(fp.length, 64);
});

test('Media security: magic-byte validation accepts real formats and blocks SVG/HTML/spoofing/oversized', () => {
  // Valid PNG header
  const pngBuf = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
  const pngOk = validateUploadedMedia(pngBuf, 'image/png', 'photo.png');
  assert.equal(pngOk.valid, true);
  assert.equal(pngOk.detectedMime, 'image/png');
  assert.equal(pngOk.mediaType, 'IMAGE');
  assert.equal(pngOk.extension, 'png');
  assert.ok(pngOk.sha256 && pngOk.sha256.length === 64);

  // Valid JPEG header
  const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const jpgOk = validateUploadedMedia(jpgBuf, 'image/jpeg', 'pic.jpg');
  assert.equal(jpgOk.valid, true);
  assert.equal(jpgOk.extension, 'jpg');

  // Valid WebP header
  const webpBuf = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
  const webpOk = validateUploadedMedia(webpBuf, 'image/webp', 'pic.webp');
  assert.equal(webpOk.valid, true);
  assert.equal(webpOk.extension, 'webp');

  // Valid MP4 header
  const mp4Buf = Buffer.from('\x00\x00\x00\x18ftypisom\x00\x00\x02\x00', 'latin1');
  const mp4Ok = validateUploadedMedia(mp4Buf, 'video/mp4', 'clip.mp4');
  assert.equal(mp4Ok.valid, true);
  assert.equal(mp4Ok.mediaType, 'VIDEO');

  // Block SVG XSS
  const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
  assert.equal(validateUploadedMedia(svgBuf, 'image/svg+xml', 'xss.svg').valid, false);
  // Block SVG spoofed as PNG
  assert.equal(validateUploadedMedia(svgBuf, 'image/png', 'fake.png').valid, false);

  // Block HTML payload spoofed as JPEG
  const htmlBuf = Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>');
  assert.equal(validateUploadedMedia(htmlBuf, 'image/jpeg', 'evil.jpg').valid, false);

  // Block MIME mismatch (PNG magic bytes declared as image/jpeg)
  const mismatch = validateUploadedMedia(pngBuf, 'image/jpeg', 'spoof.jpg');
  assert.equal(mismatch.valid, false);
  assert.match(mismatch.error || '', /MIME type mismatch/i);

  // Block empty buffer
  assert.equal(validateUploadedMedia(Buffer.alloc(0), 'image/png', 'empty.png').valid, false);

  // Block oversized image (> 5MB)
  const oversized = Buffer.alloc(MAX_IMAGE_BYTES + 16);
  pngBuf.copy(oversized, 0);
  const bigRes = validateUploadedMedia(oversized, 'image/png', 'huge.png');
  assert.equal(bigRes.valid, false);
  assert.match(bigRes.error || '', /exceeds maximum/i);

  // Filename traversal sanitization
  assert.equal(sanitizeFilenameSegment('../../etc/passwd'), 'etcpasswd');
  assert.equal(sanitizeFilenameSegment('..\\evil<script>.png'), 'evil_script_.png');
});

test('Rate limiter: sliding window allows up to limit, blocks excess, and recovers after window', () => {
  resetRateLimits('unit_test:');
  const policy = { limit: 3, windowMs: 1000 };
  const t0 = 1_700_000_000_000;

  assert.equal(checkRateLimit('unit_test:k1', policy, t0).allowed, true);
  assert.equal(checkRateLimit('unit_test:k1', policy, t0 + 100).allowed, true);
  assert.equal(checkRateLimit('unit_test:k1', policy, t0 + 200).allowed, true);

  const blocked = checkRateLimit('unit_test:k1', policy, t0 + 300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1);

  // Separate key is independent
  assert.equal(checkRateLimit('unit_test:k2', policy, t0 + 300).allowed, true);

  // Window expiration resets counter
  const afterReset = checkRateLimit('unit_test:k1', policy, t0 + 1001);
  assert.equal(afterReset.allowed, true);
  assert.equal(afterReset.remaining, 2);

  resetRateLimits('unit_test:');
});

test('Policy & RBAC: protected speech charter, prohibited priority, moderation hierarchy, and account status', () => {
  assert.ok(ALLOWED_EXPRESSION_PRINCIPLES.length >= 6);
  assert.ok(PROHIBITED_CATEGORIES.some((c) => c.code === 'CSAM_EXPLOITATION'));
  assert.equal(getReportPriority('CSAM_EXPLOITATION'), 'CRITICAL_LEGAL');
  assert.equal(getReportPriority('MINOR_GROOMING'), 'CRITICAL_LEGAL');
  assert.equal(getReportPriority('NCII'), 'CRITICAL_LEGAL');
  assert.equal(getReportPriority('CREDIBLE_VIOLENCE_THREAT'), 'HIGH');
  assert.equal(getReportPriority('OTHER'), 'NORMAL');

  // RBAC rules
  assert.equal(canPerformModerationAction('USER', 'USER', 'CONTENT_REMOVAL').allowed, false);
  assert.equal(canPerformModerationAction('MODERATOR', 'USER', 'TEMP_SUSPENSION').allowed, true);
  assert.equal(canPerformModerationAction('MODERATOR', 'ADMIN', 'ACCOUNT_WARNING').allowed, false);
  assert.equal(canPerformModerationAction('MODERATOR', 'MODERATOR', 'CONTENT_REMOVAL').allowed, false);
  assert.equal(canPerformModerationAction('ADMIN', 'MODERATOR', 'ACCOUNT_WARNING').allowed, true);

  // Account status enforcement
  const now = new Date('2026-11-19T12:00:00Z');
  const future = new Date('2026-11-20T12:00:00Z');
  const past = new Date('2026-11-18T12:00:00Z');

  assert.equal(canUserCreateContent('ACTIVE', null, now).allowed, true);
  assert.equal(canUserCreateContent('WARNED', null, now).allowed, true);
  assert.equal(canUserCreateContent('BANNED', null, now).allowed, false);
  assert.equal(canUserCreateContent('DELETED', null, now).allowed, false);
  assert.equal(canUserCreateContent('SUSPENDED', future, now).allowed, false);
  assert.equal(canUserCreateContent('SUSPENDED', past, now).allowed, true);
  assert.equal(canUserCreateContent('RESTRICTED', future, now).allowed, false);
  assert.equal(canUserCreateContent('RESTRICTED', past, now).allowed, true);
});

test('Domain parsing: post validation, hashtags, mentions, usernames, and SSRF-safe link extractor', () => {
  assert.equal(validatePostContent('   ', false).valid, false);
  assert.equal(validatePostContent('   ', true).valid, true);
  assert.equal(validatePostContent('a'.repeat(MAX_POST_LENGTH + 1), false).valid, false);
  assert.equal(validatePostContent('Open civic debate!').valid, true);

  assert.deepEqual(
    extractHashtags('Debating #FreeExpression, #freeexpression and #CivicTech #a'),
    ['freeexpression', 'civictech']
  );

  assert.deepEqual(
    extractMentions('@elena_vance hello @marcus_hale and email test@domain.com'),
    ['elena_vance', 'marcus_hale']
  );

  // Username validation & reserved handles
  assert.equal(validateUsername('Alice_99').valid, true);
  assert.equal(validateUsername('Alice_99').normalized, 'alice_99');
  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('bad-handle!').valid, false);
  assert.equal(validateUsername('admin').valid, false);
  assert.equal(validateUsername('moderation').valid, false);

  // SSRF-safe public URL extraction
  assert.equal(
    extractSafePublicUrl('Read https://example.org/charter?v=1 for details'),
    'https://example.org/charter?v=1'
  );
  assert.equal(extractSafePublicUrl('Check http://127.0.0.1:3000/admin'), null);
  assert.equal(extractSafePublicUrl('Check http://localhost/secret'), null);
  assert.equal(extractSafePublicUrl('Check http://169.254.169.254/latest/meta-data'), null);
  assert.equal(extractSafePublicUrl('Check http://10.0.0.5/internal'), null);
  assert.equal(extractSafePublicUrl('Check http://192.168.1.1/router'), null);
  assert.equal(extractSafePublicUrl('Check http://172.16.0.4/service'), null);
  assert.equal(extractSafePublicUrl('Check http://service.internal/api'), null);
});
