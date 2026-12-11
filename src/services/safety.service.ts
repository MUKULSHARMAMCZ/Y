import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  bannedWallets,
  devices,
  mediaHashVerdicts,
  moderationActions,
  postMedia,
  posts,
  profiles,
  reports,
  safetyCases,
  sessions,
  users,
} from '../db/schema.ts';
import {
  canPerformModerationAction,
  PROHIBITED_CATEGORIES,
  type UserRole,
} from '../lib/domain/policy.ts';
import {
  getEvidenceKey,
  readEncryptedFile,
  readStoredMediaFile,
  removeEncryptedFile,
  removeFile,
  writeEncryptedFile,
  writePlainFile,
} from '../lib/safety/private-storage.ts';
import { resolveSafetyScanners } from '../lib/safety/scanners.ts';
import { createNotification, recordAuditLog } from './audit.service.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type SafetyCaseKind = 'CSAM_HASH_MATCH' | 'CSAM_SUSPECTED' | 'CSAM_REPORTED' | 'NUDITY_FLAGGED';

export const CSAM_POLICY_CLAUSE = PROHIBITED_CATEGORIES.find((c) => c.code === 'CSAM_EXPLOITATION')!.clause;
export const NUDITY_POLICY_CLAUSE = PROHIBITED_CATEGORIES.find((c) => c.code === 'EXPLICIT_NSFW')!.clause;
export const HIDDEN_PENDING_SAFETY_REVIEW = 'HIDDEN_PENDING_SAFETY_REVIEW';
const CSAM_RESTRICTION_REASON = 'Account restricted while uploaded media is reviewed under Policy §1.1.';
const EVIDENCE_RETENTION_DAYS = 365;

export function isCsamCaseKind(kind: string): boolean {
  return kind.startsWith('CSAM_');
}

export function publicMediaUrl(storageKey: string): string {
  return `/api/media/${storageKey}`;
}

interface UploaderContext {
  userId: string;
  deviceId: string;
  ipAddress: string;
  userAgent: string;
}

interface ValidatedUpload {
  buffer: Buffer;
  mimeType: string;
  mediaType: 'IMAGE' | 'VIDEO';
  extension: string;
  sha256: string;
  altText: string;
}

export type UploadSafetyOutcome =
  | { outcome: 'CLEARED'; media: typeof postMedia.$inferSelect }
  | { outcome: 'HELD'; status: 503 | 403 | 422; error: string }
  | { outcome: 'REJECTED'; status: 403 | 422 | 503; error: string };

async function buildSubjectSnapshot(userId: string, extra: Record<string, unknown>) {
  const [row] = await db
    .select({ user: users, username: profiles.username })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  return {
    walletAddress: row?.user.walletAddress ?? null,
    snapshot: {
      userId,
      publicId: row?.user.publicId ?? null,
      username: row?.username ?? null,
      walletAddress: row?.user.walletAddress ?? null,
      accountCreatedAt: row?.user.createdAt?.toISOString() ?? null,
      capturedAt: new Date().toISOString(),
      ...extra,
    },
  };
}

async function banAccountInTx(tx: Tx, userId: string, reason: string, now: Date) {
  await tx
    .update(users)
    .set({ accountStatus: 'BANNED', suspendedUntil: null, suspensionReason: reason, updatedAt: now })
    .where(eq(users.id, userId));
  await tx
    .update(sessions)
    .set({ revokedAt: now, revokedReason: 'ACCOUNT_PERMANENTLY_BANNED' })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  await tx
    .update(devices)
    .set({ isTrusted: false, revokedAt: now, revokedReason: 'ACCOUNT_PERMANENTLY_BANNED' })
    .where(and(eq(devices.userId, userId), isNull(devices.revokedAt)));
}

// Upload pipeline: every check fails closed. Order matters: CSAM checks always
// run first and their outcome overrides everything else.
export async function screenAndStoreUpload(
  upload: ValidatedUpload,
  uploader: UploaderContext
): Promise<UploadSafetyOutcome> {
  const scanners = resolveSafetyScanners();
  const evidenceKey = getEvidenceKey();
  if (!scanners.ready || !scanners.csam || !scanners.nudity || !evidenceKey) {
    console.error('Media safety pipeline unavailable:', scanners.reason ?? 'Evidence key missing.');
    return {
      outcome: 'REJECTED',
      status: 503,
      error: 'Media uploads are temporarily unavailable while safety screening is offline.',
    };
  }

  const scanInput = {
    buffer: upload.buffer,
    mimeType: upload.mimeType,
    mediaType: upload.mediaType,
    sha256: upload.sha256,
  };

  const [verdict] = await db
    .select()
    .from(mediaHashVerdicts)
    .where(eq(mediaHashVerdicts.sha256, upload.sha256))
    .limit(1);

  let csamResult: 'MATCH' | 'SUSPECTED' | 'CLEAR';
  let csamDetail: Record<string, unknown>;
  let nudityResult: 'FLAGGED' | 'CLEAR';
  let nudityDetail: Record<string, unknown>;
  try {
    if (verdict?.verdict === 'BLOCK_CSAM') {
      csamResult = 'MATCH';
      csamDetail = { localBlocklist: true, priorCaseId: verdict.safetyCaseId };
    } else {
      ({ result: csamResult, detail: csamDetail } = await scanners.csam.scan(scanInput));
    }
    if (verdict?.verdict === 'ALLOW_NUDITY_FALSE_POSITIVE') {
      nudityResult = 'CLEAR';
      nudityDetail = { moderatorCleared: true };
    } else {
      ({ result: nudityResult, detail: nudityDetail } = await scanners.nudity.scan(scanInput));
    }
  } catch (error) {
    console.error('Media safety scan failed:', error);
    return {
      outcome: 'REJECTED',
      status: 503,
      error: 'Media could not be safety-screened right now. Please try again later.',
    };
  }

  const detection = {
    csam: { provider: scanners.csam.name, result: csamResult, ...csamDetail },
    nudity: { provider: scanners.nudity.name, result: nudityResult, ...nudityDetail },
  };
  const uploadMeta = {
    uploadIp: uploader.ipAddress,
    uploadUserAgent: uploader.userAgent,
    uploadDeviceId: uploader.deviceId,
  };

  if (csamResult === 'MATCH') {
    const caseId = crypto.randomUUID();
    const evidencePath = await writeEncryptedFile(
      'evidence',
      `${caseId}.${upload.extension}.enc`,
      upload.buffer,
      evidenceKey
    );
    const { snapshot } = await buildSubjectSnapshot(uploader.userId, uploadMeta);
    await db.insert(safetyCases).values({
      id: caseId,
      kind: 'CSAM_HASH_MATCH',
      mediaSha256: upload.sha256,
      mediaMimeType: upload.mimeType,
      evidencePath,
      subjectUserId: uploader.userId,
      subjectSnapshotJson: JSON.stringify(snapshot),
      detectionSource: verdict?.verdict === 'BLOCK_CSAM' ? 'LOCAL_BLOCKLIST' : 'HASH_LIST',
      detectionDetailJson: JSON.stringify(detection),
    });
    await applyConfirmedCsamResponse({
      caseId,
      actor: null,
      notes: 'Automatic response to a known CSAM hash match.',
      ipAddress: uploader.ipAddress,
      userAgent: uploader.userAgent,
    });
    return {
      outcome: 'REJECTED',
      status: 403,
      error: 'Upload rejected. This account has been permanently banned under Policy §1.1.',
    };
  }

  if (verdict?.verdict === 'BLOCK_NUDITY' && csamResult === 'CLEAR') {
    await recordAuditLog({
      actorUserId: uploader.userId,
      targetUserId: uploader.userId,
      category: 'MODERATION',
      eventType: 'SAFETY_KNOWN_NUDITY_REJECTED',
      ipAddress: uploader.ipAddress,
      userAgent: uploader.userAgent,
      metadata: { sha256: upload.sha256, priorCaseId: verdict.safetyCaseId },
    });
    return {
      outcome: 'REJECTED',
      status: 422,
      error: 'This media was previously confirmed to contain nudity and cannot be uploaded (Policy §1.3).',
    };
  }

  const storageKey = `${crypto.randomUUID()}.${upload.extension}`;

  if (csamResult === 'SUSPECTED' || nudityResult === 'FLAGGED') {
    const kind: SafetyCaseKind = csamResult === 'SUSPECTED' ? 'CSAM_SUSPECTED' : 'NUDITY_FLAGGED';
    const evidencePath = await writeEncryptedFile(
      'quarantine',
      `${storageKey}.enc`,
      upload.buffer,
      evidenceKey
    );
    const { snapshot } = await buildSubjectSnapshot(uploader.userId, uploadMeta);
    const now = new Date();
    const caseId = await db.transaction(async (tx) => {
      const [media] = await tx
        .insert(postMedia)
        .values({
          uploaderId: uploader.userId,
          storageKey,
          url: publicMediaUrl(storageKey),
          mimeType: upload.mimeType,
          mediaType: upload.mediaType,
          sizeBytes: upload.buffer.length,
          altText: upload.altText,
          sha256: upload.sha256,
          scanStatus: kind === 'CSAM_SUSPECTED' ? 'HELD_CSAM_REVIEW' : 'HELD_NUDITY',
          scanProvider: kind === 'CSAM_SUSPECTED' ? scanners.csam!.name : scanners.nudity!.name,
          scannedAt: now,
        })
        .returning();
      const [created] = await tx
        .insert(safetyCases)
        .values({
          kind,
          mediaId: media.id,
          mediaSha256: upload.sha256,
          mediaMimeType: upload.mimeType,
          evidencePath,
          subjectUserId: uploader.userId,
          subjectSnapshotJson: JSON.stringify(snapshot),
          detectionSource: 'CLASSIFIER',
          detectionDetailJson: JSON.stringify(detection),
          retainUntil:
            kind === 'CSAM_SUSPECTED'
              ? new Date(now.getTime() + EVIDENCE_RETENTION_DAYS * 86400000)
              : null,
        })
        .returning({ id: safetyCases.id });
      if (kind === 'CSAM_SUSPECTED') {
        await tx
          .update(users)
          .set({
            accountStatus: 'RESTRICTED',
            suspendedUntil: null,
            suspensionReason: CSAM_RESTRICTION_REASON,
            updatedAt: now,
          })
          .where(and(eq(users.id, uploader.userId), ne(users.accountStatus, 'BANNED')));
      }
      return created.id;
    });

    await recordAuditLog({
      actorUserId: uploader.userId,
      targetUserId: uploader.userId,
      category: 'MODERATION',
      eventType: `SAFETY_UPLOAD_HELD_${kind}`,
      ipAddress: uploader.ipAddress,
      userAgent: uploader.userAgent,
      metadata: { caseId, sha256: upload.sha256 },
    });

    return kind === 'CSAM_SUSPECTED'
      ? {
          outcome: 'HELD',
          status: 403,
          error: 'This upload was held for safety review and your account is restricted until it is reviewed.',
        }
      : {
          outcome: 'HELD',
          status: 422,
          error:
            'This media may contain nudity, which is not allowed (Policy §1.3). It was held for moderator review and was not published.',
        };
  }

  await writePlainFile('media', storageKey, upload.buffer);
  try {
    const [media] = await db
      .insert(postMedia)
      .values({
        uploaderId: uploader.userId,
        storageKey,
        url: publicMediaUrl(storageKey),
        mimeType: upload.mimeType,
        mediaType: upload.mediaType,
        sizeBytes: upload.buffer.length,
        altText: upload.altText,
        sha256: upload.sha256,
        scanStatus: 'CLEARED',
        scanProvider: `${scanners.csam.name}+${scanners.nudity.name}`,
        scannedAt: new Date(),
      })
      .returning();
    return { outcome: 'CLEARED', media };
  } catch (error) {
    await removeFile('media', storageKey);
    throw error;
  }
}

// The full zero-tolerance response. Runs for automatic hash matches (actor null)
// and for admin-confirmed cases.
export async function applyConfirmedCsamResponse(params: {
  caseId: string;
  actor: { userId: string; role: UserRole } | null;
  notes: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: boolean; error?: string }> {
  const [safetyCase] = await db.select().from(safetyCases).where(eq(safetyCases.id, params.caseId)).limit(1);
  if (!safetyCase) return { ok: false, error: 'Safety case not found.' };

  const now = new Date();
  const banReason = 'Permanently banned under Policy §1.1 — Zero Tolerance for CSAM / Child Sexual Exploitation.';
  const { walletAddress } = await buildSubjectSnapshot(safetyCase.subjectUserId, {});
  const snapshotWallet = (JSON.parse(safetyCase.subjectSnapshotJson) as { walletAddress?: string }).walletAddress;
  const walletToBan = walletAddress ?? snapshotWallet ?? null;

  const plainCopies = await db.transaction(async (tx) => {
    await banAccountInTx(tx, safetyCase.subjectUserId, banReason, now);

    if (walletToBan) {
      await tx
        .insert(bannedWallets)
        .values({ walletAddress: walletToBan, reason: 'CSAM', safetyCaseId: safetyCase.id })
        .onConflictDoUpdate({ target: bannedWallets.walletAddress, set: { reason: 'CSAM', safetyCaseId: safetyCase.id } });
    }

    await tx
      .insert(mediaHashVerdicts)
      .values({ sha256: safetyCase.mediaSha256, verdict: 'BLOCK_CSAM', safetyCaseId: safetyCase.id })
      .onConflictDoUpdate({
        target: mediaHashVerdicts.sha256,
        set: { verdict: 'BLOCK_CSAM', safetyCaseId: safetyCase.id },
      });

    const affectedMedia = await tx
      .update(postMedia)
      .set({ scanStatus: 'BLOCKED_CSAM' })
      .where(eq(postMedia.sha256, safetyCase.mediaSha256))
      .returning({ storageKey: postMedia.storageKey, url: postMedia.url, postId: postMedia.postId });

    const postIds = affectedMedia.map((m) => m.postId).filter((id): id is string => Boolean(id));
    if (postIds.length > 0) {
      await tx
        .update(posts)
        .set({ moderationStatus: 'REMOVED', moderationReason: banReason, updatedAt: now })
        .where(inArray(posts.id, postIds));
    }

    let moderationActionId: string | null = null;
    if (params.actor) {
      const [action] = await tx
        .insert(moderationActions)
        .values({
          reportId: safetyCase.reportId,
          moderatorId: params.actor.userId,
          targetUserId: safetyCase.subjectUserId,
          targetPostId: postIds[0] ?? null,
          actionType: 'LEGAL_ESCALATION',
          policyClause: CSAM_POLICY_CLAUSE,
          publicExplanation: banReason,
          internalNotes: params.notes.slice(0, 2000),
        })
        .returning({ id: moderationActions.id });
      moderationActionId = action.id;
    }

    if (safetyCase.reportId) {
      await tx
        .update(reports)
        .set({
          status: 'ESCALATED_LEGAL',
          assignedModeratorId: params.actor?.userId ?? null,
          updatedAt: now,
        })
        .where(eq(reports.id, safetyCase.reportId));
    }

    await tx
      .update(safetyCases)
      .set({
        status: 'CONFIRMED',
        reviewedByUserId: params.actor?.userId ?? null,
        reviewNotes: params.notes.slice(0, 2000),
        reviewedAt: now,
        moderationActionId,
        legalReportStatus: 'PENDING',
        retainUntil: new Date(now.getTime() + EVIDENCE_RETENTION_DAYS * 86400000),
      })
      .where(eq(safetyCases.id, safetyCase.id));

    return affectedMedia;
  });

  // The encrypted evidence copy is the only one kept; plaintext copies are destroyed.
  for (const media of plainCopies) {
    if (!media.url.startsWith('/uploads/')) await removeFile('media', media.storageKey);
  }

  await recordAuditLog({
    actorUserId: params.actor?.userId ?? null,
    targetUserId: safetyCase.subjectUserId,
    category: 'MODERATION',
    eventType: 'SAFETY_CSAM_CONFIRMED',
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: {
      caseId: safetyCase.id,
      kind: safetyCase.kind,
      automatic: params.actor === null,
      mediaCopiesRemoved: plainCopies.length,
    },
  });

  return { ok: true };
}

// Called when a user reports a post for CSAM: preserve the media as encrypted
// evidence immediately (before the author can delete it) and stop serving it.
export async function preserveReportedPostMedia(params: {
  reportId: string;
  postId: string;
  authorUserId: string;
  ipAddress: string;
  userAgent: string;
}): Promise<number> {
  const evidenceKey = getEvidenceKey();
  const mediaRows = await db
    .select()
    .from(postMedia)
    .where(and(eq(postMedia.postId, params.postId), eq(postMedia.scanStatus, 'CLEARED')));

  let preserved = 0;
  for (const media of mediaRows) {
    const caseId = crypto.randomUUID();
    let evidencePath: string | null = null;
    const plain = await readStoredMediaFile(media);
    if (plain && evidenceKey) {
      evidencePath = await writeEncryptedFile('evidence', `${caseId}.enc`, plain, evidenceKey);
    } else {
      console.error(`CSAM report ${params.reportId}: media ${media.id} could not be preserved.`);
    }
    const { snapshot } = await buildSubjectSnapshot(params.authorUserId, {
      postId: params.postId,
      mediaUploadedAt: media.createdAt.toISOString(),
    });
    await db.transaction(async (tx) => {
      await tx.update(postMedia).set({ scanStatus: 'HELD_CSAM_REVIEW' }).where(eq(postMedia.id, media.id));
      await tx.insert(safetyCases).values({
        id: caseId,
        kind: 'CSAM_REPORTED',
        mediaId: media.id,
        mediaSha256: media.sha256,
        mediaMimeType: media.mimeType,
        evidencePath,
        subjectUserId: params.authorUserId,
        subjectSnapshotJson: JSON.stringify(snapshot),
        detectionSource: 'USER_REPORT',
        detectionDetailJson: JSON.stringify({ reportId: params.reportId, preserved: Boolean(evidencePath) }),
        reportId: params.reportId,
        retainUntil: new Date(Date.now() + EVIDENCE_RETENTION_DAYS * 86400000),
      });
    });
    preserved += 1;
  }

  if (preserved > 0) {
    await recordAuditLog({
      targetUserId: params.authorUserId,
      category: 'MODERATION',
      eventType: 'SAFETY_REPORTED_MEDIA_PRESERVED',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { reportId: params.reportId, postId: params.postId, mediaCount: preserved },
    });
  }
  return preserved;
}

async function restoreQuarantinedMedia(tx: Tx, mediaId: string | null, evidencePath: string | null) {
  if (!mediaId) return;
  const [media] = await tx.select().from(postMedia).where(eq(postMedia.id, mediaId)).limit(1);
  if (!media) return;
  if (evidencePath?.startsWith('quarantine/')) {
    const key = getEvidenceKey();
    if (!key) throw new Error('Evidence key unavailable.');
    const plain = await readEncryptedFile(evidencePath, key);
    await writePlainFile('media', media.storageKey, plain).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
  }
  await tx
    .update(postMedia)
    .set({ scanStatus: 'CLEARED', url: media.url.startsWith('/uploads/') ? media.url : publicMediaUrl(media.storageKey) })
    .where(eq(postMedia.id, media.id));
}

export async function decideSafetyCase(params: {
  caseId: string;
  decision: 'CONFIRM' | 'CLEAR';
  reviewer: { userId: string; role: UserRole };
  notes: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: boolean; error?: string }> {
  const [safetyCase] = await db.select().from(safetyCases).where(eq(safetyCases.id, params.caseId)).limit(1);
  if (!safetyCase) return { ok: false, error: 'Safety case not found.' };
  if (safetyCase.status !== 'PENDING_REVIEW') return { ok: false, error: 'This case has already been decided.' };
  if (isCsamCaseKind(safetyCase.kind) && params.reviewer.role !== 'ADMIN') {
    return { ok: false, error: 'Only administrators may decide child-safety cases.' };
  }
  const notes = params.notes.trim();
  if (notes.length < 10) return { ok: false, error: 'Record review notes of at least 10 characters.' };

  const now = new Date();

  if (isCsamCaseKind(safetyCase.kind) && params.decision === 'CONFIRM') {
    return applyConfirmedCsamResponse({
      caseId: safetyCase.id,
      actor: params.reviewer,
      notes,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
  }

  if (safetyCase.kind === 'NUDITY_FLAGGED' && params.decision === 'CONFIRM') {
    const [target] = await db.select().from(users).where(eq(users.id, safetyCase.subjectUserId)).limit(1);
    if (target) {
      const perm = canPerformModerationAction(params.reviewer.role, target.role as UserRole, 'PERMANENT_BAN');
      if (!perm.allowed) return { ok: false, error: perm.reason };
    }
    const banReason = 'Permanently banned under Policy §1.3 — Prohibition on All Nudity and Sexual Content.';
    const actionId = await db.transaction(async (tx) => {
      let moderationActionId: string | null = null;
      if (target) {
        await banAccountInTx(tx, target.id, banReason, now);
        if (target.walletAddress) {
          await tx
            .insert(bannedWallets)
            .values({ walletAddress: target.walletAddress, reason: 'NUDITY', safetyCaseId: safetyCase.id })
            .onConflictDoNothing();
        }
        const [action] = await tx
          .insert(moderationActions)
          .values({
            moderatorId: params.reviewer.userId,
            targetUserId: target.id,
            actionType: 'PERMANENT_BAN',
            policyClause: NUDITY_POLICY_CLAUSE,
            publicExplanation: banReason,
            internalNotes: notes.slice(0, 2000),
          })
          .returning({ id: moderationActions.id });
        moderationActionId = action.id;
      }
      await tx
        .insert(mediaHashVerdicts)
        .values({ sha256: safetyCase.mediaSha256, verdict: 'BLOCK_NUDITY', safetyCaseId: safetyCase.id })
        .onConflictDoNothing();
      if (safetyCase.mediaId) {
        await tx.update(postMedia).set({ scanStatus: 'BLOCKED_NUDITY' }).where(eq(postMedia.id, safetyCase.mediaId));
      }
      await tx
        .update(safetyCases)
        .set({
          status: 'CONFIRMED',
          reviewedByUserId: params.reviewer.userId,
          reviewNotes: notes.slice(0, 2000),
          reviewedAt: now,
          moderationActionId,
        })
        .where(eq(safetyCases.id, safetyCase.id));
      return moderationActionId;
    });

    if (actionId && target) {
      await createNotification({
        userId: target.id,
        type: 'MODERATION_ACTION',
        title: 'Moderation notice: PERMANENT BAN',
        body: `${NUDITY_POLICY_CLAUSE} — ${banReason} You may submit an appeal.`,
        metadata: { moderationActionId: actionId },
      });
    }
  } else {
    // CLEAR: the reviewer found no violation.
    let followUpNudityCase = false;
    await db.transaction(async (tx) => {
      const detail = JSON.parse(safetyCase.detectionDetailJson) as { nudity?: { result?: string } };
      followUpNudityCase = safetyCase.kind === 'CSAM_SUSPECTED' && detail.nudity?.result === 'FLAGGED';

      if (followUpNudityCase && safetyCase.mediaId) {
        // Not CSAM, but the nudity scan also flagged it: hand it to the nudity queue instead of publishing.
        await tx.update(postMedia).set({ scanStatus: 'HELD_NUDITY' }).where(eq(postMedia.id, safetyCase.mediaId));
        await tx.insert(safetyCases).values({
          kind: 'NUDITY_FLAGGED',
          mediaId: safetyCase.mediaId,
          mediaSha256: safetyCase.mediaSha256,
          mediaMimeType: safetyCase.mediaMimeType,
          evidencePath: safetyCase.evidencePath,
          subjectUserId: safetyCase.subjectUserId,
          subjectSnapshotJson: safetyCase.subjectSnapshotJson,
          detectionSource: 'CLASSIFIER',
          detectionDetailJson: safetyCase.detectionDetailJson,
        });
      } else {
        await restoreQuarantinedMedia(tx, safetyCase.mediaId, safetyCase.evidencePath);
      }

      if (safetyCase.kind === 'NUDITY_FLAGGED') {
        await tx
          .insert(mediaHashVerdicts)
          .values({ sha256: safetyCase.mediaSha256, verdict: 'ALLOW_NUDITY_FALSE_POSITIVE', safetyCaseId: safetyCase.id })
          .onConflictDoNothing();
      }

      if (safetyCase.kind === 'CSAM_SUSPECTED') {
        await tx
          .update(users)
          .set({ accountStatus: 'ACTIVE', suspendedUntil: null, suspensionReason: null, updatedAt: now })
          .where(
            and(
              eq(users.id, safetyCase.subjectUserId),
              eq(users.accountStatus, 'RESTRICTED'),
              eq(users.suspensionReason, CSAM_RESTRICTION_REASON)
            )
          );
      }

      if (safetyCase.kind === 'CSAM_REPORTED' && safetyCase.reportId) {
        const pendingSiblings = await tx
          .select({ id: safetyCases.id })
          .from(safetyCases)
          .where(
            and(
              eq(safetyCases.reportId, safetyCase.reportId),
              eq(safetyCases.status, 'PENDING_REVIEW'),
              ne(safetyCases.id, safetyCase.id)
            )
          );
        if (pendingSiblings.length === 0) {
          const [report] = await tx.select().from(reports).where(eq(reports.id, safetyCase.reportId)).limit(1);
          if (report?.targetPostId) {
            await tx
              .update(posts)
              .set({ moderationStatus: 'VISIBLE', moderationReason: null, updatedAt: now })
              .where(
                and(
                  eq(posts.id, report.targetPostId),
                  eq(posts.moderationReason, HIDDEN_PENDING_SAFETY_REVIEW)
                )
              );
          }
          await tx
            .update(reports)
            .set({ status: 'RESOLVED_NO_VIOLATION', assignedModeratorId: params.reviewer.userId, updatedAt: now })
            .where(eq(reports.id, safetyCase.reportId));
        }
      }

      await tx
        .update(safetyCases)
        .set({
          status: 'CLEARED',
          reviewedByUserId: params.reviewer.userId,
          reviewNotes: notes.slice(0, 2000),
          reviewedAt: now,
          retainUntil: null,
        })
        .where(eq(safetyCases.id, safetyCase.id));
    });

    if (safetyCase.evidencePath && !followUpNudityCase) {
      await removeEncryptedFile(safetyCase.evidencePath);
    }
  }

  await recordAuditLog({
    actorUserId: params.reviewer.userId,
    targetUserId: safetyCase.subjectUserId,
    category: 'MODERATION',
    eventType: `SAFETY_CASE_${params.decision}`,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: { caseId: safetyCase.id, kind: safetyCase.kind },
  });

  return { ok: true };
}

export async function markLegalReportSubmitted(params: {
  caseId: string;
  reference: string;
  adminUserId: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: boolean; error?: string }> {
  const reference = params.reference.trim();
  if (reference.length < 3) return { ok: false, error: 'Enter the reference number issued by the reporting authority.' };

  const updated = await db
    .update(safetyCases)
    .set({ legalReportStatus: 'SUBMITTED', legalReportReference: reference.slice(0, 200), legalReportedAt: new Date() })
    .where(and(eq(safetyCases.id, params.caseId), eq(safetyCases.legalReportStatus, 'PENDING')))
    .returning({ id: safetyCases.id, subjectUserId: safetyCases.subjectUserId });
  if (updated.length === 0) return { ok: false, error: 'Case is not awaiting a legal report.' };

  await recordAuditLog({
    actorUserId: params.adminUserId,
    category: 'MODERATION',
    eventType: 'SAFETY_LEGAL_REPORT_SUBMITTED',
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: { caseId: params.caseId, reference: reference.slice(0, 200) },
  });
  return { ok: true };
}

export function canViewCaseMedia(safetyCase: { kind: string; status: string; evidencePath: string | null }, role: UserRole) {
  if (!safetyCase.evidencePath || safetyCase.status !== 'PENDING_REVIEW') return false;
  // Known hash matches are already verified by the hash-list operator; nobody needs to see them.
  if (safetyCase.kind === 'CSAM_HASH_MATCH') return false;
  if (isCsamCaseKind(safetyCase.kind)) return role === 'ADMIN';
  return role === 'ADMIN' || role === 'MODERATOR';
}

export async function listSafetyCases(role: UserRole) {
  const rows = await db
    .select()
    .from(safetyCases)
    .where(role === 'ADMIN' ? undefined : eq(safetyCases.kind, 'NUDITY_FLAGGED'))
    .orderBy(desc(safetyCases.createdAt))
    .limit(100);

  return rows.map((row) => {
    const snapshot = JSON.parse(row.subjectSnapshotJson) as Record<string, unknown>;
    // Moderators reviewing nudity never need the wallet address or upload network data.
    const visibleSnapshot =
      role === 'ADMIN'
        ? snapshot
        : { username: snapshot.username ?? null, publicId: snapshot.publicId ?? null };
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      mediaMimeType: row.mediaMimeType,
      mediaSha256: row.mediaSha256,
      detectionSource: row.detectionSource,
      detection: JSON.parse(row.detectionDetailJson) as Record<string, unknown>,
      subject: visibleSnapshot,
      reportId: row.reportId,
      reviewNotes: row.reviewNotes,
      reviewedAt: row.reviewedAt,
      legalReportStatus: row.legalReportStatus,
      legalReportReference: row.legalReportReference,
      legalReportedAt: row.legalReportedAt,
      retainUntil: row.retainUntil,
      createdAt: row.createdAt,
      canViewMedia: canViewCaseMedia(row, role),
    };
  });
}

export async function readCaseMediaForReview(params: {
  caseId: string;
  viewer: { userId: string; role: UserRole };
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: true; data: Buffer; mimeType: string } | { ok: false; status: number; error: string }> {
  const [safetyCase] = await db.select().from(safetyCases).where(eq(safetyCases.id, params.caseId)).limit(1);
  if (!safetyCase) return { ok: false, status: 404, error: 'Case not found.' };
  if (!canViewCaseMedia(safetyCase, params.viewer.role)) {
    return { ok: false, status: 403, error: 'You are not permitted to view this media.' };
  }
  const key = getEvidenceKey();
  if (!key) return { ok: false, status: 503, error: 'Evidence key unavailable.' };

  await recordAuditLog({
    actorUserId: params.viewer.userId,
    targetUserId: safetyCase.subjectUserId,
    category: 'MODERATION',
    eventType: 'SAFETY_CASE_MEDIA_VIEWED',
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: { caseId: safetyCase.id, kind: safetyCase.kind },
  });

  const data = await readEncryptedFile(safetyCase.evidencePath!, key);
  return { ok: true, data, mimeType: safetyCase.mediaMimeType };
}

export async function getWalletBan(walletAddress: string): Promise<{ reason: string } | null> {
  const [row] = await db
    .select({ reason: bannedWallets.reason })
    .from(bannedWallets)
    .where(eq(bannedWallets.walletAddress, walletAddress))
    .limit(1);
  return row ?? null;
}

export async function hasPendingSafetyCaseForReport(reportId: string): Promise<boolean> {
  const rows = await db
    .select({ id: safetyCases.id })
    .from(safetyCases)
    .where(and(eq(safetyCases.reportId, reportId), eq(safetyCases.status, 'PENDING_REVIEW')))
    .limit(1);
  return rows.length > 0;
}

export async function isChildSafetyAction(moderationActionId: string): Promise<boolean> {
  const rows = await db
    .select({ policyClause: moderationActions.policyClause })
    .from(moderationActions)
    .where(eq(moderationActions.id, moderationActionId))
    .limit(1);
  return rows[0]?.policyClause === CSAM_POLICY_CLAUSE;
}

// An overturned nudity ban must also lift the wallet ban and the hash block it created.
export async function revertNudityCaseForOverturnedAction(tx: Tx, moderationActionId: string): Promise<void> {
  const [safetyCase] = await tx
    .select()
    .from(safetyCases)
    .where(
      and(
        eq(safetyCases.moderationActionId, moderationActionId),
        eq(safetyCases.kind, 'NUDITY_FLAGGED'),
        eq(safetyCases.status, 'CONFIRMED')
      )
    )
    .limit(1);
  if (!safetyCase) return;

  await tx.delete(bannedWallets).where(eq(bannedWallets.safetyCaseId, safetyCase.id));
  await tx.delete(mediaHashVerdicts).where(eq(mediaHashVerdicts.safetyCaseId, safetyCase.id));
  await tx
    .insert(mediaHashVerdicts)
    .values({ sha256: safetyCase.mediaSha256, verdict: 'ALLOW_NUDITY_FALSE_POSITIVE', safetyCaseId: safetyCase.id })
    .onConflictDoNothing();
  await restoreQuarantinedMedia(tx, safetyCase.mediaId, safetyCase.evidencePath);
  await tx
    .update(safetyCases)
    .set({ status: 'CLEARED', reviewNotes: `${safetyCase.reviewNotes}\n[Overturned on appeal]`.slice(0, 2000) })
    .where(eq(safetyCases.id, safetyCase.id));
}
