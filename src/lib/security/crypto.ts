import crypto from 'node:crypto';

const DEFAULT_DEV_SECRET = 'project-y-dev-ephemeral-secret-replace-in-production-32bytes';

function getAuthSecret(): string {
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
      throw new Error('AUTH_SECRET must be set to at least 32 characters in production.');
    }
    return process.env.AUTH_SECRET;
  }
  return process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16
    ? process.env.AUTH_SECRET
    : DEFAULT_DEV_SECRET;
}

export function hmacHash(value: string, domain: string): string {
  return crypto
    .createHmac('sha256', getAuthSecret())
    .update(`${domain}:${value}`)
    .digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generatePublicId(prefix = 'usr'): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

const SENSITIVE_KEY_PATTERN =
  /otp|token|secret|password|phrase|verifier|cookie|authorization|privatekey|signature/i;

export function sanitizeAuditMetadata(
  input: Record<string, unknown>
): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = '[REDACTED]';
      continue;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      output[key] = sanitizeAuditMetadata(value as Record<string, unknown>);
    } else if (typeof value === 'string' && value.length > 500) {
      output[key] = `${value.slice(0, 500)}...`;
    } else {
      output[key] = value;
    }
  }
  return output;
}

export function isSafeRedirectUrl(target: string | null | undefined): boolean {
  if (!target) return false;
  if (!target.startsWith('/')) return false;
  if (target.startsWith('//') || target.startsWith('/\\')) return false;
  if (/[\r\n]/.test(target)) return false;
  return true;
}

export function computeDeviceFingerprintHash(
  userAgent: string,
  platform: string,
  acceptLanguage = ''
): string {
  // Used strictly as a risk signal, never as an authentication factor.
  return hmacHash(`${userAgent}|${platform}|${acceptLanguage}`, 'device_fp');
}
