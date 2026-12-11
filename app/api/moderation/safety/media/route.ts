import { NextRequest, NextResponse } from 'next/server';
import { jsonError, requireAuth } from '../../../../../src/lib/api-helpers.ts';
import { extractRequestMeta } from '../../../../../src/services/auth.service.ts';
import { readCaseMediaForReview } from '../../../../../src/services/safety.service.ts';

export async function GET(req: NextRequest) {
  const authRes = await requireAuth(req, { requireModerator: true, skipCsrf: true });
  if ('response' in authRes) return authRes.response;

  const caseId = req.nextUrl.searchParams.get('caseId') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(caseId)) return jsonError('Invalid case id.', 400);

  const { ipAddress, userAgent } = extractRequestMeta(req);
  const res = await readCaseMediaForReview({
    caseId,
    viewer: { userId: authRes.auth.userId, role: authRes.auth.role },
    ipAddress,
    userAgent,
  });
  if (!res.ok) return jsonError(res.error, res.status);

  return new NextResponse(new Uint8Array(res.data), {
    headers: {
      'Content-Type': res.mimeType,
      'Content-Length': String(res.data.length),
      'Cache-Control': 'no-store, private',
      'Content-Disposition': 'inline',
    },
  });
}
