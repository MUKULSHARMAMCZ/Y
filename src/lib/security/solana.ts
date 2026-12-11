import crypto from 'node:crypto';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ZERO = BigInt(0);
const BASE = BigInt(58);
const BYTE = BigInt(256);
// DER prefix that wraps a raw 32-byte Ed25519 public key as SPKI for node:crypto.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function base58Decode(input: string): Buffer | null {
  if (!input) return null;
  let value = ZERO;
  for (const char of input) {
    const digit = BASE58_ALPHABET.indexOf(char);
    if (digit < 0) return null;
    value = value * BASE + BigInt(digit);
  }
  const bytes: number[] = [];
  while (value > ZERO) {
    bytes.unshift(Number(value % BYTE));
    value /= BYTE;
  }
  for (const char of input) {
    if (char !== '1') break;
    bytes.unshift(0);
  }
  return Buffer.from(bytes);
}

export function base58Encode(bytes: Uint8Array): string {
  let value = ZERO;
  for (const byte of bytes) value = value * BYTE + BigInt(byte);
  let out = '';
  while (value > ZERO) {
    out = BASE58_ALPHABET[Number(value % BASE)] + out;
    value /= BASE;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = '1' + out;
  }
  return out;
}

export function isValidSolanaAddress(address: string): boolean {
  if (address.length < 32 || address.length > 44) return false;
  return base58Decode(address)?.length === 32;
}

export function verifySolanaSignature(address: string, message: string, signature: Uint8Array): boolean {
  const publicKey = base58Decode(address);
  if (!publicKey || publicKey.length !== 32 || signature.length !== 64) return false;
  try {
    const key = crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, publicKey]),
      format: 'der',
      type: 'spki',
    });
    return crypto.verify(null, Buffer.from(message, 'utf8'), key, signature);
  } catch {
    return false;
  }
}

// Sign-In With Solana style message, so Phantom shows the user exactly what they approve.
export function buildWalletSignInMessage(params: {
  domain: string;
  uri: string;
  address: string;
  nonce: string;
  issuedAt: Date;
  expiresAt: Date;
}): string {
  return [
    `${params.domain} wants you to sign in with your Solana account:`,
    params.address,
    '',
    'Sign in to Project y. This request will not trigger a blockchain transaction or cost any fees.',
    '',
    `URI: ${params.uri}`,
    'Version: 1',
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt.toISOString()}`,
    `Expiration Time: ${params.expiresAt.toISOString()}`,
  ].join('\n');
}

export function maskWalletAddress(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}
