import {
  CALCULATION_ENGINE_VERSION,
  calculateAvailableStock,
  calculateEligibleInbound,
  calculateExcessUnits,
  calculateExcessValue,
  calculateForecastDailyDemand,
  calculateHistoricalDailyDemand,
  calculateLeadTimeDemand,
  calculateNetPurchaseRequirement,
  calculateReorderPoint,
  calculateSafetyStock,
  calculateStockCover,
  calculateStockoutDate,
  calculateTargetStock,
  type CalculationStatus,
  type CalculationWarning,
  type InboundPoLineInput,
  type InboundTransferLineInput,
  type SafetyStockStrategyMethod,
  type VerifiedCostBasis,
} from "@aii/shared";
import type { PrismaClient } from "../index.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

function toConfidenceStatus(
  status: CalculationStatus,
): "AVAILABLE" | "LOW_CONFIDENCE" | "INSUFFICIENT_HISTORY" | "UNAVAILABLE" {
  switch (status) {
    case "COMPUTED":
    case "ZERO_DEMAND":
      return "AVAILABLE";
    case "LOW_CONFIDENCE":
    case "STALE":
      return "LOW_CONFIDENCE";
    case "INSUFFICIENT_HISTORY":
      return "INSUFFICIENT_HISTORY";
    case "UNAVAILABLE":
    default:
      return "UNAVAILABLE";
  }
}

function worseCalcStatus(
  statuses: CalculationStatus[],
): CalculationStatus {
  const rank: Record<CalculationStatus, number> = {
    UNAVAILABLE: 6,
    STALE: 5,
    ZERO_DEMAND: 4,
    INSUFFICIENT_HISTORY: 3,
    LOW_CONFIDENCE: 2,
    COMPUTED: 1,
  };
  let best: CalculationStatus = "COMPUTED";
  for (const s of statuses) {
    if (rank[s] > rank[best]) best = s;
  }
  return best;
}

export async function runOrganizationCalculations(params: {
  prisma: PrismaClient;
  organizationId: string;
  triggeredByUserId?: string | null;
  triggerType?: string;
  asOfDate?: Date;
  skuId?: string;
  warehouseId?: string;
}) {
  const {
    prisma,
    organizationId,
    triggeredByUserId = null,
    triggerType = "MANUAL",
    asOfDate = new Date(),
    skuId,
    warehouseId,
  } = params;

  const asOfIso = asOfDate.toISOString();
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
  });

  const [
    skus,
    warehouses,
    whSkuConfigs,
    supplierSkus,
    leadTimes,
    reconciledPositions,
    snapshotItems,
    ownershipRules,
    movements,
    salesDailyRows,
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
        supplier: { select: { id: true, defaultLeadTimeDays: true, isActive: true } },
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
      where: { organizationId, datasetType: "INVENTORY_SNAPSHOT", isActive: true },
    }),
    prisma.inventoryMovement.findMany({
      where: {
        organizationId,
        occurredAt: { lte: asOfDate },
        ...(skuId ? { skuId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
      orderBy: { occurredAt: "asc" },
    }),
    prisma.salesDaily.findMany({
      where: {
        organizationId,
        salesDate: { lte: asOfDate },
        ...(skuId ? { skuId } : {}),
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

  const skuMap = new Map(skus.map((s) => [s.id, s]));
  const whMap = new Map(warehouses.map((w) => [w.id, w]));
  const configMap = new Map(
    whSkuConfigs.map((c) => [`${c.skuId}:${c.warehouseId}`, c]),
  );
  const reconciledMap = new Map(
    reconciledPositions.map((p) => [`${p.skuId}:${p.warehouseId}`, p]),
  );

  // Rule lookup helper
  const ruleMap = new Map<string, (typeof ownershipRules)[number]>();
  for (const r of ownershipRules) {
    ruleMap.set(`${r.sourceSystemId}:${r.scopeKey}`, r);
  }
  const getSourceRule = (sourceSystemId: string | null, wId: string) => {
    if (!sourceSystemId) return null;
    return (
      ruleMap.get(`${sourceSystemId}:${wId}`) ??
      ruleMap.get(`${sourceSystemId}:ALL`) ??
      null
    );
  };

  // Fallback snapshots grouped by sku:warehouse
  const fallbackSnapByPair = new Map<string, typeof snapshotItems>();
  for (const item of snapshotItems) {
    const key = `${item.skuId}:${item.warehouseId}`;
    const arr = fallbackSnapByPair.get(key) ?? [];
    arr.push(item);
    fallbackSnapByPair.set(key, arr);
  }

  // Supplier lead times & cost per SKU
  const latestLeadTimeBySupSku = new Map<string, number>();
  for (const lt of leadTimes) {
    if (!latestLeadTimeBySupSku.has(lt.supplierSkuId)) {
      latestLeadTimeBySupSku.set(lt.supplierSkuId, lt.leadTimeDays);
    }
  }

  const supplierTermsBySku = new Map<string, typeof supplierSkus>();
  for (const ss of supplierSkus) {
    if (!ss.supplier.isActive) continue;
    const list = supplierTermsBySku.get(ss.skuId) ?? [];
    list.push(ss);
    supplierTermsBySku.set(ss.skuId, list);
  }

  const resolveSupplierAndCost = (
    targetSkuId: string,
    latestSnapCost: number | null,
  ): {
    effectiveLeadTimeDays: number | null;
    unitCost: number | null;
    costBasis: VerifiedCostBasis | null;
    supplierRecordIds: string[];
  } => {
    const sku = skuMap.get(targetSkuId)!;
    const terms = supplierTermsBySku.get(targetSkuId) ?? [];
    const primary = terms.find((t) => t.isPrimary) ?? terms[0] ?? null;

    let effectiveLeadTimeDays: number | null = null;
    if (primary) {
      effectiveLeadTimeDays =
        latestLeadTimeBySupSku.get(primary.id) ??
        primary.leadTimeDays ??
        primary.supplier.defaultLeadTimeDays ??
        null;
    }

    const skuCost = toNum(sku.unitCost);
    const primarySupCost = primary ? toNum(primary.unitCost) : null;

    let unitCost: number | null = null;
    let costBasis: VerifiedCostBasis | null = null;
    if (skuCost !== null) {
      unitCost = skuCost;
      costBasis = "SKU_UNIT_COST";
    } else if (primarySupCost !== null) {
      unitCost = primarySupCost;
      costBasis = "SUPPLIER_PRIMARY_COST";
    } else if (latestSnapCost !== null) {
      unitCost = latestSnapCost;
      costBasis = "SNAPSHOT_UNIT_COST";
    }

    return {
      effectiveLeadTimeDays,
      unitCost,
      costBasis,
      supplierRecordIds: primary ? [primary.id] : [],
    };
  };

  // Discover all active (skuId, warehouseId) pairs with any signal in org
  const pairKeys = new Set<string>();
  for (const p of reconciledPositions) {
    if (skuMap.has(p.skuId) && whMap.has(p.warehouseId)) {
      pairKeys.add(`${p.skuId}:${p.warehouseId}`);
    }
  }
  for (const item of snapshotItems) {
    if (skuMap.has(item.skuId) && whMap.has(item.warehouseId)) {
      pairKeys.add(`${item.skuId}:${item.warehouseId}`);
    }
  }
  for (const sd of salesDailyRows) {
    if (sd.warehouseId && skuMap.has(sd.skuId) && whMap.has(sd.warehouseId)) {
      pairKeys.add(`${sd.skuId}:${sd.warehouseId}`);
    } else if (!sd.warehouseId && warehouses.length === 1 && skuMap.has(sd.skuId)) {
      pairKeys.add(`${sd.skuId}:${warehouses[0]!.id}`);
    }
  }
  for (const poi of purchaseOrderItems) {
    const wh = poi.purchaseOrder.destinationWarehouseId;
    if (skuMap.has(poi.skuId) && whMap.has(wh)) {
      pairKeys.add(`${poi.skuId}:${wh}`);
    }
  }
  for (const tr of transferItems) {
    const wh = tr.stockTransfer.destinationWarehouseId;
    if (skuMap.has(tr.skuId) && whMap.has(wh)) {
      pairKeys.add(`${tr.skuId}:${wh}`);
    }
  }

  let computedCount = 0;
  let warningCount = 0;
  let unavailableCount = 0;

  const calculationRun = await prisma.$transaction(async (tx) => {
    const run = await tx.calculationRun.create({
      data: {
        organizationId,
        triggeredByUserId,
        triggerType,
        status: "COMPLETED",
        asOfDate,
        formulaVersion: CALCULATION_ENGINE_VERSION,
        startedAt: new Date(),
      },
    });

    for (const pairKey of pairKeys) {
      const [sId, wId] = pairKey.split(":") as [string, string];
      const sku = skuMap.get(sId);
      const wh = whMap.get(wId);
      if (!sku || !wh) continue;

      const whConfig = configMap.get(pairKey);
      if (whConfig && !whConfig.isStockingEnabled) continue;

      const rec = reconciledMap.get(pairKey) ?? null;
      const snaps = fallbackSnapByPair.get(pairKey) ?? [];
      const distinctSnapSources = new Set(
        snaps.map((s) => s.snapshot.sourceSystemId).filter(Boolean),
      );

      let availInput;
      let latestSnapCost: number | null = null;
      let snapshotTimestampIso: string | null;

      if (rec) {
        const rule = getSourceRule(rec.authoritativeSourceSystemId, wId);
        const matchingSnap = snaps.find(
          (s) => s.snapshot.id === rec.authoritativeSnapshotId,
        );
        latestSnapCost = matchingSnap ? toNum(matchingSnap.unitCost) : null;
        snapshotTimestampIso = matchingSnap
          ? matchingSnap.snapshot.snapshotAt.toISOString()
          : rec.reconciledAt.toISOString();

        // Only apply movements occurring strictly after reconciliation timestamp to prevent double counting.
        const laterMoves = movements.filter(
          (m) =>
            m.skuId === sId &&
            m.warehouseId === wId &&
            m.occurredAt > rec.reconciledAt,
        );
        const signedCorrectionQty = laterMoves.reduce(
          (acc, m) => acc + m.quantityDelta,
          0,
        );

        availInput = {
          onHandQty: rec.onHandQty,
          reservedQty: rec.reservedQty,
          damagedQty: rec.damagedQty,
          blockedQty: rec.blockedQty,
          reportedAvailableQty: rec.availableQty,
          inTransitQty: rec.inTransitQty,
          sourceIncludesReserved: rule?.includesReservedQty ?? true,
          sourceIncludesDamaged: rule?.includesDamagedQty ?? true,
          sourceIncludesBlocked: rule?.includesBlockedQty ?? true,
          sourceIncludesInTransit: rule?.includesInTransitQty ?? false,
          reportedAvailableAlreadyExcludesUnavailable: true,
          signedCorrectionQty,
          snapshotAt: snapshotTimestampIso,
          asOfDate: asOfIso,
          hasUnresolvedConflict: rec.status === "CONFLICT_UNRESOLVED",
          sourceRecordIds: rec.authoritativeSnapshotId
            ? [rec.authoritativeSnapshotId]
            : [rec.id],
        };
      } else if (snaps.length > 0 && distinctSnapSources.size <= 1) {
        const latest = snaps[0]!;
        const rule = getSourceRule(latest.snapshot.sourceSystemId, wId);
        latestSnapCost = toNum(latest.unitCost);
        snapshotTimestampIso = latest.snapshot.snapshotAt.toISOString();
        const laterMoves = movements.filter(
          (m) =>
            m.skuId === sId &&
            m.warehouseId === wId &&
            m.occurredAt > latest.snapshot.snapshotAt,
        );
        availInput = {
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
          reportedAvailableAlreadyExcludesUnavailable: true,
          signedCorrectionQty: laterMoves.reduce(
            (acc, m) => acc + m.quantityDelta,
            0,
          ),
          snapshotAt: snapshotTimestampIso,
          asOfDate: asOfIso,
          hasUnresolvedConflict: false,
          sourceRecordIds: [latest.snapshot.id],
        };
      } else {
        availInput = {
          onHandQty: null,
          reservedQty: null,
          damagedQty: null,
          blockedQty: null,
          reportedAvailableQty: null,
          inTransitQty: null,
          asOfDate: asOfIso,
          hasUnresolvedConflict: distinctSnapSources.size > 1,
          sourceRecordIds: snaps.map((s) => s.snapshot.id),
        };
      }

      const availTrace = calculateAvailableStock(availInput);

      // Inbound lines for (skuId, warehouseId)
      const poLines: InboundPoLineInput[] = purchaseOrderItems
        .filter(
          (i) => i.skuId === sId && i.purchaseOrder.destinationWarehouseId === wId,
        )
        .map((i) => ({
          poLineId: i.id,
          poNumber: i.purchaseOrder.poNumber,
          status: i.purchaseOrder.status,
          orderedQty: i.orderedQty,
          receivedQty: i.receivedQty,
          cancelledQty: i.cancelledQty,
          expectedDeliveryDate: i.purchaseOrder.expectedDeliveryDate
            ? i.purchaseOrder.expectedDeliveryDate.toISOString()
            : null,
        }));

      const trLines: InboundTransferLineInput[] = transferItems
        .filter(
          (t) =>
            t.skuId === sId && t.stockTransfer.destinationWarehouseId === wId,
        )
        .map((t) => ({
          transferItemId: t.id,
          transferNumber: t.stockTransfer.transferNumber,
          status: t.stockTransfer.status,
          requestedQty: t.requestedQty,
          shippedQty: t.shippedQty,
          receivedQty: t.receivedQty,
          expectedArrivalDate: t.stockTransfer.expectedArrivalDate
            ? t.stockTransfer.expectedArrivalDate.toISOString()
            : null,
        }));

      const inboundTrace = calculateEligibleInbound({
        purchaseOrderLines: poLines,
        transferLines: trLines,
        asOfDate: asOfIso,
      });

      // Sales & returns scoped cleanly per warehouse (or single-warehouse org global rows)
      const whSales = salesDailyRows
        .filter(
          (s) =>
            s.skuId === sId &&
            (s.warehouseId === wId ||
              (s.warehouseId === null && warehouses.length === 1)),
        )
        .map((s) => ({
          recordId: s.id,
          salesDate: s.salesDate.toISOString(),
          unitsSold: s.unitsSold,
        }));

      const whReturns = salesReturns
        .filter(
          (r) =>
            r.skuId === sId &&
            (r.warehouseId === wId ||
              (r.warehouseId === null && warehouses.length === 1)),
        )
        .map((r) => ({
          returnId: r.id,
          returnDate: r.returnDate.toISOString(),
          returnedQty: r.returnedQty,
          deductFromDemand: !r.isResellable,
        }));

      const histTrace = calculateHistoricalDailyDemand({
        dailySales: whSales,
        returns: whReturns,
        asOfDate: asOfIso,
        lookbackDays: 30,
        minUnavailableDays: 7,
        minHistoryDaysForForecast: org.minHistoryDaysForForecast,
      });

      const forecastTrace = calculateForecastDailyDemand({
        historical: histTrace,
        method: "TRAILING_MEAN",
        asOfDate: asOfIso,
      });

      const safetyDays =
        whConfig?.safetyStockDays ??
        sku.safetyStockDays ??
        org.defaultSafetyStockDays;
      const safetyMethod: SafetyStockStrategyMethod =
        org.safetyStockMethod === "STATISTICAL_SERVICE_LEVEL"
          ? "STATISTICAL_SERVICE_LEVEL"
          : "DAYS_OF_COVER";

      const safetyTrace = calculateSafetyStock({
        forecast: forecastTrace,
        method: safetyMethod,
        safetyStockDays: safetyDays,
        asOfDate: asOfIso,
      });

      const coverTrace = calculateStockCover({
        availableStock: availTrace,
        forecast: forecastTrace,
        asOfDate: asOfIso,
      });

      const {
        effectiveLeadTimeDays,
        unitCost,
        costBasis,
        supplierRecordIds,
      } = resolveSupplierAndCost(sId, latestSnapCost);

      const ltdTrace = calculateLeadTimeDemand({
        forecast: forecastTrace,
        supplierLeadTimeDays: effectiveLeadTimeDays,
        asOfDate: asOfIso,
      });

      const ropTrace = calculateReorderPoint({
        leadTimeDemand: ltdTrace,
        safetyStock: safetyTrace,
        asOfDate: asOfIso,
      });

      const targetTrace = calculateTargetStock({
        forecast: forecastTrace,
        supplierLeadTimeDays: effectiveLeadTimeDays,
        reviewPeriodDays: org.defaultReviewPeriodDays,
        safetyStock: safetyTrace,
        asOfDate: asOfIso,
      });

      const netReqTrace = calculateNetPurchaseRequirement({
        targetStock: targetTrace,
        availableStock: availTrace,
        eligibleInbound: inboundTrace,
        asOfDate: asOfIso,
      });

      const stockoutTrace = calculateStockoutDate({
        availableStock: availTrace,
        forecast: forecastTrace,
        eligibleInbound: inboundTrace,
        asOfDate: asOfIso,
      });

      const excessUnitsTrace = calculateExcessUnits({
        availableStock: availTrace,
        targetStock: targetTrace,
        asOfDate: asOfIso,
      });

      const excessValueTrace = calculateExcessValue({
        excessUnits: excessUnitsTrace,
        unitCost,
        costBasis,
        currencyCode: org.currencyCode,
        asOfDate: asOfIso,
      });

      const allWarnings: CalculationWarning[] = [
        ...availTrace.warnings,
        ...inboundTrace.warnings,
        ...forecastTrace.warnings,
        ...ltdTrace.warnings,
        ...excessValueTrace.warnings,
      ];
      const uniqueWarnings = Array.from(
        new Map(allWarnings.map((w) => [`${w.code}:${w.message}`, w])).values(),
      );

      const rowStatus = worseCalcStatus([
        availTrace.status,
        forecastTrace.status,
        ltdTrace.status,
      ]);

      if (rowStatus === "UNAVAILABLE") unavailableCount++;
      else if (uniqueWarnings.length > 0 || rowStatus !== "COMPUTED") warningCount++;
      else computedCount++;

      const fullTrace = {
        formulaVersion: CALCULATION_ENGINE_VERSION,
        calculatedAt: asOfIso,
        warnings: uniqueWarnings,
        supplierRecordIds,
        steps: {
          availableStock: availTrace,
          eligibleInbound: inboundTrace,
          historicalDemand: histTrace,
          forecastDemand: forecastTrace,
          safetyStock: safetyTrace,
          stockCover: coverTrace,
          leadTimeDemand: ltdTrace,
          reorderPoint: ropTrace,
          targetStock: targetTrace,
          netPurchaseRequirement: netReqTrace,
          stockoutProjection: stockoutTrace,
          excessUnits: excessUnitsTrace,
          excessValue: excessValueTrace,
        },
      };

      await tx.inventoryCalculationResult.upsert({
        where: {
          organizationId_skuId_warehouseId: {
            organizationId,
            skuId: sId,
            warehouseId: wId,
          },
        },
        update: {
          calculationRunId: run.id,
          onHandQty: availTrace.value?.onHandQty ?? null,
          reservedQty: availTrace.value?.reservedQty ?? null,
          damagedQty: availTrace.value?.damagedQty ?? null,
          blockedQty: availTrace.value?.blockedQty ?? null,
          availableQty: availTrace.value?.availableQty ?? null,
          inTransitQty: availTrace.value?.inTransitQty ?? null,
          eligibleInboundQty:
            inboundTrace.value?.totalEligibleInboundQty ?? 0,
          unconfirmedPoQty: inboundTrace.value?.unconfirmedPoQty ?? 0,
          historicalDailyDemand: histTrace.value?.dailyDemand ?? null,
          forecastDailyDemand: forecastTrace.value?.dailyDemand ?? null,
          safetyStockQty: safetyTrace.value?.units ?? null,
          safetyStockMethod: safetyMethod,
          stockCoverDays: coverTrace.value?.coverDays ?? null,
          leadTimeDemandQty: ltdTrace.value,
          reorderPointQty: ropTrace.value,
          targetStockQty: targetTrace.value,
          netPurchaseRequirementQty:
            netReqTrace.value?.netRequirementExact ?? null,
          recommendedOrderQty: netReqTrace.value?.recommendedOrderQty ?? null,
          stockoutDate: stockoutTrace.value?.stockoutDate
            ? new Date(`${stockoutTrace.value.stockoutDate}T00:00:00.000Z`)
            : null,
          daysUntilStockout: stockoutTrace.value?.daysUntilStockout ?? null,
          hasPartialStockout:
            stockoutTrace.value?.hasPartialStockout ?? false,
          excessUnits: excessUnitsTrace.value,
          excessValueAmount: excessValueTrace.value?.amount ?? null,
          unitCost,
          costBasis,
          currencyCode: org.currencyCode,
          effectiveLeadTimeDays,
          status: rowStatus,
          traceJson: fullTrace as unknown as object,
          calculatedAt: asOfDate,
        },
        create: {
          organizationId,
          calculationRunId: run.id,
          skuId: sId,
          warehouseId: wId,
          onHandQty: availTrace.value?.onHandQty ?? null,
          reservedQty: availTrace.value?.reservedQty ?? null,
          damagedQty: availTrace.value?.damagedQty ?? null,
          blockedQty: availTrace.value?.blockedQty ?? null,
          availableQty: availTrace.value?.availableQty ?? null,
          inTransitQty: availTrace.value?.inTransitQty ?? null,
          eligibleInboundQty:
            inboundTrace.value?.totalEligibleInboundQty ?? 0,
          unconfirmedPoQty: inboundTrace.value?.unconfirmedPoQty ?? 0,
          historicalDailyDemand: histTrace.value?.dailyDemand ?? null,
          forecastDailyDemand: forecastTrace.value?.dailyDemand ?? null,
          safetyStockQty: safetyTrace.value?.units ?? null,
          safetyStockMethod: safetyMethod,
          stockCoverDays: coverTrace.value?.coverDays ?? null,
          leadTimeDemandQty: ltdTrace.value,
          reorderPointQty: ropTrace.value,
          targetStockQty: targetTrace.value,
          netPurchaseRequirementQty:
            netReqTrace.value?.netRequirementExact ?? null,
          recommendedOrderQty: netReqTrace.value?.recommendedOrderQty ?? null,
          stockoutDate: stockoutTrace.value?.stockoutDate
            ? new Date(`${stockoutTrace.value.stockoutDate}T00:00:00.000Z`)
            : null,
          daysUntilStockout: stockoutTrace.value?.daysUntilStockout ?? null,
          hasPartialStockout:
            stockoutTrace.value?.hasPartialStockout ?? false,
          excessUnits: excessUnitsTrace.value,
          excessValueAmount: excessValueTrace.value?.amount ?? null,
          unitCost,
          costBasis,
          currencyCode: org.currencyCode,
          effectiveLeadTimeDays,
          status: rowStatus,
          traceJson: fullTrace as unknown as object,
          calculatedAt: asOfDate,
        },
      });

      await tx.demandForecast.create({
        data: {
          organizationId,
          skuId: sId,
          warehouseId: wId,
          forecastDate: asOfDate,
          horizonDays: 30,
          expectedDailyQty: forecastTrace.value?.dailyDemand ?? null,
          confidenceStatus: toConfidenceStatus(forecastTrace.status),
          historyDaysUsed: forecastTrace.value?.historyDaysUsed ?? 0,
          methodCode: forecastTrace.value?.method ?? "TRAILING_MEAN",
          calculatedAt: asOfDate,
        },
      });
    }

    const totalEvaluated = pairKeys.size;
    const finalizedRun = await tx.calculationRun.update({
      where: { organizationId_id: { organizationId, id: run.id } },
      data: {
        totalPositionsEvaluated: totalEvaluated,
        computedCount,
        warningCount,
        unavailableCount,
        completedAt: new Date(),
      },
    });

    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: triggeredByUserId,
        action: "CALCULATION_RUN_COMPLETED",
        entityType: "CalculationRun",
        entityId: run.id,
        metadataJson: {
          triggerType,
          formulaVersion: CALCULATION_ENGINE_VERSION,
          totalPositionsEvaluated: totalEvaluated,
          computedCount,
          warningCount,
          unavailableCount,
        },
      },
    });

    return finalizedRun;
  });

  return calculationRun;
}
