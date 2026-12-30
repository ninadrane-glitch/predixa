"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  formatCurrencyAmount,
  RECOMMENDATION_LIFECYCLE_STATUSES,
  SALES_CHANNELS,
  type DashboardOverviewResponse,
  type DataReadinessSummary,
  type PaginatedResult,
  type ProductCategoryItem,
  type RecommendationLifecycleStatus,
  type SkuItem,
  type WarehouseItem,
} from "@aii/shared";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Gauge,
  Info,
  Layers,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Siren,
  Truck,
  Wallet,
} from "lucide-react";
import { GreetingHero } from "@/components/app/greeting-hero";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import {
  DemandTrendChart,
  InventoryHealthChart,
  StockCoverProfileChart,
  StockInMotionChart,
  WarehouseStockChart,
} from "@/components/intelligence/dashboard-charts";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";
import { FilterPanel } from "@/components/app/filter-panel";
import { StatCard, StatGrid } from "@/components/app/stat-card";
import { applyWorstCase, wantsWorstCase } from "./worst-case-fixture";

const LIFECYCLE_LABELS: Record<RecommendationLifecycleStatus, string> = {
  NEW: "New",
  UNDER_REVIEW: "Under Review",
  EDITED: "Edited",
  APPROVED: "Approved",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
};

/**
 * How many warehouse rows the panel shows before it folds the rest away. Six
 * fits the panel beside the health chart without scrolling; past that the
 * table stops being a summary and becomes the warehouse page.
 */
const WAREHOUSE_PREVIEW_ROWS = 6;

/** `12 Mar 2026`, read in UTC because a sales date is a calendar day, not an
 *  instant: parsing it locally shifts it a day west of Greenwich. */
const DAY_LABEL = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function formatDayLabel(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.parse(`${iso}T00:00:00.000Z`);
  return Number.isFinite(ms) ? DAY_LABEL.format(new Date(ms)) : iso;
}

function formatDateDisplay(iso: string | null): string {
  if (!iso) return "Unavailable";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export default function DashboardPage() {
  const { user } = useAppSession();
  const org = user?.activeOrganization;
  const fallbackCurrency = org?.currencyCode ?? "INR";

  const [data, setData] = useState<DashboardOverviewResponse | null>(null);
  const [readiness, setReadiness] = useState<DataReadinessSummary | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [skus, setSkus] = useState<SkuItem[]>([]);
  const [observedChannels, setObservedChannels] = useState<string[]>([]);

  // Backend filter states
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [skuId, setSkuId] = useState("");
  const [channel, setChannel] = useState("");
  const [recommendationStatus, setRecommendationStatus] = useState<
    "" | RecommendationLifecycleStatus
  >("");
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showMethodology, setShowMethodology] = useState(false);
  const [showAllWarehouses, setShowAllWarehouses] = useState(false);

  const loadFilterOptions = useCallback(async () => {
    try {
      const [whRes, catRes, skuRes, chanRes] = await Promise.all([
        apiRequest<PaginatedResult<WarehouseItem>>("/warehouses?pageSize=100"),
        apiRequest<ProductCategoryItem[]>("/categories"),
        apiRequest<PaginatedResult<SkuItem>>("/skus?pageSize=100"),
        apiRequest<{ channels: string[] }>("/dashboard/channels").catch(() => ({
          channels: [],
        })),
      ]);
      setWarehouses(whRes.items);
      setCategories(catRes);
      setSkus(skuRes.items);
      setObservedChannels(chanRes.channels);
    } catch {
      // Non-fatal; filter dropdowns remain usable
    }
  }, []);

  const loadReadiness = useCallback(async () => {
    try {
      setReadiness(await apiRequest<DataReadinessSummary>("/data-readiness"));
    } catch {
      // Advisory only: a readiness failure must not blank the dashboard.
      setReadiness(null);
    }
  }, []);

  /**
   * Loads the dashboard for the current filters.
   *
   * Takes the effect's abort signal so a reply that is already out of date
   * cannot win. Seven filters and a pager all rebuild this callback, and
   * without the signal a slow "all warehouses" request could land after a
   * fast filtered one and repaint the page with figures that no longer
   * match the controls above them.
   */
  const loadDashboard = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams();
        qs.set("page", String(page));
        qs.set("pageSize", String(pageSize));
        if (startDate) qs.set("startDate", startDate);
        if (endDate) qs.set("endDate", endDate);
        if (warehouseId) qs.set("warehouseId", warehouseId);
        if (categoryId) qs.set("categoryId", categoryId);
        if (skuId) qs.set("skuId", skuId);
        if (channel) qs.set("channel", channel);
        if (recommendationStatus) {
          qs.set("recommendationStatus", recommendationStatus);
        }

        const res = await apiRequest<DashboardOverviewResponse>(`/dashboard?${qs.toString()}`, {
          signal,
        });
        // `?data=worst` in development only: see worst-case-fixture.ts. Read
        // here rather than through useSearchParams, which makes the React
        // Compiler bail on this file's other hooks.
        setData(wantsWorstCase() ? applyWorstCase(res) : res);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(
          err instanceof ApiError ? err.message : "Unable to load aggregated dashboard data.",
        );
      } finally {
        // A superseded request must not clear the spinner: the request that
        // replaced it is still running, and the page is still loading.
        if (!signal?.aborted) setLoading(false);
      }
    },
    [page, startDate, endDate, warehouseId, categoryId, skuId, channel, recommendationStatus],
  );

  useEffect(() => {
    void loadFilterOptions();
  }, [loadFilterOptions]);

  useEffect(() => {
    const controller = new AbortController();
    void loadDashboard(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadDashboard]);

  useEffect(() => {
    void loadReadiness();
  }, [loadReadiness]);

  const channelOptions = useMemo(() => {
    const merged = new Set<string>([...SALES_CHANNELS, ...observedChannels]);
    return Array.from(merged).sort();
  }, [observedChannels]);

  // Mirrors resetFilters(): every filter the Reset button clears counts here, so
  // the collapsed mobile bar can report how many are narrowing the results.
  const activeFilterCount = [
    startDate,
    endDate,
    warehouseId,
    categoryId,
    skuId,
    channel,
    recommendationStatus,
  ].filter(Boolean).length;

  function resetFilters() {
    setStartDate("");
    setEndDate("");
    setWarehouseId("");
    setCategoryId("");
    setSkuId("");
    setChannel("");
    setRecommendationStatus("");
    setPage(1);
  }

  const currency = data?.currencyCode ?? fallbackCurrency;
  const kpis = data?.kpis;

  // True when every risk bucket is UNAVAILABLE: there is data, but none of it
  // could be assessed, which a bar chart would misrepresent as "all healthy".
  const healthUnavailableCount = useMemo(
    () => data?.inventoryHealthDistribution.find((b) => b.status === "UNAVAILABLE")?.count ?? 0,
    [data],
  );
  const healthIsUnreadable = useMemo(() => {
    const buckets = data?.inventoryHealthDistribution ?? [];
    if (buckets.length === 0) return false;
    const total = buckets.reduce((sum, b) => sum + b.count, 0);
    return total > 0 && healthUnavailableCount === total;
  }, [data, healthUnavailableCount]);

  /**
   * Why risk could not be assessed. Only claims a cause the readiness report
   * actually supports: with a filter applied, or with full catalogue coverage,
   * the cause is per-SKU history length rather than a missing upload.
   */
  const healthMissingReason = useMemo(() => {
    if (!readiness) return "sales history is missing for these products.";
    if (readiness.sales.skusWithSales === 0) {
      return "no sales history has been uploaded at all.";
    }
    if (readiness.sales.skusWithoutSales > 0) {
      return `${String(readiness.sales.skusWithoutSales)} of your ${String(readiness.sales.totalActiveSkus)} products still have no sales history.`;
    }
    return `the history for these products is shorter than the ${String(readiness.sales.minHistoryDaysRequired)} days needed to measure demand.`;
  }, [readiness]);
  const stockoutPagination = data?.criticalStockoutDecisions;
  const stockoutTotalPages = stockoutPagination
    ? Math.max(1, Math.ceil(stockoutPagination.total / stockoutPagination.pageSize))
    : 1;

  /** The one line under the heading: how many, and how many need a decision. */
  const warehouseSummary = useMemo(() => {
    const all = data?.warehouseComparison ?? [];
    if (all.length === 0) return "No active warehouses in this filter scope.";
    const attention = all.filter((w) => w.criticalSkuCount > 0 || w.atRiskSkuCount > 0).length;
    const units = all.reduce((sum, w) => sum + w.availableUnits, 0);
    return [
      `${String(all.length)} warehouse${all.length === 1 ? "" : "s"}`,
      `${units.toLocaleString("en-IN")} available units`,
      attention === 0
        ? "none need attention"
        : `${String(attention)} need${attention === 1 ? "s" : ""} attention`,
    ].join(" · ");
  }, [data]);

  /**
   * The subline over the cover profile.
   *
   * It names the measure and says plainly how many warehouses the chart could
   * not measure, so a short-looking profile is never read as the whole estate
   * when a third of it has no sales history behind it.
   */
  const coverProfileSummary = useMemo(() => {
    const all = data?.warehouseComparison ?? [];
    if (all.length === 0) return "Warehouses by days of cover";
    const unmeasured = all.filter((w) => w.stockCoverDays === null).length;
    const noun = all.length === 1 ? "warehouse" : "warehouses";
    if (unmeasured === 0) {
      return `${String(all.length)} ${noun} by days of cover`;
    }
    return `${String(all.length - unmeasured)} of ${String(all.length)} ${noun} measured · ${String(unmeasured)} without sales history`;
  }, [data]);

  /**
   * The sublines over the two demand panels.
   *
   * Both name the window the figures cover, because "units sold" means
   * nothing without it, and the window ends at the newest sales date in the
   * uploaded files rather than today — so saying "last 90 days" when the last
   * upload was a fortnight ago would be a lie.
   */
  const demandSummary = useMemo(() => {
    const trend = data?.salesTrend;
    if (!trend || trend.points.length === 0) return "Units sold per day";
    const window = `${formatDayLabel(trend.rangeStart)} – ${formatDayLabel(trend.rangeEnd)}`;
    return `${trend.totalUnits.toLocaleString("en-IN")} units over ${window} · sales on ${String(trend.daysWithSales)} of ${String(trend.windowDays)} days`;
  }, [data]);

  /**
   * Which warehouse rows are on screen, and how many are folded away.
   *
   * Collapsed, the table is the warehouses carrying risk — the rows anyone
   * opened this page to find. With no risk anywhere there is nothing to
   * triage, so it falls back to the largest few by stock, which is the next
   * most useful reading and keeps the panel from collapsing to nothing.
   */
  const warehousesShown = useMemo(() => {
    const all = data?.warehouseComparison ?? [];
    // Whether folding the list would hide anything at all. Tested instead of
    // the hidden count, which is zero while the list is open and so made the
    // control to close it again disappear — and which, after a filter cut the
    // list to three, would have offered to fold a list that already fits.
    const collapsible = all.length > WAREHOUSE_PREVIEW_ROWS;

    const atRisk = all
      .filter((w) => w.criticalSkuCount > 0 || w.atRiskSkuCount > 0)
      .sort(
        (a, b) => b.criticalSkuCount - a.criticalSkuCount || b.atRiskSkuCount - a.atRiskSkuCount,
      );

    // What folding the list would leave behind. Named here, where both the
    // open and the closed state can read it, so the control says where it
    // goes back to instead of promising triage rows that may not exist.
    const collapseLabel =
      atRisk.length > 0 ? "Show only what needs attention" : "Show the largest few";

    if (showAllWarehouses || !collapsible) {
      return {
        rows: all,
        hidden: 0,
        collapsible,
        collapseLabel,
        heading: "Warehouse",
      };
    }

    if (atRisk.length > 0) {
      const rows = atRisk.slice(0, WAREHOUSE_PREVIEW_ROWS);
      return {
        rows,
        hidden: all.length - rows.length,
        collapsible,
        collapseLabel,
        heading: "Warehouse · needs attention",
      };
    }

    const rows = [...all]
      .sort((a, b) => b.availableUnits - a.availableUnits)
      .slice(0, WAREHOUSE_PREVIEW_ROWS);
    return {
      rows,
      hidden: all.length - rows.length,
      collapsible,
      collapseLabel,
      heading: "Warehouse · largest first",
    };
  }, [data, showAllWarehouses]);

  return (
    <div className="space-y-6">
      {/* The headline states the day's position rather than greeting for its
          own sake: an operator opens this page to find out whether anything
          needs ordering, and that answer should not wait for the tiles. */}
      <GreetingHero
        fullName={user?.fullName}
        timezone={org?.timezone}
        headline={
          kpis === undefined
            ? "Let's see where your stock stands."
            : kpis.criticalStockoutSkusCount > 0
              ? `${kpis.criticalStockoutSkusCount.toLocaleString()} ${kpis.criticalStockoutSkusCount === 1 ? "product runs" : "products run"} out before you can restock.`
              : kpis.atRiskSkusCount > 0
                ? `${kpis.atRiskSkusCount.toLocaleString()} ${kpis.atRiskSkusCount === 1 ? "product is" : "products are"} getting tight.`
                : "Nothing is running out today."
        }
        subline={
          org
            ? `Live figures for ${org.organizationName}, in ${org.currencyCode} on ${org.timezone} time. Every number below is calculated from your uploaded files.`
            : "Every number below is calculated from your uploaded files."
        }
        action={{ label: "Open decision inbox", href: "/app/recommendations" }}
        aside={{
          quote: "Decide from what the data says, not from what it suggests.",
          attribution: "Predixa never guesses a number.",
        }}
      />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setShowMethodology((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-(--radius-tile) border border-(--border) bg-(--surface) px-3 py-2 text-xs font-medium text-(--foreground-muted) transition-colors duration-150 hover:bg-(--surface-subtle)"
        >
          <Info className="h-3.5 w-3.5" />
          {showMethodology ? "Hide Methodology" : "Aggregation Rules"}
        </button>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-(--radius-tile) border border-(--border) bg-(--surface) px-3 py-2 text-xs font-medium text-(--foreground-muted) transition-colors duration-150 hover:bg-(--surface-subtle) disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Server-Side Filter Bar */}
      <FilterPanel activeCount={activeFilterCount}>
        <div>
          <label
            htmlFor="dash-start-date"
            className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
          >
            From Date
          </label>
          <input
            id="dash-start-date"
            type="date"
            value={startDate}
            onChange={(e) => {
              setPage(1);
              setStartDate(e.target.value);
            }}
            className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs focus:border-(--accent-primary)"
          />
        </div>

        <div>
          <label
            htmlFor="dash-end-date"
            className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
          >
            To Date
          </label>
          <input
            id="dash-end-date"
            type="date"
            value={endDate}
            onChange={(e) => {
              setPage(1);
              setEndDate(e.target.value);
            }}
            className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs focus:border-(--accent-primary)"
          />
        </div>

        <div>
          <label
            htmlFor="dash-warehouse"
            className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
          >
            Warehouse
          </label>
          <select
            id="dash-warehouse"
            value={warehouseId}
            onChange={(e) => {
              setPage(1);
              setWarehouseId(e.target.value);
            }}
            className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs focus:border-(--accent-primary)"
          >
            <option value="">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="dash-category"
            className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
          >
            Category
          </label>
          <select
            id="dash-category"
            value={categoryId}
            onChange={(e) => {
              setPage(1);
              setCategoryId(e.target.value);
            }}
            className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs focus:border-(--accent-primary)"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="dash-sku"
            className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
          >
            SKU
          </label>
          <select
            id="dash-sku"
            value={skuId}
            onChange={(e) => {
              setPage(1);
              setSkuId(e.target.value);
            }}
            className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs focus:border-(--accent-primary)"
          >
            <option value="">All SKUs</option>
            {skus.map((s) => (
              <option key={s.id} value={s.id}>
                {s.skuCode} — {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="dash-channel"
            className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
          >
            Sales Channel
          </label>
          <select
            id="dash-channel"
            value={channel}
            onChange={(e) => {
              setPage(1);
              setChannel(e.target.value);
            }}
            className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs focus:border-(--accent-primary)"
          >
            <option value="">All Channels</option>
            {channelOptions.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="dash-rec-status"
            className="mb-1 block text-[11px] font-medium text-(--foreground-subtle)"
          >
            Recommendation Status
          </label>
          <select
            id="dash-rec-status"
            value={recommendationStatus}
            onChange={(e) => {
              setPage(1);
              setRecommendationStatus(e.target.value as "" | RecommendationLifecycleStatus);
            }}
            className="w-full rounded-lg border border-(--border) px-2.5 py-1.5 text-xs focus:border-(--accent-primary)"
          >
            <option value="">Active Open (Default)</option>
            {RECOMMENDATION_LIFECYCLE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {LIFECYCLE_LABELS[st]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-end">
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-(--border) bg-(--surface-subtle) px-3 py-1.5 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </FilterPanel>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="rounded-md border border-rose-500/40 bg-(--surface) px-3 py-1 text-xs font-medium text-rose-400 hover:bg-rose-500/20 transition-colors duration-150"
          >
            Retry
          </button>
        </div>
      )}

      {showMethodology && data && (
        <div className="space-y-2 rounded-xl border border-sky-500/30 bg-sky-500/10 p-4 text-xs text-sky-300">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="h-4 w-4 text-sky-400" />
            Backend KPI Aggregation & Missing-Data Rules
          </div>
          <p>
            <strong>Total Inventory Value:</strong>{" "}
            {data.aggregationMethodology.totalInventoryValue}
          </p>
          <p>
            <strong>Excess Inventory Value:</strong>{" "}
            {data.aggregationMethodology.excessInventoryValue}
          </p>
          <p>
            <strong>Average Stock Cover:</strong> {data.aggregationMethodology.averageStockCover}
          </p>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && !data ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={idx}
                className="h-24 animate-pulse rounded-xl border border-(--border) bg-(--surface-subtle)"
              />
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="h-72 animate-pulse rounded-xl border border-(--border) bg-(--surface-subtle)" />
            <div className="h-72 animate-pulse rounded-xl border border-(--border) bg-(--surface-subtle)" />
          </div>
        </div>
      ) : null}

      {data && kpis && (
        <>
          {/* Empty-workspace guidance banner when no stock positions exist yet */}
          {kpis.totalInventoryPositionsCount === 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-300">
              <p className="font-semibold">
                No reconciled inventory snapshots found for the current filters
              </p>
              <p className="mt-1 text-xs text-amber-400">
                Upload SKU, warehouse, inventory snapshot, and historical sales files under Data
                Imports, then run Reconciliation and Decision Engines to populate every metric
                honestly from verified records.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href="/app/data-imports"
                  className="rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-medium text-white hover:bg-(--accent-primary-hover) transition-colors duration-150"
                >
                  Upload Reports
                </Link>
                <Link
                  href="/app/reconciliation"
                  className="rounded-md border border-amber-500/40 bg-(--surface) px-3 py-1.5 text-xs font-medium text-amber-400 hover:bg-amber-500/20 transition-colors duration-150"
                >
                  Reconciliation Rules
                </Link>
              </div>
            </div>
          )}

          {/* The ten backend-aggregated KPIs, split into the two questions an
              operator actually opens this page with. Decisions lead, because a
              single undifferentiated row of ten figures buries the ones that
              need acting on today. */}
          <StatGrid
            label="Needs a decision"
            heading="Needs a decision"
            description="Where stock runs out, and what is already on its way."
          >
            <StatCard
              label="Critical products"
              value={kpis.criticalStockoutSkusCount}
              tone={kpis.criticalStockoutSkusCount > 0 ? "critical" : "neutral"}
              icon={Siren}
              href="/app/stockout-intelligence"
              caption="Run out before new stock can arrive"
            />
            <StatCard
              label="At-risk products"
              value={kpis.atRiskSkusCount}
              tone={kpis.atRiskSkusCount > 0 ? "warning" : "neutral"}
              icon={AlertTriangle}
              href="/app/stockout-intelligence"
              caption="Critical + high risk, counted once per product"
            />
            <StatCard
              label="Pending Recommendations"
              value={kpis.pendingRecommendationsCount}
              tone={kpis.pendingRecommendationsCount > 0 ? "positive" : "neutral"}
              icon={CheckCircle2}
              href="/app/recommendations"
              caption="Open inbox decisions"
            />
            <StatCard
              label="Open Purchase Orders"
              value={kpis.openPurchaseOrdersCount}
              icon={ShoppingCart}
              href="/app/purchase-planning"
              caption={`${kpis.openPurchaseOrderUnits.toLocaleString()} open units`}
            />
            <StatCard
              label="Pending Transfers"
              value={kpis.pendingTransfersCount}
              icon={Truck}
              href="/app/warehouse-intelligence"
              caption={`${kpis.pendingTransferUnits.toLocaleString()} units planned/in transit`}
            />
          </StatGrid>

          <StatGrid
            label="What you are holding"
            heading="What you are holding"
            description="Position and value across every warehouse in scope."
          >
            <StatCard
              label="Total Inventory Units"
              value={kpis.totalInventoryUnits}
              icon={Boxes}
              caption={`${kpis.totalInventoryPositionsCount} distinct SKU-WH positions`}
            />
            <StatCard
              label="Available Inventory"
              value={kpis.availableInventoryUnits}
              tone="positive"
              icon={PackageCheck}
              caption="Excludes reserved, damaged, blocked & in-transit"
            />
            <StatCard
              label="Total Inventory Value"
              value={
                kpis.totalInventoryValue !== null
                  ? formatCurrencyAmount(kpis.totalInventoryValue, currency)
                  : "Unavailable"
              }
              icon={Wallet}
              caption={
                kpis.missingCostInventoryPositionsCount > 0
                  ? `${kpis.valuedInventoryPositionsCount}/${kpis.totalInventoryPositionsCount} valued (${kpis.missingCostInventoryPositionsCount} missing cost)`
                  : `${kpis.valuedInventoryPositionsCount} valued positions`
              }
            />
            <StatCard
              label="Average Stock Cover"
              value={
                kpis.averageStockCoverDays !== null
                  ? `${kpis.averageStockCoverDays.toFixed(1)} d`
                  : "Unavailable"
              }
              icon={Gauge}
              caption={`Demand-weighted (${kpis.stockCoverIncludedPositions} incl. / ${kpis.stockCoverExcludedPositions} excl.)`}
            />
            <StatCard
              label="Excess Inventory Value"
              value={
                kpis.excessInventoryValue !== null
                  ? formatCurrencyAmount(kpis.excessInventoryValue, currency)
                  : "Unavailable"
              }
              /* Amber on an "Unavailable" said there was excess to worry
                 about; what it actually meant was that nothing could be
                 valued. */
              tone={
                kpis.excessInventoryValue !== null && kpis.excessInventoryValue > 0
                  ? "warning"
                  : "neutral"
              }
              icon={Layers}
              href="/app/excess-inventory"
              caption={
                kpis.missingCostExcessCount > 0
                  ? `${kpis.missingCostExcessCount} excess item(s) missing cost`
                  : `${data.excessInventoryExposure.totalExcessUnits.toLocaleString()} excess units`
              }
            />
          </StatGrid>

          {/* Sections 1 & 2: Health Distribution + Warehouse Comparison.
              `[&>*]:min-w-0` on the grid: a grid child defaults to
              `min-width: auto`, so at 320px these two cards stayed as wide as
              their widest inner row and ran 70px under the shell's clipped
              edge, taking the "Forecasting →" link with them. */}
          {/* Health is a bar and a legend now, so it no longer needs half the
              row or the height of its neighbour: `items-start` lets each card
              be its own height instead of stretching the short one to match,
              and the 5/7 split gives the warehouse names the width they
              actually need. */}
          <div className="grid gap-6 *:min-w-0 lg:grid-cols-12 lg:items-start">
            {/* The left column is two short cards rather than one, because a
                single health card beside the tall warehouse panel left half a
                screen of empty ground. The pair answers two questions the
                panel beside them does not: how much is at risk, and how long
                it lasts. */}
            <div className="space-y-6 lg:col-span-5">
              <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-(--foreground)">
                      Inventory Health Distribution
                    </h2>
                    <p className="text-xs text-(--foreground-subtle)">
                      Distinct SKU-warehouse stockout risk buckets
                    </p>
                  </div>
                  <Link
                    href="/app/forecasting"
                    className="text-xs font-medium text-(--accent-primary) hover:underline"
                  >
                    Forecasting →
                  </Link>
                </div>
                {healthIsUnreadable ? (
                  /*
                   * Every bucket landed in UNAVAILABLE, so a chart here would be
                   * a flat bar that reads as "nothing is wrong" when the truth
                   * is "nothing could be assessed". Say which input is missing
                   * instead of drawing it.
                   */
                  <div className="rounded-lg border border-(--border) bg-(--surface-subtle) px-4 py-6 text-center">
                    <AlertTriangle className="mx-auto h-5 w-5 text-amber-400" />
                    <p className="mt-2 text-sm font-medium text-(--foreground)">
                      Stockout risk cannot be assessed yet
                    </p>
                    <p className="mx-auto mt-1 max-w-sm text-xs text-(--foreground-muted)">
                      {healthUnavailableCount === 1
                        ? "The 1 stock position in this scope is"
                        : `All ${healthUnavailableCount.toLocaleString("en-IN")} stock positions in this scope are`}{" "}
                      reported as <span className="font-medium">unavailable</span> because risk is
                      measured against sales velocity, and {healthMissingReason} They are not being
                      reported as healthy.
                    </p>
                    <Link
                      href="/app/data-imports?tab=sales"
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:opacity-90"
                    >
                      Upload sales history
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                ) : (
                  <InventoryHealthChart data={data.inventoryHealthDistribution} />
                )}
                {/* The count row that used to sit here is gone: the segmented
                  bar's own legend names and counts every bucket, so this
                  repeated the same five numbers directly under themselves. */}
              </section>

              <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-(--foreground)">
                      How long stock lasts
                    </h2>
                    <p className="text-xs text-(--foreground-subtle)">{coverProfileSummary}</p>
                  </div>
                  <Link
                    href="/app/forecasting"
                    className="shrink-0 text-xs font-medium text-(--accent-primary) hover:underline"
                  >
                    Forecasting →
                  </Link>
                </div>
                <StockCoverProfileChart warehouses={data.warehouseComparison} />
              </section>

              <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-(--foreground)">
                      Demand over time
                    </h2>
                    <p className="text-xs text-(--foreground-subtle)">{demandSummary}</p>
                  </div>
                  <Link
                    href="/app/data-imports?tab=sales"
                    className="shrink-0 text-xs font-medium text-(--accent-primary) hover:underline"
                  >
                    Sales data →
                  </Link>
                </div>
                <DemandTrendChart trend={data.salesTrend} />
              </section>
            </div>

            <div className="space-y-6 lg:col-span-7">
              <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-(--foreground)">
                      Where your stock sits
                    </h2>
                    <p className="text-xs text-(--foreground-subtle)">{warehouseSummary}</p>
                  </div>
                  <Link
                    href="/app/warehouse-intelligence"
                    className="shrink-0 text-xs font-medium text-(--accent-primary) hover:underline"
                  >
                    Warehouse Intel →
                  </Link>
                </div>
                <WarehouseStockChart warehouses={data.warehouseComparison} />
                {data.warehouseComparison.length > 0 && (
                  <div className="mt-4 border-t border-(--border) pt-3">
                    {/*
                    An account with twenty-eight warehouses showed
                    twenty-eight rows, twenty-three of which read "0 / 0". The
                    five that need a decision were buried in the middle of a
                    wall. So the wall is closed by default and the warehouses
                    that need attention are what is open; one click still
                    gives the full list, because a figure the user cannot
                    reach is a figure we have hidden from them.
                  */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="text-(--foreground-subtle)">
                            <th className="py-1 pr-3 font-medium">{warehousesShown.heading}</th>
                            <th className="py-1 px-2 text-right font-medium">Available</th>
                            <th className="py-1 px-2 text-right font-medium">Value</th>
                            <th className="py-1 px-2 text-right font-medium">Cover</th>
                            <th className="py-1 pl-2 text-right font-medium">Risk</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-(--border)">
                          {warehousesShown.rows.map((w) => (
                            <tr key={w.warehouseId}>
                              <td className="py-1.5 pr-3">
                                <span className="font-medium text-(--foreground)">
                                  {w.warehouseName}
                                </span>{" "}
                                {/* Shown, not hidden in a tooltip: several
                                  warehouses share a name and only the code
                                  tells them apart. */}
                                <span className="font-mono text-[10px] text-(--foreground-subtle)">
                                  {w.warehouseCode}
                                </span>
                              </td>
                              <td className="py-1.5 px-2 text-right tabular-nums">
                                {w.availableUnits.toLocaleString("en-IN")}
                              </td>
                              <td className="py-1.5 px-2 text-right tabular-nums">
                                {w.inventoryValue !== null
                                  ? formatCurrencyAmount(w.inventoryValue, currency)
                                  : "Unavailable"}
                              </td>
                              <td className="py-1.5 px-2 text-right tabular-nums">
                                {w.stockCoverDays !== null
                                  ? `${w.stockCoverDays.toFixed(0)}d`
                                  : "N/A"}
                              </td>
                              {/* A row with nothing wrong gets a quiet dash, not
                                a red "0 / 0". Twenty-three red zeroes made the
                                five real ones impossible to find. */}
                              <td className="py-1.5 pl-2 text-right">
                                {w.criticalSkuCount + w.atRiskSkuCount === 0 ? (
                                  <span className="text-(--foreground-subtle)">—</span>
                                ) : (
                                  <span
                                    className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                      w.criticalSkuCount > 0
                                        ? "border-rose-500/40 bg-rose-500/10 text-rose-400"
                                        : "border-amber-500/30 bg-amber-500/10 text-amber-400"
                                    }`}
                                    title={`${String(w.criticalSkuCount)} critical, ${String(w.atRiskSkuCount)} at risk`}
                                  >
                                    {w.criticalSkuCount} / {w.atRiskSkuCount}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {warehousesShown.collapsible && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowAllWarehouses((v) => !v);
                        }}
                        className="mt-2 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-(--accent-primary) transition-colors duration-150 hover:bg-(--accent-primary-soft)"
                        aria-expanded={showAllWarehouses}
                      >
                        {showAllWarehouses ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            {warehousesShown.collapseLabel}
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            Show all {data.warehouseComparison.length} warehouses
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* The three pools sit under the warehouse panel, in the wider
                column: side by side they are read against each other in one
                glance, and putting them here keeps the two columns roughly
                level instead of running the left one 400px past the right. */}
              <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-(--foreground)">
                      Stock in motion
                    </h2>
                    <p className="text-xs text-(--foreground-subtle)">
                      On the shelf, on order, and in transfer — three separate pools
                    </p>
                  </div>
                  <Link
                    href="/app/purchase-planning"
                    className="shrink-0 text-xs font-medium text-(--accent-primary) hover:underline"
                  >
                    Purchasing →
                  </Link>
                </div>
                <StockInMotionChart kpis={data.kpis} />
              </section>
            </div>
          </div>

          {/* Section 3: Critical Stockout Decisions (Paginated) */}
          <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-(--foreground)">
                  Critical & At-Risk Stockout Decisions
                </h2>
                <p className="text-xs text-(--foreground-subtle)">
                  Time-phased stockout projection accounting for confirmed inbound receipts and
                  supplier lead times
                </p>
              </div>
              <Link
                href="/app/stockout-intelligence"
                className="text-xs font-medium text-(--accent-primary) hover:underline"
              >
                Open Stockout Intelligence →
              </Link>
            </div>

            {data.criticalStockoutDecisions.items.length === 0 ? (
              <p className="rounded-lg bg-(--surface-subtle) px-4 py-6 text-center text-xs text-(--foreground-subtle)">
                No critical, high, medium, or unforecastable stockout risks in this filter window.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Risk</th>
                        <th className="px-3 py-2 font-semibold">SKU</th>
                        <th className="px-3 py-2 font-semibold">Warehouse</th>
                        <th className="px-3 py-2 text-right font-semibold">Available</th>
                        <th className="px-3 py-2 text-right font-semibold">Daily Demand</th>
                        <th className="px-3 py-2 text-right font-semibold">Inbound</th>
                        <th className="px-3 py-2 font-semibold">Projected Stockout</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-(--border)">
                      {data.criticalStockoutDecisions.items.map((item) => (
                        <tr
                          key={item.id}
                          className="hover:bg-(--surface-subtle) transition-colors duration-150"
                        >
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                item.riskLabel === "CRITICAL"
                                  ? "border-rose-500/40 bg-rose-500/10 text-rose-400"
                                  : item.riskLabel === "HIGH"
                                    ? "border-orange-500/40 bg-orange-500/10 text-orange-400"
                                    : item.riskLabel === "UNAVAILABLE"
                                      ? "border-(--border-strong) bg-(--surface-subtle) text-(--foreground-muted)"
                                      : "border-amber-500/30 bg-amber-500/10 text-amber-400"
                              }`}
                            >
                              {item.riskLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            {/* The code is an identifier, so it is set in the
                                monospace face like every other code in the
                                product. That also stops the line breaker
                                treating its hyphens as wrap points, which on a
                                phone turned "DEV-NEGCORR-05" into three
                                lines. */}
                            <Link
                              href={`/app/stockout-intelligence`}
                              className="font-mono font-medium text-(--foreground) hover:text-(--accent-primary) transition-colors duration-150"
                            >
                              {item.skuCode}
                            </Link>
                            <div className="text-[11px] text-(--foreground-subtle)">
                              {item.skuName}
                            </div>
                          </td>
                          <td
                            className="px-3 py-2.5 text-(--foreground-muted)"
                            title={item.warehouseCode}
                          >
                            {item.warehouseName}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium text-(--foreground)">
                            {item.availableQty !== null
                              ? item.availableQty.toLocaleString()
                              : "Missing"}
                          </td>
                          <td className="px-3 py-2.5 text-right text-(--foreground-muted)">
                            {item.forecastDailyDemand !== null
                              ? `${item.forecastDailyDemand.toFixed(2)}/d`
                              : "Unavailable"}
                          </td>
                          <td className="px-3 py-2.5 text-right text-(--foreground-muted)">
                            {item.eligibleInboundQty.toLocaleString()}
                          </td>
                          <td className="px-3 py-2.5 text-(--foreground-muted)">
                            {item.timePhasedStockoutDate
                              ? `${item.timePhasedStockoutDate} (${item.daysUntilStockout ?? 0}d)`
                              : item.simpleStockCoverDays !== null
                                ? `${item.simpleStockCoverDays.toFixed(1)}d cover`
                                : "Insufficient history"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {data.criticalStockoutDecisions.total > data.criticalStockoutDecisions.pageSize && (
                  <div className="mt-3 flex items-center justify-between border-t border-(--border) pt-3 text-xs text-(--foreground-muted)">
                    <span>
                      Page {data.criticalStockoutDecisions.page} of {stockoutTotalPages} (
                      {data.criticalStockoutDecisions.total} items)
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
                        disabled={page >= stockoutTotalPages}
                        onClick={() => setPage((p) => p + 1)}
                        className="rounded border border-(--border) px-3 py-1 hover:bg-(--surface-subtle) disabled:opacity-40 transition-colors duration-150"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Sections 4 & 5: Purchase Recommendations + Excess Exposure */}
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-(--foreground)">
                    Purchase Recommendations
                  </h2>
                  <p className="text-xs text-(--foreground-subtle)">
                    MOQ & multiple-adjusted replenishment suggestions (
                    {data.purchaseRecommendations.total} total)
                  </p>
                </div>
                <Link
                  href="/app/purchase-planning"
                  className="text-xs font-medium text-(--accent-primary) hover:underline"
                >
                  Purchase Planning →
                </Link>
              </div>
              {data.purchaseRecommendations.items.length === 0 ? (
                <p className="rounded-lg bg-(--surface-subtle) px-4 py-6 text-center text-xs text-(--foreground-subtle)">
                  No purchase recommendations in the active filter scope.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                      <tr>
                        <th className="py-2 pr-2 font-medium">SKU / WH</th>
                        <th className="py-2 px-2 font-medium">Supplier</th>
                        <th className="py-2 px-2 text-right font-medium">Order Qty</th>
                        <th className="py-2 px-2 text-right font-medium">Est. Value</th>
                        <th className="py-2 pl-2 text-right font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-(--border)">
                      {data.purchaseRecommendations.items.map((pr) => (
                        <tr key={pr.id}>
                          <td className="py-2 pr-2">
                            <span className="font-medium text-(--foreground)">
                              {pr.skuCode}
                            </span>
                            <span className="block text-[11px] text-(--foreground-subtle)">
                              {pr.warehouseName}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-(--foreground-muted)">
                            {pr.supplierName ?? "Unassigned"}
                          </td>
                          <td className="py-2 px-2 text-right font-medium">
                            {pr.recommendedQty.toLocaleString()}
                          </td>
                          <td className="py-2 px-2 text-right">
                            {pr.estimatedValue !== null
                              ? formatCurrencyAmount(pr.estimatedValue, pr.currencyCode)
                              : "Unavailable"}
                          </td>
                          <td className="py-2 pl-2 text-right text-[11px] text-(--foreground-muted)">
                            {LIFECYCLE_LABELS[pr.lifecycleStatus]}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-(--foreground)">
                    Excess Inventory Exposure
                  </h2>
                  <p className="text-xs text-(--foreground-subtle)">
                    {data.excessInventoryExposure.totalExcessUnits.toLocaleString()} excess units ·{" "}
                    {data.excessInventoryExposure.totalExcessValue !== null
                      ? formatCurrencyAmount(
                          data.excessInventoryExposure.totalExcessValue,
                          currency,
                        )
                      : "Cost basis unavailable"}
                  </p>
                </div>
                <Link
                  href="/app/excess-inventory"
                  className="text-xs font-medium text-(--accent-primary) hover:underline"
                >
                  Excess Analysis →
                </Link>
              </div>
              {data.excessInventoryExposure.topItems.length === 0 ? (
                <p className="rounded-lg bg-(--surface-subtle) px-4 py-6 text-center text-xs text-(--foreground-subtle)">
                  No excess inventory items identified in this scope.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                      <tr>
                        <th className="py-2 pr-2 font-medium">SKU / WH</th>
                        <th className="py-2 px-2 font-medium">Class</th>
                        <th className="py-2 px-2 text-right font-medium">Excess Qty</th>
                        <th className="py-2 pl-2 text-right font-medium">Tied-Up Capital</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-(--border)">
                      {data.excessInventoryExposure.topItems.map((ex) => (
                        <tr key={ex.id}>
                          <td className="py-2 pr-2">
                            <span className="font-medium text-(--foreground)">
                              {ex.skuCode}
                            </span>
                            <span className="block text-[11px] text-(--foreground-subtle)">
                              {ex.warehouseName}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-[11px] text-(--foreground-muted)">
                            {ex.classification}
                          </td>
                          <td className="py-2 px-2 text-right font-medium">
                            {ex.excessUnits !== null
                              ? Math.round(ex.excessUnits).toLocaleString()
                              : "N/A"}
                          </td>
                          <td className="py-2 pl-2 text-right font-medium text-amber-400">
                            {ex.excessValueAmount !== null
                              ? formatCurrencyAmount(ex.excessValueAmount, ex.currencyCode)
                              : "Cost unavailable"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Sections 6, 7 & 8: Supplier Warnings, Recent Actions, Data Freshness & Quality */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* 6. Supplier & Inbound Warnings */}
            <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold text-(--foreground)">
                  Supplier & Inbound Warnings
                </h2>
                <Link
                  href="/app/purchase-planning"
                  className="text-xs font-medium text-(--accent-primary) hover:underline"
                >
                  Open POs →
                </Link>
              </div>
              {data.supplierAndInboundWarnings.length === 0 ? (
                <p className="rounded-lg bg-(--surface-subtle) px-3 py-6 text-center text-xs text-(--foreground-subtle)">
                  No overdue, unconfirmed urgent PO, or open alert warnings.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {data.supplierAndInboundWarnings.map((w) => (
                    <div
                      key={w.id}
                      className="rounded-lg border border-(--border) bg-(--surface-subtle)/70 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-(--foreground)">
                          {w.referenceNumber}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            w.severity === "CRITICAL"
                              ? "bg-rose-500/20 text-rose-400"
                              : "bg-amber-500/20 text-amber-400"
                          }`}
                        >
                          {w.severity}
                        </span>
                      </div>
                      <p className="mt-1 text-(--foreground-muted)">{w.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 7. Recent Recommendation Actions */}
            <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold text-(--foreground)">
                  Recent Recommendation Actions
                </h2>
                <Link
                  href="/app/recommendations"
                  className="text-xs font-medium text-(--accent-primary) hover:underline"
                >
                  View All →
                </Link>
              </div>
              {data.recentRecommendationActions.length === 0 ? (
                <p className="rounded-lg bg-(--surface-subtle) px-3 py-6 text-center text-xs text-(--foreground-subtle)">
                  No recent workflow actions recorded in this filter scope.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {data.recentRecommendationActions.map((act) => (
                    <div key={act.id} className="rounded-lg border border-(--border) p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded bg-(--surface-subtle) px-1.5 py-0.5 text-[10px] font-semibold text-(--foreground)">
                          {act.status}
                        </span>
                        <span className="flex items-center gap-1 text-[10px] text-(--foreground-subtle)">
                          <Clock className="h-3 w-3" />
                          {new Date(act.actedAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1 font-medium text-(--foreground)">
                        {act.recommendationSummary}
                      </p>
                      <p className="mt-0.5 text-[11px] text-(--foreground-subtle)">
                        {act.actorName ?? "System"}
                        {act.note ? ` · ${act.note}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 8. Data Freshness & Quality Warnings */}
            <section className="rounded-xl border border-(--border) bg-(--surface) p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold text-(--foreground)">
                  Data Freshness & Quality
                </h2>
                <Link
                  href="/app/data-imports"
                  className="text-xs font-medium text-(--accent-primary) hover:underline"
                >
                  Imports →
                </Link>
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-2 border-b border-(--border) pb-1.5">
                  <dt className="text-(--foreground-subtle)">Latest Inventory Snapshot</dt>
                  <dd className="text-right font-medium text-(--foreground)">
                    {formatDateDisplay(data.dataFreshnessAndQuality.latestInventorySnapshotAt)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-(--border) pb-1.5">
                  <dt className="text-(--foreground-subtle)">Latest Sales Date</dt>
                  <dd className="font-medium text-(--foreground)">
                    {data.dataFreshnessAndQuality.latestSalesDate ?? "Unavailable"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-(--border) pb-1.5">
                  <dt className="text-(--foreground-subtle)">Last Calculation Engine Run</dt>
                  <dd className="text-right font-medium text-(--foreground)">
                    {formatDateDisplay(data.dataFreshnessAndQuality.lastCalculationRunAt)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-(--border) pb-1.5">
                  <dt className="text-(--foreground-subtle)">Open Stock Conflicts</dt>
                  <dd className="font-medium text-(--foreground)">
                    {data.dataFreshnessAndQuality.openReconciliationConflictsCount}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-(--border) pb-1.5">
                  <dt className="text-(--foreground-subtle)">Imports With Errors</dt>
                  <dd className="font-medium text-(--foreground)">
                    {data.dataFreshnessAndQuality.importJobsWithErrorsCount}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-(--foreground-subtle)">SKUs Missing Unit Cost</dt>
                  <dd className="font-medium text-(--foreground)">
                    {data.dataFreshnessAndQuality.missingUnitCostSkusCount}
                  </dd>
                </div>
              </dl>

              {data.dataFreshnessAndQuality.warnings.length > 0 && (
                <div className="mt-3 space-y-2 border-t border-(--border) pt-3">
                  {data.dataFreshnessAndQuality.warnings.map((w, idx) => (
                    <Link
                      key={`${w.code}-${idx}`}
                      href={w.href}
                      className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-300 hover:bg-amber-500/20 transition-colors duration-150"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>{w.message}</span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
