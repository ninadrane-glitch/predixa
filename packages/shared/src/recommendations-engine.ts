import { CALCULATION_ENGINE_VERSION } from "./constants.js";
import type { PriorityBand, RecommendationType } from "./enums.js";

export interface DeterministicPriorityInput {
  type: RecommendationType;
  daysUntilStockout: number | null;
  leadTimeDays: number | null;
  planningHorizonDays: number;
  isFeasible: boolean;
  verifiedFinancialExposure: number | null;
  dailyDemand: number | null;
  currencyCode: string;
  isNonMoving?: boolean;
  hasBlockingDataIssue?: boolean;
}

export interface DeterministicPriorityResult {
  priorityScore: number;
  priorityBand: PriorityBand;
  priorityReason: string;
  ruleVersion: string;
}

/**
 * Transparent deterministic rule-based priority scoring (0..100):
 * - Urgency & Stockout Timing (0..40)
 * - Replenishment Feasibility / Actionability (0..20)
 * - Verified Financial Exposure (0..25; strictly 0 if cost/price missing)
 * - Customer Horizon Preferences & Demand Velocity (0..15)
 */
export function computeDeterministicPriority(
  input: DeterministicPriorityInput,
): DeterministicPriorityResult {
  let urgencyScore = 8;
  let urgencyLabel = "Low urgency";

  switch (input.type) {
    case "STOCKOUT_RISK":
    case "WAREHOUSE_NEED":
    case "INTER_WAREHOUSE_TRANSFER":
    case "PURCHASE_ORDER": {
      if (input.daysUntilStockout !== null) {
        if (input.daysUntilStockout <= 0) {
          urgencyScore = 40;
          urgencyLabel = "Immediate stockout (0d cover)";
        } else if (
          input.leadTimeDays !== null &&
          input.daysUntilStockout <= input.leadTimeDays
        ) {
          urgencyScore = 35;
          urgencyLabel = `Stockout in ${String(input.daysUntilStockout)}d <= ${String(input.leadTimeDays)}d lead time`;
        } else if (input.daysUntilStockout <= input.planningHorizonDays) {
          urgencyScore = 24;
          urgencyLabel = `Shortfall in ${String(input.daysUntilStockout)}d within ${String(input.planningHorizonDays)}d horizon`;
        } else {
          urgencyScore = 12;
          urgencyLabel = `Beyond ${String(input.planningHorizonDays)}d horizon`;
        }
      } else if (input.type === "PURCHASE_ORDER") {
        urgencyScore = 18;
        urgencyLabel = "Reorder threshold reached";
      }
      break;
    }
    case "SUPPLIER_RISK":
      urgencyScore = 30;
      urgencyLabel = "Overdue or unconfirmed inbound supply risk";
      break;
    case "DATA_QUALITY_ISSUE":
      urgencyScore = input.hasBlockingDataIssue ? 28 : 18;
      urgencyLabel = input.hasBlockingDataIssue
        ? "Blocking conflict or import quality issue"
        : "Missing cost or history warning";
      break;
    case "EXCESS_INVENTORY":
    case "SLOW_MOVING":
      urgencyScore = input.isNonMoving ? 22 : 15;
      urgencyLabel = input.isNonMoving
        ? "Verified zero demand non-moving inventory"
        : "High cover / slow-moving inventory";
      break;
    case "MONITOR_NO_ACTION":
      urgencyScore = 4;
      urgencyLabel = "Within configured safety bounds (monitor only)";
      break;
  }

  let feasibilityScore = 0;
  let feasibilityLabel = "Non-actionable / monitor only";
  if (input.type !== "MONITOR_NO_ACTION") {
    if (input.isFeasible) {
      feasibilityScore = 20;
      feasibilityLabel = "Feasible timely action verified";
    } else {
      feasibilityScore = 6;
      feasibilityLabel = "Constrained / late or missing rule inputs";
    }
  }

  let exposureScore = 0;
  let exposureLabel = "Exposure 0/25 (verified value unavailable)";
  if (
    input.verifiedFinancialExposure !== null &&
    input.verifiedFinancialExposure > 0
  ) {
    const val = input.verifiedFinancialExposure;
    if (val >= 100_000) exposureScore = 25;
    else if (val >= 25_000) exposureScore = 20;
    else if (val >= 5_000) exposureScore = 14;
    else exposureScore = 8;
    exposureLabel = `Exposure ${String(exposureScore)}/25 (${input.currencyCode} ${String(Math.round(val))})`;
  }

  let demandScore = 3;
  let demandLabel = "Demand velocity baseline (3/15)";
  if (input.type === "MONITOR_NO_ACTION") {
    demandScore = 1;
    demandLabel = "Monitor baseline (1/15)";
  } else if (input.dailyDemand !== null) {
    if (input.dailyDemand >= 20) {
      demandScore = 15;
      demandLabel = `High velocity ${input.dailyDemand.toFixed(1)}/d (15/15)`;
    } else if (input.dailyDemand >= 5) {
      demandScore = 11;
      demandLabel = `Active velocity ${input.dailyDemand.toFixed(1)}/d (11/15)`;
    } else if (input.dailyDemand > 0) {
      demandScore = 7;
      demandLabel = `Low velocity ${input.dailyDemand.toFixed(2)}/d (7/15)`;
    }
  }

  const total = Math.min(
    100,
    urgencyScore + feasibilityScore + exposureScore + demandScore,
  );

  const priorityBand: PriorityBand =
    input.type === "MONITOR_NO_ACTION"
      ? "INFO"
      : total >= 80
        ? "CRITICAL"
        : total >= 60
          ? "HIGH"
          : total >= 35
            ? "MEDIUM"
            : "LOW";

  return {
    priorityScore: total,
    priorityBand,
    priorityReason: `Urgency ${String(urgencyScore)}/40 (${urgencyLabel}) + Feasibility ${String(feasibilityScore)}/20 (${feasibilityLabel}) + ${exposureLabel} + ${demandLabel} = ${String(total)}/100 [${priorityBand}].`,
    ruleVersion: CALCULATION_ENGINE_VERSION,
  };
}

export function buildRecommendationIssueKey(params: {
  type: RecommendationType;
  skuId?: string | null;
  warehouseId?: string | null;
  sourceWarehouseId?: string | null;
  entityId?: string | null;
  subCode?: string | null;
}): string {
  switch (params.type) {
    case "STOCKOUT_RISK":
      return `STOCKOUT:${params.skuId ?? "NA"}:${params.warehouseId ?? "NA"}`;
    case "WAREHOUSE_NEED":
      return `WH_NEED:${params.skuId ?? "NA"}:${params.warehouseId ?? "NA"}`;
    case "INTER_WAREHOUSE_TRANSFER":
      return `TRANSFER:${params.skuId ?? "NA"}:${params.sourceWarehouseId ?? "NA"}:${params.warehouseId ?? "NA"}`;
    case "PURCHASE_ORDER":
      return `PURCHASE:${params.skuId ?? "NA"}:${params.warehouseId ?? "NA"}`;
    case "EXCESS_INVENTORY":
    case "SLOW_MOVING":
      return `EXCESS:${params.skuId ?? "NA"}:${params.warehouseId ?? "NA"}`;
    case "SUPPLIER_RISK":
      return `SUPPLIER_RISK:${params.subCode ?? "PO"}:${params.entityId ?? params.skuId ?? "NA"}`;
    case "DATA_QUALITY_ISSUE":
      return `DQ:${params.subCode ?? "GENERAL"}:${params.entityId ?? `${params.skuId ?? "NA"}:${params.warehouseId ?? "NA"}`}`;
    case "MONITOR_NO_ACTION":
      return `MONITOR:${params.skuId ?? "NA"}:${params.warehouseId ?? "NA"}`;
  }
}

function stableSortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableSortValue);
  }
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(obj).sort()) {
      sorted[k] = stableSortValue(obj[k]);
    }
    return sorted;
  }
  return value;
}

/**
 * Deterministic evidence fingerprint for duplicate-prevention & version bump detection.
 */
export function computeEvidenceFingerprint(payload: {
  recommendedQty: number | null;
  financialImpactAmount: number | null;
  priorityScore: number;
  currentCondition: string;
  recommendedAction: string;
  inputs: Record<string, unknown>;
}): string {
  return JSON.stringify(stableSortValue(payload));
}
