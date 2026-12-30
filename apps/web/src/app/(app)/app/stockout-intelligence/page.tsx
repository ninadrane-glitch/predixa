"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  STOCKOUT_RISK_LABELS,
  type OrganizationSettingsDetail,
  type PaginatedResult,
  type ProductCategoryItem,
  type StockoutRiskItem,
  type StockoutRiskLabel,
  type StockoutRiskListResult,
  type StockoutRiskSummary,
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
  Package,
  Play,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  TrendingDown,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { StockoutRiskBadge } from "@/components/intelligence/intelligence-badges";
import { ScreenBrief } from "@/components/intelligence/screen-brief";
import { StockoutProjectionChart } from "@/components/intelligence/stock-projection-chart";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

/* ────────────────────────────────────────────────────────────────────
 * Action row — derived from raw stockout risk data
 * ──────────────────────────────────────────────────────────────────── */
interface ActionRow {
  item: StockoutRiskItem;
  urgency: "critical" | "high" | "medium" | "healthy" | "unavailable";
  daysLeft: number | null;
  stockoutDate: string | null;
  action: string;
  orderQty: number;
}

function computeActionRows(items: StockoutRiskItem[]): ActionRow[] {
  return items.map((item) => {
    const daily = item.forecastDailyDemand;
    const stock = item.availableQty;
    const daysLeft = item.daysUntilStockout;
    const label = item.riskLabel;

    let urgency: ActionRow["urgency"];
    let action = "";
    let orderQty = 0;
    let stockoutDate: string | null = item.timePhasedStockoutDate;

    if (label === "UNAVAILABLE") {
      urgency = "unavailable";
      action = stock === null ? "No stock data" : "Insufficient forecast data";
    } else if (label === "CRITICAL") {
      urgency = "critical";
      if (stock !== null && stock <= 0) {
        orderQty = daily !== null ? Math.ceil(daily * 30) : 0;
        action = orderQty > 0 ? `Out of stock — order ${orderQty} now` : "Out of stock — reorder immediately";
      } else if (item.firstShortageBeforeInbound) {
        orderQty = daily !== null && stock !== null ? Math.max(0, Math.ceil(daily * 30) - stock) : 0;
        action = orderQty > 0 ? `Shortage before delivery — order ${orderQty}` : "Shortage before delivery — expedite";
      } else {
        orderQty = daily !== null && stock !== null ? Math.max(0, Math.ceil(daily * 30) - stock) : 0;
        action = orderQty > 0 ? `Runs out before replenishment — order ${orderQty}` : "Runs out soon — place order";
      }
    } else if (label === "HIGH") {
      urgency = "high";
      orderQty = daily !== null && stock !== null ? Math.max(0, Math.ceil(daily * 30) - stock) : 0;
      action = orderQty > 0 ? `Below reorder point — order ${orderQty}` : "Below reorder point — review";
    } else if (label === "MEDIUM") {
      urgency = "medium";
      orderQty = daily !== null && stock !== null ? Math.max(0, Math.ceil(daily * 30) - stock) : 0;
      action = orderQty > 0 ? `Plan reorder of ${orderQty} units` : "Monitor — approaching threshold";
    } else {
      urgency = "healthy";
      action = "Healthy — no action needed";
      stockoutDate = null;
    }

    return { item, urgency, daysLeft, stockoutDate, action, orderQty };
  });
}

function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

const columnHelper = createColumnHelper<StockoutRiskItem>();

export default function StockoutIntelligencePage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canRun = role === "OWNER" || role === "ADMIN" || role === "MANAGER";

  const [items, setItems] = useState<StockoutRiskItem[]>([]);
  // Full-dataset band totals from the server, so the KPI tiles are exact even
  // when the table only holds the first page of rows.
  const [summary, setSummary] = useState<StockoutRiskSummary | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [sorting, setSorting] = useState<SortingState>([]);

  const [search, setSearch] = useState("");
  const [riskFilter, setRiskFilter] = useState<"" | StockoutRiskLabel>("");
  const [warehouseId, setWarehouseId] = useState("");
  const [categoryId, setCategoryId] = useState("");

  const [horizonDays, setHorizonDays] = useState("30");
  const [highRiskBufferPct, setHighRiskBufferPct] = useState("20");

  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [tab, setTab] = useState<"action" | "detail" | "rules">("action");

  const loadSettingsDefaults = useCallback(async () => {
    try {
      const org = await apiRequest<OrganizationSettingsDetail>(
        "/organizations/current",
      );
      if (org.stockoutHorizonDays !== undefined) {
        setHorizonDays(String(org.stockoutHorizonDays));
      }
      if (org.stockoutHighRiskBufferPct !== undefined) {
        setHighRiskBufferPct(String(org.stockoutHighRiskBufferPct));
      }
    } catch {
      // Non-fatal
    }
  }, []);

  // `signal` comes from the effect below: the search box and three filters
  // are dependencies, so an older reply could otherwise land last and leave
  // the table showing rows the controls above it no longer ask for.
  const loadData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      // pageSize is capped at 100 server-side (shared ListQueryDto). The KPI
      // tiles read the full-dataset server summary, so they stay exact even
      // when the table itself holds only the first page. Risk bands sort first
      // (CRITICAL → HIGH → MEDIUM → …), so every item that needs action lands
      // on this page.
      const qs = new URLSearchParams({ page: "1", pageSize: "100" });
      if (search.trim()) qs.set("search", search.trim());
      if (riskFilter) qs.set("riskLabel", riskFilter);
      if (warehouseId) qs.set("warehouseId", warehouseId);
      if (categoryId) qs.set("categoryId", categoryId);

      const [riskRes, whRes, catRes] = await Promise.all([
        apiRequest<StockoutRiskListResult>(
          `/stockout-intelligence?${qs.toString()}`,
          { signal },
        ),
        apiRequest<PaginatedResult<WarehouseItem>>(
          "/warehouses?page=1&pageSize=100",
          { signal },
        ),
        apiRequest<ProductCategoryItem[]>("/categories", { signal }),
      ]);

      setItems(riskRes.items);
      setSummary(riskRes.summary);
      setWarehouses(whRes.items);
      setCategories(catRes);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load stockout intelligence.",
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [categoryId, riskFilter, search, warehouseId]);

  useEffect(() => {
    void loadSettingsDefaults();
  }, [loadSettingsDefaults, user?.activeOrganization?.organizationId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadData, user?.activeOrganization?.organizationId]);

  async function handleRunStockoutCheck() {
    setRunning(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{
        method: string;
        horizonDays: number;
        highRiskBufferPct: number;
        stockoutCount: number;
      }>("/forecasting/run", {
        method: "POST",
        body: {
          planningHorizonDays: Number(horizonDays),
          highRiskBufferPct: Number(highRiskBufferPct),
        },
      });
      setSuccess(
        `Evaluated ${String(res.stockoutCount)} SKU-warehouse positions across a ${String(res.horizonDays)}-day horizon (${String(res.highRiskBufferPct)}% ROP buffer) using ${res.method}.`,
      );
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to run stockout prediction engine.",
      );
    } finally {
      setRunning(false);
    }
  }

  // ── Computed data ──────────────────────────────────────────────────
  const counts = useMemo(() => {
    const map: Record<StockoutRiskLabel, number> = {
      CRITICAL: 0,
      HIGH: 0,
      MEDIUM: 0,
      HEALTHY: 0,
      UNAVAILABLE: 0,
    };
    for (const row of items) {
      map[row.riskLabel] = (map[row.riskLabel] ?? 0) + 1;
    }
    return map;
  }, [items]);

  const actionRows = useMemo(() => computeActionRows(items), [items]);

  const criticalRows = actionRows.filter((r) => r.urgency === "critical");
  const highRows = actionRows.filter((r) => r.urgency === "high");
  const mediumRows = actionRows.filter((r) => r.urgency === "medium");
  const healthyRows = actionRows.filter((r) => r.urgency === "healthy");
  const unavailableRows = actionRows.filter((r) => r.urgency === "unavailable");

  // KPI tiles read the server summary (whole dataset). While it loads, fall
  // back to the loaded page so the tiles are never blank.
  const bandPositions = (label: StockoutRiskLabel | "ALL"): number => {
    if (summary) {
      return label === "ALL"
        ? summary.totalPositions
        : summary.byLabel[label].positions;
    }
    return label === "ALL"
      ? items.length
      : counts[label];
  };
  // Big number on each tile = distinct PRODUCTS, so it matches the dashboard.
  // (Falls back to the page's position count only while the summary loads.)
  const bandProducts = (label: StockoutRiskLabel | "ALL"): number => {
    if (summary) {
      return label === "ALL"
        ? summary.totalProducts
        : summary.byLabel[label].products;
    }
    return label === "ALL" ? items.length : counts[label];
  };
  // Positions = product-in-a-warehouse rows = the number of reorders to place.
  const attentionPositions = summary
    ? summary.byLabel.CRITICAL.positions + summary.byLabel.HIGH.positions
    : criticalRows.length + highRows.length;
  const attentionProducts = summary ? summary.atRiskProducts : 0;
  // Distinct products within a loaded set of action rows (a product can sit in
  // several warehouses, so rows alone overcount products).
  const distinctProducts = (rows: ActionRow[]): number =>
    new Set(rows.map((r) => r.item.skuId)).size;
  const productsPhrase = (rows: ActionRow[]): string => {
    const dp = distinctProducts(rows);
    return `${dp} ${dp === 1 ? "product" : "products"}`;
  };
  // Products first, then the reorder count when a product spans warehouses, so
  // the header never says a bigger "products" number than the tile or dashboard.
  const sectionCount = (rows: ActionRow[]): string =>
    rows.length > distinctProducts(rows)
      ? `${productsPhrase(rows)} · ${rows.length} reorders`
      : productsPhrase(rows);

  const totalOrderQty = [...criticalRows, ...highRows, ...mediumRows].reduce(
    (sum, r) => sum + r.orderQty,
    0,
  );
  const shortageBeforeDelivery = items.filter(
    (r) => r.firstShortageBeforeInbound,
  ).length;

  // ── Detail-view columns ───────────────────────────────────────────
  const columns = useMemo(
    () => [
      columnHelper.accessor("skuCode", {
        header: "SKU",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div>
              <Link
                href={`/app/stockout-intelligence/${row.skuId}`}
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
        header: "Warehouse",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div>
              <div className="font-mono font-medium text-(--foreground)">
                {row.warehouseCode}
              </div>
              <div className="text-[11px] text-(--foreground-subtle)">
                {row.warehouseName}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("riskLabel", {
        header: "Risk Label",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="space-y-1">
              <StockoutRiskBadge label={info.getValue()} />
              {row.firstShortageBeforeInbound ? (
                <div className="text-[10px] font-medium text-rose-400">
                  Shortage before replenishment
                </div>
              ) : null}
            </div>
          );
        },
      }),
      columnHelper.accessor("availableQty", {
        header: "Available & Inbound",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="text-xs">
              <div className="font-medium text-(--foreground)">
                Avail: {row.availableQty ?? "—"}
              </div>
              <div className="text-[11px] text-(--foreground-subtle)">
                Eligible In: {row.eligibleInboundQty}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("forecastDailyDemand", {
        header: "Daily Demand",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="text-xs">
              <div className="font-medium text-(--foreground)">
                {row.forecastDailyDemand !== null
                  ? `${row.forecastDailyDemand.toFixed(2)} / day`
                  : "Unavailable"}
              </div>
              <div className="text-[11px] text-(--foreground-subtle)">
                {row.forecastMethod}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("daysUntilStockout", {
        header: "Cover / Stockout",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="space-y-0.5 text-xs">
              <div>
                <span className="text-(--foreground-subtle)">Cover: </span>
                <span className="font-medium text-(--foreground)">
                  {row.simpleStockCoverDays !== null
                    ? `${row.simpleStockCoverDays.toFixed(1)}d`
                    : "—"}
                </span>
              </div>
              <div>
                <span className="text-(--foreground-subtle)">Stockout: </span>
                <span
                  className={`font-semibold ${
                    row.timePhasedStockoutDate
                      ? "text-rose-400"
                      : "text-emerald-400"
                  }`}
                >
                  {row.timePhasedStockoutDate
                    ? `${row.timePhasedStockoutDate} (${String(row.daysUntilStockout ?? 0)}d)`
                    : `Clear (${String(row.planningHorizonDays)}d)`}
                </span>
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("reorderPointQty", {
        header: "Lead Time & ROP",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="text-xs">
              <div>
                LT:{" "}
                <span className="font-medium text-(--foreground)">
                  {row.supplierLeadTimeDays !== null
                    ? `${String(row.supplierLeadTimeDays)}d`
                    : "Missing"}
                </span>
              </div>
              <div className="text-[11px] text-(--foreground-subtle)">
                ROP:{" "}
                {row.reorderPointQty !== null
                  ? row.reorderPointQty.toFixed(1)
                  : "—"}
              </div>
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        header: "Action",
        cell: (info) => {
          const row = info.row.original;
          return (
            <Link
              href={`/app/stockout-intelligence/${row.skuId}`}
              className="rounded bg-(--accent-primary) px-2.5 py-1 text-[11px] font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
            >
              Simulate
            </Link>
          );
        },
      }),
    ],
    [],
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
          title="Stockout Intelligence"
          description="Understand which products need attention and when to reorder, based on current stock, demand forecasts, and supplier lead times."
        />
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/app/forecasting"
            className="rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
          >
            Demand Forecasting
          </Link>
          <Link
            href="/app/settings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Settings
          </Link>
        </div>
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

      {/* ── Run Controls ─────────────────────────────────────────── */}
      {canRun ? (
        <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-(--border) bg-(--surface) p-5">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="stockout-horizon-input"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Planning Horizon
              </label>
              <div className="mt-1 flex items-center gap-1">
                <input
                  id="stockout-horizon-input"
                  type="number"
                  min={7}
                  max={180}
                  value={horizonDays}
                  onChange={(e) => setHorizonDays(e.target.value)}
                  className="w-20 rounded-lg border border-(--border) px-2.5 py-2 text-xs text-(--foreground)"
                />
                <span className="text-xs text-(--foreground-subtle)">days</span>
              </div>
            </div>
            <div>
              <label
                htmlFor="stockout-buffer-input"
                className="block text-xs font-medium text-(--foreground-muted)"
              >
                Safety Buffer
              </label>
              <div className="mt-1 flex items-center gap-1">
                <input
                  id="stockout-buffer-input"
                  type="number"
                  min={0}
                  max={100}
                  value={highRiskBufferPct}
                  onChange={(e) => setHighRiskBufferPct(e.target.value)}
                  className="w-20 rounded-lg border border-(--border) px-2.5 py-2 text-xs text-(--foreground)"
                />
                <span className="text-xs text-(--foreground-subtle)">%</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunStockoutCheck()}
            className="inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-4 py-2 text-xs font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-50 transition-colors duration-150 disabled:cursor-not-allowed"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? "Analyzing..." : "Run Stockout Analysis"}
          </button>
        </div>
      ) : null}

      {/* ── KPI Summary ──────────────────────────────────────────────
          The big number on every tile is the count of PRODUCTS, so it reads
          the same as the dashboard (no "2 here, 7 there" confusion). The small
          line underneath says, in plain words, how many reorders that means —
          because one product low in several warehouses needs an order in each.
          Numbers come from the server summary (whole dataset), not the page. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
          <p className="text-2xl font-bold tabular-nums text-(--foreground)">
            {bandProducts("ALL")}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-(--foreground-muted)">
            Products tracked
          </p>
          <p className="mt-0.5 text-[11px] text-(--foreground-subtle)">
            in {bandPositions("ALL")} warehouse spots
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            setRiskFilter((cur) => (cur === "CRITICAL" ? "" : "CRITICAL"))
          }
          className={cn(
            "rounded-xl border p-4 text-left transition-colors duration-150",
            riskFilter === "CRITICAL"
              ? "border-red-400 ring-1 ring-red-400"
              : "border-red-500/30",
            "bg-red-500/10",
          )}
        >
          <p className="text-2xl font-bold tabular-nums text-red-400">
            {bandProducts("CRITICAL")}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-red-400">
            Critical Risk
          </p>
          <p className="mt-0.5 text-[11px] text-red-400/80">
            {bandPositions("CRITICAL")} to reorder now
          </p>
        </button>
        <button
          type="button"
          onClick={() =>
            setRiskFilter((cur) => (cur === "HIGH" ? "" : "HIGH"))
          }
          className={cn(
            "rounded-xl border p-4 text-left transition-colors duration-150",
            riskFilter === "HIGH"
              ? "border-orange-400 ring-1 ring-orange-400"
              : "border-orange-500/30",
            "bg-orange-500/10",
          )}
        >
          <p className="text-2xl font-bold tabular-nums text-orange-400">
            {bandProducts("HIGH")}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-orange-400">
            High Risk
          </p>
          <p className="mt-0.5 text-[11px] text-orange-400/80">
            {bandPositions("HIGH")} to reorder soon
          </p>
        </button>
        <button
          type="button"
          onClick={() =>
            setRiskFilter((cur) => (cur === "MEDIUM" ? "" : "MEDIUM"))
          }
          className={cn(
            "rounded-xl border p-4 text-left transition-colors duration-150",
            riskFilter === "MEDIUM"
              ? "border-amber-400 ring-1 ring-amber-400"
              : "border-amber-500/30",
            "bg-amber-500/10",
          )}
        >
          <p className="text-2xl font-bold tabular-nums text-amber-400">
            {bandProducts("MEDIUM")}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-amber-400">
            Medium Risk
          </p>
          <p className="mt-0.5 text-[11px] text-amber-400/80">
            {bandPositions("MEDIUM")} to plan for
          </p>
        </button>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <p className="text-2xl font-bold tabular-nums text-emerald-400">
            {bandProducts("HEALTHY")}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-emerald-400">
            Healthy
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-400/80">
            well stocked
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            setRiskFilter((cur) =>
              cur === "UNAVAILABLE" ? "" : "UNAVAILABLE",
            )
          }
          className={cn(
            "rounded-xl border p-4 text-left transition-colors duration-150",
            riskFilter === "UNAVAILABLE"
              ? "border-(--foreground-muted) ring-1 ring-(--foreground-muted)"
              : "border-(--border)",
            "bg-(--surface-subtle)",
          )}
        >
          <p className="text-2xl font-bold tabular-nums text-(--foreground-muted)">
            {bandProducts("UNAVAILABLE")}
          </p>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-(--foreground-muted)">
            Not enough data
          </p>
          <p className="mt-0.5 text-[11px] text-(--foreground-subtle)">
            need more sales history
          </p>
        </button>
      </div>

      {/* Plain-English note so the two kinds of number never confuse anyone. */}
      <p className="-mt-1 text-xs text-(--foreground-subtle)">
        Every big number counts <strong>products</strong>. A product can be low
        in more than one warehouse, so the small grey line counts the separate{" "}
        <strong>reorders</strong> you would place — which is why those figures
        can be larger.
      </p>

      {/* Optional AI read-out; the page works fully without it. */}
      <ScreenBrief screen="stockout" />

      {/* ── Action bar: quick stats ──────────────────────────────── */}
      {(attentionPositions > 0 ||
        shortageBeforeDelivery > 0 ||
        totalOrderQty > 0) && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-5 py-3">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          {attentionProducts > 0 && (
            <span className="text-xs font-medium text-amber-400">
              <strong className="text-amber-400">{attentionProducts}</strong>{" "}
              product{attentionProducts === 1 ? "" : "s"} need attention
              {` — ${attentionPositions} reorder${attentionPositions === 1 ? "" : "s"} to place`}
            </span>
          )}
          {shortageBeforeDelivery > 0 && (
            <span className="text-xs text-amber-400">
              <strong className="text-amber-400">{shortageBeforeDelivery}</strong> will run out before delivery arrives
            </span>
          )}
          {totalOrderQty > 0 && (
            <span className="text-xs text-amber-400">
              <strong className="text-amber-400">{totalOrderQty.toLocaleString("en-IN")}</strong> units to order for 30-day cover
            </span>
          )}
        </div>
      )}

      {/* ── Tab Switcher ─────────────────────────────────────────── */}
      <div className="flex items-center gap-2 border-b border-(--border)">
        {(
          [
            {
              key: "action",
              label: `What to do (${criticalRows.length + highRows.length + mediumRows.length})`,
            },
            {
              key: "detail",
              label:
                summary && summary.totalPositions > items.length
                  ? `All positions (${items.length} of ${summary.totalPositions})`
                  : `All positions (${items.length})`,
            },
            { key: "rules", label: "Risk Rules" },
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

      {/* ── Filters ──────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-55 flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-(--foreground-subtle)" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product or SKU..."
            aria-label="Search stockout risks"
            className="w-full rounded-lg border border-(--border) bg-(--surface) py-1.5 pl-8 pr-3 text-xs"
          />
        </div>

        <select
          aria-label="Filter by risk label"
          value={riskFilter}
          onChange={(e) =>
            setRiskFilter(e.target.value as "" | StockoutRiskLabel)
          }
          className="rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs"
        >
          <option value="">All Risk Levels</option>
          {STOCKOUT_RISK_LABELS.map((lbl) => (
            <option key={lbl} value={lbl}>
              {lbl}
            </option>
          ))}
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
              {w.code} — {w.name}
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
      </div>

      {/* ══════════════ ACTION VIEW ══════════════ */}
      {tab === "action" && (
        <div className="space-y-6">
          {loading ? (
            <div className="rounded-xl border border-(--border) bg-(--surface) p-8 text-center text-sm text-(--foreground-subtle)">
              Loading stockout analysis...
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-(--border-strong) bg-(--surface-subtle) p-10 text-center">
              <Package className="mx-auto h-10 w-10 text-(--foreground-subtle)" />
              <p className="mt-3 text-sm font-medium text-(--foreground-muted)">
                No stockout positions calculated yet
              </p>
              <p className="mt-1 text-xs text-(--foreground-subtle)">
                Import inventory snapshots and sales history, then click &ldquo;Run Stockout Analysis&rdquo; above.
              </p>
            </div>
          ) : (
            <>
              {criticalRows.length > 0 && (
                <UrgencySection
                  title={`Reorder immediately — ${sectionCount(criticalRows)} at critical risk`}
                  rows={criticalRows}
                  accentBorder="border-red-500/30"
                  accentBg="bg-red-500/10"
                  titleColor="text-red-400"
                  badgeBg="bg-red-500/20"
                  badgeText="text-red-400"
                />
              )}
              {highRows.length > 0 && (
                <UrgencySection
                  title={`Order soon — ${sectionCount(highRows)} below reorder point`}
                  rows={highRows}
                  accentBorder="border-orange-500/30"
                  accentBg="bg-orange-500/10"
                  titleColor="text-orange-400"
                  badgeBg="bg-orange-500/20"
                  badgeText="text-orange-400"
                />
              )}
              {mediumRows.length > 0 && (
                <UrgencySection
                  title={`Plan ahead — ${sectionCount(mediumRows)} approaching threshold`}
                  rows={mediumRows}
                  accentBorder="border-amber-500/30"
                  accentBg="bg-amber-500/10"
                  titleColor="text-amber-400"
                  badgeBg="bg-amber-500/20"
                  badgeText="text-amber-400"
                />
              )}
              {healthyRows.length > 0 && (
                <UrgencySection
                  title={`Healthy stock — ${productsPhrase(healthyRows)} well covered`}
                  rows={healthyRows}
                  accentBorder="border-emerald-500/30"
                  accentBg="bg-emerald-500/10"
                  titleColor="text-emerald-400"
                  badgeBg="bg-emerald-500/20"
                  badgeText="text-emerald-400"
                />
              )}
              {unavailableRows.length > 0 && (
                <UrgencySection
                  title={`Insufficient data — ${productsPhrase(unavailableRows)} need${distinctProducts(unavailableRows) === 1 ? "s" : ""} more information`}
                  rows={unavailableRows}
                  accentBorder="border-(--border)"
                  accentBg="bg-(--surface-subtle)"
                  titleColor="text-(--foreground-muted)"
                  badgeBg="bg-(--surface-subtle)"
                  badgeText="text-(--foreground-muted)"
                />
              )}
            </>
          )}
        </div>
      )}

      {/* ══════════════ DETAIL VIEW ══════════════ */}
      {tab === "detail" && (
        <div className="rounded-xl border border-(--border) bg-(--surface)">
          <div className="overflow-x-auto">
            {loading ? (
              <div className="p-6 text-sm text-(--foreground-subtle)">
                Loading SKU-warehouse stockout projections...
              </div>
            ) : items.length === 0 ? (
              <div className="p-6 text-sm text-(--foreground-subtle)">
                No stockout positions calculated yet.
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
                            {header.column.getCanSort() ? (
                              <ArrowUpDown className="h-3 w-3 text-(--foreground-subtle)" />
                            ) : null}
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
                      className="hover:bg-(--surface-subtle) transition-colors duration-150"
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
        </div>
      )}

      {/* ══════════════ RISK RULES ══════════════ */}
      {tab === "rules" && (
        <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-(--foreground)">
              How Risk Levels Are Determined
            </h2>
            <p className="mt-1 text-xs text-(--foreground-subtle)">
              Each product is classified using deterministic rules — no hidden heuristics. The system evaluates current stock, incoming deliveries, demand forecasts, and supplier lead times.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4">
              <div className="mb-2 flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-full bg-red-500" />
                <h3 className="text-sm font-semibold text-red-400">Critical</h3>
              </div>
              <p className="text-xs leading-relaxed text-(--foreground-muted)">
                Stock will hit zero before any delivery can arrive, or the product is already out of stock. Immediate action required.
              </p>
            </div>
            <div className="rounded-lg border border-orange-500/30 bg-orange-500/10 p-4">
              <div className="mb-2 flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                <h3 className="text-sm font-semibold text-orange-400">High</h3>
              </div>
              <p className="text-xs leading-relaxed text-(--foreground-muted)">
                Current stock is below the reorder point (including the {highRiskBufferPct}% safety buffer). An order should be placed soon.
              </p>
            </div>
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
              <div className="mb-2 flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                <h3 className="text-sm font-semibold text-amber-400">Medium</h3>
              </div>
              <p className="text-xs leading-relaxed text-(--foreground-muted)">
                A stockout or reorder point breach is projected within the {horizonDays}-day planning window. Plan your next order.
              </p>
            </div>
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4">
              <div className="mb-2 flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <h3 className="text-sm font-semibold text-emerald-400">Healthy</h3>
              </div>
              <p className="text-xs leading-relaxed text-(--foreground-muted)">
                Stock plus confirmed inbound orders will sustain the safety buffer across the entire planning horizon. No action needed.
              </p>
            </div>
            <div className="rounded-lg border border-(--border) bg-(--surface-subtle) p-4">
              <div className="mb-2 flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-full bg-zinc-400" />
                <h3 className="text-sm font-semibold text-(--foreground)">Unavailable</h3>
              </div>
              <p className="text-xs leading-relaxed text-(--foreground-muted)">
                Missing stock data, no demand forecast, or unresolved multi-warehouse demand prevents risk assessment. Import more data to resolve.
              </p>
            </div>
            <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-4">
              <div className="mb-2 flex items-center gap-2">
                <TrendingDown className="h-4 w-4 text-blue-400" />
                <h3 className="text-sm font-semibold text-blue-400">How It Works</h3>
              </div>
              <p className="text-xs leading-relaxed text-(--foreground-muted)">
                Stock is projected day-by-day, subtracting forecasted demand and adding confirmed deliveries. The reorder point is calculated as (daily demand × lead time) × (1 + buffer%).
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────
 * Urgency section — groups rows by risk level with action guidance
 * ──────────────────────────────────────────────────────────────────── */
function UrgencySection({
  title,
  rows,
  accentBorder,
  accentBg,
  titleColor,
  badgeBg,
  badgeText,
}: {
  title: string;
  rows: ActionRow[];
  accentBorder: string;
  accentBg: string;
  titleColor: string;
  badgeBg: string;
  badgeText: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-5",
        accentBorder,
        accentBg,
      )}
    >
      <h3 className={cn("mb-4 text-sm font-bold", titleColor)}>{title}</h3>
      <div className="overflow-x-auto">
        <table className="min-w-full text-xs">
          <thead>
            <tr className="border-b border-(--border) text-[11px] font-semibold uppercase tracking-wider text-(--foreground-subtle)">
              {/* Product and Action carry the sentences, so they get a floor.
                  Without one the auto layout handed Action 46px and stacked
                  "Plan reorder of 5 units" down four lines — the column the
                  whole table exists to deliver, squeezed hardest. The wrapper
                  scrolls, so the room costs nothing. */}
              <th className="min-w-45 pb-2 pr-4 text-left">Product</th>
              <th className="pb-2 pr-4 text-left">Warehouse</th>
              <th className="pb-2 pr-4 text-right">Stock</th>
              <th className="pb-2 pr-4 text-right">Per Day</th>
              <th className="pb-2 pr-4 text-right">Days Left</th>
              <th className="pb-2 pr-4 text-left">Stockout Date</th>
              <th className="pb-2 pr-4 text-right">Order Qty</th>
              <th className="min-w-47.5 pb-2 text-left">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const item = r.item;
              return (
                <tr
                  key={item.id}
                  className="border-b border-(--border) last:border-0"
                >
                  <td className="py-2.5 pr-4">
                    <Link
                      href={`/app/stockout-intelligence/${item.skuId}`}
                      className="font-medium text-(--foreground) hover:text-(--accent-primary) transition-colors duration-150"
                    >
                      {item.skuName}
                    </Link>
                    {item.categoryName && (
                      <span className="ml-1.5 text-[10px] text-(--foreground-subtle)">
                        {item.categoryName}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-(--foreground-muted)">
                    {item.warehouseCode}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-(--foreground)">
                    {item.availableQty === null
                      ? "—"
                      : item.availableQty.toLocaleString("en-IN")}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-(--foreground-muted)">
                    {item.forecastDailyDemand === null
                      ? "—"
                      : item.forecastDailyDemand.toLocaleString("en-IN", {
                          maximumFractionDigits: 1,
                        })}
                  </td>
                  <td className="py-2.5 pr-4 text-right">
                    <span
                      className={cn(
                        "inline-block rounded-md px-2 py-0.5 font-mono font-semibold tabular-nums",
                        badgeBg,
                        badgeText,
                      )}
                    >
                      {r.daysLeft === null
                        ? "—"
                        : r.daysLeft <= 0
                          ? "0d"
                          : `${String(Math.round(r.daysLeft))}d`}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 whitespace-nowrap text-(--foreground-muted)">
                    {r.stockoutDate ? formatShortDate(r.stockoutDate) : "—"}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono font-semibold tabular-nums text-(--foreground)">
                    {r.orderQty > 0
                      ? r.orderQty.toLocaleString("en-IN")
                      : "—"}
                  </td>
                  <td className="py-2.5">
                    <span className="text-(--foreground)">{r.action}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
