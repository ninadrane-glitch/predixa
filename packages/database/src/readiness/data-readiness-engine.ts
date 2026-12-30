import type { PrismaClient } from "../generated/prisma/client.js";

/**
 * Data readiness: an honest, deterministic answer to "what does Predixa still
 * need before it can answer my questions?".
 *
 * Every number here is read from committed rows. Nothing is estimated, and a
 * missing input is reported as missing, never as zero (AGENTS.md: Missing vs
 * Zero, Forecast Honesty).
 */

export type ReadinessLevel = "READY" | "PARTIAL" | "MISSING";

export interface ReadinessBlocker {
  /** Stable machine code, safe to branch on in the UI. */
  code: string;
  /** One short sentence a non-technical operator can act on. */
  title: string;
  /** What exactly is missing, in plain words with the real numbers. */
  detail: string;
  /** The label for the button that fixes it. */
  actionLabel: string;
  /** Where that button goes. */
  actionHref: string;
  severity: "BLOCKING" | "DEGRADED";
}

export interface StockReadiness {
  level: ReadinessLevel;
  lastSnapshotAt: string | null;
  snapshotAgeHours: number | null;
  positionCount: number;
  warehouseCount: number;
  skuCount: number;
  openConflictCount: number;
  hasSourcePriority: boolean;
  sourceSystemCount: number;
}

export interface SalesReadiness {
  level: ReadinessLevel;
  firstSalesDate: string | null;
  lastSalesDate: string | null;
  /** Calendar days between the first and last sales date, inclusive. */
  daysSpanned: number | null;
  /** Distinct dates that actually carry a sales row. */
  daysWithSales: number;
  monthsSpanned: number | null;
  skusWithSales: number;
  totalActiveSkus: number;
  /** Active SKUs that have no sales row at all — forecasting cannot see them. */
  skusWithoutSales: number;
  minHistoryDaysRequired: number;
  /** Days between the newest sales row and now; large means the upload is stale. */
  freshnessGapDays: number | null;
}

export interface MasterReadiness {
  level: ReadinessLevel;
  skuCount: number;
  warehouseCount: number;
  supplierCount: number;
  productCount: number;
  skusLinkedToProduct: number;
  skusWithUnitCost: number;
  suppliersWithLeadTime: number;
}

export interface CalculationReadiness {
  level: ReadinessLevel;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  /** True when stock changed after the last calculation finished. */
  isStale: boolean;
  staleReason: string | null;
}

export interface DataReadinessResult {
  organizationId: string;
  calculatedAt: string;
  /** The single headline: can this org trust what the app is telling it? */
  overall: ReadinessLevel;
  canForecast: boolean;
  stock: StockReadiness;
  sales: SalesReadiness;
  masters: MasterReadiness;
  calculations: CalculationReadiness;
  blockers: ReadinessBlocker[];
}

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

function hoursBetween(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / MS_PER_HOUR));
}

function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / MS_PER_DAY));
}

/**
 * Builds the readiness report for one organization.
 *
 * `organizationId` must already have been derived from verified auth by the
 * caller; this engine never reads it from request input.
 */
export async function buildDataReadiness(params: {
  prisma: PrismaClient;
  organizationId: string;
  minHistoryDaysForForecast?: number;
  now?: Date;
}): Promise<DataReadinessResult> {
  const { prisma, organizationId } = params;
  const now = params.now ?? new Date();
  const minHistoryDaysRequired = params.minHistoryDaysForForecast ?? 14;

  const [
    latestSnapshot,
    positionCount,
    conflictCount,
    sourcePriorityCount,
    activeSourceCount,
    skuCount,
    warehouseCount,
    supplierCount,
    productCount,
    skusLinkedToProduct,
    skusWithUnitCost,
    suppliersWithLeadTime,
    salesBounds,
    distinctSalesDates,
    distinctSalesSkus,
    latestCalculation,
    positionWarehouses,
    positionSkus,
  ] = await Promise.all([
    prisma.inventorySnapshot.findFirst({
      where: { organizationId },
      orderBy: { snapshotAt: "desc" },
      select: { snapshotAt: true },
    }),
    prisma.reconciledInventoryPosition.count({ where: { organizationId } }),
    prisma.reconciledInventoryPosition.count({
      where: { organizationId, status: "CONFLICT_UNRESOLVED" },
    }),
    prisma.sourceOwnershipRule.count({
      where: { organizationId, datasetType: "INVENTORY_SNAPSHOT" },
    }),
    prisma.sourceSystem.count({ where: { organizationId, isActive: true } }),
    prisma.sKU.count({ where: { organizationId, isActive: true } }),
    prisma.warehouse.count({ where: { organizationId, isActive: true } }),
    prisma.supplier.count({ where: { organizationId, isActive: true } }),
    prisma.product.count({ where: { organizationId, isActive: true } }),
    prisma.sKU.count({
      where: { organizationId, isActive: true, productId: { not: null } },
    }),
    prisma.sKU.count({
      where: { organizationId, isActive: true, unitCost: { not: null } },
    }),
    prisma.supplier.count({
      where: {
        organizationId,
        isActive: true,
        defaultLeadTimeDays: { not: null },
      },
    }),
    prisma.salesDaily.aggregate({
      where: { organizationId },
      _min: { salesDate: true },
      _max: { salesDate: true },
    }),
    prisma.salesDaily.findMany({
      where: { organizationId },
      distinct: ["salesDate"],
      select: { salesDate: true },
    }),
    prisma.salesDaily.findMany({
      where: { organizationId },
      distinct: ["skuId"],
      select: { skuId: true },
    }),
    prisma.calculationRun.findFirst({
      where: { organizationId },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true, completedAt: true, status: true },
    }),
    prisma.reconciledInventoryPosition.findMany({
      where: { organizationId },
      distinct: ["warehouseId"],
      select: { warehouseId: true },
    }),
    prisma.reconciledInventoryPosition.findMany({
      where: { organizationId },
      distinct: ["skuId"],
      select: { skuId: true },
    }),
  ]);

  // ---- Stock ----------------------------------------------------------
  const lastSnapshotAt = latestSnapshot?.snapshotAt ?? null;
  const hasSourcePriority = sourcePriorityCount > 0;
  const stock: StockReadiness = {
    level:
      positionCount === 0
        ? "MISSING"
        : conflictCount > 0
          ? "PARTIAL"
          : "READY",
    lastSnapshotAt: lastSnapshotAt?.toISOString() ?? null,
    snapshotAgeHours: lastSnapshotAt ? hoursBetween(lastSnapshotAt, now) : null,
    positionCount,
    warehouseCount: positionWarehouses.length,
    skuCount: positionSkus.length,
    openConflictCount: conflictCount,
    hasSourcePriority,
    sourceSystemCount: activeSourceCount,
  };

  // ---- Sales ----------------------------------------------------------
  const firstSalesDate = salesBounds._min.salesDate ?? null;
  const lastSalesDate = salesBounds._max.salesDate ?? null;
  const daysSpanned =
    firstSalesDate && lastSalesDate
      ? daysBetween(firstSalesDate, lastSalesDate) + 1
      : null;
  const skusWithSales = distinctSalesSkus.length;

  // "Ready" means the history is both long enough AND covers most of the
  // catalogue. Long history for three of thirty-seven products is not ready,
  // and reporting it as such would hide why most of the app looks empty.
  const longEnough =
    daysSpanned !== null && daysSpanned >= minHistoryDaysRequired;
  const broadEnough = skuCount === 0 || skusWithSales >= skuCount * 0.8;

  const sales: SalesReadiness = {
    level:
      skusWithSales === 0
        ? "MISSING"
        : longEnough && broadEnough
          ? "READY"
          : "PARTIAL",
    firstSalesDate: firstSalesDate?.toISOString().slice(0, 10) ?? null,
    lastSalesDate: lastSalesDate?.toISOString().slice(0, 10) ?? null,
    daysSpanned,
    daysWithSales: distinctSalesDates.length,
    monthsSpanned: daysSpanned === null ? null : Math.floor(daysSpanned / 30),
    skusWithSales,
    totalActiveSkus: skuCount,
    skusWithoutSales: Math.max(0, skuCount - skusWithSales),
    minHistoryDaysRequired,
    freshnessGapDays: lastSalesDate ? daysBetween(lastSalesDate, now) : null,
  };

  // ---- Masters --------------------------------------------------------
  const masters: MasterReadiness = {
    level:
      skuCount === 0 || warehouseCount === 0
        ? "MISSING"
        : supplierCount === 0 || suppliersWithLeadTime === 0
          ? "PARTIAL"
          : "READY",
    skuCount,
    warehouseCount,
    supplierCount,
    productCount,
    skusLinkedToProduct,
    skusWithUnitCost,
    suppliersWithLeadTime,
  };

  // ---- Calculations ---------------------------------------------------
  const calcFinishedAt = latestCalculation?.completedAt ?? null;
  let isStale = false;
  let staleReason: string | null = null;
  if (!latestCalculation) {
    isStale = true;
    staleReason = "No calculation has ever been run for this organization.";
  } else if (calcFinishedAt && lastSnapshotAt && lastSnapshotAt > calcFinishedAt) {
    isStale = true;
    staleReason =
      "Stock was uploaded after the last calculation finished, so the numbers on screen predate your newest file.";
  }

  const calculations: CalculationReadiness = {
    level: !latestCalculation ? "MISSING" : isStale ? "PARTIAL" : "READY",
    lastRunAt: latestCalculation?.startedAt.toISOString() ?? null,
    lastRunStatus: latestCalculation?.status ?? null,
    isStale,
    staleReason,
  };

  // ---- Blockers -------------------------------------------------------
  const blockers: ReadinessBlocker[] = [];

  if (masters.skuCount === 0) {
    blockers.push({
      code: "NO_SKUS",
      title: "No products are set up yet",
      detail:
        "Upload your SKU list first. Stock and sales files are matched against it, so nothing else can be imported until it exists.",
      actionLabel: "Upload SKU list",
      actionHref: "/app/data-imports",
      severity: "BLOCKING",
    });
  }

  if (masters.warehouseCount === 0) {
    blockers.push({
      code: "NO_WAREHOUSES",
      title: "No warehouses are set up yet",
      detail:
        "Upload your warehouse list so stock can be split by location instead of pooled into one number.",
      actionLabel: "Upload warehouses",
      actionHref: "/app/data-imports",
      severity: "BLOCKING",
    });
  }

  if (stock.positionCount === 0 && masters.skuCount > 0) {
    blockers.push({
      code: "NO_STOCK",
      title: "No stock has been uploaded",
      detail:
        "Upload a stock-on-hand report to see what you are holding and where.",
      actionLabel: "Upload stock",
      actionHref: "/app/data-imports",
      severity: "BLOCKING",
    });
  }

  if (stock.openConflictCount > 0) {
    blockers.push({
      code: "STOCK_CONFLICTS",
      title: `${String(stock.openConflictCount)} stock positions are being excluded`,
      detail: hasSourcePriority
        ? `Two sources report different quantities for ${String(stock.openConflictCount)} SKU and warehouse pairs, and the current priority rules do not separate them. Resolve them to put that stock back into your totals.`
        : `Two sources report different quantities for ${String(stock.openConflictCount)} SKU and warehouse pairs. Until you say which upload wins, that stock is left out of every total rather than guessed at.`,
      actionLabel: hasSourcePriority ? "Review conflicts" : "Set source priority",
      actionHref: "/app/reconciliation",
      severity: "DEGRADED",
    });
  }

  if (calculations.isStale) {
    blockers.push({
      code: "STALE_CALCULATIONS",
      title: "The figures on screen are out of date",
      detail:
        staleReason ??
        "Recalculate to bring every page in line with your latest upload.",
      actionLabel: "Recalculate now",
      actionHref: "/app/calculations",
      severity: "DEGRADED",
    });
  }

  if (sales.skusWithSales === 0) {
    blockers.push({
      code: "NO_SALES_HISTORY",
      title: "No sales history has been uploaded",
      detail:
        "Forecasting, days of cover, reorder points and inventory health all read sales history. Upload at least three months so the app can tell a slow seller from a dead one.",
      actionLabel: "Upload sales history",
      actionHref: "/app/data-imports?tab=sales",
      severity: "BLOCKING",
    });
  } else if (
    sales.daysSpanned !== null &&
    sales.daysSpanned < minHistoryDaysRequired
  ) {
    blockers.push({
      code: "INSUFFICIENT_SALES_HISTORY",
      title: "Sales history is too short to forecast from",
      detail: `Your upload covers ${String(sales.daysSpanned)} day(s); at least ${String(minHistoryDaysRequired)} are needed before a forecast is published instead of withheld.`,
      actionLabel: "Upload more history",
      actionHref: "/app/data-imports?tab=sales",
      severity: "BLOCKING",
    });
  } else if (sales.skusWithoutSales > 0) {
    blockers.push({
      code: "PARTIAL_SALES_COVERAGE",
      title: `${String(sales.skusWithoutSales)} of ${String(sales.totalActiveSkus)} products have no sales history`,
      detail:
        "Those products are reported as having no forecast rather than as having no demand. Add them to your sales upload if they do sell.",
      actionLabel: "Upload sales history",
      actionHref: "/app/data-imports?tab=sales",
      severity: "DEGRADED",
    });
  }

  if (
    sales.freshnessGapDays !== null &&
    sales.freshnessGapDays > 45 &&
    sales.skusWithSales > 0
  ) {
    blockers.push({
      code: "STALE_SALES_HISTORY",
      title: "Sales history is stale",
      detail: `The newest sales row is ${String(sales.freshnessGapDays)} days old, so recent demand is not reflected in any forecast.`,
      actionLabel: "Upload recent sales",
      actionHref: "/app/data-imports?tab=sales",
      severity: "DEGRADED",
    });
  }

  if (masters.supplierCount === 0) {
    blockers.push({
      code: "NO_SUPPLIERS",
      title: "No suppliers are set up",
      detail:
        "Purchase suggestions need a supplier and its lead time to work out when to order.",
      actionLabel: "Upload suppliers",
      actionHref: "/app/data-imports",
      severity: "DEGRADED",
    });
  } else if (masters.suppliersWithLeadTime === 0) {
    blockers.push({
      code: "NO_SUPPLIER_LEAD_TIMES",
      title: "No supplier has a lead time",
      detail: `None of your ${String(masters.supplierCount)} suppliers has a lead time, so reorder dates cannot be worked out.`,
      actionLabel: "Add lead times",
      actionHref: "/app/suppliers",
      severity: "DEGRADED",
    });
  }

  const canForecast =
    sales.skusWithSales > 0 &&
    sales.daysSpanned !== null &&
    sales.daysSpanned >= minHistoryDaysRequired;

  const hasBlocking = blockers.some((b) => b.severity === "BLOCKING");
  const overall: ReadinessLevel = hasBlocking
    ? stock.positionCount === 0
      ? "MISSING"
      : "PARTIAL"
    : blockers.length > 0
      ? "PARTIAL"
      : "READY";

  return {
    organizationId,
    calculatedAt: now.toISOString(),
    overall,
    canForecast,
    stock,
    sales,
    masters,
    calculations,
    blockers,
  };
}
