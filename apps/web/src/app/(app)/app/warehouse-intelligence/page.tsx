"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  formatCurrencyAmount,
  type OrganizationMemberSummary,
  type PaginatedResult,
  type ProductCategoryItem,
  type StockTransferRecordItem,
  type WarehouseComparisonItem,
  type WarehouseDashboardCard,
  type WarehouseItem,
  type WarehouseTransferLaneItem,
  type WarehouseTransferRecommendationItem,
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
  ArrowRight,
  ArrowUpDown,
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  Play,
  Route,
  Search,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { StockoutRiskBadge } from "@/components/intelligence/intelligence-badges";
import { ScreenBrief } from "@/components/intelligence/screen-brief";
import {
  StockTransferStatusBadge,
  TransferFeasibilityBadge,
  TransferWorkflowBadge,
} from "@/components/warehouse-intelligence/warehouse-badges";
import { WarehouseDashboardChart } from "@/components/warehouse-intelligence/warehouse-dashboard-chart";
import { ApiError, apiRequest } from "@/lib/api-client";

type ActiveTab = "matrix" | "recommendations" | "transfers" | "lanes";

const matrixColumnHelper = createColumnHelper<WarehouseComparisonItem>();

export default function WarehouseIntelligencePage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const currency = user?.activeOrganization?.currencyCode ?? "INR";
  const canManage = role === "OWNER" || role === "ADMIN" || role === "MANAGER";
  const canReview = canManage || role === "ANALYST";

  const [tab, setTab] = useState<ActiveTab>("matrix");

  // Dashboard & data
  const [warehousesSummary, setWarehousesSummary] = useState<
    WarehouseDashboardCard[]
  >([]);
  const [totalOpportunities, setTotalOpportunities] = useState(0);
  const [comparison, setComparison] = useState<WarehouseComparisonItem[]>([]);
  const [recommendations, setRecommendations] = useState<
    WarehouseTransferRecommendationItem[]
  >([]);
  const [transfers, setTransfers] = useState<StockTransferRecordItem[]>([]);
  const [lanes, setLanes] = useState<WarehouseTransferLaneItem[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [members, setMembers] = useState<OrganizationMemberSummary[]>([]);

  // Filters
  const [search, setSearch] = useState("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [onlyShortages, setOnlyShortages] = useState(false);
  const [onlySurplus, setOnlySurplus] = useState(false);
  const [matrixSorting, setMatrixSorting] = useState<SortingState>([]);

  // Selected recommendation detail & workflow inputs
  const [selectedRecId, setSelectedRecId] = useState<string | null>(null);
  const [editQtyInput, setEditQtyInput] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [assigneeId, setAssigneeId] = useState("");

  // Selected transfer lifecycle inputs
  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(
    null,
  );
  const [dispatchQtyInput, setDispatchQtyInput] = useState("");
  const [dispatchEtaInput, setDispatchEtaInput] = useState("");
  const [receiptQtyInput, setReceiptQtyInput] = useState("");
  const [damagedQtyInput, setDamagedQtyInput] = useState("0");
  const [discrepancyQtyInput, setDiscrepancyQtyInput] = useState("0");
  const [discrepancyReasonInput, setDiscrepancyReasonInput] = useState("");

  // Transfer lane form
  const [laneSourceId, setLaneSourceId] = useState("");
  const [laneDestId, setLaneDestId] = useState("");
  const [laneTransitDays, setLaneTransitDays] = useState("");
  const [laneCostPerUnit, setLaneCostPerUnit] = useState("");
  const [laneFixedCost, setLaneFixedCost] = useState("");
  const [lanePackSize, setLanePackSize] = useState("");
  const [laneMinQty, setLaneMinQty] = useState("");

  // Source transfer restriction form
  const [restWarehouseId, setRestWarehouseId] = useState("");
  const [restSkuId, setRestSkuId] = useState("");
  const [restAllowed, setRestAllowed] = useState(true);
  const [restReserveUnits, setRestReserveUnits] = useState("0");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: "1", pageSize: "100" });
      if (search.trim()) qs.set("search", search.trim());
      if (warehouseFilter) qs.set("warehouseId", warehouseFilter);
      if (categoryFilter) qs.set("categoryId", categoryFilter);
      if (onlyShortages) qs.set("onlyShortages", "true");
      if (onlySurplus) qs.set("onlySurplus", "true");

      const [
        dashRes,
        compRes,
        recRes,
        trRes,
        laneRes,
        whRes,
        catRes,
        memRes,
      ] = await Promise.all([
        apiRequest<{
          warehouses: WarehouseDashboardCard[];
          totalTransferOpportunities: number;
        }>("/warehouse-intelligence/dashboard"),
        apiRequest<PaginatedResult<WarehouseComparisonItem>>(
          `/warehouse-intelligence/comparison?${qs.toString()}`,
        ),
        apiRequest<PaginatedResult<WarehouseTransferRecommendationItem>>(
          "/warehouse-intelligence/recommendations?page=1&pageSize=100",
        ),
        apiRequest<PaginatedResult<StockTransferRecordItem>>(
          "/warehouse-intelligence/transfers?page=1&pageSize=100",
        ),
        apiRequest<WarehouseTransferLaneItem[]>("/warehouse-intelligence/lanes"),
        apiRequest<PaginatedResult<WarehouseItem>>(
          "/warehouses?page=1&pageSize=100",
        ),
        apiRequest<ProductCategoryItem[]>("/categories"),
        apiRequest<OrganizationMemberSummary[]>("/organizations/members"),
      ]);

      setWarehousesSummary(dashRes.warehouses);
      setTotalOpportunities(dashRes.totalTransferOpportunities);
      setComparison(compRes.items);
      setRecommendations(recRes.items);
      setTransfers(trRes.items);
      setLanes(laneRes);
      setWarehouses(whRes.items);
      setCategories(catRes);
      setMembers(memRes);

      setSelectedRecId((prev) => {
        if (prev && recRes.items.some((r) => r.id === prev)) return prev;
        return recRes.items[0]?.id ?? null;
      });
      setSelectedTransferId((prev) => {
        if (prev && trRes.items.some((t) => t.id === prev)) return prev;
        return trRes.items[0]?.id ?? null;
      });
      if (!laneSourceId && whRes.items.length > 0) {
        setLaneSourceId(whRes.items[0]!.id);
        setRestWarehouseId(whRes.items[0]!.id);
      }
      if (!laneDestId && whRes.items.length > 1) {
        setLaneDestId(whRes.items[1]!.id);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load warehouse intelligence data.",
      );
    } finally {
      setLoading(false);
    }
  }, [
    categoryFilter,
    laneDestId,
    laneSourceId,
    onlyShortages,
    onlySurplus,
    search,
    warehouseFilter,
  ]);

  useEffect(() => {
    void loadAll();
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
      setAssigneeId(selectedRec.assignedToUserId ?? "");
    }
  }, [selectedRec]);

  const selectedTransfer = useMemo(
    () =>
      transfers.find((t) => t.id === selectedTransferId) ??
      transfers[0] ??
      null,
    [transfers, selectedTransferId],
  );

  useEffect(() => {
    if (selectedTransfer && selectedTransfer.items[0]) {
      const line = selectedTransfer.items[0];
      setDispatchQtyInput(String(line.requestedQty));
      setDispatchEtaInput(selectedTransfer.expectedArrivalDate ?? "");
      setReceiptQtyInput(
        String(Math.max(0, line.shippedQty - line.receivedQty)),
      );
      setDamagedQtyInput("0");
    }
  }, [selectedTransfer]);

  async function handleRunAnalysis() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{
        generatedCount: number;
        feasibleCount: number;
        lateCount: number;
      }>("/warehouse-intelligence/run", { method: "POST", body: {} });
      setSuccess(
        `Evaluated transfer opportunities: ${String(res.generatedCount)} candidate(s) (${String(res.feasibleCount)} timely, ${String(res.lateCount)} arriving too late for immediate shortage).`,
      );
      await loadAll();
      setTab("recommendations");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to run warehouse transfer engine.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function runWorkflowMutation(
    endpoint: string,
    method: "POST" | "PATCH" | "PUT",
    body: Record<string, unknown>,
    message: string,
  ) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(endpoint, { method, body });
      setSuccess(message);
      setActionNote("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Operation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveLane(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest("/warehouse-intelligence/lanes", {
        method: "PUT",
        body: {
          sourceWarehouseId: laneSourceId,
          destinationWarehouseId: laneDestId,
          ...(laneTransitDays.trim() !== ""
            ? { transitDays: Number(laneTransitDays) }
            : {}),
          ...(laneCostPerUnit.trim() !== ""
            ? { transferCostPerUnit: Number(laneCostPerUnit) }
            : {}),
          ...(laneFixedCost.trim() !== ""
            ? { fixedTransferCost: Number(laneFixedCost) }
            : {}),
          ...(lanePackSize.trim() !== ""
            ? { packSize: Number(lanePackSize) }
            : {}),
          ...(laneMinQty.trim() !== ""
            ? { minTransferQty: Number(laneMinQty) }
            : {}),
        },
      });
      setSuccess("Transfer lane saved.");
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save transfer lane.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRestriction(e: FormEvent) {
    e.preventDefault();
    if (!restSkuId || !restWarehouseId) return;
    await runWorkflowMutation(
      "/warehouse-intelligence/restrictions",
      "PUT",
      {
        skuId: restSkuId,
        warehouseId: restWarehouseId,
        isTransferOutAllowed: restAllowed,
        minTransferReserveUnits: Number(restReserveUnits || "0"),
      },
      "Source warehouse-SKU transfer restriction saved.",
    ).catch(() => undefined);
  }

  const distinctSkus = useMemo(() => {
    const map = new Map<string, { skuId: string; skuCode: string; skuName: string }>();
    for (const c of comparison) {
      if (!map.has(c.skuId)) {
        map.set(c.skuId, { skuId: c.skuId, skuCode: c.skuCode, skuName: c.skuName });
      }
    }
    return Array.from(map.values());
  }, [comparison]);

  const matrixColumns = useMemo(
    () => [
      matrixColumnHelper.accessor("skuCode", {
        header: "SKU",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div>
              <div className="font-mono font-semibold text-(--foreground)">
                {r.skuCode}
              </div>
              <div className="text-[11px] text-(--foreground-subtle)">{r.skuName}</div>
            </div>
          );
        },
      }),
      matrixColumnHelper.accessor("warehouseCode", {
        header: "Warehouse",
        cell: (info) => (
          <span className="font-mono font-medium text-(--foreground)">
            {info.getValue()}
          </span>
        ),
      }),
      matrixColumnHelper.accessor("onHandQty", {
        header: "On-Hand",
        cell: (i) => i.getValue() ?? "—",
      }),
      matrixColumnHelper.accessor("reservedQty", {
        header: "Reserved",
        cell: (i) => i.getValue() ?? "—",
      }),
      matrixColumnHelper.accessor("damagedQty", {
        header: "Damaged",
        cell: (i) => i.getValue() ?? "—",
      }),
      matrixColumnHelper.accessor("availableQty", {
        header: "Available",
        cell: (i) => (
          <span className="font-semibold text-(--foreground)">
            {i.getValue() ?? "—"}
          </span>
        ),
      }),
      matrixColumnHelper.accessor("forecastDailyDemand", {
        header: "Forecast / Day",
        cell: (i) => {
          const v = i.getValue();
          return v !== null ? v.toFixed(2) : "Unavailable";
        },
      }),
      matrixColumnHelper.accessor("stockCoverDays", {
        header: "Stock Cover",
        cell: (i) => {
          const v = i.getValue();
          return v !== null ? `${v.toFixed(1)}d` : "—";
        },
      }),
      matrixColumnHelper.accessor("safetyStockQty", {
        header: "Safety Stock",
        cell: (i) => {
          const v = i.getValue();
          return v !== null ? v.toFixed(1) : "—";
        },
      }),
      matrixColumnHelper.accessor("eligibleInboundQty", {
        header: "Eligible Inbound",
        cell: (i) => i.getValue(),
      }),
      matrixColumnHelper.accessor("projectedShortageQty", {
        header: "Projected Shortage",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div className="space-y-0.5">
              <div
                className={
                  r.projectedShortageQty && r.projectedShortageQty > 0
                    ? "font-semibold text-rose-400"
                    : "text-(--foreground-muted)"
                }
              >
                {r.projectedShortageQty !== null
                  ? r.projectedShortageQty
                  : "Unavailable"}
              </div>
              {r.riskLabel ? <StockoutRiskBadge label={r.riskLabel} /> : null}
            </div>
          );
        },
      }),
      matrixColumnHelper.accessor("transferableSurplusQty", {
        header: "Safe Surplus",
        cell: (info) => {
          const v = info.getValue();
          return v > 0 ? (
            <span className="font-semibold text-emerald-400">+{v}</span>
          ) : (
            <span className="text-(--foreground-subtle)">0</span>
          );
        },
      }),
    ],
    [],
  );

  const matrixTable = useReactTable({
    data: comparison,
    columns: matrixColumns,
    state: { sorting: matrixSorting },
    onSortingChange: setMatrixSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Warehouse Intelligence"
          description="Cross-warehouse stock comparison, safety-stock-protected surplus rebalancing, transit-time feasibility checks, and advisory transfer lifecycle tracking."
        />
        {canManage ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRunAnalysis()}
            className="inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-50 transition-colors duration-150 disabled:cursor-not-allowed"
          >
            <Play className="h-3.5 w-3.5" />
            {busy ? "Evaluating..." : "Analyze Transfer Opportunities"}
          </button>
        ) : null}
      </div>

      {/* Advisory Safety Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-xs text-blue-400">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
        <span>
          <strong>Advisory Decision Support Only:</strong> Transfer surplus enforces source safety stock, committed outbound transfers, and reserve rules. Transfer drafts, dispatch markers, and receipts are internal workflow records and never execute automatic physical transfers.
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

      {/* Warehouse KPI Dashboard Cards + Chart */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            {warehousesSummary.map((w) => (
              <div
                key={w.warehouseId}
                className="rounded-xl border border-(--border) bg-(--surface) p-4"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-mono text-sm font-bold text-(--foreground)">
                      {w.warehouseCode}
                    </div>
                    <div className="text-xs text-(--foreground-subtle)">
                      {w.warehouseName}
                      {w.city ? ` · ${w.city}` : ""}
                    </div>
                  </div>
                  <span className="rounded-full bg-(--surface-subtle) px-2 py-0.5 text-[11px] font-medium text-(--foreground-muted)">
                    {w.skuCount} SKUs
                  </span>
                </div>

                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-[11px] text-(--foreground-subtle)">Inv. Value</dt>
                    <dd className="font-semibold text-(--foreground)">
                      {formatCurrencyAmount(w.inventoryValueAmount, currency)}
                    </dd>
                    {w.missingCostSkuCount > 0 ? (
                      <dd className="text-[10px] text-amber-400">
                        {w.missingCostSkuCount} missing cost
                      </dd>
                    ) : null}
                  </div>
                  <div>
                    <dt className="text-[11px] text-(--foreground-subtle)">Available</dt>
                    <dd className="font-semibold text-(--foreground)">
                      {w.availableUnits}
                    </dd>
                    <dd className="text-[10px] text-(--foreground-subtle)">
                      +{w.inTransitUnits} in transit
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-(--foreground-subtle)">Daily Demand</dt>
                    <dd className="font-semibold text-(--foreground)">
                      {w.totalDailyDemand !== null
                        ? `${w.totalDailyDemand.toFixed(1)}/d`
                        : "Unavailable"}
                    </dd>
                    <dd className="text-[10px] text-(--foreground-subtle)">
                      Cover:{" "}
                      {w.stockCoverDays !== null
                        ? `${w.stockCoverDays.toFixed(1)}d`
                        : "—"}
                    </dd>
                  </div>
                </dl>

                <div className="mt-3 flex flex-wrap gap-2 border-t border-(--border) pt-2.5 text-[11px]">
                  <span className="rounded bg-rose-500/10 px-2 py-0.5 font-medium text-rose-400">
                    Critical: {w.criticalSkuCount}
                  </span>
                  <span className="rounded bg-amber-500/10 px-2 py-0.5 font-medium text-amber-400">
                    Excess: {w.excessSkuCount}
                  </span>
                  <span className="rounded bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-400">
                    In/Out Opps: {w.inboundTransferOpportunityCount}/
                    {w.outboundSurplusOpportunityCount}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-(--foreground)">
              Warehouse Position Mix
            </h2>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
              {totalOpportunities} Opportunities
            </span>
          </div>
          <WarehouseDashboardChart warehouses={warehousesSummary} />
        </div>
      </div>

      <ScreenBrief screen="warehouse" />

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-(--border) pb-2">
        <button
          type="button"
          onClick={() => setTab("matrix")}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
            tab === "matrix"
              ? "bg-(--accent-primary) text-white"
              : "bg-(--surface) text-(--foreground-muted) hover:bg-(--surface-subtle)"
          }`}
        >
          Warehouse Comparison ({comparison.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("recommendations")}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
            tab === "recommendations"
              ? "bg-(--accent-primary) text-white"
              : "bg-(--surface) text-(--foreground-muted) hover:bg-(--surface-subtle)"
          }`}
        >
          Transfer Recommendations ({recommendations.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("transfers")}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
            tab === "transfers"
              ? "bg-(--accent-primary) text-white"
              : "bg-(--surface) text-(--foreground-muted) hover:bg-(--surface-subtle)"
          }`}
        >
          Transfer Drafts &amp; Tracking ({transfers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("lanes")}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
            tab === "lanes"
              ? "bg-(--accent-primary) text-white"
              : "bg-(--surface) text-(--foreground-muted) hover:bg-(--surface-subtle)"
          }`}
        >
          Transfer Lanes &amp; Restrictions ({lanes.length})
        </button>
      </div>

      {/* TAB 1: SKU × Warehouse Comparison Matrix */}
      {tab === "matrix" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-(--border) bg-(--surface) p-4">
            <div className="relative min-w-50 flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-(--foreground-subtle)" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search SKU code, name, or warehouse..."
                className="w-full rounded-lg border border-(--border) py-1.5 pl-8 pr-3 text-xs text-(--foreground)"
              />
            </div>

            <select
              aria-label="Filter matrix warehouse"
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
            >
              <option value="">All Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter matrix category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-(--foreground-muted)">
              <input
                type="checkbox"
                checked={onlyShortages}
                onChange={(e) => setOnlyShortages(e.target.checked)}
              />
              Shortages only
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-(--foreground-muted)">
              <input
                type="checkbox"
                checked={onlySurplus}
                onChange={(e) => setOnlySurplus(e.target.checked)}
              />
              Safe surplus only
            </label>
          </div>

          <div className="overflow-x-auto rounded-xl border border-(--border) bg-(--surface)">
            {loading ? (
              <div className="p-6 text-sm text-(--foreground-subtle)">
                Loading SKU-warehouse comparison matrix...
              </div>
            ) : comparison.length === 0 ? (
              <div className="p-6 text-sm text-(--foreground-subtle)">
                No warehouse comparison rows match the current filter.
              </div>
            ) : (
              <table className="min-w-full text-left text-xs">
                <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                  {matrixTable.getHeaderGroups().map((hg) => (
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
                  {matrixTable.getRowModel().rows.map((row) => (
                    <tr key={row.id} className="hover:bg-(--surface-subtle) transition-colors duration-150">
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
        </div>
      ) : null}

      {/* TAB 2: Transfer Recommendations & Detail */}
      {tab === "recommendations" ? (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="space-y-3 lg:col-span-2">
            {recommendations.length === 0 ? (
              <div className="rounded-xl border border-(--border) bg-(--surface) p-5 text-xs text-(--foreground-subtle)">
                No inter-warehouse transfer recommendations yet. Click{" "}
                <strong>Analyze Transfer Opportunities</strong> after ensuring
                stock and demand data exist.
              </div>
            ) : (
              recommendations.map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => setSelectedRecId(rec.id)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    rec.id === selectedRec?.id
                      ? "border-(--accent-primary) bg-(--accent-primary-soft) ring-1 ring-(--accent-primary)"
                      : "border-(--border) bg-(--surface) hover:border-(--border-strong)"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-(--foreground)">
                      {rec.skuCode}
                    </span>
                    <TransferWorkflowBadge status={rec.workflowStatus} />
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-(--foreground)">
                    <span>{rec.sourceWarehouseCode}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-(--foreground-subtle)" />
                    <span>{rec.destinationWarehouseCode}</span>
                    <span className="ml-auto font-bold text-emerald-400">
                      {rec.effectiveQty} units
                    </span>
                  </div>
                  <div className="mt-2">
                    <TransferFeasibilityBadge status={rec.feasibilityStatus} />
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="lg:col-span-3">
            {selectedRec ? (
              <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-(--border) pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-(--foreground)">
                        {selectedRec.skuCode} — {selectedRec.skuName}
                      </h3>
                      <TransferWorkflowBadge status={selectedRec.workflowStatus} />
                    </div>
                    <p className="mt-0.5 text-(--foreground-muted)">
                      {selectedRec.sourceWarehouseCode} (
                      {selectedRec.sourceWarehouseName}) →{" "}
                      {selectedRec.destinationWarehouseCode} (
                      {selectedRec.destinationWarehouseName})
                    </p>
                  </div>
                  <TransferFeasibilityBadge
                    status={selectedRec.feasibilityStatus}
                  />
                </div>

                {!selectedRec.isFeasibleForImmediateShortage ? (
                  <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-rose-400">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <strong>Infeasible for Immediate Shortage:</strong>{" "}
                      {selectedRec.feasibilityExplanation}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-400">
                    {selectedRec.feasibilityExplanation}
                  </div>
                )}

                {/* Safety Stock Before/After + Destination Need */}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-(--border) p-3">
                    <div className="text-[11px] text-(--foreground-subtle)">
                      Source Safety Guard ({selectedRec.sourceWarehouseCode})
                    </div>
                    <div className="mt-1 font-semibold text-(--foreground)">
                      Avail: {selectedRec.sourceAvailableBefore} →{" "}
                      {selectedRec.sourceAvailableAfter}
                    </div>
                    <div className="text-[11px] text-(--foreground-muted)">
                      Safety Stock Before/After:{" "}
                      {selectedRec.sourceSafetyStockBefore.toFixed(1)} /{" "}
                      {selectedRec.sourceSafetyStockAfter.toFixed(1)} (Max Safe:{" "}
                      {selectedRec.maxSafeTransferQty})
                    </div>
                  </div>

                  <div className="rounded-lg border border-(--border) p-3">
                    <div className="text-[11px] text-(--foreground-subtle)">
                      Destination Need ({selectedRec.destinationWarehouseCode})
                    </div>
                    <div className="mt-1 font-semibold text-(--foreground)">
                      Deficit: {selectedRec.destinationShortageQty} units
                    </div>
                    <div className="text-[11px] text-(--foreground-muted)">
                      Target: {selectedRec.destinationTargetStockQty.toFixed(1)}{" "}
                      · Stockout:{" "}
                      {selectedRec.destinationStockoutDate ?? "None in horizon"}
                    </div>
                  </div>

                  <div className="rounded-lg border border-(--border) p-3">
                    <div className="text-[11px] text-(--foreground-subtle)">
                      Transit &amp; Known Cost
                    </div>
                    <div className="mt-1 font-semibold text-(--foreground)">
                      Transit:{" "}
                      {selectedRec.transitDays !== null
                        ? `${String(selectedRec.transitDays)}d (ETA ${selectedRec.expectedArrivalDate})`
                        : "Unconfigured"}
                    </div>
                    <div className="text-[11px] text-(--foreground-muted)">
                      Est. Cost:{" "}
                      {formatCurrencyAmount(
                        selectedRec.estimatedTransferCost,
                        currency,
                      )}
                    </div>
                  </div>
                </div>

                {/* Supplier Comparison */}
                {selectedRec.supplierComparison ? (
                  <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
                    <div className="font-semibold text-(--foreground)">
                      Transfer vs Supplier Replenishment (
                      {selectedRec.supplierComparison.supplierName ?? "Primary"}
                      )
                    </div>
                    <p className="mt-1 text-(--foreground-muted)">
                      {selectedRec.supplierComparison.comparisonNote}
                    </p>
                    <div className="mt-1 text-[11px] text-(--foreground-subtle)">
                      Supplier LT:{" "}
                      {selectedRec.supplierComparison.supplierLeadTimeDays !==
                      null
                        ? `${String(selectedRec.supplierComparison.supplierLeadTimeDays)}d`
                        : "Missing"}{" "}
                      · Purchase Est.:{" "}
                      {formatCurrencyAmount(
                        selectedRec.supplierComparison
                          .supplierPurchaseCostEstimate,
                        currency,
                      )}
                    </div>
                  </div>
                ) : null}

                {/* Warnings */}
                {selectedRec.warnings.length > 0 ? (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-400">
                    <div className="font-semibold">Warnings</div>
                    <ul className="mt-1 list-disc pl-4">
                      {selectedRec.warnings.map((w, idx) => (
                        <li key={`${w.code}-${String(idx)}`}>
                          <span className="font-mono font-semibold">
                            {w.code}
                          </span>
                          : {w.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {/* Workflow Actions */}
                <div className="space-y-3 border-t border-(--border) pt-3">
                  <div className="flex flex-wrap items-end gap-2">
                    {canManage ? (
                      <>
                        <div>
                          <label
                            htmlFor="edit-rec-qty"
                            className="block text-[11px] font-medium text-(--foreground-muted)"
                          >
                            Edit Qty (Max {selectedRec.maxSafeTransferQty})
                          </label>
                          <input
                            id="edit-rec-qty"
                            type="number"
                            min={1}
                            max={selectedRec.maxSafeTransferQty}
                            value={editQtyInput}
                            onChange={(e) => setEditQtyInput(e.target.value)}
                            className="mt-0.5 w-24 rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runWorkflowMutation(
                              `/warehouse-intelligence/recommendations/${selectedRec.id}/edit`,
                              "PATCH",
                              {
                                editedQty: Number(editQtyInput),
                                ...(actionNote.trim()
                                  ? { note: actionNote }
                                  : {}),
                              },
                              "Updated recommended transfer quantity.",
                            )
                          }
                          className="rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
                        >
                          Save Qty
                        </button>

                        <div>
                          <label
                            htmlFor="assign-rec-select"
                            className="block text-[11px] font-medium text-(--foreground-muted)"
                          >
                            Assign Operator
                          </label>
                          <select
                            id="assign-rec-select"
                            value={assigneeId}
                            onChange={(e) => setAssigneeId(e.target.value)}
                            className="mt-0.5 rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                          >
                            <option value="">Unassigned</option>
                            {members.map((m) => (
                              <option key={m.userId} value={m.userId}>
                                {m.fullName} ({m.role})
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          disabled={busy || !assigneeId}
                          onClick={() =>
                            void runWorkflowMutation(
                              `/warehouse-intelligence/recommendations/${selectedRec.id}/assign`,
                              "POST",
                              { assigneeUserId: assigneeId },
                              "Assigned recommendation owner.",
                            )
                          }
                          className="rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 font-medium text-(--foreground) hover:bg-(--surface-subtle) disabled:opacity-50 transition-colors duration-150"
                        >
                          Assign
                        </button>
                      </>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="workflow-note-input"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Review / Rejection Note
                    </label>
                    <input
                      id="workflow-note-input"
                      type="text"
                      value={actionNote}
                      onChange={(e) => setActionNote(e.target.value)}
                      placeholder="Optional approval note or mandatory rejection reason..."
                      className="mt-0.5 w-full rounded-lg border border-(--border) px-3 py-1.5 text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {canReview ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runWorkflowMutation(
                            `/warehouse-intelligence/recommendations/${selectedRec.id}/review`,
                            "POST",
                            { note: actionNote || undefined },
                            "Marked recommendation in review.",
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
                            void runWorkflowMutation(
                              `/warehouse-intelligence/recommendations/${selectedRec.id}/approve`,
                              "POST",
                              { note: actionNote || undefined },
                              "Recommendation approved.",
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
                            void runWorkflowMutation(
                              `/warehouse-intelligence/recommendations/${selectedRec.id}/reject`,
                              "POST",
                              { note: actionNote },
                              "Recommendation rejected.",
                            )
                          }
                          className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 font-medium text-rose-400 hover:bg-rose-500/20 disabled:opacity-50 transition-colors duration-150"
                        >
                          Reject
                        </button>
                        {!selectedRec.stockTransferId &&
                        selectedRec.workflowStatus !== "REJECTED" ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runWorkflowMutation(
                                `/warehouse-intelligence/recommendations/${selectedRec.id}/create-draft`,
                                "POST",
                                { notes: actionNote || undefined },
                                "Advisory transfer draft created.",
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 font-medium text-white hover:bg-zinc-800 transition-colors duration-150"
                          >
                            <FilePlus2 className="h-3.5 w-3.5" />
                            Create Transfer Draft
                          </button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </div>

                {/* Calculation Evidence */}
                <details className="rounded-lg border border-(--border) bg-(--surface-subtle) p-3">
                  <summary className="cursor-pointer font-semibold text-(--foreground)">
                    Calculation Evidence &amp; Action History
                  </summary>
                  <div className="mt-2 space-y-2 text-[11px] text-(--foreground-muted)">
                    <div>
                      <strong>Rule:</strong>{" "}
                      <code>{selectedRec.provenance.formulaOrRule}</code>
                    </div>
                    <div>
                      <strong>Inputs:</strong>{" "}
                      <pre className="mt-1 overflow-x-auto rounded bg-(--surface) p-2 text-[10px]">
                        {JSON.stringify(selectedRec.provenance.inputs, null, 2)}
                      </pre>
                    </div>
                    <div>
                      <strong>Audit Actions:</strong>
                      <ul className="mt-1 space-y-1">
                        {selectedRec.actions.map((a) => (
                          <li key={a.id}>
                            <span className="font-semibold">{a.status}</span> ·{" "}
                            {a.actorName ?? "System"} ·{" "}
                            {a.actedAt.slice(0, 16).replace("T", " ")} —{" "}
                            {a.note ?? ""}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </details>
              </div>
            ) : (
              <div className="rounded-xl border border-(--border) bg-(--surface) p-5 text-xs text-(--foreground-subtle)">
                Select a transfer recommendation to inspect evidence and run workflow actions.
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* TAB 3: Advisory Transfer Drafts & Lifecycle Tracking */}
      {tab === "transfers" ? (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="space-y-3 lg:col-span-2">
            {transfers.length === 0 ? (
              <div className="rounded-xl border border-(--border) bg-(--surface) p-5 text-xs text-(--foreground-subtle)">
                No transfer drafts created yet. Approve a transfer recommendation
                and click <strong>Create Transfer Draft</strong>.
              </div>
            ) : (
              transfers.map((tr) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => setSelectedTransferId(tr.id)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    tr.id === selectedTransfer?.id
                      ? "border-(--accent-primary) bg-(--accent-primary-soft) ring-1 ring-(--accent-primary)"
                      : "border-(--border) bg-(--surface) hover:border-(--border-strong)"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-(--foreground)">
                      {tr.transferNumber}
                    </span>
                    <StockTransferStatusBadge status={tr.status} />
                  </div>
                  <div className="mt-1 text-xs text-(--foreground-muted)">
                    {tr.sourceWarehouseCode} → {tr.destinationWarehouseCode} ·{" "}
                    {tr.items[0]?.skuCode ?? "SKU"} (
                    {tr.items[0]?.requestedQty ?? 0} req)
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="lg:col-span-3">
            {selectedTransfer ? (
              <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border) pb-3">
                  <div>
                    <h3 className="font-mono text-sm font-bold text-(--foreground)">
                      {selectedTransfer.transferNumber}
                    </h3>
                    <p className="text-(--foreground-subtle)">
                      {selectedTransfer.advisoryNotice}
                    </p>
                  </div>
                  <StockTransferStatusBadge status={selectedTransfer.status} />
                </div>

                {selectedTransfer.items.map((line) => (
                  <div
                    key={line.id}
                    className="grid grid-cols-5 gap-2 rounded-lg border border-(--border) bg-(--surface-subtle) p-3 text-center"
                  >
                    <div>
                      <div className="text-[10px] text-(--foreground-subtle)">SKU</div>
                      <div className="font-mono font-semibold">{line.skuCode}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-(--foreground-subtle)">Requested</div>
                      <div className="font-semibold">{line.requestedQty}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-(--foreground-subtle)">Dispatched</div>
                      <div className="font-semibold">{line.shippedQty}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-(--foreground-subtle)">Received</div>
                      <div className="font-semibold">{line.receivedQty}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-(--foreground-subtle)">
                        Dmg / Variance
                      </div>
                      <div className="font-semibold text-rose-400">
                        {line.damagedQty} / {line.discrepancyQty}
                      </div>
                    </div>
                  </div>
                ))}

                {canManage &&
                ["DRAFT", "RECOMMENDED", "APPROVED"].includes(
                  selectedTransfer.status,
                ) ? (
                  <div className="space-y-2 rounded-lg border border-(--border) p-3">
                    <div className="flex items-center gap-1.5 font-semibold text-(--foreground)">
                      <Truck className="h-3.5 w-3.5 text-indigo-400" />
                      Mark Dispatched (Manual Confirmation)
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label
                          htmlFor="dispatch-qty"
                          className="block text-[11px] text-(--foreground-muted)"
                        >
                          Dispatched Qty
                        </label>
                        <input
                          id="dispatch-qty"
                          type="number"
                          min={1}
                          value={dispatchQtyInput}
                          onChange={(e) => setDispatchQtyInput(e.target.value)}
                          className="mt-0.5 w-24 rounded-lg border border-(--border) px-2 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="dispatch-eta"
                          className="block text-[11px] text-(--foreground-muted)"
                        >
                          Expected Arrival Date
                        </label>
                        <input
                          id="dispatch-eta"
                          type="date"
                          value={dispatchEtaInput}
                          onChange={(e) => setDispatchEtaInput(e.target.value)}
                          className="mt-0.5 rounded-lg border border-(--border) px-2 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runWorkflowMutation(
                            `/warehouse-intelligence/transfers/${selectedTransfer.id}/dispatch`,
                            "POST",
                            {
                              shippedQty: Number(dispatchQtyInput),
                              ...(dispatchEtaInput
                                ? { expectedArrivalDate: dispatchEtaInput }
                                : {}),
                            },
                            `Marked ${selectedTransfer.transferNumber} as dispatched.`,
                          )
                        }
                        className="rounded-lg bg-indigo-700 px-3 py-1.5 font-medium text-white hover:bg-indigo-800 transition-colors duration-150"
                      >
                        Mark Dispatched
                      </button>
                    </div>
                  </div>
                ) : null}

                {canManage &&
                ["IN_TRANSIT", "PARTIALLY_RECEIVED"].includes(
                  selectedTransfer.status,
                ) ? (
                  <div className="space-y-2 rounded-lg border border-(--border) p-3">
                    <div className="font-semibold text-(--foreground)">
                      Record Destination Receipt
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label
                          htmlFor="receipt-qty"
                          className="block text-[11px] text-(--foreground-muted)"
                        >
                          Good Units Received
                        </label>
                        <input
                          id="receipt-qty"
                          type="number"
                          min={0}
                          value={receiptQtyInput}
                          onChange={(e) => setReceiptQtyInput(e.target.value)}
                          className="mt-0.5 w-24 rounded-lg border border-(--border) px-2 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="damaged-qty"
                          className="block text-[11px] text-(--foreground-muted)"
                        >
                          Damaged Units
                        </label>
                        <input
                          id="damaged-qty"
                          type="number"
                          min={0}
                          value={damagedQtyInput}
                          onChange={(e) => setDamagedQtyInput(e.target.value)}
                          className="mt-0.5 w-24 rounded-lg border border-(--border) px-2 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runWorkflowMutation(
                            `/warehouse-intelligence/transfers/${selectedTransfer.id}/receipt`,
                            "POST",
                            {
                              receivedQty: Number(receiptQtyInput || "0"),
                              damagedQty: Number(damagedQtyInput || "0"),
                            },
                            `Recorded receipt on ${selectedTransfer.transferNumber}.`,
                          )
                        }
                        className="rounded-lg bg-(--accent-primary) px-3 py-1.5 font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
                      >
                        Record Receipt
                      </button>
                    </div>
                  </div>
                ) : null}

                {canReview &&
                [
                  "IN_TRANSIT",
                  "PARTIALLY_RECEIVED",
                  "RECEIVED",
                  "DISCREPANCY",
                ].includes(selectedTransfer.status) ? (
                  <div className="space-y-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3">
                    <div className="font-semibold text-rose-400">
                      Record Shortage / Discrepancy
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label
                          htmlFor="discrepancy-qty"
                          className="block text-[11px] text-(--foreground-muted)"
                        >
                          Shortage / Variance Qty
                        </label>
                        <input
                          id="discrepancy-qty"
                          type="number"
                          min={0}
                          value={discrepancyQtyInput}
                          onChange={(e) =>
                            setDiscrepancyQtyInput(e.target.value)
                          }
                          className="mt-0.5 w-24 rounded-lg border border-(--border) bg-(--surface) px-2 py-1.5 text-xs"
                        />
                      </div>
                      <div className="min-w-50 flex-1">
                        <label
                          htmlFor="discrepancy-reason"
                          className="block text-[11px] text-(--foreground-muted)"
                        >
                          Reason
                        </label>
                        <input
                          id="discrepancy-reason"
                          type="text"
                          placeholder="e.g. Carrier short-shipped 5 cartons"
                          value={discrepancyReasonInput}
                          onChange={(e) =>
                            setDiscrepancyReasonInput(e.target.value)
                          }
                          className="mt-0.5 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy || discrepancyReasonInput.trim().length < 2}
                        onClick={() =>
                          void runWorkflowMutation(
                            `/warehouse-intelligence/transfers/${selectedTransfer.id}/discrepancy`,
                            "POST",
                            {
                              discrepancyQty: Number(discrepancyQtyInput || "0"),
                              discrepancyReason: discrepancyReasonInput,
                            },
                            `Discrepancy logged on ${selectedTransfer.transferNumber}.`,
                          )
                        }
                        className="rounded-lg bg-rose-700 px-3 py-1.5 font-medium text-white hover:bg-rose-800 disabled:opacity-50 transition-colors duration-150"
                      >
                        Record Discrepancy
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="rounded-xl border border-(--border) bg-(--surface) p-5 text-xs text-(--foreground-subtle)">
                Select a transfer draft to update dispatch, receipt, or discrepancy status.
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* TAB 4: Transfer Lanes & Restrictions */}
      {tab === "lanes" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5 text-xs">
            <div className="flex items-center gap-2">
              <Route className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-(--foreground)">
                Configure Transfer Lanes (Transit Days &amp; Known Freight Cost)
              </h3>
            </div>
            <p className="text-(--foreground-subtle)">
              Transit days determine whether a transfer arrives prior to a destination&apos;s expected stockout date. Missing transit times or costs are left blank rather than invented.
            </p>
            {canManage ? (
              <form
                onSubmit={(e) => void handleSaveLane(e)}
                className="grid gap-3 sm:grid-cols-2"
              >
                <div>
                  <label
                    htmlFor="lane-src"
                    className="block text-[11px] font-medium text-(--foreground-muted)"
                  >
                    Source Warehouse
                  </label>
                  <select
                    id="lane-src"
                    value={laneSourceId}
                    onChange={(e) => setLaneSourceId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="lane-dst"
                    className="block text-[11px] font-medium text-(--foreground-muted)"
                  >
                    Destination Warehouse
                  </label>
                  <select
                    id="lane-dst"
                    value={laneDestId}
                    onChange={(e) => setLaneDestId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="lane-transit"
                    className="block text-[11px] font-medium text-(--foreground-muted)"
                  >
                    Transit Time (days)
                  </label>
                  <input
                    id="lane-transit"
                    type="number"
                    min={0}
                    max={365}
                    value={laneTransitDays}
                    onChange={(e) => setLaneTransitDays(e.target.value)}
                    placeholder="e.g. 3"
                    className="mt-1 w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="lane-unit-cost"
                    className="block text-[11px] font-medium text-(--foreground-muted)"
                  >
                    Cost per Unit ({currency})
                  </label>
                  <input
                    id="lane-unit-cost"
                    type="number"
                    step="0.01"
                    min={0}
                    value={laneCostPerUnit}
                    onChange={(e) => setLaneCostPerUnit(e.target.value)}
                    placeholder="Optional"
                    className="mt-1 w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="lane-fixed-cost"
                    className="block text-[11px] font-medium text-(--foreground-muted)"
                  >
                    Fixed Shipment Cost ({currency})
                  </label>
                  <input
                    id="lane-fixed-cost"
                    type="number"
                    step="0.01"
                    min={0}
                    value={laneFixedCost}
                    onChange={(e) => setLaneFixedCost(e.target.value)}
                    placeholder="Optional"
                    className="mt-1 w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="lane-pack"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Pack Size
                    </label>
                    <input
                      id="lane-pack"
                      type="number"
                      min={1}
                      value={lanePackSize}
                      onChange={(e) => setLanePackSize(e.target.value)}
                      placeholder="1"
                      className="mt-1 w-full rounded-lg border border-(--border) px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="lane-min"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Min Qty
                    </label>
                    <input
                      id="lane-min"
                      type="number"
                      min={1}
                      value={laneMinQty}
                      onChange={(e) => setLaneMinQty(e.target.value)}
                      placeholder="1"
                      className="mt-1 w-full rounded-lg border border-(--border) px-2 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-(--accent-primary) px-4 py-2 font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
                  >
                    Save Transfer Lane
                  </button>
                </div>
              </form>
            ) : null}

            <div className="border-t border-(--border) pt-3">
              <h4 className="mb-2 font-semibold text-(--foreground)">
                Active Lanes
              </h4>
              {lanes.length === 0 ? (
                <p className="text-(--foreground-subtle)">No transfer lanes configured.</p>
              ) : (
                <ul className="space-y-2">
                  {lanes.map((l) => (
                    <li
                      key={l.id}
                      className="flex items-center justify-between rounded-lg border border-(--border) px-3 py-2"
                    >
                      <div>
                        <span className="font-mono font-semibold">
                          {l.sourceWarehouseCode} → {l.destinationWarehouseCode}
                        </span>{" "}
                        · Transit:{" "}
                        {l.transitDays !== null
                          ? `${String(l.transitDays)}d`
                          : "Unknown"}{" "}
                        · Cost/unit:{" "}
                        {l.transferCostPerUnit !== null
                          ? String(l.transferCostPerUnit)
                          : "—"}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-(--border) bg-(--surface) p-5 text-xs">
            <h3 className="text-sm font-semibold text-(--foreground)">
              Source SKU Transfer Restrictions
            </h3>
            <p className="text-(--foreground-subtle)">
              Restrict transfer-out or add a hard unit reserve buffer on top of calculated safety stock per source warehouse and SKU.
            </p>
            {canManage ? (
              <form
                onSubmit={(e) => void handleSaveRestriction(e)}
                className="space-y-3"
              >
                <div>
                  <label
                    htmlFor="rest-wh"
                    className="block text-[11px] font-medium text-(--foreground-muted)"
                  >
                    Source Warehouse
                  </label>
                  <select
                    id="rest-wh"
                    value={restWarehouseId}
                    onChange={(e) => setRestWarehouseId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="rest-sku"
                    className="block text-[11px] font-medium text-(--foreground-muted)"
                  >
                    SKU
                  </label>
                  <select
                    id="rest-sku"
                    value={restSkuId}
                    onChange={(e) => setRestSkuId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Select SKU...</option>
                    {distinctSkus.map((s) => (
                      <option key={s.skuId} value={s.skuId}>
                        {s.skuCode} — {s.skuName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="rest-reserve"
                    className="block text-[11px] font-medium text-(--foreground-muted)"
                  >
                    Extra Minimum Reserve Units
                  </label>
                  <input
                    id="rest-reserve"
                    type="number"
                    min={0}
                    value={restReserveUnits}
                    onChange={(e) => setRestReserveUnits(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-(--foreground)">
                  <input
                    type="checkbox"
                    checked={restAllowed}
                    onChange={(e) => setRestAllowed(e.target.checked)}
                  />
                  Allow transfer-out from this warehouse
                </label>
                <button
                  type="submit"
                  disabled={busy || !restSkuId}
                  className="rounded-lg bg-zinc-900 px-4 py-2 font-medium text-white hover:bg-zinc-800 disabled:opacity-50 transition-colors duration-150"
                >
                  Save Restriction
                </button>
              </form>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
