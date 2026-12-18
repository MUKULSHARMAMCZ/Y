import test from 'node:test';
import assert from 'node:assert/strict';
import { TestHttpClient, newTestEmail, randomSuffix, randomTestIp, registerUser, signIn } from './http-client.ts';
import { safetyFixturePng } from './safety-fixtures.ts';

// Requires the dev server started with the env printed by:
//   npx tsx tests/integration/safety-fixtures.ts

async function upload(client: TestHttpClient, bytes: Buffer, name: string) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), name);
  return client.request('/api/media/upload', { method: 'POST', formData: form });
}

async function fetchMedia(client: TestHttpClient | null, url: string) {
  const headers: Record<string, string> = {};
  if (client) headers.Cookie = Array.from(client.cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(`${process.env.TEST_BASE_URL || 'http://127.0.0.1:3000'}${url}`, { headers });
  return res.status;
}

test('Child safety: screening, private serving, nudity hold, CSAM ban, email ban, report auto-hide', async (t) => {
  const sfx = randomSuffix();
  const alice = new TestHttpClient(randomTestIp(), 'SafetyTest/Alice');
  await registerUser(alice, `safe_a_${sfx}`, 'Safety Alice');

  const probe = await upload(alice, safetyFixturePng('nudity'), 'probe.png');
  if (probe.status === 201) {
    t.skip('Server not started with safety fixture env (see safety-fixtures.ts).');
    return;
  }

  // 1. Nudity-flagged upload is held, not published, and never served.
  assert.equal(probe.status, 422);
  assert.match(String(probe.json.error), /nudity/i);

  // 2. Clean upload is served privately until attached, then publicly.
  const clean = await upload(alice, safetyFixturePng(`clean-${sfx}`), 'clean.png');
  assert.equal(clean.status, 201);
  const media = clean.json.media as Record<string, unknown>;
  const mediaUrl = String(media.url);
  assert.match(mediaUrl, /^\/api\/media\/[a-f0-9-]{36}\.png$/);
  assert.equal(await fetchMedia(alice, mediaUrl), 200);
  assert.equal(await fetchMedia(null, mediaUrl), 404);

  const post = await alice.request('/api/posts', {
    method: 'POST',
    body: { content: `Safety fixture post ${sfx}`, mediaIds: [String(media.id)] },
  });
  assert.equal(post.status, 201);
  const postId = String(post.json.id);
  assert.equal(await fetchMedia(null, mediaUrl), 200);

  // 3. A CSAM report hides the post and its media immediately.
  const bob = new TestHttpClient(randomTestIp(), 'SafetyTest/Bob');
  await registerUser(bob, `safe_b_${sfx}`, 'Safety Bob');
  const report = await bob.request('/api/reports', {
    method: 'POST',
    body: {
      targetType: 'POST',
      targetPostId: postId,
      category: 'CSAM_EXPLOITATION',
      details: 'Integration test report using a harmless fixture image.',
    },
  });
  assert.equal(report.status, 201);
  assert.equal(report.json.priority, 'CRITICAL_LEGAL');
  assert.equal(await fetchMedia(null, mediaUrl), 404);
  const hiddenPost = await bob.request(`/api/posts/${postId}`);
  assert.notEqual(hiddenPost.status, 200);

  // 4. Ordinary users cannot reach the safety case queue or case media.
  assert.equal((await bob.request('/api/moderation/safety')).status, 403);

  // 5. Suspected CSAM restricts the uploader pending admin review.
  const dana = new TestHttpClient(randomTestIp(), 'SafetyTest/Dana');
  await registerUser(dana, `safe_d_${sfx}`, 'Safety Dana');
  const suspect = await upload(dana, safetyFixturePng('csam-suspect'), 'suspect.png');
  assert.equal(suspect.status, 403);
  const danaPost = await dana.request('/api/posts', { method: 'POST', body: { content: 'Should be blocked' } });
  assert.equal(danaPost.status, 400);
  assert.match(String(danaPost.json.error), /restricted/i);

  // 6. A known CSAM hash match bans the account at once and the email can never sign in again.
  const carlEmail = newTestEmail();
  const carl = new TestHttpClient(randomTestIp(), 'SafetyTest/Carl');
  await registerUser(carl, `safe_c_${sfx}`, 'Safety Carl', carlEmail);
  const match = await upload(carl, safetyFixturePng('csam-match'), 'match.png');
  assert.equal(match.status, 403);
  assert.equal((await carl.request('/api/auth/me')).json.authenticated, false);

  const retryClient = new TestHttpClient(randomTestIp(), 'SafetyTest/CarlAgain');
  const retry = await signIn(retryClient, carlEmail, 'correct horse battery 42');
  assert.equal(retry.status, 403);
  assert.match(String(retry.json.error), /permanently banned/i);

  // Registering a new account with the banned email returns 400
  const newAccount = new TestHttpClient(randomTestIp(), 'SafetyTest/CarlNew');
  const newReg = await newAccount.request('/api/auth/register', {
    method: 'POST',
    body: { email: carlEmail, password: 'differentpassword123', username: `newcarl_${sfx}`, displayName: 'New Carl', ageConfirmed: true },
  });
  assert.equal(newReg.status, 400);
  assert.match(String(newReg.json.error), /cannot be used/i);

  // 7. The same CSAM file is blocked for anyone else too.
  const again = await upload(bob, safetyFixturePng('csam-match'), 'match-again.png');
  assert.equal(again.status, 403);
});