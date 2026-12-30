import { CALCULATION_ENGINE_VERSION } from "./constants.js";
import type { ConfidenceStatus, PriorityBand } from "./enums.js";
import type { CalculationWarning } from "./inventory-calculations.js";
import type {
  RecommendationProvenance,
  SupplierComparisonCandidate,
} from "./types.js";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function addDays(baseIso: string, days: number): string {
  const d = new Date(`${baseIso.slice(0, 10)}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface SupplierConstraintInput {
  netRequirementQty: number;
  moqUnits: number | null;
  orderMultiple: number | null;
  minOrderValue: number | null;
  unitCost: number | null;
  currencyCode: string;
}

export interface SupplierConstraintResult {
  baseNetRequirementQty: number;
  suggestedQty: number;
  estimatedPurchaseValue: number | null;
  adjustmentSteps: string[];
  warnings: CalculationWarning[];
}

/**
 * Applies selected supplier purchasing rules sequentially (rounding UP only per supplier rules):
 * Base Net Requirement -> MOQ -> Order Multiple -> Minimum Order Value (+ multiple alignment).
 * Never invents unit cost when enforcing MOV.
 */
export function applySupplierOrderConstraints(
  input: SupplierConstraintInput,
): SupplierConstraintResult {
  const warnings: CalculationWarning[] = [];
  const baseQty = Math.ceil(Math.max(0, input.netRequirementQty));

  if (baseQty <= 0) {
    return {
      baseNetRequirementQty: 0,
      suggestedQty: 0,
      estimatedPurchaseValue: input.unitCost !== null ? 0 : null,
      adjustmentSteps: [
        "Base net purchase requirement is 0; no replenishment order suggested.",
      ],
      warnings,
    };
  }

  let qty = baseQty;
  const steps: string[] = [`Base net requirement: ${String(baseQty)} units.`];

  if (input.moqUnits !== null && input.moqUnits > 1 && qty < input.moqUnits) {
    steps.push(
      `Applied supplier MOQ (${String(input.moqUnits)}): rounded up from ${String(qty)} to ${String(input.moqUnits)}.`,
    );
    qty = input.moqUnits;
  }

  if (
    input.orderMultiple !== null &&
    input.orderMultiple > 1 &&
    qty % input.orderMultiple !== 0
  ) {
    const bumped =
      Math.ceil(qty / input.orderMultiple) * input.orderMultiple;
    steps.push(
      `Applied supplier order multiple (${String(input.orderMultiple)}): rounded up from ${String(qty)} to ${String(bumped)}.`,
    );
    qty = bumped;
  }

  if (input.minOrderValue !== null && input.minOrderValue > 0) {
    if (input.unitCost === null || input.unitCost <= 0) {
      warnings.push({
        code: "MOV_UNVERIFIED_MISSING_COST",
        message: `Supplier Minimum Order Value (${String(input.minOrderValue)} ${input.currencyCode}) configured, but unit cost is missing; MOV constraint skipped without inventing cost.`,
      });
    } else {
      const currentVal = round2(qty * input.unitCost);
      if (currentVal < input.minOrderValue) {
        let movQty = Math.ceil(input.minOrderValue / input.unitCost);
        if (
          input.orderMultiple !== null &&
          input.orderMultiple > 1 &&
          movQty % input.orderMultiple !== 0
        ) {
          movQty =
            Math.ceil(movQty / input.orderMultiple) * input.orderMultiple;
        }
        steps.push(
          `Applied Minimum Order Value (${String(input.minOrderValue)} ${input.currencyCode} at ${String(input.unitCost)}/unit): bumped from ${String(qty)} to ${String(movQty)} units.`,
        );
        qty = movQty;
      }
    }
  }

  if (input.unitCost === null) {
    warnings.push({
      code: "MISSING_SUPPLIER_UNIT_COST",
      message:
        "Supplier unit cost is unconfigured; estimated purchase value kept unavailable.",
    });
  }

  const estimatedPurchaseValue =
    input.unitCost !== null ? round2(qty * input.unitCost) : null;

  return {
    baseNetRequirementQty: baseQty,
    suggestedQty: qty,
    estimatedPurchaseValue,
    adjustmentSteps: steps,
    warnings,
  };
}

export interface SupplierOptionEvaluationInput {
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierSkuId: string;
  isPrimary: boolean;
  leadTimeDays: number | null;
  actualAvgLeadTimeDays: number | null;
  actualReceiptSamplesCount: number;
  delayedOpenPoCount: number;
  unitCost: number | null;
  currencyCode: string;
  moqUnits: number | null;
  orderMultiple: number | null;
  minOrderValue: number | null;
  availableQty: number | null;
  eligibleInboundPoQty: number;
  eligibleInboundTransferQty: number;
  forecastDailyDemand: number | null;
  safetyStockQty: number | null;
  reviewPeriodDays: number;
  projectedStockoutDate: string | null;
  asOfDate: string;
}

/**
 * Evaluates a single supplier mapping against a SKU-warehouse inventory & demand state.
 */
export function evaluateSupplierPurchaseOption(
  input: SupplierOptionEvaluationInput,
): SupplierComparisonCandidate {
  const warnings: CalculationWarning[] = [];
  const asOfDay = input.asOfDate.slice(0, 10);

  if (input.leadTimeDays === null) {
    warnings.push({
      code: "MISSING_SUPPLIER_LEAD_TIME",
      message: `Lead time is unconfigured for supplier ${input.supplierName}; arrival date and lead-time demand cannot be fabricated.`,
    });
  }

  const targetStockQty =
    input.forecastDailyDemand !== null &&
    input.leadTimeDays !== null &&
    input.safetyStockQty !== null
      ? round4(
          input.forecastDailyDemand *
            (input.leadTimeDays + input.reviewPeriodDays) +
            input.safetyStockQty,
        )
      : null;

  const reorderPointQty =
    input.forecastDailyDemand !== null &&
    input.leadTimeDays !== null &&
    input.safetyStockQty !== null
      ? round4(input.forecastDailyDemand * input.leadTimeDays + input.safetyStockQty)
      : null;

  const totalInbound =
    Math.max(0, input.eligibleInboundPoQty) +
    Math.max(0, input.eligibleInboundTransferQty);

  const baseNetRequirementQty =
    targetStockQty !== null && input.availableQty !== null
      ? Math.ceil(
          Math.max(0, targetStockQty - input.availableQty - totalInbound),
        )
      : null;

  const constraint =
    baseNetRequirementQty !== null
      ? applySupplierOrderConstraints({
          netRequirementQty: baseNetRequirementQty,
          moqUnits: input.moqUnits,
          orderMultiple: input.orderMultiple,
          minOrderValue: input.minOrderValue,
          unitCost: input.unitCost,
          currencyCode: input.currencyCode,
        })
      : {
          baseNetRequirementQty: 0,
          suggestedQty: 0,
          estimatedPurchaseValue: null,
          adjustmentSteps: [
            "Net purchase requirement is unavailable until available stock, demand forecast, and supplier lead time exist.",
          ],
          warnings: [],
        };

  warnings.push(...constraint.warnings);

  const expectedArrivalDate =
    input.leadTimeDays !== null ? addDays(asOfDay, input.leadTimeDays) : null;

  const arrivesBeforeStockout =
    expectedArrivalDate === null
      ? null
      : input.projectedStockoutDate === null
        ? true
        : expectedArrivalDate <= input.projectedStockoutDate;

  let recommendedOrderByDate: string | null = null;
  if (input.leadTimeDays !== null && input.projectedStockoutDate !== null) {
    const orderBy = addDays(input.projectedStockoutDate, -input.leadTimeDays);
    recommendedOrderByDate = orderBy < asOfDay ? asOfDay : orderBy;
  } else if (baseNetRequirementQty !== null && baseNetRequirementQty > 0) {
    recommendedOrderByDate = asOfDay;
  }

  return {
    supplierId: input.supplierId,
    supplierCode: input.supplierCode,
    supplierName: input.supplierName,
    supplierSkuId: input.supplierSkuId,
    isPrimary: input.isPrimary,
    leadTimeDays: input.leadTimeDays,
    actualAvgLeadTimeDays: input.actualAvgLeadTimeDays,
    actualReceiptSamplesCount: input.actualReceiptSamplesCount,
    delayedOpenPoCount: input.delayedOpenPoCount,
    unitCost: input.unitCost,
    currencyCode: input.currencyCode,
    moqUnits: input.moqUnits,
    orderMultiple: input.orderMultiple,
    minOrderValue: input.minOrderValue,
    targetStockQty,
    reorderPointQty,
    baseNetRequirementQty,
    suggestedQty: baseNetRequirementQty !== null ? constraint.suggestedQty : null,
    adjustmentSteps: constraint.adjustmentSteps,
    expectedArrivalDate,
    recommendedOrderByDate,
    arrivesBeforeStockout,
    estimatedPurchaseValue: constraint.estimatedPurchaseValue,
    warnings,
  };
}

/**
 * Selects the best supplier deterministically without ever ranking missing/invented costs or lead times ahead of verified records.
 */
export function selectPreferredSupplierCandidate(
  candidates: SupplierComparisonCandidate[],
  pinnedSupplierId?: string | null,
): SupplierComparisonCandidate | null {
  if (candidates.length === 0) return null;

  if (pinnedSupplierId) {
    const pinned = candidates.find((c) => c.supplierId === pinnedSupplierId);
    if (pinned) return pinned;
  }

  const sorted = [...candidates].sort((a, b) => {
    const hasLtA = a.leadTimeDays !== null ? 0 : 1;
    const hasLtB = b.leadTimeDays !== null ? 0 : 1;
    if (hasLtA !== hasLtB) return hasLtA - hasLtB;

    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;

    const timelyA = a.arrivesBeforeStockout === true ? 0 : 1;
    const timelyB = b.arrivesBeforeStockout === true ? 0 : 1;
    if (timelyA !== timelyB) return timelyA - timelyB;

    const hasCostA = a.estimatedPurchaseValue !== null ? 0 : 1;
    const hasCostB = b.estimatedPurchaseValue !== null ? 0 : 1;
    if (hasCostA !== hasCostB) return hasCostA - hasCostB;

    if (
      a.estimatedPurchaseValue !== null &&
      b.estimatedPurchaseValue !== null &&
      a.estimatedPurchaseValue !== b.estimatedPurchaseValue
    ) {
      return a.estimatedPurchaseValue - b.estimatedPurchaseValue;
    }

    return (a.leadTimeDays ?? 9999) - (b.leadTimeDays ?? 9999);
  });

  return sorted[0] ?? null;
}

export function buildPurchaseProvenance(params: {
  selected: SupplierComparisonCandidate;
  availableQty: number | null;
  eligibleInboundPoQty: number;
  eligibleInboundTransferQty: number;
  forecastDailyDemand: number | null;
  safetyStockQty: number | null;
  reviewPeriodDays: number;
  sourceRecords: Record<string, string[]>;
  asOfDate: string;
}): {
  priorityScore: number;
  priorityBand: PriorityBand;
  confidenceStatus: ConfidenceStatus;
  summary: string;
  provenance: RecommendationProvenance;
} {
  const { selected } = params;
  const qty = selected.suggestedQty ?? 0;

  let score = 45;
  if (selected.arrivesBeforeStockout === false) {
    score = 92;
  } else if (qty > 0 && params.availableQty !== null && selected.reorderPointQty !== null) {
    score = params.availableQty <= selected.reorderPointQty ? 78 : 55;
  }
  if (selected.delayedOpenPoCount > 0) {
    score = Math.min(100, score + 8);
  }

  const priorityBand: PriorityBand =
    score >= 80
      ? "CRITICAL"
      : score >= 60
        ? "HIGH"
        : score >= 35
          ? "MEDIUM"
          : "LOW";

  const confidenceStatus: ConfidenceStatus =
    selected.suggestedQty === null
      ? "UNAVAILABLE"
      : selected.unitCost === null || selected.leadTimeDays === null
        ? "LOW_CONFIDENCE"
        : "AVAILABLE";

  const summary =
    selected.suggestedQty !== null
      ? `Purchase ${String(qty)} units from ${selected.supplierName} (Base net: ${String(selected.baseNetRequirementQty ?? 0)})`
      : `Purchase requirement unavailable for ${selected.supplierName} (missing stock, demand, or lead time).`;

  return {
    priorityScore: score,
    priorityBand,
    confidenceStatus,
    summary,
    provenance: {
      inputs: {
        availableQty: params.availableQty,
        eligibleInboundPoQty: params.eligibleInboundPoQty,
        eligibleInboundTransferQty: params.eligibleInboundTransferQty,
        forecastDailyDemand: params.forecastDailyDemand,
        safetyStockQty: params.safetyStockQty,
        reviewPeriodDays: params.reviewPeriodDays,
        supplierId: selected.supplierId,
        leadTimeDays: selected.leadTimeDays,
        moqUnits: selected.moqUnits,
        orderMultiple: selected.orderMultiple,
        minOrderValue: selected.minOrderValue,
        unitCost: selected.unitCost,
        targetStockQty: selected.targetStockQty,
        baseNetRequirementQty: selected.baseNetRequirementQty,
        suggestedQty: selected.suggestedQty,
      },
      formulaOrRule: `Engine ${CALCULATION_ENGINE_VERSION}: baseNet = max(0, targetStock - available - eligiblePoInbound - approvedTransferInbound); round UP by MOQ -> orderMultiple -> MOV`,
      assumptions: [
        "Only CONFIRMED and PARTIALLY_RECEIVED purchase orders minus received and cancelled quantities count as eligible PO inbound.",
        "UNCONFIRMED and CANCELLED purchase orders are excluded from inbound supply.",
        ...selected.adjustmentSteps,
      ],
      sourceRecords: params.sourceRecords,
      calculatedAt: params.asOfDate,
    },
  };
}
