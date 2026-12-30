import {
  evaluateRecommendationOutcome,
  type ExecutionOutcomeSummaryStats,
  type RecommendationLifecycleStatus,
  type RecommendationType,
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

/**
 * Deterministically evaluates and persists RecommendationOutcome records for the organization
 * across PURCHASE_ORDER, INTER_WAREHOUSE_TRANSFER, STOCKOUT_RISK, and other recommendations,
 * preserving baseline inputs and never promoting approval/draft alone into REALISED_IMPACT.
 */
export async function syncExecutionOutcomes(params: {
  prisma: PrismaClient;
  organizationId: string;
  recommendationIds?: string[];
  asOfDate?: Date;
}) {
  const {
    prisma,
    organizationId,
    recommendationIds,
    asOfDate = new Date(),
  } = params;
  const asOfIso = asOfDate.toISOString();

  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
  });

  const recs = await prisma.recommendation.findMany({
    where: {
      organizationId,
      ...(recommendationIds && recommendationIds.length > 0
        ? { id: { in: recommendationIds } }
        : { isLatest: true }),
    },
    include: {
      sku: { select: { id: true, unitCost: true } },
      purchaseOrder: {
        include: {
          items: true,
          receipts: { orderBy: { receivedAt: "asc" } },
        },
      },
      stockTransfer: {
        include: {
          items: true,
        },
      },
      outcome: true,
    },
  });

  const [stockouts, calcResults] = await Promise.all([
    prisma.stockoutRiskSnapshot.findMany({
      where: { organizationId },
    }),
    prisma.inventoryCalculationResult.findMany({
      where: { organizationId },
    }),
  ]);

  const stockoutByPair = new Map(
    stockouts.map((s) => [`${s.skuId}:${s.warehouseId}`, s]),
  );
  const calcByPair = new Map(
    calcResults.map((c) => [`${c.skuId}:${c.warehouseId}`, c]),
  );

  let syncedCount = 0;

  await prisma.$transaction(async (tx) => {
    for (const r of recs) {
      const pairKey =
        r.skuId && r.warehouseId ? `${r.skuId}:${r.warehouseId}` : null;
      const stockoutSnap = pairKey ? stockoutByPair.get(pairKey) : undefined;
      const calcRes = pairKey ? calcByPair.get(pairKey) : undefined;

      const suggestedQty = r.originalRecommendedQty ?? r.recommendedQty;
      const baselineAvailableQty =
        r.outcome?.baselineAvailableQty ??
        stockoutSnap?.availableQty ??
        calcRes?.availableQty ??
        null;
      const baselineDailyDemand =
        toNum(r.outcome?.baselineDailyDemand) ??
        toNum(stockoutSnap?.forecastDailyDemand) ??
        toNum(calcRes?.forecastDailyDemand) ??
        null;
      const baselineStockCoverDays =
        toNum(r.outcome?.baselineStockCoverDays) ??
        toNum(stockoutSnap?.simpleStockCoverDays) ??
        toNum(calcRes?.stockCoverDays) ??
        null;

      const poLine = r.purchaseOrder
        ? (r.purchaseOrder.items.find((i) => i.skuId === r.skuId) ??
            r.purchaseOrder.items[0] ??
            null)
        : null;
      const trLine = r.stockTransfer
        ? (r.stockTransfer.items.find((i) => i.skuId === r.skuId) ??
            r.stockTransfer.items[0] ??
            null)
        : null;

      const baselineUnitCost =
        toNum(r.outcome?.baselineUnitCost) ??
        toNum(poLine?.unitCost) ??
        toNum(trLine?.unitCostBasis) ??
        toNum(calcRes?.unitCost) ??
        toNum(r.sku?.unitCost) ??
        null;

      const firstReceipt =
        r.purchaseOrder?.receipts && r.purchaseOrder.receipts.length > 0
          ? r.purchaseOrder.receipts[0]!.receivedAt.toISOString()
          : null;
      const finalReceipt =
        r.purchaseOrder?.actualFinalReceiptAt?.toISOString() ??
        (r.purchaseOrder?.status === "FULLY_RECEIVED" &&
        r.purchaseOrder.receipts.length > 0
          ? r.purchaseOrder.receipts[
              r.purchaseOrder.receipts.length - 1
            ]!.receivedAt.toISOString()
          : null);

      const evaluated = evaluateRecommendationOutcome({
        recommendationType: r.type as RecommendationType,
        lifecycleStatus: r.lifecycleStatus as RecommendationLifecycleStatus,
        suggestedQty,
        approvedQty: r.approvedQty,
        editedQty: r.editedQty,
        financialImpactAmount: toNum(r.financialImpactAmount),
        baselineAvailableQty,
        baselineDailyDemand,
        baselineUnitCost,
        currencyCode: r.currencyCode || org.currencyCode,
        purchaseOrder: r.purchaseOrder
          ? {
              status: r.purchaseOrder.status,
              draftQty: poLine?.draftQty ?? poLine?.orderedQty ?? null,
              orderedQty: poLine?.orderedQty ?? null,
              confirmedQty:
                poLine?.confirmedQty ??
                (["CONFIRMED", "PARTIALLY_RECEIVED", "FULLY_RECEIVED"].includes(
                  r.purchaseOrder.status,
                )
                  ? (poLine?.orderedQty ?? null)
                  : null),
              receivedQty: poLine?.receivedQty ?? 0,
              cancelledQty: poLine?.cancelledQty ?? 0,
              expectedDeliveryDate: r.purchaseOrder.expectedDeliveryDate
                ? r.purchaseOrder.expectedDeliveryDate.toISOString()
                : null,
              actualFinalReceiptAt: finalReceipt,
              actualFirstReceiptAt:
                r.purchaseOrder.actualFirstReceiptAt?.toISOString() ??
                firstReceipt,
            }
          : null,
        stockTransfer: r.stockTransfer
          ? {
              status: r.stockTransfer.status,
              draftQty: trLine?.draftQty ?? trLine?.requestedQty ?? null,
              requestedQty: trLine?.requestedQty ?? null,
              shippedQty: trLine?.shippedQty ?? 0,
              receivedQty: trLine?.receivedQty ?? 0,
              damagedQty: trLine?.damagedQty ?? 0,
              discrepancyQty: trLine?.discrepancyQty ?? 0,
              expectedArrivalDate: r.stockTransfer.expectedArrivalDate
                ? r.stockTransfer.expectedArrivalDate.toISOString()
                : null,
              actualArrivalDate: r.stockTransfer.receivedAt
                ? r.stockTransfer.receivedAt.toISOString()
                : null,
            }
          : null,
        asOfDateIso: asOfIso,
      });

      const effectiveApprovedQty =
        r.approvedQty ??
        (["APPROVED", "IN_PROGRESS", "COMPLETED"].includes(r.lifecycleStatus) ||
        r.purchaseOrder !== null ||
        r.stockTransfer !== null
          ? (r.editedQty ?? suggestedQty)
          : null);

      await tx.recommendationOutcome.upsert({
        where: { recommendationId: r.id },
        create: {
          organizationId,
          recommendationId: r.id,
          purchaseOrderId: r.purchaseOrderId,
          stockTransferId: r.stockTransferId,
          impactStage: evaluated.impactStage,
          suggestedQty,
          approvedQty: effectiveApprovedQty,
          draftQty: evaluated.draftQty,
          actualExecutedQty: evaluated.actualExecutedQty,
          confirmedQty: evaluated.confirmedQty,
          receivedQty: evaluated.receivedQty,
          discrepancyQty: evaluated.discrepancyQty,
          expectedDate: evaluated.expectedDate
            ? new Date(evaluated.expectedDate)
            : null,
          actualDate: evaluated.actualDate
            ? new Date(evaluated.actualDate)
            : null,
          delayDays: evaluated.delayDays,
          finalExecutionStatus: evaluated.finalExecutionStatus,
          baselineAvailableQty,
          baselineDailyDemand,
          baselineStockCoverDays,
          baselineUnitCost,
          currencyCode: r.currencyCode || org.currencyCode,
          estimatedOpportunityValue: evaluated.estimatedOpportunityValue,
          realisedImpactValue: evaluated.realisedImpactValue,
          measurementRuleVersion: evaluated.measurementRuleVersion,
          measurementExplanation: evaluated.measurementExplanation,
          verificationWarningsJson: evaluated.verificationWarnings as object,
          measuredAt: asOfDate,
        },
        update: {
          purchaseOrderId: r.purchaseOrderId,
          stockTransferId: r.stockTransferId,
          impactStage: evaluated.impactStage,
          suggestedQty,
          approvedQty: effectiveApprovedQty,
          draftQty: evaluated.draftQty,
          actualExecutedQty: evaluated.actualExecutedQty,
          confirmedQty: evaluated.confirmedQty,
          receivedQty: evaluated.receivedQty,
          discrepancyQty: evaluated.discrepancyQty,
          expectedDate: evaluated.expectedDate
            ? new Date(evaluated.expectedDate)
            : null,
          actualDate: evaluated.actualDate
            ? new Date(evaluated.actualDate)
            : null,
          delayDays: evaluated.delayDays,
          finalExecutionStatus: evaluated.finalExecutionStatus,
          baselineUnitCost,
          estimatedOpportunityValue: evaluated.estimatedOpportunityValue,
          realisedImpactValue: evaluated.realisedImpactValue,
          measurementRuleVersion: evaluated.measurementRuleVersion,
          measurementExplanation: evaluated.measurementExplanation,
          verificationWarningsJson: evaluated.verificationWarnings as object,
          measuredAt: asOfDate,
        },
      });
      syncedCount++;
    }
  });

  return { syncedCount, measuredAt: asOfIso };
}

/**
 * Aggregates Stage 14 outcome funnel stats strictly separating estimated,
 * approved, executed, realised, and unverified impact.
 */
export async function getExecutionOutcomesSummary(params: {
  prisma: PrismaClient;
  organizationId: string;
}): Promise<ExecutionOutcomeSummaryStats> {
  const { prisma, organizationId } = params;
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
  });

  const [outcomes, pos, transfers] = await Promise.all([
    prisma.recommendationOutcome.findMany({
      where: { organizationId },
    }),
    prisma.purchaseOrder.findMany({
      where: { organizationId, sourceRecommendationId: { not: null } },
    }),
    prisma.stockTransfer.findMany({
      where: { organizationId, sourceRecommendationId: { not: null } },
    }),
  ]);

  const byStage = {
    ESTIMATED_OPPORTUNITY: 0,
    APPROVED_ACTION: 0,
    EXECUTED_ACTION: 0,
    REALISED_IMPACT: 0,
    UNVERIFIED_IMPACT: 0,
  };

  let estSum = 0;
  let hasEst = false;
  let appSum = 0;
  let hasApp = false;
  let execSum = 0;
  let hasExec = false;
  let realSum = 0;
  let hasReal = false;

  for (const o of outcomes) {
    byStage[o.impactStage] += 1;
    const est = toNum(o.estimatedOpportunityValue);
    const real = toNum(o.realisedImpactValue);

    if (est !== null) {
      estSum += est;
      hasEst = true;
      if (o.impactStage === "APPROVED_ACTION") {
        appSum += est;
        hasApp = true;
      } else if (o.impactStage === "EXECUTED_ACTION") {
        execSum += est;
        hasExec = true;
      }
    }
    if (o.impactStage === "REALISED_IMPACT" && real !== null) {
      realSum += real;
      hasReal = true;
    }
  }

  const delayValues = outcomes
    .filter((o) => o.purchaseOrderId && o.delayDays !== null)
    .map((o) => o.delayDays as number);

  return {
    currencyCode: org.currencyCode,
    totalTrackedCount: outcomes.length,
    byImpactStage: byStage,
    estimatedOpportunityTotal: hasEst ? round2(estSum) : null,
    approvedValueTotal: hasApp ? round2(appSum) : null,
    executedValueTotal: hasExec ? round2(execSum) : null,
    realisedImpactTotal: hasReal ? round2(realSum) : null,
    purchaseExecutionStats: {
      totalLinkedPos: pos.length,
      partialReceiptsCount: pos.filter((p) => p.status === "PARTIALLY_RECEIVED")
        .length,
      fullyReceivedCount: pos.filter((p) => p.status === "FULLY_RECEIVED")
        .length,
      cancelledCount: pos.filter((p) => p.status === "CANCELLED").length,
      delayedPosCount: delayValues.filter((d) => d > 0).length,
      averageDelayDays:
        delayValues.length > 0
          ? round2(
              delayValues.reduce((a, b) => a + b, 0) / delayValues.length,
            )
          : null,
    },
    transferExecutionStats: {
      totalLinkedTransfers: transfers.length,
      dispatchedCount: transfers.filter((t) => t.status === "IN_TRANSIT").length,
      receivedCount: transfers.filter(
        (t) => t.status === "RECEIVED" || t.status === "PARTIALLY_RECEIVED",
      ).length,
      discrepancyCount: transfers.filter((t) => t.status === "DISCREPANCY")
        .length,
      cancelledCount: transfers.filter(
        (t) => t.status === "CANCELLED" || t.status === "REJECTED",
      ).length,
    },
  };
}
