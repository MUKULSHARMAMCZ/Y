import crypto from 'node:crypto';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_VIDEO_BYTES = 5 * 1024 * 1024; // 5 MB: serverless request bodies are capped near 6 MB

export interface ValidatedMediaResult {
  valid: boolean;
  error?: string;
  detectedMime?: string;
  mediaType?: 'IMAGE' | 'VIDEO';
  extension?: string;
  sha256?: string;
}

const ALLOWED_SIGNATURES: Array<{
  mime: string;
  mediaType: 'IMAGE' | 'VIDEO';
  ext: string;
  check: (buf: Buffer) => boolean;
}> = [
  {
    mime: 'image/jpeg',
    mediaType: 'IMAGE',
    ext: 'jpg',
    check: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mime: 'image/png',
    mediaType: 'IMAGE',
    ext: 'png',
    check: (b) =>
      b.length >= 8 &&
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a,
  },
  {
    mime: 'image/gif',
    mediaType: 'IMAGE',
    ext: 'gif',
    check: (b) =>
      b.length >= 6 &&
      (b.subarray(0, 6).toString('ascii') === 'GIF87a' ||
        b.subarray(0, 6).toString('ascii') === 'GIF89a'),
  },
  {
    mime: 'image/webp',
    mediaType: 'IMAGE',
    ext: 'webp',
    check: (b) =>
      b.length >= 12 &&
      b.subarray(0, 4).toString('ascii') === 'RIFF' &&
      b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
  {
    mime: 'video/mp4',
    mediaType: 'VIDEO',
    ext: 'mp4',
    check: (b) =>
      b.length >= 12 && b.subarray(4, 8).toString('ascii') === 'ftyp',
  },
  {
    mime: 'video/webm',
    mediaType: 'VIDEO',
    ext: 'webm',
    check: (b) =>
      b.length >= 4 &&
      b[0] === 0x1a &&
      b[1] === 0x45 &&
      b[2] === 0xdf &&
      b[3] === 0xa3,
  },
];

export function sanitizeFilenameSegment(raw: string): string {
  // Reject any path traversal sequences and strip non-safe chars
  const base = raw.replace(/[/\\]/g, '').replace(/\.\./g, '');
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
}

export function validateUploadedMedia(
  buffer: Buffer,
  declaredMime: string,
  originalName = ''
): ValidatedMediaResult {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'Empty file upload is not allowed.' };
  }

  // Strictly block SVG, HTML, XML, and script payloads regardless of declared MIME
  const lowerMime = declaredMime.toLowerCase().trim();
  const lowerName = originalName.toLowerCase().trim();
  if (
    lowerMime.includes('svg') ||
    lowerMime.includes('html') ||
    lowerMime.includes('xml') ||
    lowerMime.includes('javascript') ||
    lowerName.endsWith('.svg') ||
    lowerName.endsWith('.html') ||
    lowerName.endsWith('.htm') ||
    lowerName.endsWith('.js')
  ) {
    return {
      valid: false,
      error: 'SVG, HTML, and executable file types are prohibited for security.',
    };
  }

  // Inspect leading bytes for embedded script/SVG/HTML markers (MIME spoofing defense)
  const headText = buffer.subarray(0, Math.min(512, buffer.length)).toString('utf8').toLowerCase();
  if (
    headText.includes('<svg') ||
    headText.includes('<script') ||
    headText.includes('<!doctype html') ||
    headText.includes('<html')
  ) {
    return {
      valid: false,
      error: 'File payload contains prohibited markup or script signatures.',
    };
  }

  const matched = ALLOWED_SIGNATURES.find((sig) => sig.check(buffer));
  if (!matched) {
    return {
      valid: false,
      error:
        'Unsupported or spoofed file signature. Allowed formats: JPEG, PNG, WebP, GIF, MP4, WebM.',
    };
  }

  // Prevent MIME spoofing: declared MIME must match detected magic bytes
  const normalizedDeclared =
    lowerMime === 'image/jpg' ? 'image/jpeg' : lowerMime;
  if (normalizedDeclared && normalizedDeclared !== matched.mime) {
    return {
      valid: false,
      error: `MIME type mismatch: declared ${declaredMime} does not match detected ${matched.mime}.`,
    };
  }

  const maxSize =
    matched.mediaType === 'IMAGE' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (buffer.length > maxSize) {
    return {
      valid: false,
      error: `File exceeds maximum allowed size (${Math.round(maxSize / (1024 * 1024))} MB).`,
    };
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    valid: true,
    detectedMime: matched.mime,
    mediaType: matched.mediaType,
    extension: matched.ext,
    sha256,
  };
}
