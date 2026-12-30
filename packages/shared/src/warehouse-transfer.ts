import { CALCULATION_ENGINE_VERSION } from "./constants.js";
import type {
  ConfidenceStatus,
  PriorityBand,
  StockoutRiskLabel,
  TransferFeasibilityStatus,
} from "./enums.js";
import type { CalculationWarning } from "./inventory-calculations.js";
import type {
  RecommendationProvenance,
  SupplierReplenishmentComparison,
} from "./types.js";

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function addDays(baseIso: string, days: number): string {
  const d = new Date(`${baseIso.slice(0, 10)}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface WarehouseSkuPositionInput {
  skuId: string;
  skuCode: string;
  skuName: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  availableQty: number | null;
  eligibleInboundQty: number;
  forecastDailyDemand: number | null;
  stockCoverDays: number | null;
  safetyStockQty: number | null;
  targetStockQty: number | null;
  riskLabel: StockoutRiskLabel | null;
  timePhasedStockoutDate: string | null;
  daysUntilStockout: number | null;
  committedOutboundTransferQty: number;
  isTransferOutAllowed: boolean;
  minTransferReserveUnits: number;
  transferPackSize: number | null;
  minTransferQty: number | null;
  unitCost: number | null;
  snapshotIds: string[];
  poIds: string[];
}

export interface TransferLaneInput {
  id: string;
  transitDays: number | null;
  transferCostPerUnit: number | null;
  fixedTransferCost: number | null;
  packSize: number | null;
  minTransferQty: number | null;
}

export interface SupplierReplenishmentInput {
  supplierId: string;
  supplierName: string;
  leadTimeDays: number | null;
  unitCost: number | null;
  moqUnits: number | null;
}

export interface SourceSurplusEvaluation {
  surplusQty: number;
  isEligible: boolean;
  warnings: CalculationWarning[];
}

/**
 * Source warehouse:
 * transferableSurplus = floor(max(0, sourceAvailable - sourceSafetyStock - committedStock - minReserve))
 * Source available stock can never drop below sourceSafetyStock.
 */
export function calculateTransferableSurplus(
  source: WarehouseSkuPositionInput,
): SourceSurplusEvaluation {
  const warnings: CalculationWarning[] = [];

  if (!source.isTransferOutAllowed) {
    warnings.push({
      code: "SOURCE_TRANSFER_OUT_DISABLED",
      message: `Transfer-out disabled by configuration at ${source.warehouseCode}.`,
    });
    return { surplusQty: 0, isEligible: false, warnings };
  }

  if (source.availableQty === null || source.availableQty <= 0) {
    return { surplusQty: 0, isEligible: false, warnings };
  }

  if (source.safetyStockQty === null) {
    warnings.push({
      code: "SOURCE_SAFETY_STOCK_UNAVAILABLE",
      message: `Cannot release surplus from ${source.warehouseCode} because source safety stock cannot be verified without demand history.`,
    });
    return { surplusQty: 0, isEligible: false, warnings };
  }

  const rawSurplus =
    source.availableQty -
    source.safetyStockQty -
    Math.max(0, source.committedOutboundTransferQty) -
    Math.max(0, source.minTransferReserveUnits);

  const surplusQty = Math.floor(Math.max(0, rawSurplus));
  return {
    surplusQty,
    isEligible: surplusQty > 0,
    warnings,
  };
}

export interface DestinationRequirementEvaluation {
  requirementQty: number | null;
  projectedStockAfterSupply: number | null;
  warnings: CalculationWarning[];
}

/**
 * Destination warehouse:
 * destinationRequirement = ceil(max(0, destinationTargetStock - (destinationAvailable + destinationEligibleInbound)))
 */
export function calculateDestinationRequirement(
  destination: WarehouseSkuPositionInput,
): DestinationRequirementEvaluation {
  const warnings: CalculationWarning[] = [];

  if (destination.availableQty === null) {
    warnings.push({
      code: "DESTINATION_STOCK_UNAVAILABLE",
      message: `Destination available stock missing at ${destination.warehouseCode}.`,
    });
    return {
      requirementQty: null,
      projectedStockAfterSupply: null,
      warnings,
    };
  }

  if (destination.targetStockQty === null) {
    warnings.push({
      code: "DESTINATION_TARGET_UNAVAILABLE",
      message: `Destination target stock missing at ${destination.warehouseCode}; verify demand forecast and lead-time data.`,
    });
    return {
      requirementQty: null,
      projectedStockAfterSupply: round4(
        destination.availableQty + destination.eligibleInboundQty,
      ),
      warnings,
    };
  }

  const projectedAfterSupply =
    destination.availableQty + Math.max(0, destination.eligibleInboundQty);
  const rawShortage = Math.max(0, destination.targetStockQty - projectedAfterSupply);
  const requirementQty = Math.ceil(rawShortage);

  return {
    requirementQty,
    projectedStockAfterSupply: round4(projectedAfterSupply),
    warnings,
  };
}

export interface EvaluatedTransferProposal {
  skuId: string;
  skuCode: string;
  skuName: string;
  sourceWarehouseId: string;
  sourceWarehouseCode: string;
  sourceWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseCode: string;
  destinationWarehouseName: string;
  recommendedQty: number;
  maxSafeTransferQty: number;
  sourceAvailableBefore: number;
  sourceAvailableAfter: number;
  sourceSafetyStockBefore: number;
  sourceSafetyStockAfter: number;
  sourceCoverBeforeDays: number | null;
  sourceCoverAfterDays: number | null;
  destinationShortageQty: number;
  destinationAvailableQty: number;
  destinationEligibleInboundQty: number;
  destinationTargetStockQty: number;
  destinationStockoutDate: string | null;
  destinationDaysUntilStockout: number | null;
  transitDays: number | null;
  expectedArrivalDate: string | null;
  feasibilityStatus: TransferFeasibilityStatus;
  isFeasibleForImmediateShortage: boolean;
  feasibilityExplanation: string;
  transferCostPerUnit: number | null;
  fixedTransferCost: number | null;
  estimatedTransferCost: number | null;
  supplierComparison: SupplierReplenishmentComparison | null;
  priorityScore: number;
  priorityBand: PriorityBand;
  confidenceStatus: ConfidenceStatus;
  summary: string;
  warnings: CalculationWarning[];
  provenance: RecommendationProvenance;
}

/**
 * Evaluates a candidate directional transfer pair between a source warehouse and destination warehouse,
 * checking safety-stock protection, pack/min constraints, transit feasibility vs destination stockout date,
 * and comparison with supplier replenishment when data exists.
 */
export function evaluateTransferProposal(params: {
  source: WarehouseSkuPositionInput;
  destination: WarehouseSkuPositionInput;
  lane: TransferLaneInput | null;
  supplierReplenishment: SupplierReplenishmentInput | null;
  asOfDate: string;
}): EvaluatedTransferProposal | null {
  const { source, destination, lane, supplierReplenishment, asOfDate } = params;
  if (source.warehouseId === destination.warehouseId) return null;
  if (source.skuId !== destination.skuId) return null;

  const surplus = calculateTransferableSurplus(source);
  const destNeed = calculateDestinationRequirement(destination);

  if (
    !surplus.isEligible ||
    surplus.surplusQty <= 0 ||
    destNeed.requirementQty === null ||
    destNeed.requirementQty <= 0 ||
    source.availableQty === null ||
    source.safetyStockQty === null ||
    destination.availableQty === null ||
    destination.targetStockQty === null
  ) {
    return null;
  }

  const initialQty = Math.min(surplus.surplusQty, destNeed.requirementQty);
  const effectivePackSize = lane?.packSize ?? source.transferPackSize ?? null;
  const effectiveMinQty = lane?.minTransferQty ?? source.minTransferQty ?? null;

  const warnings: CalculationWarning[] = [
    ...surplus.warnings,
    ...destNeed.warnings,
  ];
  const assumptions: string[] = [
    `Calculation engine ${CALCULATION_ENGINE_VERSION}; advisory tracking only (no automatic physical execution).`,
    "Source safety stock plus committed outbound transfers and configured minimum reserve remain untouched.",
  ];

  // Round DOWN by packSize so constrained quantity strictly respects source safety-stock surplus cap.
  let finalQty = initialQty;
  if (effectivePackSize && effectivePackSize > 1) {
    finalQty = Math.floor(initialQty / effectivePackSize) * effectivePackSize;
    assumptions.push(
      `Rounded down to whole multiples of pack size (${String(effectivePackSize)}) without breaching source safety stock.`,
    );
  }

  if (effectiveMinQty && finalQty < effectiveMinQty) {
    return null;
  }
  if (finalQty <= 0) return null;

  // Hard mathematical invariant check: source post-transfer available >= source safety stock
  const sourceAvailAfter =
    source.availableQty -
    Math.max(0, source.committedOutboundTransferQty) -
    finalQty;
  if (sourceAvailAfter < source.safetyStockQty) {
    // Clamp strictly so invariant is physically unbreakable
    const maxAllowed = Math.floor(
      Math.max(
        0,
        source.availableQty -
          source.safetyStockQty -
          Math.max(0, source.committedOutboundTransferQty),
      ),
    );
    finalQty = Math.min(finalQty, maxAllowed);
    if (finalQty <= 0) return null;
  }

  const verifiedAvailAfter = source.availableQty - finalQty;
  const sourceCoverAfterDays =
    source.forecastDailyDemand !== null && source.forecastDailyDemand > 0
      ? round4(verifiedAvailAfter / source.forecastDailyDemand)
      : source.stockCoverDays;

  const asOfDay = asOfDate.slice(0, 10);
  const transitDays = lane?.transitDays ?? null;
  const expectedArrivalDate =
    transitDays !== null ? addDays(asOfDay, transitDays) : null;

  let feasibilityStatus: TransferFeasibilityStatus;
  let isFeasibleForImmediateShortage: boolean;
  let feasibilityExplanation: string;

  if (transitDays === null || expectedArrivalDate === null) {
    feasibilityStatus = "TRANSIT_TIME_UNKNOWN";
    isFeasibleForImmediateShortage = destination.timePhasedStockoutDate === null;
    feasibilityExplanation =
      destination.timePhasedStockoutDate !== null
        ? `Transit time between ${source.warehouseCode} and ${destination.warehouseCode} is unconfigured; cannot verify arrival before projected stockout on ${destination.timePhasedStockoutDate}.`
        : `No configured transfer lane transit days between ${source.warehouseCode} and ${destination.warehouseCode}; transit time is not fabricated.`;
    warnings.push({
      code: "MISSING_LANE_TRANSIT_TIME",
      message: feasibilityExplanation,
    });
  } else if (
    destination.timePhasedStockoutDate !== null &&
    expectedArrivalDate > destination.timePhasedStockoutDate
  ) {
    feasibilityStatus = "LATE_FOR_SHORTAGE";
    isFeasibleForImmediateShortage = false;
    feasibilityExplanation = `INFEASIBLE FOR IMMEDIATE SHORTAGE: Expected transfer arrival on ${expectedArrivalDate} (${String(transitDays)}d transit) occurs AFTER projected destination stockout on ${destination.timePhasedStockoutDate}.`;
    warnings.push({
      code: "TRANSFER_ARRIVES_AFTER_STOCKOUT",
      message: feasibilityExplanation,
    });
  } else {
    feasibilityStatus = "FEASIBLE_TIMELY";
    isFeasibleForImmediateShortage = true;
    feasibilityExplanation =
      destination.timePhasedStockoutDate !== null
        ? `FEASIBLE: Expected arrival on ${expectedArrivalDate} (${String(transitDays)}d transit) precedes destination projected stockout (${destination.timePhasedStockoutDate}).`
        : `FEASIBLE: Expected arrival on ${expectedArrivalDate} (${String(transitDays)}d transit) restores target stock buffer proactively.`;
  }

  const perUnitCost = lane?.transferCostPerUnit ?? null;
  const fixedCost = lane?.fixedTransferCost ?? null;
  const estimatedTransferCost =
    perUnitCost !== null || fixedCost !== null
      ? round2((fixedCost ?? 0) + (perUnitCost ?? 0) * finalQty)
      : null;

  let supplierComparison: SupplierReplenishmentComparison | null = null;
  if (supplierReplenishment) {
    const supLt = supplierReplenishment.leadTimeDays;
    const supArrival = supLt !== null ? addDays(asOfDay, supLt) : null;
    const supCost =
      supplierReplenishment.unitCost !== null
        ? round2(supplierReplenishment.unitCost * finalQty)
        : null;

    let fasterOption: SupplierReplenishmentComparison["fasterOption"] =
      "UNKNOWN";
    let leadTimeAdvantageDays: number | null = null;
    if (transitDays !== null && supLt !== null) {
      leadTimeAdvantageDays = supLt - transitDays;
      fasterOption =
        transitDays < supLt
          ? "TRANSFER"
          : transitDays > supLt
            ? "SUPPLIER"
            : "TIE";
    }

    const parts: string[] = [];
    if (leadTimeAdvantageDays !== null) {
      parts.push(
        leadTimeAdvantageDays > 0
          ? `Transfer saves ${String(leadTimeAdvantageDays)} day(s) vs supplier lead time (${String(transitDays)}d vs ${String(supLt)}d).`
          : leadTimeAdvantageDays < 0
            ? `Supplier lead time (${String(supLt)}d) is faster than transfer transit (${String(transitDays)}d) by ${String(Math.abs(leadTimeAdvantageDays))} day(s).`
            : `Transfer transit and supplier lead time match (${String(transitDays)}d).`,
      );
    } else {
      parts.push("Lead-time comparison unavailable where lane or supplier lead time is unconfigured.");
    }
    if (estimatedTransferCost !== null && supCost !== null) {
      parts.push(
        `Estimated transfer freight cost: ${String(estimatedTransferCost)} vs supplier purchase spend: ${String(supCost)}.`,
      );
    } else if (estimatedTransferCost === null) {
      parts.push("Transfer cost omitted (lane cost not configured).");
    }

    supplierComparison = {
      supplierId: supplierReplenishment.supplierId,
      supplierName: supplierReplenishment.supplierName,
      supplierLeadTimeDays: supLt,
      supplierExpectedArrivalDate: supArrival,
      supplierUnitCost: supplierReplenishment.unitCost,
      supplierPurchaseCostEstimate: supCost,
      supplierMoqUnits: supplierReplenishment.moqUnits,
      transferTransitDays: transitDays,
      transferCostEstimate: estimatedTransferCost,
      fasterOption,
      leadTimeAdvantageDays,
      comparisonNote: parts.join(" "),
    };
  }

  // Deterministic Priority Score:
  // Immediate feasible relief for CRITICAL/HIGH risk ranks highest; late transfers drop into MEDIUM/INFO band so they aren't masked as timely fixes.
  let priorityScore: number;
  if (destination.riskLabel === "CRITICAL") {
    priorityScore = isFeasibleForImmediateShortage ? 95 : 42;
  } else if (destination.riskLabel === "HIGH") {
    priorityScore = isFeasibleForImmediateShortage ? 78 : 40;
  } else if (destination.riskLabel === "MEDIUM") {
    priorityScore = isFeasibleForImmediateShortage ? 55 : 28;
  } else {
    priorityScore = isFeasibleForImmediateShortage ? 36 : 20;
  }

  const priorityBand: PriorityBand =
    priorityScore >= 80
      ? "CRITICAL"
      : priorityScore >= 60
        ? "HIGH"
        : priorityScore >= 35
          ? "MEDIUM"
          : "LOW";

  const confidenceStatus: ConfidenceStatus =
    feasibilityStatus === "TRANSIT_TIME_UNKNOWN"
      ? "LOW_CONFIDENCE"
      : "AVAILABLE";

  const summary =
    feasibilityStatus === "LATE_FOR_SHORTAGE"
      ? `[LATE] Transfer ${String(finalQty)} ${source.skuCode} from ${source.warehouseCode} -> ${destination.warehouseCode} (arrives ${String(expectedArrivalDate)} after stockout ${String(destination.timePhasedStockoutDate)})`
      : `Transfer ${String(finalQty)} ${source.skuCode} from ${source.warehouseCode} -> ${destination.warehouseCode} to cover ${String(destNeed.requirementQty)}-unit deficit`;

  const provenance: RecommendationProvenance = {
    inputs: {
      sourceAvailableQty: source.availableQty,
      sourceSafetyStockQty: source.safetyStockQty,
      sourceCommittedOutboundTransferQty: source.committedOutboundTransferQty,
      sourceMinTransferReserveUnits: source.minTransferReserveUnits,
      transferableSurplus: surplus.surplusQty,
      destinationAvailableQty: destination.availableQty,
      destinationEligibleInboundQty: destination.eligibleInboundQty,
      destinationTargetStockQty: destination.targetStockQty,
      destinationRequirementQty: destNeed.requirementQty,
      initialTransferQty: initialQty,
      packSizeApplied: effectivePackSize,
      minTransferQty: effectiveMinQty,
      recommendedQty: finalQty,
      transitDays,
      expectedArrivalDate,
      destinationStockoutDate: destination.timePhasedStockoutDate,
    },
    formulaOrRule:
      "transferableSurplus = max(0, sourceAvailable - sourceSafetyStock - committedStock - minReserve); destinationRequirement = max(0, targetStock - (destAvailable + destEligibleInbound)); qty = floorByPackSize(min(surplus, requirement))",
    assumptions,
    sourceRecords: {
      sourceSnapshots: source.snapshotIds,
      destinationSnapshots: destination.snapshotIds,
      destinationInboundPos: destination.poIds,
      transferLane: lane ? [lane.id] : [],
    },
    calculatedAt: asOfDate,
  };

  return {
    skuId: source.skuId,
    skuCode: source.skuCode,
    skuName: source.skuName,
    sourceWarehouseId: source.warehouseId,
    sourceWarehouseCode: source.warehouseCode,
    sourceWarehouseName: source.warehouseName,
    destinationWarehouseId: destination.warehouseId,
    destinationWarehouseCode: destination.warehouseCode,
    destinationWarehouseName: destination.warehouseName,
    recommendedQty: finalQty,
    maxSafeTransferQty: surplus.surplusQty,
    sourceAvailableBefore: source.availableQty,
    sourceAvailableAfter: verifiedAvailAfter,
    sourceSafetyStockBefore: round4(source.safetyStockQty),
    sourceSafetyStockAfter: round4(source.safetyStockQty),
    sourceCoverBeforeDays: source.stockCoverDays,
    sourceCoverAfterDays,
    destinationShortageQty: destNeed.requirementQty,
    destinationAvailableQty: destination.availableQty,
    destinationEligibleInboundQty: destination.eligibleInboundQty,
    destinationTargetStockQty: round4(destination.targetStockQty),
    destinationStockoutDate: destination.timePhasedStockoutDate,
    destinationDaysUntilStockout: destination.daysUntilStockout,
    transitDays,
    expectedArrivalDate,
    feasibilityStatus,
    isFeasibleForImmediateShortage,
    feasibilityExplanation,
    transferCostPerUnit: perUnitCost,
    fixedTransferCost: fixedCost,
    estimatedTransferCost,
    supplierComparison,
    priorityScore,
    priorityBand,
    confidenceStatus,
    summary,
    warnings,
    provenance,
  };
}
