"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  formatCurrencyAmount,
  PRIORITY_BANDS,
  RECOMMENDATION_LIFECYCLE_STATUSES,
  RECOMMENDATION_TYPES,
  type CentralRecommendationItem,
  type OrganizationMemberSummary,
  type PaginatedResult,
  type PriorityBand,
  type RecommendationLifecycleStatus,
  type RecommendationType,
  type WarehouseItem,
} from "@aii/shared";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Inbox,
  Info,
  MessageSquare,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Siren,
  UserCheck,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { StatCard, StatGrid } from "@/components/app/stat-card";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

const columnHelper = createColumnHelper<CentralRecommendationItem>();

const PRIORITY_BADGE_CLASS: Record<PriorityBand, string> = {
  CRITICAL: "border-rose-500/40 bg-rose-500/10 text-rose-400",
  HIGH: "border-orange-500/40 bg-orange-500/10 text-orange-400",
  MEDIUM: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  LOW: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  INFO: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
};

const LIFECYCLE_BADGE_CLASS: Record<RecommendationLifecycleStatus, string> = {
  NEW: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  UNDER_REVIEW: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  EDITED: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  APPROVED: "border-teal-300 bg-teal-50 text-teal-900",
  IN_PROGRESS: "border-indigo-500/30 bg-indigo-500/10 text-indigo-400",
  COMPLETED: "border-(--border-strong) bg-(--surface-subtle) text-(--foreground)",
  REJECTED: "border-rose-500/30 bg-rose-500/10 text-rose-400",
  EXPIRED: "border-(--border) bg-(--surface-subtle) text-(--foreground-subtle)",
};

const TYPE_LABEL: Record<RecommendationType, string> = {
  STOCKOUT_RISK: "Prevent Stockout",
  WAREHOUSE_NEED: "Warehouse Need",
  INTER_WAREHOUSE_TRANSFER: "Transfer Stock",
  PURCHASE_ORDER: "Purchase Order",
  EXCESS_INVENTORY: "Review Excess",
  SLOW_MOVING: "Slow-Moving Risk",
  SUPPLIER_RISK: "Supplier / PO Risk",
  DATA_QUALITY_ISSUE: "Fix Data Quality",
  MONITOR_NO_ACTION: "Monitor / No Action",
};

const LIFECYCLE_LABEL: Record<RecommendationLifecycleStatus, string> = {
  NEW: "New",
  UNDER_REVIEW: "Under Review",
  EDITED: "Edited",
  APPROVED: "Approved",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
};

export default function RecommendationsPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const currency = user?.activeOrganization?.currencyCode ?? "INR";
  const canManage = role === "OWNER" || role === "ADMIN" || role === "MANAGER";
  const canReview = canManage || role === "ANALYST";

  const [items, setItems] = useState<CentralRecommendationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [members, setMembers] = useState<OrganizationMemberSummary[]>([]);

  // Filters
  const [typeFilter, setTypeFilter] = useState<"" | RecommendationType>("");
  const [priorityFilter, setPriorityFilter] = useState<"" | PriorityBand>("");
  const [lifecycleFilter, setLifecycleFilter] = useState<
    "" | RecommendationLifecycleStatus
  >("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [search, setSearch] = useState("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Action inputs for selected item
  const [editQtyInput, setEditQtyInput] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [assigneeInput, setAssigneeInput] = useState("");
  const [commentInput, setCommentInput] = useState("");
  const [showRawEvidenceJson, setShowRawEvidenceJson] = useState(false);

  const selected = useMemo(
    () => items.find((item) => item.id === selectedId) ?? null,
    [items, selectedId],
  );

  useEffect(() => {
    if (selected) {
      setEditQtyInput(
        selected.effectiveQty !== null ? String(selected.effectiveQty) : "",
      );
      setAssigneeInput(selected.assignedToUserId ?? "");
      setActionNote("");
      setRejectReason("");
      setCommentInput("");
    }
  }, [selected]);

  const loadReferenceData = useCallback(async () => {
    try {
      const [whRes, memRes] = await Promise.all([
        apiRequest<PaginatedResult<WarehouseItem>>("/warehouses?pageSize=100"),
        apiRequest<OrganizationMemberSummary[]>("/organizations/members").catch(
          () => [],
        ),
      ]);
      setWarehouses(whRes.items);
      setMembers(memRes);
    } catch {
      // Non-fatal; list keeps working without filters
    }
  }, []);

  // `signal` comes from the effect below: five filters and a search box are
  // dependencies, so an older reply could otherwise land last and leave the
  // list showing rows the controls above it no longer ask for.
  const loadRecommendations = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("page", String(page));
      qs.set("pageSize", String(pageSize));
      if (typeFilter) qs.set("type", typeFilter);
      if (priorityFilter) qs.set("priorityBand", priorityFilter);
      if (lifecycleFilter) qs.set("lifecycleStatus", lifecycleFilter);
      if (warehouseFilter) qs.set("warehouseId", warehouseFilter);
      if (search.trim()) qs.set("search", search.trim());

      const res = await apiRequest<PaginatedResult<CentralRecommendationItem>>(
        `/recommendations?${qs.toString()}`,
        { signal },
      );
      setItems(res.items);
      setTotal(res.total);
      setSelectedId((prev) =>
        prev && res.items.some((r) => r.id === prev)
          ? prev
          : (res.items[0]?.id ?? null),
      );
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load recommendations.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [
    page,
    typeFilter,
    priorityFilter,
    lifecycleFilter,
    warehouseFilter,
    search,
  ]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    const controller = new AbortController();
    void loadRecommendations(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadRecommendations]);

  async function handleRunEngine() {
    setRunning(true);
    setError(null);
    setBanner(null);
    try {
      const summary = await apiRequest<{
        totalEvaluated: number;
        createdCount: number;
        updatedVersionCount: number;
        unchangedDedupedCount: number;
        expiredCount: number;
      }>("/recommendations/run", {
        method: "POST",
        body: {},
      });
      setBanner(
        `Decision engine synced: ${summary.createdCount} new, ${summary.updatedVersionCount} versioned, ${summary.unchangedDedupedCount} unchanged duplicates skipped, ${summary.expiredCount} resolved & expired.`,
      );
      await loadRecommendations();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to execute central recommendation engine.",
      );
    } finally {
      setRunning(false);
    }
  }

  async function performAction(
    path: string,
    method: "POST" | "PATCH",
    body: Record<string, unknown>,
    successMsg: string,
  ) {
    setActionBusy(true);
    setError(null);
    setBanner(null);
    try {
      const updated = await apiRequest<CentralRecommendationItem>(path, {
        method,
        body,
      });
      setItems((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setBanner(successMsg);
      setActionNote("");
      setRejectReason("");
      setCommentInput("");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to update recommendation lifecycle.",
      );
    } finally {
      setActionBusy(false);
    }
  }

  const columns = useMemo(
    () => [
      columnHelper.accessor("priorityScore", {
        header: "Priority",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div className="flex flex-col gap-1">
              <span
                className={`inline-flex w-fit items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold ${PRIORITY_BADGE_CLASS[r.priorityBand]}`}
              >
                {r.priorityBand} ({Math.round(r.priorityScore)})
              </span>
              <span className="text-[11px] text-(--foreground-subtle)">v{r.version}</span>
            </div>
          );
        },
      }),
      columnHelper.accessor("type", {
        header: "Decision Type",
        cell: (info) => (
          <span className="inline-flex rounded-md border border-(--border) bg-(--surface-subtle) px-2 py-0.5 text-xs font-medium text-(--foreground)">
            {TYPE_LABEL[info.getValue()]}
          </span>
        ),
      }),
      columnHelper.accessor("summary", {
        header: "Condition & SKU / Warehouse",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div className="max-w-md space-y-0.5">
              <p className="font-medium text-(--foreground)">{r.summary}</p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-(--foreground-subtle)">
                {r.skuCode && (
                  <span className="font-mono text-(--foreground-muted)">{r.skuCode}</span>
                )}
                {r.warehouseCode && <span>WH: {r.warehouseCode}</span>}
                {r.sourceWarehouseCode && (
                  <span>From: {r.sourceWarehouseCode}</span>
                )}
                {r.supplierName && <span>Supplier: {r.supplierName}</span>}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("effectiveQty", {
        header: "Qty",
        cell: (info) => {
          const r = info.row.original;
          if (r.effectiveQty === null) {
            return <span className="text-xs text-(--foreground-subtle)">N/A</span>;
          }
          return (
            <div className="text-right font-medium text-(--foreground)">
              <span>{r.effectiveQty.toLocaleString()}</span>
              {r.editedQty !== null &&
                r.recommendedQty !== null &&
                r.editedQty !== r.recommendedQty && (
                  <span className="block text-[11px] text-(--foreground-subtle) line-through">
                    Orig: {r.recommendedQty.toLocaleString()}
                  </span>
                )}
            </div>
          );
        },
      }),
      columnHelper.accessor("financialImpactAmount", {
        header: "Exposure",
        cell: (info) => {
          const val = info.getValue();
          const r = info.row.original;
          if (val === null) {
            return <span className="text-xs text-(--foreground-subtle)">Unavailable</span>;
          }
          return (
            <span className="font-medium text-(--foreground)">
              {formatCurrencyAmount(val, r.currencyCode || currency)}
            </span>
          );
        },
      }),
      columnHelper.accessor("lifecycleStatus", {
        header: "Status",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div className="space-y-1">
              <span
                className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${LIFECYCLE_BADGE_CLASS[r.lifecycleStatus]}`}
              >
                {LIFECYCLE_LABEL[r.lifecycleStatus]}
              </span>
              {r.assignedToName && (
                <div className="text-[11px] text-(--foreground-subtle)">
                  {r.assignedToName}
                </div>
              )}
            </div>
          );
        },
      }),
    ],
    [currency],
  );

  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const criticalInPage = items.filter(
    (i) => i.priorityBand === "CRITICAL",
  ).length;
  const highInPage = items.filter((i) => i.priorityBand === "HIGH").length;
  const pendingReviewInPage = items.filter((i) =>
    ["NEW", "UNDER_REVIEW", "EDITED"].includes(i.lifecycleStatus),
  ).length;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recommendations"
        description="Unified decision inbox combining stockout prediction, warehouse transfers, purchase planning, excess inventory, and supplier/data-quality warnings with deterministic evidence."
        actions={
          canManage ? (
            <button
              type="button"
              onClick={() => void handleRunEngine()}
              disabled={running}
              className="inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-4 py-2 text-sm font-medium text-white shadow-(--elev-card) hover:bg-(--accent-primary-hover) disabled:opacity-60 transition-colors duration-150 disabled:cursor-not-allowed"
            >
              {running ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              {running ? "Evaluating Engines..." : "Refresh Decisions"}
            </button>
          ) : undefined
        }
      />

      {/* Advisory Guardrail Notice */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-xs text-blue-300">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-(--accent-primary)" />
          <span>
            <strong>Decision Support Only:</strong> Approving or completing
            recommendations updates planning workflow audit logs only. Real
            purchase orders, ad budgets, and warehouse transfers are never
            executed automatically.
          </span>
        </div>
        <Link
          href="/app/dashboard"
          className="font-medium text-(--accent-primary) underline hover:text-(--accent-primary-hover) transition-colors duration-150"
        >
          Back to Decision Dashboard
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

      {/* Summary Strip. Through StatCard, like every other KPI in the
          product: this page had its own tile — same tokens, no icon, a
          different figure size and no caption — so moving between pages the
          numbers changed shape for no reason. */}
      <StatGrid label="Decision summary">
        <StatCard
          label="Matching decisions"
          value={total}
          caption="Across every filter in force"
          icon={Inbox}
        />
        {/* Tone follows the number: none of either is not a problem. */}
        <StatCard
          label="Critical priority"
          value={criticalInPage}
          caption="On this page"
          tone={criticalInPage > 0 ? "critical" : "neutral"}
          icon={Siren}
        />
        <StatCard
          label="High priority"
          value={highInPage}
          caption="On this page"
          tone={highInPage > 0 ? "warning" : "neutral"}
          icon={AlertTriangle}
        />
        <StatCard
          label="Awaiting review"
          value={pendingReviewInPage}
          caption="On this page"
          icon={ClipboardCheck}
        />
      </StatGrid>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-(--border) bg-(--surface) p-4 md:grid-cols-6">
        <div className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-(--foreground-subtle)" />
          <input
            type="text"
            aria-label="Search recommendations"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search SKU, summary, priority rule..."
            className="w-full rounded-lg border border-(--border) py-2 pl-9 pr-3 text-sm focus:border-(--accent-primary)"
          />
        </div>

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
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by priority band"
          value={priorityFilter}
          onChange={(e) => {
            setPage(1);
            setPriorityFilter(e.target.value as "" | PriorityBand);
          }}
          className="rounded-lg border border-(--border) px-3 py-2 text-sm focus:border-(--accent-primary)"
        >
          <option value="">All Priorities</option>
          {PRIORITY_BANDS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by lifecycle status"
          value={lifecycleFilter}
          onChange={(e) => {
            setPage(1);
            setLifecycleFilter(
              e.target.value as "" | RecommendationLifecycleStatus,
            );
          }}
          className="rounded-lg border border-(--border) px-3 py-2 text-sm focus:border-(--accent-primary)"
        >
          <option value="">All Lifecycle Statuses</option>
          {RECOMMENDATION_LIFECYCLE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LIFECYCLE_LABEL[s]}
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

      {/* Main Split Inbox + Provenance Inspector */}
      <div className="grid gap-6 xl:grid-cols-12">
        <div
          className={
            selected ? "xl:col-span-7 space-y-4" : "xl:col-span-12 space-y-4"
          }
        >
          <div className="overflow-hidden rounded-xl border border-(--border) bg-(--surface)">
            {loading ? (
              <div className="space-y-3 p-6">
                {[1, 2, 3, 4].map((row) => (
                  <div
                    key={row}
                    className="h-12 animate-pulse rounded-lg bg-(--surface-subtle)"
                  />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Info className="mx-auto h-8 w-8 text-(--foreground-subtle)" />
                <h2 className="mt-3 text-base font-semibold text-(--foreground)">
                  No recommendations match these filters
                </h2>
                <p className="mt-1 text-sm text-(--foreground-muted)">
                  {canManage
                    ? "Import sales & inventory reports or click Refresh Decisions to generate unified evidence-backed recommendations."
                    : "Clear active filters or ask a workspace Manager to run the central recommendation engine."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                    {table.getHeaderGroups().map((hg) => (
                      <tr key={hg.id}>
                        {hg.headers.map((header) => (
                          <th key={header.id} className="px-4 py-3">
                            {header.isPlaceholder
                              ? null
                              : flexRender(
                                  header.column.columnDef.header,
                                  header.getContext(),
                                )}
                          </th>
                        ))}
                      </tr>
                    ))}
                  </thead>
                  <tbody className="divide-y divide-(--border)">
                    {table.getRowModel().rows.map((row) => {
                      const isActive = row.original.id === selectedId;
                      return (
                        <tr
                          key={row.id}
                          onClick={() => setSelectedId(row.original.id)}
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedId(row.original.id);
                            }
                          }}
                          className={`cursor-pointer transition-colors hover:bg-(--surface-subtle) focus:bg-(--accent-primary-soft) ${
                            isActive ? "bg-(--accent-primary-soft)" : ""
                          }`}
                        >
                          {row.getVisibleCells().map((cell) => (
                            <td
                              key={cell.id}
                              className="px-4 py-3 align-top text-(--foreground-muted)"
                            >
                              {flexRender(
                                cell.column.columnDef.cell,
                                cell.getContext(),
                              )}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination */}
            {total > pageSize && (
              <div className="flex items-center justify-between border-t border-(--border) px-4 py-3 text-xs text-(--foreground-muted)">
                <span>
                  Page {page} of {totalPages} ({total} total)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-(--border) px-3 py-1 hover:bg-(--surface-subtle) disabled:opacity-40 transition-colors duration-150"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded border border-(--border) px-3 py-1 hover:bg-(--surface-subtle) disabled:opacity-40 transition-colors duration-150"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Detail & Provenance Drawer */}
        {selected && (
          <div className="xl:col-span-5">
            <div className="sticky top-4 space-y-5 rounded-xl border border-(--border) bg-(--surface) p-5 shadow-(--elev-card)">
              <div className="flex items-start justify-between gap-3 border-b border-(--border) pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex rounded border px-2 py-0.5 text-xs font-semibold ${PRIORITY_BADGE_CLASS[selected.priorityBand]}`}
                    >
                      {selected.priorityBand} • {Math.round(selected.priorityScore)}
                      /100
                    </span>
                    <span
                      className={`inline-flex rounded border px-2 py-0.5 text-xs font-medium ${LIFECYCLE_BADGE_CLASS[selected.lifecycleStatus]}`}
                    >
                      {LIFECYCLE_LABEL[selected.lifecycleStatus]}
                    </span>
                    <span className="rounded bg-(--surface-subtle) px-2 py-0.5 text-xs text-(--foreground-muted)">
                      Version {selected.version}
                    </span>
                  </div>
                  <h2 className="text-base font-semibold text-(--foreground)">
                    {selected.summary}
                  </h2>
                  <p className="font-mono text-[11px] text-(--foreground-subtle)">
                    Rec ID: {selected.id} • Org: {selected.organizationId}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close detail panel"
                  onClick={() => setSelectedId(null)}
                  className="rounded-lg p-1 text-(--foreground-subtle) hover:bg-(--surface-subtle) hover:text-(--foreground-muted) transition-colors duration-150"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Priority Reason & Recommended Action */}
              <div className="space-y-3 text-sm">
                <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                    Priority Rule Explanation
                  </p>
                  <p className="mt-1 text-(--foreground)">{selected.priorityReason}</p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-(--border) p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                      Current Condition
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-(--foreground)">
                      {selected.currentCondition}
                    </p>
                  </div>
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
                      Recommended Action
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-emerald-300">
                      {selected.recommendedAction}
                    </p>
                  </div>
                </div>
              </div>

              {/* Data Freshness & Warnings */}
              <div className="space-y-2 rounded-lg border border-(--border) p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-(--foreground-muted)">
                    Data Freshness & Confidence ({selected.confidenceStatus})
                  </span>
                  <span className="text-(--foreground-subtle)">
                    Rule {selected.ruleVersion}
                  </span>
                </div>
                <div className="grid gap-1 text-(--foreground-muted) sm:grid-cols-2">
                  <span>
                    Latest Inventory:{" "}
                    {selected.dataFreshness.latestInventoryAt
                      ? new Date(
                          selected.dataFreshness.latestInventoryAt,
                        ).toLocaleString()
                      : "Unavailable"}
                  </span>
                  <span>
                    Latest Sales:{" "}
                    {selected.dataFreshness.latestSalesDate ?? "Unavailable"}
                  </span>
                </div>
                {selected.warnings.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {selected.warnings.map((w, idx) => (
                      <div
                        key={`${w.code}-${idx}`}
                        className="flex items-start gap-1.5 rounded bg-amber-500/10 px-2 py-1 text-amber-400"
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>{w.code}:</strong> {w.message}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Provenance Inputs, Formula, Assumptions & Source Records */}
              <div className="space-y-3 rounded-lg border border-(--border) p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-(--foreground)">
                    Deterministic Calculation Evidence
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowRawEvidenceJson((v) => !v)}
                    className="text-emerald-400 underline"
                  >
                    {showRawEvidenceJson ? "Hide JSON" : "Inspect Raw JSON"}
                  </button>
                </div>

                <p className="rounded bg-(--surface-subtle) px-2.5 py-2 font-mono text-[11px] text-(--foreground)">
                  {selected.latestEvidence.formulaOrRule}
                </p>

                {Object.keys(selected.latestEvidence.inputs ?? {}).length > 0 && (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                    {Object.entries(selected.latestEvidence.inputs).map(
                      ([k, v]) => (
                        <div
                          key={k}
                          className="flex items-baseline justify-between border-b border-(--border) py-0.5"
                        >
                          <span className="text-(--foreground-subtle)">{k}</span>
                          <span className="font-mono font-medium text-(--foreground)">
                            {v === null || v === undefined
                              ? "null"
                              : typeof v === "object"
                                ? JSON.stringify(v)
                                : String(v)}
                          </span>
                        </div>
                      ),
                    )}
                  </div>
                )}

                {selected.latestEvidence.assumptions.length > 0 && (
                  <div>
                    <p className="font-semibold text-(--foreground-muted)">Assumptions:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-(--foreground-muted)">
                      {selected.latestEvidence.assumptions.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {Object.keys(selected.latestEvidence.sourceRecords ?? {}).length >
                  0 && (
                  <div>
                    <p className="font-semibold text-(--foreground-muted)">
                      Source Records:
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {Object.entries(selected.latestEvidence.sourceRecords).map(
                        ([key, ids]) => (
                          <span
                            key={key}
                            className="rounded border border-(--border) bg-(--surface-subtle) px-2 py-0.5 font-mono text-[10px] text-(--foreground-muted)"
                          >
                            {key}: {ids.length}
                          </span>
                        ),
                      )}
                    </div>
                  </div>
                )}

                {showRawEvidenceJson && (
                  <pre className="max-h-48 overflow-auto rounded bg-zinc-900 p-2.5 text-[10px] text-zinc-100">
                    {JSON.stringify(selected.latestEvidence, null, 2)}
                  </pre>
                )}
              </div>

              {/* Lifecycle Controls */}
              {canReview && (
                <div className="space-y-3 rounded-lg border border-(--border) bg-(--surface-subtle)/70 p-3 text-xs">
                  <p className="font-semibold text-(--foreground)">
                    Workflow Decision Actions
                  </p>

                  {canManage && selected.recommendedQty !== null && (
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-(--foreground-muted)" htmlFor="edit-qty-input">
                        Edit Qty:
                      </label>
                      <input
                        id="edit-qty-input"
                        type="number"
                        min={0}
                        value={editQtyInput}
                        onChange={(e) => setEditQtyInput(e.target.value)}
                        className="w-24 rounded border border-(--border) bg-(--surface) px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={actionBusy || editQtyInput === ""}
                        onClick={() =>
                          void performAction(
                            `/recommendations/${selected.id}/edit`,
                            "PATCH",
                            {
                              editedQty: Number(editQtyInput),
                              note: actionNote || undefined,
                            },
                            "Updated recommended quantity.",
                          )
                        }
                        className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-medium text-amber-400 hover:bg-amber-500/20 disabled:opacity-50 transition-colors duration-150"
                      >
                        Save Edit
                      </button>
                    </div>
                  )}

                  <input
                    type="text"
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    placeholder="Optional workflow note..."
                    className="w-full rounded border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs focus:border-(--accent-primary)"
                  />

                  <div className="flex flex-wrap gap-2">
                    {selected.lifecycleStatus === "NEW" && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          void performAction(
                            `/recommendations/${selected.id}/review`,
                            "POST",
                            { note: actionNote || undefined },
                            "Marked recommendation Under Review.",
                          )
                        }
                        className="rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-medium text-sky-400 hover:bg-sky-500/20 disabled:opacity-50 transition-colors duration-150"
                      >
                        Mark Under Review
                      </button>
                    )}

                    {canManage &&
                      ["NEW", "UNDER_REVIEW", "EDITED"].includes(
                        selected.lifecycleStatus,
                      ) && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            void performAction(
                              `/recommendations/${selected.id}/approve`,
                              "POST",
                              { note: actionNote || undefined },
                              "Approved recommendation.",
                            )
                          }
                          className="rounded bg-(--accent-primary) px-3 py-1 font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-50 transition-colors duration-150 disabled:cursor-not-allowed"
                        >
                          Approve
                        </button>
                      )}

                    {canManage && selected.lifecycleStatus === "APPROVED" && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          void performAction(
                            `/recommendations/${selected.id}/start`,
                            "POST",
                            { note: actionNote || undefined },
                            "Marked recommendation In Progress.",
                          )
                        }
                        className="rounded bg-indigo-600 px-3 py-1 font-medium text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors duration-150"
                      >
                        Start Progress
                      </button>
                    )}

                    {canManage &&
                      ["APPROVED", "IN_PROGRESS"].includes(
                        selected.lifecycleStatus,
                      ) && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            void performAction(
                              `/recommendations/${selected.id}/complete`,
                              "POST",
                              { note: actionNote || undefined },
                              "Marked recommendation Completed.",
                            )
                          }
                          className="rounded bg-zinc-800 px-3 py-1 font-medium text-white hover:bg-zinc-900 disabled:opacity-50 transition-colors duration-150"
                        >
                          Complete
                        </button>
                      )}

                    {canManage &&
                      !["COMPLETED", "REJECTED", "EXPIRED"].includes(
                        selected.lifecycleStatus,
                      ) && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            void performAction(
                              `/recommendations/${selected.id}/expire`,
                              "POST",
                              { note: actionNote || undefined },
                              "Marked recommendation Expired.",
                            )
                          }
                          className="rounded border border-(--border-strong) bg-(--surface) px-2.5 py-1 font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) disabled:opacity-50 transition-colors duration-150"
                        >
                          Expire
                        </button>
                      )}
                  </div>

                  {/* Reject requires reason */}
                  {canManage &&
                    !["COMPLETED", "REJECTED", "EXPIRED"].includes(
                      selected.lifecycleStatus,
                    ) && (
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Rejection reason (required)..."
                          className="flex-1 rounded border border-(--border) bg-(--surface) px-2.5 py-1 text-xs focus:border-rose-500"
                        />
                        <button
                          type="button"
                          disabled={
                            actionBusy || rejectReason.trim().length < 2
                          }
                          onClick={() =>
                            void performAction(
                              `/recommendations/${selected.id}/reject`,
                              "POST",
                              { note: rejectReason.trim() },
                              "Rejected recommendation.",
                            )
                          }
                          className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 font-medium text-rose-400 hover:bg-rose-500/20 disabled:opacity-50 transition-colors duration-150"
                        >
                          Reject
                        </button>
                      </div>
                    )}

                  {/* Assign Owner */}
                  {canManage && members.length > 0 && (
                    <div className="flex items-center gap-2 border-t border-(--border) pt-2">
                      <UserCheck className="h-3.5 w-3.5 text-(--foreground-subtle)" />
                      <select
                        aria-label="Assign owner"
                        value={assigneeInput}
                        onChange={(e) => setAssigneeInput(e.target.value)}
                        className="flex-1 rounded border border-(--border) bg-(--surface) px-2 py-1 text-xs"
                      >
                        <option value="">Select teammate...</option>
                        {members.map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.fullName} ({m.role})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={actionBusy || !assigneeInput}
                        onClick={() =>
                          void performAction(
                            `/recommendations/${selected.id}/assign`,
                            "POST",
                            { assigneeUserId: assigneeInput },
                            "Assigned recommendation owner.",
                          )
                        }
                        className="rounded border border-(--border-strong) bg-(--surface) px-2.5 py-1 font-medium text-(--foreground) hover:bg-(--surface-subtle) disabled:opacity-50 transition-colors duration-150"
                      >
                        Assign
                      </button>
                    </div>
                  )}

                  {/* Comment box */}
                  <div className="flex items-center gap-2 border-t border-(--border) pt-2">
                    <MessageSquare className="h-3.5 w-3.5 text-(--foreground-subtle)" />
                    <input
                      type="text"
                      value={commentInput}
                      onChange={(e) => setCommentInput(e.target.value)}
                      placeholder="Add decision comment..."
                      className="flex-1 rounded border border-(--border) bg-(--surface) px-2.5 py-1 text-xs focus:border-(--accent-primary)"
                    />
                    <button
                      type="button"
                      disabled={actionBusy || !commentInput.trim()}
                      onClick={() =>
                        void performAction(
                          `/recommendations/${selected.id}/comment`,
                          "POST",
                          { comment: commentInput.trim() },
                          "Posted comment.",
                        )
                      }
                      className="rounded border border-(--border-strong) bg-(--surface) px-2.5 py-1 font-medium text-(--foreground) hover:bg-(--surface-subtle) disabled:opacity-50 transition-colors duration-150"
                    >
                      Post
                    </button>
                  </div>
                </div>
              )}

              {/* Evidence & Action History */}
              <div className="space-y-3 border-t border-(--border) pt-3 text-xs">
                <div>
                  <p className="font-semibold text-(--foreground)">
                    Evidence Versions ({selected.evidenceHistory.length})
                  </p>
                  <div className="mt-1 space-y-1">
                    {selected.evidenceHistory.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between rounded bg-(--surface-subtle) px-2.5 py-1 text-(--foreground-muted)"
                      >
                        <span>
                          v{ev.version}: {ev.formulaOrRule}
                        </span>
                        <span>
                          {new Date(ev.calculatedAt).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="font-semibold text-(--foreground)">
                    Action History ({selected.actions.length})
                  </p>
                  <div className="mt-1 max-h-40 space-y-1.5 overflow-y-auto">
                    {selected.actions.map((act) => (
                      <div
                        key={act.id}
                        className="flex items-start justify-between gap-2 rounded border border-(--border) px-2.5 py-1.5"
                      >
                        <div>
                          <span className="font-semibold text-(--foreground)">
                            {act.status}
                          </span>
                          {act.actorName && (
                            <span className="text-(--foreground-subtle)">
                              {" "}
                              by {act.actorName}
                            </span>
                          )}
                          {act.note && (
                            <p className="text-(--foreground-muted)">{act.note}</p>
                          )}
                        </div>
                        <span className="flex shrink-0 items-center gap-1 text-[10px] text-(--foreground-subtle)">
                          <Clock className="h-3 w-3" />
                          {new Date(act.actedAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
