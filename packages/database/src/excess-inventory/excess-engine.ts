import {
  analyzeExcessPosition,
  buildCleanDemandSeries,
  calculateAvailableStock,
  INVENTORY_AGE_BUCKETS,
  type CostBasisPreference,
  type ExcessActionSuggestion,
  type ExcessDashboardSummary,
  type ExcessInventorySnapshotItem,
  type InventoryAgeBucket,
} from "@aii/shared";
import type { PrismaClient } from "../index.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function addDaysDate(anchor: Date, days: number): Date {
  const d = new Date(anchor);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/**
 * Computes excess inventory, slow/non-moving classification, declining demand,
 * ageing buckets, and verified-cost capital tie-up per SKU and warehouse.
 */
export async function runExcessInventoryAnalysis(params: {
  prisma: PrismaClient;
  organizationId: string;
  triggeredByUserId: string | null;
  costBasisPreference?: CostBasisPreference;
  asOfDate?: Date;
}) {
  const {
    prisma,
    organizationId,
    triggeredByUserId,
    costBasisPreference = "LATEST_SKU_COST",
    asOfDate = new Date(),
  } = params;
  const asOfIso = asOfDate.toISOString();

  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
  });

  const lookbackDays = Math.max(org.slowMovingWindowDays, 60);
  const windowStart = addDaysDate(asOfDate, -(lookbackDays - 1));

  const [
    skus,
    warehouses,
    whConfigs,
    calcResults,
    stockoutSnaps,
    demandForecasts,
    reconciledPositions,
    snapshotItems,
    movements,
    salesDailyRows,
    salesReturns,
    supplierSkus,
    poItems,
    poReceipts,
  ] = await Promise.all([
    prisma.sKU.findMany({
      where: { organizationId, isActive: true },
      include: {
        product: {
          select: {
            name: true,
            category: { select: { name: true } },
          },
        },
      },
    }),
    prisma.warehouse.findMany({
      where: { organizationId, isActive: true },
    }),
    prisma.warehouseSKUConfiguration.findMany({
      where: { organizationId },
    }),
    prisma.inventoryCalculationResult.findMany({
      where: { organizationId },
    }),
    prisma.stockoutRiskSnapshot.findMany({
      where: { organizationId },
    }),
    prisma.demandForecast.findMany({
      where: { organizationId, isLatest: true },
    }),
    prisma.reconciledInventoryPosition.findMany({
      where: { organizationId },
    }),
    prisma.inventorySnapshotItem.findMany({
      where: { organizationId },
      include: { snapshot: { select: { id: true, snapshotAt: true } } },
      orderBy: [{ snapshot: { snapshotAt: "desc" } }, { createdAt: "desc" }],
    }),
    prisma.inventoryMovement.findMany({
      where: { organizationId, occurredAt: { lte: asOfDate } },
      orderBy: { occurredAt: "desc" },
    }),
    prisma.salesDaily.findMany({
      where: {
        organizationId,
        salesDate: { gte: windowStart, lte: asOfDate },
      },
      orderBy: { salesDate: "asc" },
    }),
    prisma.salesReturn.findMany({
      where: {
        organizationId,
        returnDate: { gte: windowStart, lte: asOfDate },
      },
    }),
    prisma.supplierSKU.findMany({
      where: { organizationId, isActive: true, supplier: { isActive: true } },
      include: { supplier: { select: { defaultLeadTimeDays: true } } },
    }),
    prisma.purchaseOrderItem.findMany({
      where: { organizationId },
      include: {
        purchaseOrder: {
          select: {
            id: true,
            status: true,
            destinationWarehouseId: true,
          },
        },
      },
    }),
    prisma.purchaseOrderReceipt.findMany({
      where: { organizationId, receivedAt: { lte: asOfDate } },
      orderBy: { receivedAt: "desc" },
    }),
  ]);

  const configMap = new Map(
    whConfigs.map((c) => [`${c.skuId}:${c.warehouseId}`, c]),
  );
  const calcMap = new Map(
    calcResults.map((c) => [`${c.skuId}:${c.warehouseId}`, c]),
  );
  const riskMap = new Map(
    stockoutSnaps.map((r) => [`${r.skuId}:${r.warehouseId}`, r]),
  );
  const forecastMap = new Map(
    demandForecasts.map((f) => [
      `${f.skuId}:${f.warehouseId ?? "SKU_TOTAL"}`,
      f,
    ]),
  );
  const reconciledMap = new Map(
    reconciledPositions.map((r) => [`${r.skuId}:${r.warehouseId}`, r]),
  );
  const latestSnapByPair = new Map<string, (typeof snapshotItems)[number]>();
  for (const s of snapshotItems) {
    const k = `${s.skuId}:${s.warehouseId}`;
    if (!latestSnapByPair.has(k)) {
      latestSnapByPair.set(k, s);
    }
  }

  // Primary supplier per SKU + weighted avg PO cost per SKU
  const primarySupBySku = new Map<
    string,
    { unitCost: number | null; leadTimeDays: number | null }
  >();
  const supBySku = new Map<string, typeof supplierSkus>();
  for (const ss of supplierSkus) {
    const arr = supBySku.get(ss.skuId) ?? [];
    arr.push(ss);
    supBySku.set(ss.skuId, arr);
  }
  for (const [sId, list] of supBySku.entries()) {
    const p = list.find((x) => x.isPrimary) ?? list[0];
    if (p) {
      primarySupBySku.set(sId, {
        unitCost: toNum(p.unitCost),
        leadTimeDays: p.leadTimeDays ?? p.supplier.defaultLeadTimeDays ?? null,
      });
    }
  }

  const weightedPoCostBySku = new Map<string, number>();
  const poCostAccum = new Map<string, { totalVal: number; totalQty: number }>();
  for (const pi of poItems) {
    const c = toNum(pi.unitCost);
    if (c !== null && pi.orderedQty > 0 && pi.purchaseOrder.status !== "CANCELLED") {
      const cur = poCostAccum.get(pi.skuId) ?? { totalVal: 0, totalQty: 0 };
      cur.totalVal += pi.orderedQty * c;
      cur.totalQty += pi.orderedQty;
      poCostAccum.set(pi.skuId, cur);
    }
  }
  for (const [sId, acc] of poCostAccum.entries()) {
    if (acc.totalQty > 0) {
      weightedPoCostBySku.set(sId, round2(acc.totalVal / acc.totalQty));
    }
  }

  // Shortage sibling warehouses count per SKU for CONSIDER_WAREHOUSE_TRANSFER suggestion
  const shortageWarehousesBySku = new Map<string, Set<string>>();
  for (const r of stockoutSnaps) {
    if (r.riskLabel === "CRITICAL" || r.riskLabel === "HIGH") {
      const set = shortageWarehousesBySku.get(r.skuId) ?? new Set();
      set.add(r.warehouseId);
      shortageWarehousesBySku.set(r.skuId, set);
    }
  }
  for (const c of calcResults) {
    const net = toNum(c.netPurchaseRequirementQty);
    if (net !== null && net > 0) {
      const set = shortageWarehousesBySku.get(c.skuId) ?? new Set();
      set.add(c.warehouseId);
      shortageWarehousesBySku.set(c.skuId, set);
    }
  }

  // Persist records cleanly
  const toSave: Array<{
    skuId: string;
    warehouseId: string;
    classification:
      | "HEALTHY"
      | "EXCESS"
      | "SLOW_MOVING"
      | "NON_MOVING"
      | "MISSING_SALES_HISTORY";
    isExcess: boolean;
    isSlowMoving: boolean;
    isNonMoving: boolean;
    isHighCover: boolean;
    isDecliningDemand: boolean;
    hasNoRecentSales: boolean;
    availableQty: number | null;
    onHandQty: number | null;
    targetStockQty: number | null;
    excessUnits: number | null;
    stockCoverDays: number | null;
    unitCost: number | null;
    costBasis: string | null;
    currencyCode: string;
    excessValueAmount: number | null;
    availableInventoryValue: number | null;
    onHandInventoryValue: number | null;
    recentDailyDemand: number | null;
    priorDailyDemand: number | null;
    demandTrendPct: number | null;
    lastSaleDate: Date | null;
    daysSinceLastSale: number | null;
    lastReceiptDate: Date | null;
    inventoryAgeDays: number | null;
    ageBasis: string | null;
    ageBucket: InventoryAgeBucket;
    latestInventoryAt: Date | null;
    latestSalesDate: Date | null;
    suggestedActionsJson: object;
    warningsJson: object;
    traceJson: object;
    calculatedAt: Date;
    skuCode: string;
    warehouseCode: string;
  }> = [];

  for (const sku of skus) {
    const sup = primarySupBySku.get(sku.id) ?? null;

    for (const wh of warehouses) {
      const pairKey = `${sku.id}:${wh.id}`;
      const whCfg = configMap.get(pairKey);
      if (whCfg && !whCfg.isStockingEnabled) continue;

      const calc = calcMap.get(pairKey) ?? null;
      const risk = riskMap.get(pairKey) ?? null;
      const whFc = forecastMap.get(`${sku.id}:${wh.id}`) ?? null;
      const skuFc = forecastMap.get(`${sku.id}:SKU_TOTAL`) ?? null;
      const rec = reconciledMap.get(pairKey) ?? null;
      const snap = latestSnapByPair.get(pairKey) ?? null;

      let availableQty: number | null = calc?.availableQty ?? risk?.availableQty ?? null;
      let onHandQty: number | null = calc?.onHandQty ?? rec?.onHandQty ?? snap?.onHandQty ?? null;
      const baseSnapAt = rec?.reconciledAt ?? snap?.snapshot.snapshotAt ?? null;
      const latestInventoryAt =
        risk?.latestInventoryAt ?? rec?.reconciledAt ?? snap?.snapshot.snapshotAt ?? null;

      if (availableQty === null && (rec || snap)) {
        const laterMoveSum = baseSnapAt
          ? movements
              .filter(
                (m) =>
                  m.skuId === sku.id &&
                  m.warehouseId === wh.id &&
                  m.occurredAt > baseSnapAt,
              )
              .reduce((acc, m) => acc + m.quantityDelta, 0)
          : 0;

        if (rec && rec.status !== "CONFLICT_UNRESOLVED") {
          const avRes = calculateAvailableStock({
            onHandQty: rec.onHandQty,
            reservedQty: rec.reservedQty,
            damagedQty: rec.damagedQty,
            blockedQty: rec.blockedQty,
            reportedAvailableQty: rec.availableQty,
            inTransitQty: rec.inTransitQty,
            signedCorrectionQty: laterMoveSum,
            snapshotAt: rec.reconciledAt.toISOString(),
            asOfDate: asOfIso,
          });
          availableQty = avRes.value?.availableQty ?? null;
          onHandQty = avRes.value?.onHandQty ?? onHandQty;
        } else if (snap) {
          const avRes = calculateAvailableStock({
            onHandQty: snap.onHandQty,
            reservedQty: snap.reservedQty,
            damagedQty: snap.damagedQty,
            blockedQty: snap.blockedQty,
            reportedAvailableQty: snap.availableQty,
            inTransitQty: snap.inTransitQty,
            signedCorrectionQty: laterMoveSum,
            snapshotAt: snap.snapshot.snapshotAt.toISOString(),
            asOfDate: asOfIso,
          });
          availableQty = avRes.value?.availableQty ?? null;
          onHandQty = avRes.value?.onHandQty ?? onHandQty;
        }
      }

      // Sales history attributed cleanly to this warehouse (or global only if single warehouse)
      const whSales = salesDailyRows.filter(
        (s) =>
          s.skuId === sku.id &&
          (s.warehouseId === wh.id ||
            (s.warehouseId === null && warehouses.length === 1)),
      );
      const whReturns = salesReturns.filter(
        (r) =>
          r.skuId === sku.id &&
          (r.warehouseId === wh.id ||
            (r.warehouseId === null && warehouses.length === 1)),
      );

      const cleanSeries = buildCleanDemandSeries({
        dailySalesRows: whSales.map((s) => ({
          salesDate: s.salesDate.toISOString(),
          unitsSold: s.unitsSold,
        })),
        returns: whReturns.map((r) => ({
          returnDate: r.returnDate.toISOString(),
          returnedQty: r.returnedQty,
        })),
        asOfDate: asOfIso,
        lookbackDays: org.slowMovingWindowDays,
      });

      const activeForecast =
        warehouses.length === 1 ? (whFc ?? skuFc) : whFc;

      const forecastDailyDemand =
        toNum(risk?.forecastDailyDemand) ??
        toNum(calc?.forecastDailyDemand) ??
        toNum(activeForecast?.expectedDailyQty) ??
        null;

      const forecastConfidenceStatus =
        activeForecast?.confidenceStatus ??
        (forecastDailyDemand !== null ? "AVAILABLE" : "UNAVAILABLE");

      // Recent (last 14d) vs Prior (days -44..-15) daily demand for trend
      const splitDateStr = addDaysDate(asOfDate, -13).toISOString().slice(0, 10);
      const recentEntries = cleanSeries.entries.filter((e) => e.date >= splitDateStr);
      const priorEntries = cleanSeries.entries.filter((e) => e.date < splitDateStr);
      const recentDailyDemand =
        recentEntries.length >= 7
          ? round4(
              recentEntries.reduce((a, e) => a + e.netUnits, 0) / 14,
            )
          : null;
      // Averaged over the days the history actually covers. Dividing by the
      // whole window would count the days before the first record as zero
      // sales, which hides a real decline when history is short.
      const firstPriorDay = priorEntries[0]?.date;
      const priorDaysCovered = firstPriorDay
        ? Math.round((Date.parse(splitDateStr) - Date.parse(firstPriorDay)) / 86_400_000)
        : 0;
      const priorDailyDemand =
        priorEntries.length >= 7
          ? round4(
              priorEntries.reduce((a, e) => a + e.netUnits, 0) / priorDaysCovered,
            )
          : null;

      // Positive sales date
      const positiveSaleEntries = cleanSeries.entries.filter((e) => e.netUnits > 0);
      const lastSaleStr =
        positiveSaleEntries.length > 0
          ? positiveSaleEntries[positiveSaleEntries.length - 1]!.date
          : null;

      // Ageing dates: PurchaseOrderReceipt -> InventoryMovement RECEIPT -> latest inventory snapshot
      const pairReceipts = poReceipts.filter(
        (r) => r.warehouseId === wh.id && r.acceptedQty > 0,
      );
      const lastPoReceipt = pairReceipts[0]?.receivedAt ?? null;
      const lastMove = movements.find(
        (m) =>
          m.skuId === sku.id &&
          m.warehouseId === wh.id &&
          m.movementType === "RECEIPT",
      );
      const lastReceiptDateStr = lastPoReceipt
        ? lastPoReceipt.toISOString().slice(0, 10)
        : null;
      const lastMoveDateStr = lastMove
        ? lastMove.occurredAt.toISOString().slice(0, 10)
        : null;

      // Target stock & stock cover
      const safetyDays =
        whCfg?.safetyStockDays ?? sku.safetyStockDays ?? org.defaultSafetyStockDays;
      const effectiveLt = calc?.effectiveLeadTimeDays ?? sup?.leadTimeDays ?? null;

      let targetStockQty = toNum(calc?.targetStockQty);
      if (targetStockQty === null && forecastDailyDemand !== null) {
        if (forecastDailyDemand === 0) {
          targetStockQty = 0;
        } else if (effectiveLt !== null) {
          targetStockQty = round4(
            forecastDailyDemand *
              (effectiveLt + org.defaultReviewPeriodDays + safetyDays),
          );
        }
      }

      const stockCoverDays =
        toNum(calc?.stockCoverDays) ??
        toNum(risk?.simpleStockCoverDays) ??
        (availableQty !== null &&
        forecastDailyDemand !== null &&
        forecastDailyDemand > 0
          ? round4(availableQty / forecastDailyDemand)
          : null);

      // Verified Unit Cost resolution per requested costBasisPreference
      const skuCost = toNum(sku.unitCost);
      const skuBasis = sku.costBasis ?? "SKU_LATEST_COST";
      const wavgPoCost = weightedPoCostBySku.get(sku.id) ?? null;
      const supCost = sup?.unitCost ?? null;
      const snapCost = toNum(snap?.unitCost);

      let unitCost: number | null = null;
      let costBasis: string | null = null;

      if (costBasisPreference === "WEIGHTED_AVG_PO_COST" && wavgPoCost !== null) {
        unitCost = wavgPoCost;
        costBasis = "WEIGHTED_AVG_PO_COST";
      } else if (costBasisPreference === "SUPPLIER_PRIMARY_COST" && supCost !== null) {
        unitCost = supCost;
        costBasis = "SUPPLIER_PRIMARY_COST";
      } else if (costBasisPreference === "SNAPSHOT_UNIT_COST" && snapCost !== null) {
        unitCost = snapCost;
        costBasis = "SNAPSHOT_UNIT_COST";
      } else if (skuCost !== null) {
        unitCost = skuCost;
        costBasis = skuBasis;
      } else if (supCost !== null) {
        unitCost = supCost;
        costBasis = "SUPPLIER_PRIMARY_COST";
      } else if (wavgPoCost !== null) {
        unitCost = wavgPoCost;
        costBasis = "WEIGHTED_AVG_PO_COST";
      } else if (snapCost !== null) {
        unitCost = snapCost;
        costBasis = "SNAPSHOT_UNIT_COST";
      }

      // Open PO quantities at this SKU & warehouse for STOP_OR_REDUCE_PURCHASING check
      let openUnconfirmedPoQty = 0;
      let openConfirmedPoQty = 0;
      for (const pi of poItems) {
        if (pi.skuId !== sku.id || pi.purchaseOrder.destinationWarehouseId !== wh.id) {
          continue;
        }
        const open = Math.max(0, pi.orderedQty - pi.receivedQty - pi.cancelledQty);
        if (open <= 0) continue;
        if (pi.purchaseOrder.status === "UNCONFIRMED") openUnconfirmedPoQty += open;
        if (["CONFIRMED", "PARTIALLY_RECEIVED"].includes(pi.purchaseOrder.status)) {
          openConfirmedPoQty += open;
        }
      }

      const shortageSet = shortageWarehousesBySku.get(sku.id);
      const otherWarehouseShortageCount = shortageSet
        ? Array.from(shortageSet).filter((id) => id !== wh.id).length
        : 0;

      const evaluated = analyzeExcessPosition({
        skuId: sku.id,
        skuCode: sku.skuCode,
        warehouseId: wh.id,
        warehouseCode: wh.code,
        availableQty,
        onHandQty,
        targetStockQty,
        stockCoverDays,
        forecastDailyDemand,
        forecastConfidenceStatus,
        observedSalesDaysCount: Math.max(
          cleanSeries.observedDays,
          activeForecast?.historyDaysUsed ?? 0,
        ),
        minHistoryDaysForForecast: org.minHistoryDaysForForecast,
        unitsSoldInWindow: cleanSeries.netUnitsSold,
        slowMovingWindowDays: org.slowMovingWindowDays,
        excessCoverDaysThreshold: org.excessCoverDaysThreshold,
        recentDailyDemand,
        priorDailyDemand,
        lastSaleDate: lastSaleStr,
        lastReceiptDate: lastReceiptDateStr,
        lastMovementDate: lastMoveDateStr,
        unitCost,
        costBasis,
        sellingPrice: toNum(sku.sellingPrice),
        currencyCode: org.currencyCode,
        openUnconfirmedPoQty,
        openConfirmedPoQty,
        otherWarehouseShortageCount,
        sourceRecords: {
          snapshots: snap ? [snap.snapshot.id] : [],
          salesDays: whSales.slice(-10).map((s) => s.id),
        },
        asOfDate: asOfIso,
      });

      toSave.push({
        skuId: sku.id,
        warehouseId: wh.id,
        classification: evaluated.classification,
        isExcess: evaluated.isExcess,
        isSlowMoving: evaluated.isSlowMoving,
        isNonMoving: evaluated.isNonMoving,
        isHighCover: evaluated.isHighCover,
        isDecliningDemand: evaluated.isDecliningDemand,
        hasNoRecentSales: evaluated.hasNoRecentSales,
        availableQty,
        onHandQty,
        targetStockQty,
        excessUnits: evaluated.excessUnits,
        stockCoverDays,
        unitCost,
        costBasis,
        currencyCode: org.currencyCode,
        excessValueAmount: evaluated.excessValueAmount,
        availableInventoryValue: evaluated.availableInventoryValue,
        onHandInventoryValue: evaluated.onHandInventoryValue,
        recentDailyDemand,
        priorDailyDemand,
        demandTrendPct: evaluated.demandTrendPct,
        lastSaleDate: lastSaleStr ? new Date(`${lastSaleStr}T00:00:00.000Z`) : null,
        daysSinceLastSale: evaluated.daysSinceLastSale,
        lastReceiptDate: lastReceiptDateStr
          ? new Date(`${lastReceiptDateStr}T00:00:00.000Z`)
          : null,
        inventoryAgeDays: evaluated.inventoryAgeDays,
        ageBasis: evaluated.ageBasis,
        ageBucket: evaluated.ageBucket,
        latestInventoryAt,
        latestSalesDate: cleanSeries.latestRecordedDate
          ? new Date(`${cleanSeries.latestRecordedDate}T00:00:00.000Z`)
          : null,
        suggestedActionsJson: evaluated.suggestedActions as unknown as object,
        warningsJson: evaluated.warnings as unknown as object,
        traceJson: evaluated.trace as unknown as object,
        calculatedAt: asOfDate,
        skuCode: sku.skuCode,
        warehouseCode: wh.code,
      });
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const row of toSave) {
      await tx.excessInventorySnapshot.upsert({
        where: {
          organizationId_skuId_warehouseId: {
            organizationId,
            skuId: row.skuId,
            warehouseId: row.warehouseId,
          },
        },
        update: {
          classification: row.classification,
          isExcess: row.isExcess,
          isSlowMoving: row.isSlowMoving,
          isNonMoving: row.isNonMoving,
          isHighCover: row.isHighCover,
          isDecliningDemand: row.isDecliningDemand,
          hasNoRecentSales: row.hasNoRecentSales,
          availableQty: row.availableQty,
          onHandQty: row.onHandQty,
          targetStockQty: row.targetStockQty,
          excessUnits: row.excessUnits,
          stockCoverDays: row.stockCoverDays,
          unitCost: row.unitCost,
          costBasis: row.costBasis,
          currencyCode: row.currencyCode,
          excessValueAmount: row.excessValueAmount,
          availableInventoryValue: row.availableInventoryValue,
          onHandInventoryValue: row.onHandInventoryValue,
          recentDailyDemand: row.recentDailyDemand,
          priorDailyDemand: row.priorDailyDemand,
          demandTrendPct: row.demandTrendPct,
          lastSaleDate: row.lastSaleDate,
          daysSinceLastSale: row.daysSinceLastSale,
          lastReceiptDate: row.lastReceiptDate,
          inventoryAgeDays: row.inventoryAgeDays,
          ageBasis: row.ageBasis,
          ageBucket: row.ageBucket,
          latestInventoryAt: row.latestInventoryAt,
          latestSalesDate: row.latestSalesDate,
          suggestedActionsJson: row.suggestedActionsJson,
          warningsJson: row.warningsJson,
          traceJson: row.traceJson,
          calculatedAt: row.calculatedAt,
        },
        create: {
          organizationId,
          skuId: row.skuId,
          warehouseId: row.warehouseId,
          classification: row.classification,
          isExcess: row.isExcess,
          isSlowMoving: row.isSlowMoving,
          isNonMoving: row.isNonMoving,
          isHighCover: row.isHighCover,
          isDecliningDemand: row.isDecliningDemand,
          hasNoRecentSales: row.hasNoRecentSales,
          availableQty: row.availableQty,
          onHandQty: row.onHandQty,
          targetStockQty: row.targetStockQty,
          excessUnits: row.excessUnits,
          stockCoverDays: row.stockCoverDays,
          unitCost: row.unitCost,
          costBasis: row.costBasis,
          currencyCode: row.currencyCode,
          excessValueAmount: row.excessValueAmount,
          availableInventoryValue: row.availableInventoryValue,
          onHandInventoryValue: row.onHandInventoryValue,
          recentDailyDemand: row.recentDailyDemand,
          priorDailyDemand: row.priorDailyDemand,
          demandTrendPct: row.demandTrendPct,
          lastSaleDate: row.lastSaleDate,
          daysSinceLastSale: row.daysSinceLastSale,
          lastReceiptDate: row.lastReceiptDate,
          inventoryAgeDays: row.inventoryAgeDays,
          ageBasis: row.ageBasis,
          ageBucket: row.ageBucket,
          latestInventoryAt: row.latestInventoryAt,
          latestSalesDate: row.latestSalesDate,
          suggestedActionsJson: row.suggestedActionsJson,
          warningsJson: row.warningsJson,
          traceJson: row.traceJson,
          calculatedAt: row.calculatedAt,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: triggeredByUserId,
        action: "EXCESS_INVENTORY_ANALYSIS_RUN",
        entityType: "ExcessInventorySnapshot",
        metadataJson: {
          evaluatedCount: toSave.length,
          excessCount: toSave.filter((x) => x.isExcess).length,
          slowMovingCount: toSave.filter((x) => x.isSlowMoving).length,
          nonMovingCount: toSave.filter((x) => x.isNonMoving).length,
          missingHistoryCount: toSave.filter(
            (x) => x.classification === "MISSING_SALES_HISTORY",
          ).length,
          costBasisPreference,
        },
      },
    });
  });

  return {
    evaluatedCount: toSave.length,
    excessCount: toSave.filter((x) => x.isExcess).length,
    slowMovingCount: toSave.filter((x) => x.isSlowMoving).length,
    nonMovingCount: toSave.filter((x) => x.isNonMoving).length,
    missingHistoryCount: toSave.filter(
      (x) => x.classification === "MISSING_SALES_HISTORY",
    ).length,
    calculatedAt: asOfIso,
  };
}

export function serializeExcessSnapshot(row: {
  id: string;
  skuId: string;
  warehouseId: string;
  classification: ExcessInventorySnapshotItem["classification"];
  isExcess: boolean;
  isSlowMoving: boolean;
  isNonMoving: boolean;
  isHighCover: boolean;
  isDecliningDemand: boolean;
  hasNoRecentSales: boolean;
  availableQty: number | null;
  onHandQty: number | null;
  targetStockQty: { toNumber(): number } | number | null;
  excessUnits: { toNumber(): number } | number | null;
  stockCoverDays: { toNumber(): number } | number | null;
  unitCost: { toNumber(): number } | number | null;
  costBasis: string | null;
  currencyCode: string;
  excessValueAmount: { toNumber(): number } | number | null;
  availableInventoryValue: { toNumber(): number } | number | null;
  onHandInventoryValue: { toNumber(): number } | number | null;
  recentDailyDemand: { toNumber(): number } | number | null;
  priorDailyDemand: { toNumber(): number } | number | null;
  demandTrendPct: { toNumber(): number } | number | null;
  lastSaleDate: Date | null;
  daysSinceLastSale: number | null;
  lastReceiptDate: Date | null;
  inventoryAgeDays: number | null;
  ageBasis: string | null;
  ageBucket: string;
  latestInventoryAt: Date | null;
  latestSalesDate: Date | null;
  suggestedActionsJson: unknown;
  warningsJson: unknown;
  traceJson: unknown;
  calculatedAt: Date;
  sku: {
    skuCode: string;
    name: string;
    product: { name: string; category: { name: string } | null } | null;
  };
  warehouse: { code: string; name: string };
}): ExcessInventorySnapshotItem {
  const trace = (row.traceJson ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    skuId: row.skuId,
    skuCode: row.sku.skuCode,
    skuName: row.sku.name,
    productName: row.sku.product?.name ?? null,
    categoryName: row.sku.product?.category?.name ?? null,
    warehouseId: row.warehouseId,
    warehouseCode: row.warehouse.code,
    warehouseName: row.warehouse.name,
    classification: row.classification,
    isExcess: row.isExcess,
    isSlowMoving: row.isSlowMoving,
    isNonMoving: row.isNonMoving,
    isHighCover: row.isHighCover,
    isDecliningDemand: row.isDecliningDemand,
    hasNoRecentSales: row.hasNoRecentSales,
    availableQty: row.availableQty,
    onHandQty: row.onHandQty,
    targetStockQty: toNum(row.targetStockQty),
    excessUnits: toNum(row.excessUnits),
    stockCoverDays: toNum(row.stockCoverDays),
    unitCost: toNum(row.unitCost),
    costBasis: row.costBasis,
    currencyCode: row.currencyCode,
    excessValueAmount: toNum(row.excessValueAmount),
    availableInventoryValue: toNum(row.availableInventoryValue),
    onHandInventoryValue: toNum(row.onHandInventoryValue),
    recentDailyDemand: toNum(row.recentDailyDemand),
    priorDailyDemand: toNum(row.priorDailyDemand),
    demandTrendPct: toNum(row.demandTrendPct),
    lastSaleDate: row.lastSaleDate
      ? row.lastSaleDate.toISOString().slice(0, 10)
      : null,
    daysSinceLastSale: row.daysSinceLastSale,
    lastReceiptDate: row.lastReceiptDate
      ? row.lastReceiptDate.toISOString().slice(0, 10)
      : null,
    inventoryAgeDays: row.inventoryAgeDays,
    ageBasis: row.ageBasis,
    ageBucket: row.ageBucket as InventoryAgeBucket,
    latestInventoryAt: row.latestInventoryAt
      ? row.latestInventoryAt.toISOString()
      : null,
    latestSalesDate: row.latestSalesDate
      ? row.latestSalesDate.toISOString().slice(0, 10)
      : null,
    suggestedActions: Array.isArray(row.suggestedActionsJson)
      ? (row.suggestedActionsJson as ExcessActionSuggestion[])
      : [],
    warnings: Array.isArray(row.warningsJson)
      ? (row.warningsJson as Array<{ code: string; message: string }>)
      : [],
    trace: {
      inputs: (trace.inputs as Record<string, unknown>) ?? {},
      formulaOrRule: String(trace.formulaOrRule ?? ""),
      assumptions: Array.isArray(trace.assumptions)
        ? (trace.assumptions as string[])
        : [],
      sourceRecords: (trace.sourceRecords as Record<string, string[]>) ?? {},
    },
    calculatedAt: row.calculatedAt.toISOString(),
  };
}

export async function buildExcessDashboard(params: {
  prisma: PrismaClient;
  organizationId: string;
  quantityBasis?: "AVAILABLE" | "ON_HAND";
  costBasisPreference?: CostBasisPreference;
}): Promise<ExcessDashboardSummary> {
  const {
    prisma,
    organizationId,
    quantityBasis = "AVAILABLE",
    costBasisPreference = "LATEST_SKU_COST",
  } = params;

  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { currencyCode: true },
  });

  const rows = await prisma.excessInventorySnapshot.findMany({
    where: { organizationId },
    include: {
      sku: {
        select: {
          skuCode: true,
          name: true,
          product: {
            select: { name: true, category: { select: { name: true } } },
          },
        },
      },
      warehouse: { select: { code: true, name: true } },
    },
  });

  const items = rows.map(serializeExcessSnapshot);

  let totalExcessUnits = 0;
  let excessValSum = 0;
  let excessValCount = 0;
  let invValSum = 0;
  let invValCount = 0;
  let missingCostPositionsCount = 0;

  let excessSkuCount = 0;
  let slowMovingSkuCount = 0;
  let nonMovingSkuCount = 0;
  let missingHistoryCount = 0;
  let decliningDemandCount = 0;

  const ageMap = new Map<
    InventoryAgeBucket,
    { count: number; units: number; valSum: number; valCount: number }
  >();
  for (const b of INVENTORY_AGE_BUCKETS) {
    ageMap.set(b, { count: 0, units: 0, valSum: 0, valCount: 0 });
  }

  const whMap = new Map<
    string,
    {
      warehouseId: string;
      warehouseCode: string;
      warehouseName: string;
      excessUnits: number;
      excessValSum: number;
      excessValCount: number;
      invValSum: number;
      invValCount: number;
      slowMovingCount: number;
      nonMovingCount: number;
      missingCostCount: number;
    }
  >();

  for (const item of items) {
    const selectedQty =
      quantityBasis === "ON_HAND"
        ? (item.onHandQty ?? 0)
        : (item.availableQty ?? 0);
    const selectedVal =
      quantityBasis === "ON_HAND"
        ? item.onHandInventoryValue
        : item.availableInventoryValue;

    if (item.excessUnits !== null) {
      totalExcessUnits += item.excessUnits;
    }
    if (item.excessValueAmount !== null) {
      excessValSum += item.excessValueAmount;
      excessValCount++;
    } else if (item.excessUnits !== null && item.excessUnits > 0) {
      missingCostPositionsCount++;
    } else if (item.unitCost === null && selectedQty > 0) {
      missingCostPositionsCount++;
    }

    if (selectedVal !== null) {
      invValSum += selectedVal;
      invValCount++;
    }

    if (item.isExcess) excessSkuCount++;
    if (item.isSlowMoving) slowMovingSkuCount++;
    if (item.isNonMoving) nonMovingSkuCount++;
    if (item.classification === "MISSING_SALES_HISTORY") missingHistoryCount++;
    if (item.isDecliningDemand) decliningDemandCount++;

    const ab = ageMap.get(item.ageBucket)!;
    ab.count++;
    ab.units += selectedQty;
    if (selectedVal !== null) {
      ab.valSum += selectedVal;
      ab.valCount++;
    }

    const whEntry = whMap.get(item.warehouseId) ?? {
      warehouseId: item.warehouseId,
      warehouseCode: item.warehouseCode,
      warehouseName: item.warehouseName,
      excessUnits: 0,
      excessValSum: 0,
      excessValCount: 0,
      invValSum: 0,
      invValCount: 0,
      slowMovingCount: 0,
      nonMovingCount: 0,
      missingCostCount: 0,
    };
    whEntry.excessUnits += item.excessUnits ?? 0;
    if (item.excessValueAmount !== null) {
      whEntry.excessValSum += item.excessValueAmount;
      whEntry.excessValCount++;
    }
    if (selectedVal !== null) {
      whEntry.invValSum += selectedVal;
      whEntry.invValCount++;
    }
    if (item.isSlowMoving) whEntry.slowMovingCount++;
    if (item.isNonMoving) whEntry.nonMovingCount++;
    if (item.unitCost === null) whEntry.missingCostCount++;
    whMap.set(item.warehouseId, whEntry);
  }

  const highestValueExcessSkus = [...items]
    .filter((i) => (i.excessUnits ?? 0) > 0 || i.isSlowMoving || i.isNonMoving)
    .sort((a, b) => {
      const vA = a.excessValueAmount ?? -1;
      const vB = b.excessValueAmount ?? -1;
      if (vA !== vB) return vB - vA;
      return (b.excessUnits ?? 0) - (a.excessUnits ?? 0);
    })
    .slice(0, 10);

  return {
    quantityBasis,
    costBasisPreference,
    currencyCode: org.currencyCode,
    totalExcessUnits: round4(totalExcessUnits),
    totalExcessValue: excessValCount > 0 ? round2(excessValSum) : null,
    totalSelectedInventoryValue: invValCount > 0 ? round2(invValSum) : null,
    missingCostPositionsCount,
    excessSkuCount,
    slowMovingSkuCount,
    nonMovingSkuCount,
    missingHistoryCount,
    decliningDemandCount,
    ageingBuckets: INVENTORY_AGE_BUCKETS.map((b) => {
      const d = ageMap.get(b)!;
      return {
        bucket: b,
        positionCount: d.count,
        units: d.units,
        valueAmount: d.valCount > 0 ? round2(d.valSum) : null,
      };
    }),
    warehouseBreakdown: Array.from(whMap.values()).map((w) => ({
      warehouseId: w.warehouseId,
      warehouseCode: w.warehouseCode,
      warehouseName: w.warehouseName,
      excessUnits: round4(w.excessUnits),
      excessValueAmount:
        w.excessValCount > 0 ? round2(w.excessValSum) : null,
      selectedInventoryValue:
        w.invValCount > 0 ? round2(w.invValSum) : null,
      slowMovingCount: w.slowMovingCount,
      nonMovingCount: w.nonMovingCount,
      missingCostCount: w.missingCostCount,
    })),
    highestValueExcessSkus,
  };
}
