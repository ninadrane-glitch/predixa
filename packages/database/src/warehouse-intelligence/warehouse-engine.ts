import {
  calculateAvailableStock,
  calculateEligibleInbound,
  calculateTransferableSurplus,
  calculateDestinationRequirement,
  classifyExistingProposal,
  evaluateTransferProposal,
  isDecidedProposal,
  type StockoutRiskLabel,
  type SupplierReplenishmentInput,
  type TransferLaneInput,
  type WarehouseComparisonItem,
  type WarehouseDashboardCard,
  type WarehouseSkuPositionInput,
} from "@aii/shared";
import type { PrismaClient } from "../index.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface LoadedWarehouseContext {
  warehouses: Array<{
    id: string;
    code: string;
    name: string;
    city: string | null;
    state: string | null;
  }>;
  skuPositions: WarehouseSkuPositionInput[];
  comparisonRows: WarehouseComparisonItem[];
  laneMap: Map<string, TransferLaneInput>;
  supplierBySku: Map<string, SupplierReplenishmentInput>;
}

/**
 * Loads authoritative per-(sku, warehouse) contexts reusing Stage 6/7/8 persisted data
 * without duplicating or fabricating missing costs, demand, or stock buckets.
 */
export async function loadWarehouseIntelligenceContext(params: {
  prisma: PrismaClient;
  organizationId: string;
  asOfDate?: Date;
}): Promise<LoadedWarehouseContext> {
  const { prisma, organizationId, asOfDate = new Date() } = params;
  const asOfIso = asOfDate.toISOString();

  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
  });

  const [
    warehouses,
    skus,
    whConfigs,
    calcResults,
    stockoutSnaps,
    reconciledPositions,
    snapshotItems,
    poItems,
    transferItems,
    supplierSkus,
    leadTimes,
    lanes,
  ] = await Promise.all([
    prisma.warehouse.findMany({
      where: { organizationId, isActive: true },
      orderBy: [{ code: "asc" }],
    }),
    prisma.sKU.findMany({
      where: { organizationId, isActive: true },
      include: {
        product: {
          select: {
            categoryId: true,
            category: { select: { name: true } },
          },
        },
      },
      orderBy: [{ skuCode: "asc" }],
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
    prisma.reconciledInventoryPosition.findMany({
      where: { organizationId },
    }),
    prisma.inventorySnapshotItem.findMany({
      where: { organizationId },
      include: {
        snapshot: { select: { id: true, snapshotAt: true } },
      },
      orderBy: [{ snapshot: { snapshotAt: "desc" } }, { createdAt: "desc" }],
    }),
    prisma.purchaseOrderItem.findMany({
      where: {
        organizationId,
        purchaseOrder: {
          status: { in: ["CONFIRMED", "PARTIALLY_RECEIVED"] },
        },
      },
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
      where: {
        organizationId,
        stockTransfer: {
          status: { in: ["APPROVED", "IN_TRANSIT"] },
        },
      },
      include: {
        stockTransfer: {
          select: {
            id: true,
            transferNumber: true,
            status: true,
            sourceWarehouseId: true,
            destinationWarehouseId: true,
            dispatchedAt: true,
            expectedArrivalDate: true,
          },
        },
      },
    }),
    prisma.supplierSKU.findMany({
      where: { organizationId, isActive: true },
      include: {
        supplier: {
          select: {
            id: true,
            name: true,
            defaultLeadTimeDays: true,
            isActive: true,
          },
        },
      },
    }),
    prisma.supplierLeadTime.findMany({
      where: { organizationId, effectiveFrom: { lte: asOfDate } },
      orderBy: { effectiveFrom: "desc" },
    }),
    prisma.warehouseTransferLane.findMany({
      where: { organizationId, isActive: true },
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

  const latestLtBySupSku = new Map<string, number>();
  for (const lt of leadTimes) {
    if (!latestLtBySupSku.has(lt.supplierSkuId)) {
      latestLtBySupSku.set(lt.supplierSkuId, lt.leadTimeDays);
    }
  }

  const supplierBySku = new Map<string, SupplierReplenishmentInput>();
  const termsBySku = new Map<string, typeof supplierSkus>();
  for (const ss of supplierSkus) {
    if (!ss.supplier.isActive) continue;
    const arr = termsBySku.get(ss.skuId) ?? [];
    arr.push(ss);
    termsBySku.set(ss.skuId, arr);
  }
  for (const [sId, terms] of termsBySku.entries()) {
    const primary = terms.find((t) => t.isPrimary) ?? terms[0];
    if (!primary) continue;
    const lt =
      latestLtBySupSku.get(primary.id) ??
      primary.leadTimeDays ??
      primary.supplier.defaultLeadTimeDays ??
      null;
    supplierBySku.set(sId, {
      supplierId: primary.supplier.id,
      supplierName: primary.supplier.name,
      leadTimeDays: lt,
      unitCost: toNum(primary.unitCost),
      moqUnits: primary.moqUnits,
    });
  }

  const laneMap = new Map<string, TransferLaneInput>();
  for (const l of lanes) {
    laneMap.set(`${l.sourceWarehouseId}:${l.destinationWarehouseId}`, {
      id: l.id,
      transitDays: l.transitDays,
      transferCostPerUnit: toNum(l.transferCostPerUnit),
      fixedTransferCost: toNum(l.fixedTransferCost),
      packSize: l.packSize,
      minTransferQty: l.minTransferQty,
    });
  }

  const skuPositions: WarehouseSkuPositionInput[] = [];
  const comparisonRows: WarehouseComparisonItem[] = [];

  for (const sku of skus) {
    const supInfo = supplierBySku.get(sku.id) ?? null;

    for (const wh of warehouses) {
      const pairKey = `${sku.id}:${wh.id}`;
      const whCfg = configMap.get(pairKey);
      if (whCfg && !whCfg.isStockingEnabled) continue;

      const calc = calcMap.get(pairKey) ?? null;
      const risk = riskMap.get(pairKey) ?? null;
      const rec = reconciledMap.get(pairKey) ?? null;
      const snap = latestSnapByPair.get(pairKey) ?? null;

      // Distinct stock buckets
      let onHandQty: number | null = calc?.onHandQty ?? null;
      let reservedQty: number | null = calc?.reservedQty ?? null;
      let damagedQty: number | null = calc?.damagedQty ?? null;
      let blockedQty: number | null = calc?.blockedQty ?? null;
      let availableQty: number | null =
        calc?.availableQty ?? risk?.availableQty ?? null;
      let inTransitQty: number | null = calc?.inTransitQty ?? null;

      if (calc === null) {
        if (rec) {
          if (rec.status !== "CONFLICT_UNRESOLVED") {
            onHandQty = rec.onHandQty;
            reservedQty = rec.reservedQty;
            damagedQty = rec.damagedQty;
            blockedQty = rec.blockedQty;
            availableQty = rec.availableQty;
            inTransitQty = rec.inTransitQty;
          }
        } else if (snap) {
          const availCalc = calculateAvailableStock({
            onHandQty: snap.onHandQty,
            reservedQty: snap.reservedQty,
            damagedQty: snap.damagedQty,
            blockedQty: snap.blockedQty,
            reportedAvailableQty: snap.availableQty,
            inTransitQty: snap.inTransitQty,
            snapshotAt: snap.snapshot.snapshotAt.toISOString(),
            asOfDate: asOfIso,
          });
          if (availCalc.value) {
            onHandQty = availCalc.value.onHandQty;
            reservedQty = availCalc.value.reservedQty;
            damagedQty = availCalc.value.damagedQty;
            blockedQty = availCalc.value.blockedQty;
            availableQty = availCalc.value.availableQty;
            inTransitQty = availCalc.value.inTransitQty;
          }
        }
      }

      // Eligible inbound at destination
      const destPoLines = poItems.filter(
        (p) =>
          p.skuId === sku.id &&
          p.purchaseOrder.destinationWarehouseId === wh.id,
      );
      const destTrLines = transferItems.filter(
        (t) =>
          t.skuId === sku.id &&
          t.stockTransfer.destinationWarehouseId === wh.id,
      );

      let eligibleInboundQty = calc?.eligibleInboundQty ?? null;
      if (eligibleInboundQty === null) {
        const inboundEval = calculateEligibleInbound({
          purchaseOrderLines: destPoLines.map((p) => ({
            poLineId: p.id,
            poNumber: p.purchaseOrder.poNumber,
            status: p.purchaseOrder.status,
            orderedQty: p.orderedQty,
            receivedQty: p.receivedQty,
            cancelledQty: p.cancelledQty,
            expectedDeliveryDate: p.purchaseOrder.expectedDeliveryDate
              ? p.purchaseOrder.expectedDeliveryDate.toISOString()
              : null,
          })),
          transferLines: destTrLines.map((t) => ({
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
          asOfDate: asOfIso,
        });
        eligibleInboundQty = inboundEval.value?.totalEligibleInboundQty ?? 0;
      }
      const resolvedEligibleInboundQty: number = eligibleInboundQty;

      // Outbound committed stock at this source warehouse (excluding already-reflected post-dispatch snapshots)
      const latestSourceSnapAt = rec?.reconciledAt ?? snap?.snapshot.snapshotAt ?? null;
      let committedOutboundTransferQty = 0;
      for (const tr of transferItems) {
        if (
          tr.skuId !== sku.id ||
          tr.stockTransfer.sourceWarehouseId !== wh.id
        ) {
          continue;
        }
        if (tr.stockTransfer.status === "APPROVED") {
          committedOutboundTransferQty += Math.max(
            0,
            tr.requestedQty - tr.shippedQty,
          );
        } else if (
          tr.stockTransfer.status === "IN_TRANSIT" &&
          tr.stockTransfer.dispatchedAt !== null &&
          (latestSourceSnapAt === null ||
            tr.stockTransfer.dispatchedAt > latestSourceSnapAt)
        ) {
          committedOutboundTransferQty += Math.max(0, tr.shippedQty);
        }
      }

      const forecastDailyDemand =
        toNum(risk?.forecastDailyDemand) ??
        toNum(calc?.forecastDailyDemand) ??
        null;

      const effectiveSafetyDays =
        whCfg?.safetyStockDays ??
        sku.safetyStockDays ??
        org.defaultSafetyStockDays;

      const safetyStockQty =
        toNum(calc?.safetyStockQty) ??
        (forecastDailyDemand !== null
          ? round4(forecastDailyDemand * effectiveSafetyDays)
          : null);

      const effectiveLt =
        calc?.effectiveLeadTimeDays ?? supInfo?.leadTimeDays ?? null;

      const targetStockQty =
        toNum(calc?.targetStockQty) ??
        (forecastDailyDemand !== null &&
        effectiveLt !== null &&
        safetyStockQty !== null
          ? round4(
              forecastDailyDemand * (effectiveLt + org.defaultReviewPeriodDays) +
                safetyStockQty,
            )
          : null);

      const stockCoverDays =
        toNum(risk?.simpleStockCoverDays) ??
        toNum(calc?.stockCoverDays) ??
        (availableQty !== null &&
        forecastDailyDemand !== null &&
        forecastDailyDemand > 0
          ? round4(availableQty / forecastDailyDemand)
          : null);

      const riskLabel: StockoutRiskLabel | null = risk?.riskLabel ?? null;
      const timePhasedStockoutDate = risk?.timePhasedStockoutDate
        ? risk.timePhasedStockoutDate.toISOString().slice(0, 10)
        : calc?.stockoutDate
          ? calc.stockoutDate.toISOString().slice(0, 10)
          : null;
      const daysUntilStockout =
        risk?.daysUntilStockout ?? calc?.daysUntilStockout ?? null;

      const unitCost =
        toNum(calc?.unitCost) ??
        toNum(sku.unitCost) ??
        supInfo?.unitCost ??
        null;

      const excessUnits =
        toNum(calc?.excessUnits) ??
        (availableQty !== null && targetStockQty !== null
          ? round4(Math.max(0, availableQty - targetStockQty))
          : null);

      const posInput: WarehouseSkuPositionInput = {
        skuId: sku.id,
        skuCode: sku.skuCode,
        skuName: sku.name,
        warehouseId: wh.id,
        warehouseCode: wh.code,
        warehouseName: wh.name,
        availableQty,
        eligibleInboundQty: resolvedEligibleInboundQty,
        forecastDailyDemand,
        stockCoverDays,
        safetyStockQty,
        targetStockQty,
        riskLabel,
        timePhasedStockoutDate,
        daysUntilStockout,
        committedOutboundTransferQty,
        isTransferOutAllowed: whCfg?.isTransferOutAllowed ?? true,
        minTransferReserveUnits: whCfg?.minTransferReserveUnits ?? 0,
        transferPackSize: whCfg?.transferPackSize ?? null,
        minTransferQty: whCfg?.minTransferQty ?? null,
        unitCost,
        snapshotIds: snap ? [snap.snapshot.id] : [],
        poIds: destPoLines.map((p) => p.purchaseOrder.id),
      };

      skuPositions.push(posInput);

      const surplusEval = calculateTransferableSurplus(posInput);
      const destNeedEval = calculateDestinationRequirement(posInput);

      comparisonRows.push({
        skuId: sku.id,
        skuCode: sku.skuCode,
        skuName: sku.name,
        categoryId: sku.product?.categoryId ?? null,
        categoryName: sku.product?.category?.name ?? null,
        warehouseId: wh.id,
        warehouseCode: wh.code,
        warehouseName: wh.name,
        onHandQty,
        reservedQty,
        damagedQty,
        blockedQty,
        availableQty,
        inTransitQty,
        forecastDailyDemand,
        stockCoverDays,
        safetyStockQty,
        eligibleInboundQty: resolvedEligibleInboundQty,
        targetStockQty,
        projectedShortageQty: destNeedEval.requirementQty,
        transferableSurplusQty: surplusEval.surplusQty,
        riskLabel,
        timePhasedStockoutDate,
        excessUnits,
        unitCost,
        inventoryValueAmount:
          availableQty !== null && unitCost !== null
            ? round2(availableQty * unitCost)
            : null,
        isTransferOutAllowed: posInput.isTransferOutAllowed,
        minTransferReserveUnits: posInput.minTransferReserveUnits,
        committedOutboundTransferQty,
      });
    }
  }

  return {
    warehouses: warehouses.map((w) => ({
      id: w.id,
      code: w.code,
      name: w.name,
      city: w.city,
      state: w.state,
    })),
    skuPositions,
    comparisonRows,
    laneMap,
    supplierBySku,
  };
}

/**
 * Builds warehouse-wise dashboard metrics strictly from actual persisted data.
 */
export async function buildWarehouseDashboard(params: {
  prisma: PrismaClient;
  organizationId: string;
}): Promise<{
  warehouses: WarehouseDashboardCard[];
  totalTransferOpportunities: number;
}> {
  const { prisma, organizationId } = params;
  const ctx = await loadWarehouseIntelligenceContext({ prisma, organizationId });

  const activeTransferRecs = await prisma.recommendation.findMany({
    where: {
      organizationId,
      type: "INTER_WAREHOUSE_TRANSFER",
      isLatest: true,
      workflowStatus: { not: "REJECTED" },
    },
    select: {
      id: true,
      warehouseId: true,
      sourceWarehouseId: true,
      recommendedQty: true,
      editedQty: true,
    },
  });

  const inboundCountByWh = new Map<string, number>();
  const outboundCountByWh = new Map<string, number>();
  for (const r of activeTransferRecs) {
    if (r.warehouseId) {
      inboundCountByWh.set(
        r.warehouseId,
        (inboundCountByWh.get(r.warehouseId) ?? 0) + 1,
      );
    }
    if (r.sourceWarehouseId) {
      outboundCountByWh.set(
        r.sourceWarehouseId,
        (outboundCountByWh.get(r.sourceWarehouseId) ?? 0) + 1,
      );
    }
  }

  const cards: WarehouseDashboardCard[] = ctx.warehouses.map((wh) => {
    const rows = ctx.comparisonRows.filter((r) => r.warehouseId === wh.id);

    let knownValueSum = 0;
    let knownValueCount = 0;
    let missingCostSkuCount = 0;

    let availableUnits = 0;
    let onHandUnits = 0;
    let reservedUnits = 0;
    let damagedUnits = 0;
    let blockedUnits = 0;
    let inTransitUnits = 0;

    let demandSum = 0;
    let demandKnownCount = 0;
    let unattributedDemandSkuCount = 0;
    let availableUnitsWithDemand = 0;

    let criticalSkuCount = 0;
    let excessSkuCount = 0;
    let transferableSurplusUnits = 0;

    for (const r of rows) {
      if (r.availableQty !== null) {
        availableUnits += r.availableQty;
        if (r.inventoryValueAmount !== null) {
          knownValueSum += r.inventoryValueAmount;
          knownValueCount++;
        } else {
          missingCostSkuCount++;
        }
      }
      if (r.onHandQty !== null) onHandUnits += r.onHandQty;
      if (r.reservedQty !== null) reservedUnits += r.reservedQty;
      if (r.damagedQty !== null) damagedUnits += r.damagedQty;
      if (r.blockedQty !== null) blockedUnits += r.blockedQty;
      if (r.inTransitQty !== null) inTransitUnits += r.inTransitQty;

      if (r.forecastDailyDemand !== null) {
        demandSum += r.forecastDailyDemand;
        demandKnownCount++;
        if (r.availableQty !== null) {
          availableUnitsWithDemand += r.availableQty;
        }
      } else {
        unattributedDemandSkuCount++;
      }

      if (r.riskLabel === "CRITICAL") criticalSkuCount++;
      if (r.excessUnits !== null && r.excessUnits > 0) excessSkuCount++;
      transferableSurplusUnits += r.transferableSurplusQty;
    }

    const totalDailyDemand =
      demandKnownCount > 0 ? round4(demandSum) : null;
    const stockCoverDays =
      totalDailyDemand !== null && totalDailyDemand > 0
        ? round4(availableUnitsWithDemand / totalDailyDemand)
        : null;

    return {
      warehouseId: wh.id,
      warehouseCode: wh.code,
      warehouseName: wh.name,
      city: wh.city,
      state: wh.state,
      skuCount: rows.length,
      inventoryValueAmount:
        knownValueCount > 0 ? round2(knownValueSum) : null,
      missingCostSkuCount,
      availableUnits,
      onHandUnits,
      reservedUnits,
      damagedUnits,
      blockedUnits,
      inTransitUnits,
      totalDailyDemand,
      unattributedDemandSkuCount,
      stockCoverDays,
      criticalSkuCount,
      excessSkuCount,
      inboundTransferOpportunityCount: inboundCountByWh.get(wh.id) ?? 0,
      outboundSurplusOpportunityCount: outboundCountByWh.get(wh.id) ?? 0,
      transferableSurplusUnits,
    };
  });

  return {
    warehouses: cards,
    totalTransferOpportunities: activeTransferRecs.length,
  };
}

const EXISTING_TRANSFER_SELECT = {
  id: true,
  skuId: true,
  warehouseId: true,
  sourceWarehouseId: true,
  workflowStatus: true,
  lifecycleStatus: true,
  assignedToUserId: true,
  recommendedQty: true,
  editedQty: true,
  approvedQty: true,
  stockTransfer: { select: { status: true } },
} as const;

/** Past the draft stage, where the position figures already account for it. */
function isTransferUnderWay(r: { stockTransfer: { status: string } | null }): boolean {
  return (
    r.stockTransfer !== null &&
    r.stockTransfer.status !== "DRAFT" &&
    r.stockTransfer.status !== "RECOMMENDED"
  );
}

/**
 * Generates deterministic inter-warehouse transfer recommendations without violating source safety stock,
 * allocating greedy donor surplus carefully and flagging late transfers as infeasible for immediate shortages.
 */
export async function runWarehouseTransferAnalysis(params: {
  prisma: PrismaClient;
  organizationId: string;
  triggeredByUserId: string | null;
  asOfDate?: Date;
}) {
  const {
    prisma,
    organizationId,
    triggeredByUserId,
    asOfDate = new Date(),
  } = params;
  const asOfIso = asOfDate.toISOString();

  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
  });
  const ctx = await loadWarehouseIntelligenceContext({
    prisma,
    organizationId,
    asOfDate,
  });

  // Transfers somebody approved that have not left yet. Their units are still
  // on the source's shelf, so without this the same surplus would be promised
  // to a second warehouse on the next run.
  const approvedNotMoved = (
    await prisma.recommendation.findMany({
      where: { organizationId, type: "INTER_WAREHOUSE_TRANSFER", isLatest: true },
      select: EXISTING_TRANSFER_SELECT,
    })
  ).filter((r) => isDecidedProposal(r) && !isTransferUnderWay(r));
  const promisedOut = new Map<string, number>();
  const promisedIn = new Map<string, number>();
  for (const r of approvedNotMoved) {
    const qty = r.approvedQty ?? r.editedQty ?? r.recommendedQty;
    if (qty === null) continue;
    const outKey = `${r.skuId ?? ""}:${r.sourceWarehouseId ?? ""}`;
    const inKey = `${r.skuId ?? ""}:${r.warehouseId ?? ""}`;
    promisedOut.set(outKey, (promisedOut.get(outKey) ?? 0) + qty);
    promisedIn.set(inKey, (promisedIn.get(inKey) ?? 0) + qty);
  }

  // Group positions by SKU
  const bySku = new Map<string, WarehouseSkuPositionInput[]>();
  for (const position of ctx.skuPositions) {
    const pairKey = `${position.skuId}:${position.warehouseId}`;
    const p: WarehouseSkuPositionInput = {
      ...position,
      minTransferReserveUnits:
        position.minTransferReserveUnits + (promisedOut.get(pairKey) ?? 0),
      eligibleInboundQty: position.eligibleInboundQty + (promisedIn.get(pairKey) ?? 0),
    };
    const arr = bySku.get(p.skuId) ?? [];
    arr.push(p);
    bySku.set(p.skuId, arr);
  }

  const proposals: Array<
    NonNullable<ReturnType<typeof evaluateTransferProposal>> & {
      supplierId: string | null;
    }
  > = [];

  for (const [skuId, positions] of bySku.entries()) {
    if (positions.length < 2) continue;

    // Sort needy destinations by criticality and earliest stockout
    const destCandidates = positions
      .map((p) => ({
        pos: p,
        need: calculateDestinationRequirement(p).requirementQty ?? 0,
      }))
      .filter((x) => x.need > 0)
      .sort((a, b) => {
        const rankA = a.pos.riskLabel === "CRITICAL" ? 0 : a.pos.riskLabel === "HIGH" ? 1 : 2;
        const rankB = b.pos.riskLabel === "CRITICAL" ? 0 : b.pos.riskLabel === "HIGH" ? 1 : 2;
        if (rankA !== rankB) return rankA - rankB;
        return b.need - a.need;
      });

    // Track remaining surplus per source warehouse for this SKU so multi-destination splits never drop source below safety stock
    const remainingSurplusByWh = new Map<string, number>();
    for (const p of positions) {
      remainingSurplusByWh.set(
        p.warehouseId,
        calculateTransferableSurplus(p).surplusQty,
      );
    }

    const sup = ctx.supplierBySku.get(skuId) ?? null;

    for (const destEntry of destCandidates) {
      let remainingNeed = destEntry.need;
      if (remainingNeed <= 0) continue;

      // Evaluate all potential donor warehouses for this destination, ranking timely arrivals first
      const candidateEvaluations = positions
        .filter((s) => s.warehouseId !== destEntry.pos.warehouseId)
        .map((s) => {
          const availSurplus = remainingSurplusByWh.get(s.warehouseId) ?? 0;
          if (availSurplus <= 0) return null;

          // Override virtual remaining surplus + destination need into evaluation copies
          const lane =
            ctx.laneMap.get(`${s.warehouseId}:${destEntry.pos.warehouseId}`) ??
            null;
          const virtualSource: WarehouseSkuPositionInput = {
            ...s,
            minTransferReserveUnits:
              s.minTransferReserveUnits +
              Math.max(
                0,
                calculateTransferableSurplus(s).surplusQty - availSurplus,
              ),
          };
          const virtualDest: WarehouseSkuPositionInput = {
            ...destEntry.pos,
            eligibleInboundQty:
              destEntry.pos.eligibleInboundQty + (destEntry.need - remainingNeed),
          };

          return evaluateTransferProposal({
            source: virtualSource,
            destination: virtualDest,
            lane,
            supplierReplenishment: sup,
            asOfDate: asOfIso,
          });
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => {
          if (a.isFeasibleForImmediateShortage !== b.isFeasibleForImmediateShortage) {
            return a.isFeasibleForImmediateShortage ? -1 : 1;
          }
          const tA = a.transitDays ?? 9999;
          const tB = b.transitDays ?? 9999;
          if (tA !== tB) return tA - tB;
          return b.recommendedQty - a.recommendedQty;
        });

      for (const prop of candidateEvaluations) {
        const remSurplus = remainingSurplusByWh.get(prop.sourceWarehouseId) ?? 0;
        if (remSurplus <= 0 || remainingNeed <= 0) continue;

        // Re-evaluate strictly capped by current remainingSurplus & remainingNeed
        const allocated = Math.min(prop.recommendedQty, remSurplus, remainingNeed);
        if (allocated <= 0) continue;

        proposals.push({
          ...prop,
          recommendedQty: allocated,
          sourceAvailableAfter: prop.sourceAvailableBefore - allocated,
          supplierId: sup?.supplierId ?? null,
        });

        // Only consume virtual source surplus & destination need when timely/feasible (late options stay informational without consuming real stock twice? Wait: even if informational, only allocate physical surplus once across timely donors, or deduct cleanly)
        if (prop.isFeasibleForImmediateShortage) {
          remainingSurplusByWh.set(prop.sourceWarehouseId, remSurplus - allocated);
          remainingNeed -= allocated;
        } else {
          // Keep remainingNeed unmet for immediate fix, and don't propose 20 redundant late transfers if surplus is tight
          remainingSurplusByWh.set(prop.sourceWarehouseId, remSurplus - allocated);
        }
      }
    }
  }

  let keptDecisionCount = 0;

  // Persist recommendations inside transaction, archiving prior un-actioned proposals
  const saved = await prisma.$transaction(async (tx) => {
    const existing = await tx.recommendation.findMany({
      where: { organizationId, type: "INTER_WAREHOUSE_TRANSFER", isLatest: true },
      select: EXISTING_TRANSFER_SELECT,
    });
    const keptIds = new Set<string>();
    const toCreate = proposals.filter((p) => {
      const kept = existing.filter(
        (r) =>
          r.skuId === p.skuId &&
          r.warehouseId === p.destinationWarehouseId &&
          r.sourceWarehouseId === p.sourceWarehouseId &&
          classifyExistingProposal(
            { ...r, countedAsInbound: isTransferUnderWay(r) },
            p.recommendedQty,
          ) === "KEEP",
      );
      for (const r of kept) keptIds.add(r.id);
      return kept.length === 0;
    });
    keptDecisionCount = proposals.length - toCreate.length;

    await tx.recommendation.updateMany({
      where: {
        organizationId,
        type: "INTER_WAREHOUSE_TRANSFER",
        isLatest: true,
        workflowStatus: { in: ["PROPOSED", "IN_REVIEW"] },
        id: { notIn: [...keptIds] },
      },
      data: { isLatest: false },
    });

    const createdIds: string[] = [];
    for (const p of toCreate) {
      const rec = await tx.recommendation.create({
        data: {
          organizationId,
          type: "INTER_WAREHOUSE_TRANSFER",
          priorityScore: p.priorityScore,
          priorityBand: p.priorityBand,
          confidenceStatus: p.confidenceStatus,
          workflowStatus: "PROPOSED",
          isLatest: true,
          skuId: p.skuId,
          warehouseId: p.destinationWarehouseId,
          sourceWarehouseId: p.sourceWarehouseId,
          supplierId: p.supplierId,
          recommendedQty: p.recommendedQty,
          financialImpactAmount: p.estimatedTransferCost,
          currencyCode: org.currencyCode,
          summary: p.summary,
          calculatedAt: asOfDate,
          metadataJson: {
            feasibilityStatus: p.feasibilityStatus,
            isFeasibleForImmediateShortage: p.isFeasibleForImmediateShortage,
            feasibilityExplanation: p.feasibilityExplanation,
            maxSafeTransferQty: p.maxSafeTransferQty,
            sourceAvailableBefore: p.sourceAvailableBefore,
            sourceAvailableAfter: p.sourceAvailableAfter,
            sourceSafetyStockBefore: p.sourceSafetyStockBefore,
            sourceSafetyStockAfter: p.sourceSafetyStockAfter,
            sourceCoverBeforeDays: p.sourceCoverBeforeDays,
            sourceCoverAfterDays: p.sourceCoverAfterDays,
            destinationShortageQty: p.destinationShortageQty,
            destinationAvailableQty: p.destinationAvailableQty,
            destinationEligibleInboundQty: p.destinationEligibleInboundQty,
            destinationTargetStockQty: p.destinationTargetStockQty,
            destinationStockoutDate: p.destinationStockoutDate,
            destinationDaysUntilStockout: p.destinationDaysUntilStockout,
            transitDays: p.transitDays,
            expectedArrivalDate: p.expectedArrivalDate,
            transferCostPerUnit: p.transferCostPerUnit,
            fixedTransferCost: p.fixedTransferCost,
            estimatedTransferCost: p.estimatedTransferCost,
            supplierComparison: p.supplierComparison,
            warnings: p.warnings,
          } as object,
        },
      });

      await tx.recommendationEvidence.create({
        data: {
          organizationId,
          recommendationId: rec.id,
          inputsJson: p.provenance.inputs as object,
          formulaOrRule: p.provenance.formulaOrRule,
          assumptionsJson: p.provenance.assumptions as object,
          sourceRecordsJson: p.provenance.sourceRecords as object,
          calculatedAt: asOfDate,
        },
      });

      await tx.recommendationAction.create({
        data: {
          organizationId,
          recommendationId: rec.id,
          actorUserId: triggeredByUserId,
          status: "PROPOSED",
          note: p.feasibilityExplanation,
          actedAt: asOfDate,
        },
      });

      createdIds.push(rec.id);
    }

    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: triggeredByUserId,
        action: "WAREHOUSE_TRANSFER_ANALYSIS_RUN",
        entityType: "Recommendation",
        metadataJson: {
          generatedCount: proposals.length,
          keptDecisionCount,
          feasibleCount: proposals.filter((x) => x.isFeasibleForImmediateShortage)
            .length,
          lateCount: proposals.filter(
            (x) => x.feasibilityStatus === "LATE_FOR_SHORTAGE",
          ).length,
          asOfDate: asOfIso,
        },
      },
    });

    return createdIds;
  });

  return {
    generatedCount: saved.length,
    /** Moves already covered by a proposal somebody has acted on, left untouched. */
    keptDecisionCount,
    feasibleCount: proposals.filter((x) => x.isFeasibleForImmediateShortage).length,
    lateCount: proposals.filter((x) => x.feasibilityStatus === "LATE_FOR_SHORTAGE")
      .length,
    calculatedAt: asOfIso,
  };
}
