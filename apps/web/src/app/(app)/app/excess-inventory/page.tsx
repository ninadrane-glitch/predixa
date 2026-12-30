"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  COST_BASIS_PREFERENCES,
  EXCESS_CLASSIFICATIONS,
  formatCurrencyAmount,
  INVENTORY_AGE_BUCKETS,
  type CostBasisPreference,
  type ExcessClassification,
  type ExcessDashboardSummary,
  type ExcessInventorySnapshotItem,
  type InventoryAgeBucket,
  type PaginatedResult,
  type ProductCategoryItem,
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
  Boxes,
  CheckCircle2,
  HelpCircle,
  PackageX,
  Play,
  Search,
  ShieldCheck,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { StatCard, StatGrid } from "@/components/app/stat-card";
import {
  ExcessAgeingChart,
  ExcessWarehouseChart,
} from "@/components/intelligence/excess-charts";
import { ScreenBrief } from "@/components/intelligence/screen-brief";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

const columnHelper = createColumnHelper<ExcessInventorySnapshotItem>();

const CLASS_BADGES: Record<
  ExcessClassification,
  { label: string; className: string }
> = {
  HEALTHY: {
    label: "Healthy",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  EXCESS: {
    label: "Excess Stock",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  SLOW_MOVING: {
    label: "Slow-Moving",
    className: "border-orange-500/40 bg-orange-500/10 text-orange-400",
  },
  NON_MOVING: {
    label: "Non-Moving (0 Sales)",
    className: "border-rose-500/40 bg-rose-500/10 text-rose-400",
  },
  MISSING_SALES_HISTORY: {
    label: "Missing History",
    className: "border-(--border-strong) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export default function ExcessInventoryPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const currency = user?.activeOrganization?.currencyCode ?? "INR";
  const canManage = role === "OWNER" || role === "ADMIN" || role === "MANAGER";
  const canReview = canManage || role === "ANALYST";

  const [dashboard, setDashboard] = useState<ExcessDashboardSummary | null>(
    null,
  );
  const [items, setItems] = useState<ExcessInventorySnapshotItem[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [sorting, setSorting] = useState<SortingState>([]);

  // Controls
  const [quantityBasis, setQuantityBasis] = useState<"AVAILABLE" | "ON_HAND">(
    "AVAILABLE",
  );
  const [costBasisPreference, setCostBasisPreference] =
    useState<CostBasisPreference>("LATEST_SKU_COST");

  // Filters
  const [search, setSearch] = useState("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [classificationFilter, setClassificationFilter] = useState<
    "" | ExcessClassification
  >("");
  const [ageBucketFilter, setAgeBucketFilter] = useState<
    "" | InventoryAgeBucket
  >("");
  const [decliningOnly, setDecliningOnly] = useState(false);
  const [missingCostOnly, setMissingCostOnly] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const dashQs = new URLSearchParams({
        quantityBasis,
        costBasisPreference,
      });
      const itemQs = new URLSearchParams({ page: "1", pageSize: "100" });
      if (search.trim()) itemQs.set("search", search.trim());
      if (warehouseFilter) itemQs.set("warehouseId", warehouseFilter);
      if (categoryFilter) itemQs.set("categoryId", categoryFilter);
      if (classificationFilter) {
        itemQs.set("classification", classificationFilter);
      }
      if (ageBucketFilter) itemQs.set("ageBucket", ageBucketFilter);
      if (decliningOnly) itemQs.set("decliningOnly", "true");
      if (missingCostOnly) itemQs.set("missingCostOnly", "true");

      const [dashRes, itemRes, whRes, catRes] = await Promise.all([
        apiRequest<ExcessDashboardSummary>(
          `/excess-inventory/dashboard?${dashQs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<ExcessInventorySnapshotItem>>(
          `/excess-inventory/items?${itemQs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<WarehouseItem>>(
          "/warehouses?page=1&pageSize=100",
          { signal },
        ),
        apiRequest<ProductCategoryItem[]>("/categories", { signal }),
      ]);

      setDashboard(dashRes);
      setItems(itemRes.items);
      setWarehouses(whRes.items);
      setCategories(catRes);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load excess inventory intelligence.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [
    ageBucketFilter,
    categoryFilter,
    classificationFilter,
    costBasisPreference,
    decliningOnly,
    missingCostOnly,
    quantityBasis,
    search,
    warehouseFilter,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadAll, user?.activeOrganization?.organizationId]);

  async function handleRunAnalysis() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{
        evaluatedCount: number;
        excessCount: number;
        slowMovingCount: number;
        nonMovingCount: number;
        missingHistoryCount: number;
      }>("/excess-inventory/run", {
        method: "POST",
        body: { costBasisPreference },
      });
      setSuccess(
        `Evaluated ${String(res.evaluatedCount)} positions: ${String(res.excessCount)} excess, ${String(res.slowMovingCount)} slow-moving, ${String(res.nonMovingCount)} non-moving (${String(res.missingHistoryCount)} missing history).`,
      );
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to run excess inventory check.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDecision(
    snapshotId: string,
    actionType: string,
    decision: "REVIEWED" | "ACCEPTED" | "DISMISSED",
  ) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(`/excess-inventory/items/${snapshotId}/action`, {
        method: "POST",
        body: { actionType, decision },
      });
      setSuccess(`Recorded advisory ${decision.toLowerCase()} decision.`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to record decision.",
      );
    } finally {
      setBusy(false);
    }
  }

  const columns = useMemo(
    () => [
      columnHelper.accessor("skuCode", {
        header: "SKU / Warehouse",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div>
              <div className="font-mono font-semibold text-(--foreground)">
                {r.skuCode}
              </div>
              <div className="text-[11px] text-(--foreground-subtle)">
                {r.warehouseCode} · {r.productName ?? r.skuName}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("classification", {
        header: "Classification",
        cell: (info) => {
          const r = info.row.original;
          const badge = CLASS_BADGES[r.classification];
          return (
            <div className="space-y-1">
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
              >
                {badge.label}
              </span>
              {r.isDecliningDemand ? (
                <div className="text-[10px] font-semibold text-rose-400">
                  Declining ({r.demandTrendPct?.toFixed(1)}%)
                </div>
              ) : null}
              {r.hasNoRecentSales ? (
                <div className="text-[10px] text-amber-400">
                  No recent sales ({r.daysSinceLastSale}d)
                </div>
              ) : null}
            </div>
          );
        },
      }),
      columnHelper.accessor("excessUnits", {
        header: "Excess / Qty",
        cell: (info) => {
          const r = info.row.original;
          const qty =
            quantityBasis === "ON_HAND" ? r.onHandQty : r.availableQty;
          return (
            <div>
              <div className="font-bold text-(--foreground)">
                Excess:{" "}
                {r.excessUnits !== null ? r.excessUnits.toFixed(0) : "Unavailable"}
              </div>
              <div className="text-[11px] text-(--foreground-subtle)">
                {quantityBasis === "ON_HAND" ? "On-Hand" : "Avail"}:{" "}
                {qty ?? "—"} · Target:{" "}
                {r.targetStockQty !== null ? r.targetStockQty.toFixed(0) : "—"}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("stockCoverDays", {
        header: "Cover & Age",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div className="text-[11px]">
              <div className="font-medium text-(--foreground)">
                Cover:{" "}
                {r.stockCoverDays !== null
                  ? `${r.stockCoverDays.toFixed(1)}d`
                  : r.isNonMoving
                    ? "0 Sales"
                    : "Unavailable"}
              </div>
              <div className="text-(--foreground-muted)">
                Age: {r.ageBucket}
                {r.inventoryAgeDays !== null
                  ? ` (${String(r.inventoryAgeDays)}d)`
                  : ""}
              </div>
              {r.ageBasis ? (
                <div className="text-[10px] text-(--foreground-subtle)">{r.ageBasis}</div>
              ) : null}
            </div>
          );
        },
      }),
      columnHelper.accessor("unitCost", {
        header: "Verified Cost",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div>
              <div className="font-medium">
                {formatCurrencyAmount(r.unitCost, r.currencyCode)}
              </div>
              <div className="text-[10px] text-(--foreground-subtle)">
                {r.costBasis ?? "No verified cost"}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("excessValueAmount", {
        header: "Excess Value",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div>
              <div className="font-semibold text-rose-400">
                {formatCurrencyAmount(r.excessValueAmount, r.currencyCode)}
              </div>
              <div className="text-[10px] text-(--foreground-subtle)">
                Inv:{" "}
                {formatCurrencyAmount(
                  quantityBasis === "ON_HAND"
                    ? r.onHandInventoryValue
                    : r.availableInventoryValue,
                  r.currencyCode,
                )}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("latestSalesDate", {
        header: "Dates & Warnings",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div className="space-y-1 text-[11px]">
              <div className="text-(--foreground-muted)">
                Inv: {r.latestInventoryAt?.slice(0, 10) ?? "—"} · Sales:{" "}
                {r.latestSalesDate ?? "None"}
              </div>
              {r.warnings.length > 0 ? (
                <div
                  className="inline-flex max-w-47.5 items-center gap-1 truncate rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-400"
                  title={r.warnings.map((w) => w.message).join(" | ")}
                >
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span className="truncate">{r.warnings[0]?.code}</span>
                </div>
              ) : null}
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        header: "Advisory Suggestions",
        cell: (info) => {
          const r = info.row.original;
          if (r.suggestedActions.length === 0) {
            return <span className="text-(--foreground-subtle)">None</span>;
          }
          const primary = r.suggestedActions[0]!;
          return (
            <div className="max-w-65 space-y-1.5">
              <div className="font-semibold text-(--foreground)">{primary.title}</div>
              {/*
                The reason is a full sentence and is often identical across many
                rows. Rendered unclamped in a 260px cell it ran to four or five
                lines, making those rows roughly five times the height of the
                rest and leaving the table impossible to scan. Clamped to two
                lines, with the full text on hover and for assistive tech.
              */}
              <div
                className="line-clamp-2 text-[11px] text-(--foreground-muted)"
                title={primary.reason}
              >
                {primary.reason}
              </div>
              {canReview ? (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleDecision(r.id, primary.actionType, "ACCEPTED")
                    }
                    className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400 hover:bg-emerald-500/20 transition-colors duration-150"
                  >
                    Accept Plan
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleDecision(r.id, primary.actionType, "DISMISSED")
                    }
                    className="rounded border border-(--border) px-2 py-0.5 text-[10px] text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                  >
                    Dismiss
                  </button>
                </div>
              ) : null}
            </div>
          );
        },
      }),
    ],
    [busy, canReview, quantityBasis],
  );

  const table = useReactTable({
    data: items,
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
          title="Excess & Slow-Moving Inventory"
          description="Identify capital tied up in excess stock, slow/non-moving SKUs, declining demand, and inventory ageing strictly from verified costs and history."
        />

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label
              htmlFor="qty-basis-select"
              className="block text-[11px] font-medium text-(--foreground-muted)"
            >
              Quantity Basis
            </label>
            <select
              id="qty-basis-select"
              value={quantityBasis}
              onChange={(e) =>
                setQuantityBasis(e.target.value as "AVAILABLE" | "ON_HAND")
              }
              className="mt-0.5 rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
            >
              <option value="AVAILABLE">Available Stock</option>
              <option value="ON_HAND">On-Hand Stock</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="cost-basis-select"
              className="block text-[11px] font-medium text-(--foreground-muted)"
            >
              Cost Basis
            </label>
            <select
              id="cost-basis-select"
              value={costBasisPreference}
              onChange={(e) =>
                setCostBasisPreference(e.target.value as CostBasisPreference)
              }
              className="mt-0.5 rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
            >
              {COST_BASIS_PREFERENCES.map((cb) => (
                <option key={cb} value={cb}>
                  {cb}
                </option>
              ))}
            </select>
          </div>
          {canManage ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunAnalysis()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-(--accent-primary) px-3.5 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-50 transition-colors duration-150 disabled:cursor-not-allowed"
            >
              <Play className="h-3.5 w-3.5" />
              {busy ? "Analyzing..." : "Run Excess Analysis"}
            </button>
          ) : null}
        </div>
      </div>

      {/* Honesty Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-xs text-blue-400">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
        <span>
          <strong>Data Integrity &amp; Advisory Actions:</strong> Missing sales history stays marked <code>MISSING_SALES_HISTORY</code> and is never classified as non-moving zero demand. Missing unit costs keep excess units visible while marking value <strong>Unavailable</strong>. Actions log audit decisions without modifying prices or POs automatically.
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

      {/* KPI Cards. A tone is a claim about the number, so it follows the
          number: a count of zero, or a value nobody could compute, is not a
          problem and must not be painted as one. A red "Unavailable" told the
          user something was wrong when the truth was that nothing was known. */}
      {dashboard ? (
        <StatGrid label="Excess inventory summary">
          <StatCard
            label="Excess capital"
            tone={
              dashboard.totalExcessValue !== null && dashboard.totalExcessValue > 0
                ? "critical"
                : "neutral"
            }
            icon={Wallet}
            value={formatCurrencyAmount(
              dashboard.totalExcessValue,
              dashboard.currencyCode,
            )}
            caption={`${dashboard.totalExcessUnits.toFixed(0)} units · ${
              dashboard.missingCostPositionsCount > 0
                ? `${String(dashboard.missingCostPositionsCount)} missing cost`
                : "All valued"
            }`}
          />
          <StatCard
            label={`Inventory value (${quantityBasis})`}
            icon={Boxes}
            value={formatCurrencyAmount(
              dashboard.totalSelectedInventoryValue,
              dashboard.currencyCode,
            )}
            caption={`Basis: ${costBasisPreference}`}
          />
          <StatCard
            label="Slow-moving SKUs"
            tone={dashboard.slowMovingSkuCount > 0 ? "warning" : "neutral"}
            icon={TrendingDown}
            value={dashboard.slowMovingSkuCount}
            caption={`Declining demand: ${String(dashboard.decliningDemandCount)}`}
          />
          <StatCard
            label="Non-moving SKUs"
            tone={dashboard.nonMovingSkuCount > 0 ? "critical" : "neutral"}
            icon={PackageX}
            value={dashboard.nonMovingSkuCount}
            caption="Verified 0 sales in active window"
          />
          <StatCard
            label="Missing sales history"
            icon={HelpCircle}
            value={dashboard.missingHistoryCount}
            caption="Excluded from non-moving labels"
          />
        </StatGrid>
      ) : null}

      {dashboard ? <ScreenBrief screen="excess" /> : null}

      {/* Charts & Highest-Value Panel */}
      {dashboard ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
            <h2 className="mb-2 text-sm font-semibold text-(--foreground)">
              Inventory Ageing Buckets
            </h2>
            <ExcessAgeingChart buckets={dashboard.ageingBuckets} />
          </div>
          <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
            <h2 className="mb-2 text-sm font-semibold text-(--foreground)">
              Warehouse Excess Breakdown
            </h2>
            <ExcessWarehouseChart warehouses={dashboard.warehouseBreakdown} />
          </div>
        </div>
      ) : null}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-(--border) bg-(--surface) p-4">
        <div className="relative min-w-50 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-(--foreground-subtle)" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKU or warehouse..."
            className="w-full rounded-lg border border-(--border) py-1.5 pl-8 pr-3 text-xs"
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

        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by classification"
          value={classificationFilter}
          onChange={(e) =>
            setClassificationFilter(e.target.value as "" | ExcessClassification)
          }
          className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
        >
          <option value="">All Classifications</option>
          {EXCESS_CLASSIFICATIONS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by age bucket"
          value={ageBucketFilter}
          onChange={(e) =>
            setAgeBucketFilter(e.target.value as "" | InventoryAgeBucket)
          }
          className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
        >
          <option value="">All Age Buckets</option>
          {INVENTORY_AGE_BUCKETS.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-1.5 text-xs text-(--foreground-muted)">
          <input
            type="checkbox"
            checked={decliningOnly}
            onChange={(e) => setDecliningOnly(e.target.checked)}
          />
          Declining demand
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs text-(--foreground-muted)">
          <input
            type="checkbox"
            checked={missingCostOnly}
            onChange={(e) => setMissingCostOnly(e.target.checked)}
          />
          Missing cost only
        </label>
      </div>

      {/* Main Table */}
      <div className="overflow-x-auto rounded-xl border border-(--border) bg-(--surface)">
        {loading ? (
          <div className="p-6 text-sm text-(--foreground-subtle)">
            Loading excess &amp; slow-moving positions...
          </div>
        ) : items.length === 0 ? (
          <div className="p-6 text-sm text-(--foreground-subtle)">
            No excess snapshots yet. Click <strong>Run Excess Analysis</strong>{" "}
            after importing stock, cost, and sales records.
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
  );
}
