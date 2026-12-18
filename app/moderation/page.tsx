'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../../src/components/AppShell';
import { SafetyCasesPanel } from '../../src/components/SafetyCasesPanel';
import { useApp } from '../../src/components/AppProvider';
import { apiFetch } from '../../src/lib/client-api';
import type { ModerationActionType } from '../../src/lib/domain/policy';

interface ModReport {
  id: string;
  targetType: string;
  targetPostId: string | null;
  targetUserId: string | null;
  category: string;
  details: string;
  priority: string;
  status: string;
  reporterUsername: string;
  createdAt: string;
  targetUser: {
    userId: string;
    publicId: string;
    username: string;
    displayName: string;
    role: string;
    accountStatus: string;
  } | null;
  evidence: Record<string, unknown>;
}

interface ModAppeal {
  id: string;
  moderationActionId: string;
  statement: string;
  status: string;
  actionType: string;
  policyClause: string;
  publicExplanation: string;
  appellantUsername: string;
  appellantDisplayName: string;
  createdAt: string;
}

interface IntegrityReport {
  expiredActiveSessions: number;
  revokedDeviceSessions: number;
  staleUnattachedMedia: number;
  deletedPostNotifications: number;
  likeCountMismatches: number;
  followerCountMismatches: number;
  healthy: boolean;
}

interface ModDashboardPayload {
  ok: boolean;
  reports: ModReport[];
  appeals: ModAppeal[];
  recentActions: Array<{
    id: string;
    actionType: string;
    policyClause: string;
    publicExplanation: string;
    internalNotes: string;
    targetUsername: string;
    createdAt: string;
  }>;
  auditTrail: Array<{
    id: string;
    eventType: string;
    metadataJson: string;
    createdAt: string;
  }>;
  integrity: IntegrityReport;
}

export default function ModerationDashboardPage() {
  const { user, loadingAuth } = useApp();
  const [data, setData] = useState<ModDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbiddenError, setForbiddenError] = useState<string | null>(null);
  const [tab, setTab] = useState<'queue' | 'safety' | 'appeals' | 'history' | 'integrity'>('queue');

  const [selectedReport, setSelectedReport] = useState<ModReport | null>(null);
  const [actionType, setActionType] = useState<ModerationActionType>('NO_VIOLATION');
  const [policyClause, setPolicyClause] = useState('Policy §1.8 — Protected Expression Review');
  const [publicExplanation, setPublicExplanation] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [durationHours, setDurationHours] = useState('72');

  const [appealExplanation, setAppealExplanation] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setForbiddenError(null);
    const res = await apiFetch<ModDashboardPayload>('/api/moderation');
    setLoading(false);
    if (!res.ok) {
      setForbiddenError(res.data.error || 'Access denied.');
      return;
    }
    setData(res.data);
  }, []);

  useEffect(() => {
    if (loadingAuth) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadDashboard();
    });
    return () => {
      cancelled = true;
    };
  }, [loadingAuth, loadDashboard]);

  const handleActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReport || !selectedReport.targetUserId) return;
    setBusy(true);
    setError(null);
    setFeedback(null);

    const res = await apiFetch('/api/moderation', {
      method: 'POST',
      body: JSON.stringify({
        mode: 'ACTION',
        reportId: selectedReport.id,
        targetUserId: selectedReport.targetUserId,
        targetPostId: selectedReport.targetPostId,
        actionType,
        policyClause,
        publicExplanation,
        internalNotes,
        durationHours:
          actionType === 'TEMP_RESTRICTION' || actionType === 'TEMP_SUSPENSION'
            ? Number(durationHours) || 72
            : null,
      }),
    });

    setBusy(false);
    if (!res.ok) {
      setError(res.data.error || 'Could not apply moderation action.');
      return;
    }

    setFeedback(`Action ${actionType} recorded and user notified transparently.`);
    setSelectedReport(null);
    setPublicExplanation('');
    setInternalNotes('');
    await loadDashboard();
  };

  const handleAppealDecision = async (
    appealId: string,
    decision: 'APPROVED_OVERTURNED' | 'DENIED'
  ) => {
    if (appealExplanation.trim().length < 10) {
      setError('Enter a clear written explanation (at least 10 characters) before deciding an appeal.');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);

    const res = await apiFetch('/api/moderation', {
      method: 'POST',
      body: JSON.stringify({
        mode: 'APPEAL_DECISION',
        appealId,
        decision,
        explanation: appealExplanation,
      }),
    });

    setBusy(false);
    if (!res.ok) {
      setError(res.data.error || 'Could not resolve appeal.');
      return;
    }

    setFeedback(`Appeal marked ${decision}.`);
    setAppealExplanation('');
    await loadDashboard();
  };

  const handleReconcileGhosts = async () => {
    setBusy(true);
    const res = await apiFetch<{ ok: boolean; integrity: IntegrityReport }>(
      '/api/moderation',
      { method: 'PUT' }
    );
    setBusy(false);
    if (res.ok && data) {
      setData({ ...data, integrity: res.data.integrity });
      setFeedback('Database ghost/orphan reconciliation completed.');
    }
  };

  return (
    <AppShell>
      <div className="px-4 sm:px-6 pt-6 pb-3 border-b border-[#E6E3DC] dark:border-[#24262B] space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold">
              Human Moderation Console
            </h1>
            <p className="text-xs text-[#6B6A65] dark:text-[#969691] mt-0.5">
              Policy-based review · No automated bans except known CSAM hash matches · Private account data redacted
            </p>
          </div>
          {data && (
            <button
              type="button"
              onClick={loadDashboard}
              aria-label="Refresh moderation queue"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-[#D8D4CB] dark:border-[#2E3138]"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}
        </div>

        {data && (
          <div role="tablist" className="flex items-center gap-5 overflow-x-auto">
            {(
              [
                {
                  id: 'queue',
                  label: `Report Queue (${data.reports.filter((r) => r.status === 'OPEN' || r.status === 'ESCALATED_LEGAL').length})`,
                },
                { id: 'safety', label: 'Safety Cases' },
                {
                  id: 'appeals',
                  label: `Appeals (${data.appeals.filter((a) => a.status === 'PENDING').length})`,
                },
                { id: 'history', label: 'Action & Audit Log' },
                { id: 'integrity', label: 'Integrity Audit' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`pb-2.5 text-xs sm:text-sm whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  tab === t.id
                    ? 'border-[#141413] dark:border-[#F2F1ED] font-semibold'
                    : 'border-transparent text-[#6B6A65] dark:text-[#969691]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="p-4 sm:p-6 space-y-5">
        {loading ? (
          <div className="py-14 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
          </div>
        ) : forbiddenError || !data ? (
          <div
            role="alert"
            className="p-6 rounded-xl border border-[#9A3412]/40 bg-white dark:bg-[#15171A] space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[#9A3412] dark:text-[#FCA5A5]">
              <ShieldAlert className="w-5 h-5" />
              <span>Protected Administrative Area (403 Forbidden)</span>
            </div>
            <p className="text-sm text-[#575652] dark:text-[#A1A19D]">
              {forbiddenError ||
                'This console is restricted exclusively to authorized human moderators signed in with a moderator account.'}
            </p>
            <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
              {user
                ? `Signed in as @${user.username} (Role: ${user.role}). Ordinary accounts cannot access moderation endpoints.`
                : 'You are not signed in.'}
            </p>
            <Link
              href="/"
              className="inline-block px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
            >
              Return to Public Square
            </Link>
          </div>
        ) : (
          <>
            {feedback && (
              <p
                role="status"
                className="p-3 rounded-lg bg-[#F0FDF4] dark:bg-[#052E16]/40 border border-[#15803D]/30 text-xs text-[#166534] dark:text-[#86EFAC]"
              >
                {feedback}
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#3B1212]/40 border border-[#9A3412]/30 text-xs text-[#9A3412] dark:text-[#FCA5A5]"
              >
                {error}
              </p>
            )}

            {tab === 'queue' && (
              <div className="space-y-4">
                {data.reports.length === 0 ? (
                  <p className="text-sm text-[#6B6A65]">No reports in queue.</p>
                ) : (
                  data.reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="p-5 rounded-xl border border-[#E6E3DC] dark:border-[#262930] bg-white dark:bg-[#15171A] space-y-3"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#141413] dark:text-[#F2F1ED]">
                          {rep.category.replace(/_/g, ' ')} · Priority: {rep.priority}
                        </span>
                        <span className="font-mono text-[#787771]">
                          Status: {rep.status} · {new Date(rep.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
                        Reported by @{rep.reporterUsername} · Target:{' '}
                        <strong>@{rep.targetUser?.username || 'unknown'}</strong> (Account{' '}
                        {rep.targetUser?.accountStatus})
                      </p>

                      <p className="text-sm text-[#1C1B19] dark:text-[#E5E4DF]">
                        {rep.details}
                      </p>

                      <div className="p-3 rounded-lg bg-[#FAF9F6] dark:bg-[#0D0E10] border border-[#E6E3DC] dark:border-[#262930] text-xs font-mono space-y-1">
                        <p className="font-semibold text-[#575652] dark:text-[#A1A19D]">
                          Preserved Redacted Evidence Snapshot:
                        </p>
                        <p className="whitespace-pre-wrap break-words text-[#141413] dark:text-[#F2F1ED]">
                          {String(
                            rep.evidence.contentAtReportTime ||
                              rep.evidence.bioAtReportTime ||
                              JSON.stringify(rep.evidence)
                          )}
                        </p>
                      </div>

                      {selectedReport?.id === rep.id ? (
                        <form
                          onSubmit={handleActionSubmit}
                          className="pt-4 border-t border-[#E6E3DC] dark:border-[#262930] space-y-3"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label htmlFor="mod-action-type" className="block text-xs font-semibold">
                                Decision
                              </label>
                              <select
                                id="mod-action-type"
                                value={actionType}
                                onChange={(e) =>
                                  setActionType(e.target.value as ModerationActionType)
                                }
                                className="w-full px-3 py-2 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-[#FAF9F6] dark:bg-[#0D0E10] text-xs"
                              >
                                <option value="NO_VIOLATION">No Violation (Protected Speech)</option>
                                <option value="CONTENT_WARNING">Add Content Warning Label</option>
                                <option value="CONTENT_REMOVAL">Remove Violating Post</option>
                                <option value="ACCOUNT_WARNING">Issue Formal Warning</option>
                                <option value="TEMP_RESTRICTION">Temporary Posting Restriction</option>
                                <option value="TEMP_SUSPENSION">Temporary Account Suspension</option>
                                <option value="PERMANENT_BAN">Permanent Ban</option>
                                <option value="LEGAL_ESCALATION">Legal Escalation & Ban</option>
                                <option value="RESTORE_ACCOUNT">Restore Account to Active</option>
                              </select>
                            </div>

                            {(actionType === 'TEMP_RESTRICTION' ||
                              actionType === 'TEMP_SUSPENSION') && (
                              <div className="space-y-1">
                                <label htmlFor="mod-duration" className="block text-xs font-semibold">
                                  Duration (hours)
                                </label>
                                <input
                                  id="mod-duration"
                                  type="number"
                                  min={1}
                                  max={8760}
                                  value={durationHours}
                                  onChange={(e) => setDurationHours(e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-[#FAF9F6] dark:bg-[#0D0E10] text-xs font-mono"
                                />
                              </div>
                            )}
                          </div>

                          <div className="space-y-1">
                            <label htmlFor="mod-clause" className="block text-xs font-semibold">
                              Cited Policy Clause
                            </label>
                            <input
                              id="mod-clause"
                              type="text"
                              required
                              value={policyClause}
                              onChange={(e) => setPolicyClause(e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-[#FAF9F6] dark:bg-[#0D0E10] text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor="mod-public-exp" className="block text-xs font-semibold">
                              Transparent Public Explanation (sent to account owner)
                            </label>
                            <textarea
                              id="mod-public-exp"
                              rows={2}
                              required
                              value={publicExplanation}
                              onChange={(e) => setPublicExplanation(e.target.value)}
                              placeholder="Explain clearly why this action was taken or why speech was upheld..."
                              className="w-full px-3 py-2 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-[#FAF9F6] dark:bg-[#0D0E10] text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor="mod-internal-notes" className="block text-xs font-semibold">
                              Internal Moderator Notes (strictly private, never sent to users)
                            </label>
                            <textarea
                              id="mod-internal-notes"
                              rows={2}
                              value={internalNotes}
                              onChange={(e) => setInternalNotes(e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-[#FAF9F6] dark:bg-[#0D0E10] text-xs"
                            />
                          </div>

                          <div className="flex gap-2">
                            <button
                              type="submit"
                              disabled={busy}
                              className="px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
                            >
                              {busy ? 'Recording...' : 'Confirm Human Decision'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedReport(null)}
                              className="px-4 py-2 rounded-lg border border-[#D8D4CB] text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedReport(rep)}
                          className="px-3.5 py-2 rounded-lg bg-[#1E40AF] text-white text-xs font-semibold"
                        >
                          Review &amp; Record Decision
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'safety' && <SafetyCasesPanel />}

            {tab === 'appeals' && (
              <div className="space-y-4">
                {data.appeals.length === 0 ? (
                  <p className="text-sm text-[#6B6A65]">No appeals submitted.</p>
                ) : (
                  data.appeals.map((ap) => (
                    <div
                      key={ap.id}
                      className="p-5 rounded-xl border border-[#E6E3DC] dark:border-[#262930] bg-white dark:bg-[#15171A] space-y-3"
                    >
                      <div className="flex justify-between text-xs">
                        <strong>
                          @{ap.appellantUsername} appealing {ap.actionType}
                        </strong>
                        <span className="font-mono text-[#787771]">{ap.status}</span>
                      </div>
                      <p className="text-xs text-[#6B6A65]">{ap.policyClause}</p>
                      <p className="text-sm">{ap.statement}</p>

                      {ap.status === 'PENDING' && (
                        <div className="pt-3 border-t border-[#ECEAE4] dark:border-[#22252B] space-y-2.5">
                          <label htmlFor={`ap-exp-${ap.id}`} className="block text-xs font-semibold">
                            Written Appeal Decision Explanation
                          </label>
                          <textarea
                            id={`ap-exp-${ap.id}`}
                            rows={2}
                            value={appealExplanation}
                            onChange={(e) => setAppealExplanation(e.target.value)}
                            className="w-full p-2.5 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-[#FAF9F6] dark:bg-[#0D0E10] text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleAppealDecision(ap.id, 'APPROVED_OVERTURNED')
                              }
                              className="px-3.5 py-2 rounded-lg bg-[#15803D] text-white text-xs font-semibold"
                            >
                              Approve &amp; Restore Account
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAppealDecision(ap.id, 'DENIED')}
                              className="px-3.5 py-2 rounded-lg bg-[#9A3412] text-white text-xs font-semibold"
                            >
                              Deny Appeal
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'history' && (
              <div className="space-y-4">
                <h2 className="font-display text-lg font-semibold">
                  Recent Moderation Decisions
                </h2>
                <div className="divide-y divide-[#E6E3DC] dark:divide-[#24262B] border-y border-[#E6E3DC] dark:border-[#24262B]">
                  {data.recentActions.map((act) => (
                    <div key={act.id} className="py-3.5 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <strong>
                          {act.actionType} on @{act.targetUsername}
                        </strong>
                        <span className="font-mono text-[#787771]">
                          {new Date(act.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[#575652] dark:text-[#A1A19D]">
                        {act.policyClause} — {act.publicExplanation}
                      </p>
                      {act.internalNotes && (
                        <p className="font-mono text-[#787771]">
                          Internal note: {act.internalNotes}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'integrity' && (
              <div className="space-y-5">
                <div className="p-5 rounded-xl border border-[#E6E3DC] dark:border-[#262930] bg-white dark:bg-[#15171A] space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                      {data.integrity.healthy ? (
                        <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                      ) : (
                        <ShieldCheck className="w-5 h-5 text-[#9A3412]" />
                      )}
                      <h2 className="font-display text-lg font-semibold">
                        Ghost &amp; Orphan State Audit
                      </h2>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleReconcileGhosts}
                      className="px-4 py-2 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold"
                    >
                      Run Reconciliation Cleanup
                    </button>
                  </div>

                  <dl className="divide-y divide-[#ECEAE4] dark:divide-[#22252B] text-xs tabular-nums">
                    {[
                      ['Expired active sessions', data.integrity.expiredActiveSessions],
                      ['Sessions on revoked devices', data.integrity.revokedDeviceSessions],
                      ['Stale unattached media (>24h)', data.integrity.staleUnattachedMedia],
                      ['Notifications pointing to deleted posts', data.integrity.deletedPostNotifications],
                      ['Post like-count mismatches', data.integrity.likeCountMismatches],
                      ['Profile follower-count mismatches', data.integrity.followerCountMismatches],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="py-2.5 flex justify-between">
                        <dt className="text-[#575652] dark:text-[#A1A19D]">{label}</dt>
                        <dd className="font-mono font-semibold">{val}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
