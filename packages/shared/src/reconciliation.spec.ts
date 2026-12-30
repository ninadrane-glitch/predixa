import { describe, expect, it } from "vitest";
import {
  classifyAliasConfidence,
  computeNameSimilarityScore,
  evaluateSourceGroupReconciliation,
  interpretSnapshotTimestamp,
  interpretSourceQuantityBuckets,
} from "./reconciliation.js";
import type { ConflictCandidateObservation } from "./types.js";

function makeObs(
  overrides: Partial<ConflictCandidateObservation>,
): ConflictCandidateObservation {
  return {
    snapshotId: "snap-1",
    sourceSystemId: "src-1",
    sourceSystemCode: "UNICOMMERCE",
    sourceSystemName: "Unicommerce WMS",
    sourceSystemType: "UNICOMMERCE",
    snapshotAt: "2026-12-17T08:00:00.000Z",
    effectiveSnapshotAt: "2026-12-17T08:00:00.000Z",
    snapshotTimezone: "Asia/Kolkata",
    importJobId: "job-1",
    ruleId: null,
    rulePriority: 100,
    isPrimaryRule: false,
    poolRelationship: "OVERLAPPING_POOL",
    onHandQty: 100,
    reservedQty: 10,
    damagedQty: 0,
    blockedQty: 0,
    availableQty: 90,
    inTransitQty: 15,
    interpretedAvailableQty: 90,
    warnings: [],
    ...overrides,
  };
}

describe("SKU / warehouse alias confidence helpers", () => {
  it("never classifies NAME_CANDIDATE as HIGH auto-merge confidence", () => {
    const score = computeNameSimilarityScore(
      "Vitamin C Serum 30ml",
      "Vitamin C Serum 30ml Bottle",
    );
    expect(score).toBeGreaterThan(0.7);
    expect(classifyAliasConfidence("NAME_CANDIDATE", score)).toBe("MEDIUM");
    expect(classifyAliasConfidence("NAME_CANDIDATE", 0.4)).toBe("LOW");
    expect(classifyAliasConfidence("MANUAL", null)).toBe("HIGH");
  });
});

describe("interpretSourceQuantityBuckets & timestamp boundaries", () => {
  it("respects includesReservedQty=false without double-subtracting reserved stock or summing inTransitQty", () => {
    const res = interpretSourceQuantityBuckets(
      {
        onHandQty: 100,
        reservedQty: 20,
        damagedQty: null,
        blockedQty: null,
        availableQty: null,
        inTransitQty: 40,
      },
      {
        quantityFieldMeaning: "STANDARD_BUCKETS",
        includesReservedQty: false,
        includesBlockedQty: false,
        includesDamagedQty: false,
        includesInTransitQty: false,
      },
    );

    expect(res.interpretedAvailableQty).toBe(100);
    expect(res.normalizedBuckets.reservedQty).toBe(20);
    expect(res.normalizedBuckets.inTransitQty).toBe(40);
  });

  it("interprets date-only snapshot strings as Asia/Kolkata END_OF_DAY in UTC", () => {
    const dateOnly = new Date("2026-12-17T00:00:00.000Z");
    const utc = interpretSnapshotTimestamp(
      dateOnly,
      "2026-12-17",
      "END_OF_DAY",
      "Asia/Kolkata",
    );
    // 23:59:59.999 IST == 18:29:59.999 UTC
    expect(utc.toISOString()).toBe("2026-12-17T18:29:59.999Z");
  });
});

describe("evaluateSourceGroupReconciliation", () => {
  it("deduplicates matching overlapping sources without summing quantities", () => {
    const uni = makeObs({
      snapshotId: "snap-u",
      sourceSystemId: "src-u",
      sourceSystemCode: "UNICOMMERCE",
      sourceSystemName: "Unicommerce WMS",
      interpretedAvailableQty: 90,
      rulePriority: 10,
    });
    const amz = makeObs({
      snapshotId: "snap-a",
      sourceSystemId: "src-a",
      sourceSystemCode: "AMAZON_IN",
      sourceSystemName: "Amazon India",
      interpretedAvailableQty: 90,
      rulePriority: 50,
    });

    const result = evaluateSourceGroupReconciliation({
      observations: [uni, amz],
      autoResolveWithRules: true,
      calculatedAtIso: "2026-12-17T10:00:00.000Z",
    });

    expect(result.status).toBe("RECONCILED");
    expect(result.availableQty).toBe(90);
    expect(result.hasConflict).toBe(false);
  });

  it("holds conflicting sources as CONFLICT_UNRESOLVED when no rule breaks the tie", () => {
    const uni = makeObs({
      snapshotId: "snap-u",
      sourceSystemId: "src-u",
      sourceSystemCode: "UNICOMMERCE",
      sourceSystemName: "Unicommerce WMS",
      interpretedAvailableQty: 100,
      rulePriority: 100,
    });
    const shop = makeObs({
      snapshotId: "snap-s",
      sourceSystemId: "src-s",
      sourceSystemCode: "SHOPIFY",
      sourceSystemName: "Shopify",
      interpretedAvailableQty: 85,
      rulePriority: 100,
    });

    const result = evaluateSourceGroupReconciliation({
      observations: [uni, shop],
      autoResolveWithRules: true,
      calculatedAtIso: "2026-12-17T10:00:00.000Z",
    });

    expect(result.status).toBe("CONFLICT_UNRESOLVED");
    expect(result.availableQty).toBeNull();
    expect(result.hasConflict).toBe(true);
    expect(result.conflictStatus).toBe("OPEN");
  });

  it("resolves conflicting snapshots with strict precedence rule and preserves conflict provenance", () => {
    const uni = makeObs({
      snapshotId: "snap-u",
      sourceSystemId: "src-u",
      sourceSystemCode: "UNICOMMERCE",
      sourceSystemName: "Unicommerce WMS",
      interpretedAvailableQty: 100,
      rulePriority: 10,
      isPrimaryRule: true,
    });
    const shop = makeObs({
      snapshotId: "snap-s",
      sourceSystemId: "src-s",
      sourceSystemCode: "SHOPIFY",
      sourceSystemName: "Shopify",
      interpretedAvailableQty: 140,
      rulePriority: 50,
      isPrimaryRule: false,
    });

    const result = evaluateSourceGroupReconciliation({
      observations: [shop, uni],
      autoResolveWithRules: true,
      calculatedAtIso: "2026-12-17T10:00:00.000Z",
    });

    // Selects lower quantity (100) from authoritative Unicommerce, never blindly picks max (140) or sum (240)
    expect(result.status).toBe("RULE_RESOLVED_CONFLICT");
    expect(result.availableQty).toBe(100);
    expect(result.authoritativeSourceSystemId).toBe("src-u");
    expect(result.conflictStatus).toBe("RESOLVED_BY_RULE");
    expect(result.provenance.formulaOrRule).toBe(
      "SOURCE_OWNERSHIP_PRECEDENCE_RULE",
    );
  });

  it("returns UNAVAILABLE when movement deltas exist without a baseline FULL_SNAPSHOT", () => {
    const result = evaluateSourceGroupReconciliation({
      observations: [],
      autoResolveWithRules: true,
      movementAdjustments: [
        {
          movementId: "mov-1",
          sourceSystemId: "src-u",
          quantityDelta: -5,
          occurredAt: "2026-12-17T09:00:00.000Z",
        },
      ],
      calculatedAtIso: "2026-12-17T10:00:00.000Z",
    });

    expect(result.status).toBe("UNAVAILABLE");
    expect(result.availableQty).toBeNull();
  });
});
