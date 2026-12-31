import {
  buildRecommendationIssueKey,
  classifyExistingProposal,
  computeDeterministicPriority,
  computeEvidenceFingerprint,
  evaluateSupplierPurchaseOption,
  evaluateTransferProposal,
  isDecidedProposal,
  selectPreferredSupplierCandidate,
  type ConfidenceStatus,
  type PriorityBand,
  type RecommendationType,
  type SupplierComparisonCandidate,
} from "@aii/shared";
import type { PrismaClient } from "../index.js";
import { loadWarehouseIntelligenceContext } from "../warehouse-intelligence/warehouse-engine.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

interface GeneratedRecommendationCandidate {
  issueKey: string;
  type: RecommendationType;
  skuId: string | null;
  warehouseId: string | null;
  sourceWarehouseId: string | null;
  supplierId: string | null;
  purchaseOrderId: string | null;
  priorityScore: number;
  priorityBand: PriorityBand;
  priorityReason: string;
  confidenceStatus: ConfidenceStatus;
  recommendedQty: number | null;
  financialImpactAmount: number | null;
  currencyCode: string;
  summary: string;
  currentCondition: string;
  recommendedAction: string;
  ruleVersion: string;
  dataFreshness: {
    latestInventoryAt: string | null;
    latestSalesDate: string | null;
    evaluatedAt: string;
  };
  warnings: Array<{ code: string; message: string }>;
  inputs: Record<string, unknown>;
  formulaOrRule: string;
  assumptions: string[];
  sourceRecords: Record<string, string[]>;
  extraMetadata?: Record<string, unknown>;
}

const ACTIVE_OPEN_LIFECYCLES = new Set([
  "NEW",
  "UNDER_REVIEW",
  "EDITED",
  "APPROVED",
  "IN_PROGRESS",
]);

/** Proposals that turn into an order or a transfer once somebody approves them. */
const EXECUTABLE_TYPES = new Set<string>(["PURCHASE_ORDER", "INTER_WAREHOUSE_TRANSFER"]);

/** Past the draft stage, so the stock figures already count it as inbound. */
function isCountedAsInbound(r: {
  purchaseOrder: { status: string } | null;
  stockTransfer: { status: string } | null;
}): boolean {
  if (r.purchaseOrder) return r.purchaseOrder.status !== "UNCONFIRMED";
  if (r.stockTransfer) return !["DRAFT", "RECOMMENDED"].includes(r.stockTransfer.status);
  return false;
}

/**
 * Consumes outputs from Stockout Intelligence, Warehouse Transfers, Purchase Planning,
 * Excess Inventory, and Data-Quality / Supplier Warnings to maintain a deduplicated,
 * versioned, evidence-backed decision inbox for the organization.
 */
export async function runCentralRecommendationEngine(params: {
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

  const [
    stockoutSnaps,
    excessSnaps,
    calcResults,
    purchaseOrders,
    openConflicts,
    failedImports,
    openAlerts,
    supplierSkus,
    leadTimes,
    whCtx,
    existingRecs,
  ] = await Promise.all([
    prisma.stockoutRiskSnapshot.findMany({
      where: { organizationId },
      include: {
        sku: { select: { id: true, skuCode: true, name: true, unitCost: true, sellingPrice: true } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
    }),
    prisma.excessInventorySnapshot.findMany({
      where: { organizationId },
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
    }),
    prisma.inventoryCalculationResult.findMany({
      where: { organizationId },
      include: {
        sku: { select: { id: true, skuCode: true, name: true, unitCost: true, sellingPrice: true } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
    }),
    prisma.purchaseOrder.findMany({
      where: { organizationId },
      include: {
        supplier: { select: { id: true, name: true, code: true } },
        destinationWarehouse: { select: { id: true, code: true, name: true } },
        items: { include: { sku: { select: { id: true, skuCode: true, name: true } } } },
        receipts: { select: { id: true } },
      },
    }),
    prisma.reconciliationConflict.findMany({
      where: { organizationId, status: "OPEN" },
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
    }),
    prisma.importJob.findMany({
      where: {
        organizationId,
        status: { in: ["COMPLETED_WITH_ERRORS", "FAILED"] },
      },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
    prisma.inventoryAlert.findMany({
      where: {
        organizationId,
        status: { in: ["OPEN", "ACKNOWLEDGED"] },
      },
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
    }),
    prisma.supplierSKU.findMany({
      where: { organizationId, isActive: true, supplier: { isActive: true } },
      include: { supplier: true },
    }),
    prisma.supplierLeadTime.findMany({
      where: { organizationId, effectiveFrom: { lte: asOfDate } },
      orderBy: { effectiveFrom: "desc" },
    }),
    loadWarehouseIntelligenceContext({ prisma, organizationId, asOfDate }),
    prisma.recommendation.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      include: {
        purchaseOrder: { select: { status: true } },
        stockTransfer: { select: { status: true } },
      },
    }),
  ]);

  const candidates: GeneratedRecommendationCandidate[] = [];
  const stockoutMap = new Map(stockoutSnaps.map((s) => [`${s.skuId}:${s.warehouseId}`, s]));

  // Track SKUs receiving urgent actions so MONITOR_NO_ACTION stays reserved strictly for quiet healthy positions
  const skusWithActiveAction = new Set<string>();

  // --------------------------------------------------------------------------
  // 1. STOCKOUT INTELLIGENCE -> STOCKOUT_RISK
  // --------------------------------------------------------------------------
  for (const s of stockoutSnaps) {
    if (s.riskLabel === "CRITICAL" || s.riskLabel === "HIGH" || s.riskLabel === "MEDIUM") {
      skusWithActiveAction.add(`${s.skuId}:${s.warehouseId}`);
      const daily = toNum(s.forecastDailyDemand);
      const sellPrice = toNum(s.sku.sellingPrice) ?? toNum(s.sku.unitCost);
      const horizonGapDays =
        s.daysUntilStockout !== null && s.supplierLeadTimeDays !== null
          ? Math.max(1, s.supplierLeadTimeDays - s.daysUntilStockout)
          : 7;
      const estimatedUnitsAtRisk =
        daily !== null ? Math.ceil(daily * horizonGapDays) : null;
      const verifiedExposure =
        estimatedUnitsAtRisk !== null && sellPrice !== null
          ? Math.round(estimatedUnitsAtRisk * sellPrice * 100) / 100
          : null;

      const prio = computeDeterministicPriority({
        type: "STOCKOUT_RISK",
        daysUntilStockout: s.daysUntilStockout,
        leadTimeDays: s.supplierLeadTimeDays,
        planningHorizonDays: s.planningHorizonDays,
        isFeasible: true,
        verifiedFinancialExposure: verifiedExposure,
        dailyDemand: daily,
        currencyCode: org.currencyCode,
      });

      const warnings = Array.isArray(s.warningsJson)
        ? (s.warningsJson as Array<{ code: string; message: string }>)
        : [];
      if (verifiedExposure === null) {
        warnings.push({
          code: "EXPOSURE_UNCOSTED",
          message: "Verified unit cost/selling price missing; financial exposure excluded from priority.",
        });
      }

      candidates.push({
        issueKey: buildRecommendationIssueKey({
          type: "STOCKOUT_RISK",
          skuId: s.skuId,
          warehouseId: s.warehouseId,
        }),
        type: "STOCKOUT_RISK",
        skuId: s.skuId,
        warehouseId: s.warehouseId,
        sourceWarehouseId: null,
        supplierId: null,
        purchaseOrderId: null,
        priorityScore: prio.priorityScore,
        priorityBand: prio.priorityBand,
        priorityReason: prio.priorityReason,
        confidenceStatus: s.forecastDailyDemand !== null ? "AVAILABLE" : "UNAVAILABLE",
        recommendedQty: estimatedUnitsAtRisk,
        financialImpactAmount: verifiedExposure,
        currencyCode: org.currencyCode,
        summary: `Prevent ${s.riskLabel.toLowerCase()} stockout for ${s.sku.skuCode} @ ${s.warehouse.code} (${s.timePhasedStockoutDate ? `projected ${s.timePhasedStockoutDate.toISOString().slice(0, 10)}` : "approaching ROP"})`,
        currentCondition: s.thresholdExplanation,
        recommendedAction:
          "Expedite replenishment via inter-warehouse transfer or confirmed supplier purchase order before stockout date.",
        ruleVersion: prio.ruleVersion,
        dataFreshness: {
          latestInventoryAt: s.latestInventoryAt ? s.latestInventoryAt.toISOString() : null,
          latestSalesDate: s.latestSalesDate ? s.latestSalesDate.toISOString().slice(0, 10) : null,
          evaluatedAt: asOfIso,
        },
        warnings,
        inputs: {
          availableQty: s.availableQty,
          eligibleInboundQty: s.eligibleInboundQty,
          forecastDailyDemand: daily,
          daysUntilStockout: s.daysUntilStockout,
          supplierLeadTimeDays: s.supplierLeadTimeDays,
          reorderPointQty: toNum(s.reorderPointQty),
          riskLabel: s.riskLabel,
        },
        formulaOrRule: "Time-phased stock projection <= feasible replenishment arrival date or ROP buffer.",
        assumptions: [`Evaluated over ${String(s.planningHorizonDays)}-day planning horizon.`],
        sourceRecords: { stockoutSnapshot: [s.id] },
      });
    }
  }

  // --------------------------------------------------------------------------
  // 2. WAREHOUSE TRANSFERS -> INTER_WAREHOUSE_TRANSFER
  // --------------------------------------------------------------------------
  const posBySku = new Map<string, typeof whCtx.skuPositions>();
  for (const p of whCtx.skuPositions) {
    const arr = posBySku.get(p.skuId) ?? [];
    arr.push(p);
    posBySku.set(p.skuId, arr);
  }
  for (const [skuId, positions] of posBySku.entries()) {
    if (positions.length < 2) continue;
    const sup = whCtx.supplierBySku.get(skuId) ?? null;
    for (const dst of positions) {
      if (dst.targetStockQty === null || dst.availableQty === null) continue;
      if (dst.availableQty + dst.eligibleInboundQty >= dst.targetStockQty) continue;

      for (const src of positions) {
        if (src.warehouseId === dst.warehouseId) continue;
        const lane = whCtx.laneMap.get(`${src.warehouseId}:${dst.warehouseId}`) ?? null;
        const prop = evaluateTransferProposal({
          source: src,
          destination: dst,
          lane,
          supplierReplenishment: sup,
          asOfDate: asOfIso,
        });
        if (!prop) continue;
        skusWithActiveAction.add(`${skuId}:${dst.warehouseId}`);

        const unitCost = src.unitCost ?? dst.unitCost ?? null;
        const verifiedImpact =
          unitCost !== null ? Math.round(prop.recommendedQty * unitCost * 100) / 100 : prop.estimatedTransferCost;

        const prio = computeDeterministicPriority({
          type: "INTER_WAREHOUSE_TRANSFER",
          daysUntilStockout: prop.destinationDaysUntilStockout,
          leadTimeDays: prop.transitDays,
          planningHorizonDays: org.stockoutHorizonDays,
          isFeasible: prop.isFeasibleForImmediateShortage,
          verifiedFinancialExposure: verifiedImpact,
          dailyDemand: dst.forecastDailyDemand,
          currencyCode: org.currencyCode,
        });

        candidates.push({
          issueKey: buildRecommendationIssueKey({
            type: "INTER_WAREHOUSE_TRANSFER",
            skuId: prop.skuId,
            warehouseId: prop.destinationWarehouseId,
            sourceWarehouseId: prop.sourceWarehouseId,
          }),
          type: "INTER_WAREHOUSE_TRANSFER",
          skuId: prop.skuId,
          warehouseId: prop.destinationWarehouseId,
          sourceWarehouseId: prop.sourceWarehouseId,
          supplierId: sup?.supplierId ?? null,
          purchaseOrderId: null,
          priorityScore: prio.priorityScore,
          priorityBand: prio.priorityBand,
          priorityReason: prio.priorityReason,
          confidenceStatus: prop.confidenceStatus,
          recommendedQty: prop.recommendedQty,
          financialImpactAmount: prop.estimatedTransferCost,
          currencyCode: org.currencyCode,
          summary: prop.summary,
          currentCondition: `${prop.destinationWarehouseCode} shortfall ${String(prop.destinationShortageQty)}u; ${prop.sourceWarehouseCode} holds ${String(prop.maxSafeTransferQty)}u surplus above safety stock.`,
          recommendedAction: prop.isFeasibleForImmediateShortage
            ? `Transfer ${String(prop.recommendedQty)} units from ${prop.sourceWarehouseCode} to ${prop.destinationWarehouseCode}.`
            : `Review transfer (${prop.feasibilityExplanation}) — consider faster supplier replenishment instead.`,
          ruleVersion: prio.ruleVersion,
          dataFreshness: {
            latestInventoryAt: asOfIso,
            latestSalesDate: null,
            evaluatedAt: asOfIso,
          },
          warnings: prop.warnings,
          inputs: prop.provenance.inputs,
          formulaOrRule: prop.provenance.formulaOrRule,
          assumptions: prop.provenance.assumptions,
          sourceRecords: prop.provenance.sourceRecords,
          extraMetadata: {
            feasibilityStatus: prop.feasibilityStatus,
            isFeasibleForImmediateShortage: prop.isFeasibleForImmediateShortage,
            feasibilityExplanation: prop.feasibilityExplanation,
            maxSafeTransferQty: prop.maxSafeTransferQty,
            sourceAvailableBefore: prop.sourceAvailableBefore,
            sourceAvailableAfter: prop.sourceAvailableAfter,
            sourceSafetyStockBefore: prop.sourceSafetyStockBefore,
            sourceSafetyStockAfter: prop.sourceSafetyStockAfter,
            destinationShortageQty: prop.destinationShortageQty,
            transitDays: prop.transitDays,
            expectedArrivalDate: prop.expectedArrivalDate,
            estimatedTransferCost: prop.estimatedTransferCost,
          },
        });
      }
    }
  }

  // --------------------------------------------------------------------------
  // 3. PURCHASE PLANNING -> PURCHASE_ORDER
  // --------------------------------------------------------------------------
  const supSkusBySku = new Map<string, typeof supplierSkus>();
  for (const ss of supplierSkus) {
    const arr = supSkusBySku.get(ss.skuId) ?? [];
    arr.push(ss);
    supSkusBySku.set(ss.skuId, arr);
  }
  const ltBySupSku = new Map<string, number>();
  for (const lt of leadTimes) {
    if (!ltBySupSku.has(lt.supplierSkuId)) ltBySupSku.set(lt.supplierSkuId, lt.leadTimeDays);
  }

  for (const calc of calcResults) {
    const netReq = toNum(calc.netPurchaseRequirementQty);
    if (netReq === null || netReq <= 0) continue;

    const mappings = supSkusBySku.get(calc.skuId) ?? [];
    if (mappings.length === 0) continue;

    const risk = stockoutMap.get(`${calc.skuId}:${calc.warehouseId}`);
    const stockoutStr = risk?.timePhasedStockoutDate
      ? risk.timePhasedStockoutDate.toISOString().slice(0, 10)
      : calc.stockoutDate
        ? calc.stockoutDate.toISOString().slice(0, 10)
        : null;

    const supOpts: SupplierComparisonCandidate[] = mappings.map((m) =>
      evaluateSupplierPurchaseOption({
        supplierId: m.supplierId,
        supplierCode: m.supplier.code,
        supplierName: m.supplier.name,
        supplierSkuId: m.id,
        isPrimary: m.isPrimary,
        leadTimeDays:
          ltBySupSku.get(m.id) ?? m.leadTimeDays ?? m.supplier.defaultLeadTimeDays ?? null,
        actualAvgLeadTimeDays: null,
        actualReceiptSamplesCount: 0,
        delayedOpenPoCount: 0,
        unitCost: toNum(m.unitCost) ?? toNum(calc.unitCost),
        currencyCode: m.currencyCode || org.currencyCode,
        moqUnits: m.moqUnits ?? m.supplier.defaultMoqUnits ?? null,
        orderMultiple: m.orderMultiple,
        minOrderValue: toNum(m.minOrderValue) ?? toNum(m.supplier.minOrderValue),
        availableQty: calc.availableQty,
        eligibleInboundPoQty: calc.eligibleInboundQty,
        eligibleInboundTransferQty: 0,
        forecastDailyDemand: toNum(calc.forecastDailyDemand),
        safetyStockQty: toNum(calc.safetyStockQty),
        reviewPeriodDays: org.defaultReviewPeriodDays,
        projectedStockoutDate: stockoutStr,
        asOfDate: asOfIso,
      }),
    );

    const best = selectPreferredSupplierCandidate(supOpts);
    if (!best || best.suggestedQty === null || best.suggestedQty <= 0) continue;

    skusWithActiveAction.add(`${calc.skuId}:${calc.warehouseId}`);

    const prio = computeDeterministicPriority({
      type: "PURCHASE_ORDER",
      daysUntilStockout: risk?.daysUntilStockout ?? calc.daysUntilStockout,
      leadTimeDays: best.leadTimeDays,
      planningHorizonDays: org.stockoutHorizonDays,
      isFeasible: best.leadTimeDays !== null,
      verifiedFinancialExposure: best.estimatedPurchaseValue,
      dailyDemand: toNum(calc.forecastDailyDemand),
      currencyCode: best.currencyCode,
    });

    candidates.push({
      issueKey: buildRecommendationIssueKey({
        type: "PURCHASE_ORDER",
        skuId: calc.skuId,
        warehouseId: calc.warehouseId,
      }),
      type: "PURCHASE_ORDER",
      skuId: calc.skuId,
      warehouseId: calc.warehouseId,
      sourceWarehouseId: null,
      supplierId: best.supplierId,
      purchaseOrderId: null,
      priorityScore: prio.priorityScore,
      priorityBand: prio.priorityBand,
      priorityReason: prio.priorityReason,
      confidenceStatus:
        best.unitCost === null || best.leadTimeDays === null
          ? "LOW_CONFIDENCE"
          : "AVAILABLE",
      recommendedQty: best.suggestedQty,
      financialImpactAmount: best.estimatedPurchaseValue,
      currencyCode: best.currencyCode,
      summary: `Purchase ${String(best.suggestedQty)} units of ${calc.sku.skuCode} -> ${calc.warehouse.code} from ${best.supplierName}`,
      currentCondition: `Available ${String(calc.availableQty ?? 0)}, Eligible Inbound ${String(calc.eligibleInboundQty)}, Target ${String(best.targetStockQty ?? 0)} -> Base net ${String(best.baseNetRequirementQty ?? 0)}.`,
      recommendedAction: `Create advisory PO draft for ${String(best.suggestedQty)} units with ${best.supplierName} (Order-by ${best.recommendedOrderByDate ?? "Immediate"}).`,
      ruleVersion: prio.ruleVersion,
      dataFreshness: {
        latestInventoryAt: calc.calculatedAt.toISOString(),
        latestSalesDate: null,
        evaluatedAt: asOfIso,
      },
      warnings: best.warnings,
      inputs: {
        availableQty: calc.availableQty,
        eligibleInboundQty: calc.eligibleInboundQty,
        targetStockQty: best.targetStockQty,
        baseNetRequirementQty: best.baseNetRequirementQty,
        suggestedQty: best.suggestedQty,
        supplierId: best.supplierId,
        unitCost: best.unitCost,
      },
      formulaOrRule: "netRequirement = max(0, targetStock - available - eligibleInbound) -> MOQ -> orderMultiple -> MOV",
      assumptions: best.adjustmentSteps,
      sourceRecords: { calculationResult: [calc.id], supplierSku: [best.supplierSkuId] },
      extraMetadata: {
        leadTimeDays: best.leadTimeDays,
        moqUnits: best.moqUnits,
        orderMultiple: best.orderMultiple,
        minOrderValue: best.minOrderValue,
        unitCost: best.unitCost,
        estimatedPurchaseValue: best.estimatedPurchaseValue,
        expectedArrivalDate: best.expectedArrivalDate,
        recommendedOrderByDate: best.recommendedOrderByDate,
        adjustmentSteps: best.adjustmentSteps,
        supplierCandidates: supOpts,
      },
    });
  }

  // --------------------------------------------------------------------------
  // 4. EXCESS INVENTORY INTELLIGENCE -> EXCESS_INVENTORY / SLOW_MOVING
  // --------------------------------------------------------------------------
  for (const ex of excessSnaps) {
    if (!ex.isExcess && !ex.isSlowMoving && !ex.isNonMoving) continue;
    skusWithActiveAction.add(`${ex.skuId}:${ex.warehouseId}`);

    const recType: RecommendationType =
      ex.isSlowMoving || ex.isNonMoving ? "SLOW_MOVING" : "EXCESS_INVENTORY";
    const excessUnitsNum = toNum(ex.excessUnits);
    const excessValNum = toNum(ex.excessValueAmount);

    const prio = computeDeterministicPriority({
      type: recType,
      daysUntilStockout: null,
      leadTimeDays: null,
      planningHorizonDays: org.excessCoverDaysThreshold,
      isFeasible: true,
      verifiedFinancialExposure: excessValNum,
      dailyDemand: toNum(ex.recentDailyDemand),
      currencyCode: ex.currencyCode,
      isNonMoving: ex.isNonMoving,
    });

    const warnings = Array.isArray(ex.warningsJson)
      ? (ex.warningsJson as Array<{ code: string; message: string }>)
      : [];
    const actions = Array.isArray(ex.suggestedActionsJson)
      ? (ex.suggestedActionsJson as Array<{ title: string; reason: string }>)
      : [];

    candidates.push({
      issueKey: buildRecommendationIssueKey({
        type: recType,
        skuId: ex.skuId,
        warehouseId: ex.warehouseId,
      }),
      type: recType,
      skuId: ex.skuId,
      warehouseId: ex.warehouseId,
      sourceWarehouseId: null,
      supplierId: null,
      purchaseOrderId: null,
      priorityScore: prio.priorityScore,
      priorityBand: prio.priorityBand,
      priorityReason: prio.priorityReason,
      confidenceStatus: ex.unitCost === null ? "LOW_CONFIDENCE" : "AVAILABLE",
      recommendedQty: excessUnitsNum !== null ? Math.round(excessUnitsNum) : null,
      financialImpactAmount: excessValNum,
      currencyCode: ex.currencyCode,
      summary: `Review ${ex.classification.toLowerCase()} inventory for ${ex.sku.skuCode} @ ${ex.warehouse.code} (${String(excessUnitsNum ?? 0)} excess units)`,
      currentCondition: `Available ${String(ex.availableQty ?? 0)}u, Cover ${ex.stockCoverDays !== null ? `${String(toNum(ex.stockCoverDays))}d` : "N/A"}, Age bucket ${ex.ageBucket}.`,
      recommendedAction:
        actions[0]?.title ??
        "Stop/reduce replenishment, review pricing or inter-warehouse transfers.",
      ruleVersion: prio.ruleVersion,
      dataFreshness: {
        latestInventoryAt: ex.latestInventoryAt ? ex.latestInventoryAt.toISOString() : null,
        latestSalesDate: ex.latestSalesDate ? ex.latestSalesDate.toISOString().slice(0, 10) : null,
        evaluatedAt: asOfIso,
      },
      warnings,
      inputs: {
        availableQty: ex.availableQty,
        targetStockQty: toNum(ex.targetStockQty),
        excessUnits: excessUnitsNum,
        unitCost: toNum(ex.unitCost),
        costBasis: ex.costBasis,
        excessValueAmount: excessValNum,
        classification: ex.classification,
      },
      formulaOrRule: "excessUnits = max(0, availableQty - targetStockQty); excessValue = excessUnits * verifiedUnitCost",
      assumptions: [`Excess cover threshold: ${String(org.excessCoverDaysThreshold)}d; slow-moving window: ${String(org.slowMovingWindowDays)}d.`],
      sourceRecords: { excessSnapshot: [ex.id] },
    });
  }

  // --------------------------------------------------------------------------
  // 5. SUPPLIER / INBOUND RISK & DATA QUALITY ISSUES
  // --------------------------------------------------------------------------
  for (const po of purchaseOrders) {
    const openUnits = po.items.reduce(
      (a, i) => a + Math.max(0, i.orderedQty - i.receivedQty - i.cancelledQty),
      0,
    );
    if (openUnits <= 0 || po.status === "CANCELLED" || po.status === "FULLY_RECEIVED") continue;

    const isOverdue =
      ["CONFIRMED", "PARTIALLY_RECEIVED"].includes(po.status) &&
      po.expectedDeliveryDate !== null &&
      po.expectedDeliveryDate < asOfDate;

    const hasCriticalSku = po.items.some((item) => {
      const r = stockoutMap.get(`${item.skuId}:${po.destinationWarehouseId}`);
      return r?.riskLabel === "CRITICAL" || r?.riskLabel === "HIGH";
    });

    if (isOverdue || (po.status === "UNCONFIRMED" && hasCriticalSku)) {
      const poValue = po.items.reduce(
        (a, i) =>
          a +
          Math.max(0, i.orderedQty - i.receivedQty - i.cancelledQty) *
            Number(toNum(i.unitCost) ?? 0),
        0,
      );
      const prio = computeDeterministicPriority({
        type: "SUPPLIER_RISK",
        daysUntilStockout: 0,
        leadTimeDays: null,
        planningHorizonDays: org.stockoutHorizonDays,
        isFeasible: true,
        verifiedFinancialExposure: poValue > 0 ? Math.round(poValue * 100) / 100 : null,
        dailyDemand: null,
        currencyCode: org.currencyCode,
      });

      candidates.push({
        issueKey: buildRecommendationIssueKey({
          type: "SUPPLIER_RISK",
          entityId: po.id,
          subCode: isOverdue ? "OVERDUE_PO" : "UNCONFIRMED_URGENT_PO",
        }),
        type: "SUPPLIER_RISK",
        skuId: po.items[0]?.skuId ?? null,
        warehouseId: po.destinationWarehouseId,
        sourceWarehouseId: null,
        supplierId: po.supplierId,
        purchaseOrderId: po.id,
        priorityScore: prio.priorityScore,
        priorityBand: prio.priorityBand,
        priorityReason: prio.priorityReason,
        confidenceStatus: "AVAILABLE",
        recommendedQty: openUnits,
        financialImpactAmount: poValue > 0 ? Math.round(poValue * 100) / 100 : null,
        currencyCode: org.currencyCode,
        summary: isOverdue
          ? `Overdue PO ${po.poNumber} from ${po.supplier.name} (${String(openUnits)} open units)`
          : `Unconfirmed urgent PO ${po.poNumber} covering at-risk SKU (${String(openUnits)} units)`,
        currentCondition: `PO status=${po.status}, expected ETA=${po.expectedDeliveryDate ? po.expectedDeliveryDate.toISOString().slice(0, 10) : "Unscheduled"}.`,
        recommendedAction: isOverdue
          ? `Follow up with ${po.supplier.name} for revised delivery ETA or split emergency PO.`
          : `Obtain supplier confirmation on ${po.poNumber} before counting units as eligible inbound.`,
        ruleVersion: prio.ruleVersion,
        dataFreshness: { latestInventoryAt: null, latestSalesDate: null, evaluatedAt: asOfIso },
        warnings: [],
        inputs: { poNumber: po.poNumber, status: po.status, openUnits, isOverdue },
        formulaOrRule: "CONFIRMED/PARTIALLY_RECEIVED expectedDeliveryDate < asOfDate OR UNCONFIRMED PO on CRITICAL/HIGH risk SKU.",
        assumptions: ["Unconfirmed POs remain excluded from eligible inbound until supplier confirms."],
        sourceRecords: { purchaseOrder: [po.id] },
      });
    }
  }

  for (const al of openAlerts) {
    if (al.alertType !== "TRANSFER_DISCREPANCY") continue;
    const prio = computeDeterministicPriority({
      type: "SUPPLIER_RISK",
      daysUntilStockout: null,
      leadTimeDays: null,
      planningHorizonDays: org.stockoutHorizonDays,
      isFeasible: true,
      verifiedFinancialExposure: null,
      dailyDemand: null,
      currencyCode: org.currencyCode,
    });
    candidates.push({
      issueKey: buildRecommendationIssueKey({
        type: "SUPPLIER_RISK",
        entityId: al.id,
        subCode: "TRANSFER_ALERT",
      }),
      type: "SUPPLIER_RISK",
      skuId: al.skuId,
      warehouseId: al.warehouseId,
      sourceWarehouseId: null,
      supplierId: al.supplierId,
      purchaseOrderId: al.purchaseOrderId,
      priorityScore: prio.priorityScore,
      priorityBand: prio.priorityBand,
      priorityReason: prio.priorityReason,
      confidenceStatus: "AVAILABLE",
      recommendedQty: null,
      financialImpactAmount: null,
      currencyCode: org.currencyCode,
      summary: al.message,
      currentCondition: `Open alert (${al.alertType}) logged at ${al.createdAt.toISOString().slice(0, 10)}.`,
      recommendedAction: "Investigate transit shortage/damage discrepancy and reconcile destination counts.",
      ruleVersion: prio.ruleVersion,
      dataFreshness: { latestInventoryAt: null, latestSalesDate: null, evaluatedAt: asOfIso },
      warnings: [],
      inputs: { alertId: al.id, alertType: al.alertType },
      formulaOrRule: "Active unresolved InventoryAlert propagation.",
      assumptions: [],
      sourceRecords: { inventoryAlert: [al.id] },
    });
  }

  // Open Reconciliation Conflicts -> DATA_QUALITY_ISSUE
  for (const c of openConflicts) {
    const prio = computeDeterministicPriority({
      type: "DATA_QUALITY_ISSUE",
      daysUntilStockout: null,
      leadTimeDays: null,
      planningHorizonDays: org.stockoutHorizonDays,
      isFeasible: true,
      verifiedFinancialExposure: null,
      dailyDemand: null,
      currencyCode: org.currencyCode,
      hasBlockingDataIssue: true,
    });
    candidates.push({
      issueKey: buildRecommendationIssueKey({
        type: "DATA_QUALITY_ISSUE",
        entityId: c.id,
        subCode: "CONFLICT",
      }),
      type: "DATA_QUALITY_ISSUE",
      skuId: c.skuId,
      warehouseId: c.warehouseId,
      sourceWarehouseId: null,
      supplierId: null,
      purchaseOrderId: null,
      priorityScore: prio.priorityScore,
      priorityBand: prio.priorityBand,
      priorityReason: prio.priorityReason,
      confidenceStatus: "UNAVAILABLE",
      recommendedQty: null,
      financialImpactAmount: null,
      currencyCode: org.currencyCode,
      summary: `Resolve source conflict for ${c.sku.skuCode} @ ${c.warehouse.code}`,
      currentCondition: `Overlapping inventory sources disagree; position held UNAVAILABLE to avoid double counting.`,
      recommendedAction: "Open /app/reconciliation to select authoritative source or configure source ownership rule.",
      ruleVersion: prio.ruleVersion,
      dataFreshness: { latestInventoryAt: null, latestSalesDate: null, evaluatedAt: asOfIso },
      warnings: [{ code: "CONFLICT_UNRESOLVED", message: "Stock position blocked until resolved." }],
      inputs: { conflictId: c.id, skuCode: c.sku.skuCode, warehouseCode: c.warehouse.code },
      formulaOrRule: "Open ReconciliationConflict blocks deterministic stock availability.",
      assumptions: ["Never sum or auto-pick conflicting snapshots without an explicit rule."],
      sourceRecords: { reconciliationConflict: [c.id] },
    });
  }

  // Failed / Partial Error Imports -> DATA_QUALITY_ISSUE
  for (const job of failedImports) {
    const prio = computeDeterministicPriority({
      type: "DATA_QUALITY_ISSUE",
      daysUntilStockout: null,
      leadTimeDays: null,
      planningHorizonDays: org.stockoutHorizonDays,
      isFeasible: true,
      verifiedFinancialExposure: null,
      dailyDemand: null,
      currencyCode: org.currencyCode,
      hasBlockingDataIssue: job.status === "FAILED",
    });
    candidates.push({
      issueKey: buildRecommendationIssueKey({
        type: "DATA_QUALITY_ISSUE",
        entityId: job.id,
        subCode: "IMPORT_ERROR",
      }),
      type: "DATA_QUALITY_ISSUE",
      skuId: null,
      warehouseId: null,
      sourceWarehouseId: null,
      supplierId: null,
      purchaseOrderId: null,
      priorityScore: prio.priorityScore,
      priorityBand: prio.priorityBand,
      priorityReason: prio.priorityReason,
      confidenceStatus: "LOW_CONFIDENCE",
      recommendedQty: job.errorRows,
      financialImpactAmount: null,
      currencyCode: org.currencyCode,
      summary: `Inspect ${String(job.errorRows)} rejected row(s) in ${job.datasetType} import (${job.fileName})`,
      currentCondition: `Import job ${job.id} finished with status ${job.status} (${String(job.errorRows)} errors).`,
      recommendedAction: "Review and download failed rows at /app/data-imports to fix missing SKUs or malformed dates.",
      ruleVersion: prio.ruleVersion,
      dataFreshness: { latestInventoryAt: null, latestSalesDate: null, evaluatedAt: asOfIso },
      warnings: [],
      inputs: { importJobId: job.id, status: job.status, errorRows: job.errorRows },
      formulaOrRule: "ImportJob COMPLETED_WITH_ERRORS / FAILED surfaces rejected rows.",
      assumptions: ["Invalid rows are never silently discarded."],
      sourceRecords: { importJob: [job.id] },
    });
  }

  // Healthy positions with no active risks -> MONITOR_NO_ACTION
  for (const s of stockoutSnaps) {
    if (s.riskLabel === "HEALTHY" && !skusWithActiveAction.has(`${s.skuId}:${s.warehouseId}`)) {
      const prio = computeDeterministicPriority({
        type: "MONITOR_NO_ACTION",
        daysUntilStockout: null,
        leadTimeDays: s.supplierLeadTimeDays,
        planningHorizonDays: s.planningHorizonDays,
        isFeasible: false,
        verifiedFinancialExposure: null,
        dailyDemand: toNum(s.forecastDailyDemand),
        currencyCode: org.currencyCode,
      });
      candidates.push({
        issueKey: buildRecommendationIssueKey({
          type: "MONITOR_NO_ACTION",
          skuId: s.skuId,
          warehouseId: s.warehouseId,
        }),
        type: "MONITOR_NO_ACTION",
        skuId: s.skuId,
        warehouseId: s.warehouseId,
        sourceWarehouseId: null,
        supplierId: null,
        purchaseOrderId: null,
        priorityScore: prio.priorityScore,
        priorityBand: prio.priorityBand,
        priorityReason: prio.priorityReason,
        confidenceStatus: "AVAILABLE",
        recommendedQty: 0,
        financialImpactAmount: null,
        currencyCode: org.currencyCode,
        summary: `Monitor ${s.sku.skuCode} @ ${s.warehouse.code} (Healthy buffer across ${String(s.planningHorizonDays)}d horizon)`,
        currentCondition: s.thresholdExplanation,
        recommendedAction: "No replenishment or transfer required today.",
        ruleVersion: prio.ruleVersion,
        dataFreshness: {
          latestInventoryAt: s.latestInventoryAt ? s.latestInventoryAt.toISOString() : null,
          latestSalesDate: s.latestSalesDate ? s.latestSalesDate.toISOString().slice(0, 10) : null,
          evaluatedAt: asOfIso,
        },
        warnings: [],
        inputs: { availableQty: s.availableQty, forecastDailyDemand: toNum(s.forecastDailyDemand) },
        formulaOrRule: "Healthy stock cover beyond planning horizon with no excess alert.",
        assumptions: [],
        sourceRecords: { stockoutSnapshot: [s.id] },
      });
    }
  }

  // --------------------------------------------------------------------------
  // DEDUPLICATION, EVIDENCE VERSIONING & AUTO-EXPIRATION IN TRANSACTION
  // --------------------------------------------------------------------------
  const generatedKeySet = new Set(candidates.map((c) => c.issueKey));

  let createdCount = 0;
  let updatedVersionCount = 0;
  let unchangedDedupedCount = 0;
  let expiredCount = 0;

  await prisma.$transaction(async (tx) => {
    for (const c of candidates) {
      const fingerprint = computeEvidenceFingerprint({
        recommendedQty: c.recommendedQty,
        financialImpactAmount: c.financialImpactAmount,
        priorityScore: c.priorityScore,
        currentCondition: c.currentCondition,
        recommendedAction: c.recommendedAction,
        inputs: c.inputs,
      });

      // Match existing open OR identically-fingerprinted rejected record by canonical issueKey
      const matchingExisting = existingRecs.find(
        (r) =>
          r.isLatest &&
          (r.issueKey === c.issueKey ||
            (r.issueKey === null &&
              r.type === c.type &&
              r.skuId === c.skuId &&
              r.warehouseId === c.warehouseId &&
              r.sourceWarehouseId === c.sourceWarehouseId)),
      );

      if (matchingExisting) {
        const metaObj = (matchingExisting.metadataJson ?? {}) as Record<string, unknown>;
        const prevFp = typeof metaObj.fingerprint === "string" ? metaObj.fingerprint : null;

        if (matchingExisting.lifecycleStatus === "REJECTED" && prevFp === fingerprint) {
          unchangedDedupedCount++;
          continue;
        }

        // An approved quantity is what the order gets drafted from, so new data
        // must not rewrite it, and a rejected quantity must not come back. The
        // same goes for a supplier somebody chose over the engine's pick.
        const countedAsInbound = isCountedAsInbound(matchingExisting);
        if (EXECUTABLE_TYPES.has(c.type)) {
          const disposition = classifyExistingProposal(
            { ...matchingExisting, countedAsInbound },
            c.recommendedQty,
          );
          const decided =
            isDecidedProposal(matchingExisting) ||
            matchingExisting.lifecycleStatus === "REJECTED";
          const supplierChosenByPerson =
            c.type === "PURCHASE_ORDER" &&
            matchingExisting.workflowStatus === "IN_REVIEW" &&
            matchingExisting.supplierId !== null &&
            matchingExisting.supplierId !== c.supplierId;
          if (disposition === "KEEP" && (decided || supplierChosenByPerson)) {
            unchangedDedupedCount++;
            continue;
          }
        }

        if (
          ACTIVE_OPEN_LIFECYCLES.has(matchingExisting.lifecycleStatus) &&
          // Its order is on the way and already netted off: this is a new need.
          !(EXECUTABLE_TYPES.has(c.type) && countedAsInbound)
        ) {
          if (prevFp === fingerprint && matchingExisting.issueKey === c.issueKey) {
            // Identical underlying evidence -> deduplicate without bumping version
            await tx.recommendation.update({
              where: { id: matchingExisting.id },
              data: {
                dataFreshnessJson: c.dataFreshness as object,
                calculatedAt: asOfDate,
              },
            });
            unchangedDedupedCount++;
            continue;
          }

          // Evidence changed -> version recommendation in-place and append immutable evidence snapshot
          const nextVersion = matchingExisting.version + 1;
          await tx.recommendation.update({
            where: { id: matchingExisting.id },
            data: {
              issueKey: c.issueKey,
              version: nextVersion,
              priorityScore: c.priorityScore,
              priorityBand: c.priorityBand,
              priorityReason: c.priorityReason,
              confidenceStatus: c.confidenceStatus,
              skuId: c.skuId,
              warehouseId: c.warehouseId,
              sourceWarehouseId: c.sourceWarehouseId,
              supplierId: c.supplierId ?? matchingExisting.supplierId,
              recommendedQty: c.recommendedQty,
              financialImpactAmount: c.financialImpactAmount,
              summary: c.summary,
              currentCondition: c.currentCondition,
              recommendedAction: c.recommendedAction,
              ruleVersion: c.ruleVersion,
              dataFreshnessJson: c.dataFreshness as object,
              warningsJson: c.warnings as object,
              metadataJson: {
                ...metaObj,
                ...(c.extraMetadata ?? {}),
                fingerprint,
              } as object,
              calculatedAt: asOfDate,
            },
          });

          await tx.recommendationEvidence.create({
            data: {
              organizationId,
              recommendationId: matchingExisting.id,
              version: nextVersion,
              inputsJson: c.inputs as object,
              formulaOrRule: c.formulaOrRule,
              assumptionsJson: c.assumptions as object,
              sourceRecordsJson: c.sourceRecords as object,
              calculatedAt: asOfDate,
            },
          });

          await tx.recommendationAction.create({
            data: {
              organizationId,
              recommendationId: matchingExisting.id,
              actorUserId: triggeredByUserId,
              status: "REVIEWED",
              note: `Updated recommendation evidence to v${String(nextVersion)} (${c.currentCondition}).`,
              actedAt: asOfDate,
            },
          });

          updatedVersionCount++;
          continue;
        }
      }

      // Create brand new canonical recommendation
      const created = await tx.recommendation.create({
        data: {
          organizationId,
          type: c.type,
          issueKey: c.issueKey,
          version: 1,
          priorityScore: c.priorityScore,
          priorityBand: c.priorityBand,
          priorityReason: c.priorityReason,
          confidenceStatus: c.confidenceStatus,
          workflowStatus: "PROPOSED",
          lifecycleStatus: "NEW",
          isLatest: true,
          skuId: c.skuId,
          warehouseId: c.warehouseId,
          sourceWarehouseId: c.sourceWarehouseId,
          supplierId: c.supplierId,
          purchaseOrderId: c.purchaseOrderId,
          createdByUserId: triggeredByUserId,
          originalRecommendedQty: c.recommendedQty,
          recommendedQty: c.recommendedQty,
          financialImpactAmount: c.financialImpactAmount,
          currencyCode: c.currencyCode,
          summary: c.summary,
          currentCondition: c.currentCondition,
          recommendedAction: c.recommendedAction,
          ruleVersion: c.ruleVersion,
          dataFreshnessJson: c.dataFreshness as object,
          warningsJson: c.warnings as object,
          metadataJson: {
            ...(c.extraMetadata ?? {}),
            fingerprint,
          } as object,
          calculatedAt: asOfDate,
        },
      });

      await tx.recommendationEvidence.create({
        data: {
          organizationId,
          recommendationId: created.id,
          version: 1,
          inputsJson: c.inputs as object,
          formulaOrRule: c.formulaOrRule,
          assumptionsJson: c.assumptions as object,
          sourceRecordsJson: c.sourceRecords as object,
          calculatedAt: asOfDate,
        },
      });

      await tx.recommendationAction.create({
        data: {
          organizationId,
          recommendationId: created.id,
          actorUserId: triggeredByUserId,
          status: "PROPOSED",
          note: c.priorityReason,
          actedAt: asOfDate,
        },
      });

      createdCount++;
    }

    // Expire resolved open recommendations whose issueKey disappeared
    for (const oldRec of existingRecs) {
      if (
        oldRec.isLatest &&
        oldRec.issueKey &&
        ACTIVE_OPEN_LIFECYCLES.has(oldRec.lifecycleStatus) &&
        !generatedKeySet.has(oldRec.issueKey) &&
        // The need disappears once an order covers it. That is the order
        // working, not a reason to expire the decision still being carried out.
        !(EXECUTABLE_TYPES.has(oldRec.type) && isDecidedProposal(oldRec))
      ) {
        await tx.recommendation.update({
          where: { id: oldRec.id },
          data: {
            lifecycleStatus: "EXPIRED",
            expiresAt: asOfDate,
          },
        });
        await tx.recommendationAction.create({
          data: {
            organizationId,
            recommendationId: oldRec.id,
            actorUserId: triggeredByUserId,
            status: "EXPIRED",
            note: "Underlying condition resolved or superseded in latest recommendation run.",
            actedAt: asOfDate,
          },
        });
        expiredCount++;
      }
    }

    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: triggeredByUserId,
        action: "CENTRAL_RECOMMENDATION_ENGINE_RUN",
        entityType: "Recommendation",
        metadataJson: {
          totalEvaluated: candidates.length,
          createdCount,
          updatedVersionCount,
          unchangedDedupedCount,
          expiredCount,
          asOfDate: asOfIso,
        },
      },
    });
  });

  return {
    totalEvaluated: candidates.length,
    createdCount,
    updatedVersionCount,
    unchangedDedupedCount,
    expiredCount,
    calculatedAt: asOfIso,
  };
}
