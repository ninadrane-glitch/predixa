"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CONFIDENCE_STATUSES,
  FORECAST_METHOD_CODES,
  type ConfidenceStatus,
  type DemandForecastItem,
  type ForecastAccuracyItem,
  type ForecastMethodCode,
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
  CheckCircle2,
  ChevronRight,
  Package,
  Play,
  Search,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import {
  AccuracyStatusBadge,
  ForecastConfidenceBadge,
} from "@/components/intelligence/intelligence-badges";
import { ScreenBrief } from "@/components/intelligence/screen-brief";
import {
  WarehouseActionsView,
  type WarehouseActionsResponse,
} from "@/components/intelligence/warehouse-actions-view";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

const columnHelper = createColumnHelper<DemandForecastItem>();

// Plain-English names for the forecast methods, so the dropdown never shows a
// code like "MA_30". The code is kept as the value the API expects.
const METHOD_LABELS: Record<ForecastMethodCode, string> = {
  MA_7: "Average of the last 7 days",
  MA_30: "Average of the last 30 days",
  MA_60: "Average of the last 60 days",
  MA_90: "Average of the last 90 days",
  WEIGHTED_MA: "Weighted average — recent days count more",
  EXP_SMOOTHING: "Smoothed trend — reacts to recent change",
};

export default function ForecastingPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canEdit = role === "OWNER" || role === "ADMIN" || role === "MANAGER";

  const [forecasts, setForecasts] = useState<DemandForecastItem[]>([]);
  const [accuracies, setAccuracies] = useState<ForecastAccuracyItem[]>([]);
  const [actions, setActions] = useState<WarehouseActionsResponse | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [sorting, setSorting] = useState<SortingState>([]);

  const [search, setSearch] = useState("");
  const [level, setLevel] = useState<"" | "SKU" | "WAREHOUSE">("");
  const [warehouseId, setWarehouseId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [confidenceFilter, setConfidenceFilter] = useState<
    "" | ConfidenceStatus
  >("");

  const [selectedMethod, setSelectedMethod] =
    useState<ForecastMethodCode>("MA_30");
  const [w7, setW7] = useState("0.5");
  const [w30, setW30] = useState("0.3");
  const [w60, setW60] = useState("0.2");

  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [tab, setTab] = useState<"action" | "detail" | "accuracy">("action");

  const loadData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: "1", pageSize: "100" });
      if (search.trim()) qs.set("search", search.trim());
      if (level) qs.set("level", level);
      if (warehouseId) qs.set("warehouseId", warehouseId);
      if (categoryId) qs.set("categoryId", categoryId);
      if (confidenceFilter) qs.set("confidenceStatus", confidenceFilter);

      // The action list is computed on the server across every current
      // forecast, not just this page of them, so it cannot miss a low warehouse
      // that happens to fall past the first 100 rows.
      const actionQs = new URLSearchParams();
      if (search.trim()) actionQs.set("search", search.trim());
      if (warehouseId) actionQs.set("warehouseId", warehouseId);

      const [fRes, aRes, whRes, catRes, actRes] = await Promise.all([
        apiRequest<PaginatedResult<DemandForecastItem>>(
          `/forecasting?${qs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<ForecastAccuracyItem>>(
          "/forecasting/accuracy?page=1&pageSize=50",
          { signal },
        ),
        apiRequest<PaginatedResult<WarehouseItem>>(
          "/warehouses?page=1&pageSize=100",
          { signal },
        ),
        apiRequest<ProductCategoryItem[]>("/categories", { signal }),
        apiRequest<WarehouseActionsResponse>(
          `/forecasting/warehouse-actions?${actionQs.toString()}`,
          { signal },
        ),
      ]);

      setForecasts(fRes.items);
      setAccuracies(aRes.items);
      setWarehouses(whRes.items);
      setCategories(catRes);
      setActions(actRes);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        err instanceof ApiError ? err.message : "Failed to load forecasts.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [categoryId, confidenceFilter, level, search, warehouseId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadData, user?.activeOrganization?.organizationId]);

  async function handleRunForecasting() {
    setRunning(true);
    setError(null);
    setSuccess(null);
    try {
      const weightsPayload =
        selectedMethod === "WEIGHTED_MA"
          ? {
              ma7Weight: Number(w7),
              ma30Weight: Number(w30),
              ma60Weight: Number(w60),
            }
          : undefined;
      const res = await apiRequest<{
        method: string;
        forecastsCount: number;
        accuracyCount: number;
      }>("/forecasting/run", {
        method: "POST",
        body: {
          method: selectedMethod,
          ...(weightsPayload ? { weights: weightsPayload } : {}),
        },
      });
      setSuccess(
        `Updated ${String(res.forecastsCount)} forecasts using "${METHOD_LABELS[res.method as ForecastMethodCode] ?? res.method}". Checked against ${String(res.accuracyCount)} past periods to measure accuracy.`,
      );
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to run forecasting engine.",
      );
    } finally {
      setRunning(false);
    }
  }

  // ── Computed data ──────────────────────────────────────────────────
  // The headline numbers come from the same backend rows the Action view
  // shows, so a KPI can never disagree with the list under it.
  const actionItems = useMemo(() => actions?.items ?? [], [actions]);

  const linesRunOutIn15 = actionItems.filter(
    (r) => r.daysLeft !== null && r.daysLeft <= 15,
  ).length;
  const needStockIn3 = actionItems.filter(
    (r) => r.daysLeft === null || r.daysLeft <= 3,
  ).length;
  const totalUnitsToCover = actionItems
    .filter((r) => r.urgency === "CRITICAL")
    .reduce((sum, r) => sum + r.needQty, 0);

  const validAccuracies = accuracies.filter(
    (a) => a.status === "COMPUTED" && a.wape !== null,
  );
  const avgWape =
    validAccuracies.length > 0
      ? Math.round(
          (validAccuracies.reduce((acc, a) => acc + (a.wape ?? 0), 0) /
            validAccuracies.length) *
            100,
        ) / 100
      : null;

  // ── Detail-view columns (original technical table) ─────────────
  const columns = useMemo(
    () => [
      columnHelper.accessor("skuCode", {
        header: "SKU",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div>
              <Link
                href={`/app/forecasting/${row.skuId}`}
                className="font-mono font-semibold text-(--accent-primary) hover:underline"
              >
                {row.skuCode}
              </Link>
              <div className="text-[11px] text-(--foreground-subtle)">
                {row.skuName}
                {row.categoryName ? ` · ${row.categoryName}` : ""}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("warehouseCode", {
        header: "Scope",
        cell: (info) => {
          const row = info.row.original;
          // Show the warehouse the operator knows ("Bhiwandi_MSK"), not the
          // internal code ("PRMRETAIL_MSK_BI"), matching the Stock Matrix.
          // The code stays available on hover for reconciling with a source
          // system.
          return row.warehouseName ?? row.warehouseCode ? (
            <span
              className="text-(--foreground)"
              title={row.warehouseCode ?? undefined}
            >
              {row.warehouseName ?? row.warehouseCode}
            </span>
          ) : (
            <span className="rounded bg-(--surface-subtle) px-1.5 py-0.5 text-[11px] font-medium text-(--foreground-muted)">
              SKU Total
            </span>
          );
        },
      }),
      columnHelper.accessor("methodCode", {
        header: "Method & Window",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div>
              <span className="font-mono font-medium text-(--foreground)">
                {row.methodCode}
              </span>
              <div className="text-[11px] text-(--foreground-subtle)">
                {row.windowStartDate ?? "\u2014"} ..{" "}
                {row.windowEndDate ?? "\u2014"} ({row.historyDaysUsed}d)
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("expectedDailyQty", {
        header: "Daily Forecast",
        cell: (info) => {
          const v = info.getValue();
          return (
            <span className="font-mono font-semibold text-(--foreground)">
              {v === null ? "UNAVAILABLE" : String(v)}
            </span>
          );
        },
      }),
      columnHelper.display({
        id: "horizons",
        header: "7d / 15d / 30d / 60d / 90d",
        cell: (info) => {
          const r = info.row.original;
          const fmt = (n: number | null) =>
            n === null ? "\u2014" : String(Math.round(n * 10) / 10);
          return (
            <span className="font-mono text-[11px] text-(--foreground-muted)">
              {fmt(r.proj7d)} / {fmt(r.proj15d)} / {fmt(r.proj30d)} /{" "}
              {fmt(r.proj60d)} / {fmt(r.proj90d)}
            </span>
          );
        },
      }),
      columnHelper.accessor("currentStock", {
        header: "Current Stock",
        cell: (info) => {
          const v = info.getValue();
          return (
            <span className="font-mono text-xs text-(--foreground)">
              {v === null ? "\u2014" : v.toLocaleString("en-IN")}
            </span>
          );
        },
      }),
      columnHelper.accessor("daysOfStock", {
        header: "Days of Stock",
        cell: (info) => {
          const v = info.getValue();
          if (v === null) return <span className="text-(--foreground-subtle)">—</span>;
          const color =
            v <= 7
              ? "text-red-400 font-semibold"
              : v <= 21
                ? "text-amber-400 font-medium"
                : "text-emerald-400";
          return (
            <span className={`font-mono text-xs ${color}`}>{v}d</span>
          );
        },
      }),
      columnHelper.display({
        id: "demandQuality",
        header: "Gross / Returns / Suppressed",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div className="font-mono text-[11px] text-(--foreground-muted)">
              {r.grossUnitsSold ?? "\u2014"} / {r.returnedUnits ?? "\u2014"} /{" "}
              <span
                className={
                  r.stockoutSuppressedDays > 0
                    ? "font-semibold text-amber-400"
                    : ""
                }
              >
                {r.stockoutSuppressedDays}d
              </span>
            </div>
          );
        },
      }),
      columnHelper.accessor("confidenceStatus", {
        header: "Quality",
        cell: (info) => {
          const r = info.row.original;
          return (
            <div className="space-y-1">
              <ForecastConfidenceBadge status={info.getValue()} />
              {r.warnings.length > 0 ? (
                <p
                  className="max-w-52.5 truncate text-[11px] text-amber-400"
                  title={r.warnings.map((w) => w.message).join(" | ")}
                >
                  {r.warnings[0]?.code}
                </p>
              ) : null}
            </div>
          );
        },
      }),
    ],
    [],
  );

  const table = useReactTable({
    data: forecasts,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Demand Forecast"
        description="How fast each product is selling, how long its stock will last, and what to reorder before it runs out. Every number is worked out from the sales and stock files you uploaded — nothing is guessed."
      />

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

      {/* ── Forecast Method & Run ─────────────────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-(--border) bg-(--surface) p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label
              htmlFor="forecast-method-select"
              className="block text-xs font-medium text-(--foreground-muted)"
            >
              How to estimate demand
            </label>
            <select
              id="forecast-method-select"
              value={selectedMethod}
              onChange={(e) =>
                setSelectedMethod(e.target.value as ForecastMethodCode)
              }
              className="mt-1 rounded-lg border border-(--border) bg-(--surface) px-3 py-2 text-xs text-(--foreground)"
            >
              {FORECAST_METHOD_CODES.map((code) => (
                <option key={code} value={code}>
                  {METHOD_LABELS[code]}
                </option>
              ))}
            </select>
          </div>

          {selectedMethod === "WEIGHTED_MA" ? (
            <div className="flex flex-wrap items-end gap-2">
              {[
                { id: "w-ma7", label: "7d Weight", val: w7, set: setW7 },
                { id: "w-ma30", label: "30d Weight", val: w30, set: setW30 },
                { id: "w-ma60", label: "60d Weight", val: w60, set: setW60 },
              ].map((f) => (
                <div key={f.id}>
                  <label
                    htmlFor={f.id}
                    className="block text-[11px] text-(--foreground-muted)"
                  >
                    {f.label}
                  </label>
                  <input
                    id={f.id}
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={f.val}
                    onChange={(e) => f.set(e.target.value)}
                    className="mt-1 w-20 rounded-lg border border-(--border) px-2 py-1.5 text-xs"
                  />
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {canEdit ? (
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunForecasting()}
            className="inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-50 transition-colors duration-150 disabled:cursor-not-allowed"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? "Updating…" : "Update forecast"}
          </button>
        ) : null}
      </div>

      {/* ── KPI Summary ───────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
          <p className="text-2xl font-bold tabular-nums text-(--foreground)">
            {forecasts.length}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-(--foreground-muted)">
            Forecast lines
          </p>
        </div>
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4">
          <p className="text-2xl font-bold tabular-nums text-red-400">
            {linesRunOutIn15}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-red-400">
            Run out in 15 days
          </p>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
          <p className="text-2xl font-bold tabular-nums text-amber-400">
            {needStockIn3}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-amber-400">
            Need stock in 3 days
          </p>
        </div>
        <div className="rounded-xl border border-(--accent-primary-border) bg-(--accent-primary-soft) p-4">
          <p className="text-2xl font-bold tabular-nums text-(--accent-primary)">
            {totalUnitsToCover.toLocaleString("en-IN")}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-(--accent-primary)">
            Units to cover 30 days
          </p>
        </div>
        <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
          <p className="text-2xl font-bold tabular-nums text-(--foreground)">
            {avgWape === null ? "N/A" : `${String(avgWape)}%`}
          </p>
          <p
            className="mt-1 text-[11px] font-medium uppercase tracking-wider text-(--foreground-muted)"
            title="WAPE: how close past forecasts were to what actually sold, averaged across products. Higher is better."
          >
            Forecast accuracy
          </p>
        </div>
      </div>

      {/* ── Tab Switcher ──────────────────────────────────────────── */}
      <div className="flex items-center gap-2 border-b border-(--border)">
        {(
          [
            {
              key: "action",
              label: `What to do (${String((actions?.totals.critical ?? 0) + (actions?.totals.warning ?? 0))})`,
            },
            { key: "detail", label: `All forecasts (${forecasts.length})` },
            {
              key: "accuracy",
              label: `Accuracy (${accuracies.length})`,
            },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "border-b-2 px-4 py-2.5 text-xs font-medium transition-colors duration-150",
              tab === t.key
                ? "border-(--accent-primary) text-(--accent-primary)"
                : "border-transparent text-(--foreground-subtle) hover:text-(--foreground)",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Filters ───────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-(--foreground-subtle)" />
          <input
            type="search"
            aria-label="Search SKU forecasts"
            placeholder="Search product or SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-lg border border-(--border) bg-(--surface) py-1.5 pl-8 pr-3 text-xs"
          />
        </div>
        <select
          aria-label="Filter forecast scope level"
          value={level}
          onChange={(e) => setLevel(e.target.value as "" | "SKU" | "WAREHOUSE")}
          className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
        >
          <option value="">All Levels</option>
          <option value="SKU">SKU Total Only</option>
          <option value="WAREHOUSE">Warehouse-Level Only</option>
        </select>
        <select
          aria-label="Filter by warehouse"
          value={warehouseId}
          onChange={(e) => setWarehouseId(e.target.value)}
          className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
        >
          <option value="">All Warehouses</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by category"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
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
          aria-label="Filter by quality"
          value={confidenceFilter}
          onChange={(e) =>
            setConfidenceFilter(e.target.value as "" | ConfidenceStatus)
          }
          className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
        >
          <option value="">All Quality</option>
          {CONFIDENCE_STATUSES.map((cs) => (
            <option key={cs} value={cs}>
              {cs}
            </option>
          ))}
        </select>
      </div>

      {/* ══════════════ ACTION VIEW ══════════════ */}
      {tab === "action" && (
        <>
          {/* Optional AI read-out; the page works fully without it. */}
          <ScreenBrief screen="forecast" />
          <WarehouseActionsView data={actions} loading={loading} />
        </>
      )}

      {/* ══════════════ DETAIL VIEW ══════════════ */}
      {tab === "detail" && (
        <div className="rounded-xl border border-(--border) bg-(--surface)">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-(--border) text-xs">
              <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => (
                      <th key={header.id} className="px-3 py-2.5 font-medium">
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 hover:text-(--foreground) transition-colors duration-150"
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                          <ArrowUpDown className="h-3 w-3 opacity-50" />
                        </button>
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-(--border) bg-(--surface)">
                {loading ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-6 text-center text-(--foreground-subtle)"
                    >
                      Loading forecasts...
                    </td>
                  </tr>
                ) : table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-8 text-center text-(--foreground-subtle)"
                    >
                      No forecasts generated yet.
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-(--surface-subtle)/70 transition-colors duration-150"
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-3 py-2.5">
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ══════════════ ACCURACY VIEW ══════════════ */}
      {tab === "accuracy" && (
        <div className="space-y-3 rounded-xl border border-(--border) bg-(--surface) p-5">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold text-(--foreground)">
                How accurate past forecasts were
              </h2>
              <p className="text-xs text-(--foreground-subtle)">
                Each line compares what this method would have predicted against
                what actually sold in a period held back for the test. A lower
                error % is better. Periods with no sales to compare against are
                left out, with the reason shown.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-(--border)">
            <table className="min-w-full divide-y divide-(--border) text-xs">
              <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                <tr>
                  <th className="px-3 py-2 font-medium">SKU</th>
                  <th className="px-3 py-2 font-medium">Period</th>
                  <th className="px-3 py-2 font-medium">Forecasted / Actual</th>
                  <th className="px-3 py-2 font-medium" title="Weighted Absolute Percentage Error — how far the forecast was from actual sales. Lower is better.">
                    Error %
                  </th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border) bg-(--surface)">
                {accuracies.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-6 text-center text-(--foreground-subtle)"
                    >
                      No accuracy checks recorded yet. Run a forecast to measure it.
                    </td>
                  </tr>
                ) : (
                  accuracies.map((acc) => (
                    <tr key={acc.id}>
                      <td className="px-3 py-2 font-mono font-medium text-(--foreground)">
                        {acc.skuCode}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-(--foreground-muted)">
                        {acc.periodStart} .. {acc.periodEnd}
                      </td>
                      <td className="px-3 py-2 font-mono text-(--foreground-muted)">
                        {acc.forecastedQty} / {acc.actualQty}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold text-(--foreground)">
                        {acc.wape === null
                          ? "N/A"
                          : `${String(acc.wape)}%`}
                      </td>
                      <td className="px-3 py-2">
                        <AccuracyStatusBadge status={acc.status} />
                      </td>
                      <td className="px-3 py-2 text-(--foreground-muted)">
                        {acc.explanation ?? "\u2014"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
