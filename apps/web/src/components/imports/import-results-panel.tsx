"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DATASET_SPECS,
  type ImportExplanation,
  type ImportIssueItem,
  type ImportJobSummary,
  type PaginatedResult,
} from "@aii/shared";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { ApiError, apiDownloadText, apiRequest } from "@/lib/api-client";
import { ImportStatusBadge } from "./import-status-badge";

interface ImportResultsPanelProps {
  job: ImportJobSummary;
  canEdit: boolean;
  onJobUpdated: (job: ImportJobSummary) => void;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
}

export function triggerCsvDownload(fileName: string, csvText: string): void {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * How a verdict is dressed. The tone comes from the engine's counts, so the
 * colour here never disagrees with the numbers below it.
 */
const TONE_STYLES: Record<
  ImportExplanation["verdict"]["tone"],
  { box: string; icon: typeof CheckCircle2 }
> = {
  GOOD: {
    box: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    icon: CheckCircle2,
  },
  MIXED: {
    box: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    icon: AlertTriangle,
  },
  BAD: {
    box: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    icon: XCircle,
  },
  RUNNING: {
    box: "border-sky-500/30 bg-sky-500/10 text-sky-300",
    icon: Loader2,
  },
};

export function ImportResultsPanel({
  job,
  canEdit,
  onJobUpdated,
  onError,
  onSuccess,
}: ImportResultsPanelProps) {
  const [issues, setIssues] = useState<PaginatedResult<ImportIssueItem> | null>(
    null,
  );
  const [severityFilter, setSeverityFilter] = useState<
    "ALL" | "ERROR" | "WARNING"
  >("ALL");
  const [issuePage, setIssuePage] = useState(1);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [explanation, setExplanation] = useState<ImportExplanation | null>(null);
  const [showCounts, setShowCounts] = useState(false);
  const [showRowLog, setShowRowLog] = useState(false);

  const isRunning = job.status === "QUEUED" || job.status === "PROCESSING";

  const loadExplanation = useCallback(async () => {
    try {
      setExplanation(
        await apiRequest<ImportExplanation>(`/imports/${job.id}/explain`),
      );
    } catch {
      // The raw counts below still tell the story; a missing plain-English
      // reading is not worth an error banner.
      setExplanation(null);
    }
  }, [job.id]);

  // Re-read whenever the job's own counts move, so a retry or a finished
  // background run updates the verdict too.
  useEffect(() => {
    void loadExplanation();
  }, [loadExplanation, job.status, job.validRows, job.errorRows]);

  const loadIssues = useCallback(async () => {
    if (isRunning || job.status === "PENDING_CONFIRMATION") {
      return;
    }
    setLoadingIssues(true);
    try {
      const qs = new URLSearchParams({
        page: String(issuePage),
        pageSize: "20",
      });
      if (severityFilter !== "ALL") {
        qs.set("severity", severityFilter);
      }
      const res = await apiRequest<PaginatedResult<ImportIssueItem>>(
        `/imports/${job.id}/issues?${qs.toString()}`,
      );
      setIssues(res);
    } catch (err) {
      onError(
        err instanceof ApiError ? err.message : "Failed to load row issues.",
      );
    } finally {
      setLoadingIssues(false);
    }
  }, [isRunning, issuePage, job.id, job.status, onError, severityFilter]);

  useEffect(() => {
    void loadIssues();
  }, [loadIssues]);

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    const timer = setInterval(() => {
      void apiRequest<ImportJobSummary>(`/imports/${job.id}`)
        .then((latest) => {
          onJobUpdated(latest);
        })
        .catch(() => {
          // Transient polling error will retry on next tick
        });
    }, 1500);
    return () => clearInterval(timer);
  }, [isRunning, job.id, onJobUpdated]);

  async function handleRetry() {
    setRetrying(true);
    onError(null);
    onSuccess(null);
    try {
      const updated = await apiRequest<ImportJobSummary>(
        `/imports/${job.id}/retry`,
        {
          method: "POST",
          body: {},
        },
      );
      onJobUpdated(updated);
      onSuccess("Import job re-queued / re-processed safely without duplication.");
      await loadIssues();
    } catch (err) {
      onError(
        err instanceof ApiError ? err.message : "Unable to retry import job.",
      );
    } finally {
      setRetrying(false);
    }
  }

  async function handleDownloadFailedRows(includeWarnings: boolean) {
    setDownloading(true);
    onError(null);
    try {
      const res = await apiDownloadText(
        `/imports/${job.id}/failed-rows.csv?includeWarnings=${String(includeWarnings)}`,
      );
      const defaultFile = `${job.fileName.replace(/\.(xlsx|csv)$/i, "")}-failed-rows.csv`;
      triggerCsvDownload(res.fileName ?? defaultFile, res.text);
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Unable to download failed rows CSV.",
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-base font-semibold text-(--foreground)">
              {job.fileName}
            </h3>
            <ImportStatusBadge status={job.status} />
          </div>
          <p className="mt-1 text-xs text-(--foreground-subtle)">
            Report: {DATASET_SPECS[job.datasetType].label}
            {job.sheetName ? ` · Sheet: ${job.sheetName}` : ""}
            {job.sourceSystemName ? ` · Source: ${job.sourceSystemName}` : ""}
            {job.snapshotAt
              ? ` · Snapshot: ${new Date(job.snapshotAt).toLocaleString()}`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {job.errorRows > 0 && !isRunning ? (
            <button
              type="button"
              onClick={() => void handleDownloadFailedRows(false)}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/20 disabled:opacity-60 transition-colors duration-150"
            >
              <Download className="h-3.5 w-3.5" />
              Download Failed Rows CSV ({job.errorRows})
            </button>
          ) : null}

          {job.warningRows > 0 && !isRunning ? (
            <button
              type="button"
              onClick={() => void handleDownloadFailedRows(true)}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) disabled:opacity-60 transition-colors duration-150"
            >
              <Download className="h-3.5 w-3.5" />
              Download Errors + Warnings
            </button>
          ) : null}

          {canEdit && !isRunning && job.status !== "PENDING_CONFIRMATION" ? (
            <button
              type="button"
              onClick={() => void handleRetry()}
              disabled={retrying}
              className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) disabled:opacity-60 transition-colors duration-150"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {retrying ? "Retrying..." : "Retry / Re-import"}
            </button>
          ) : null}
        </div>
      </div>

      {/* What happened, in one sentence, before any counter. */}
      {explanation ? (
        (() => {
          const tone = TONE_STYLES[explanation.verdict.tone];
          const Icon = tone.icon;
          return (
            <div
              className={`flex items-start gap-3 rounded-lg border px-4 py-3.5 ${tone.box}`}
            >
              <Icon
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  explanation.verdict.tone === "RUNNING" ? "animate-spin" : ""
                }`}
              />
              <div className="space-y-1">
                <p className="text-sm font-semibold">
                  {explanation.verdict.headline}
                </p>
                <p className="text-xs leading-relaxed opacity-90">
                  {explanation.verdict.detail}
                </p>
                {explanation.verdict.nextStep ? (
                  <p className="text-xs font-medium">
                    Next: {explanation.verdict.nextStep}
                  </p>
                ) : null}
              </div>
            </div>
          );
        })()
      ) : isRunning ? (
        <div className="flex items-center gap-2.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>
            Reading your file ({job.totalRows} rows). This page updates on its
            own.
          </span>
        </div>
      ) : null}

      {job.errorMessage && explanation?.verdict.tone !== "BAD" ? (
        <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{job.errorMessage}</span>
        </div>
      ) : null}

      {/* Why rows were not used, grouped by reason, with a fix for each. */}
      {explanation && explanation.reasons.length > 0 ? (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-(--foreground)">
            What Predixa found
          </h4>
          <div className="grid gap-2 lg:grid-cols-2">
            {explanation.reasons.map((reason) => (
              <div
                key={`${reason.code}-${reason.field ?? ""}`}
                className={`space-y-1.5 rounded-lg border p-3.5 ${
                  reason.severity === "ERROR"
                    ? "border-rose-500/25 bg-rose-500/6"
                    : "border-amber-500/25 bg-amber-500/6"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-(--foreground)">
                    {reason.title}
                  </p>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                      reason.severity === "ERROR"
                        ? "bg-rose-500/15 text-rose-300"
                        : "bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {reason.rowCount.toLocaleString("en-IN")}{" "}
                    {reason.rowCount === 1 ? "row" : "rows"}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-(--foreground-muted)">
                  {reason.meaning}
                </p>
                <p className="flex items-start gap-1.5 text-xs leading-relaxed text-(--foreground)">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span>{reason.fix}</span>
                </p>
                {reason.field ? (
                  <p className="text-[11px] text-(--foreground-subtle)">
                    Column: {reason.field}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setShowCounts((v) => !v)}
        className="inline-flex items-center gap-1 text-xs font-medium text-(--foreground-subtle) hover:text-(--foreground) transition-colors duration-150"
      >
        {showCounts ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
        {showCounts ? "Hide row counts" : "Show row counts"}
      </button>

      <div
        className={`grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8 ${showCounts ? "" : "hidden"}`}
      >
        <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
          <p className="text-[11px] font-medium uppercase text-(--foreground-subtle)">
            Total Rows
          </p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight tabular-nums text-(--foreground)">
            {job.totalRows}
          </p>
        </div>
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
          <p className="text-[11px] font-medium uppercase text-emerald-400">
            Accepted
          </p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight tabular-nums text-emerald-400">
            {job.validRows}
          </p>
        </div>
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3">
          <p className="text-[11px] font-medium uppercase text-rose-400">
            Rejected
          </p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight tabular-nums text-rose-400">
            {job.errorRows}
          </p>
        </div>
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
          <p className="text-[11px] font-medium uppercase text-amber-400">
            Warnings
          </p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight tabular-nums text-amber-400">
            {job.warningRows}
          </p>
        </div>
        <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
          <p className="text-[11px] font-medium uppercase text-(--foreground-subtle)">
            Duplicates
          </p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight tabular-nums text-(--foreground)">
            {job.duplicateRows}
          </p>
        </div>
        <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
          <p className="text-[11px] font-medium uppercase text-(--foreground-subtle)">
            Unmapped SKUs
          </p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight tabular-nums text-(--foreground)">
            {job.unmappedSkuRows}
          </p>
        </div>
        <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
          <p className="text-[11px] font-medium uppercase text-(--foreground-subtle)">
            Unmapped WH
          </p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight tabular-nums text-(--foreground)">
            {job.unmappedWarehouseRows}
          </p>
        </div>
        <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
          <p className="text-[11px] font-medium uppercase text-(--foreground-subtle)">
            Snapshots
          </p>
          <p className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight tabular-nums text-(--foreground)">
            {job.createdSnapshotsCount}
          </p>
        </div>
      </div>

      {!isRunning && job.status !== "PENDING_CONFIRMATION" ? (
        <div className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowRowLog((v) => !v)}
              className="inline-flex items-center gap-1 text-sm font-semibold text-(--foreground)"
            >
              {showRowLog ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
              Row-by-row log
            </button>
            <div className={`items-center gap-2 ${showRowLog ? "flex" : "hidden"}`}>
              <select
                aria-label="Filter issue severity"
                value={severityFilter}
                onChange={(e) => {
                  setSeverityFilter(
                    e.target.value as "ALL" | "ERROR" | "WARNING",
                  );
                  setIssuePage(1);
                }}
                className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1 text-xs text-(--foreground-muted)"
              >
                <option value="ALL">All severities</option>
                <option value="ERROR">Errors only</option>
                <option value="WARNING">Warnings only</option>
              </select>
              <button
                type="button"
                onClick={() => void loadIssues()}
                className="inline-flex items-center gap-1 rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1 text-xs text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh
              </button>
            </div>
          </div>

          {!showRowLog ? null : loadingIssues ? (
            <p className="text-xs text-(--foreground-subtle)">Loading issue log...</p>
          ) : issues && issues.items.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-(--border)">
              <table className="min-w-full divide-y divide-(--border) text-xs">
                <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                  <tr>
                    <th className="px-3 py-2 font-medium">Row</th>
                    <th className="px-3 py-2 font-medium">Severity</th>
                    <th className="px-3 py-2 font-medium">Code</th>
                    <th className="px-3 py-2 font-medium">Field</th>
                    <th className="px-3 py-2 font-medium">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border) bg-(--surface)">
                  {issues.items.map((issue) => (
                    <tr key={issue.id}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-(--foreground-muted)">
                        {issue.rowNumber ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            issue.severity === "ERROR"
                              ? "bg-rose-500/10 text-rose-400"
                              : "bg-amber-500/10 text-amber-400"
                          }`}
                        >
                          {issue.severity}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-(--foreground-muted)">
                        {issue.errorCode}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-(--foreground-muted)">
                        {issue.field ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-(--foreground)">{issue.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-lg border border-(--border) bg-(--surface-subtle) px-3 py-2.5 text-xs text-(--foreground-muted)">
              No row-level errors or warnings recorded for the current filter.
            </p>
          )}

          {showRowLog && issues && issues.totalPages > 1 ? (
            <div className="flex items-center justify-between text-xs text-(--foreground-muted)">
              <span>
                Page {issues.page} of {issues.totalPages} ({issues.total} issues)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={issues.page <= 1}
                  onClick={() => setIssuePage((p) => Math.max(1, p - 1))}
                  className="rounded border border-(--border) px-2.5 py-1 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={issues.page >= issues.totalPages}
                  onClick={() =>
                    setIssuePage((p) => Math.min(issues.totalPages, p + 1))
                  }
                  className="rounded border border-(--border) px-2.5 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
