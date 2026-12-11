import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  base58Decode,
  base58Encode,
  buildWalletSignInMessage,
  isValidSolanaAddress,
  verifySolanaSignature,
} from '../../src/lib/security/solana.ts';

function newWallet() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { address: base58Encode(raw), privateKey };
}

test('Base58 round-trips, keeps leading zeros, rejects bad characters', () => {
  const bytes = Buffer.from([0, 0, 1, 2, 255, 128]);
  assert.deepEqual(base58Decode(base58Encode(bytes)), bytes);
  assert.equal(base58Encode(Buffer.from([0, 0, 1])), '112');
  assert.equal(base58Decode('0OIl'), null);
  // Known vector: 32 zero bytes is the Solana system program address.
  assert.equal(base58Encode(Buffer.alloc(32)), '11111111111111111111111111111111');
});

test('Solana address validation requires exactly 32 decoded bytes', () => {
  assert.equal(isValidSolanaAddress(newWallet().address), true);
  assert.equal(isValidSolanaAddress('11111111111111111111111111111111'), true);
  assert.equal(isValidSolanaAddress('abc'), false);
  assert.equal(isValidSolanaAddress('0'.repeat(44)), false);
});

test('Wallet signatures verify only for the signing wallet and exact message', () => {
  const wallet = newWallet();
  const other = newWallet();
  const message = buildWalletSignInMessage({
    domain: 'localhost:3000',
    uri: 'http://localhost:3000',
    address: wallet.address,
    nonce: 'abc123',
    issuedAt: new Date(0),
    expiresAt: new Date(300000),
  });
  const signature = crypto.sign(null, Buffer.from(message), wallet.privateKey);

  assert.equal(verifySolanaSignature(wallet.address, message, signature), true);
  assert.equal(verifySolanaSignature(other.address, message, signature), false);
  assert.equal(verifySolanaSignature(wallet.address, message + ' ', signature), false);
  assert.equal(verifySolanaSignature(wallet.address, message, signature.subarray(0, 63)), false);
  assert.equal(verifySolanaSignature('not-an-address', message, signature), false);
});
