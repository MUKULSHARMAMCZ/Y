'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../lib/client-api';

interface SafetyCase {
  id: string;
  kind: 'CSAM_HASH_MATCH' | 'CSAM_SUSPECTED' | 'CSAM_REPORTED' | 'NUDITY_FLAGGED';
  status: 'PENDING_REVIEW' | 'CONFIRMED' | 'CLEARED';
  mediaMimeType: string;
  mediaSha256: string;
  detectionSource: string;
  subject: Record<string, unknown>;
  reportId: string | null;
  reviewNotes: string;
  reviewedAt: string | null;
  legalReportStatus: 'NOT_APPLICABLE' | 'PENDING' | 'SUBMITTED';
  legalReportReference: string | null;
  retainUntil: string | null;
  createdAt: string;
  canViewMedia: boolean;
}

const KIND_LABELS: Record<SafetyCase['kind'], string> = {
  CSAM_HASH_MATCH: 'Known CSAM hash match',
  CSAM_SUSPECTED: 'Suspected CSAM (classifier)',
  CSAM_REPORTED: 'CSAM reported by user',
  NUDITY_FLAGGED: 'Nudity flagged',
};

function SafetyCaseMedia({ safetyCase }: { safetyCase: SafetyCase }) {
  const [revealed, setRevealed] = useState(false);
  if (!safetyCase.canViewMedia) {
    return (
      <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
        {safetyCase.kind === 'CSAM_HASH_MATCH'
          ? 'Verified by hash list. Not viewable — preserved as encrypted evidence only.'
          : 'Media is not viewable for this case.'}
      </p>
    );
  }
  const src = `/api/moderation/safety/media?caseId=${safetyCase.id}`;
  const isVideo = safetyCase.mediaMimeType.startsWith('video/');
  return (
    <div className="space-y-2">
      <div className="relative w-full max-w-sm overflow-hidden rounded-lg border border-[#E6E3DC] dark:border-[#262930] bg-[#F4F2EE] dark:bg-[#1B1D21]">
        {revealed ? (
          isVideo ? (
            <video src={src} controls muted className="w-full max-h-80 object-contain grayscale" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="Media under safety review" className="w-full max-h-80 object-contain grayscale" />
          )
        ) : (
          <div className="h-40 flex items-center justify-center text-xs text-[#6B6A65] dark:text-[#969691] px-4 text-center">
            Hidden by default. Every view is recorded in the audit log.
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => setRevealed((v) => !v)}
        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] text-xs font-semibold"
      >
        {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        <span>{revealed ? 'Hide media' : 'Reveal media (greyscale)'}</span>
      </button>
    </div>
  );
}

export function SafetyCasesPanel() {
  const [cases, setCases] = useState<SafetyCase[] | null>(null);
  const [role, setRole] = useState<string>('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [references, setReferences] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const loadCases = useCallback(async () => {
    const res = await apiFetch<{ ok: boolean; role: string; cases: SafetyCase[] }>('/api/moderation/safety');
    if (!res.ok) {
      setLoadError(res.data.error || 'Could not load safety cases.');
      return;
    }
    setRole(res.data.role);
    setCases(res.data.cases);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadCases();
    });
    return () => {
      cancelled = true;
    };
  }, [loadCases]);

  const submit = async (caseId: string, body: Record<string, unknown>, success: string) => {
    setBusyId(caseId);
    setMessage(null);
    const res = await apiFetch('/api/moderation/safety', {
      method: 'POST',
      body: JSON.stringify({ caseId, ...body }),
    });
    setBusyId(null);
    if (!res.ok) {
      setMessage({ kind: 'error', text: res.data.error || 'Request failed.' });
      return;
    }
    setMessage({ kind: 'ok', text: success });
    await loadCases();
  };

  if (loadError) {
    return <p role="alert" className="text-sm text-[#9A3412] dark:text-[#FCA5A5]">{loadError}</p>;
  }
  if (!cases) {
    return (
      <div className="py-14 flex justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-[#6B6A65]" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-[#6B6A65] dark:text-[#969691]">
        {role === 'ADMIN'
          ? 'Child-safety and nudity cases. Child-safety decisions are restricted to administrators.'
          : 'Nudity cases only. Child-safety cases are restricted to administrators.'}
      </p>

      {message && (
        <p
          role={message.kind === 'ok' ? 'status' : 'alert'}
          className={`p-3 rounded-lg text-xs border ${
            message.kind === 'ok'
              ? 'bg-[#F0FDF4] dark:bg-[#052E16]/40 border-[#15803D]/30 text-[#166534] dark:text-[#86EFAC]'
              : 'bg-[#FEF2F2] dark:bg-[#3B1212]/40 border-[#9A3412]/30 text-[#9A3412] dark:text-[#FCA5A5]'
          }`}
        >
          {message.text}
        </p>
      )}

      {cases.length === 0 && <p className="text-sm text-[#6B6A65]">No safety cases.</p>}

      {cases.map((c) => {
        const isCsam = c.kind.startsWith('CSAM_');
        const caseNotes = notes[c.id] ?? '';
        return (
          <div
            key={c.id}
            className={`p-4 sm:p-5 rounded-xl border bg-white dark:bg-[#15171A] space-y-3 ${
              isCsam ? 'border-[#9A3412]/50' : 'border-[#E6E3DC] dark:border-[#262930]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#141413] dark:text-[#F2F1ED]">
                {isCsam && <ShieldAlert className="w-4 h-4 text-[#9A3412]" />}
                {KIND_LABELS[c.kind]} · {c.status.replace(/_/g, ' ')}
              </span>
              <span className="text-[#6B6A65] dark:text-[#969691]">
                {new Date(c.createdAt).toLocaleString()}
              </span>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs break-words">
              <div>
                <dt className="inline text-[#6B6A65] dark:text-[#969691]">Account: </dt>
                <dd className="inline font-mono">@{String(c.subject.username ?? 'deleted')}</dd>
              </div>
              <div>
                <dt className="inline text-[#6B6A65] dark:text-[#969691]">Detection: </dt>
                <dd className="inline">{c.detectionSource.replace(/_/g, ' ')}</dd>
              </div>
              <div className="sm:col-span-2 min-w-0">
                <dt className="inline text-[#6B6A65] dark:text-[#969691]">SHA-256: </dt>
                <dd className="inline font-mono break-all">{c.mediaSha256}</dd>
              </div>
              {c.retainUntil && (
                <div>
                  <dt className="inline text-[#6B6A65] dark:text-[#969691]">Retain evidence until: </dt>
                  <dd className="inline">{new Date(c.retainUntil).toLocaleDateString()}</dd>
                </div>
              )}
            </dl>

            {c.status === 'PENDING_REVIEW' && (
              <>
                <SafetyCaseMedia safetyCase={c} />
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold">Review notes (required)</span>
                  <textarea
                    value={caseNotes}
                    onChange={(e) => setNotes((n) => ({ ...n, [c.id]: e.target.value }))}
                    rows={2}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-sm"
                  />
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={busyId === c.id || caseNotes.trim().length < 10}
                    onClick={() =>
                      submit(
                        c.id,
                        { mode: 'DECIDE', decision: 'CONFIRM', notes: caseNotes },
                        isCsam
                          ? 'Confirmed. Account banned, evidence preserved, legal report pending.'
                          : 'Confirmed. Account permanently banned.'
                      )
                    }
                    className="min-h-[40px] px-4 rounded-lg bg-[#9A3412] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {isCsam ? 'Confirm CSAM — ban & preserve' : 'Confirm nudity — permanent ban'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === c.id || caseNotes.trim().length < 10}
                    onClick={() =>
                      submit(c.id, { mode: 'DECIDE', decision: 'CLEAR', notes: caseNotes }, 'Cleared. Media released.')
                    }
                    className="min-h-[40px] px-4 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] text-xs font-semibold disabled:opacity-50"
                  >
                    No violation — release
                  </button>
                </div>
              </>
            )}

            {c.status !== 'PENDING_REVIEW' && c.reviewNotes && (
              <p className="text-xs text-[#575652] dark:text-[#A1A19D]">Review notes: {c.reviewNotes}</p>
            )}

            {isCsam && c.legalReportStatus === 'PENDING' && role === 'ADMIN' && (
              <div className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#3B1212]/40 space-y-2">
                <p className="text-xs font-semibold text-[#9A3412] dark:text-[#FCA5A5]">
                  Legal report required. Submit to the reporting authority, then record its reference here.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={references[c.id] ?? ''}
                    onChange={(e) => setReferences((r) => ({ ...r, [c.id]: e.target.value }))}
                    placeholder="Report reference number"
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-[#D8D4CB] dark:border-[#2E3138] bg-white dark:bg-[#15171A] text-sm"
                  />
                  <button
                    type="button"
                    disabled={busyId === c.id || (references[c.id] ?? '').trim().length < 3}
                    onClick={() =>
                      submit(
                        c.id,
                        { mode: 'LEGAL_REPORT_SUBMITTED', reference: references[c.id] },
                        'Legal report reference recorded.'
                      )
                    }
                    className="min-h-[40px] px-4 rounded-lg bg-[#141413] text-white dark:bg-[#F2F1ED] dark:text-[#0D0E10] text-xs font-semibold disabled:opacity-50"
                  >
                    Mark as reported
                  </button>
                </div>
              </div>
            )}

            {isCsam && c.legalReportStatus === 'SUBMITTED' && (
              <p className="text-xs text-[#166534] dark:text-[#86EFAC]">
                Reported to authorities · Ref {c.legalReportReference}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
