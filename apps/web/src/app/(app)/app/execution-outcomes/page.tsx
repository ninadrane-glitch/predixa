"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  formatCurrencyAmount,
  IMPACT_MEASUREMENT_STAGES,
  RECOMMENDATION_TYPES,
  type ExecutionOutcomeSummaryStats,
  type ImpactMeasurementStage,
  type PaginatedResult,
  type RecommendationOutcomeItem,
  type RecommendationType,
  type WarehouseItem,
} from "@aii/shared";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Lightbulb,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Truck,
  UserCheck,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { StatCard, StatGrid } from "@/components/app/stat-card";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

const STAGE_BADGE: Record<
  ImpactMeasurementStage,
  { label: string; className: string }
> = {
  ESTIMATED_OPPORTUNITY: {
    label: "Estimated Opportunity",
    className: "border-(--border-strong) bg-(--surface-subtle) text-(--foreground-muted)",
  },
  APPROVED_ACTION: {
    label: "Approved Action",
    className: "border-sky-500/40 bg-sky-500/10 text-sky-400",
  },
  EXECUTED_ACTION: {
    label: "Executed Action",
    className: "border-indigo-500/40 bg-indigo-500/10 text-indigo-400",
  },
  REALISED_IMPACT: {
    label: "Realised Impact",
    className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  },
  UNVERIFIED_IMPACT: {
    label: "Unverified Impact",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  },
};

export default function ExecutionOutcomesPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const currency = user?.activeOrganization?.currencyCode ?? "INR";
  const canManage = role === "OWNER" || role === "ADMIN" || role === "MANAGER";
  const canAnnotate = canManage || role === "ANALYST";

  const [summary, setSummary] = useState<ExecutionOutcomeSummaryStats | null>(
    null,
  );
  const [items, setItems] = useState<RecommendationOutcomeItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);

  const [stageFilter, setStageFilter] = useState<"" | ImpactMeasurementStage>(
    "",
  );
  const [typeFilter, setTypeFilter] = useState<"" | RecommendationType>("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [search, setSearch] = useState("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notesInput, setNotesInput] = useState("");
  const [evidenceRefInput, setEvidenceRefInput] = useState("");

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const selected = useMemo(
    () => items.find((i) => i.recommendationId === selectedId) ?? null,
    [items, selectedId],
  );

  useEffect(() => {
    if (selected) {
      setNotesInput(selected.customerNotes ?? "");
      setEvidenceRefInput(selected.customerEvidenceRef ?? "");
    }
  }, [selected]);

  // `signal` comes from the effect below: four filters and a search box are
  // dependencies, so an older reply could otherwise land last and leave the
  // list showing rows the controls above it no longer ask for.
  const loadData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("page", String(page));
      qs.set("pageSize", String(pageSize));
      if (stageFilter) qs.set("impactStage", stageFilter);
      if (typeFilter) qs.set("type", typeFilter);
      if (warehouseFilter) qs.set("warehouseId", warehouseFilter);
      if (search.trim()) qs.set("search", search.trim());

      const [sumRes, listRes, whRes] = await Promise.all([
        apiRequest<ExecutionOutcomeSummaryStats>("/outcomes/summary", { signal }),
        apiRequest<PaginatedResult<RecommendationOutcomeItem>>(
          `/outcomes?${qs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<WarehouseItem>>("/warehouses?pageSize=100", {
          signal,
        }),
      ]);

      setSummary(sumRes);
      setItems(listRes.items);
      setTotal(listRes.total);
      setWarehouses(whRes.items);
      setSelectedId((prev) =>
        prev && listRes.items.some((r) => r.recommendationId === prev)
          ? prev
          : (listRes.items[0]?.recommendationId ?? null),
      );
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to load execution outcomes.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [page, stageFilter, typeFilter, warehouseFilter, search]);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadData]);

  async function handleSync() {
    setSyncing(true);
    setError(null);
    setBanner(null);
    try {
      const res = await apiRequest<{ syncedCount: number }>("/outcomes/sync", {
        method: "POST",
        body: {},
      });
      setBanner(`Synchronized ${res.syncedCount} execution outcome measurement(s).`);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to synchronize execution outcomes.",
      );
    } finally {
      setSyncing(false);
    }
  }

  async function handleSaveNotes() {
    if (!selected) return;
    setSavingNotes(true);
    setError(null);
    setBanner(null);
    try {
      const updated = await apiRequest<RecommendationOutcomeItem>(
        `/outcomes/${selected.recommendationId}/notes`,
        {
          method: "POST",
          body: {
            customerNotes: notesInput,
            customerEvidenceRef: evidenceRefInput,
          },
        },
      );
      setItems((prev) =>
        prev.map((i) =>
          i.recommendationId === updated.recommendationId ? updated : i,
        ),
      );
      setBanner("Saved customer outcome notes and evidence reference.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save outcome notes.",
      );
    } finally {
      setSavingNotes(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Execution Tracking & Outcomes"
        description="Track every approved decision from draft PO or transfer through confirmation, partial receipt, delay, discrepancy, and verified realised impact."
        actions={
          canManage ? (
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-4 py-2 text-sm font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-60 transition-colors duration-150 disabled:cursor-not-allowed"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing ? "Measuring..." : "Sync Outcomes"}
            </button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-xs text-blue-300">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-(--accent-primary)" />
          <span>
            <strong>Measurement Integrity:</strong> Approving a recommendation
            or creating an advisory draft never alters stock and never counts as
            realised savings. Realised impact requires verified GRN or
            destination transfer receipts.
          </span>
        </div>
        <Link
          href="/app/recommendations"
          className="font-medium text-(--accent-primary) underline"
        >
          Recommendations Inbox →
        </Link>
      </div>

      {banner && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{banner}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 5-Stage Impact Separation Funnel */}
      {summary && (
        <div className="space-y-4">
          {/* The funnel, as five StatCards: same tile as every other KPI in
              the product. Stage 4 and 5 carried a tinted panel of their own,
              which made them read as alerts rather than as the last two steps
              of one sequence; the tone now rides the icon tile and the
              figure, as it does everywhere else. */}
          <StatGrid label="Impact funnel">
            <StatCard
              label="1. Estimated opportunity"
              icon={Lightbulb}
              caption={`${String(summary.byImpactStage.ESTIMATED_OPPORTUNITY)} awaiting review`}
              value={
                summary.estimatedOpportunityTotal !== null
                  ? formatCurrencyAmount(
                      summary.estimatedOpportunityTotal,
                      summary.currencyCode,
                    )
                  : "Unavailable"
              }
            />
            <StatCard
              label="2. Approved actions"
              tone={summary.approvedValueTotal !== null ? "info" : "neutral"}
              icon={UserCheck}
              caption={`${String(summary.byImpactStage.APPROVED_ACTION)} approved (not executed)`}
              value={
                summary.approvedValueTotal !== null
                  ? formatCurrencyAmount(
                      summary.approvedValueTotal,
                      summary.currencyCode,
                    )
                  : "No pending value"
              }
            />
            <StatCard
              label="3. Executed in-flight"
              icon={Truck}
              caption={`${String(summary.byImpactStage.EXECUTED_ACTION)} PO/transfer active`}
              value={
                summary.executedValueTotal !== null
                  ? formatCurrencyAmount(
                      summary.executedValueTotal,
                      summary.currencyCode,
                    )
                  : "No active value"
              }
            />
            <StatCard
              label="4. Realised impact (verified)"
              /* Green is a claim that something was banked. An "Unavailable"
                 in green claimed exactly the opposite of what it says. */
              tone={
                summary.realisedImpactTotal !== null &&
                summary.realisedImpactTotal > 0
                  ? "positive"
                  : "neutral"
              }
              icon={CheckCircle2}
              caption={`${String(summary.byImpactStage.REALISED_IMPACT)} verified on receipt`}
              value={
                summary.realisedImpactTotal !== null
                  ? formatCurrencyAmount(
                      summary.realisedImpactTotal,
                      summary.currencyCode,
                    )
                  : "Unavailable"
              }
            />
            <StatCard
              label="5. Unverified, cancelled or missing cost"
              tone={
                summary.byImpactStage.UNVERIFIED_IMPACT > 0 ? "warning" : "neutral"
              }
              icon={AlertTriangle}
              caption="Never counted as realised savings"
              value={summary.byImpactStage.UNVERIFIED_IMPACT}
            />
          </StatGrid>

          <div className="grid gap-4 md:grid-cols-2 text-xs">
            <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
              <p className="font-semibold text-(--foreground)">
                Purchase Order Execution Funnel
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2 text-(--foreground-muted) sm:grid-cols-6">
                <div>
                  <span className="block font-semibold text-(--foreground)">
                    {summary.purchaseExecutionStats.totalLinkedPos}
                  </span>
                  Linked POs
                </div>
                <div>
                  <span className="block font-semibold text-(--foreground)">
                    {summary.purchaseExecutionStats.partialReceiptsCount}
                  </span>
                  Partial GRN
                </div>
                <div>
                  <span className="block font-semibold text-emerald-400">
                    {summary.purchaseExecutionStats.fullyReceivedCount}
                  </span>
                  Fully Received
                </div>
                <div>
                  <span className="block font-semibold text-rose-400">
                    {summary.purchaseExecutionStats.delayedPosCount}
                  </span>
                  Delayed
                </div>
                <div>
                  <span className="block font-semibold text-(--foreground)">
                    {summary.purchaseExecutionStats.averageDelayDays !== null
                      ? `${summary.purchaseExecutionStats.averageDelayDays}d`
                      : "N/A"}
                  </span>
                  Avg Delay
                </div>
                <div>
                  <span className="block font-semibold text-(--foreground-muted)">
                    {summary.purchaseExecutionStats.cancelledCount}
                  </span>
                  Cancelled
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
              <p className="font-semibold text-(--foreground)">
                Warehouse Transfer Execution Funnel
              </p>
              <div className="mt-2 grid grid-cols-5 gap-2 text-(--foreground-muted)">
                <div>
                  <span className="block font-semibold text-(--foreground)">
                    {summary.transferExecutionStats.totalLinkedTransfers}
                  </span>
                  Transfers
                </div>
                <div>
                  <span className="block font-semibold text-indigo-400">
                    {summary.transferExecutionStats.dispatchedCount}
                  </span>
                  In Transit
                </div>
                <div>
                  <span className="block font-semibold text-emerald-400">
                    {summary.transferExecutionStats.receivedCount}
                  </span>
                  Received
                </div>
                <div>
                  <span className="block font-semibold text-amber-400">
                    {summary.transferExecutionStats.discrepancyCount}
                  </span>
                  Discrepancy
                </div>
                <div>
                  <span className="block font-semibold text-(--foreground-muted)">
                    {summary.transferExecutionStats.cancelledCount}
                  </span>
                  Cancelled
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-(--border) bg-(--surface) p-4 md:grid-cols-5">
        <div className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-(--foreground-subtle)" />
          <input
            type="text"
            aria-label="Search outcomes"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search SKU, warehouse, or summary..."
            className="w-full rounded-lg border border-(--border) py-2 pl-9 pr-3 text-sm focus:border-(--accent-primary)"
          />
        </div>

        <select
          aria-label="Filter by impact stage"
          value={stageFilter}
          onChange={(e) => {
            setPage(1);
            setStageFilter(e.target.value as "" | ImpactMeasurementStage);
          }}
          className="rounded-lg border border-(--border) px-3 py-2 text-sm focus:border-(--accent-primary)"
        >
          <option value="">All Impact Stages</option>
          {IMPACT_MEASUREMENT_STAGES.map((st) => (
            <option key={st} value={st}>
              {STAGE_BADGE[st].label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by decision type"
          value={typeFilter}
          onChange={(e) => {
            setPage(1);
            setTypeFilter(e.target.value as "" | RecommendationType);
          }}
          className="rounded-lg border border-(--border) px-3 py-2 text-sm focus:border-(--accent-primary)"
        >
          <option value="">All Decision Types</option>
          {RECOMMENDATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by warehouse"
          value={warehouseFilter}
          onChange={(e) => {
            setPage(1);
            setWarehouseFilter(e.target.value);
          }}
          className="rounded-lg border border-(--border) px-3 py-2 text-sm focus:border-(--accent-primary)"
        >
          <option value="">All Warehouses</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.code} — {w.name}
            </option>
          ))}
        </select>
      </div>

      {/* Table + Detail Split */}
      <div className="grid gap-6 xl:grid-cols-12">
        <div
          className={
            selected ? "xl:col-span-7 space-y-4" : "xl:col-span-12 space-y-4"
          }
        >
          <div className="overflow-hidden rounded-xl border border-(--border) bg-(--surface)">
            {loading ? (
              <div className="space-y-3 p-6">
                {[1, 2, 3].map((r) => (
                  <div
                    key={r}
                    className="h-12 animate-pulse rounded-lg bg-(--surface-subtle)"
                  />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Info className="mx-auto h-8 w-8 text-(--foreground-subtle)" />
                <p className="mt-2 text-sm font-semibold text-(--foreground)">
                  No tracked execution outcomes found
                </p>
                <p className="mt-1 text-xs text-(--foreground-subtle)">
                  Generate recommendations and click Sync Outcomes to inspect
                  end-to-end execution parity.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                    <tr>
                      <th className="px-3 py-3 font-semibold">Decision</th>
                      <th className="px-3 py-3 font-semibold">
                        Qty Funnel (Sug / App / Exec / Rec)
                      </th>
                      <th className="px-3 py-3 font-semibold">Schedule</th>
                      <th className="px-3 py-3 font-semibold">Impact Stage</th>
                      <th className="px-3 py-3 text-right font-semibold">
                        Realised Value
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-(--border)">
                    {items.map((item) => {
                      const active =
                        item.recommendationId === selected?.recommendationId;
                      return (
                        <tr
                          key={item.id}
                          onClick={() => setSelectedId(item.recommendationId)}
                          className={`cursor-pointer hover:bg-(--surface-subtle) ${active ? "bg-(--accent-primary-soft)" : ""}`}
                        >
                          <td className="px-3 py-3">
                            <p className="font-medium text-(--foreground)">
                              {item.skuCode ?? item.recommendationType}
                              {item.warehouseCode
                                ? ` · ${item.warehouseCode}`
                                : ""}
                            </p>
                            <p className="text-[11px] text-(--foreground-subtle)">
                              {item.purchaseOrderNumber ??
                                item.stockTransferNumber ??
                                item.recommendationSummary}
                            </p>
                          </td>
                          <td className="px-3 py-3 font-mono text-[11px] text-(--foreground-muted)">
                            {item.suggestedQty ?? "-"} /{" "}
                            {item.approvedQty ?? "-"} /{" "}
                            {item.actualExecutedQty ?? "-"} /{" "}
                            {item.receivedQty ?? "-"}
                            {item.discrepancyQty && item.discrepancyQty > 0 ? (
                              <span className="ml-1 text-rose-400">
                                (Disc: {item.discrepancyQty})
                              </span>
                            ) : null}
                          </td>
                          <td className="px-3 py-3 text-(--foreground-muted)">
                            {item.expectedDate
                              ? item.expectedDate.slice(0, 10)
                              : "N/A"}
                            {item.delayDays !== null && item.delayDays > 0 && (
                              <span className="block text-[10px] font-semibold text-rose-400">
                                +{item.delayDays}d delay
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold ${STAGE_BADGE[item.impactStage].className}`}
                            >
                              {STAGE_BADGE[item.impactStage].label}
                            </span>
                            <span className="mt-0.5 block text-[10px] text-(--foreground-subtle)">
                              {item.finalExecutionStatus}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right font-medium text-(--foreground)">
                            {item.realisedImpactValue !== null
                              ? formatCurrencyAmount(
                                  item.realisedImpactValue,
                                  item.currencyCode || currency,
                                )
                              : item.estimatedOpportunityValue !== null
                                ? `Est: ${formatCurrencyAmount(item.estimatedOpportunityValue, item.currencyCode || currency)}`
                                : "Unavailable"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {total > pageSize && (
              <div className="flex items-center justify-between border-t border-(--border) px-4 py-3 text-xs text-(--foreground-muted)">
                <span>
                  Page {page} of {totalPages} ({total} tracked)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-(--border) px-3 py-1 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded border border-(--border) px-3 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {selected && (
          <div className="xl:col-span-5">
            <div className="sticky top-4 space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5 shadow-(--elev-card) text-xs">
              <div className="flex items-start justify-between gap-2 border-b border-(--border) pb-3">
                <div>
                  <span
                    className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold ${STAGE_BADGE[selected.impactStage].className}`}
                  >
                    {STAGE_BADGE[selected.impactStage].label}
                  </span>
                  <h2 className="mt-1.5 text-sm font-semibold text-(--foreground)">
                    {selected.recommendationSummary}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close outcome detail"
                  onClick={() => setSelectedId(null)}
                  className="rounded p-1 text-(--foreground-subtle) hover:bg-(--surface-subtle) transition-colors duration-150"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Preserved Original vs Edited/Approved/Actual Quantities */}
              <div className="rounded-lg border border-(--border) p-3">
                <p className="font-semibold text-(--foreground)">
                  Quantity & Execution Reconciliation
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <div>
                    <span className="text-(--foreground-subtle)">Original Suggested</span>
                    <p className="font-mono font-semibold text-(--foreground)">
                      {selected.originalRecommendedQty ?? "N/A"}
                    </p>
                  </div>
                  <div>
                    <span className="text-(--foreground-subtle)">Edited Qty</span>
                    <p className="font-mono font-semibold text-(--foreground)">
                      {selected.editedQty ?? "Unedited"}
                    </p>
                  </div>
                  <div>
                    <span className="text-(--foreground-subtle)">Approved Qty</span>
                    <p className="font-mono font-semibold text-(--foreground)">
                      {selected.approvedQty ?? "Not Approved"}
                    </p>
                  </div>
                  <div>
                    <span className="text-(--foreground-subtle)">Draft Qty</span>
                    <p className="font-mono font-semibold text-(--foreground)">
                      {selected.draftQty ?? "No Draft"}
                    </p>
                  </div>
                  <div>
                    <span className="text-(--foreground-subtle)">PO / Dispatched</span>
                    <p className="font-mono font-semibold text-(--foreground)">
                      {selected.actualExecutedQty ?? "-"} (Conf:{" "}
                      {selected.confirmedQty ?? "-"})
                    </p>
                  </div>
                  <div>
                    <span className="text-(--foreground-subtle)">Received / Disc</span>
                    <p className="font-mono font-semibold text-(--foreground)">
                      {selected.receivedQty ?? 0} /{" "}
                      {selected.discrepancyQty ?? 0}
                    </p>
                  </div>
                </div>
              </div>

              {/* Measurement Explanation & Baseline */}
              <div className="space-y-2 rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
                <p className="font-semibold text-(--foreground)">
                  Measurement Rule ({selected.measurementRuleVersion})
                </p>
                <p className="text-(--foreground-muted)">
                  {selected.measurementExplanation}
                </p>
                <div className="grid grid-cols-2 gap-1 text-[11px] text-(--foreground-muted)">
                  <span>
                    Baseline Avail: {selected.baselineAvailableQty ?? "N/A"}
                  </span>
                  <span>
                    Baseline Cover:{" "}
                    {selected.baselineStockCoverDays !== null
                      ? `${selected.baselineStockCoverDays.toFixed(1)}d`
                      : "N/A"}
                  </span>
                </div>
                {selected.verificationWarnings.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {selected.verificationWarnings.map((w, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-1.5 rounded bg-amber-500/10 px-2 py-1 text-amber-400"
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{w.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Full Attribution Audit Trail */}
              <div className="rounded-lg border border-(--border) p-3 space-y-1.5">
                <p className="font-semibold text-(--foreground)">
                  State Attribution & Audit Timestamps
                </p>
                <div className="space-y-1 text-[11px] text-(--foreground-muted)">
                  <div className="flex justify-between">
                    <span>Created by {selected.attribution.createdByName}</span>
                    <span>
                      {new Date(selected.attribution.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {selected.attribution.reviewedAt && (
                    <div className="flex justify-between">
                      <span>
                        Reviewed by {selected.attribution.reviewedByName}
                      </span>
                      <span>
                        {new Date(
                          selected.attribution.reviewedAt,
                        ).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {selected.attribution.editedAt && (
                    <div className="flex justify-between">
                      <span>Edited by {selected.attribution.editedByName}</span>
                      <span>
                        {new Date(selected.attribution.editedAt).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {selected.attribution.approvedAt && (
                    <div className="flex justify-between text-emerald-400">
                      <span>
                        Approved by {selected.attribution.approvedByName}
                      </span>
                      <span>
                        {new Date(
                          selected.attribution.approvedAt,
                        ).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {selected.attribution.rejectedAt && (
                    <div className="flex justify-between text-rose-400">
                      <span>
                        Rejected by {selected.attribution.rejectedByName} (
                        {selected.attribution.rejectionReason})
                      </span>
                      <span>
                        {new Date(
                          selected.attribution.rejectedAt,
                        ).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {selected.attribution.completedAt && (
                    <div className="flex justify-between text-(--foreground) font-medium">
                      <span>
                        Completed by {selected.attribution.completedByName}
                      </span>
                      <span>
                        {new Date(
                          selected.attribution.completedAt,
                        ).toLocaleString()}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Customer Notes & Evidence */}
              <div className="space-y-2 rounded-lg border border-(--border) p-3">
                <p className="font-semibold text-(--foreground)">
                  Customer Outcome Notes & Evidence Reference
                </p>
                <textarea
                  rows={2}
                  disabled={!canAnnotate}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Document actual operational outcomes, supplier SLA notes, or manual ERP checks..."
                  className="w-full rounded border border-(--border) p-2 text-xs focus:border-(--accent-primary)"
                />
                <input
                  type="text"
                  disabled={!canAnnotate}
                  value={evidenceRefInput}
                  onChange={(e) => setEvidenceRefInput(e.target.value)}
                  placeholder="Evidence reference (e.g. ERP GRN #4421, invoice ref)..."
                  className="w-full rounded border border-(--border) px-2.5 py-1.5 text-xs focus:border-(--accent-primary)"
                />
                {canAnnotate && (
                  <button
                    type="button"
                    disabled={savingNotes}
                    onClick={() => void handleSaveNotes()}
                    className="inline-flex items-center gap-1.5 rounded bg-zinc-900 px-3 py-1.5 font-medium text-white hover:bg-zinc-800 disabled:opacity-50 transition-colors duration-150"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingNotes ? "Saving..." : "Save Notes & Evidence"}
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] text-(--foreground-subtle)">
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Measured {new Date(selected.measuredAt).toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
