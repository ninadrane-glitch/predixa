import {
  classifyAliasConfidence,
  computeNameSimilarityScore,
  evaluateSourceGroupReconciliation,
  interpretSnapshotTimestamp,
  interpretSourceQuantityBuckets,
  type ConflictCandidateObservation,
  type SourceSystemType,
} from "@aii/shared";
import { executeImportJob } from "../imports/import-runner.js";
import type { PrismaClient } from "../index.js";
import { buildSupersededCheck } from "./supersede.js";

/**
 * Scans UNMAPPED external SKU codes and proposes conservative NAME_CANDIDATE suggestions
 * strictly in PENDING_CONFIRMATION status. Never confirms or merges automatically.
 */
export async function suggestSkuAliasCandidates(params: {
  prisma: PrismaClient;
  organizationId: string;
}): Promise<{ updatedCount: number }> {
  const { prisma, organizationId } = params;
  const [unmappedAliases, skus] = await Promise.all([
    prisma.sKUAlias.findMany({
      where: {
        organizationId,
        status: "UNMAPPED",
      },
    }),
    prisma.sKU.findMany({
      where: { organizationId, isActive: true },
      select: { id: true, skuCode: true, name: true, barcode: true },
    }),
  ]);

  let updatedCount = 0;
  for (const alias of unmappedAliases) {
    let matchedSkuId: string | null = null;
    let method: "BARCODE_MATCH" | "NAME_CANDIDATE" = "NAME_CANDIDATE";
    let score = 0;

    // 1. Exact barcode match check (still requires user confirmation)
    const barcodeMatch = skus.find(
      (s) => s.barcode && s.barcode.toUpperCase() === alias.aliasCode.toUpperCase(),
    );
    if (barcodeMatch) {
      matchedSkuId = barcodeMatch.id;
      method = "BARCODE_MATCH";
      score = 1;
    } else if (alias.externalName) {
      for (const sku of skus) {
        const candidateScore = computeNameSimilarityScore(alias.externalName, sku.name);
        if (candidateScore >= 0.65 && candidateScore > score) {
          score = candidateScore;
          matchedSkuId = sku.id;
          method = "NAME_CANDIDATE";
        }
      }
    }

    if (matchedSkuId) {
      await prisma.sKUAlias.update({
        where: { organizationId_id: { organizationId, id: alias.id } },
        data: {
          skuId: matchedSkuId,
          status: "PENDING_CONFIRMATION",
          mappingMethod: method,
          confidence: classifyAliasConfidence(method, score),
          confidenceScore: score,
          notes:
            method === "BARCODE_MATCH"
              ? "Candidate matched on barcode; requires explicit user confirmation."
              : `Candidate suggested by name similarity (${String(Math.round(score * 100))}%); do not merge without confirmation.`,
        },
      });
      updatedCount++;
    }
  }

  return { updatedCount };
}

/**
 * Repeats import processing idempotently for an existing ImportJob once SKU/warehouse aliases
 * or ownership configurations have been confirmed, without touching immutable RawImportRecord entries.
 */
export async function reprocessImportJobWithAliases(params: {
  prisma: PrismaClient;
  organizationId: string;
  importJobId: string;
  triggeredByUserId?: string;
}) {
  const { prisma, organizationId, importJobId, triggeredByUserId } = params;
  const result = await executeImportJob({
    prisma,
    organizationId,
    importJobId,
    retryRejectedRows: true,
  });

  if (triggeredByUserId) {
    await prisma.auditLog.create({
      data: {
        organizationId,
        actorUserId: triggeredByUserId,
        action: "IMPORT_REPROCESSED_WITH_ALIASES",
        entityType: "ImportJob",
        entityId: importJobId,
        metadataJson: {
          validRows: result.validRows,
          errorRows: result.errorRows,
          duplicateRows: result.duplicateRows,
        },
      },
    });
  }

  return result;
}

/**
 * Deterministically reconciles latest active inventory snapshots and movement deltas per (skuId, warehouseId)
 * using configured SourceOwnershipRule definitions and existing manual conflict resolutions.
 */
export async function reconcileOrganizationInventory(params: {
  prisma: PrismaClient;
  organizationId: string;
  triggeredByUserId?: string;
  triggerType?: string;
  skuId?: string;
  warehouseId?: string;
}) {
  const {
    prisma,
    organizationId,
    triggeredByUserId = null,
    triggerType = "MANUAL",
    skuId,
    warehouseId,
  } = params;

  const calculatedAt = new Date();
  const calculatedAtIso = calculatedAt.toISOString();

  const [rules, snapshotItems, movements, existingConflicts, allSnapshots] = await Promise.all([
    prisma.sourceOwnershipRule.findMany({
      where: {
        organizationId,
        datasetType: "INVENTORY_SNAPSHOT",
        isActive: true,
      },
      include: {
        sourceSystem: true,
      },
    }),
    prisma.inventorySnapshotItem.findMany({
      where: {
        organizationId,
        ...(skuId ? { skuId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
      include: {
        snapshot: {
          include: {
            sourceSystem: true,
          },
        },
      },
      orderBy: [{ snapshot: { snapshotAt: "desc" } }, { createdAt: "desc" }],
    }),
    prisma.inventoryMovement.findMany({
      where: {
        organizationId,
        ...(skuId ? { skuId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
      orderBy: { occurredAt: "asc" },
    }),
    prisma.reconciliationConflict.findMany({
      where: {
        organizationId,
        ...(skuId ? { skuId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
    }),
    // Every snapshot, unfiltered: a newer report retires older rows even when
    // it no longer lists the SKU being reconciled, so a scoped run must still
    // see the full report history to know what has been superseded.
    prisma.inventorySnapshot.findMany({
      where: { organizationId },
      select: { id: true, sourceSystemId: true, warehouseId: true, snapshotAt: true },
    }),
  ]);

  const isSuperseded = buildSupersededCheck(allSnapshots);
  let supersededRowCount = 0;

  const ruleMap = new Map<string, (typeof rules)[number]>();
  for (const r of rules) {
    ruleMap.set(`${r.sourceSystemId}:${r.scopeKey}`, r);
  }
  const resolveRule = (sourceSystemId: string, whId: string) =>
    ruleMap.get(`${sourceSystemId}:${whId}`) ??
    ruleMap.get(`${sourceSystemId}:ALL`) ??
    null;

  // Group snapshots by (skuId, warehouseId), keeping the latest snapshot per sourceSystemId.
  const pairObservations = new Map<
    string,
    {
      skuId: string;
      warehouseId: string;
      bySource: Map<string, ConflictCandidateObservation>;
      extraMovements: Array<{
        movementId: string;
        sourceSystemId: string | null;
        quantityDelta: number;
        occurredAt: string;
      }>;
      autoResolveWithRules: boolean;
    }
  >();

  const ensurePair = (sId: string, wId: string) => {
    const key = `${sId}:${wId}`;
    let entry = pairObservations.get(key);
    if (!entry) {
      entry = {
        skuId: sId,
        warehouseId: wId,
        bySource: new Map(),
        extraMovements: [],
        autoResolveWithRules: true,
      };
      pairObservations.set(key, entry);
    }
    return entry;
  };

  for (const item of snapshotItems) {
    const src = item.snapshot.sourceSystem;
    if (!src || !src.isActive) continue;

    const rule = resolveRule(src.id, item.warehouseId);
    const granularity = rule?.reportGranularity ?? "FULL_SNAPSHOT";

    // A newer full report from the same source replaces this one entirely,
    // so its numbers must not survive just because the new file left this
    // SKU or warehouse out. Movement-delta reports are additive and exempt.
    if (
      granularity === "FULL_SNAPSHOT" &&
      isSuperseded(item.snapshot.id, item.warehouseId)
    ) {
      supersededRowCount++;
      continue;
    }

    const pair = ensurePair(item.skuId, item.warehouseId);
    const snapshotTimezone = rule?.snapshotTimezone ?? "Asia/Kolkata";
    const dateInterpretation = rule?.dateInterpretation ?? "EXACT_TIMESTAMP";
    const effectiveDate = interpretSnapshotTimestamp(
      item.snapshot.snapshotAt,
      item.sourceRef,
      dateInterpretation,
      snapshotTimezone,
    );

    if (granularity === "MOVEMENT_DELTA") {
      const deltaQty = item.availableQty ?? item.onHandQty;
      if (deltaQty !== null) {
        pair.extraMovements.push({
          movementId: `snapitem:${item.id}`,
          sourceSystemId: src.id,
          quantityDelta: deltaQty,
          occurredAt: effectiveDate.toISOString(),
        });
      }
      continue;
    }

    if (rule && !rule.autoResolveConflicts) {
      pair.autoResolveWithRules = false;
    }

    const interpreted = interpretSourceQuantityBuckets(
      {
        onHandQty: item.onHandQty,
        reservedQty: item.reservedQty,
        damagedQty: item.damagedQty,
        blockedQty: item.blockedQty,
        availableQty: item.availableQty,
        inTransitQty: item.inTransitQty,
      },
      {
        quantityFieldMeaning: rule?.quantityFieldMeaning ?? "STANDARD_BUCKETS",
        includesReservedQty: rule?.includesReservedQty ?? true,
        includesBlockedQty: rule?.includesBlockedQty ?? true,
        includesDamagedQty: rule?.includesDamagedQty ?? false,
        includesInTransitQty: rule?.includesInTransitQty ?? false,
      },
    );

    const existingForSource = pair.bySource.get(src.id);
    if (
      !existingForSource ||
      effectiveDate.toISOString() > existingForSource.effectiveSnapshotAt
    ) {
      pair.bySource.set(src.id, {
        snapshotId: item.snapshot.id,
        sourceSystemId: src.id,
        sourceSystemCode: src.code,
        sourceSystemName: src.name,
        sourceSystemType: src.type as SourceSystemType,
        snapshotAt: item.snapshot.snapshotAt.toISOString(),
        effectiveSnapshotAt: effectiveDate.toISOString(),
        snapshotTimezone,
        importJobId: item.snapshot.importJobId,
        ruleId: rule?.id ?? null,
        rulePriority: rule?.priority ?? 100,
        isPrimaryRule: rule?.isPrimary ?? false,
        poolRelationship: rule?.poolRelationship ?? "OVERLAPPING_POOL",
        onHandQty: interpreted.normalizedBuckets.onHandQty,
        reservedQty: interpreted.normalizedBuckets.reservedQty,
        damagedQty: interpreted.normalizedBuckets.damagedQty,
        blockedQty: interpreted.normalizedBuckets.blockedQty,
        availableQty: interpreted.normalizedBuckets.availableQty,
        inTransitQty: interpreted.normalizedBuckets.inTransitQty,
        interpretedAvailableQty: interpreted.interpretedAvailableQty,
        warnings: interpreted.warnings,
      });
    }
  }

  for (const m of movements) {
    const pair = ensurePair(m.skuId, m.warehouseId);
    pair.extraMovements.push({
      movementId: m.id,
      sourceSystemId: m.sourceSystemId,
      quantityDelta: m.quantityDelta,
      occurredAt: m.occurredAt.toISOString(),
    });
  }

  const existingConflictMap = new Map(
    existingConflicts.map((c) => [`${c.skuId}:${c.warehouseId}`, c]),
  );

  let reconciledCount = 0;
  let ruleResolvedCount = 0;
  let openConflictCount = 0;
  let manuallyResolvedCount = 0;
  let unavailableCount = 0;

  const runSummary = await prisma.$transaction(async (tx) => {
    const run = await tx.reconciliationRun.create({
      data: {
        organizationId,
        triggeredByUserId,
        triggerType,
        status: "COMPLETED",
        startedAt: calculatedAt,
      },
    });

    for (const [pairKey, entry] of pairObservations.entries()) {
      const observations = Array.from(entry.bySource.values());
      const prevConflict = existingConflictMap.get(pairKey) ?? null;

      const evalRes = evaluateSourceGroupReconciliation({
        observations,
        autoResolveWithRules: entry.autoResolveWithRules,
        movementAdjustments: entry.extraMovements,
        existingResolution: prevConflict
          ? {
              status: prevConflict.status,
              conflictHash: prevConflict.conflictHash,
              selectedSourceSystemId: prevConflict.selectedSourceSystemId,
              selectedSnapshotId: prevConflict.selectedSnapshotId,
              manualOverrideAvailableQty: prevConflict.manualOverrideAvailableQty,
              resolutionReason: prevConflict.resolutionReason,
            }
          : null,
        calculatedAtIso,
      });

      if (evalRes.status === "RECONCILED") reconciledCount++;
      else if (evalRes.status === "RULE_RESOLVED_CONFLICT") ruleResolvedCount++;
      else if (evalRes.status === "CONFLICT_UNRESOLVED") openConflictCount++;
      else if (evalRes.status === "MANUALLY_RESOLVED") manuallyResolvedCount++;
      else if (evalRes.status === "UNAVAILABLE") unavailableCount++;

      await tx.reconciledInventoryPosition.upsert({
        where: {
          organizationId_skuId_warehouseId: {
            organizationId,
            skuId: entry.skuId,
            warehouseId: entry.warehouseId,
          },
        },
        update: {
          runId: run.id,
          onHandQty: evalRes.onHandQty,
          reservedQty: evalRes.reservedQty,
          damagedQty: evalRes.damagedQty,
          blockedQty: evalRes.blockedQty,
          availableQty: evalRes.availableQty,
          inTransitQty: evalRes.inTransitQty,
          status: evalRes.status,
          authoritativeSourceSystemId: evalRes.authoritativeSourceSystemId,
          authoritativeSnapshotId: evalRes.authoritativeSnapshotId,
          ruleExplanation: evalRes.ruleExplanation,
          provenanceJson: evalRes.provenance as unknown as object,
          reconciledAt: calculatedAt,
        },
        create: {
          organizationId,
          runId: run.id,
          skuId: entry.skuId,
          warehouseId: entry.warehouseId,
          onHandQty: evalRes.onHandQty,
          reservedQty: evalRes.reservedQty,
          damagedQty: evalRes.damagedQty,
          blockedQty: evalRes.blockedQty,
          availableQty: evalRes.availableQty,
          inTransitQty: evalRes.inTransitQty,
          status: evalRes.status,
          authoritativeSourceSystemId: evalRes.authoritativeSourceSystemId,
          authoritativeSnapshotId: evalRes.authoritativeSnapshotId,
          ruleExplanation: evalRes.ruleExplanation,
          provenanceJson: evalRes.provenance as unknown as object,
          reconciledAt: calculatedAt,
        },
      });

      if (evalRes.hasConflict && evalRes.conflictStatus) {
        const keepPreviousManual =
          prevConflict &&
          prevConflict.conflictHash === evalRes.conflictHash &&
          evalRes.conflictStatus === "RESOLVED_MANUALLY";

        await tx.reconciliationConflict.upsert({
          where: {
            organizationId_skuId_warehouseId: {
              organizationId,
              skuId: entry.skuId,
              warehouseId: entry.warehouseId,
            },
          },
          update: {
            runId: run.id,
            status: evalRes.conflictStatus,
            conflictHash: evalRes.conflictHash,
            candidatesJson: observations as unknown as object,
            ...(keepPreviousManual
              ? {}
              : {
                  selectedSourceSystemId:
                    evalRes.conflictStatus === "RESOLVED_BY_RULE"
                      ? evalRes.authoritativeSourceSystemId
                      : null,
                  selectedSnapshotId:
                    evalRes.conflictStatus === "RESOLVED_BY_RULE"
                      ? evalRes.authoritativeSnapshotId
                      : null,
                  manualOverrideAvailableQty: null,
                  resolutionReason:
                    evalRes.conflictStatus === "RESOLVED_BY_RULE"
                      ? evalRes.ruleExplanation
                      : null,
                  resolvedByUserId: null,
                  resolvedAt:
                    evalRes.conflictStatus === "RESOLVED_BY_RULE"
                      ? calculatedAt
                      : null,
                }),
          },
          create: {
            organizationId,
            runId: run.id,
            skuId: entry.skuId,
            warehouseId: entry.warehouseId,
            status: evalRes.conflictStatus,
            conflictHash: evalRes.conflictHash,
            candidatesJson: observations as unknown as object,
            selectedSourceSystemId:
              evalRes.conflictStatus === "RESOLVED_BY_RULE"
                ? evalRes.authoritativeSourceSystemId
                : null,
            selectedSnapshotId:
              evalRes.conflictStatus === "RESOLVED_BY_RULE"
                ? evalRes.authoritativeSnapshotId
                : null,
            resolutionReason:
              evalRes.conflictStatus === "RESOLVED_BY_RULE"
                ? evalRes.ruleExplanation
                : null,
            resolvedAt:
              evalRes.conflictStatus === "RESOLVED_BY_RULE"
                ? calculatedAt
                : null,
          },
        });
      } else if (prevConflict && prevConflict.status === "OPEN") {
        await tx.reconciliationConflict.update({
          where: { organizationId_id: { organizationId, id: prevConflict.id } },
          data: {
            runId: run.id,
            status: "DISMISSED",
            resolutionReason: "Competing sources now agree cleanly.",
            resolvedAt: calculatedAt,
          },
        });
      }
    }

    // Retire positions that no current report covers any more. Only safe on
    // an unscoped run: a run limited to one SKU or warehouse has not looked
    // at the rest, so their absence from this run means nothing.
    let retiredPositionCount = 0;
    if (!skuId && !warehouseId) {
      const existingPositions = await tx.reconciledInventoryPosition.findMany({
        where: { organizationId },
        select: { id: true, skuId: true, warehouseId: true },
      });
      const stale = existingPositions.filter(
        (p) => !pairObservations.has(`${p.skuId}:${p.warehouseId}`),
      );
      if (stale.length > 0) {
        await tx.reconciledInventoryPosition.deleteMany({
          where: { organizationId, id: { in: stale.map((p) => p.id) } },
        });
        retiredPositionCount = stale.length;

        // Derived rows are keyed by the same SKU x warehouse and read directly
        // by the dashboard, stockout, purchase and excess pages. Left behind,
        // they would keep the retired stock in every total.
        const stalePairs = stale.map((p) => ({
          skuId: p.skuId,
          warehouseId: p.warehouseId,
        }));
        await tx.inventoryCalculationResult.deleteMany({
          where: { organizationId, OR: stalePairs },
        });
        await tx.stockoutRiskSnapshot.deleteMany({
          where: { organizationId, OR: stalePairs },
        });

        // An open conflict about stock nobody reports any more is moot.
        for (const p of stale) {
          const c = existingConflictMap.get(`${p.skuId}:${p.warehouseId}`);
          if (c && c.status === "OPEN") {
            await tx.reconciliationConflict.update({
              where: { organizationId_id: { organizationId, id: c.id } },
              data: {
                runId: run.id,
                status: "DISMISSED",
                resolutionReason:
                  "No longer reported in any source's latest stock file.",
                resolvedAt: calculatedAt,
              },
            });
          }
        }
      }
    }

    const totalEvaluated = pairObservations.size;
    const finalizedRun = await tx.reconciliationRun.update({
      where: { organizationId_id: { organizationId, id: run.id } },
      data: {
        totalPositionsEvaluated: totalEvaluated,
        reconciledCount,
        ruleResolvedCount,
        openConflictCount,
        manuallyResolvedCount,
        unavailableCount,
        completedAt: new Date(),
      },
    });

    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: triggeredByUserId,
        action: "RECONCILIATION_RUN_COMPLETED",
        entityType: "ReconciliationRun",
        entityId: run.id,
        metadataJson: {
          triggerType,
          totalPositionsEvaluated: totalEvaluated,
          reconciledCount,
          ruleResolvedCount,
          openConflictCount,
          manuallyResolvedCount,
          unavailableCount,
          // Provenance for the "newest file replaces older files" rule.
          supersededRowCount,
          retiredPositionCount,
        },
      },
    });

    return finalizedRun;
  });

  return runSummary;
}
