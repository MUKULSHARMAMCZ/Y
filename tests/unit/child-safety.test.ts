import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createDevCsamScanner,
  createDevNudityScanner,
  resolveSafetyScanners,
} from '../../src/lib/safety/scanners.ts';
import {
  decryptEvidence,
  encryptEvidence,
  getEvidenceKey,
  resolveStoragePath,
} from '../../src/lib/safety/private-storage.ts';
import { canViewCaseMedia } from '../../src/services/safety.service.ts';

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const input = (s: string) => ({
  buffer: Buffer.from(s),
  mimeType: 'image/png',
  mediaType: 'IMAGE' as const,
  sha256: sha(s),
});

test('Safety scanners fail closed in production when unconfigured or set to dev', () => {
  assert.equal(resolveSafetyScanners({ NODE_ENV: 'production' }).ready, false);
  assert.equal(
    resolveSafetyScanners({ NODE_ENV: 'production', CSAM_SCANNER: 'dev', NUDITY_SCANNER: 'dev' }).ready,
    false
  );
  assert.equal(
    resolveSafetyScanners({ NODE_ENV: 'production', CSAM_SCANNER: 'unknown-vendor', NUDITY_SCANNER: 'unknown' }).ready,
    false
  );
  assert.equal(resolveSafetyScanners({ NODE_ENV: 'development' }).ready, true);
});

test('Dev scanners flag only listed test hashes', async () => {
  const env = {
    SAFETY_DEV_CSAM_MATCH_SHA256: sha('match'),
    SAFETY_DEV_CSAM_SUSPECT_SHA256: `${sha('suspect')}, not-a-hash`,
    SAFETY_DEV_NUDITY_SHA256: sha('nude').toUpperCase(),
  };
  const csam = createDevCsamScanner(env);
  const nudity = createDevNudityScanner(env);
  assert.equal((await csam.scan(input('match'))).result, 'MATCH');
  assert.equal((await csam.scan(input('suspect'))).result, 'SUSPECTED');
  assert.equal((await csam.scan(input('harmless'))).result, 'CLEAR');
  assert.equal((await nudity.scan(input('nude'))).result, 'FLAGGED');
  assert.equal((await nudity.scan(input('harmless'))).result, 'CLEAR');
});

test('Evidence key is mandatory and validated in production', () => {
  assert.equal(getEvidenceKey({ NODE_ENV: 'production' }), null);
  assert.equal(getEvidenceKey({ NODE_ENV: 'production', SAFETY_EVIDENCE_KEY: 'short' }), null);
  assert.equal(getEvidenceKey({ NODE_ENV: 'production', SAFETY_EVIDENCE_KEY: 'a'.repeat(64) })?.length, 32);
  assert.equal(getEvidenceKey({ NODE_ENV: 'development', AUTH_SECRET: 'x' })?.length, 32);
});

test('Evidence encryption round-trips and detects tampering', () => {
  const key = crypto.randomBytes(32);
  const plain = Buffer.from('preserved evidence bytes');
  const sealed = encryptEvidence(plain, key);
  assert.ok(!sealed.includes(plain));
  assert.deepEqual(decryptEvidence(sealed, key), plain);

  const tampered = Buffer.from(sealed);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptEvidence(tampered, key));
  assert.throws(() => decryptEvidence(sealed, crypto.randomBytes(32)));
});

test('Private storage paths cannot escape their area', () => {
  assert.ok(resolveStoragePath('media', 'abc.png').endsWith('abc.png'));
  assert.throws(() => resolveStoragePath('media', '../evidence/x.enc'));
  assert.throws(() => resolveStoragePath('quarantine', '../../etc/passwd'));
});

test('Safety case media visibility follows role and case kind', () => {
  const pending = (kind: string) => ({ kind, status: 'PENDING_REVIEW', evidencePath: 'quarantine/x.enc' });
  assert.equal(canViewCaseMedia(pending('NUDITY_FLAGGED'), 'MODERATOR'), true);
  assert.equal(canViewCaseMedia(pending('CSAM_SUSPECTED'), 'MODERATOR'), false);
  assert.equal(canViewCaseMedia(pending('CSAM_SUSPECTED'), 'ADMIN'), true);
  assert.equal(canViewCaseMedia(pending('CSAM_HASH_MATCH'), 'ADMIN'), false);
  assert.equal(canViewCaseMedia(pending('NUDITY_FLAGGED'), 'USER'), false);
  assert.equal(
    canViewCaseMedia({ kind: 'NUDITY_FLAGGED', status: 'CONFIRMED', evidencePath: 'quarantine/x.enc' }, 'ADMIN'),
    false
  );
});
