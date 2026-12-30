"use client";

import { Fragment, useState } from "react";
import {
  RECONCILIATION_CONFLICT_STATUSES,
  RECONCILIATION_STATUSES,
  type ConflictCandidateObservation,
  type RawImportRecordItem,
  type ReconciledPositionItem,
  type ReconciliationConflictItem,
  type ReconciliationConflictStatus,
  type ReconciliationStatus,
} from "@aii/shared";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Search,
} from "lucide-react";
import { ApiError, apiRequest } from "@/lib/api-client";
import {
  ConflictStatusBadge,
  ReconciliationStatusBadge,
} from "./reconciliation-badges";

interface ConflictsPositionsTabProps {
  conflicts: ReconciliationConflictItem[];
  positions: ReconciledPositionItem[];
  conflictStatusFilter: "" | ReconciliationConflictStatus;
  positionStatusFilter: "" | ReconciliationStatus;
  positionSearch: string;
  onConflictFilterChange: (val: "" | ReconciliationConflictStatus) => void;
  onPositionFilterChange: (val: "" | ReconciliationStatus) => void;
  onPositionSearchChange: (val: string) => void;
  canEdit: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
}

function fmtQty(val: number | null): string {
  return val === null ? "null" : String(val);
}

export function ConflictsPositionsTab({
  conflicts,
  positions,
  conflictStatusFilter,
  positionStatusFilter,
  positionSearch,
  onConflictFilterChange,
  onPositionFilterChange,
  onPositionSearchChange,
  canEdit,
  onRefresh,
  onError,
  onSuccess,
}: ConflictsPositionsTabProps) {
  const [selectedSnapshotByConflict, setSelectedSnapshotByConflict] = useState<
    Record<string, string>
  >({});
  const [overrideQtyByConflict, setOverrideQtyByConflict] = useState<
    Record<string, string>
  >({});
  const [reasonByConflict, setReasonByConflict] = useState<
    Record<string, string>
  >({});
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [expandedProvenanceId, setExpandedProvenanceId] = useState<
    string | null
  >(null);

  async function resolveWithSource(
    conflict: ReconciliationConflictItem,
    candidate: ConflictCandidateObservation,
  ) {
    const reason = (reasonByConflict[conflict.id] ?? "").trim();
    if (reason.length < 3) {
      onError(
        "Enter an audit reason (at least 3 characters) before resolving a conflict.",
      );
      return;
    }
    setResolvingId(conflict.id);
    onError(null);
    onSuccess(null);
    try {
      await apiRequest(`/reconciliation/conflicts/${conflict.id}/resolve`, {
        method: "POST",
        body: {
          action: "SELECT_SOURCE",
          selectedSnapshotId: candidate.snapshotId,
          selectedSourceSystemId: candidate.sourceSystemId,
          reason,
        },
      });
      onSuccess(
        `Resolved ${conflict.skuCode} @ ${conflict.warehouseCode} using "${candidate.sourceSystemName}".`,
      );
      await onRefresh();
    } catch (err) {
      onError(
        err instanceof ApiError ? err.message : "Failed to resolve conflict.",
      );
    } finally {
      setResolvingId(null);
    }
  }

  async function resolveWithOverride(conflict: ReconciliationConflictItem) {
    const reason = (reasonByConflict[conflict.id] ?? "").trim();
    const qtyRaw = (overrideQtyByConflict[conflict.id] ?? "").trim();
    const parsedQty = Number(qtyRaw);
    if (!qtyRaw || !Number.isInteger(parsedQty) || parsedQty < 0) {
      onError("Enter a valid non-negative integer for manual override quantity.");
      return;
    }
    if (reason.length < 3) {
      onError(
        "Enter an audit reason (at least 3 characters) before saving a manual override.",
      );
      return;
    }

    setResolvingId(conflict.id);
    onError(null);
    onSuccess(null);
    try {
      await apiRequest(`/reconciliation/conflicts/${conflict.id}/resolve`, {
        method: "POST",
        body: {
          action: "MANUAL_OVERRIDE",
          manualOverrideAvailableQty: parsedQty,
          reason,
        },
      });
      onSuccess(
        `Saved manual available override (${String(parsedQty)}) for ${conflict.skuCode} @ ${conflict.warehouseCode}.`,
      );
      await onRefresh();
    } catch (err) {
      onError(
        err instanceof ApiError ? err.message : "Failed to save manual override.",
      );
    } finally {
      setResolvingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Side-by-side Source Conflict Queue */}
      <div className="space-y-3 rounded-xl border border-(--border) bg-(--surface) p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-(--foreground)">
              Source Disagreements &amp; Conflict Resolution
            </h3>
            <p className="text-xs text-(--foreground-subtle)">
              Competing values, snapshot timestamps, and source names are
              displayed side-by-side. Overlapping pools are never automatically
              summed or maxed.
            </p>
          </div>
          <select
            aria-label="Filter conflicts by status"
            value={conflictStatusFilter}
            onChange={(e) =>
              onConflictFilterChange(
                e.target.value as "" | ReconciliationConflictStatus,
              )
            }
            className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
          >
            <option value="">All conflict statuses</option>
            {RECONCILIATION_CONFLICT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        {conflicts.length === 0 ? (
          <div className="rounded-lg border border-(--border) bg-(--surface-subtle) px-4 py-6 text-center text-xs text-(--foreground-subtle)">
            No source conflicts match the active filter.
          </div>
        ) : (
          <div className="space-y-4">
            {conflicts.map((c) => {
              const selectedSnapId =
                selectedSnapshotByConflict[c.id] ??
                c.selectedSnapshotId ??
                c.candidates[0]?.snapshotId ??
                "";
              const chosenCandidate =
                c.candidates.find((cand) => cand.snapshotId === selectedSnapId) ??
                c.candidates[0];

              return (
                <div
                  key={c.id}
                  className="space-y-3 rounded-xl border border-(--border) bg-(--surface-subtle)/50 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                      <span className="text-sm font-semibold text-(--foreground)">
                        {c.skuCode} ({c.skuName}) @ {c.warehouseCode} (
                        {c.warehouseName})
                      </span>
                      <ConflictStatusBadge status={c.status} />
                    </div>
                    <span className="text-[11px] text-(--foreground-subtle)">
                      Updated {new Date(c.updatedAt).toLocaleString()}
                    </span>
                  </div>

                  {/* Side-by-side source cards */}
                  <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {c.candidates.map((cand) => {
                      const isChosen = c.selectedSnapshotId === cand.snapshotId;
                      return (
                        <div
                          key={cand.snapshotId}
                          className={`rounded-lg border p-3 text-xs ${
                            isChosen
                              ? "border-emerald-400 bg-emerald-500/10"
                              : "border-(--border) bg-(--surface)"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-(--foreground)">
                                {cand.sourceSystemName}
                              </p>
                              <p className="text-[11px] text-(--foreground-subtle)">
                                {cand.sourceSystemCode} · Priority #
                                {cand.rulePriority}
                                {cand.isPrimaryRule ? " (Primary)" : ""}
                              </p>
                            </div>
                            <span className="rounded bg-(--surface-subtle) px-2 py-0.5 font-mono text-xs font-semibold text-(--foreground)">
                              Avail: {fmtQty(cand.interpretedAvailableQty)}
                            </span>
                          </div>
                          <p className="mt-2 text-[11px] text-(--foreground-muted)">
                            Snapshot Time:{" "}
                            <span className="font-mono">
                              {new Date(cand.effectiveSnapshotAt).toLocaleString()}
                            </span>{" "}
                            ({cand.snapshotTimezone})
                          </p>
                          <p className="mt-1 text-[11px] text-(--foreground-subtle)">
                            On Hand: {fmtQty(cand.onHandQty)} · Reserved:{" "}
                            {fmtQty(cand.reservedQty)} · Blocked:{" "}
                            {fmtQty(cand.blockedQty)} · Damaged:{" "}
                            {fmtQty(cand.damagedQty)} · In Transit:{" "}
                            {fmtQty(cand.inTransitQty)}
                          </p>
                          {cand.warnings.length > 0 ? (
                            <p className="mt-1 text-[11px] text-amber-400">
                              {cand.warnings.join(" ")}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>

                  {c.resolutionReason ? (
                    <p className="rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs text-(--foreground-muted)">
                      <strong>Current Resolution:</strong> {c.resolutionReason}
                    </p>
                  ) : null}

                  {canEdit ? (
                    <div className="grid gap-2.5 rounded-lg border border-(--border) bg-(--surface) p-3 sm:grid-cols-4">
                      <div>
                        <label className="block text-[11px] font-medium text-(--foreground-muted)">
                          Choose Authoritative Source
                        </label>
                        <select
                          aria-label={`Select authoritative source for ${c.skuCode}`}
                          value={selectedSnapId}
                          onChange={(e) =>
                            setSelectedSnapshotByConflict((prev) => ({
                              ...prev,
                              [c.id]: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-(--border) px-2 py-1.5 text-xs"
                        >
                          {c.candidates.map((cand) => (
                            <option
                              key={cand.snapshotId}
                              value={cand.snapshotId}
                            >
                              {cand.sourceSystemName} (Avail:{" "}
                              {fmtQty(cand.interpretedAvailableQty)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-(--foreground-muted)">
                          Or Manual Override Qty
                        </label>
                        <input
                          type="number"
                          min={0}
                          placeholder="Optional exact qty"
                          value={overrideQtyByConflict[c.id] ?? ""}
                          onChange={(e) =>
                            setOverrideQtyByConflict((prev) => ({
                              ...prev,
                              [c.id]: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-(--border) px-2 py-1.5 text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-(--foreground-muted)">
                          Resolution Audit Reason *
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Cycle count confirmed WMS"
                          value={reasonByConflict[c.id] ?? ""}
                          onChange={(e) =>
                            setReasonByConflict((prev) => ({
                              ...prev,
                              [c.id]: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-(--border) px-2 py-1.5 text-xs"
                        />
                      </div>

                      <div className="flex flex-wrap items-end gap-1.5">
                        {chosenCandidate ? (
                          <button
                            type="button"
                            disabled={resolvingId === c.id}
                            onClick={() =>
                              void resolveWithSource(c, chosenCandidate)
                            }
                            className="rounded bg-(--accent-primary) px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-(--accent-primary) disabled:opacity-50 transition-colors duration-150 disabled:cursor-not-allowed"
                          >
                            Accept Selected Source
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={
                            resolvingId === c.id ||
                            !(overrideQtyByConflict[c.id] ?? "").trim()
                          }
                          onClick={() => void resolveWithOverride(c)}
                          className="rounded border border-(--border-strong) bg-(--surface-subtle) px-2.5 py-1.5 text-[11px] font-medium text-(--foreground) hover:bg-(--surface-subtle) disabled:opacity-50 transition-colors duration-150"
                        >
                          Save Override
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Reconciled Authoritative Inventory Positions */}
      <div className="space-y-3 rounded-xl border border-(--border) bg-(--surface) p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-(--foreground)">
              Authoritative Reconciled Stock Positions
            </h3>
            <p className="text-xs text-(--foreground-subtle)">
              Expand any row to inspect full deterministic rule attribution,
              inputs, assumptions, and source snapshot IDs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-(--foreground-subtle)" />
              <input
                type="search"
                aria-label="Search reconciled positions"
                placeholder="Search SKU or warehouse..."
                value={positionSearch}
                onChange={(e) => onPositionSearchChange(e.target.value)}
                className="rounded-lg border border-(--border) py-1.5 pl-8 pr-3 text-xs"
              />
            </div>

            <select
              aria-label="Filter positions by status"
              value={positionStatusFilter}
              onChange={(e) =>
                onPositionFilterChange(
                  e.target.value as "" | ReconciliationStatus,
                )
              }
              className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
            >
              <option value="">All reconciliation statuses</option>
              {RECONCILIATION_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-(--border)">
          <table className="min-w-full divide-y divide-(--border) text-xs">
            <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
              <tr>
                <th className="px-3 py-2 font-medium">SKU / Warehouse</th>
                <th className="px-3 py-2 font-medium">Available</th>
                <th className="px-3 py-2 font-medium">On Hand</th>
                <th className="px-3 py-2 font-medium">Reserved / Blocked</th>
                <th className="px-3 py-2 font-medium">In Transit</th>
                <th className="px-3 py-2 font-medium">Authoritative Source</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 text-right font-medium">
                  Provenance
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-(--border) bg-(--surface)">
              {positions.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-6 text-center text-(--foreground-subtle)"
                  >
                    No reconciled positions yet. Upload snapshots and click
                    &quot;Run Reconciliation&quot; above.
                  </td>
                </tr>
              ) : (
                positions.map((pos) => {
                  const isOpen = expandedProvenanceId === pos.id;
                  return (
                    <Fragment key={pos.id}>
                      <tr>
                        <td className="px-3 py-2.5">
                          <span className="font-medium text-(--foreground)">
                            {pos.skuCode}
                          </span>{" "}
                          <span className="text-(--foreground-subtle)">@ {pos.warehouseCode}</span>
                          <div className="text-[11px] text-(--foreground-subtle)">
                            {pos.skuName} · {pos.warehouseName}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold text-(--foreground)">
                          {pos.availableQty === null ? (
                            <span className="text-rose-400">UNAVAILABLE</span>
                          ) : (
                            pos.availableQty
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-(--foreground-muted)">
                          {pos.onHandQty === null ? "—" : pos.onHandQty}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-(--foreground-muted)">
                          {pos.reservedQty === null ? "—" : pos.reservedQty} /{" "}
                          {pos.blockedQty === null ? "—" : pos.blockedQty}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-sky-400">
                          {pos.inTransitQty === null ? "—" : pos.inTransitQty}
                        </td>
                        <td className="px-3 py-2.5 text-(--foreground-muted)">
                          {pos.authoritativeSourceName ?? "Manual / Unresolved"}
                        </td>
                        <td className="px-3 py-2.5">
                          <ReconciliationStatusBadge status={pos.status} />
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedProvenanceId(isOpen ? null : pos.id)
                            }
                            className="inline-flex items-center gap-1 rounded border border-(--border) px-2 py-1 text-[11px] font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                          >
                            {isOpen ? (
                              <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronRight className="h-3 w-3" />
                            )}
                            Why Authoritative
                          </button>
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr key={`${pos.id}-prov`} className="bg-(--surface-subtle)">
                          <td colSpan={8} className="px-4 py-3 text-xs">
                            <div className="space-y-1.5 text-(--foreground-muted)">
                              <p>
                                <strong>Explanation:</strong>{" "}
                                {pos.ruleExplanation}
                              </p>
                              <p>
                                <strong>Rule / Formula:</strong>{" "}
                                <code className="rounded bg-(--surface) px-1.5 py-0.5 font-mono text-[11px]">
                                  {pos.provenance.formulaOrRule}
                                </code>
                              </p>
                              <p>
                                <strong>Assumptions:</strong>{" "}
                                {pos.provenance.assumptions.join(" · ") || "None"}
                              </p>
                              <p className="text-[11px] text-(--foreground-subtle)">
                                Calculated:{" "}
                                {new Date(
                                  pos.provenance.calculatedAt,
                                ).toLocaleString()}{" "}
                                · Source Snapshot IDs:{" "}
                                {(pos.provenance.sourceRecords?.snapshots ?? []).join(
                                  ", ",
                                ) || "None"}
                              </p>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function RawRecordsAuditTab({
  records,
  search,
  onSearchChange,
}: {
  records: RawImportRecordItem[];
  search: string;
  onSearchChange: (val: string) => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-(--border) bg-(--surface) p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-(--foreground)">
            Immutable Raw Upload Archive
          </h3>
          <p className="text-xs text-(--foreground-subtle)">
            Original uploaded external SKU/warehouse values preserved verbatim for
            repeat reprocessing and audit verification.
          </p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-(--foreground-subtle)" />
          <input
            type="search"
            aria-label="Search raw import records"
            placeholder="Search external code or name..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="rounded-lg border border-(--border) py-1.5 pl-8 pr-3 text-xs"
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-(--border)">
        <table className="min-w-full divide-y divide-(--border) text-xs">
          <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
            <tr>
              <th className="px-3 py-2 font-medium">File / Row</th>
              <th className="px-3 py-2 font-medium">Source</th>
              <th className="px-3 py-2 font-medium">Raw SKU</th>
              <th className="px-3 py-2 font-medium">Raw Warehouse</th>
              <th className="px-3 py-2 font-medium">Raw Date Text</th>
              <th className="px-3 py-2 font-medium">Raw Payload</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border) bg-(--surface)">
            {records.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-(--foreground-subtle)">
                  No archived raw import rows recorded yet.
                </td>
              </tr>
            ) : (
              records.map((rec) => (
                <tr key={rec.id}>
                  <td className="px-3 py-2 text-(--foreground)">
                    {rec.fileName} · #{rec.rowNumber}
                    <div className="text-[11px] text-(--foreground-subtle)">
                      {rec.datasetType}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-(--foreground-muted)">
                    {rec.sourceSystemName ?? "File Upload"}
                  </td>
                  <td className="px-3 py-2 font-mono text-(--foreground)">
                    {rec.externalSkuCode ?? "—"}
                    {rec.externalSkuName ? (
                      <div className="font-sans text-[11px] text-(--foreground-subtle)">
                        {rec.externalSkuName}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-(--foreground)">
                    {rec.externalWarehouseCode ?? "—"}
                    {rec.externalWarehouseName ? (
                      <div className="font-sans text-[11px] text-(--foreground-subtle)">
                        {rec.externalWarehouseName}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-(--foreground-muted)">
                    {rec.rawTimestampText ?? "—"}
                  </td>
                  <td className="max-w-xs truncate px-3 py-2 font-mono text-[11px] text-(--foreground-subtle)">
                    {JSON.stringify(rec.rawPayloadJson)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
