import {
  buildPurchaseProvenance,
  calculateAvailableStock,
  calculateEligibleInbound,
  classifyExistingProposal,
  evaluateSupplierPurchaseOption,
  selectPreferredSupplierCandidate,
  type SupplierComparisonCandidate,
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

function diffDays(start: Date, end: Date): number {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000));
}

/**
 * Computes deterministic purchase plan recommendations per (skuId, warehouseId),
 * separating eligible POs, approved transfers, MOQ/orderMultiple/MOV adjustments,
 * multi-supplier options, and actual PO receipt lead-time history.
 */
export async function runPurchasePlanningAnalysis(params: {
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
    skus,
    warehouses,
    whConfigs,
    supplierSkus,
    leadTimes,
    purchaseOrders,
    transferItems,
    calcResults,
    stockoutSnaps,
    reconciledPositions,
    snapshotItems,
    movements,
  ] = await Promise.all([
    prisma.sKU.findMany({
      where: { organizationId, isActive: true },
      include: { product: { select: { name: true } } },
    }),
    prisma.warehouse.findMany({
      where: { organizationId, isActive: true },
    }),
    prisma.warehouseSKUConfiguration.findMany({
      where: { organizationId },
    }),
    prisma.supplierSKU.findMany({
      where: {
        organizationId,
        isActive: true,
        supplier: { isActive: true },
      },
      include: {
        supplier: true,
      },
    }),
    prisma.supplierLeadTime.findMany({
      where: { organizationId, effectiveFrom: { lte: asOfDate } },
      orderBy: { effectiveFrom: "desc" },
    }),
    prisma.purchaseOrder.findMany({
      where: { organizationId },
      include: {
        items: true,
        receipts: { orderBy: { receivedAt: "asc" } },
      },
    }),
    prisma.stockTransferItem.findMany({
      where: {
        organizationId,
        stockTransfer: { status: { in: ["APPROVED", "IN_TRANSIT"] } },
      },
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
      include: { snapshot: { select: { id: true, snapshotAt: true } } },
      orderBy: [{ snapshot: { snapshotAt: "desc" } }, { createdAt: "desc" }],
    }),
    prisma.inventoryMovement.findMany({
      where: { organizationId, occurredAt: { lte: asOfDate } },
      orderBy: { occurredAt: "asc" },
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

  // Observed PO receipt lead-time history & delayed PO metrics per (supplierId, skuId)
  const poMetricsBySupSku = new Map<
    string,
    { samples: number[]; delayedOpenCount: number }
  >();
  for (const po of purchaseOrders) {
    const isDelayed =
      ["CONFIRMED", "PARTIALLY_RECEIVED"].includes(po.status) &&
      po.expectedDeliveryDate !== null &&
      po.expectedDeliveryDate < asOfDate;

    const latestReceipt =
      po.receipts.length > 0
        ? po.receipts[po.receipts.length - 1]!.receivedAt
        : null;

    for (const item of po.items) {
      const k = `${po.supplierId}:${item.skuId}`;
      const m = poMetricsBySupSku.get(k) ?? { samples: [], delayedOpenCount: 0 };
      if (isDelayed && item.orderedQty - item.receivedQty - item.cancelledQty > 0) {
        m.delayedOpenCount++;
      }
      if (latestReceipt && po.status === "FULLY_RECEIVED") {
        m.samples.push(diffDays(po.orderDate, latestReceipt));
      }
      poMetricsBySupSku.set(k, m);
    }
  }

  const supSkusBySku = new Map<string, typeof supplierSkus>();
  for (const ss of supplierSkus) {
    const arr = supSkusBySku.get(ss.skuId) ?? [];
    arr.push(ss);
    supSkusBySku.set(ss.skuId, arr);
  }

  const generated: Array<{
    skuId: string;
    warehouseId: string;
    supplierId: string | null;
    priorityScore: number;
    priorityBand: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
    confidenceStatus:
      | "AVAILABLE"
      | "LOW_CONFIDENCE"
      | "INSUFFICIENT_HISTORY"
      | "UNAVAILABLE";
    recommendedQty: number;
    financialImpactAmount: number | null;
    currencyCode: string;
    summary: string;
    metadataJson: object;
    provenance: ReturnType<typeof buildPurchaseProvenance>["provenance"];
  }> = [];

  for (const sku of skus) {
    const mappings = supSkusBySku.get(sku.id) ?? [];

    for (const wh of warehouses) {
      const pairKey = `${sku.id}:${wh.id}`;
      const whConfig = configMap.get(pairKey);
      if (whConfig && !whConfig.isStockingEnabled) continue;

      const calc = calcMap.get(pairKey) ?? null;
      const risk = riskMap.get(pairKey) ?? null;
      const rec = reconciledMap.get(pairKey) ?? null;
      const snap = latestSnapByPair.get(pairKey) ?? null;

      // Authoritative available stock incorporating movements strictly after base snapshot
      let availableQty: number | null = calc?.availableQty ?? risk?.availableQty ?? null;
      const baseSnapAt = rec?.reconciledAt ?? snap?.snapshot.snapshotAt ?? null;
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
        }
      }

      // Eligible POs & approved transfers computed distinctly without double-counting
      const destPoLines = purchaseOrders
        .filter((po) => po.destinationWarehouseId === wh.id)
        .flatMap((po) =>
          po.items
            .filter((i) => i.skuId === sku.id)
            .map((i) => ({
              poLineId: i.id,
              poNumber: po.poNumber,
              status: po.status,
              orderedQty: i.orderedQty,
              receivedQty: i.receivedQty,
              cancelledQty: i.cancelledQty,
              expectedDeliveryDate: po.expectedDeliveryDate
                ? po.expectedDeliveryDate.toISOString()
                : null,
            })),
        );

      const destTrLines = transferItems
        .filter(
          (t) =>
            t.skuId === sku.id &&
            t.stockTransfer.destinationWarehouseId === wh.id,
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

      const inboundEval = calculateEligibleInbound({
        purchaseOrderLines: destPoLines,
        transferLines: destTrLines,
        asOfDate: asOfIso,
      });
      const eligibleInboundPoQty = inboundEval.value?.poInboundQty ?? 0;
      const eligibleInboundTransferQty =
        inboundEval.value?.transferInboundQty ?? 0;

      const forecastDailyDemand =
        toNum(risk?.forecastDailyDemand) ??
        toNum(calc?.forecastDailyDemand) ??
        null;

      const safetyDays =
        whConfig?.safetyStockDays ??
        sku.safetyStockDays ??
        org.defaultSafetyStockDays;

      const safetyStockQty =
        toNum(calc?.safetyStockQty) ??
        (forecastDailyDemand !== null
          ? round4(forecastDailyDemand * safetyDays)
          : null);

      const stockCoverDays =
        toNum(risk?.simpleStockCoverDays) ??
        toNum(calc?.stockCoverDays) ??
        (availableQty !== null &&
        forecastDailyDemand !== null &&
        forecastDailyDemand > 0
          ? round4(availableQty / forecastDailyDemand)
          : null);

      const projectedStockoutDate = risk?.timePhasedStockoutDate
        ? risk.timePhasedStockoutDate.toISOString().slice(0, 10)
        : calc?.stockoutDate
          ? calc.stockoutDate.toISOString().slice(0, 10)
          : null;

      if (mappings.length === 0) {
        // Emit unavailable purchase warning if SKU clearly has stock deficit or risk without a supplier
        if (risk?.riskLabel === "CRITICAL" || risk?.riskLabel === "HIGH") {
          generated.push({
            skuId: sku.id,
            warehouseId: wh.id,
            supplierId: null,
            priorityScore: 70,
            priorityBand: "HIGH",
            confidenceStatus: "UNAVAILABLE",
            recommendedQty: 0,
            financialImpactAmount: null,
            currencyCode: org.currencyCode,
            summary: `Replenishment blocked for ${sku.skuCode} @ ${wh.code}: no active supplier mapping configured.`,
            metadataJson: {
              productName: sku.product?.name ?? null,
              availableQty,
              forecastDailyDemand,
              stockCoverDays,
              leadTimeDays: null,
              actualAvgLeadTimeDays: null,
              delayedOpenPoCount: 0,
              safetyStockQty,
              reorderPointQty: null,
              targetStockQty: null,
              eligibleInboundPoQty,
              eligibleInboundTransferQty,
              baseNetRequirementQty: 0,
              moqUnits: null,
              orderMultiple: null,
              minOrderValue: null,
              unitCost: toNum(sku.unitCost),
              estimatedPurchaseValue: null,
              expectedArrivalDate: null,
              recommendedOrderByDate: null,
              adjustmentSteps: [
                "No active SupplierSKU mapping exists; configure a supplier before drafting a PO.",
              ],
              supplierCandidates: [],
              warnings: [
                {
                  code: "NO_SUPPLIER_MAPPED",
                  message: `SKU ${sku.skuCode} has no active SupplierSKU mapping.`,
                },
              ],
            },
            provenance: {
              inputs: { availableQty, forecastDailyDemand },
              formulaOrRule: "PURCHASE_BLOCKED_NO_SUPPLIER",
              assumptions: [],
              sourceRecords: {},
              calculatedAt: asOfIso,
            },
          });
        }
        continue;
      }

      const candidates: SupplierComparisonCandidate[] = mappings.map((m) => {
        const lt =
          latestLtBySupSku.get(m.id) ??
          m.leadTimeDays ??
          m.supplier.defaultLeadTimeDays ??
          null;
        const unitCost = toNum(m.unitCost) ?? toNum(sku.unitCost) ?? null;
        const moq = m.moqUnits ?? m.supplier.defaultMoqUnits ?? null;
        const mov = toNum(m.minOrderValue) ?? toNum(m.supplier.minOrderValue) ?? null;
        const hist = poMetricsBySupSku.get(`${m.supplierId}:${sku.id}`);
        const actualAvgLt =
          hist && hist.samples.length > 0
            ? round2(
                hist.samples.reduce((a, b) => a + b, 0) / hist.samples.length,
              )
            : null;

        return evaluateSupplierPurchaseOption({
          supplierId: m.supplierId,
          supplierCode: m.supplier.code,
          supplierName: m.supplier.name,
          supplierSkuId: m.id,
          isPrimary: m.isPrimary,
          leadTimeDays: lt,
          actualAvgLeadTimeDays: actualAvgLt,
          actualReceiptSamplesCount: hist?.samples.length ?? 0,
          delayedOpenPoCount: hist?.delayedOpenCount ?? 0,
          unitCost,
          currencyCode: m.currencyCode || m.supplier.currencyCode || org.currencyCode,
          moqUnits: moq,
          orderMultiple: m.orderMultiple,
          minOrderValue: mov,
          availableQty,
          eligibleInboundPoQty,
          eligibleInboundTransferQty,
          forecastDailyDemand,
          safetyStockQty,
          reviewPeriodDays: org.defaultReviewPeriodDays,
          projectedStockoutDate,
          asOfDate: asOfIso,
        });
      });

      const selected = selectPreferredSupplierCandidate(candidates);
      if (!selected) continue;

      // Only persist purchase recommendations when replenishment is needed (suggestedQty > 0) or data/risk blocks it
      if (
        (selected.suggestedQty === null || selected.suggestedQty <= 0) &&
        selected.delayedOpenPoCount === 0
      ) {
        continue;
      }

      const built = buildPurchaseProvenance({
        selected,
        availableQty,
        eligibleInboundPoQty,
        eligibleInboundTransferQty,
        forecastDailyDemand,
        safetyStockQty,
        reviewPeriodDays: org.defaultReviewPeriodDays,
        sourceRecords: {
          snapshots: snap ? [snap.snapshot.id] : [],
          purchaseOrders: destPoLines.map((p) => p.poLineId),
          transfers: destTrLines.map((t) => t.transferItemId),
        },
        asOfDate: asOfIso,
      });

      generated.push({
        skuId: sku.id,
        warehouseId: wh.id,
        supplierId: selected.supplierId,
        priorityScore: built.priorityScore,
        priorityBand: built.priorityBand,
        confidenceStatus: built.confidenceStatus,
        recommendedQty: selected.suggestedQty ?? 0,
        financialImpactAmount: selected.estimatedPurchaseValue,
        currencyCode: selected.currencyCode,
        summary: built.summary,
        metadataJson: {
          productName: sku.product?.name ?? null,
          availableQty,
          forecastDailyDemand,
          stockCoverDays,
          leadTimeDays: selected.leadTimeDays,
          actualAvgLeadTimeDays: selected.actualAvgLeadTimeDays,
          delayedOpenPoCount: selected.delayedOpenPoCount,
          safetyStockQty,
          reorderPointQty: selected.reorderPointQty,
          targetStockQty: selected.targetStockQty,
          eligibleInboundPoQty,
          eligibleInboundTransferQty,
          baseNetRequirementQty: selected.baseNetRequirementQty ?? 0,
          moqUnits: selected.moqUnits,
          orderMultiple: selected.orderMultiple,
          minOrderValue: selected.minOrderValue,
          unitCost: selected.unitCost,
          estimatedPurchaseValue: selected.estimatedPurchaseValue,
          expectedArrivalDate: selected.expectedArrivalDate,
          recommendedOrderByDate: selected.recommendedOrderByDate,
          adjustmentSteps: selected.adjustmentSteps,
          supplierCandidates: candidates,
          warnings: selected.warnings,
        },
        provenance: built.provenance,
      });
    }
  }

  let keptDecisionCount = 0;

  await prisma.$transaction(async (tx) => {
    // Read inside the transaction so an approval made while the figures were
    // being worked out is respected.
    const existing = await tx.recommendation.findMany({
      where: { organizationId, type: "PURCHASE_ORDER", isLatest: true },
      select: {
        id: true,
        skuId: true,
        warehouseId: true,
        workflowStatus: true,
        lifecycleStatus: true,
        assignedToUserId: true,
        recommendedQty: true,
        purchaseOrder: { select: { status: true } },
      },
    });
    const existingByPair = new Map<string, typeof existing>();
    for (const row of existing) {
      const key = `${row.skuId ?? ""}:${row.warehouseId ?? ""}`;
      existingByPair.set(key, [...(existingByPair.get(key) ?? []), row]);
    }

    const keptIds = new Set<string>();
    const toCreate = generated.filter((g) => {
      const kept = (existingByPair.get(`${g.skuId}:${g.warehouseId}`) ?? []).filter(
        (row) =>
          classifyExistingProposal(
            {
              ...row,
              countedAsInbound:
                row.purchaseOrder !== null && row.purchaseOrder.status !== "UNCONFIRMED",
            },
            g.recommendedQty,
          ) === "KEEP",
      );
      for (const row of kept) keptIds.add(row.id);
      return kept.length === 0;
    });
    keptDecisionCount = generated.length - toCreate.length;

    await tx.recommendation.updateMany({
      where: {
        organizationId,
        type: "PURCHASE_ORDER",
        isLatest: true,
        workflowStatus: { in: ["PROPOSED", "IN_REVIEW"] },
        id: { notIn: [...keptIds] },
      },
      data: { isLatest: false },
    });

    for (const g of toCreate) {
      const rec = await tx.recommendation.create({
        data: {
          organizationId,
          type: "PURCHASE_ORDER",
          priorityScore: g.priorityScore,
          priorityBand: g.priorityBand,
          confidenceStatus: g.confidenceStatus,
          workflowStatus: "PROPOSED",
          isLatest: true,
          skuId: g.skuId,
          warehouseId: g.warehouseId,
          supplierId: g.supplierId,
          recommendedQty: g.recommendedQty,
          financialImpactAmount: g.financialImpactAmount,
          currencyCode: g.currencyCode,
          summary: g.summary,
          metadataJson: g.metadataJson,
          calculatedAt: asOfDate,
        },
      });

      await tx.recommendationEvidence.create({
        data: {
          organizationId,
          recommendationId: rec.id,
          inputsJson: g.provenance.inputs as object,
          formulaOrRule: g.provenance.formulaOrRule,
          assumptionsJson: g.provenance.assumptions as object,
          sourceRecordsJson: g.provenance.sourceRecords as object,
          calculatedAt: asOfDate,
        },
      });

      await tx.recommendationAction.create({
        data: {
          organizationId,
          recommendationId: rec.id,
          actorUserId: triggeredByUserId,
          status: "PROPOSED",
          note: g.summary,
          actedAt: asOfDate,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: triggeredByUserId,
        action: "PURCHASE_PLANNING_RUN",
        entityType: "Recommendation",
        metadataJson: {
          generatedCount: generated.length,
          keptDecisionCount,
          asOfDate: asOfIso,
        },
      },
    });
  });

  return {
    generatedCount: generated.length,
    /** Needs already covered by a proposal somebody has acted on, left untouched. */
    keptDecisionCount,
    calculatedAt: asOfIso,
  };
}
