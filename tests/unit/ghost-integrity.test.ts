import test from 'node:test';
import assert from 'node:assert/strict';

process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.SQL_HOST;

test('runGhostIntegrityCheck reports healthy on a fresh in-memory database', async () => {
  const { runGhostIntegrityCheck } = await import('../../src/services/moderation.service.ts');
  const integrity = await runGhostIntegrityCheck();

  assert.equal(integrity.expiredActiveSessions, 0);
  assert.equal(integrity.revokedDeviceSessions, 0);
  assert.equal(integrity.deletedPostNotifications, 0);
  assert.equal(integrity.likeCountMismatches, 0);
  assert.equal(integrity.followerCountMismatches, 0);
  assert.equal(integrity.healthy, true);
});
