import type {
  InventoryAlertType,
  PriorityBand,
} from "@aii/shared";
import type { PrismaClient } from "../index.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

interface AlertCandidate {
  issueKey: string;
  alertType: InventoryAlertType;
  severity: PriorityBand;
  skuId: string | null;
  warehouseId: string | null;
  supplierId: string | null;
  purchaseOrderId: string | null;
  message: string;
  recommendedAction: string;
  evidence: Record<string, unknown>;
  sourceData: Record<string, unknown>;
}

function stableEvidenceHash(c: AlertCandidate): string {
  return JSON.stringify({
    alertType: c.alertType,
    severity: c.severity,
    message: c.message,
    evidence: c.evidence,
  });
}

/**
 * Evaluates all 10 operational alert conditions for an organization inside PostgreSQL,
 * preventing duplicate active alerts for identical conditions while materially updating
 * or reopening previously resolved/dismissed alerts when underlying facts change.
 */
export async function syncOrganizationAlerts(params: {
  prisma: PrismaClient;
  organizationId: string;
  triggeredByUserId?: string | null;
  asOfDate?: Date;
  staleHoursThreshold?: number;
}) {
  const {
    prisma,
    organizationId,
    triggeredByUserId = null,
    asOfDate = new Date(),
    staleHoursThreshold = 72,
  } = params;

  const [
    activeSkusCount,
    stockouts,
    excesses,
    openPos,
    latestSnapshot,
    openConflicts,
    failedImports,
    unmappedSkus,
    unmappedWarehouses,
    existingAlerts,
  ] = await Promise.all([
    prisma.sKU.count({ where: { organizationId, isActive: true } }),
    prisma.stockoutRiskSnapshot.findMany({
      where: { organizationId },
      include: {
        sku: { select: { skuCode: true, name: true } },
        warehouse: { select: { code: true, name: true } },
      },
    }),
    prisma.excessInventorySnapshot.findMany({
      where: {
        organizationId,
        OR: [{ isExcess: true }, { isNonMoving: true }, { isSlowMoving: true }],
      },
      include: {
        sku: { select: { skuCode: true, name: true } },
        warehouse: { select: { code: true, name: true } },
      },
    }),
    prisma.purchaseOrder.findMany({
      where: {
        organizationId,
        status: { in: ["UNCONFIRMED", "CONFIRMED", "PARTIALLY_RECEIVED"] },
      },
      include: {
        supplier: {
          select: { id: true, name: true, defaultLeadTimeDays: true },
        },
        destinationWarehouse: { select: { code: true } },
        items: true,
      },
    }),
    prisma.inventorySnapshot.findFirst({
      where: { organizationId },
      orderBy: { snapshotAt: "desc" },
    }),
    prisma.reconciliationConflict.findMany({
      where: { organizationId, status: "OPEN" },
      include: {
        sku: { select: { skuCode: true, name: true } },
        warehouse: { select: { code: true, name: true } },
      },
    }),
    prisma.importJob.findMany({
      where: {
        organizationId,
        status: { in: ["FAILED", "COMPLETED_WITH_ERRORS"] },
      },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
    prisma.sKUAlias.findMany({
      where: {
        organizationId,
        status: { in: ["UNMAPPED", "PENDING_CONFIRMATION"] },
      },
      take: 30,
    }),
    prisma.warehouseAlias.findMany({
      where: {
        organizationId,
        status: { in: ["UNMAPPED", "PENDING_CONFIRMATION"] },
      },
      take: 30,
    }),
    prisma.inventoryAlert.findMany({
      where: { organizationId },
    }),
  ]);

  const candidates: AlertCandidate[] = [];

  // 1 & 2 & 10. Stockout critical, low stock / reorder threshold, insufficient forecast history
  for (const s of stockouts) {
    if (s.riskLabel === "CRITICAL") {
      candidates.push({
        issueKey: `ALERT:CRITICAL_STOCKOUT:${s.skuId}:${s.warehouseId}`,
        alertType: "CRITICAL_STOCKOUT",
        severity: "CRITICAL",
        skuId: s.skuId,
        warehouseId: s.warehouseId,
        supplierId: null,
        purchaseOrderId: null,
        message: `Critical stockout risk for ${s.sku.skuCode} at ${s.warehouse.code}: projected shortage in ${String(s.daysUntilStockout ?? 0)}d before replenishment arrives.`,
        recommendedAction: `Evaluate inter-warehouse transfer or expedite PO for ${s.sku.skuCode} at ${s.warehouse.code}.`,
        evidence: {
          availableQty: s.availableQty,
          eligibleInboundQty: s.eligibleInboundQty,
          forecastDailyDemand: toNum(s.forecastDailyDemand),
          daysUntilStockout: s.daysUntilStockout,
          supplierLeadTimeDays: s.supplierLeadTimeDays,
        },
        sourceData: { stockoutSnapshotId: s.id, calculatedAt: s.calculatedAt.toISOString() },
      });
    } else if (s.riskLabel === "HIGH") {
      candidates.push({
        issueKey: `ALERT:LOW_STOCK_REORDER:${s.skuId}:${s.warehouseId}`,
        alertType: "LOW_STOCK_REORDER_THRESHOLD",
        severity: "HIGH",
        skuId: s.skuId,
        warehouseId: s.warehouseId,
        supplierId: null,
        purchaseOrderId: null,
        message: `Low stock reorder alert for ${s.sku.skuCode} at ${s.warehouse.code}: available ${String(s.availableQty ?? 0)} units approaching reorder point (${String(toNum(s.reorderPointQty) ?? 0)}).`,
        recommendedAction: `Prepare purchase or transfer replenishment for ${s.sku.skuCode}.`,
        evidence: {
          availableQty: s.availableQty,
          reorderPointQty: toNum(s.reorderPointQty),
          simpleStockCoverDays: toNum(s.simpleStockCoverDays),
        },
        sourceData: { stockoutSnapshotId: s.id, calculatedAt: s.calculatedAt.toISOString() },
      });
    } else if (s.riskLabel === "UNAVAILABLE") {
      candidates.push({
        issueKey: `ALERT:INSUFFICIENT_HISTORY:${s.skuId}:${s.warehouseId}`,
        alertType: "INSUFFICIENT_FORECAST_HISTORY",
        severity: "MEDIUM",
        skuId: s.skuId,
        warehouseId: s.warehouseId,
        supplierId: null,
        purchaseOrderId: null,
        message: `Insufficient forecast history for ${s.sku.skuCode} at ${s.warehouse.code}: confident stockout prediction unavailable.`,
        recommendedAction: `Import additional daily sales history for ${s.sku.skuCode} or verify SKU alias mappings.`,
        evidence: {
          riskLabel: s.riskLabel,
          availableQty: s.availableQty,
          warnings: s.warningsJson,
        },
        sourceData: { stockoutSnapshotId: s.id, calculatedAt: s.calculatedAt.toISOString() },
      });
    }
  }

  // 3. Excess inventory
  for (const e of excesses) {
    const exUnits = toNum(e.excessUnits) ?? 0;
    if (!e.isExcess && !e.isNonMoving && exUnits <= 0) continue;
    candidates.push({
      issueKey: `ALERT:EXCESS_INVENTORY:${e.skuId}:${e.warehouseId}`,
      alertType: "EXCESS_INVENTORY",
      severity: e.isNonMoving ? "HIGH" : "MEDIUM",
      skuId: e.skuId,
      warehouseId: e.warehouseId,
      supplierId: null,
      purchaseOrderId: null,
      message: `${e.classification} stock for ${e.sku.skuCode} at ${e.warehouse.code}: ${String(Math.round(exUnits))} excess unit(s) (cover ${toNum(e.stockCoverDays)?.toFixed(1) ?? "N/A"}d).`,
      recommendedAction: "Pause reorders, inspect outbound transfers, or review promotions.",
      evidence: {
        classification: e.classification,
        excessUnits: exUnits,
        excessValueAmount: toNum(e.excessValueAmount),
        stockCoverDays: toNum(e.stockCoverDays),
      },
      sourceData: { excessSnapshotId: e.id, calculatedAt: e.calculatedAt.toISOString() },
    });
  }

  // 4 & 5. Delayed PO & Supplier lead-time / unconfirmed risk
  for (const po of openPos) {
    const openUnits = po.items.reduce(
      (acc, i) => acc + Math.max(0, i.orderedQty - i.receivedQty - i.cancelledQty),
      0,
    );
    const primarySkuId = po.items[0]?.skuId ?? null;

    if (po.expectedDeliveryDate && po.expectedDeliveryDate < asOfDate) {
      const daysLate = Math.max(
        1,
        Math.round(
          (asOfDate.getTime() - po.expectedDeliveryDate.getTime()) / 86_400_000,
        ),
      );
      candidates.push({
        issueKey: `ALERT:DELAYED_PO:${po.id}`,
        alertType: "DELAYED_PURCHASE_ORDER",
        severity: "CRITICAL",
        skuId: primarySkuId,
        warehouseId: po.destinationWarehouseId,
        supplierId: po.supplierId,
        purchaseOrderId: po.id,
        message: `PO ${po.poNumber} (${po.supplier.name}) to ${po.destinationWarehouse.code} is ${String(daysLate)}d overdue (${String(openUnits)} open units).`,
        recommendedAction: `Contact ${po.supplier.name} to confirm updated ETA or reallocate inbound stock.`,
        evidence: {
          poNumber: po.poNumber,
          daysLate,
          openUnits,
          expectedDeliveryDate: po.expectedDeliveryDate.toISOString(),
          status: po.status,
        },
        sourceData: { purchaseOrderId: po.id, orderDate: po.orderDate.toISOString() },
      });
    } else if (po.status === "UNCONFIRMED") {
      const ageDays = Math.round(
        (asOfDate.getTime() - po.orderDate.getTime()) / 86_400_000,
      );
      const leadTime = po.supplier.defaultLeadTimeDays ?? null;
      candidates.push({
        issueKey: `ALERT:SUPPLIER_LEAD_TIME:${po.id}`,
        alertType: "SUPPLIER_LEAD_TIME_ISSUE",
        severity: "HIGH",
        skuId: primarySkuId,
        warehouseId: po.destinationWarehouseId,
        supplierId: po.supplierId,
        purchaseOrderId: po.id,
        message: `PO ${po.poNumber} (${po.supplier.name}) has remained UNCONFIRMED for ${String(ageDays)}d (${String(openUnits)} units; lead time ${leadTime !== null ? `${String(leadTime)}d` : "unknown"}).`,
        recommendedAction: `Obtain formal supplier confirmation and promised ETA for ${po.poNumber}.`,
        evidence: {
          poNumber: po.poNumber,
          ageDays,
          openUnits,
          defaultLeadTimeDays: leadTime,
          status: po.status,
        },
        sourceData: { purchaseOrderId: po.id, orderDate: po.orderDate.toISOString() },
      });
    }
  }

  // 6. Stale inventory data
  if (activeSkusCount > 0) {
    if (!latestSnapshot) {
      candidates.push({
        issueKey: "ALERT:STALE_INVENTORY_DATA:NONE",
        alertType: "STALE_INVENTORY_DATA",
        severity: "HIGH",
        skuId: null,
        warehouseId: null,
        supplierId: null,
        purchaseOrderId: null,
        message: "No inventory snapshot has been uploaded for active SKUs yet.",
        recommendedAction: "Upload a current warehouse inventory snapshot under Data Imports.",
        evidence: { activeSkusCount, latestSnapshotAt: null },
        sourceData: { checkedAt: asOfDate.toISOString() },
      });
    } else {
      const ageHours = Math.round(
        (asOfDate.getTime() - latestSnapshot.snapshotAt.getTime()) / 3_600_000,
      );
      if (ageHours > staleHoursThreshold) {
        candidates.push({
          issueKey: "ALERT:STALE_INVENTORY_DATA:AGE",
          alertType: "STALE_INVENTORY_DATA",
          severity: "HIGH",
          skuId: null,
          warehouseId: latestSnapshot.warehouseId,
          supplierId: null,
          purchaseOrderId: null,
          message: `Latest inventory snapshot is ${String(ageHours)} hours old (exceeds ${String(staleHoursThreshold)}h freshness threshold).`,
          recommendedAction: "Upload fresh warehouse/marketplace stock files before finalizing PO decisions.",
          evidence: {
            latestSnapshotId: latestSnapshot.id,
            latestSnapshotAt: latestSnapshot.snapshotAt.toISOString(),
            ageHours,
            staleHoursThreshold,
          },
          sourceData: { snapshotId: latestSnapshot.id },
        });
      }
    }
  }

  // 7. Conflicting inventory sources
  for (const c of openConflicts) {
    candidates.push({
      issueKey: `ALERT:CONFLICTING_SOURCES:${c.id}`,
      alertType: "CONFLICTING_INVENTORY_SOURCES",
      severity: "HIGH",
      skuId: c.skuId,
      warehouseId: c.warehouseId,
      supplierId: null,
      purchaseOrderId: null,
      message: `Unresolved stock conflict for ${c.sku.skuCode} at ${c.warehouse.code}: overlapping source quantities differ.`,
      recommendedAction: "Inspect candidates on Reconciliation and confirm the authoritative stock pool.",
      evidence: {
        conflictHash: c.conflictHash,
        candidatesCount: Array.isArray(c.candidatesJson)
          ? c.candidatesJson.length
          : 0,
      },
      sourceData: { conflictId: c.id },
    });
  }

  // 8. Failed or error-containing imports
  for (const imp of failedImports) {
    candidates.push({
      issueKey: `ALERT:FAILED_IMPORT:${imp.id}`,
      alertType: "FAILED_IMPORT",
      severity: imp.status === "FAILED" ? "CRITICAL" : "HIGH",
      skuId: null,
      warehouseId: null,
      supplierId: null,
      purchaseOrderId: null,
      message: `Import job "${imp.fileName}" (${imp.datasetType}) finished as ${imp.status} (${String(imp.errorRows)} invalid rows).`,
      recommendedAction: "Inspect failed row diagnostics and download error CSV on Data Imports.",
      evidence: {
        importJobId: imp.id,
        datasetType: imp.datasetType,
        status: imp.status,
        errorRows: imp.errorRows,
        totalRows: imp.totalRows,
      },
      sourceData: { importJobId: imp.id, createdAt: imp.createdAt.toISOString() },
    });
  }

  // 9. Unmapped SKU or warehouse aliases
  for (const sa of unmappedSkus) {
    candidates.push({
      issueKey: `ALERT:UNMAPPED_SKU:${sa.id}`,
      alertType: "UNMAPPED_SKU_OR_WAREHOUSE",
      severity: "MEDIUM",
      skuId: sa.skuId,
      warehouseId: null,
      supplierId: null,
      purchaseOrderId: null,
      message: `External SKU code "${sa.aliasCode}" (${sa.sourceScopeKey}) requires ${sa.status} confirmation.`,
      recommendedAction: "Confirm or map external SKU alias on Reconciliation -> SKU Aliases.",
      evidence: {
        aliasCode: sa.aliasCode,
        sourceScopeKey: sa.sourceScopeKey,
        status: sa.status,
        confidence: sa.confidence,
      },
      sourceData: { skuAliasId: sa.id },
    });
  }

  for (const wa of unmappedWarehouses) {
    candidates.push({
      issueKey: `ALERT:UNMAPPED_WH:${wa.id}`,
      alertType: "UNMAPPED_SKU_OR_WAREHOUSE",
      severity: "MEDIUM",
      skuId: null,
      warehouseId: wa.warehouseId,
      supplierId: null,
      purchaseOrderId: null,
      message: `External warehouse code "${wa.externalCode}" (${wa.sourceScopeKey}) requires ${wa.status} confirmation.`,
      recommendedAction: "Map external warehouse alias on Reconciliation -> Warehouse Aliases.",
      evidence: {
        externalCode: wa.externalCode,
        sourceScopeKey: wa.sourceScopeKey,
        status: wa.status,
      },
      sourceData: { warehouseAliasId: wa.id },
    });
  }

  // Apply deduplication, updates, reopens & auto-resolution inside transaction
  const existingByKey = new Map<string, (typeof existingAlerts)[number]>();
  for (const ea of existingAlerts) {
    if (ea.issueKey) {
      existingByKey.set(ea.issueKey, ea);
    }
  }
  const activeKeySet = new Set(candidates.map((c) => c.issueKey));

  let createdCount = 0;
  let updatedCount = 0;
  let reopenedCount = 0;
  let unchangedSkippedCount = 0;
  let autoResolvedCount = 0;

  await prisma.$transaction(async (tx) => {
    for (const c of candidates) {
      const evWithHash = {
        ...c.evidence,
        _evidenceHash: stableEvidenceHash(c),
      };
      const existing = existingByKey.get(c.issueKey);

      if (!existing) {
        const created = await tx.inventoryAlert.create({
          data: {
            organizationId,
            issueKey: c.issueKey,
            alertType: c.alertType,
            severity: c.severity,
            status: "OPEN",
            skuId: c.skuId,
            warehouseId: c.warehouseId,
            supplierId: c.supplierId,
            purchaseOrderId: c.purchaseOrderId,
            message: c.message,
            recommendedAction: c.recommendedAction,
            evidenceJson: evWithHash as object,
            sourceDataJson: c.sourceData as object,
            lastEvaluatedAt: asOfDate,
          },
        });
        await tx.inventoryAlertAction.create({
          data: {
            organizationId,
            alertId: created.id,
            actorUserId: triggeredByUserId,
            action: "CREATED",
            note: c.message,
            actedAt: asOfDate,
          },
        });
        createdCount++;
        continue;
      }

      const prevEv = (existing.evidenceJson ?? {}) as Record<string, unknown>;
      const prevHash =
        typeof prevEv._evidenceHash === "string" ? prevEv._evidenceHash : null;
      const changed = prevHash !== evWithHash._evidenceHash;

      if (existing.status === "RESOLVED" || existing.status === "DISMISSED") {
        if (changed) {
          await tx.inventoryAlert.update({
            where: { id: existing.id },
            data: {
              status: "OPEN",
              severity: c.severity,
              message: c.message,
              recommendedAction: c.recommendedAction,
              evidenceJson: evWithHash as object,
              sourceDataJson: c.sourceData as object,
              resolvedAt: null,
              resolvedByUserId: null,
              dismissedReason: null,
              reopenedCount: { increment: 1 },
              lastEvaluatedAt: asOfDate,
            },
          });
          await tx.inventoryAlertAction.create({
            data: {
              organizationId,
              alertId: existing.id,
              actorUserId: triggeredByUserId,
              action: "REOPENED",
              note: "Underlying condition changed materially after prior resolution/dismissal.",
              actedAt: asOfDate,
            },
          });
          reopenedCount++;
        } else {
          unchangedSkippedCount++;
        }
        continue;
      }

      // Already OPEN or ACKNOWLEDGED
      if (changed) {
        await tx.inventoryAlert.update({
          where: { id: existing.id },
          data: {
            severity: c.severity,
            message: c.message,
            recommendedAction: c.recommendedAction,
            evidenceJson: evWithHash as object,
            sourceDataJson: c.sourceData as object,
            lastEvaluatedAt: asOfDate,
          },
        });
        await tx.inventoryAlertAction.create({
          data: {
            organizationId,
            alertId: existing.id,
            actorUserId: triggeredByUserId,
            action: "UPDATED",
            note: "Condition evidence updated during monitoring evaluation.",
            actedAt: asOfDate,
          },
        });
        updatedCount++;
      } else {
        await tx.inventoryAlert.update({
          where: { id: existing.id },
          data: { lastEvaluatedAt: asOfDate },
        });
        unchangedSkippedCount++;
      }
    }

    // Auto-resolve open alerts managed by sync whose issueKey disappeared cleanly
    for (const old of existingAlerts) {
      if (
        old.issueKey &&
        old.issueKey.startsWith("ALERT:") &&
        (old.status === "OPEN" || old.status === "ACKNOWLEDGED") &&
        !activeKeySet.has(old.issueKey)
      ) {
        await tx.inventoryAlert.update({
          where: { id: old.id },
          data: {
            status: "RESOLVED",
            resolvedByUserId: triggeredByUserId,
            resolvedAt: asOfDate,
            lastEvaluatedAt: asOfDate,
          },
        });
        await tx.inventoryAlertAction.create({
          data: {
            organizationId,
            alertId: old.id,
            actorUserId: triggeredByUserId,
            action: "RESOLVED",
            note: "Condition cleared automatically during monitoring sync.",
            actedAt: asOfDate,
          },
        });
        autoResolvedCount++;
      }
    }
  });

  return {
    evaluatedCount: candidates.length,
    createdCount,
    updatedCount,
    reopenedCount,
    unchangedSkippedCount,
    autoResolvedCount,
    evaluatedAt: asOfDate.toISOString(),
  };
}
