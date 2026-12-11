import crypto from 'node:crypto';

// Harmless synthetic PNG-signature payloads. The server's dev scanners are told
// (via env) to treat their hashes as matches, so the enforcement pipeline can be
// tested without any real abusive or explicit material.
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function safetyFixturePng(name: 'csam-match' | 'csam-suspect' | 'nudity' | `clean-${string}`): Buffer {
  return Buffer.concat([PNG_SIGNATURE, Buffer.from(`project-y-safety-fixture:${name}`)]);
}

const sha256 = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');

export const SAFETY_FIXTURE_ENV = {
  SAFETY_DEV_CSAM_MATCH_SHA256: sha256(safetyFixturePng('csam-match')),
  SAFETY_DEV_CSAM_SUSPECT_SHA256: sha256(safetyFixturePng('csam-suspect')),
  SAFETY_DEV_NUDITY_SHA256: sha256(safetyFixturePng('nudity')),
};

if (process.argv[1]?.endsWith('safety-fixtures.ts')) {
  for (const [key, value] of Object.entries(SAFETY_FIXTURE_ENV)) console.log(`${key}=${value}`);
}
