import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  jsonError,
  parseJsonBody,
  requireAuth,
} from '../../../src/lib/api-helpers.ts';
import type { ModerationActionType } from '../../../src/lib/domain/policy.ts';
import { extractRequestMeta } from '../../../src/services/auth.service.ts';
import {
  decideAppeal,
  executeModerationAction,
  getModerationDashboardData,
  reconcileGhostStates,
  runGhostIntegrityCheck,
} from '../../../src/services/moderation.service.ts';

const ModActionSchema = z.object({
  mode: z.literal('ACTION'),
  reportId: z.string().uuid().optional().nullable(),
  targetUserId: z.string().uuid(),
  targetPostId: z.string().uuid().optional().nullable(),
  actionType: z.enum([
    'NO_VIOLATION',
    'CONTENT_WARNING',
    'CONTENT_REMOVAL',
    'ACCOUNT_WARNING',
    'TEMP_RESTRICTION',
    'TEMP_SUSPENSION',
    'PERMANENT_BAN',
    'LEGAL_ESCALATION',
    'RESTORE_ACCOUNT',
  ]),
  policyClause: z.string().min(3).max(200),
  publicExplanation: z.string().min(10).max(1200),
  internalNotes: z.string().max(2000).optional(),
  durationHours: z.number().int().positive().max(8760).optional().nullable(),
});

const AppealDecisionSchema = z.object({
  mode: z.literal('APPEAL_DECISION'),
  appealId: z.string().uuid(),
  decision: z.enum(['APPROVED_OVERTURNED', 'DENIED']),
  explanation: z.string().min(10).max(1200),
});

const ModerationPostSchema = z.discriminatedUnion('mode', [
  ModActionSchema,
  AppealDecisionSchema,
]);

export async function GET(req: NextRequest) {
  const authRes = await requireAuth(req, {
    requireModerator: true,
    skipCsrf: true,
  });
  if ('response' in authRes) return authRes.response;

  const [dashboard, integrity] = await Promise.all([
    getModerationDashboardData(),
    runGhostIntegrityCheck(),
  ]);

  return NextResponse.json(
    {
      ok: true,
      moderator: {
        username: authRes.auth.username,
        role: authRes.auth.role,
      },
      ...dashboard,
      integrity,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  // Privileged moderation actions require MODERATOR/ADMIN role
  const authRes = await requireAuth(req, {
    requireModerator: true,
  });
  if ('response' in authRes) return authRes.response;

  const bodyRes = await parseJsonBody<unknown>(req, 32 * 1024);
  if (bodyRes.error) return bodyRes.error;

  const parsed = ModerationPostSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues[0]?.message || 'Invalid moderation request.',
      400
    );
  }

  const { ipAddress, userAgent } = extractRequestMeta(req);

  if (parsed.data.mode === 'APPEAL_DECISION') {
    const res = await decideAppeal({
      appealId: parsed.data.appealId,
      reviewerId: authRes.auth.userId,
      decision: parsed.data.decision,
      explanation: parsed.data.explanation,
      ipAddress,
      userAgent,
    });
    if (!res.ok) return jsonError(res.error || 'Failed to resolve appeal.', 400);
    return NextResponse.json({ ok: true });
  }

  const res = await executeModerationAction({
    moderatorId: authRes.auth.userId,
    moderatorRole: authRes.auth.role,
    reportId: parsed.data.reportId,
    targetUserId: parsed.data.targetUserId,
    targetPostId: parsed.data.targetPostId,
    actionType: parsed.data.actionType as ModerationActionType,
    policyClause: parsed.data.policyClause,
    publicExplanation: parsed.data.publicExplanation,
    internalNotes: parsed.data.internalNotes,
    durationHours: parsed.data.durationHours,
    ipAddress,
    userAgent,
  });

  if (!res.ok) {
    return jsonError(res.error || 'Moderation action rejected.', 403);
  }

  return NextResponse.json({ ok: true, actionId: res.actionId });
}

export async function PUT(req: NextRequest) {
  const authRes = await requireAuth(req, {
    requireModerator: true,
  });
  if ('response' in authRes) return authRes.response;

  const integrity = await reconcileGhostStates();
  return NextResponse.json({ ok: true, integrity });
}
