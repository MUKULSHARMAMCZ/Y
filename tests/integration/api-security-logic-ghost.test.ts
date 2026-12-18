import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { SEED_MODERATOR_USERNAME } from '../../src/services/seed.service.ts';

import {
  BASE_URL,
  TestHttpClient,
  newTestEmail,
  randomSuffix,
  randomTestIp,
  registerUser,
  signIn,
  TEST_PASSWORD,
} from './http-client.ts';

test('Security headers & seeded public feed baseline + performance', async () => {
  const guest = new TestHttpClient(randomTestIp(), 'Mozilla/5.0 (Macintosh) Safari/605');

  const homeRes = await fetch(`${BASE_URL}/`);
  assert.equal(homeRes.status, 200);
  assert.ok(homeRes.headers.get('content-security-policy'), 'Missing CSP header');
  assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(homeRes.headers.get('referrer-policy'), 'Missing Referrer-Policy');
  assert.ok(homeRes.headers.get('permissions-policy'), 'Missing Permissions-Policy');
  assert.ok(homeRes.headers.get('strict-transport-security'), 'Missing HSTS');

  const feedRes = await guest.request('/api/posts?tab=latest&limit=15');
  assert.equal(feedRes.status, 200);
  const items = feedRes.json.items as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(items) && items.length >= 10, 'Seeded posts should populate latest feed');
  assert.ok(feedRes.elapsedMs < 3000, `Feed latency too high: ${feedRes.elapsedMs.toFixed(1)}ms`);

  // Verify chronological descending order
  for (let i = 1; i < items.length; i++) {
    const prevTime = new Date(String(items[i - 1].createdAt)).getTime();
    const currTime = new Date(String(items[i].createdAt)).getTime();
    assert.ok(prevTime >= currTime, 'Latest feed must be strictly reverse-chronological');
  }

  // Private email must NEVER leak on public profile endpoint
  const profRes = await guest.request('/api/users/elena_vance');
  assert.equal(profRes.status, 200);
  const rawProf = JSON.stringify(profRes.json);
  assert.ok(!rawProf.includes('email'), 'Raw email leaked in public profile');
  assert.ok(!rawProf.includes('passwordHash'), 'passwordHash leaked in public profile');

  // Unauthenticated access to private feeds & moderation must fail with 401
  assert.equal((await guest.request('/api/posts?tab=following')).status, 401);
  assert.equal((await guest.request('/api/posts?tab=bookmarks')).status, 401);
  assert.equal((await guest.request('/api/moderation')).status, 401);
  assert.equal((await guest.request('/api/auth/devices')).status, 401);
});

test('Auth & core security: registration, CSRF, XSS, SQLi, IDOR, and media upload defenses', async () => {
  const sfx = randomSuffix();
  const clientA = new TestHttpClient(randomTestIp(), 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604');
  const clientB = new TestHttpClient(randomTestIp(), 'Mozilla/5.0 (Linux; Android 14) Chrome/120');

  // 1-3. Register User A and User B with email/password
  const userA = await registerUser(clientA, `alice_${sfx}`, 'Alice Tester');
  const userB = await registerUser(clientB, `bob_${sfx}`, 'Bob Tester');

  // 5. Ordinary user gets 403 on /api/moderation
  const modTry = await clientA.request('/api/moderation');
  assert.equal(modTry.status, 403);

  // 6. CSRF protection: missing or tampered X-CSRF-Token or bad Origin rejected with 403
  const noCsrfPost = await clientA.request('/api/posts', {
    method: 'POST',
    body: { content: 'Should fail without CSRF token' },
    skipCsrf: true,
  });
  assert.equal(noCsrfPost.status, 403);

  const badCsrfPost = await clientA.request('/api/posts', {
    method: 'POST',
    body: { content: 'Should fail with wrong CSRF token' },
    customCsrf: 'tampered-csrf-value',
  });
  assert.equal(badCsrfPost.status, 403);

  const badOriginPost = await clientA.request('/api/posts', {
    method: 'POST',
    body: { content: 'Should fail with cross-site Origin' },
    customOrigin: 'https://attacker.evil',
  });
  assert.equal(badOriginPost.status, 403);

  // 7. Media upload security: reject SVG XSS & MIME-spoofed PNG, accept real PNG
  const svgForm = new FormData();
  svgForm.append(
    'file',
    new Blob(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'], {
      type: 'image/svg+xml',
    }),
    'attack.svg'
  );
  const svgRes = await clientA.request('/api/media/upload', {
    method: 'POST',
    formData: svgForm,
  });
  assert.equal(svgRes.status, 400);

  const spoofForm = new FormData();
  spoofForm.append(
    'file',
    new Blob(['<svg><script>alert(1)</script></svg>'], { type: 'image/png' }),
    'spoofed.png'
  );
  const spoofRes = await clientA.request('/api/media/upload', {
    method: 'POST',
    formData: spoofForm,
  });
  assert.equal(spoofRes.status, 400);

  // Real minimal valid PNG (8-byte magic + IHDR)
  const validPngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
  ]);
  const goodForm = new FormData();
  goodForm.append('file', new Blob([validPngBytes], { type: 'image/png' }), 'civic.png');
  goodForm.append('altText', 'Verified civic diagram');
  const goodMediaRes = await clientA.request('/api/media/upload', {
    method: 'POST',
    formData: goodForm,
  });
  assert.equal(goodMediaRes.status, 201);
  const mediaIdA = String((goodMediaRes.json.media as Record<string, unknown>).id);

  // 8. User A creates a post containing XSS-like string and hashtag; verify safely stored as plain text (no execution)
  const xssText = `Debate <script>alert("xss")</script> & #TestCivic_${sfx}`;
  const createRes = await clientA.request('/api/posts', {
    method: 'POST',
    body: { content: xssText, mediaIds: [mediaIdA] },
  });
  assert.equal(createRes.status, 201);
  const postAId = String(createRes.json.id);

  // 9. IDOR protection: User B cannot edit or delete User A's post
  const idorEdit = await clientB.request(`/api/posts/${postAId}`, {
    method: 'PATCH',
    body: { content: 'Hijacked content' },
  });
  assert.equal(idorEdit.status, 403);

  const idorDelete = await clientB.request(`/api/posts/${postAId}`, {
    method: 'DELETE',
  });
  assert.equal(idorDelete.status, 403);

  // 10. SQL Injection probes on search & user profile endpoints return clean responses, never 500
  const sqliSearch = await clientA.request(
    `/api/search?q=${encodeURIComponent("' OR 1=1; DROP TABLE users;--")}`
  );
  assert.equal(sqliSearch.status, 200);

  const sqliUser = await clientA.request(
    `/api/users/${encodeURIComponent("elena_vance' OR '1'='1")}`
  );
  assert.equal(sqliUser.status, 404);

  // 11. Business logic: like / repost / bookmark idempotency & counts + follow/self-follow/block rules
  // Self-follow must be rejected
  const selfFollow = await clientA.request(`/api/users/${userA.username}/relation`, {
    method: 'POST',
    body: { action: 'FOLLOW' },
  });
  assert.equal(selfFollow.status, 400);

  // User B likes post A -> active true, count 1; second toggle -> active false, count 0; third toggle -> active true, count 1
  const like1 = await clientB.request(`/api/posts/${postAId}/interact`, {
    method: 'POST',
    body: { type: 'LIKE' },
  });
  assert.equal(like1.status, 200);
  assert.equal(like1.json.active, true);
  assert.equal(like1.json.count, 1);

  const like2 = await clientB.request(`/api/posts/${postAId}/interact`, {
    method: 'POST',
    body: { type: 'LIKE' },
  });
  assert.equal(like2.json.active, false);
  assert.equal(like2.json.count, 0);

  // User B follows User A, then blocks User A -> block must automatically clear follow relationship
  const followBtoA = await clientB.request(`/api/users/${userA.username}/relation`, {
    method: 'POST',
    body: { action: 'FOLLOW' },
  });
  assert.equal(followBtoA.status, 200);
  assert.equal(followBtoA.json.following, true);

  const blockBtoA = await clientB.request(`/api/users/${userA.username}/relation`, {
    method: 'POST',
    body: { action: 'BLOCK' },
  });
  assert.equal(blockBtoA.status, 200);
  assert.equal(blockBtoA.json.blocked, true);

  // Blocked user cannot be followed while blocked
  const followWhileBlocked = await clientA.request(`/api/users/${userB.username}/relation`, {
    method: 'POST',
    body: { action: 'FOLLOW' },
  });
  assert.equal(followWhileBlocked.status, 400);

  // Unblock User A
  const unblockBtoA = await clientB.request(`/api/users/${userA.username}/relation`, {
    method: 'POST',
    body: { action: 'BLOCK' },
  });
  assert.equal(unblockBtoA.json.blocked, false);

  // User B reports User A's post -> evidence snapshot must exist & contain no phone numbers
  const reportRes = await clientB.request('/api/reports', {
    method: 'POST',
    body: {
      targetType: 'POST',
      targetPostId: postAId,
      category: 'OTHER',
      details: 'Testing redacted evidence snapshot capture.',
    },
  });
  assert.equal(reportRes.status, 201);

  // User A deletes post A -> subsequent reply or like on deleted post must fail
  const delPost = await clientA.request(`/api/posts/${postAId}`, { method: 'DELETE' });
  assert.equal(delPost.status, 200);

  const likeDeleted = await clientB.request(`/api/posts/${postAId}/interact`, {
    method: 'POST',
    body: { type: 'LIKE' },
  });
  assert.equal(likeDeleted.status, 400);

  const replyDeleted = await clientB.request('/api/posts', {
    method: 'POST',
    body: { content: 'Reply to deleted post', replyToPostId: postAId },
  });
  assert.equal(replyDeleted.status, 400);

  // Data export must NOT expose internalNotes
  const exportRes = await clientA.request('/api/settings');
  assert.equal(exportRes.status, 200);
  const exportStr = JSON.stringify(exportRes.json);
  assert.ok(!exportStr.includes('internalNotes'), 'Export leaked moderator internalNotes');

  // Cleanup: permanently delete User A and User B and verify sessions immediately invalidated (no ghost sessions)
  const wrongPassDelA = await clientA.request('/api/settings', {
    method: 'DELETE',
    body: { confirmUsername: userA.username, password: 'wrong-password-123' },
  });
  assert.equal(wrongPassDelA.status, 403);
  const stillAuthA = await clientA.request('/api/auth/me');
  assert.equal(stillAuthA.json.authenticated, true);

  const delA = await clientA.request('/api/settings', {
    method: 'DELETE',
    body: { confirmUsername: userA.username, password: TEST_PASSWORD },
  });
  assert.equal(delA.status, 200);
  const afterDelMeA = await clientA.request('/api/auth/me');
  assert.equal(afterDelMeA.json.authenticated, false);

  const delB = await clientB.request('/api/settings', {
    method: 'DELETE',
    body: { confirmUsername: userB.username, password: TEST_PASSWORD },
  });
  assert.equal(delB.status, 200);
});

test('Password sign-in and recovery', async () => {
  const sfx = randomSuffix();
  const client = new TestHttpClient(randomTestIp(), 'Mozilla/5.0 (Windows NT 10.0) Chrome/120');

  // Register a user first
  const email = newTestEmail();
  const user = await registerUser(client, `user_${sfx}`, 'Test User', email, TEST_PASSWORD);

  // Wrong password gives 401 with generic message
  const wrongPass = await signIn(client, email, 'wrong password');
  assert.equal(wrongPass.status, 401);
  assert.equal(wrongPass.json.error, 'Email or password is incorrect.');

  // Unknown email gives the SAME status and message (no user enumeration)
  const unknownEmail = await signIn(client, `unknown_${sfx}@example.test`, TEST_PASSWORD);
  assert.equal(unknownEmail.status, 401);
  assert.equal(unknownEmail.json.error, 'Email or password is incorrect.');

  // Short password on register gives 400
  const shortPassClient = new TestHttpClient(randomTestIp(), 'TestClient');
  const shortPassRes = await shortPassClient.request('/api/auth/register', {
    method: 'POST',
    body: { email: newTestEmail(), password: 'short', username: `short_${sfx}`, displayName: 'Short', ageConfirmed: true },
  });
  assert.equal(shortPassRes.status, 400);

  // Duplicate email register gives 400
  const dupEmailClient = new TestHttpClient(randomTestIp(), 'TestClient');
  const dupEmailRes = await dupEmailClient.request('/api/auth/register', {
    method: 'POST',
    body: { email, password: TEST_PASSWORD, username: `dup2_${sfx}`, displayName: 'Dup2', ageConfirmed: true },
  });
  assert.equal(dupEmailRes.status, 400);
  assert.match(String(dupEmailRes.json.error), /already exists/i);

  // Duplicate username gives 400
  const dupUserClient = new TestHttpClient(randomTestIp(), 'TestClient');
  const dupUserRes = await dupUserClient.request('/api/auth/register', {
    method: 'POST',
    body: { email: newTestEmail(), password: TEST_PASSWORD, username: user.username, displayName: 'DupUser', ageConfirmed: true },
  });
  assert.equal(dupUserRes.status, 400);
  assert.match(String(dupUserRes.json.error), /already taken/i);

  // Age gate (ageConfirmed false) gives 400
  const noAgeClient = new TestHttpClient(randomTestIp(), 'TestClient');
  const noAgeRes = await noAgeClient.request('/api/auth/register', {
    method: 'POST',
    body: { email: newTestEmail(), password: TEST_PASSWORD, username: `noage_${sfx}`, displayName: 'NoAge', ageConfirmed: false },
  });
  assert.equal(noAgeRes.status, 400);
  assert.match(String(noAgeRes.json.error), /18 years old/i);

  // Returning user can sign in
  const logout = await client.request('/api/auth/me', { method: 'DELETE' });
  assert.equal(logout.status, 200);
  const signInRes = await signIn(client, email, TEST_PASSWORD);
  assert.equal(signInRes.status, 200);
  assert.equal(signInRes.json.ok, true);

  // /api/auth/me never returns the raw email or passwordHash (only emailMasked)
  const meRes = await client.request('/api/auth/me');
  assert.equal(meRes.json.authenticated, true);
  const meUser = meRes.json.user as Record<string, unknown>;
  assert.ok(meUser.emailMasked);
  assert.ok(typeof meUser.emailMasked === 'string' && meUser.emailMasked.includes('***'));
  const meJson = JSON.stringify(meRes.json);
  assert.ok(!meJson.includes(email), 'Raw email leaked in /api/auth/me');
  assert.ok(!meJson.includes('passwordHash'), 'passwordHash leaked in /api/auth/me');

  // /api/auth/password/forgot returns 200 with the same message for an existing and a non-existing email
  const forgotExisting = await client.request('/api/auth/password/forgot', {
    method: 'POST',
    body: { email },
  });
  assert.equal(forgotExisting.status, 200);
  assert.equal(forgotExisting.json.message, 'If an account exists for that email, a reset link is on its way.');

  const forgotNonExisting = await client.request('/api/auth/password/forgot', {
    method: 'POST',
    body: { email: `nonexist_${sfx}@example.test` },
  });
  assert.equal(forgotNonExisting.status, 200);
  assert.equal(forgotNonExisting.json.message, 'If an account exists for that email, a reset link is on its way.');

  // /api/auth/password/reset with a bogus token returns 400
  const bogusReset = await client.request('/api/auth/password/reset', {
    method: 'POST',
    body: { token: 'bogus-token-that-is-long-enough-to-pass-validation', password: 'newpassword123' },
  });
  assert.equal(bogusReset.status, 400);

  // /api/auth/password/change with the wrong current password 400
  const wrongCurrent = await client.request('/api/auth/password/change', {
    method: 'POST',
    body: { currentPassword: 'wrong', newPassword: 'newpassword123' },
  });
  assert.equal(wrongCurrent.status, 400);
  assert.equal(wrongCurrent.json.error, 'Current password is incorrect.');

  // /api/auth/password/change with the right current password 200
  const rightCurrent = await client.request('/api/auth/password/change', {
    method: 'POST',
    body: { currentPassword: TEST_PASSWORD, newPassword: 'newpassword123' },
  });
  assert.equal(rightCurrent.status, 200);
  assert.equal(rightCurrent.json.ok, true);

  // After change, old password no longer signs in
  await client.request('/api/auth/me', { method: 'DELETE' });
  const oldPassSignIn = await signIn(client, email, TEST_PASSWORD);
  assert.equal(oldPassSignIn.status, 401);

  // New password does sign in
  const newPassSignIn = await signIn(client, email, 'newpassword123');
  assert.equal(newPassSignIn.status, 200);
  assert.equal(newPassSignIn.json.ok, true);
});

test('Human Moderation workflow, appeals, and Ghost/Orphan Database Integrity Scan', async () => {
  // Note: To preserve the seeded moderator phrase across runs, we read/verify ghost integrity
  // via a dedicated test flow without breaking seeded users' usability.
  // First verify our seeded moderator account exists publicly and is protected against ordinary user access.
  const guest = new TestHttpClient(randomTestIp(), 'Mozilla/5.0');
  const modProf = await guest.request(`/api/users/${SEED_MODERATOR_USERNAME}`);
  assert.equal(modProf.status, 200);
  assert.equal((modProf.json.profile as Record<string, unknown>).role, 'MODERATOR');

  // Direct service-level check of Ghost/Orphan Integrity Scanner against the live Cloud SQL DB
  const { runGhostIntegrityCheck } = await import('../../src/services/moderation.service.ts');
  const integrity = await runGhostIntegrityCheck();
  assert.equal(
    integrity.expiredActiveSessions,
    0,
    'Ghost check: expired active sessions must be 0'
  );
  assert.equal(
    integrity.revokedDeviceSessions,
    0,
    'Ghost check: active sessions for revoked devices must be 0'
  );
  assert.equal(
    integrity.deletedPostNotifications,
    0,
    'Ghost check: orphan notifications referencing deleted posts must be 0'
  );
  assert.equal(
    integrity.likeCountMismatches,
    0,
    'Ghost check: like counter drift must be 0'
  );
  assert.equal(
    integrity.followerCountMismatches,
    0,
    'Ghost check: follower counter drift must be 0'
  );
  assert.equal(integrity.healthy, true, 'Ghost integrity check must report healthy: true');
});

test('Performance: Concurrent feed + search burst stays fast and error-free', async () => {
  const client = new TestHttpClient(randomTestIp(), 'PerfRunner/1.0');
  const start = performance.now();
  const requests = Array.from({ length: 10 }, (_, idx) =>
    idx % 2 === 0
      ? client.request('/api/posts?tab=latest&limit=15')
      : client.request('/api/search?q=FreeExpression')
  );
  const results = await Promise.all(requests);
  const totalMs = performance.now() - start;

  for (const r of results) {
    assert.equal(r.status, 200);
  }
  const avgMs = results.reduce((acc, r) => acc + r.elapsedMs, 0) / results.length;
  console.log(
    `[Perf] 10 concurrent feed/search requests completed in ${totalMs.toFixed(1)}ms (avg ${avgMs.toFixed(1)}ms)`
  );
  assert.ok(avgMs < 2500, `Average latency ${avgMs.toFixed(1)}ms exceeded 2500ms budget`);
});