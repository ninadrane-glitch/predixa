"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  formatCurrencyAmount,
  PO_STATUSES,
  type PaginatedResult,
  type PoStatus,
  type PurchaseOrderLifecycleItem,
  type PurchasePlanRecommendationItem,
  type WarehouseItem,
} from "@aii/shared";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from "@tanstack/react-table";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FilePlus2,
  PackageCheck,
  Play,
  Search,
  ShieldCheck,
  Siren,
  Truck,
  Wallet,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { StatCard, StatGrid } from "@/components/app/stat-card";
import {
  PoStatusBadge,
  PoWorkflowStageBadge,
} from "@/components/intelligence/purchase-badges";
import { ScreenBrief } from "@/components/intelligence/screen-brief";
import { TransferWorkflowBadge } from "@/components/warehouse-intelligence/warehouse-badges";
import {
  apiDownloadText,
  ApiError,
  apiRequest,
  isAbortError,
} from "@/lib/api-client";

type PurchaseTab = "plan" | "orders";

const planColumnHelper = createColumnHelper<PurchasePlanRecommendationItem>();

function triggerCsvDownload(fileName: string, csvText: string) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function PurchasePlanningPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const currency = user?.activeOrganization?.currencyCode ?? "INR";
  const canManage = role === "OWNER" || role === "ADMIN" || role === "MANAGER";
  const canReview = canManage || role === "ANALYST";

  const [tab, setTab] = useState<PurchaseTab>("plan");

  const [recommendations, setRecommendations] = useState<
    PurchasePlanRecommendationItem[]
  >([]);
  const [purchaseOrders, setPurchaseOrders] = useState<
    PurchaseOrderLifecycleItem[]
  >([]);
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [sorting, setSorting] = useState<SortingState>([]);

  // Filters
  const [search, setSearch] = useState("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [poStatusFilter, setPoStatusFilter] = useState<"" | PoStatus>("");
  const [overdueOnly, setOverdueOnly] = useState(false);

  // Selected recommendation & workflow inputs
  const [selectedRecId, setSelectedRecId] = useState<string | null>(null);
  const [editQtyInput, setEditQtyInput] = useState("");
  const [actionNote, setActionNote] = useState("");

  // Selected PO lifecycle inputs
  const [selectedPoId, setSelectedPoId] = useState<string | null>(null);
  const [confirmEtaInput, setConfirmEtaInput] = useState("");
  const [receiptNumberInput, setReceiptNumberInput] = useState("");
  const [receiptAcceptedInput, setReceiptAcceptedInput] = useState("");
  const [receiptDamagedInput, setReceiptDamagedInput] = useState("0");
  const [receiptNotesInput, setReceiptNotesInput] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const recQs = new URLSearchParams({ page: "1", pageSize: "100" });
      if (search.trim()) recQs.set("search", search.trim());
      if (warehouseFilter) recQs.set("warehouseId", warehouseFilter);

      const poQs = new URLSearchParams({ page: "1", pageSize: "100" });
      if (search.trim()) poQs.set("search", search.trim());
      if (warehouseFilter) poQs.set("warehouseId", warehouseFilter);
      if (poStatusFilter) poQs.set("status", poStatusFilter);
      if (overdueOnly) poQs.set("overdueOnly", "true");

      const [recRes, poRes, whRes] = await Promise.all([
        apiRequest<PaginatedResult<PurchasePlanRecommendationItem>>(
          `/purchase-planning/recommendations?${recQs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<PurchaseOrderLifecycleItem>>(
          `/purchase-planning/purchase-orders?${poQs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<WarehouseItem>>(
          "/warehouses?page=1&pageSize=100",
          { signal },
        ),
      ]);

      setRecommendations(recRes.items);
      setPurchaseOrders(poRes.items);
      setWarehouses(whRes.items);

      setSelectedRecId((prev) => {
        if (prev && recRes.items.some((r) => r.id === prev)) return prev;
        return recRes.items[0]?.id ?? null;
      });
      setSelectedPoId((prev) => {
        if (prev && poRes.items.some((p) => p.id === prev)) return prev;
        return poRes.items[0]?.id ?? null;
      });
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load purchase planning data.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [overdueOnly, poStatusFilter, search, warehouseFilter]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadAll, user?.activeOrganization?.organizationId]);

  const selectedRec = useMemo(
    () =>
      recommendations.find((r) => r.id === selectedRecId) ??
      recommendations[0] ??
      null,
    [recommendations, selectedRecId],
  );

  useEffect(() => {
    if (selectedRec) {
      setEditQtyInput(String(selectedRec.effectiveQty));
    }
  }, [selectedRec]);

  const selectedPo = useMemo(
    () =>
      purchaseOrders.find((p) => p.id === selectedPoId) ??
      purchaseOrders[0] ??
      null,
    [purchaseOrders, selectedPoId],
  );

  useEffect(() => {
    if (selectedPo) {
      setConfirmEtaInput(selectedPo.expectedDeliveryDate ?? "");
      const open = selectedPo.items[0]?.openQty ?? 0;
      setReceiptAcceptedInput(String(open));
      setReceiptDamagedInput("0");
      setReceiptNumberInput(
        `GRN-${selectedPo.poNumber.slice(-6)}-${String(selectedPo.receipts.length + 1)}`,
      );
    }
  }, [selectedPo]);

  async function handleRunPlan() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{ generatedCount: number }>(
        "/purchase-planning/run",
        { method: "POST", body: {} },
      );
      setSuccess(
        `Generated ${String(res.generatedCount)} deterministic purchase recommendation(s).`,
      );
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to run purchase planning calculation.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function runAction(
    path: string,
    method: "POST" | "PATCH",
    body: Record<string, unknown>,
    message: string,
    switchToOrders = false,
  ) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(path, { method, body });
      setSuccess(message);
      setActionNote("");
      await loadAll();
      if (switchToOrders) setTab("orders");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Operation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleExportCsv(po: PurchaseOrderLifecycleItem) {
    setError(null);
    try {
      const res = await apiDownloadText(
        `/purchase-planning/purchase-orders/${po.id}/export`,
      );
      triggerCsvDownload(res.fileName ?? `${po.poNumber}-draft.csv`, res.text);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to export PO CSV.",
      );
    }
  }

  const metrics = useMemo(() => {
    let spendSum = 0;
    let missingCostCount = 0;
    let urgentCount = 0;
    for (const r of recommendations) {
      if (r.workflowStatus === "REJECTED") continue;
      if (r.estimatedPurchaseValue !== null) {
        spendSum += r.estimatedPurchaseValue;
      } else if (r.effectiveQty > 0) {
        missingCostCount++;
      }
      if (r.priorityBand === "CRITICAL" || r.priorityBand === "HIGH") {
        urgentCount++;
      }
    }
    const confirmedOpenUnits = purchaseOrders
      .filter((p) => ["CONFIRMED", "PARTIALLY_RECEIVED"].includes(p.status))
      .reduce((acc, p) => acc + p.totalOpenQty, 0);
    const overduePos = purchaseOrders.filter((p) => p.isOverdue).length;
    return {
      spendSum,
      missingCostCount,
      urgentCount,
      confirmedOpenUnits,
      overduePos,
    };
  }, [purchaseOrders, recommendations]);

  const columns = useMemo(
    () => [
      planColumnHelper.accessor("skuCode", {
        header: "SKU / Product",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div>
              <div className="font-mono font-semibold text-(--foreground)">
                {r.skuCode}
              </div>
              <div className="text-[11px] text-(--foreground-subtle)">
                {r.productName ?? r.skuName}
              </div>
            </div>
          );
        },
      }),
      planColumnHelper.accessor("warehouseCode", {
        header: "Dest. Warehouse",
        cell: (info) => (
          <span className="font-mono font-medium text-(--foreground)">
            {info.getValue()}
          </span>
        ),
      }),
      planColumnHelper.accessor("supplierName", {
        header: "Supplier",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div>
              <div className="font-medium text-(--foreground)">
                {r.supplierName ?? "Unmapped"}
              </div>
              {r.delayedOpenPoCount > 0 ? (
                <div className="text-[10px] font-semibold text-rose-400">
                  {r.delayedOpenPoCount} overdue PO(s)
                </div>
              ) : null}
            </div>
          );
        },
      }),
      planColumnHelper.accessor("availableQty", {
        header: "Available",
        cell: (i) => i.getValue() ?? "—",
      }),
      planColumnHelper.accessor("forecastDailyDemand", {
        header: "Demand / Day",
        cell: (i) => {
          const v = i.getValue();
          return v !== null ? v.toFixed(2) : "—";
        },
      }),
      planColumnHelper.accessor("stockCoverDays", {
        header: "Cover",
        cell: (i) => {
          const v = i.getValue();
          return v !== null ? `${v.toFixed(1)}d` : "—";
        },
      }),
      planColumnHelper.accessor("leadTimeDays", {
        header: "Lead Time",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div>
              <div>
                {r.leadTimeDays !== null ? `${String(r.leadTimeDays)}d` : "—"}
              </div>
              {r.actualAvgLeadTimeDays !== null ? (
                <div className="text-[10px] text-(--foreground-subtle)">
                  Act: {r.actualAvgLeadTimeDays.toFixed(1)}d
                </div>
              ) : null}
            </div>
          );
        },
      }),
      planColumnHelper.accessor("safetyStockQty", {
        header: "SS / ROP / Target",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div className="text-[11px] text-(--foreground-muted)">
              SS: {r.safetyStockQty !== null ? r.safetyStockQty.toFixed(0) : "—"}{" "}
              · ROP:{" "}
              {r.reorderPointQty !== null ? r.reorderPointQty.toFixed(0) : "—"}
              <div>
                Target:{" "}
                {r.targetStockQty !== null ? r.targetStockQty.toFixed(0) : "—"}
              </div>
            </div>
          );
        },
      }),
      planColumnHelper.accessor("totalEligibleInboundQty", {
        header: "Elig. Inbound",
        cell: (i) => i.getValue(),
      }),
      planColumnHelper.accessor("baseNetRequirementQty", {
        header: "Net Req.",
        cell: (i) => i.getValue(),
      }),
      planColumnHelper.accessor("moqUnits", {
        header: "MOQ",
        cell: (i) => i.getValue() ?? "—",
      }),
      planColumnHelper.accessor("effectiveQty", {
        header: "Suggested Qty",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div>
              <div className="font-bold text-emerald-400">
                {r.effectiveQty}
              </div>
              <TransferWorkflowBadge status={r.workflowStatus} />
            </div>
          );
        },
      }),
      planColumnHelper.accessor("expectedArrivalDate", {
        header: "Expected Arrival",
        cell: (i) => i.getValue() ?? "—",
      }),
      planColumnHelper.accessor("estimatedPurchaseValue", {
        header: "Est. Value",
        cell: (info) => {
          const r = info.row.original;
          return formatCurrencyAmount(r.estimatedPurchaseValue, r.currencyCode);
        },
      }),
    ],
    [],
  );

  const table = useReactTable({
    data: recommendations,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Purchase Planning"
          description="Supplier MOQ, order-multiple, MOV, and lead-time replenishment intelligence with advisory PO lifecycle tracking."
        />
        {canManage ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRunPlan()}
            className="inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-50 transition-colors duration-150 disabled:cursor-not-allowed"
          >
            <Play className="h-3.5 w-3.5" />
            {busy ? "Calculating..." : "Generate Purchase Plan"}
          </button>
        ) : null}
      </div>

      {/* Advisory Safety Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-xs text-blue-400">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
        <span>
          <strong>Advisory Replenishment Only:</strong> Purchase orders are never sent externally, and unreceived POs are never counted as on-hand stock. Only recorded goods receipts increment physical stock.
        </span>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {success ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      ) : null}

      {/* Summary KPIs */}
      <StatGrid label="Purchase planning summary">
        <StatCard
          label="Planned purchase spend"
          icon={Wallet}
          value={formatCurrencyAmount(metrics.spendSum, currency)}
          caption={
            metrics.missingCostCount > 0
              ? `${String(metrics.missingCostCount)} line(s) excluded (missing unit cost)`
              : undefined
          }
        />
        {/* Tone follows the number: no urgent line is not an emergency. */}
        <StatCard
          label="Urgent replenishments"
          tone={metrics.urgentCount > 0 ? "critical" : "neutral"}
          icon={Siren}
          value={metrics.urgentCount}
          caption="Critical / High priority lines"
        />
        <StatCard
          label="Confirmed open inbound"
          tone="positive"
          icon={Truck}
          value={`${String(metrics.confirmedOpenUnits)} units`}
          caption="Excludes UNCONFIRMED & CANCELLED POs"
        />
        <StatCard
          label="Overdue / delayed POs"
          tone={metrics.overduePos > 0 ? "warning" : "neutral"}
          icon={CalendarClock}
          value={metrics.overduePos}
          caption="Past expected delivery date"
        />
      </StatGrid>

      <ScreenBrief screen="purchase" />

      {/* Filters & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("plan")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
              tab === "plan"
                ? "bg-(--accent-primary) text-white"
                : "bg-(--surface) text-(--foreground-muted) hover:bg-(--surface-subtle)"
            }`}
          >
            Purchase Plan ({recommendations.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("orders")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
              tab === "orders"
                ? "bg-(--accent-primary) text-white"
                : "bg-(--surface) text-(--foreground-muted) hover:bg-(--surface-subtle)"
            }`}
          >
            PO Lifecycle &amp; Receipts ({purchaseOrders.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-(--foreground-subtle)" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, PO, supplier..."
              className="rounded-lg border border-(--border) bg-(--surface) py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
          <select
            aria-label="Filter by warehouse"
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
          >
            <option value="">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
          {tab === "orders" ? (
            <>
              <select
                aria-label="Filter by PO status"
                value={poStatusFilter}
                onChange={(e) =>
                  setPoStatusFilter(e.target.value as "" | PoStatus)
                }
                className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
              >
                <option value="">All PO Statuses</option>
                {PO_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-(--foreground-muted)">
                <input
                  type="checkbox"
                  checked={overdueOnly}
                  onChange={(e) => setOverdueOnly(e.target.checked)}
                />
                Overdue only
              </label>
            </>
          ) : null}
        </div>
      </div>

      {/* TAB 1: Purchase Plan Table & Supplier Comparison Detail */}
      {tab === "plan" ? (
        <div className="space-y-6">
          <div className="overflow-x-auto rounded-xl border border-(--border) bg-(--surface)">
            {loading ? (
              <div className="p-6 text-sm text-(--foreground-subtle)">
                Loading replenishment plan...
              </div>
            ) : recommendations.length === 0 ? (
              <div className="p-6 text-sm text-(--foreground-subtle)">
                No purchase recommendations generated yet. Click{" "}
                <strong>Generate Purchase Plan</strong> after verifying forecasts,
                stock positions, and supplier mappings.
              </div>
            ) : (
              <table className="min-w-full text-left text-xs">
                <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                  {table.getHeaderGroups().map((hg) => (
                    <tr key={hg.id}>
                      {hg.headers.map((header) => (
                        <th key={header.id} className="px-3 py-2.5 font-semibold">
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex items-center gap-1 hover:text-(--foreground) transition-colors duration-150"
                          >
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                            <ArrowUpDown className="h-3 w-3 text-(--foreground-subtle)" />
                          </button>
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody className="divide-y divide-(--border)">
                  {table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => setSelectedRecId(row.original.id)}
                      className={`cursor-pointer ${
                        row.original.id === selectedRec?.id
                          ? "bg-(--accent-primary-soft)"
                          : "hover:bg-(--surface-subtle)"
                      }`}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-3 py-2.5 align-top">
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Detail & Supplier Comparison Workbench */}
          {selectedRec ? (
            <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-(--border) pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-(--foreground)">
                    Replenishment Breakdown: {selectedRec.skuCode} →{" "}
                    {selectedRec.warehouseCode}
                  </h2>
                  <p className="text-(--foreground-subtle)">
                    Base Net Requirement ({selectedRec.baseNetRequirementQty}{" "}
                    units) → Supplier Rules → Final Order Qty (
                    {selectedRec.effectiveQty} units)
                  </p>
                </div>
                <TransferWorkflowBadge status={selectedRec.workflowStatus} />
              </div>

              {/* Quantity Adjustment Explanation */}
              <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
                <div className="font-semibold text-(--foreground)">
                  Quantity Adjustment Explanation
                </div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-(--foreground-muted)">
                  {selectedRec.adjustmentSteps.map((st, idx) => (
                    <li key={idx}>{st}</li>
                  ))}
                </ul>
              </div>

              {selectedRec.warnings.length > 0 ? (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-400">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Warnings
                  </div>
                  <ul className="mt-1 list-disc pl-5">
                    {selectedRec.warnings.map((w, idx) => (
                      <li key={idx}>
                        <span className="font-mono font-semibold">{w.code}</span>
                        : {w.message}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* Multi-Supplier Comparison Table */}
              {selectedRec.supplierCandidates.length > 0 ? (
                <div>
                  <h3 className="mb-2 font-semibold text-(--foreground)">
                    Supplier Comparison (Actual Constraints &amp; Lead Times)
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-(--border)">
                    <table className="min-w-full text-left text-xs">
                      <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                        <tr>
                          <th className="px-3 py-2">Supplier</th>
                          <th className="px-3 py-2">Lead Time / Actual Avg</th>
                          <th className="px-3 py-2">Unit Cost</th>
                          <th className="px-3 py-2">MOQ / Mult / MOV</th>
                          <th className="px-3 py-2">Suggested Qty</th>
                          <th className="px-3 py-2">ETA</th>
                          <th className="px-3 py-2">Est. Value</th>
                          <th className="px-3 py-2">Select</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-(--border)">
                        {selectedRec.supplierCandidates.map((cand) => {
                          const isSelected =
                            cand.supplierId === selectedRec.supplierId;
                          return (
                            <tr
                              key={cand.supplierId}
                              className={
                                isSelected ? "bg-(--accent-primary-soft)" : ""
                              }
                            >
                              <td className="px-3 py-2 font-medium">
                                {cand.supplierName}
                                {cand.isPrimary ? (
                                  <span className="ml-1.5 rounded bg-(--surface-subtle) px-1.5 py-0.5 text-[10px]">
                                    Primary
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-3 py-2">
                                {cand.leadTimeDays !== null
                                  ? `${String(cand.leadTimeDays)}d`
                                  : "Missing"}
                                {cand.actualAvgLeadTimeDays !== null
                                  ? ` (Act: ${cand.actualAvgLeadTimeDays.toFixed(1)}d / ${String(cand.actualReceiptSamplesCount)} POs)`
                                  : ""}
                              </td>
                              <td className="px-3 py-2">
                                {formatCurrencyAmount(
                                  cand.unitCost,
                                  cand.currencyCode,
                                )}
                              </td>
                              <td className="px-3 py-2">
                                {cand.moqUnits ?? "—"} /{" "}
                                {cand.orderMultiple ?? "—"} /{" "}
                                {cand.minOrderValue ?? "—"}
                              </td>
                              <td className="px-3 py-2 font-semibold">
                                {cand.suggestedQty ?? "Unavailable"}
                              </td>
                              <td className="px-3 py-2">
                                {cand.expectedArrivalDate ?? "—"}
                              </td>
                              <td className="px-3 py-2">
                                {formatCurrencyAmount(
                                  cand.estimatedPurchaseValue,
                                  cand.currencyCode,
                                )}
                              </td>
                              <td className="px-3 py-2">
                                {isSelected ? (
                                  <span className="font-semibold text-emerald-400">
                                    Active
                                  </span>
                                ) : canManage ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void runAction(
                                        `/purchase-planning/recommendations/${selectedRec.id}/change-supplier`,
                                        "POST",
                                        { supplierId: cand.supplierId },
                                        `Switched supplier to ${cand.supplierName}.`,
                                      )
                                    }
                                    className="rounded border border-(--border) px-2 py-1 text-[11px] font-medium hover:bg-(--surface-subtle) transition-colors duration-150"
                                  >
                                    Use Supplier
                                  </button>
                                ) : null}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {/* Recommendation Workflow Buttons */}
              <div className="space-y-3 border-t border-(--border) pt-3">
                <div className="flex flex-wrap items-end gap-3">
                  {canManage ? (
                    <>
                      <div>
                        <label
                          htmlFor="edit-po-qty"
                          className="block text-[11px] font-medium text-(--foreground-muted)"
                        >
                          Edit Quantity
                        </label>
                        <input
                          id="edit-po-qty"
                          type="number"
                          min={1}
                          value={editQtyInput}
                          onChange={(e) => setEditQtyInput(e.target.value)}
                          className="mt-0.5 w-24 rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            `/purchase-planning/recommendations/${selectedRec.id}/edit`,
                            "PATCH",
                            {
                              editedQty: Number(editQtyInput),
                              note: actionNote || undefined,
                            },
                            "Saved updated order quantity.",
                          )
                        }
                        className="rounded-lg border border-(--border) px-3 py-1.5 font-medium hover:bg-(--surface-subtle) transition-colors duration-150"
                      >
                        Save Qty
                      </button>
                    </>
                  ) : null}
                  <div className="min-w-60 flex-1">
                    <label
                      htmlFor="po-rec-note"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Review / Rejection Note
                    </label>
                    <input
                      id="po-rec-note"
                      type="text"
                      value={actionNote}
                      onChange={(e) => setActionNote(e.target.value)}
                      placeholder="Optional approval note or mandatory rejection reason..."
                      className="mt-0.5 w-full rounded-lg border border-(--border) px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {canReview ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          `/purchase-planning/recommendations/${selectedRec.id}/review`,
                          "POST",
                          { note: actionNote || undefined },
                          "Marked purchase recommendation in review.",
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 font-medium text-blue-400 hover:bg-blue-500/20 transition-colors duration-150"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      Review
                    </button>
                  ) : null}
                  {canManage ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            `/purchase-planning/recommendations/${selectedRec.id}/approve`,
                            "POST",
                            { note: actionNote || undefined },
                            "Purchase recommendation approved.",
                          )
                        }
                        className="rounded-lg bg-(--accent-primary) px-3 py-1.5 font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy || actionNote.trim().length < 2}
                        onClick={() =>
                          void runAction(
                            `/purchase-planning/recommendations/${selectedRec.id}/reject`,
                            "POST",
                            { note: actionNote },
                            "Purchase recommendation rejected.",
                          )
                        }
                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 font-medium text-rose-400 hover:bg-rose-500/20 disabled:opacity-50 transition-colors duration-150"
                      >
                        Reject
                      </button>
                      {!selectedRec.purchaseOrderId &&
                      selectedRec.workflowStatus !== "REJECTED" &&
                      selectedRec.supplierId ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction(
                              `/purchase-planning/recommendations/${selectedRec.id}/create-po-draft`,
                              "POST",
                              { notes: actionNote || undefined },
                              "Advisory PO draft created.",
                              true,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 font-medium text-white hover:bg-zinc-800 transition-colors duration-150"
                        >
                          <FilePlus2 className="h-3.5 w-3.5" />
                          Create PO Draft
                        </button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        /* TAB 2: PO Lifecycle & Receipts */
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="space-y-3 lg:col-span-2">
            {purchaseOrders.length === 0 ? (
              <div className="rounded-xl border border-(--border) bg-(--surface) p-5 text-xs text-(--foreground-subtle)">
                No purchase orders found. Create a PO draft from the Purchase
                Plan tab or upload POs via Data Imports.
              </div>
            ) : (
              purchaseOrders.map((po) => (
                <button
                  key={po.id}
                  type="button"
                  onClick={() => setSelectedPoId(po.id)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    po.id === selectedPo?.id
                      ? "border-(--accent-primary) bg-(--accent-primary-soft) ring-1 ring-(--accent-primary)"
                      : "border-(--border) bg-(--surface) hover:border-(--border-strong)"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-(--foreground)">
                      {po.poNumber}
                    </span>
                    <PoStatusBadge status={po.status} />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-(--foreground-muted)">
                    <span>
                      {po.supplierName} → {po.destinationWarehouseCode}
                    </span>
                    <PoWorkflowStageBadge stage={po.workflowStage} />
                  </div>
                  <div className="mt-1 text-[11px] text-(--foreground-subtle)">
                    Ordered: {po.totalOrderedQty} · Recv: {po.totalReceivedQty}{" "}
                    · Open: {po.totalOpenQty}
                    {po.isOverdue ? (
                      <span className="ml-2 font-semibold text-rose-400">
                        OVERDUE
                      </span>
                    ) : null}
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="lg:col-span-3">
            {selectedPo ? (
              <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border) pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-mono text-sm font-bold text-(--foreground)">
                        {selectedPo.poNumber}
                      </h3>
                      <PoStatusBadge status={selectedPo.status} />
                      <PoWorkflowStageBadge stage={selectedPo.workflowStage} />
                    </div>
                    <p className="mt-0.5 text-(--foreground-subtle)">
                      {selectedPo.advisoryNotice}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExportCsv(selectedPo)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export PO CSV
                  </button>
                </div>

                {/* Line Items */}
                <table className="min-w-full text-left text-xs">
                  <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                    <tr>
                      <th className="py-2 pr-3">SKU</th>
                      <th className="py-2 pr-3 text-right">Ordered</th>
                      <th className="py-2 pr-3 text-right">Received</th>
                      <th className="py-2 pr-3 text-right">Cancelled</th>
                      <th className="py-2 pr-3 text-right">Open</th>
                      <th className="py-2 text-right">Unit Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-(--border)">
                    {selectedPo.items.map((line) => (
                      <tr key={line.id}>
                        <td className="py-2 pr-3 font-mono font-semibold">
                          {line.skuCode}
                        </td>
                        <td className="py-2 pr-3 text-right">
                          {line.orderedQty}
                        </td>
                        <td className="py-2 pr-3 text-right text-emerald-400">
                          {line.receivedQty}
                        </td>
                        <td className="py-2 pr-3 text-right text-(--foreground-subtle)">
                          {line.cancelledQty}
                        </td>
                        <td className="py-2 pr-3 text-right font-semibold">
                          {line.openQty}
                        </td>
                        <td className="py-2 text-right">
                          {formatCurrencyAmount(
                            line.unitCost,
                            selectedPo.currencyCode,
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Stage Progression Buttons */}
                {canManage ? (
                  <div className="space-y-3 border-t border-(--border) pt-3">
                    <div className="flex flex-wrap items-end gap-2">
                      {selectedPo.status === "UNCONFIRMED" ? (
                        <>
                          {selectedPo.workflowStage === "DRAFT" ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runAction(
                                  `/purchase-planning/purchase-orders/${selectedPo.id}/mark-raised`,
                                  "POST",
                                  {},
                                  `Marked ${selectedPo.poNumber} as raised.`,
                                )
                              }
                              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 font-medium text-amber-400 hover:bg-amber-500/20 transition-colors duration-150"
                            >
                              Mark Raised
                            </button>
                          ) : null}

                          <div>
                            <label
                              htmlFor="po-confirm-eta"
                              className="block text-[10px] text-(--foreground-subtle)"
                            >
                              Confirmed Delivery ETA
                            </label>
                            <input
                              id="po-confirm-eta"
                              type="date"
                              value={confirmEtaInput}
                              onChange={(e) =>
                                setConfirmEtaInput(e.target.value)
                              }
                              className="mt-0.5 rounded-lg border border-(--border) px-2 py-1 text-xs"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                `/purchase-planning/purchase-orders/${selectedPo.id}/confirm`,
                                "POST",
                                {
                                  ...(confirmEtaInput
                                    ? { expectedDeliveryDate: confirmEtaInput }
                                    : {}),
                                },
                                `Recorded supplier confirmation on ${selectedPo.poNumber}.`,
                              )
                            }
                            className="rounded-lg bg-blue-700 px-3 py-1.5 font-medium text-white hover:bg-blue-800 transition-colors duration-150"
                          >
                            Record Supplier Confirmation
                          </button>
                        </>
                      ) : null}

                      {["CONFIRMED", "PARTIALLY_RECEIVED"].includes(
                        selectedPo.status,
                      ) && selectedPo.workflowStage !== "DISPATCHED" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction(
                              `/purchase-planning/purchase-orders/${selectedPo.id}/dispatch`,
                              "POST",
                              {},
                              `Marked ${selectedPo.poNumber} as dispatched by supplier.`,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-3 py-1.5 font-medium text-white hover:bg-indigo-800 transition-colors duration-150"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          Mark Dispatched
                        </button>
                      ) : null}

                      {!["FULLY_RECEIVED", "CANCELLED"].includes(
                        selectedPo.status,
                      ) ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction(
                              `/purchase-planning/purchase-orders/${selectedPo.id}/cancel`,
                              "POST",
                              {},
                              `Cancelled open balance on ${selectedPo.poNumber}.`,
                            )
                          }
                          className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 font-medium text-rose-400 hover:bg-rose-500/20 transition-colors duration-150"
                        >
                          Cancel PO
                        </button>
                      ) : null}
                    </div>

                    {["CONFIRMED", "PARTIALLY_RECEIVED"].includes(
                      selectedPo.status,
                    ) ? (
                      <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                        <div className="flex items-center gap-1.5 font-semibold text-emerald-400">
                          <PackageCheck className="h-3.5 w-3.5" />
                          Record Partial / Final Goods Receipt (Updates Stock via Receipt Ledger)
                        </div>
                        <div className="grid gap-2 sm:grid-cols-4">
                          <div>
                            <label
                              htmlFor="grn-number"
                              className="block text-[10px] text-(--foreground-muted)"
                            >
                              GRN / Receipt #
                            </label>
                            <input
                              id="grn-number"
                              type="text"
                              value={receiptNumberInput}
                              onChange={(e) =>
                                setReceiptNumberInput(e.target.value)
                              }
                              className="mt-0.5 w-full rounded-lg border border-(--border) bg-(--surface) px-2 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="grn-accepted"
                              className="block text-[10px] text-(--foreground-muted)"
                            >
                              Accepted Good Qty
                            </label>
                            <input
                              id="grn-accepted"
                              type="number"
                              min={0}
                              value={receiptAcceptedInput}
                              onChange={(e) =>
                                setReceiptAcceptedInput(e.target.value)
                              }
                              className="mt-0.5 w-full rounded-lg border border-(--border) bg-(--surface) px-2 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="grn-damaged"
                              className="block text-[10px] text-(--foreground-muted)"
                            >
                              Damaged Qty
                            </label>
                            <input
                              id="grn-damaged"
                              type="number"
                              min={0}
                              value={receiptDamagedInput}
                              onChange={(e) =>
                                setReceiptDamagedInput(e.target.value)
                              }
                              className="mt-0.5 w-full rounded-lg border border-(--border) bg-(--surface) px-2 py-1.5 text-xs"
                            />
                          </div>
                          <div className="flex items-end">
                            <button
                              type="button"
                              disabled={busy || !receiptNumberInput.trim()}
                              onClick={() =>
                                void runAction(
                                  `/purchase-planning/purchase-orders/${selectedPo.id}/receipt`,
                                  "POST",
                                  {
                                    receiptNumber: receiptNumberInput,
                                    acceptedQty: Number(
                                      receiptAcceptedInput || "0",
                                    ),
                                    damagedQty: Number(
                                      receiptDamagedInput || "0",
                                    ),
                                    ...(receiptNotesInput.trim()
                                      ? { notes: receiptNotesInput }
                                      : {}),
                                  },
                                  `Recorded receipt ${receiptNumberInput}.`,
                                )
                              }
                              className="w-full rounded-lg bg-(--accent-primary) px-3 py-1.5 font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
                            >
                              Record Receipt
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={receiptNotesInput}
                          onChange={(e) => setReceiptNotesInput(e.target.value)}
                          placeholder="Optional inspection note..."
                          className="w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1 text-xs"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Receipt History */}
                {selectedPo.receipts.length > 0 ? (
                  <div className="border-t border-(--border) pt-3">
                    <div className="mb-1 font-semibold text-(--foreground)">
                      Recorded Goods Receipts
                    </div>
                    <ul className="space-y-1 text-[11px] text-(--foreground-muted)">
                      {selectedPo.receipts.map((grn) => (
                        <li key={grn.id}>
                          <span className="font-mono font-semibold text-(--foreground)">
                            {grn.receiptNumber}
                          </span>{" "}
                          · Accepted: {grn.acceptedQty} · Damaged:{" "}
                          {grn.damagedQty} ·{" "}
                          {grn.receivedAt.slice(0, 16).replace("T", " ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="rounded-xl border border-(--border) bg-(--surface) p-5 text-xs text-(--foreground-subtle)">
                Select a purchase order to export, confirm, dispatch, or record
                receipts.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
