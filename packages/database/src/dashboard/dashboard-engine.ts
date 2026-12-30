import {
  calculateAvailableStock,
  type DashboardOverviewResponse,
  type ExcessClassification,
  type PriorityBand,
  type RecommendationActionStatus,
  type RecommendationLifecycleStatus,
  type RecommendationType,
  type StockoutProjectionPoint,
  type StockoutRiskItem,
  type StockoutRiskLabel,
} from "@aii/shared";
import type { PrismaClient } from "../index.js";
import { buildSalesTrend } from "./sales-trend.js";

function toNum(val: { toNumber(): number } | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function parseStartOfDay(iso: string): Date {
  const datePart = iso.slice(0, 10);
  return new Date(`${datePart}T00:00:00.000Z`);
}

function parseEndOfDay(iso: string): Date {
  const datePart = iso.slice(0, 10);
  return new Date(`${datePart}T23:59:59.999Z`);
}

export interface DashboardFilterParams {
  startDate?: string;
  endDate?: string;
  warehouseId?: string;
  categoryId?: string;
  skuId?: string;
  channel?: string;
  recommendationStatus?: RecommendationLifecycleStatus;
  page?: number;
  pageSize?: number;
}

const RISK_SORT_RANK: Record<StockoutRiskLabel, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  UNAVAILABLE: 3,
  HEALTHY: 4,
};

/**
 * Aggregates real PostgreSQL data across inventory positions, stockout snapshots,
 * purchase orders, stock transfers, excess exposure, supplier alerts, recommendations,
 * and data-quality diagnostics for the active tenant organization.
 */
export async function buildMainDecisionDashboard(params: {
  prisma: PrismaClient;
  organizationId: string;
  filters?: DashboardFilterParams;
  asOfDate?: Date;
}): Promise<DashboardOverviewResponse> {
  const { prisma, organizationId, filters = {}, asOfDate = new Date() } = params;

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, filters.pageSize ?? 10));

  const startDateObj = filters.startDate ? parseStartOfDay(filters.startDate) : null;
  const endDateObj = filters.endDate ? parseEndOfDay(filters.endDate) : null;

  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
  });

  // 1. Load organization-scoped master scope & optional channel SKU set
  const [warehouses, skus, channelSales] = await Promise.all([
    prisma.warehouse.findMany({
      where: {
        organizationId,
        isActive: true,
        ...(filters.warehouseId ? { id: filters.warehouseId } : {}),
      },
      orderBy: [{ code: "asc" }],
    }),
    prisma.sKU.findMany({
      where: {
        organizationId,
        isActive: true,
        ...(filters.skuId ? { id: filters.skuId } : {}),
        ...(filters.categoryId ? { product: { categoryId: filters.categoryId } } : {}),
      },
      include: {
        product: {
          select: {
            name: true,
            categoryId: true,
            category: { select: { name: true } },
          },
        },
      },
      orderBy: [{ skuCode: "asc" }],
    }),
    prisma.salesDaily.findMany({
      where: {
        organizationId,
        ...(filters.channel ? { channel: filters.channel } : {}),
        ...(startDateObj || endDateObj
          ? {
              salesDate: {
                ...(startDateObj ? { gte: startDateObj } : {}),
                ...(endDateObj ? { lte: endDateObj } : {}),
              },
            }
          : {}),
      },
      select: {
        skuId: true,
        warehouseId: true,
        salesDate: true,
        channel: true,
        // Carried for the demand trend. The rows are already loaded and
        // already scoped by organization, channel and date, so the series
        // costs one more column rather than one more round trip.
        unitsSold: true,
      },
      orderBy: { salesDate: "desc" },
    }),
  ]);

  const warehouseMap = new Map(warehouses.map((w) => [w.id, w]));
  const scopedWarehouseIds = new Set(warehouses.map((w) => w.id));

  let channelSkuIds: Set<string> | null = null;
  if (filters.channel) {
    channelSkuIds = new Set(
      channelSales
        .filter(
          (s) =>
            !filters.warehouseId || s.warehouseId === null || s.warehouseId === filters.warehouseId,
        )
        .map((s) => s.skuId),
    );
  }

  const scopedSkus = skus.filter((s) => channelSkuIds === null || channelSkuIds.has(s.id));
  const skuMap = new Map(scopedSkus.map((s) => [s.id, s]));
  const scopedSkuIds = new Set(scopedSkus.map((s) => s.id));

  // Track latest sales date inside the filtered scope
  let latestSalesDate: string | null = null;
  for (const s of channelSales) {
    if (!scopedSkuIds.has(s.skuId)) continue;
    if (s.warehouseId && filters.warehouseId && s.warehouseId !== filters.warehouseId) {
      continue;
    }
    const iso = s.salesDate.toISOString().slice(0, 10);
    if (!latestSalesDate || iso > latestSalesDate) {
      latestSalesDate = iso;
    }
  }

  // Demand over time, from the same rows and the same scope. The arithmetic
  // lives in its own module so it can be tested without a database.
  const salesTrend = buildSalesTrend({
    rows: channelSales,
    scopedSkuIds,
    warehouseId: filters.warehouseId ?? null,
  });

  const dateFilterTimestamp =
    startDateObj || endDateObj
      ? {
          ...(startDateObj ? { gte: startDateObj } : {}),
          ...(endDateObj ? { lte: endDateObj } : {}),
        }
      : undefined;

  const openRecStatuses: RecommendationLifecycleStatus[] = filters.recommendationStatus
    ? [filters.recommendationStatus]
    : ["NEW", "UNDER_REVIEW", "EDITED", "APPROVED", "IN_PROGRESS"];

  // 2. Load tenant-scoped operational tables in parallel
  const [
    reconciledPositions,
    snapshotItems,
    calcResults,
    stockoutSnaps,
    excessSnaps,
    supplierSkus,
    purchaseOrders,
    stockTransfers,
    recommendations,
    recentActions,
    alerts,
    openConflictsCount,
    importJobsWithErrorsCount,
    latestCalcRun,
    snapshotsInScope,
  ] = await Promise.all([
    prisma.reconciledInventoryPosition.findMany({
      where: {
        organizationId,
        ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(filters.skuId ? { skuId: filters.skuId } : {}),
      },
    }),
    prisma.inventorySnapshotItem.findMany({
      where: {
        organizationId,
        ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(filters.skuId ? { skuId: filters.skuId } : {}),
        ...(dateFilterTimestamp ? { snapshot: { snapshotAt: dateFilterTimestamp } } : {}),
      },
      include: {
        snapshot: { select: { id: true, snapshotAt: true } },
      },
      orderBy: [{ snapshot: { snapshotAt: "desc" } }, { createdAt: "desc" }],
    }),
    prisma.inventoryCalculationResult.findMany({
      where: {
        organizationId,
        ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(filters.skuId ? { skuId: filters.skuId } : {}),
      },
    }),
    prisma.stockoutRiskSnapshot.findMany({
      where: {
        organizationId,
        ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(filters.skuId ? { skuId: filters.skuId } : {}),
        ...(dateFilterTimestamp ? { calculatedAt: dateFilterTimestamp } : {}),
      },
    }),
    prisma.excessInventorySnapshot.findMany({
      where: {
        organizationId,
        ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(filters.skuId ? { skuId: filters.skuId } : {}),
        ...(dateFilterTimestamp ? { calculatedAt: dateFilterTimestamp } : {}),
      },
    }),
    prisma.supplierSKU.findMany({
      where: {
        organizationId,
        isActive: true,
        supplier: { isActive: true },
        ...(filters.skuId ? { skuId: filters.skuId } : {}),
      },
      include: {
        supplier: { select: { id: true, name: true, currencyCode: true } },
      },
      orderBy: [{ isPrimary: "desc" }, { unitCost: "asc" }],
    }),
    prisma.purchaseOrder.findMany({
      where: {
        organizationId,
        status: { in: ["UNCONFIRMED", "CONFIRMED", "PARTIALLY_RECEIVED"] },
        ...(filters.warehouseId ? { destinationWarehouseId: filters.warehouseId } : {}),
        ...(dateFilterTimestamp ? { orderDate: dateFilterTimestamp } : {}),
      },
      include: {
        supplier: { select: { name: true } },
        destinationWarehouse: { select: { code: true } },
        items: true,
      },
      orderBy: [{ expectedDeliveryDate: "asc" }, { orderDate: "desc" }],
    }),
    prisma.stockTransfer.findMany({
      where: {
        organizationId,
        status: { in: ["RECOMMENDED", "APPROVED", "IN_TRANSIT"] },
        ...(filters.warehouseId
          ? {
              OR: [
                { sourceWarehouseId: filters.warehouseId },
                { destinationWarehouseId: filters.warehouseId },
              ],
            }
          : {}),
        ...(dateFilterTimestamp ? { requestedAt: dateFilterTimestamp } : {}),
      },
      include: {
        items: true,
      },
    }),
    prisma.recommendation.findMany({
      where: {
        organizationId,
        isLatest: true,
        lifecycleStatus: { in: openRecStatuses },
        ...(filters.warehouseId
          ? {
              OR: [
                { warehouseId: filters.warehouseId },
                { sourceWarehouseId: filters.warehouseId },
              ],
            }
          : {}),
        ...(filters.skuId ? { skuId: filters.skuId } : {}),
        ...(dateFilterTimestamp ? { calculatedAt: dateFilterTimestamp } : {}),
      },
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        supplier: { select: { name: true } },
      },
      orderBy: [{ priorityScore: "desc" }, { calculatedAt: "desc" }],
    }),
    prisma.recommendationAction.findMany({
      where: {
        organizationId,
        ...(dateFilterTimestamp ? { actedAt: dateFilterTimestamp } : {}),
        ...(filters.warehouseId || filters.skuId || filters.recommendationStatus
          ? {
              recommendation: {
                ...(filters.warehouseId
                  ? {
                      OR: [
                        { warehouseId: filters.warehouseId },
                        { sourceWarehouseId: filters.warehouseId },
                      ],
                    }
                  : {}),
                ...(filters.skuId ? { skuId: filters.skuId } : {}),
                ...(filters.recommendationStatus
                  ? { lifecycleStatus: filters.recommendationStatus }
                  : {}),
              },
            }
          : {}),
      },
      include: {
        actorUser: { select: { fullName: true } },
        recommendation: {
          select: {
            id: true,
            summary: true,
            type: true,
            skuId: true,
          },
        },
      },
      orderBy: { actedAt: "desc" },
      take: 40,
    }),
    prisma.inventoryAlert.findMany({
      where: {
        organizationId,
        status: "OPEN",
        ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(filters.skuId ? { skuId: filters.skuId } : {}),
        ...(dateFilterTimestamp ? { createdAt: dateFilterTimestamp } : {}),
      },
      include: {
        warehouse: { select: { code: true } },
        sku: { select: { id: true, skuCode: true } },
      },
      orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
      take: 30,
    }),
    prisma.reconciliationConflict.count({
      where: {
        organizationId,
        status: "OPEN",
        ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(filters.skuId ? { skuId: filters.skuId } : {}),
      },
    }),
    prisma.importJob.count({
      where: {
        organizationId,
        status: { in: ["COMPLETED_WITH_ERRORS", "FAILED"] },
        ...(dateFilterTimestamp ? { createdAt: dateFilterTimestamp } : {}),
      },
    }),
    prisma.calculationRun.findFirst({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      select: { completedAt: true, startedAt: true, createdAt: true },
    }),
    prisma.inventorySnapshot.findMany({
      where: {
        organizationId,
        ...(dateFilterTimestamp ? { snapshotAt: dateFilterTimestamp } : {}),
      },
      select: { snapshotAt: true },
      orderBy: { snapshotAt: "desc" },
    }),
  ]);

  // Helper to check if SKU matches category/channel/skuId filters
  const matchesSkuScope = (id: string | null | undefined): boolean => {
    if (!id) {
      return !filters.skuId && !filters.categoryId && !filters.channel;
    }
    return scopedSkuIds.has(id);
  };

  // Build latest snapshot item map per (skuId:warehouseId) within filter window
  const latestSnapshotByPair = new Map<string, (typeof snapshotItems)[number]>();
  for (const item of snapshotItems) {
    if (!scopedWarehouseIds.has(item.warehouseId)) continue;
    if (!scopedSkuIds.has(item.skuId)) continue;
    const key = `${item.skuId}:${item.warehouseId}`;
    if (!latestSnapshotByPair.has(key)) {
      latestSnapshotByPair.set(key, item);
    }
  }

  const calcByPair = new Map(calcResults.map((c) => [`${c.skuId}:${c.warehouseId}`, c]));

  // Best verified unit cost per SKU in org currency (without inventing cost)
  const fallbackSupplierCostBySku = new Map<string, number>();
  for (const ss of supplierSkus) {
    if (fallbackSupplierCostBySku.has(ss.skuId)) continue;
    if (ss.currencyCode !== org.currencyCode) continue;
    const c = toNum(ss.unitCost);
    if (c !== null && c >= 0) {
      fallbackSupplierCostBySku.set(ss.skuId, c);
    }
  }

  const resolveUnitCost = (skuId: string, pairKey: string): number | null => {
    const calcCost = toNum(calcByPair.get(pairKey)?.unitCost);
    if (calcCost !== null) return calcCost;
    const snapCost = toNum(latestSnapshotByPair.get(pairKey)?.unitCost);
    if (snapCost !== null) return snapCost;
    const skuCost = toNum(skuMap.get(skuId)?.unitCost);
    if (skuCost !== null) return skuCost;
    return fallbackSupplierCostBySku.get(skuId) ?? null;
  };

  // Build deduplicated authoritative physical stock positions per (skuId, warehouseId)
  type NormalizedPosition = {
    skuId: string;
    warehouseId: string;
    onHandQty: number | null;
    availableQty: number | null;
    unitCost: number | null;
    snapshotAt: Date;
  };

  const positionMap = new Map<string, NormalizedPosition>();
  const hasDateBound = Boolean(startDateObj || endDateObj);

  const upsertNormalizedPosition = (
    key: string,
    rec: {
      skuId: string;
      warehouseId: string;
      onHandQty: number | null;
      reservedQty: number | null;
      damagedQty: number | null;
      blockedQty: number | null;
      availableQty: number | null;
    },
    snapshotAt: Date,
  ) => {
    if (positionMap.has(key)) return;
    const calcAvailable =
      rec.availableQty !== null
        ? rec.availableQty
        : rec.onHandQty !== null
          ? (calculateAvailableStock({
              onHandQty: rec.onHandQty,
              reservedQty: rec.reservedQty,
              damagedQty: rec.damagedQty,
              blockedQty: rec.blockedQty,
              reportedAvailableQty: rec.availableQty,
              inTransitQty: null,
              asOfDate: snapshotAt.toISOString(),
              snapshotAt: snapshotAt.toISOString(),
            }).value?.availableQty ?? null)
          : null;
    positionMap.set(key, {
      skuId: rec.skuId,
      warehouseId: rec.warehouseId,
      onHandQty: rec.onHandQty,
      availableQty: calcAvailable,
      unitCost: resolveUnitCost(rec.skuId, key),
      snapshotAt,
    });
  };

  // Add snapshot items first when a date range filter is active so point-in-time snapshots reflect that period;
  // otherwise prefer the authoritative reconciled position per (skuId, warehouseId) so overlapping stock is never summed twice.
  if (hasDateBound) {
    for (const [key, item] of latestSnapshotByPair.entries()) {
      upsertNormalizedPosition(key, item, item.snapshot.snapshotAt);
    }
  }

  for (const r of reconciledPositions) {
    if (!scopedWarehouseIds.has(r.warehouseId)) continue;
    if (!scopedSkuIds.has(r.skuId)) continue;
    if (hasDateBound) {
      if (startDateObj && r.reconciledAt < startDateObj) continue;
      if (endDateObj && r.reconciledAt > endDateObj) continue;
    }
    upsertNormalizedPosition(`${r.skuId}:${r.warehouseId}`, r, r.reconciledAt);
  }

  // Fallback for snapshot items not yet reconciled
  for (const [key, item] of latestSnapshotByPair.entries()) {
    upsertNormalizedPosition(key, item, item.snapshot.snapshotAt);
  }

  const positions = Array.from(positionMap.values());

  // Aggregate physical inventory & value metrics
  let totalInventoryUnits = 0;
  let availableInventoryUnits = 0;
  let valuedInventoryPositionsCount = 0;
  let missingCostInventoryPositionsCount = 0;
  const missingCostSkuIds = new Set<string>();
  let rawInventoryValueSum = 0;

  for (const p of positions) {
    const qtyForTotal = p.onHandQty ?? p.availableQty;
    if (qtyForTotal !== null) {
      totalInventoryUnits += qtyForTotal;
    }
    if (p.availableQty !== null) {
      availableInventoryUnits += p.availableQty;
    }
    if (qtyForTotal !== null && p.unitCost !== null) {
      valuedInventoryPositionsCount++;
      rawInventoryValueSum += qtyForTotal * p.unitCost;
    } else if (qtyForTotal !== null) {
      missingCostInventoryPositionsCount++;
      missingCostSkuIds.add(p.skuId);
    }
  }

  const totalInventoryPositionsCount = positions.length;
  const totalInventoryValue =
    totalInventoryPositionsCount > 0 &&
    valuedInventoryPositionsCount > 0 &&
    valuedInventoryPositionsCount * 2 >= totalInventoryPositionsCount
      ? round2(rawInventoryValueSum)
      : null;

  // 3. Filter StockoutRiskSnapshots & ExcessInventorySnapshots strictly within scope
  const filteredStockouts = stockoutSnaps.filter(
    (s) => scopedWarehouseIds.has(s.warehouseId) && scopedSkuIds.has(s.skuId),
  );
  const filteredExcess = excessSnaps.filter(
    (e) => scopedWarehouseIds.has(e.warehouseId) && scopedSkuIds.has(e.skuId),
  );

  // Inventory health distribution (strictly 1 bucket per stockout-risk position; no double count)
  const healthMap = new Map<string, { count: number; units: number }>([
    ["CRITICAL", { count: 0, units: 0 }],
    ["HIGH", { count: 0, units: 0 }],
    ["MEDIUM", { count: 0, units: 0 }],
    ["HEALTHY", { count: 0, units: 0 }],
    ["UNAVAILABLE", { count: 0, units: 0 }],
  ]);

  const criticalSkuIds = new Set<string>();
  const atRiskSkuIds = new Set<string>();
  let stockCoverAvailNumerator = 0;
  let stockCoverDemandDenominator = 0;
  let stockCoverIncludedPositions = 0;
  let stockCoverExcludedPositions = 0;
  let missingSalesHistoryPositionsCount = 0;

  for (const s of filteredStockouts) {
    const bucket = healthMap.get(s.riskLabel) ?? { count: 0, units: 0 };
    bucket.count += 1;
    bucket.units += s.availableQty ?? 0;
    healthMap.set(s.riskLabel, bucket);

    if (s.riskLabel === "CRITICAL") {
      criticalSkuIds.add(s.skuId);
      atRiskSkuIds.add(s.skuId);
    } else if (s.riskLabel === "HIGH") {
      atRiskSkuIds.add(s.skuId);
    }

    const dailyDemand = toNum(s.forecastDailyDemand);
    if (s.availableQty !== null && dailyDemand !== null && dailyDemand > 0) {
      stockCoverAvailNumerator += s.availableQty;
      stockCoverDemandDenominator += dailyDemand;
      stockCoverIncludedPositions++;
    } else {
      stockCoverExcludedPositions++;
    }

    if (s.riskLabel === "UNAVAILABLE") {
      missingSalesHistoryPositionsCount++;
    }
  }

  // Fallback cover from calcResults if stockout analysis has not been run yet
  if (filteredStockouts.length === 0 && calcResults.length > 0) {
    for (const c of calcResults) {
      if (!scopedWarehouseIds.has(c.warehouseId) || !scopedSkuIds.has(c.skuId)) {
        continue;
      }
      const dailyDemand = toNum(c.forecastDailyDemand);
      if (c.availableQty !== null && dailyDemand !== null && dailyDemand > 0) {
        stockCoverAvailNumerator += c.availableQty;
        stockCoverDemandDenominator += dailyDemand;
        stockCoverIncludedPositions++;
      } else {
        stockCoverExcludedPositions++;
      }
    }
  }

  const averageStockCoverDays =
    stockCoverIncludedPositions > 0 && stockCoverDemandDenominator > 0
      ? round2(stockCoverAvailNumerator / stockCoverDemandDenominator)
      : null;

  // Excess exposure & value calculation (explicit missing-cost handling)
  let totalExcessUnits = 0;
  let valuedExcessCount = 0;
  let missingCostExcessCount = 0;
  let rawExcessValueSum = 0;
  const excessRowsWithUnits = filteredExcess.filter(
    (e) => e.isExcess || (toNum(e.excessUnits) ?? 0) > 0,
  );
  const valuedHealthyExcessCount = filteredExcess.filter((e) => toNum(e.unitCost) !== null).length;

  for (const e of filteredExcess) {
    const exUnits = toNum(e.excessUnits) ?? 0;
    totalExcessUnits += exUnits;
    if (exUnits > 0) {
      const exVal = toNum(e.excessValueAmount);
      if (exVal !== null) {
        valuedExcessCount++;
        rawExcessValueSum += exVal;
      } else {
        missingCostExcessCount++;
      }
    }
    if (e.classification === "MISSING_SALES_HISTORY" && filteredStockouts.length === 0) {
      missingSalesHistoryPositionsCount++;
    }
  }

  const excessInventoryValue =
    filteredExcess.length === 0
      ? null
      : excessRowsWithUnits.length === 0
        ? valuedHealthyExcessCount * 2 >= filteredExcess.length && valuedHealthyExcessCount > 0
          ? 0
          : null
        : valuedExcessCount > 0 && valuedExcessCount * 2 >= excessRowsWithUnits.length
          ? round2(rawExcessValueSum)
          : null;

  // 4. Open POs & Pending Transfers (strictly matching SKU/warehouse/category filters)
  let openPurchaseOrdersCount = 0;
  let openPurchaseOrderUnits = 0;
  const supplierAndInboundWarnings: DashboardOverviewResponse["supplierAndInboundWarnings"] = [];

  for (const po of purchaseOrders) {
    if (!scopedWarehouseIds.has(po.destinationWarehouseId)) continue;
    const matchingItems = po.items.filter((item) => matchesSkuScope(item.skuId));
    if (matchingItems.length === 0) continue;

    let remainingPoUnits = 0;
    for (const item of matchingItems) {
      remainingPoUnits += Math.max(0, item.orderedQty - item.receivedQty - item.cancelledQty);
    }
    if (remainingPoUnits <= 0 && po.items.length > 0) continue;

    openPurchaseOrdersCount++;
    openPurchaseOrderUnits += remainingPoUnits;

    // Supplier/inbound warnings
    if (po.expectedDeliveryDate && po.expectedDeliveryDate < asOfDate) {
      supplierAndInboundWarnings.push({
        id: `overdue-po-${po.id}`,
        kind: "OVERDUE_PO",
        severity: "CRITICAL",
        referenceNumber: po.poNumber,
        message: `Overdue PO (${po.supplier.name}): expected ${po.expectedDeliveryDate.toISOString().slice(0, 10)}, ${remainingPoUnits} units still open.`,
        warehouseCode: po.destinationWarehouse.code,
        skuCode:
          matchingItems.length === 1
            ? (skuMap.get(matchingItems[0]!.skuId)?.skuCode ?? null)
            : null,
      });
    } else if (po.status === "UNCONFIRMED") {
      supplierAndInboundWarnings.push({
        id: `unconfirmed-po-${po.id}`,
        kind: "UNCONFIRMED_URGENT_PO",
        severity: "HIGH",
        referenceNumber: po.poNumber,
        message: `Unconfirmed PO (${po.supplier.name}) for ${remainingPoUnits} units awaiting supplier confirmation.`,
        warehouseCode: po.destinationWarehouse.code,
        skuCode:
          matchingItems.length === 1
            ? (skuMap.get(matchingItems[0]!.skuId)?.skuCode ?? null)
            : null,
      });
    }
  }

  for (const alert of alerts) {
    if (alert.warehouseId && !scopedWarehouseIds.has(alert.warehouseId)) continue;
    if (alert.skuId && !scopedSkuIds.has(alert.skuId)) continue;
    supplierAndInboundWarnings.push({
      id: alert.id,
      kind: "ALERT",
      severity: alert.severity as PriorityBand,
      referenceNumber: alert.alertType,
      message: alert.message,
      warehouseCode: alert.warehouse?.code ?? null,
      skuCode: alert.sku?.skuCode ?? null,
    });
  }

  let pendingTransfersCount = 0;
  let pendingTransferUnits = 0;
  for (const tr of stockTransfers) {
    if (
      filters.warehouseId &&
      tr.sourceWarehouseId !== filters.warehouseId &&
      tr.destinationWarehouseId !== filters.warehouseId
    ) {
      continue;
    }
    const matchingItems = tr.items.filter((item) => matchesSkuScope(item.skuId));
    if (matchingItems.length === 0) continue;

    pendingTransfersCount++;
    for (const item of matchingItems) {
      pendingTransferUnits +=
        tr.status === "IN_TRANSIT"
          ? Math.max(0, item.shippedQty - item.receivedQty)
          : item.requestedQty;
    }
  }

  // 5. Scoped recommendations & purchase recommendations
  const scopedRecommendations = recommendations.filter((r) => {
    if (filters.warehouseId) {
      const whMatch =
        r.warehouseId === filters.warehouseId || r.sourceWarehouseId === filters.warehouseId;
      if (!whMatch) return false;
    }
    return matchesSkuScope(r.skuId);
  });

  const purchaseRecs = scopedRecommendations.filter(
    (r) => r.type === "PURCHASE_ORDER" && r.skuId && r.warehouseId,
  );

  // 6. Warehouse comparison breakdown
  const warehouseComparison: DashboardOverviewResponse["warehouseComparison"] = warehouses.map(
    (w) => {
      const wPositions = positions.filter((p) => p.warehouseId === w.id);
      const wOnHand = wPositions.reduce((acc, p) => acc + (p.onHandQty ?? p.availableQty ?? 0), 0);
      const wAvail = wPositions.reduce((acc, p) => acc + (p.availableQty ?? 0), 0);
      const wValuedPositions = wPositions.filter(
        (p) => (p.onHandQty ?? p.availableQty) !== null && p.unitCost !== null,
      );
      const wValue =
        wPositions.length > 0 &&
        wValuedPositions.length > 0 &&
        wValuedPositions.length * 2 >= wPositions.length
          ? round2(
              wValuedPositions.reduce(
                (acc, p) => acc + (p.onHandQty ?? p.availableQty ?? 0) * (p.unitCost ?? 0),
                0,
              ),
            )
          : null;

      const wStockouts = filteredStockouts.filter((s) => s.warehouseId === w.id);
      const wCrit = new Set(
        wStockouts.filter((s) => s.riskLabel === "CRITICAL").map((s) => s.skuId),
      ).size;
      const wAtRisk = new Set(
        wStockouts
          .filter((s) => s.riskLabel === "CRITICAL" || s.riskLabel === "HIGH")
          .map((s) => s.skuId),
      ).size;

      let wCovNum = 0;
      let wCovDen = 0;
      for (const s of wStockouts) {
        const d = toNum(s.forecastDailyDemand);
        if (s.availableQty !== null && d !== null && d > 0) {
          wCovNum += s.availableQty;
          wCovDen += d;
        }
      }

      const wExcess = filteredExcess.filter((e) => e.warehouseId === w.id);
      const wExWithUnits = wExcess.filter((e) => e.isExcess || (toNum(e.excessUnits) ?? 0) > 0);
      const wExValued = wExWithUnits.filter((e) => toNum(e.excessValueAmount) !== null);
      const wExValue =
        wExcess.length === 0
          ? null
          : wExWithUnits.length === 0
            ? wExcess.filter((e) => toNum(e.unitCost) !== null).length * 2 >= wExcess.length &&
              wExcess.filter((e) => toNum(e.unitCost) !== null).length > 0
              ? 0
              : null
            : wExValued.length > 0 && wExValued.length * 2 >= wExWithUnits.length
              ? round2(wExValued.reduce((acc, e) => acc + (toNum(e.excessValueAmount) ?? 0), 0))
              : null;

      return {
        warehouseId: w.id,
        warehouseCode: w.code,
        warehouseName: w.name,
        onHandUnits: wOnHand,
        availableUnits: wAvail,
        inventoryValue: wValue,
        criticalSkuCount: wCrit,
        atRiskSkuCount: wAtRisk,
        excessValue: wExValue,
        stockCoverDays: wCovDen > 0 ? round2(wCovNum / wCovDen) : null,
      };
    },
  );

  // 7. Critical stockout decisions (paginated)
  const prioritizedStockouts = [...filteredStockouts].sort((a, b) => {
    const rDiff = RISK_SORT_RANK[a.riskLabel] - RISK_SORT_RANK[b.riskLabel];
    if (rDiff !== 0) return rDiff;
    const dA = a.daysUntilStockout ?? 99999;
    const dB = b.daysUntilStockout ?? 99999;
    if (dA !== dB) return dA - dB;
    return (toNum(a.simpleStockCoverDays) ?? 99999) - (toNum(b.simpleStockCoverDays) ?? 99999);
  });

  const actionFocusStockouts = prioritizedStockouts.filter(
    (s) =>
      s.riskLabel === "CRITICAL" ||
      s.riskLabel === "HIGH" ||
      s.riskLabel === "MEDIUM" ||
      s.riskLabel === "UNAVAILABLE",
  );
  const totalCriticalStockoutItems = actionFocusStockouts.length;
  const pagedStockouts = actionFocusStockouts
    .slice((page - 1) * pageSize, page * pageSize)
    .map((s): StockoutRiskItem => {
      const sku = skuMap.get(s.skuId);
      const wh = warehouseMap.get(s.warehouseId);
      return {
        id: s.id,
        skuId: s.skuId,
        skuCode: sku?.skuCode ?? "",
        skuName: sku?.name ?? "",
        categoryId: sku?.product?.categoryId ?? null,
        categoryName: sku?.product?.category?.name ?? null,
        warehouseId: s.warehouseId,
        warehouseCode: wh?.code ?? "",
        warehouseName: wh?.name ?? "",
        riskLabel: s.riskLabel as StockoutRiskLabel,
        availableQty: s.availableQty,
        eligibleInboundQty: s.eligibleInboundQty,
        forecastMethod: s.forecastMethod,
        forecastDailyDemand: toNum(s.forecastDailyDemand),
        simpleStockCoverDays: toNum(s.simpleStockCoverDays),
        timePhasedStockoutDate: s.timePhasedStockoutDate
          ? s.timePhasedStockoutDate.toISOString().slice(0, 10)
          : null,
        daysUntilStockout: s.daysUntilStockout,
        firstShortageBeforeInbound: s.firstShortageBeforeInbound,
        supplierLeadTimeDays: s.supplierLeadTimeDays,
        feasibleReplenishmentDate: s.feasibleReplenishmentDate
          ? s.feasibleReplenishmentDate.toISOString().slice(0, 10)
          : null,
        reorderPointQty: toNum(s.reorderPointQty),
        highRiskThresholdQty: toNum(s.highRiskThresholdQty),
        planningHorizonDays: s.planningHorizonDays,
        latestInventoryAt: s.latestInventoryAt ? s.latestInventoryAt.toISOString() : null,
        latestSalesDate: s.latestSalesDate ? s.latestSalesDate.toISOString().slice(0, 10) : null,
        projectedCurve: (Array.isArray(s.projectedCurveJson)
          ? s.projectedCurveJson
          : []) as unknown as StockoutProjectionPoint[],
        thresholdExplanation: s.thresholdExplanation,
        warnings: (Array.isArray(s.warningsJson) ? s.warningsJson : []) as Array<{
          code: string;
          message: string;
        }>,
        calculatedAt: s.calculatedAt.toISOString(),
      };
    });

  // 8. Top excess exposure items
  const topExcessItems = [...excessRowsWithUnits]
    .sort((a, b) => {
      const vA = toNum(a.excessValueAmount) ?? -1;
      const vB = toNum(b.excessValueAmount) ?? -1;
      if (vB !== vA) return vB - vA;
      return (toNum(b.excessUnits) ?? 0) - (toNum(a.excessUnits) ?? 0);
    })
    .slice(0, 8)
    .map((e) => {
      const sku = skuMap.get(e.skuId);
      const wh = warehouseMap.get(e.warehouseId);
      return {
        id: e.id,
        skuId: e.skuId,
        skuCode: sku?.skuCode ?? "",
        skuName: sku?.name ?? "",
        warehouseCode: wh?.code ?? "",
        warehouseName: wh?.name ?? "",
        excessUnits: toNum(e.excessUnits),
        excessValueAmount: toNum(e.excessValueAmount),
        classification: e.classification as ExcessClassification,
        currencyCode: e.currencyCode,
      };
    });

  // 9. Recent recommendation actions matching scope
  const filteredActions = recentActions
    .filter((a) => matchesSkuScope(a.recommendation.skuId))
    .slice(0, 10)
    .map((a) => ({
      id: a.id,
      recommendationId: a.recommendation.id,
      recommendationSummary: a.recommendation.summary,
      recommendationType: a.recommendation.type as RecommendationType,
      status: a.status as RecommendationActionStatus,
      actorName: a.actorUser?.fullName ?? null,
      note: a.note,
      actedAt: a.actedAt.toISOString(),
    }));

  // 10. Data freshness & actionable quality warnings
  const latestInventorySnapshotAt =
    snapshotsInScope.length > 0 ? snapshotsInScope[0]!.snapshotAt.toISOString() : null;
  const oldestInventorySnapshotAt =
    snapshotsInScope.length > 0
      ? snapshotsInScope[snapshotsInScope.length - 1]!.snapshotAt.toISOString()
      : null;

  const qualityWarnings: Array<{ code: string; message: string; href: string }> = [];
  if (totalInventoryPositionsCount === 0) {
    qualityWarnings.push({
      code: "NO_INVENTORY_POSITIONS",
      message:
        "No inventory positions found for the current filters. Upload an inventory snapshot and run reconciliation.",
      href: "/app/data-imports",
    });
  }
  if (openConflictsCount > 0) {
    qualityWarnings.push({
      code: "OPEN_RECONCILIATION_CONFLICTS",
      message: `${openConflictsCount} unresolved source stock conflict(s) require manual confirmation or source precedence rules.`,
      href: "/app/reconciliation",
    });
  }
  if (importJobsWithErrorsCount > 0) {
    qualityWarnings.push({
      code: "IMPORTS_WITH_ERRORS",
      message: `${importJobsWithErrorsCount} recent data import job(s) contain invalid or unmapped rows.`,
      href: "/app/data-imports",
    });
  }
  if (missingCostSkuIds.size > 0) {
    qualityWarnings.push({
      code: "MISSING_UNIT_COSTS",
      message: `${missingCostSkuIds.size} SKU(s) lack verified unit cost; monetary inventory/excess values are marked unavailable rather than approximated.`,
      href: "/app/inventory/skus",
    });
  }
  if (missingSalesHistoryPositionsCount > 0) {
    qualityWarnings.push({
      code: "INSUFFICIENT_SALES_HISTORY",
      message: `${missingSalesHistoryPositionsCount} SKU-warehouse position(s) lack sufficient sales history for confident forecasting.`,
      href: "/app/stockout-intelligence",
    });
  }

  return {
    currencyCode: org.currencyCode,
    filtersApplied: {
      startDate: filters.startDate ?? null,
      endDate: filters.endDate ?? null,
      warehouseId: filters.warehouseId ?? null,
      categoryId: filters.categoryId ?? null,
      skuId: filters.skuId ?? null,
      channel: filters.channel ?? null,
      recommendationStatus: filters.recommendationStatus ?? null,
    },
    aggregationMethodology: {
      totalInventoryValue:
        "Sum of ((onHandQty ?? availableQty) * verified unit cost) across distinct (SKU, warehouse) positions having verified cost, shown only when >= 50% of inventory positions have verified unit cost; otherwise returned as null.",
      excessInventoryValue:
        "Sum of verified ExcessInventorySnapshot.excessValueAmount (excess units * verified unit cost), shown only when >= 50% of excess positions have valid cost basis; never invents values for missing-cost items.",
      averageStockCover:
        "Demand-weighted aggregate = sum(available units across positions with forecastDailyDemand > 0) / sum(forecastDailyDemand across those positions). Missing-demand and zero-demand positions are excluded and counted in stockCoverExcludedPositions.",
    },
    kpis: {
      totalInventoryUnits,
      availableInventoryUnits,
      totalInventoryValue,
      valuedInventoryPositionsCount,
      totalInventoryPositionsCount,
      missingCostInventoryPositionsCount,
      criticalStockoutSkusCount: criticalSkuIds.size,
      atRiskSkusCount: atRiskSkuIds.size,
      excessInventoryValue,
      missingCostExcessCount,
      averageStockCoverDays,
      averageStockCoverMethod: "DEMAND_WEIGHTED_COVER",
      stockCoverIncludedPositions,
      stockCoverExcludedPositions,
      openPurchaseOrdersCount,
      openPurchaseOrderUnits,
      pendingTransfersCount,
      pendingTransferUnits,
      pendingRecommendationsCount: scopedRecommendations.length,
    },
    inventoryHealthDistribution: Array.from(healthMap.entries()).map(([status, v]) => ({
      status,
      count: v.count,
      units: v.units,
    })),
    warehouseComparison,
    criticalStockoutDecisions: {
      items: pagedStockouts,
      total: totalCriticalStockoutItems,
      page,
      pageSize,
    },
    purchaseRecommendations: {
      items: purchaseRecs.slice(0, 10).map((r) => ({
        id: r.id,
        skuId: r.skuId!,
        skuCode: r.sku?.skuCode ?? "",
        skuName: r.sku?.name ?? "",
        warehouseCode: r.warehouse?.code ?? "",
        warehouseName: r.warehouse?.name ?? "",
        supplierName: r.supplier?.name ?? null,
        recommendedQty: r.editedQty ?? r.recommendedQty ?? 0,
        estimatedValue: toNum(r.financialImpactAmount),
        currencyCode: r.currencyCode,
        priorityBand: r.priorityBand as PriorityBand,
        lifecycleStatus: r.lifecycleStatus as RecommendationLifecycleStatus,
      })),
      total: purchaseRecs.length,
    },
    excessInventoryExposure: {
      totalExcessUnits: round4(totalExcessUnits),
      totalExcessValue: excessInventoryValue,
      missingCostCount: missingCostExcessCount,
      topItems: topExcessItems,
    },
    salesTrend,
    supplierAndInboundWarnings: supplierAndInboundWarnings.slice(0, 15),
    recentRecommendationActions: filteredActions,
    dataFreshnessAndQuality: {
      latestInventorySnapshotAt,
      oldestInventorySnapshotAt,
      latestSalesDate,
      openReconciliationConflictsCount: openConflictsCount,
      importJobsWithErrorsCount,
      missingUnitCostSkusCount: missingCostSkuIds.size,
      missingSalesHistoryPositionsCount,
      lastCalculationRunAt: latestCalcRun
        ? (
            latestCalcRun.completedAt ??
            latestCalcRun.startedAt ??
            latestCalcRun.createdAt
          ).toISOString()
        : null,
      warnings: qualityWarnings,
    },
  };
}

/**
 * Returns distinct observed sales channels recorded for the active organization.
 */
export async function listSalesChannels(params: {
  prisma: PrismaClient;
  organizationId: string;
}): Promise<string[]> {
  const rows = await params.prisma.salesDaily.findMany({
    where: { organizationId: params.organizationId },
    select: { channel: true },
    distinct: ["channel"],
    orderBy: { channel: "asc" },
  });
  return rows.map((r) => r.channel);
}
