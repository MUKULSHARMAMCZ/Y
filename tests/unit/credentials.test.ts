import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  validatePassword,
  normalizeEmail,
  maskEmail,
} from '../../src/lib/security/credentials.ts';

test('hashPassword and verifyPassword', async () => {
  const password = 'correct horse battery staple';
  const hash1 = await hashPassword(password);
  const hash2 = await hashPassword(password);

  assert.match(hash1, /^scrypt\$16384\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.notEqual(hash1, hash2);

  assert.equal(await verifyPassword(password, hash1), true);
  assert.equal(await verifyPassword(password, hash2), true);
  assert.equal(await verifyPassword('wrong password', hash1), false);
});

test('verifyPassword handles null and malformed stored hashes without throwing', async () => {
  assert.equal(await verifyPassword('any-password', null), false);
  assert.equal(await verifyPassword('any-password', ''), false);
  assert.equal(await verifyPassword('any-password', 'not-a-valid-hash'), false);
  assert.equal(await verifyPassword('any-password', 'scrypt$16384$8$1$onlyfive'), false);
  assert.equal(await verifyPassword('any-password', 'bcrypt$16384$8$1$aa$bb'), false);
  assert.equal(await verifyPassword('any-password', 'scrypt$0$8$1$aa$bb'), false);
});

test('validatePassword enforces length and whitespace rules', () => {
  assert.deepEqual(validatePassword('123456789'), {
    valid: false,
    error: 'Password must be at least 10 characters.',
  });
  assert.deepEqual(validatePassword('1234567890'), { valid: true });
  assert.deepEqual(validatePassword('a'.repeat(128)), { valid: true });
  assert.deepEqual(validatePassword('a'.repeat(129)), {
    valid: false,
    error: 'Password must be at most 128 characters.',
  });

  const whitespaceResult = validatePassword('          ');
  assert.equal(whitespaceResult.valid, false);
  assert.ok(whitespaceResult.error);
});

test('normalizeEmail trims, lowercases, and validates', () => {
  assert.equal(normalizeEmail('  User.Name+tag@Example.COM  '), 'user.name+tag@example.com');
  assert.equal(normalizeEmail('invalid-email'), null);
  assert.equal(normalizeEmail('missing@domain'), null);
  assert.equal(normalizeEmail('bad space@example.com'), null);
  assert.equal(normalizeEmail(`${'a'.repeat(243)}@example.com`), null);
  assert.equal(normalizeEmail(`${'a'.repeat(242)}@example.com`), `${'a'.repeat(242)}@example.com`);
});

test('maskEmail masks local part', () => {
  assert.equal(maskEmail('ra@gmail.com'), 'r***@gmail.com');
  assert.equal(maskEmail('a@gmail.com'), 'a***@gmail.com');
  assert.equal(maskEmail('ralph@gmail.com'), 'ra***@gmail.com');
});
