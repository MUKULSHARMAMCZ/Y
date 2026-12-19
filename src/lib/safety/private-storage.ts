import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getStore, type Store } from '@netlify/blobs';

export type StorageArea = 'media' | 'quarantine' | 'evidence';

function storageRoot(): string {
  return path.resolve(process.env.PRIVATE_STORAGE_DIR || path.join(process.cwd(), 'storage'));
}

export function resolveStoragePath(area: StorageArea, fileName: string): string {
  const dir = path.join(storageRoot(), area);
  const target = path.resolve(dir, fileName);
  if (!target.startsWith(path.resolve(dir) + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  return target;
}

let cachedBlobStore: Store | null = null;

function isNetlifyBlobsDriver(): boolean {
  return process.env.STORAGE_DRIVER === 'netlify-blobs';
}

function getBlobStore(): Store {
  if (!cachedBlobStore) {
    cachedBlobStore = getStore({ name: 'private-storage', consistency: 'strong' });
  }
  return cachedBlobStore;
}

function resolveBlobKey(area: StorageArea, fileName: string): string {
  if (!fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\') || fileName.startsWith('.')) {
    throw new Error('Invalid storage path.');
  }
  return `${area}/${fileName}`;
}

export async function writePlainFile(area: StorageArea, fileName: string, data: Buffer): Promise<string> {
  if (isNetlifyBlobsDriver()) {
    const key = resolveBlobKey(area, fileName);
    const body = new Uint8Array(data).buffer;
    const result = await getBlobStore().set(key, body, { onlyIfNew: true });
    if (!result.modified) {
      const err: NodeJS.ErrnoException = new Error(`File already exists: ${key}`);
      err.code = 'EEXIST';
      throw err;
    }
    return key;
  }
  const target = resolveStoragePath(area, fileName);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, data, { flag: 'wx' });
  return target;
}

export async function readPlainFile(area: StorageArea, fileName: string): Promise<Buffer> {
  if (isNetlifyBlobsDriver()) {
    const key = resolveBlobKey(area, fileName);
    const data = await getBlobStore().get(key, { type: 'arrayBuffer' });
    if (!data) {
      const err: NodeJS.ErrnoException = new Error(`File not found: ${key}`);
      err.code = 'ENOENT';
      throw err;
    }
    return Buffer.from(data);
  }
  return fs.readFile(resolveStoragePath(area, fileName));
}

export async function removeFile(area: StorageArea, fileName: string): Promise<void> {
  if (isNetlifyBlobsDriver()) {
    const key = resolveBlobKey(area, fileName);
    await getBlobStore().delete(key);
    return;
  }
  await fs.rm(resolveStoragePath(area, fileName), { force: true });
}

type SafetyEnv = Record<string, string | undefined>;

// Evidence key: explicit 32-byte hex key required in production. Development
// derives one from AUTH_SECRET so local uploads work without extra setup.
export function getEvidenceKey(env: SafetyEnv = process.env): Buffer | null {
  const explicit = env.SAFETY_EVIDENCE_KEY?.trim();
  if (explicit) {
    return /^[a-f0-9]{64}$/i.test(explicit) ? Buffer.from(explicit, 'hex') : null;
  }
  if (env.NODE_ENV === 'production') return null;
  const secret = env.AUTH_SECRET || 'project-y-development-only-secret';
  return crypto.createHmac('sha256', secret).update('safety_evidence_key_v1').digest();
}

// Format: 12-byte IV | 16-byte GCM tag | ciphertext
export function encryptEvidence(plain: Buffer, key: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function decryptEvidence(sealed: Buffer, key: Buffer): Buffer {
  const iv = sealed.subarray(0, 12);
  const tag = sealed.subarray(12, 28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}

export async function writeEncryptedFile(
  area: StorageArea,
  fileName: string,
  plain: Buffer,
  key: Buffer
): Promise<string> {
  await writePlainFile(area, fileName, encryptEvidence(plain, key));
  return `${area}/${fileName}`;
}

export async function readEncryptedFile(relativePath: string, key: Buffer): Promise<Buffer> {
  const [area, ...rest] = relativePath.split('/');
  if (area !== 'quarantine' && area !== 'evidence') throw new Error('Invalid evidence path.');
  return decryptEvidence(await readPlainFile(area, rest.join('/')), key);
}

export async function removeEncryptedFile(relativePath: string): Promise<void> {
  const [area, ...rest] = relativePath.split('/');
  if (area !== 'quarantine' && area !== 'evidence') return;
  await removeFile(area, rest.join('/'));
}

// Legacy uploads lived in public/uploads before private storage existed.
export async function readStoredMediaFile(media: { storageKey: string; url: string }): Promise<Buffer | null> {
  try {
    if (media.url.startsWith('/uploads/')) {
      const dir = path.resolve(process.cwd(), 'public', 'uploads');
      const target = path.resolve(dir, media.storageKey);
      if (!target.startsWith(dir + path.sep)) return null;
      return await fs.readFile(target);
    }
    return await readPlainFile('media', media.storageKey);
  } catch {
    return null;
  }
}
