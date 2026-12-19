import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  enforceRateLimit,
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../src/lib/api-helpers.ts';
import type { ReportCategoryCode } from '../../../src/lib/domain/policy.ts';
import { RATE_LIMIT_POLICIES } from '../../../src/lib/security/rate-limit.ts';
import { extractRequestMeta } from '../../../src/services/auth.service.ts';
import { submitReport } from '../../../src/services/moderation.service.ts';

const ReportSchema = z.object({
  targetType: z.enum(['POST', 'USER']),
  targetPostId: z.string().uuid().optional().nullable(),
  targetUsername: z.string().min(3).max(32).optional().nullable(),
  category: z.enum([
    'CSAM_EXPLOITATION',
    'MINOR_GROOMING',
    'EXPLICIT_NSFW',
    'NCII',
    'CREDIBLE_VIOLENCE_THREAT',
    'ILLEGAL_CONTENT',
    'IMPERSONATION_SPAM',
    'OTHER',
  ]),
  details: z.string().min(10).max(1000),
});

export async function POST(req: NextRequest) {
  const authRes = await requireAuth(req);
  if ('response' in authRes) return authRes.response;

  const limited = await enforceRateLimit(
    req,
    'report_submit',
    RATE_LIMIT_POLICIES.REPORT_SUBMIT,
    authRes.auth.userId
  );
  if (limited) return limited;

  const bodyRes = await parseJsonBody<unknown>(req, 16 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = ReportSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid report payload.', 400);
  }

  const { ipAddress, userAgent } = extractRequestMeta(req);
  const res = await submitReport({
    reporterId: authRes.auth.userId,
    targetType: parsed.data.targetType,
    targetPostId: parsed.data.targetPostId,
    targetUsername: parsed.data.targetUsername,
    category: parsed.data.category as ReportCategoryCode,
    details: parsed.data.details,
    ipAddress,
    userAgent,
  });

  if (!res.ok) return jsonError(res.error || 'Unable to submit report.', 400);

  return NextResponse.json(
    { ok: true, reportId: res.reportId, priority: res.priority },
    { status: 201 }
  );
}
