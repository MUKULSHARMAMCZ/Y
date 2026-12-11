type SafetyEnv = Record<string, string | undefined>;

export type CsamScanResult = 'MATCH' | 'SUSPECTED' | 'CLEAR';
export type NudityScanResult = 'FLAGGED' | 'CLEAR';

export interface MediaScanInput {
  buffer: Buffer;
  mimeType: string;
  mediaType: 'IMAGE' | 'VIDEO';
  sha256: string;
}

export interface CsamScanner {
  name: string;
  scan(input: MediaScanInput): Promise<{ result: CsamScanResult; detail: Record<string, unknown> }>;
}

export interface NudityScanner {
  name: string;
  scan(input: MediaScanInput): Promise<{ result: NudityScanResult; detail: Record<string, unknown> }>;
}

function parseHashList(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter((h) => /^[a-f0-9]{64}$/.test(h))
  );
}

// Development scanner: flags only SHA-256 values listed in env, so the whole
// enforcement pipeline can be exercised with harmless test images.
export function createDevCsamScanner(env: SafetyEnv = process.env): CsamScanner {
  const matchHashes = parseHashList(env.SAFETY_DEV_CSAM_MATCH_SHA256);
  const suspectHashes = parseHashList(env.SAFETY_DEV_CSAM_SUSPECT_SHA256);
  return {
    name: 'dev-test-hashes',
    async scan({ sha256 }) {
      if (matchHashes.has(sha256)) return { result: 'MATCH', detail: { list: 'dev-test' } };
      if (suspectHashes.has(sha256)) return { result: 'SUSPECTED', detail: { list: 'dev-test' } };
      return { result: 'CLEAR', detail: {} };
    },
  };
}

export function createDevNudityScanner(env: SafetyEnv = process.env): NudityScanner {
  const flagged = parseHashList(env.SAFETY_DEV_NUDITY_SHA256);
  return {
    name: 'dev-test-hashes',
    async scan({ sha256 }) {
      return flagged.has(sha256)
        ? { result: 'FLAGGED', detail: { list: 'dev-test' } }
        : { result: 'CLEAR', detail: {} };
    },
  };
}

export interface SafetyScannerSetup {
  ready: boolean;
  reason?: string;
  csam?: CsamScanner;
  nudity?: NudityScanner;
}

// Fail closed: if either scanner is missing or unknown, uploads must be refused.
// The dev scanner is never accepted in production.
export function resolveSafetyScanners(env: SafetyEnv = process.env): SafetyScannerSetup {
  const isProduction = env.NODE_ENV === 'production';
  const csamName = env.CSAM_SCANNER || (isProduction ? '' : 'dev');
  const nudityName = env.NUDITY_SCANNER || (isProduction ? '' : 'dev');

  if (isProduction && (csamName === 'dev' || nudityName === 'dev')) {
    return { ready: false, reason: 'Development safety scanners cannot run in production.' };
  }

  let csam: CsamScanner | undefined;
  if (csamName === 'dev') csam = createDevCsamScanner(env);
  // shortcut: no real CSAM provider adapter yet (PhotoDNA / Thorn Safer / Cloudflare),
  // add one here once the organisation has been granted provider access.

  let nudity: NudityScanner | undefined;
  if (nudityName === 'dev') nudity = createDevNudityScanner(env);
  // shortcut: no real nudity classifier adapter yet, add one here once a model or API is chosen.

  if (!csam) return { ready: false, reason: 'No CSAM scanner is configured.' };
  if (!nudity) return { ready: false, reason: 'No nudity scanner is configured.' };
  return { ready: true, csam, nudity };
}
