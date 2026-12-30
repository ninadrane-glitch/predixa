import type {
  AliasConfidence,
  AliasMappingMethod,
  DateInterpretation,
  PoolRelationship,
  QuantityFieldMeaning,
  ReconciliationConflictStatus,
  ReconciliationStatus,
  ReportGranularity,
} from "./enums.js";
import { reconcileStockBuckets } from "./stock-position.js";
import type {
  ConflictCandidateObservation,
  RecommendationProvenance,
  StockBuckets,
} from "./types.js";

/**
 * Computes conservative normalized token similarity in [0, 1] strictly for generating
 * unconfirmed candidate suggestions. Never used to automatically merge SKUs or warehouses.
 */
export function computeNameSimilarityScore(a: string, b: string): number {
  const tokenize = (input: string): string[] =>
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 2);

  const tokensA = new Set(tokenize(a));
  const tokensB = new Set(tokenize(b));
  if (tokensA.size === 0 || tokensB.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      intersection++;
    }
  }

  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : Number((intersection / union).toFixed(4));
}

export function classifyAliasConfidence(
  method: AliasMappingMethod,
  similarityScore: number | null,
): AliasConfidence {
  if (method === "MANUAL" || method === "EXACT_CODE" || method === "BARCODE_MATCH") {
    return "HIGH";
  }
  if (method === "NAME_CANDIDATE") {
    if (similarityScore !== null && similarityScore >= 0.75) {
      return "MEDIUM";
    }
    return "LOW";
  }
  return "UNCERTAIN";
}

export interface SourceQuantityInterpretationRule {
  quantityFieldMeaning: QuantityFieldMeaning;
  includesReservedQty: boolean;
  includesBlockedQty: boolean;
  includesDamagedQty: boolean;
  includesInTransitQty: boolean;
}

/**
 * Deterministically normalizes raw snapshot stock buckets using the configured SourceOwnershipRule.
 * Keeps `null` distinct from `0` and never counts `inTransitQty` inside `availableQty`.
 */
export function interpretSourceQuantityBuckets(
  rawBuckets: StockBuckets,
  rule: SourceQuantityInterpretationRule,
): {
  normalizedBuckets: StockBuckets;
  interpretedAvailableQty: number | null;
  assumptions: string[];
  warnings: string[];
} {
  const assumptions: string[] = [];
  const warnings: string[] = [];

  let onHandQty = rawBuckets.onHandQty;
  const reservedQty = rawBuckets.reservedQty;
  const damagedQty = rawBuckets.damagedQty;
  const blockedQty = rawBuckets.blockedQty;
  let availableQty = rawBuckets.availableQty;
  const inTransitQty = rawBuckets.inTransitQty;

  if (
    rule.quantityFieldMeaning === "AVAILABLE_ONLY" &&
    availableQty === null &&
    onHandQty !== null
  ) {
    availableQty = onHandQty;
    onHandQty = null;
    assumptions.push(
      "Source rule AVAILABLE_ONLY maps reported primary stock figure directly to availableQty.",
    );
  } else if (
    rule.quantityFieldMeaning === "ON_HAND_ONLY" &&
    onHandQty === null &&
    availableQty !== null
  ) {
    onHandQty = availableQty;
    availableQty = null;
    assumptions.push(
      "Source rule ON_HAND_ONLY maps reported primary stock figure to onHandQty.",
    );
  } else if (
    rule.quantityFieldMeaning === "SELLABLE_PLUS_RESERVED" &&
    availableQty === null &&
    onHandQty !== null
  ) {
    assumptions.push(
      "Source rule SELLABLE_PLUS_RESERVED derives availableQty by deducting reservedQty.",
    );
  }

  // If the primary onHand figure wrongly bundled in-transit or damaged counts without breakdown, surface an explicit warning.
  if (rule.includesInTransitQty && inTransitQty === null) {
    warnings.push(
      "Source rule flags quantity as including in-transit stock without a separate inTransitQty column; destination availableQty cannot separate in-transit units safely.",
    );
  }

  if (
    rule.quantityFieldMeaning === "PHYSICAL_EXACT" &&
    !rule.includesReservedQty &&
    !rule.includesBlockedQty &&
    availableQty === null &&
    onHandQty !== null
  ) {
    availableQty = onHandQty;
    assumptions.push(
      "Source rule PHYSICAL_EXACT treats reported unbundled physical qty as sellable availableQty.",
    );
  }

  const adjustedReserved = rule.includesReservedQty ? reservedQty : 0;
  const adjustedBlocked = rule.includesBlockedQty ? blockedQty : 0;
  const adjustedDamaged = rule.includesDamagedQty ? damagedQty : 0;

  const reconciled = reconcileStockBuckets({
    onHandQty,
    reservedQty: reservedQty === null ? null : adjustedReserved,
    damagedQty: damagedQty === null ? null : adjustedDamaged,
    blockedQty: blockedQty === null ? null : adjustedBlocked,
    availableQty,
    inTransitQty,
  });

  if (rule.includesInTransitQty && inTransitQty !== null && reconciled.availableQty !== null) {
    assumptions.push(
      "Destination availableQty strictly excludes inTransitQty.",
    );
  }

  return {
    normalizedBuckets: {
      onHandQty: reconciled.onHandQty,
      reservedQty,
      damagedQty,
      blockedQty,
      availableQty: reconciled.availableQty,
      inTransitQty: reconciled.inTransitQty,
    },
    interpretedAvailableQty: reconciled.availableQty,
    assumptions: [...assumptions, ...reconciled.assumptions],
    warnings: [...warnings, ...reconciled.warnings],
  };
}

function getTimezoneOffsetMs(dateUtc: Date, timeZone: string): number {
  const baseSecMs = Math.floor(dateUtc.getTime() / 1000) * 1000;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(baseSecMs));

  const map = new Map(parts.map((p) => [p.type, Number(p.value)]));
  const hour = (map.get("hour") ?? 0) === 24 ? 0 : (map.get("hour") ?? 0);
  const asUtc = Date.UTC(
    map.get("year") ?? 1970,
    (map.get("month") ?? 1) - 1,
    map.get("day") ?? 1,
    hour,
    map.get("minute") ?? 0,
    map.get("second") ?? 0,
  );
  return asUtc - baseSecMs;
}

/**
 * Converts a date-only or snapshot timestamp using the rule's timezone and boundary policy.
 */
export function interpretSnapshotTimestamp(
  snapshotAt: Date,
  rawTimestampText?: string | null,
  dateInterpretation: DateInterpretation = "EXACT_TIMESTAMP",
  snapshotTimezone = "Asia/Kolkata",
): Date {
  if (dateInterpretation === "EXACT_TIMESTAMP") {
    return snapshotAt;
  }

  const trimmed = (rawTimestampText ?? "").trim();
  const hasExplicitTime = /[T ]\d{1,2}:\d{2}/.test(trimmed);
  if (hasExplicitTime) {
    return snapshotAt;
  }

  const year = snapshotAt.getUTCFullYear();
  const month = snapshotAt.getUTCMonth();
  const day = snapshotAt.getUTCDate();

  const targetLocalUtcGuess =
    dateInterpretation === "END_OF_DAY"
      ? new Date(Date.UTC(year, month, day, 23, 59, 59, 999))
      : new Date(Date.UTC(year, month, day, 0, 0, 0, 0));

  try {
    const offsetMs = getTimezoneOffsetMs(targetLocalUtcGuess, snapshotTimezone);
    return new Date(targetLocalUtcGuess.getTime() - offsetMs);
  } catch {
    return targetLocalUtcGuess;
  }
}

export interface EvaluatedGroupInput {
  observations: ConflictCandidateObservation[];
  autoResolveWithRules: boolean;
  movementAdjustments?: Array<{
    movementId: string;
    sourceSystemId: string | null;
    quantityDelta: number;
    occurredAt: string;
  }>;
  existingResolution?: {
    status: ReconciliationConflictStatus;
    conflictHash: string;
    selectedSourceSystemId: string | null;
    selectedSnapshotId: string | null;
    manualOverrideAvailableQty: number | null;
    resolutionReason: string | null;
  } | null;
  calculatedAtIso: string;
}

export interface EvaluatedGroupResult {
  status: ReconciliationStatus;
  onHandQty: number | null;
  reservedQty: number | null;
  damagedQty: number | null;
  blockedQty: number | null;
  availableQty: number | null;
  inTransitQty: number | null;
  authoritativeSourceSystemId: string | null;
  authoritativeSnapshotId: string | null;
  ruleExplanation: string;
  provenance: RecommendationProvenance;
  hasConflict: boolean;
  conflictStatus: ReconciliationConflictStatus | null;
  conflictHash: string;
}

/**
 * Computes the deterministic authoritative stock position for a single (skuId, warehouseId) pair.
 * Never sums overlapping pools and never guesses a max quantity when sources disagree without a rule.
 */
export function evaluateSourceGroupReconciliation(
  input: EvaluatedGroupInput,
): EvaluatedGroupResult {
  const {
    observations,
    autoResolveWithRules,
    movementAdjustments = [],
    existingResolution,
    calculatedAtIso,
  } = input;

  if (observations.length === 0) {
    return {
      status: "UNAVAILABLE",
      onHandQty: null,
      reservedQty: null,
      damagedQty: null,
      blockedQty: null,
      availableQty: null,
      inTransitQty: null,
      authoritativeSourceSystemId: null,
      authoritativeSnapshotId: null,
      ruleExplanation:
        movementAdjustments.length > 0
          ? "Movement delta rows exist without any baseline full snapshot; initial stock cannot be inferred."
          : "No active inventory snapshot recorded for this SKU and warehouse.",
      provenance: {
        inputs: { observationCount: 0, movementCount: movementAdjustments.length },
        formulaOrRule: "NO_BASELINE_SNAPSHOT",
        assumptions: [
          "Movements alone are never treated as full physical stock without a baseline FULL_SNAPSHOT.",
        ],
        sourceRecords: {
          snapshots: [],
          movements: movementAdjustments.map((m) => m.movementId),
        },
        calculatedAt: calculatedAtIso,
      },
      hasConflict: false,
      conflictStatus: null,
      conflictHash: "empty",
    };
  }

  // Sort observations deterministically: primary rule first, then ascending numeric priority rank, then latest effective timestamp.
  const sorted = [...observations].sort((a, b) => {
    if (a.isPrimaryRule !== b.isPrimaryRule) {
      return a.isPrimaryRule ? -1 : 1;
    }
    if (a.rulePriority !== b.rulePriority) {
      return a.rulePriority - b.rulePriority;
    }
    return b.effectiveSnapshotAt.localeCompare(a.effectiveSnapshotAt);
  });

  const conflictHash = sorted
    .map(
      (c) =>
        `${c.sourceSystemId}:${c.snapshotId}:${c.effectiveSnapshotAt}:${String(c.interpretedAvailableQty ?? "null")}`,
    )
    .join("|");

  // Compute movement delta applied AFTER the selected baseline snapshot when movement adjustments exist.
  const applyDeltasAfter = (baseline: ConflictCandidateObservation): { delta: number; usedIds: string[] } => {
    const applied = movementAdjustments.filter(
      (m) => m.occurredAt > baseline.effectiveSnapshotAt,
    );
    return {
      delta: applied.reduce((sum, m) => sum + m.quantityDelta, 0),
      usedIds: applied.map((m) => m.movementId),
    };
  };

  if (sorted.length === 1) {
    const only = sorted[0]!;
    const { delta, usedIds } = applyDeltasAfter(only);
    const baseAvail = only.interpretedAvailableQty;
    const adjustedAvail = baseAvail === null ? null : Math.max(0, baseAvail + delta);
    const adjustedOnHand =
      only.onHandQty === null ? null : Math.max(0, only.onHandQty + delta);

    const status: ReconciliationStatus =
      adjustedAvail === null && adjustedOnHand === null ? "UNAVAILABLE" : "RECONCILED";

    return {
      status,
      onHandQty: adjustedOnHand,
      reservedQty: only.reservedQty,
      damagedQty: only.damagedQty,
      blockedQty: only.blockedQty,
      availableQty: adjustedAvail,
      inTransitQty: only.inTransitQty,
      authoritativeSourceSystemId: only.sourceSystemId,
      authoritativeSnapshotId: only.snapshotId,
      ruleExplanation:
        usedIds.length > 0
          ? `Single active source "${only.sourceSystemName}" at ${only.effectiveSnapshotAt} adjusted by ${String(delta)} units across ${String(usedIds.length)} subsequent movement(s).`
          : `Single active source "${only.sourceSystemName}" (snapshot ${only.effectiveSnapshotAt}) — no conflicting sources present.`,
      provenance: {
        inputs: {
          candidateCount: 1,
          sourceCode: only.sourceSystemCode,
          baselineAvailableQty: baseAvail,
          movementDelta: delta,
        },
        formulaOrRule:
          usedIds.length > 0
            ? "SINGLE_SOURCE_PLUS_SUBSEQUENT_MOVEMENTS"
            : "SINGLE_ACTIVE_SOURCE",
        assumptions: [
          "inTransitQty is excluded from availableQty.",
          ...only.warnings,
        ],
        sourceRecords: {
          snapshots: [only.snapshotId],
          movements: usedIds,
        },
        calculatedAt: calculatedAtIso,
      },
      hasConflict: false,
      conflictStatus: null,
      conflictHash,
    };
  }

  // Multiple active sources for the same (skuId, warehouseId).
  // Check if all distinct interpreted available quantities match cleanly.
  const distinctQtyValues = new Set(
    sorted.map((s) => s.interpretedAvailableQty),
  );
  const allSeparatePools = sorted.every(
    (s) => s.poolRelationship === ("SEPARATE_POOL" as PoolRelationship),
  );

  // Explicit SEPARATE_POOL configuration: only sum if EVERY candidate is explicitly marked SEPARATE_POOL with non-null availableQty.
  if (allSeparatePools && sorted.every((s) => s.interpretedAvailableQty !== null)) {
    const sumField = (fn: (s: ConflictCandidateObservation) => number | null): number | null => {
      const vals = sorted.map(fn).filter((v): v is number => v !== null);
      return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) : null;
    };
    const lead = sorted[0]!;
    return {
      status: "RECONCILED",
      onHandQty: sumField((s) => s.onHandQty),
      reservedQty: sumField((s) => s.reservedQty),
      damagedQty: sumField((s) => s.damagedQty),
      blockedQty: sumField((s) => s.blockedQty),
      availableQty: sumField((s) => s.interpretedAvailableQty),
      inTransitQty: sumField((s) => s.inTransitQty),
      authoritativeSourceSystemId: lead.sourceSystemId,
      authoritativeSnapshotId: lead.snapshotId,
      ruleExplanation: `Combined ${String(sorted.length)} distinct stock pools explicitly configured as SEPARATE_POOL.`,
      provenance: {
        inputs: {
          sources: sorted.map((s) => ({
            source: s.sourceSystemCode,
            availableQty: s.interpretedAvailableQty,
          })),
        },
        formulaOrRule: "EXPLICIT_SEPARATE_POOL_SUM",
        assumptions: [
          "All contributing sources are explicitly tagged SEPARATE_POOL in Source Ownership rules.",
        ],
        sourceRecords: { snapshots: sorted.map((s) => s.snapshotId) },
        calculatedAt: calculatedAtIso,
      },
      hasConflict: false,
      conflictStatus: null,
      conflictHash,
    };
  }

  // Respect existing valid manual resolution if candidate hash still matches
  if (
    existingResolution &&
    existingResolution.conflictHash === conflictHash &&
    existingResolution.status === "RESOLVED_MANUALLY"
  ) {
    const chosen = sorted.find(
      (c) =>
        (existingResolution.selectedSnapshotId &&
          c.snapshotId === existingResolution.selectedSnapshotId) ||
        (existingResolution.selectedSourceSystemId &&
          c.sourceSystemId === existingResolution.selectedSourceSystemId),
    );
    const availableQty =
      existingResolution.manualOverrideAvailableQty !== null
        ? existingResolution.manualOverrideAvailableQty
        : (chosen?.interpretedAvailableQty ?? null);

    return {
      status: "MANUALLY_RESOLVED",
      onHandQty: chosen?.onHandQty ?? null,
      reservedQty: chosen?.reservedQty ?? null,
      damagedQty: chosen?.damagedQty ?? null,
      blockedQty: chosen?.blockedQty ?? null,
      availableQty,
      inTransitQty: chosen?.inTransitQty ?? null,
      authoritativeSourceSystemId:
        chosen?.sourceSystemId ?? existingResolution.selectedSourceSystemId,
      authoritativeSnapshotId:
        chosen?.snapshotId ?? existingResolution.selectedSnapshotId,
      ruleExplanation: `Manually resolved conflict${chosen ? ` selecting "${chosen.sourceSystemName}"` : " via explicit quantity override"}: ${existingResolution.resolutionReason ?? "Verified by operator"}.`,
      provenance: {
        inputs: {
          competingSources: sorted.map((c) => ({
            source: c.sourceSystemCode,
            availableQty: c.interpretedAvailableQty,
            snapshotAt: c.effectiveSnapshotAt,
          })),
          manualOverrideAvailableQty: existingResolution.manualOverrideAvailableQty,
          resolutionReason: existingResolution.resolutionReason,
        },
        formulaOrRule: "MANUAL_CONFLICT_RESOLUTION",
        assumptions: [
          "Operator manually resolved source disagreement; overlapping quantities were not summed.",
        ],
        sourceRecords: { snapshots: sorted.map((c) => c.snapshotId) },
        calculatedAt: calculatedAtIso,
      },
      hasConflict: distinctQtyValues.size > 1,
      conflictStatus: "RESOLVED_MANUALLY",
      conflictHash,
    };
  }

  // If all overlapping sources agree completely
  if (distinctQtyValues.size === 1) {
    const primary = sorted[0]!;
    return {
      status: "RECONCILED",
      onHandQty: primary.onHandQty,
      reservedQty: primary.reservedQty,
      damagedQty: primary.damagedQty,
      blockedQty: primary.blockedQty,
      availableQty: primary.interpretedAvailableQty,
      inTransitQty: primary.inTransitQty,
      authoritativeSourceSystemId: primary.sourceSystemId,
      authoritativeSnapshotId: primary.snapshotId,
      ruleExplanation: `${String(sorted.length)} sources agree on availableQty = ${String(primary.interpretedAvailableQty ?? "null")} (${primary.sourceSystemName} selected as highest-priority reference without summing overlapping pools).`,
      provenance: {
        inputs: {
          agreedAvailableQty: primary.interpretedAvailableQty,
          sources: sorted.map((s) => s.sourceSystemCode),
        },
        formulaOrRule: "OVERLAPPING_SOURCES_AGREE_NO_DOUBLE_COUNT",
        assumptions: [
          "Overlapping stock pools representing the same physical warehouse are deduplicated, never added.",
        ],
        sourceRecords: { snapshots: sorted.map((s) => s.snapshotId) },
        calculatedAt: calculatedAtIso,
      },
      hasConflict: false,
      conflictStatus: null,
      conflictHash,
    };
  }

  // Sources disagree! Check if a strict SourceOwnershipRule breaks the tie clearly.
  const first = sorted[0]!;
  const second = sorted[1]!;
  const hasStrictRuleWinner =
    autoResolveWithRules &&
    ((first.isPrimaryRule && !second.isPrimaryRule) ||
      first.rulePriority < second.rulePriority);

  if (hasStrictRuleWinner) {
    const { delta, usedIds } = applyDeltasAfter(first);
    const availableQty =
      first.interpretedAvailableQty === null
        ? null
        : Math.max(0, first.interpretedAvailableQty + delta);

    return {
      status: "RULE_RESOLVED_CONFLICT",
      onHandQty:
        first.onHandQty === null ? null : Math.max(0, first.onHandQty + delta),
      reservedQty: first.reservedQty,
      damagedQty: first.damagedQty,
      blockedQty: first.blockedQty,
      availableQty,
      inTransitQty: first.inTransitQty,
      authoritativeSourceSystemId: first.sourceSystemId,
      authoritativeSnapshotId: first.snapshotId,
      ruleExplanation: `Rule selected "${first.sourceSystemName}" (priority ${String(first.rulePriority)}${first.isPrimaryRule ? ", primary" : ""}) over ${sorted
        .slice(1)
        .map((c) => `${c.sourceSystemName}=${String(c.interpretedAvailableQty ?? "null")}`)
        .join(", ")}. Overlapping pools were not summed.`,
      provenance: {
        inputs: {
          winningSource: first.sourceSystemCode,
          winningRulePriority: first.rulePriority,
          winningIsPrimary: first.isPrimaryRule,
          competingValues: sorted.map((c) => ({
            source: c.sourceSystemCode,
            availableQty: c.interpretedAvailableQty,
            priority: c.rulePriority,
            snapshotAt: c.effectiveSnapshotAt,
          })),
        },
        formulaOrRule: "SOURCE_OWNERSHIP_PRECEDENCE_RULE",
        assumptions: [
          "Authoritative source selected strictly by configured Source Ownership precedence; competing values logged on conflict record.",
        ],
        sourceRecords: {
          snapshots: sorted.map((s) => s.snapshotId),
          movements: usedIds,
        },
        calculatedAt: calculatedAtIso,
      },
      hasConflict: true,
      conflictStatus: "RESOLVED_BY_RULE",
      conflictHash,
    };
  }

  // Tie or manual-review policy: refuse to guess or pick maximum!
  return {
    status: "CONFLICT_UNRESOLVED",
    onHandQty: null,
    reservedQty: null,
    damagedQty: null,
    blockedQty: null,
    availableQty: null,
    inTransitQty: null,
    authoritativeSourceSystemId: null,
    authoritativeSnapshotId: null,
    ruleExplanation: `Unresolved conflict between ${sorted
      .map(
        (c) =>
          `${c.sourceSystemName} (${String(c.interpretedAvailableQty ?? "null")} @ ${c.effectiveSnapshotAt})`,
      )
      .join(" vs ")}. No clear Source Ownership precedence rule broke the tie; manual resolution is required.`,
    provenance: {
      inputs: {
        competingValues: sorted.map((c) => ({
          source: c.sourceSystemCode,
          availableQty: c.interpretedAvailableQty,
          priority: c.rulePriority,
          snapshotAt: c.effectiveSnapshotAt,
        })),
      },
      formulaOrRule: "CONFLICT_HELD_FOR_MANUAL_RESOLUTION",
      assumptions: [
        "When overlapping sources disagree without a strict ownership winner, quantities are neither summed nor maxed.",
      ],
      sourceRecords: { snapshots: sorted.map((s) => s.snapshotId) },
      calculatedAt: calculatedAtIso,
    },
    hasConflict: true,
    conflictStatus: "OPEN",
    conflictHash,
  };
}

export type { ReportGranularity };
