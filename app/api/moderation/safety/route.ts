import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../../src/lib/api-helpers.ts';
import { extractRequestMeta } from '../../../../src/services/auth.service.ts';
import {
  decideSafetyCase,
  listSafetyCases,
  markLegalReportSubmitted,
} from '../../../../src/services/safety.service.ts';

const DecisionSchema = z.object({
  mode: z.literal('DECIDE'),
  caseId: z.string().uuid(),
  decision: z.enum(['CONFIRM', 'CLEAR']),
  notes: z.string().min(10).max(2000),
});

const LegalReportSchema = z.object({
  mode: z.literal('LEGAL_REPORT_SUBMITTED'),
  caseId: z.string().uuid(),
  reference: z.string().min(3).max(200),
});

const SafetyPostSchema = z.discriminatedUnion('mode', [DecisionSchema, LegalReportSchema]);

export async function GET(req: NextRequest) {
  const authRes = await requireAuth(req, { requireModerator: true, skipCsrf: true });
  if ('response' in authRes) return authRes.response;

  const cases = await listSafetyCases(authRes.auth.role);
  return NextResponse.json(
    { ok: true, role: authRes.auth.role, cases },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  const authRes = await requireAuth(req, { requireModerator: true });
  if ('response' in authRes) return authRes.response;

  const bodyRes = await parseJsonBody<unknown>(req, 16 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = SafetyPostSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || 'Invalid safety case request.', 400);
  }

  const { ipAddress, userAgent } = extractRequestMeta(req);

  if (parsed.data.mode === 'LEGAL_REPORT_SUBMITTED') {
    if (authRes.auth.role !== 'ADMIN') return jsonError('Administrator privileges required.', 403);
    const res = await markLegalReportSubmitted({
      caseId: parsed.data.caseId,
      reference: parsed.data.reference,
      adminUserId: authRes.auth.userId,
      ipAddress,
      userAgent,
    });
    if (!res.ok) return jsonError(res.error || 'Could not record legal report.', 400);
    return NextResponse.json({ ok: true });
  }

  const res = await decideSafetyCase({
    caseId: parsed.data.caseId,
    decision: parsed.data.decision,
    reviewer: { userId: authRes.auth.userId, role: authRes.auth.role },
    notes: parsed.data.notes,
    ipAddress,
    userAgent,
  });
  if (!res.ok) return jsonError(res.error || 'Could not decide safety case.', 403);
  return NextResponse.json({ ok: true });
}
