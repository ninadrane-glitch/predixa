import {
  allocateDemandByStockShare,
  unattributedDemandShare,
  ALLOCATED_DEMAND_ASSUMPTION,
  buildCleanDemandSeries,
  CALCULATION_ENGINE_VERSION,
  calculateAvailableStock,
  calculateEligibleInbound,
  calculateForecastWape,
  computeMovingAverageForecast,
  DEFAULT_WEIGHTED_FORECAST_WEIGHTS,
  evaluateTimePhasedStockout,
  simulateHypotheticalScenario,
  type ForecastMethodCode,
  type ScenarioSimulationOverrides,
  type StockoutScheduledReceipt,
  type WeightedForecastWeights,
} from "@aii/shared";
import type { PrismaClient } from "../index.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

/** Matches the 4dp precision the forecast columns store. */
function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

export async function runDemandAndStockoutIntelligence(params: {
  prisma: PrismaClient;
  organizationId: string;
  triggeredByUserId?: string | null;
  method?: ForecastMethodCode;
  weights?: WeightedForecastWeights | null;
  planningHorizonDays?: number;
  highRiskBufferPct?: number;
  skuId?: string;
  warehouseId?: string;
  asOfDate?: Date;
}) {
  const {
    prisma,
    organizationId,
    triggeredByUserId = null,
    skuId,
    warehouseId,
    asOfDate = new Date(),
  } = params;

  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
  });

  const activeMethod: ForecastMethodCode =
    params.method ??
    ((["MA_7", "MA_30", "MA_60", "MA_90", "WEIGHTED_MA"].includes(
      org.defaultForecastMethod,
    )
      ? org.defaultForecastMethod
      : "MA_30") as ForecastMethodCode);

  const activeWeights: WeightedForecastWeights =
    params.weights ??
    ((org.weightedForecastConfigJson as WeightedForecastWeights | null) ??
      DEFAULT_WEIGHTED_FORECAST_WEIGHTS);

  const horizonDays = params.planningHorizonDays ?? org.stockoutHorizonDays;
  const highRiskBufferPct =
    params.highRiskBufferPct ?? org.stockoutHighRiskBufferPct;
  const asOfIso = asOfDate.toISOString();
  const asOfDay = asOfIso.slice(0, 10);

  const [
    skus,
    warehouses,
    whConfigs,
    supplierSkus,
    leadTimes,
    reconciledPositions,
    snapshotItems,
    ownershipRules,
    salesDailyRows,
    salesOrderItems,
    salesReturns,
    purchaseOrderItems,
    transferItems,
  ] = await Promise.all([
    prisma.sKU.findMany({
      where: { organizationId, isActive: true, ...(skuId ? { id: skuId } : {}) },
    }),
    prisma.warehouse.findMany({
      where: {
        organizationId,
        isActive: true,
        ...(warehouseId ? { id: warehouseId } : {}),
      },
    }),
    prisma.warehouseSKUConfiguration.findMany({
      where: { organizationId },
    }),
    prisma.supplierSKU.findMany({
      where: { organizationId, isActive: true },
      include: {
        supplier: {
          select: { id: true, defaultLeadTimeDays: true, isActive: true },
        },
      },
    }),
    prisma.supplierLeadTime.findMany({
      where: { organizationId, effectiveFrom: { lte: asOfDate } },
      orderBy: { effectiveFrom: "desc" },
    }),
    prisma.reconciledInventoryPosition.findMany({
      where: {
        organizationId,
        ...(skuId ? { skuId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
    }),
    prisma.inventorySnapshotItem.findMany({
      where: {
        organizationId,
        ...(skuId ? { skuId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
      include: {
        snapshot: { select: { id: true, sourceSystemId: true, snapshotAt: true } },
      },
      orderBy: [{ snapshot: { snapshotAt: "desc" } }, { createdAt: "desc" }],
    }),
    prisma.sourceOwnershipRule.findMany({
      where: {
        organizationId,
        datasetType: "INVENTORY_SNAPSHOT",
        isActive: true,
      },
    }),
    prisma.salesDaily.findMany({
      where: {
        organizationId,
        salesDate: { lte: asOfDate },
        ...(skuId ? { skuId } : {}),
      },
    }),
    prisma.salesOrderItem.findMany({
      where: { organizationId, ...(skuId ? { skuId } : {}) },
      include: {
        salesOrder: {
          select: { orderDate: true, status: true, warehouseId: true },
        },
      },
    }),
    prisma.salesReturn.findMany({
      where: {
        organizationId,
        returnDate: { lte: asOfDate },
        ...(skuId ? { skuId } : {}),
      },
    }),
    prisma.purchaseOrderItem.findMany({
      where: { organizationId, ...(skuId ? { skuId } : {}) },
      include: {
        purchaseOrder: {
          select: {
            id: true,
            poNumber: true,
            status: true,
            destinationWarehouseId: true,
            expectedDeliveryDate: true,
          },
        },
      },
    }),
    prisma.stockTransferItem.findMany({
      where: { organizationId, ...(skuId ? { skuId } : {}) },
      include: {
        stockTransfer: {
          select: {
            id: true,
            transferNumber: true,
            status: true,
            destinationWarehouseId: true,
            expectedArrivalDate: true,
          },
        },
      },
    }),
  ]);

  const configMap = new Map(
    whConfigs.map((c) => [`${c.skuId}:${c.warehouseId}`, c]),
  );
  const reconciledMap = new Map(
    reconciledPositions.map((p) => [`${p.skuId}:${p.warehouseId}`, p]),
  );
  const ruleMap = new Map<string, (typeof ownershipRules)[number]>();
  for (const r of ownershipRules) {
    ruleMap.set(`${r.sourceSystemId}:${r.scopeKey}`, r);
  }
  const getSourceRule = (sourceId: string | null, whId: string) => {
    if (!sourceId) return null;
    return ruleMap.get(`${sourceId}:${whId}`) ?? ruleMap.get(`${sourceId}:ALL`) ?? null;
  };

  const latestLeadTimeBySupSku = new Map<string, number>();
  for (const lt of leadTimes) {
    if (!latestLeadTimeBySupSku.has(lt.supplierSkuId)) {
      latestLeadTimeBySupSku.set(lt.supplierSkuId, lt.leadTimeDays);
    }
  }
  const supplierTermsBySku = new Map<string, typeof supplierSkus>();
  for (const ss of supplierSkus) {
    if (!ss.supplier.isActive) continue;
    const arr = supplierTermsBySku.get(ss.skuId) ?? [];
    arr.push(ss);
    supplierTermsBySku.set(ss.skuId, arr);
  }

  const getEffectiveLeadTime = (sId: string): number | null => {
    const terms = supplierTermsBySku.get(sId) ?? [];
    const primary = terms.find((t) => t.isPrimary) ?? terms[0] ?? null;
    if (!primary) return null;
    return (
      latestLeadTimeBySupSku.get(primary.id) ??
      primary.leadTimeDays ??
      primary.supplier.defaultLeadTimeDays ??
      null
    );
  };

  const snapsByPair = new Map<string, typeof snapshotItems>();
  const zeroStockDatesBySku = new Map<string, string[]>();
  const zeroStockDatesByPair = new Map<string, string[]>();

  for (const item of snapshotItems) {
    const pairKey = `${item.skuId}:${item.warehouseId}`;
    const arr = snapsByPair.get(pairKey) ?? [];
    arr.push(item);
    snapsByPair.set(pairKey, arr);

    if (item.availableQty === 0 || item.onHandQty === 0) {
      const dateStr = item.snapshot.snapshotAt.toISOString().slice(0, 10);
      const skuZero = zeroStockDatesBySku.get(item.skuId) ?? [];
      skuZero.push(dateStr);
      zeroStockDatesBySku.set(item.skuId, skuZero);

      const pairZero = zeroStockDatesByPair.get(pairKey) ?? [];
      pairZero.push(dateStr);
      zeroStockDatesByPair.set(pairKey, pairZero);
    }
  }

  const forecastsCreated: Array<{
    skuId: string;
    warehouseId: string | null;
    scopeKey: string;
    forecastDate: Date;
    horizonDays: number;
    expectedDailyQty: number | null;
    proj7d: number | null;
    proj15d: number | null;
    proj30d: number | null;
    proj60d: number | null;
    proj90d: number | null;
    windowStartDate: Date | null;
    windowEndDate: Date | null;
    grossUnitsSold: number;
    returnedUnits: number;
    stockoutSuppressedDays: number;
    confidenceStatus: "AVAILABLE" | "LOW_CONFIDENCE" | "INSUFFICIENT_HISTORY" | "UNAVAILABLE";
    historyDaysUsed: number;
    methodCode: string;
    formulaVersion: string;
    warningsJson: object;
    calculatedAt: Date;
  }> = [];

  const accuraciesToSave: Array<{
    skuId: string;
    warehouseId: string | null;
    scopeKey: string;
    methodCode: string;
    periodStart: Date;
    periodEnd: Date;
    forecastedQty: number;
    actualQty: number;
    wape: number | null;
    bias: number | null;
    status: "COMPUTED" | "EXCLUDED_ZERO_DENOMINATOR" | "INSUFFICIENT_DATA";
    explanation: string;
    sourceDatesJson: object;
    calculatedAt: Date;
  }> = [];

  const risksToSave: Array<{
    skuId: string;
    warehouseId: string;
    riskLabel: "CRITICAL" | "HIGH" | "MEDIUM" | "HEALTHY" | "UNAVAILABLE";
    availableQty: number | null;
    eligibleInboundQty: number;
    forecastMethod: string;
    forecastDailyDemand: number | null;
    simpleStockCoverDays: number | null;
    timePhasedStockoutDate: Date | null;
    daysUntilStockout: number | null;
    firstShortageBeforeInbound: boolean;
    supplierLeadTimeDays: number | null;
    feasibleReplenishmentDate: Date | null;
    reorderPointQty: number | null;
    highRiskThresholdQty: number | null;
    planningHorizonDays: number;
    latestInventoryAt: Date | null;
    latestSalesDate: Date | null;
    projectedCurveJson: object;
    thresholdExplanation: string;
    warningsJson: object;
    calculatedAt: Date;
  }> = [];

  // Holdout 7-day WAPE window ending on asOfDate
  const holdoutEnd = new Date(asOfDate);
  const holdoutStart = new Date(asOfDate);
  holdoutStart.setUTCDate(holdoutStart.getUTCDate() - 6);
  const trainEnd = new Date(holdoutStart);
  trainEnd.setUTCDate(trainEnd.getUTCDate() - 1);
  const trainEndIso = trainEnd.toISOString();
  const holdoutStartStr = holdoutStart.toISOString().slice(0, 10);

  for (const sku of skus) {
    const skuDaily = salesDailyRows.filter((s) => s.skuId === sku.id);
    const skuOrders = salesOrderItems.filter((i) => i.skuId === sku.id);
    const skuReturns = salesReturns.filter((r) => r.skuId === sku.id);

    // 1. SKU-level aggregate forecast
    const skuSeries = buildCleanDemandSeries({
      dailySalesRows: skuDaily.map((s) => ({
        salesDate: s.salesDate.toISOString(),
        unitsSold: s.unitsSold,
      })),
      salesOrders: skuOrders.map((o) => ({
        orderDate: o.salesOrder.orderDate.toISOString(),
        status: o.salesOrder.status,
        quantity: o.quantity,
      })),
      returns: skuReturns.map((r) => ({
        returnDate: r.returnDate.toISOString(),
        returnedQty: r.returnedQty,
      })),
      zeroStockDates: zeroStockDatesBySku.get(sku.id) ?? [],
      asOfDate: asOfIso,
      lookbackDays: 90,
    });

    const skuForecast = computeMovingAverageForecast({
      series: skuSeries,
      method: activeMethod,
      weights: activeWeights,
      minHistoryDaysForForecast: org.minHistoryDaysForForecast,
      asOfDate: asOfIso,
    });

    forecastsCreated.push({
      skuId: sku.id,
      warehouseId: null,
      scopeKey: "SKU_TOTAL",
      forecastDate: asOfDate,
      horizonDays: 30,
      expectedDailyQty: skuForecast.expectedDailyQty,
      proj7d: skuForecast.proj7d,
      proj15d: skuForecast.proj15d,
      proj30d: skuForecast.proj30d,
      proj60d: skuForecast.proj60d,
      proj90d: skuForecast.proj90d,
      windowStartDate: new Date(`${skuForecast.windowStartDate}T00:00:00.000Z`),
      windowEndDate: new Date(`${skuForecast.windowEndDate}T00:00:00.000Z`),
      grossUnitsSold: skuForecast.grossUnitsSold,
      returnedUnits: skuForecast.returnedUnits,
      stockoutSuppressedDays: skuForecast.stockoutSuppressedDays,
      confidenceStatus: skuForecast.confidenceStatus,
      historyDaysUsed: skuForecast.historyDaysUsed,
      methodCode: activeMethod,
      formulaVersion: CALCULATION_ENGINE_VERSION,
      warningsJson: skuForecast.warnings as unknown as object,
      calculatedAt: asOfDate,
    });

    // SKU-level 7-day holdout WAPE accuracy
    const trainSeries = buildCleanDemandSeries({
      dailySalesRows: skuDaily.map((s) => ({
        salesDate: s.salesDate.toISOString(),
        unitsSold: s.unitsSold,
      })),
      salesOrders: skuOrders.map((o) => ({
        orderDate: o.salesOrder.orderDate.toISOString(),
        status: o.salesOrder.status,
        quantity: o.quantity,
      })),
      returns: skuReturns.map((r) => ({
        returnDate: r.returnDate.toISOString(),
        returnedQty: r.returnedQty,
      })),
      asOfDate: trainEndIso,
      lookbackDays: 90,
    });
    const trainForecast = computeMovingAverageForecast({
      series: trainSeries,
      method: activeMethod,
      weights: activeWeights,
      minHistoryDaysForForecast: org.minHistoryDaysForForecast,
      asOfDate: trainEndIso,
    });
    const holdoutActualEntries = skuSeries.entries.filter(
      (e) => e.date >= holdoutStartStr && e.date <= asOfDay,
    );
    const wapeEval =
      trainForecast.expectedDailyQty !== null &&
      holdoutActualEntries.length >= 5
        ? calculateForecastWape(
            holdoutActualEntries.map((e) => ({
              forecastedQty: trainForecast.expectedDailyQty as number,
              actualQty: e.netUnits,
            })),
          )
        : calculateForecastWape([]);

    accuraciesToSave.push({
      skuId: sku.id,
      warehouseId: null,
      scopeKey: "SKU_TOTAL",
      methodCode: activeMethod,
      periodStart: holdoutStart,
      periodEnd: holdoutEnd,
      forecastedQty: wapeEval.forecastedTotalQty,
      actualQty: wapeEval.actualTotalQty,
      wape: wapeEval.wapePct,
      bias: wapeEval.bias,
      status: wapeEval.status,
      explanation: wapeEval.explanation,
      sourceDatesJson: {
        trainEnd: trainEndIso.slice(0, 10),
        periodStart: holdoutStartStr,
        periodEnd: asOfDay,
        actualDaysObserved: holdoutActualEntries.length,
      } as object,
      calculatedAt: asOfDate,
    });

    // 2. Warehouse-level forecast + Stockout Intelligence
    const skuLeadTimeDays = getEffectiveLeadTime(sku.id);

    /**
     * Available stock for this SKU at one warehouse. Needed twice: once up
     * front to work out each warehouse's share of the stock, and again inside
     * the loop for the stockout maths.
     */
    const availabilityAt = (whId: string) => {
      const pk = `${sku.id}:${whId}`;
      const recAt = reconciledMap.get(pk) ?? null;
      const snapsAt = snapsByPair.get(pk) ?? [];
      const distinctSources = new Set(
        snapsAt.map((s) => s.snapshot.sourceSystemId).filter(Boolean),
      );
      let inventoryAt: Date | null = null;

      const res = recAt
        ? calculateAvailableStock({
            onHandQty: recAt.onHandQty,
            reservedQty: recAt.reservedQty,
            damagedQty: recAt.damagedQty,
            blockedQty: recAt.blockedQty,
            reportedAvailableQty: recAt.availableQty,
            inTransitQty: recAt.inTransitQty,
            hasUnresolvedConflict: recAt.status === "CONFLICT_UNRESOLVED",
            snapshotAt: recAt.reconciledAt.toISOString(),
            asOfDate: asOfIso,
          })
        : snapsAt.length > 0 && distinctSources.size <= 1
          ? (() => {
              const latest = snapsAt[0]!;
              inventoryAt = latest.snapshot.snapshotAt;
              const rule = getSourceRule(latest.snapshot.sourceSystemId, whId);
              return calculateAvailableStock({
                onHandQty: latest.onHandQty,
                reservedQty: latest.reservedQty,
                damagedQty: latest.damagedQty,
                blockedQty: latest.blockedQty,
                reportedAvailableQty: latest.availableQty,
                inTransitQty: latest.inTransitQty,
                sourceIncludesReserved: rule?.includesReservedQty ?? true,
                sourceIncludesDamaged: rule?.includesDamagedQty ?? true,
                sourceIncludesBlocked: rule?.includesBlockedQty ?? true,
                sourceIncludesInTransit: rule?.includesInTransitQty ?? false,
                snapshotAt: latest.snapshot.snapshotAt.toISOString(),
                asOfDate: asOfIso,
              });
            })()
          : calculateAvailableStock({
              onHandQty: null,
              reservedQty: null,
              damagedQty: null,
              blockedQty: null,
              reportedAvailableQty: null,
              inTransitQty: null,
              hasUnresolvedConflict: distinctSources.size > 1,
              asOfDate: asOfIso,
            });

      if (recAt) {
        inventoryAt = recAt.reconciledAt;
      }
      return { res, inventoryAt };
    };

    const availabilityByWarehouse = new Map(
      warehouses.map((wh) => [wh.id, availabilityAt(wh.id)]),
    );

    /**
     * Marketplace sales carry no warehouse, so warehouse forecasts would all
     * come out UNAVAILABLE and nothing could be acted on. Where that happens,
     * place that demand across the warehouses holding the product, in
     * proportion to the stock each holds. Recorded as an assumption, never
     * presented as measured warehouse demand. Sales that do name a warehouse
     * are left out: they are already in that warehouse's own forecast.
     */
    const daysWithDailyRows = new Set(
      skuDaily.map((s) => s.salesDate.toISOString().slice(0, 10)),
    );
    const seriesWithoutWarehouse = buildCleanDemandSeries({
      dailySalesRows: skuDaily
        .filter((s) => s.warehouseId === null)
        .map((s) => ({
          salesDate: s.salesDate.toISOString(),
          unitsSold: s.unitsSold,
        })),
      salesOrders: skuOrders
        .filter(
          (o) =>
            o.salesOrder.warehouseId === null &&
            !daysWithDailyRows.has(o.salesOrder.orderDate.toISOString().slice(0, 10)),
        )
        .map((o) => ({
          orderDate: o.salesOrder.orderDate.toISOString(),
          status: o.salesOrder.status,
          quantity: o.quantity,
        })),
      asOfDate: asOfIso,
      lookbackDays: 90,
    });
    const unattributedShare = unattributedDemandShare(
      skuSeries.entries,
      seriesWithoutWarehouse.entries,
      skuForecast.windowStartDate,
      skuForecast.windowEndDate,
    );
    const allocation = allocateDemandByStockShare(
      (skuForecast.expectedDailyQty ?? 0) * unattributedShare,
      warehouses.map((wh) => ({
        warehouseId: wh.id,
        availableQty: availabilityByWarehouse.get(wh.id)?.res.value?.availableQty ?? null,
      })),
    );
    const allocatedByWarehouse = new Map(
      allocation.allocations.map((a) => [a.warehouseId, a]),
    );

    for (const wh of warehouses) {
      const pairKey = `${sku.id}:${wh.id}`;
      const whConfig = configMap.get(pairKey);
      if (whConfig && !whConfig.isStockingEnabled) continue;

      const rec = reconciledMap.get(pairKey) ?? null;
      const snaps = snapsByPair.get(pairKey) ?? [];
      const whDaily = skuDaily.filter(
        (s) =>
          s.warehouseId === wh.id ||
          (s.warehouseId === null && warehouses.length === 1),
      );
      const whOrders = skuOrders.filter(
        (o) =>
          o.salesOrder.warehouseId === wh.id ||
          (o.salesOrder.warehouseId === null && warehouses.length === 1),
      );
      const whReturns = skuReturns.filter(
        (r) =>
          r.warehouseId === wh.id ||
          (r.warehouseId === null && warehouses.length === 1),
      );
      const whPoLines = purchaseOrderItems.filter(
        (i) => i.skuId === sku.id && i.purchaseOrder.destinationWarehouseId === wh.id,
      );
      const whTrLines = transferItems.filter(
        (t) =>
          t.skuId === sku.id && t.stockTransfer.destinationWarehouseId === wh.id,
      );

      const hasAnyWhSignal =
        Boolean(rec) ||
        snaps.length > 0 ||
        whDaily.length > 0 ||
        whPoLines.length > 0 ||
        whTrLines.length > 0;
      if (!hasAnyWhSignal) continue;

      // Warehouse forecast only from warehouse-attributed data
      const whSeries = buildCleanDemandSeries({
        dailySalesRows: whDaily.map((s) => ({
          salesDate: s.salesDate.toISOString(),
          unitsSold: s.unitsSold,
        })),
        salesOrders: whOrders.map((o) => ({
          orderDate: o.salesOrder.orderDate.toISOString(),
          status: o.salesOrder.status,
          quantity: o.quantity,
        })),
        returns: whReturns.map((r) => ({
          returnDate: r.returnDate.toISOString(),
          returnedQty: r.returnedQty,
        })),
        zeroStockDates: zeroStockDatesByPair.get(pairKey) ?? [],
        asOfDate: asOfIso,
        lookbackDays: 90,
      });

      const whForecast = computeMovingAverageForecast({
        series: whSeries,
        method: activeMethod,
        weights: activeWeights,
        minHistoryDaysForForecast: org.minHistoryDaysForForecast,
        asOfDate: asOfIso,
      });

      // No sales were attributed to this warehouse, but the product does sell.
      // Place its share of the product's demand here rather than reporting
      // nothing, and say plainly that the figure is apportioned.
      const allocated = allocatedByWarehouse.get(wh.id);
      const usedAllocatedDemand =
        whForecast.expectedDailyQty === null &&
        whSeries.observedDays === 0 &&
        skuSeries.observedDays > 0 &&
        allocated !== undefined &&
        allocated.dailyQty > 0;

      if (usedAllocatedDemand) {
        whForecast.expectedDailyQty = allocated.dailyQty;
        whForecast.proj7d = round4(allocated.dailyQty * 7);
        whForecast.proj15d = round4(allocated.dailyQty * 15);
        whForecast.proj30d = round4(allocated.dailyQty * 30);
        whForecast.proj60d = round4(allocated.dailyQty * 60);
        whForecast.proj90d = round4(allocated.dailyQty * 90);
        // An apportioned figure is a reasoned estimate, never a measurement.
        whForecast.confidenceStatus =
          skuForecast.confidenceStatus === "INSUFFICIENT_HISTORY"
            ? "INSUFFICIENT_HISTORY"
            : "LOW_CONFIDENCE";
        whForecast.historyDaysUsed = skuForecast.historyDaysUsed;
        whForecast.warnings.push({
          code: "WAREHOUSE_DEMAND_ALLOCATED",
          message: `${allocation.explanation} ${wh.code} holds ${String(Math.round(allocated.stockShare * 100))}% of this product's stock, so ${String(allocated.dailyQty)}/day is attributed here. ${ALLOCATED_DEMAND_ASSUMPTION}`,
        });
      } else if (
        whForecast.expectedDailyQty === null &&
        warehouses.length > 1 &&
        skuSeries.observedDays > 0 &&
        whSeries.observedDays === 0
      ) {
        whForecast.warnings.push({
          code: "WAREHOUSE_DEMAND_UNATTRIBUTED",
          message: `Sales exist at SKU total level (${String(skuSeries.observedDays)}d), but none are recorded for ${wh.code} and there is no unassigned demand to share with it; warehouse forecast stays UNAVAILABLE.`,
        });
      }

      forecastsCreated.push({
        skuId: sku.id,
        warehouseId: wh.id,
        scopeKey: wh.id,
        forecastDate: asOfDate,
        horizonDays: 30,
        expectedDailyQty: whForecast.expectedDailyQty,
        proj7d: whForecast.proj7d,
        proj15d: whForecast.proj15d,
        proj30d: whForecast.proj30d,
        proj60d: whForecast.proj60d,
        proj90d: whForecast.proj90d,
        windowStartDate: new Date(`${whForecast.windowStartDate}T00:00:00.000Z`),
        windowEndDate: new Date(`${whForecast.windowEndDate}T00:00:00.000Z`),
        grossUnitsSold: whForecast.grossUnitsSold,
        returnedUnits: whForecast.returnedUnits,
        stockoutSuppressedDays: whForecast.stockoutSuppressedDays,
        confidenceStatus: whForecast.confidenceStatus,
        historyDaysUsed: whForecast.historyDaysUsed,
        methodCode: activeMethod,
        formulaVersion: CALCULATION_ENGINE_VERSION,
        warningsJson: whForecast.warnings as unknown as object,
        calculatedAt: asOfDate,
      });

      // Available stock & inbound for stockout prediction, computed once above.
      const availability = availabilityByWarehouse.get(wh.id)!;
      const availRes = availability.res;
      const latestInventoryAt = availability.inventoryAt;

      const inboundRes = calculateEligibleInbound({
        asOfDate: asOfIso,
        purchaseOrderLines: whPoLines.map((i) => ({
          poLineId: i.id,
          poNumber: i.purchaseOrder.poNumber,
          status: i.purchaseOrder.status,
          orderedQty: i.orderedQty,
          receivedQty: i.receivedQty,
          cancelledQty: i.cancelledQty,
          expectedDeliveryDate: i.purchaseOrder.expectedDeliveryDate
            ? i.purchaseOrder.expectedDeliveryDate.toISOString()
            : null,
        })),
        transferLines: whTrLines.map((t) => ({
          transferItemId: t.id,
          transferNumber: t.stockTransfer.transferNumber,
          status: t.stockTransfer.status,
          requestedQty: t.requestedQty,
          shippedQty: t.shippedQty,
          receivedQty: t.receivedQty,
          expectedArrivalDate: t.stockTransfer.expectedArrivalDate
            ? t.stockTransfer.expectedArrivalDate.toISOString()
            : null,
        })),
      });

      const scheduledReceipts: StockoutScheduledReceipt[] = (
        inboundRes.value?.scheduledArrivals ?? []
      )
        .filter((a) => a.expectedArrivalDate !== null)
        .map((a) => ({
          refLabel: a.label,
          expectedDate: a.expectedArrivalDate as string,
          qty: a.qty,
        }));

      const safetyDays =
        whConfig?.safetyStockDays ??
        sku.safetyStockDays ??
        org.defaultSafetyStockDays;

      const stockoutEval = evaluateTimePhasedStockout({
        availableQty: availRes.value?.availableQty ?? null,
        forecastDailyDemand: whForecast.expectedDailyQty,
        confidenceStatus: whForecast.confidenceStatus,
        supplierLeadTimeDays: skuLeadTimeDays,
        safetyStockDays: safetyDays,
        planningHorizonDays: horizonDays,
        highRiskBufferPct,
        scheduledReceipts,
        asOfDate: asOfIso,
        extraWarnings: [
          ...availRes.warnings,
          ...inboundRes.warnings,
          ...whForecast.warnings,
        ],
      });

      const dedupedWarnings = Array.from(
        new Map(
          stockoutEval.warnings.map((w) => [`${w.code}:${w.message}`, w]),
        ).values(),
      );

      risksToSave.push({
        skuId: sku.id,
        warehouseId: wh.id,
        riskLabel: stockoutEval.riskLabel,
        availableQty: availRes.value?.availableQty ?? null,
        eligibleInboundQty: inboundRes.value?.totalEligibleInboundQty ?? 0,
        forecastMethod: activeMethod,
        forecastDailyDemand: whForecast.expectedDailyQty,
        simpleStockCoverDays: stockoutEval.simpleStockCoverDays,
        timePhasedStockoutDate: stockoutEval.timePhasedStockoutDate
          ? new Date(`${stockoutEval.timePhasedStockoutDate}T00:00:00.000Z`)
          : null,
        daysUntilStockout: stockoutEval.daysUntilStockout,
        firstShortageBeforeInbound: stockoutEval.firstShortageBeforeInbound,
        supplierLeadTimeDays: skuLeadTimeDays,
        feasibleReplenishmentDate: stockoutEval.feasibleReplenishmentDate
          ? new Date(`${stockoutEval.feasibleReplenishmentDate}T00:00:00.000Z`)
          : null,
        reorderPointQty: stockoutEval.reorderPointQty,
        highRiskThresholdQty: stockoutEval.highRiskThresholdQty,
        planningHorizonDays: horizonDays,
        latestInventoryAt,
        latestSalesDate: whSeries.latestRecordedDate
          ? new Date(`${whSeries.latestRecordedDate}T00:00:00.000Z`)
          : null,
        projectedCurveJson: stockoutEval.projectedCurve as unknown as object,
        thresholdExplanation: stockoutEval.thresholdExplanation,
        warningsJson: dedupedWarnings as unknown as object,
        calculatedAt: asOfDate,
      });
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.demandForecast.updateMany({
      where: {
        organizationId,
        isLatest: true,
        ...(skuId ? { skuId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
      data: { isLatest: false },
    });

    if (forecastsCreated.length > 0) {
      await tx.demandForecast.createMany({
        data: forecastsCreated.map((f) => ({
          organizationId,
          ...f,
          isLatest: true,
        })),
      });
    }

    for (const acc of accuraciesToSave) {
      await tx.forecastAccuracy.upsert({
        where: {
          organizationId_skuId_scopeKey_methodCode_periodStart_periodEnd: {
            organizationId,
            skuId: acc.skuId,
            scopeKey: acc.scopeKey,
            methodCode: acc.methodCode,
            periodStart: acc.periodStart,
            periodEnd: acc.periodEnd,
          },
        },
        update: {
          forecastedQty: acc.forecastedQty,
          actualQty: acc.actualQty,
          wape: acc.wape,
          bias: acc.bias,
          status: acc.status,
          explanation: acc.explanation,
          sourceDatesJson: acc.sourceDatesJson,
          calculatedAt: acc.calculatedAt,
        },
        create: {
          organizationId,
          ...acc,
        },
      });
    }

    for (const risk of risksToSave) {
      await tx.stockoutRiskSnapshot.upsert({
        where: {
          organizationId_skuId_warehouseId: {
            organizationId,
            skuId: risk.skuId,
            warehouseId: risk.warehouseId,
          },
        },
        update: risk,
        create: {
          organizationId,
          ...risk,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: triggeredByUserId,
        action: "FORECAST_AND_STOCKOUT_RUN_COMPLETED",
        entityType: "Organization",
        entityId: organizationId,
        metadataJson: {
          method: activeMethod,
          horizonDays,
          highRiskBufferPct,
          forecastsGenerated: forecastsCreated.length,
          stockoutSnapshotsEvaluated: risksToSave.length,
        },
      },
    });
  });

  return {
    method: activeMethod,
    horizonDays,
    highRiskBufferPct,
    forecastsCount: forecastsCreated.length,
    accuracyCount: accuraciesToSave.length,
    stockoutCount: risksToSave.length,
    calculatedAt: asOfIso,
  };
}

/**
 * Pure non-persisted what-if scenario evaluation over a saved or baseline SKU-warehouse position.
 */
export async function simulateSkuStockoutScenario(params: {
  prisma: PrismaClient;
  organizationId: string;
  skuId: string;
  warehouseId: string;
  overrides: ScenarioSimulationOverrides;
  asOfDate?: Date;
}) {
  const {
    prisma,
    organizationId,
    skuId,
    warehouseId,
    overrides,
    asOfDate = new Date(),
  } = params;

  const [org, riskRow, sku, whConfig, poLines, trLines] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId } }),
    prisma.stockoutRiskSnapshot.findFirst({
      where: { organizationId, skuId, warehouseId },
    }),
    prisma.sKU.findFirst({
      where: { id: skuId, organizationId },
      select: { safetyStockDays: true },
    }),
    prisma.warehouseSKUConfiguration.findFirst({
      where: { organizationId, skuId, warehouseId },
      select: { safetyStockDays: true },
    }),
    prisma.purchaseOrderItem.findMany({
      where: {
        organizationId,
        skuId,
        purchaseOrder: {
          destinationWarehouseId: warehouseId,
          status: { in: ["CONFIRMED", "PARTIALLY_RECEIVED"] },
        },
      },
      include: {
        purchaseOrder: {
          select: { poNumber: true, status: true, expectedDeliveryDate: true },
        },
      },
    }),
    prisma.stockTransferItem.findMany({
      where: {
        organizationId,
        skuId,
        stockTransfer: {
          destinationWarehouseId: warehouseId,
          status: { in: ["APPROVED", "IN_TRANSIT"] },
        },
      },
      include: {
        stockTransfer: {
          select: {
            transferNumber: true,
            status: true,
            expectedArrivalDate: true,
          },
        },
      },
    }),
  ]);

  const asOfIso = asOfDate.toISOString();
  const inboundRes = calculateEligibleInbound({
    asOfDate: asOfIso,
    purchaseOrderLines: poLines.map((i) => ({
      poLineId: i.id,
      poNumber: i.purchaseOrder.poNumber,
      status: i.purchaseOrder.status,
      orderedQty: i.orderedQty,
      receivedQty: i.receivedQty,
      cancelledQty: i.cancelledQty,
      expectedDeliveryDate: i.purchaseOrder.expectedDeliveryDate
        ? i.purchaseOrder.expectedDeliveryDate.toISOString()
        : null,
    })),
    transferLines: trLines.map((t) => ({
      transferItemId: t.id,
      transferNumber: t.stockTransfer.transferNumber,
      status: t.stockTransfer.status,
      requestedQty: t.requestedQty,
      shippedQty: t.shippedQty,
      receivedQty: t.receivedQty,
      expectedArrivalDate: t.stockTransfer.expectedArrivalDate
        ? t.stockTransfer.expectedArrivalDate.toISOString()
        : null,
    })),
  });

  const scheduledReceipts: StockoutScheduledReceipt[] = (
    inboundRes.value?.scheduledArrivals ?? []
  )
    .filter((a) => a.expectedArrivalDate !== null)
    .map((a) => ({
      refLabel: a.label,
      expectedDate: a.expectedArrivalDate as string,
      qty: a.qty,
    }));

  const baselineDaily = riskRow ? toNum(riskRow.forecastDailyDemand) : null;
  const safetyDays =
    whConfig?.safetyStockDays ??
    sku?.safetyStockDays ??
    org.defaultSafetyStockDays;

  return simulateHypotheticalScenario(
    {
      availableQty: riskRow?.availableQty ?? null,
      forecastDailyDemand: baselineDaily,
      confidenceStatus:
        riskRow?.riskLabel === "UNAVAILABLE" || baselineDaily === null
          ? "UNAVAILABLE"
          : "AVAILABLE",
      supplierLeadTimeDays: riskRow?.supplierLeadTimeDays ?? null,
      safetyStockDays: safetyDays,
      planningHorizonDays: riskRow?.planningHorizonDays ?? org.stockoutHorizonDays,
      highRiskBufferPct: org.stockoutHighRiskBufferPct,
      scheduledReceipts,
      asOfDate: asOfIso,
    },
    overrides,
  );
}
