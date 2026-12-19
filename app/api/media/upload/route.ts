import { NextRequest, NextResponse } from 'next/server';
import {
  enforceRateLimit,
  jsonError,
  requireAuth,
} from '../../../../src/lib/api-helpers.ts';
import { canUserCreateContent } from '../../../../src/lib/domain/policy.ts';
import { validateUploadedMedia } from '../../../../src/lib/security/media.ts';
import { RATE_LIMIT_POLICIES } from '../../../../src/lib/security/rate-limit.ts';
import { extractRequestMeta } from '../../../../src/services/auth.service.ts';
import { screenAndStoreUpload } from '../../../../src/services/safety.service.ts';

export async function POST(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const statusCheck = canUserCreateContent(
    authRes.auth.accountStatus,
    authRes.auth.suspendedUntil
  );
  if (!statusCheck.allowed) {
    return jsonError(statusCheck.reason || 'Account restricted.', 403);
  }

  const limited = await enforceRateLimit(
    req,
    'media_upload',
    RATE_LIMIT_POLICIES.MEDIA_UPLOAD,
    authRes.auth.userId
  );
  if (limited) return limited;

  const contentLength = Number(req.headers.get('content-length') || 0);
  if (contentLength > 6 * 1024 * 1024) {
    return jsonError('File is too large. The maximum upload size is 5 MB.', 413);
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return jsonError('Expected multipart/form-data upload.', 400);
  }

  const file = formData.get('file');
  const altTextRaw = formData.get('altText');
  const altText =
    typeof altTextRaw === 'string' ? altTextRaw.trim().slice(0, 240) : '';

  if (!(file instanceof File)) {
    return jsonError('A media file is required.', 400);
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  const check = validateUploadedMedia(buffer, file.type, file.name);
  if (!check.valid || !check.detectedMime || !check.mediaType || !check.extension || !check.sha256) {
    return jsonError(check.error || 'Invalid media upload.', 400);
  }

  const { ipAddress, userAgent } = extractRequestMeta(req);

  try {
    const result = await screenAndStoreUpload(
      {
        buffer,
        mimeType: check.detectedMime,
        mediaType: check.mediaType,
        extension: check.extension,
        sha256: check.sha256,
        altText,
      },
      {
        userId: authRes.auth.userId,
        deviceId: authRes.auth.deviceId,
        ipAddress,
        userAgent,
      }
    );

    if (result.outcome !== 'CLEARED') {
      return jsonError(result.error, result.status);
    }

    const media = result.media;
    return NextResponse.json(
      {
        ok: true,
        media: {
          id: media.id,
          url: media.url,
          mimeType: media.mimeType,
          mediaType: media.mediaType,
          sizeBytes: media.sizeBytes,
          altText: media.altText,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Media upload failed:', error);
    return jsonError('Media storage failed. Please try again.', 500);
  }
}
