import { CALCULATION_ENGINE_VERSION } from "./constants.js";
import type {
  ImpactMeasurementStage,
  RecommendationLifecycleStatus,
  RecommendationType,
} from "./enums.js";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function diffDaysSigned(expectedIso: string, actualIso: string): number {
  const exp = new Date(`${expectedIso.slice(0, 10)}T00:00:00.000Z`).getTime();
  const act = new Date(`${actualIso.slice(0, 10)}T00:00:00.000Z`).getTime();
  return Math.round((act - exp) / 86_400_000);
}

export interface EvaluateOutcomeInput {
  recommendationType: RecommendationType;
  lifecycleStatus: RecommendationLifecycleStatus;
  suggestedQty: number | null;
  approvedQty: number | null;
  editedQty: number | null;
  financialImpactAmount: number | null;
  baselineAvailableQty: number | null;
  baselineDailyDemand: number | null;
  baselineUnitCost: number | null;
  currencyCode: string;
  // PO link when PURCHASE_ORDER
  purchaseOrder: {
    status: string;
    draftQty: number | null;
    orderedQty: number | null;
    confirmedQty: number | null;
    receivedQty: number;
    cancelledQty: number;
    expectedDeliveryDate: string | null;
    actualFinalReceiptAt: string | null;
    actualFirstReceiptAt: string | null;
  } | null;
  // Transfer link when INTER_WAREHOUSE_TRANSFER
  stockTransfer: {
    status: string;
    draftQty: number | null;
    requestedQty: number | null;
    shippedQty: number;
    receivedQty: number;
    damagedQty: number;
    discrepancyQty: number;
    expectedArrivalDate: string | null;
    actualArrivalDate: string | null;
  } | null;
  asOfDateIso: string;
}

export interface EvaluateOutcomeResult {
  impactStage: ImpactMeasurementStage;
  draftQty: number | null;
  actualExecutedQty: number | null;
  confirmedQty: number | null;
  receivedQty: number | null;
  discrepancyQty: number | null;
  expectedDate: string | null;
  actualDate: string | null;
  delayDays: number | null;
  finalExecutionStatus: string;
  estimatedOpportunityValue: number | null;
  realisedImpactValue: number | null;
  measurementRuleVersion: string;
  measurementExplanation: string;
  verificationWarnings: Array<{ code: string; message: string }>;
}

/**
 * Deterministically evaluates execution funnel status & conservative realised impact.
 * Strictly prohibits claiming realised savings from approval or draft creation alone.
 */
export function evaluateRecommendationOutcome(
  input: EvaluateOutcomeInput,
): EvaluateOutcomeResult {
  const warnings: Array<{ code: string; message: string }> = [];
  const effectiveApprovedQty = input.approvedQty ?? input.editedQty ?? null;
  const estOpp =
    input.financialImpactAmount !== null
      ? round2(input.financialImpactAmount)
      : input.suggestedQty !== null && input.baselineUnitCost !== null
        ? round2(input.suggestedQty * input.baselineUnitCost)
        : null;

  if (input.baselineUnitCost === null && input.financialImpactAmount === null) {
    warnings.push({
      code: "MISSING_BASELINE_UNIT_COST",
      message:
        "Verified unit cost is unavailable; financial opportunity and realised impact cannot be monetized.",
    });
  }

  // Case 1: Rejected or Expired without execution
  if (
    (input.lifecycleStatus === "REJECTED" ||
      input.lifecycleStatus === "EXPIRED") &&
    !input.purchaseOrder &&
    !input.stockTransfer
  ) {
    return {
      impactStage: "UNVERIFIED_IMPACT",
      draftQty: null,
      actualExecutedQty: null,
      confirmedQty: null,
      receivedQty: null,
      discrepancyQty: null,
      expectedDate: null,
      actualDate: null,
      delayDays: null,
      finalExecutionStatus: input.lifecycleStatus,
      estimatedOpportunityValue: estOpp,
      realisedImpactValue: null,
      measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
      measurementExplanation: `Recommendation ended as ${input.lifecycleStatus} before execution; zero realised impact recorded.`,
      verificationWarnings: warnings,
    };
  }

  // Case 2: Linked Purchase Order execution funnel
  if (input.purchaseOrder) {
    const po = input.purchaseOrder;
    const expectedDate = po.expectedDeliveryDate;
    const actualDate = po.actualFinalReceiptAt ?? po.actualFirstReceiptAt;
    const delayDays =
      expectedDate && actualDate
        ? diffDaysSigned(expectedDate, actualDate)
        : expectedDate &&
            !actualDate &&
            po.status !== "CANCELLED" &&
            input.asOfDateIso.slice(0, 10) > expectedDate.slice(0, 10)
          ? diffDaysSigned(expectedDate, input.asOfDateIso)
          : null;

    if (delayDays !== null && delayDays > 0) {
      warnings.push({
        code: "SUPPLIER_DELIVERY_DELAY",
        message: `Supplier delivery is delayed by ${String(delayDays)} day(s) beyond expected receipt date ${expectedDate!.slice(0, 10)}.`,
      });
    }

    if (po.status === "CANCELLED") {
      warnings.push({
        code: "PO_CANCELLED",
        message: "Purchase order was cancelled before full receipt; no realised replenishment claimed.",
      });
      return {
        impactStage: "UNVERIFIED_IMPACT",
        draftQty: po.draftQty,
        actualExecutedQty: po.orderedQty,
        confirmedQty: po.confirmedQty,
        receivedQty: po.receivedQty,
        discrepancyQty: Math.max(0, (po.orderedQty ?? 0) - po.receivedQty),
        expectedDate,
        actualDate,
        delayDays,
        finalExecutionStatus: "PO_CANCELLED",
        estimatedOpportunityValue: estOpp,
        realisedImpactValue: null,
        measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
        measurementExplanation: `PO ${po.status}: ${String(po.receivedQty)} units received prior to cancellation; realised savings unverified.`,
        verificationWarnings: warnings,
      };
    }

    if (
      (po.status === "PARTIALLY_RECEIVED" || po.status === "FULLY_RECEIVED") &&
      po.receivedQty > 0
    ) {
      const shortfallClosedUnits = Math.min(
        po.receivedQty,
        effectiveApprovedQty ?? input.suggestedQty ?? po.receivedQty,
      );
      if (input.baselineUnitCost !== null) {
        const realisedVal = round2(shortfallClosedUnits * input.baselineUnitCost);
        return {
          impactStage: "REALISED_IMPACT",
          draftQty: po.draftQty,
          actualExecutedQty: po.orderedQty,
          confirmedQty: po.confirmedQty,
          receivedQty: po.receivedQty,
          discrepancyQty: Math.max(0, (po.orderedQty ?? 0) - po.receivedQty),
          expectedDate,
          actualDate,
          delayDays,
          finalExecutionStatus: po.status,
          estimatedOpportunityValue: estOpp,
          realisedImpactValue: realisedVal,
          measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
          measurementExplanation: `Verified PO receipt of ${String(po.receivedQty)} unit(s) closed ${String(shortfallClosedUnits)} unit(s) of baseline replenishment need at ${input.currencyCode} ${String(input.baselineUnitCost)}/unit (${po.status}).`,
          verificationWarnings: warnings,
        };
      }

      warnings.push({
        code: "REALISED_UNITS_UNPRICED",
        message: `Received ${String(po.receivedQty)} units physically, but unit cost is unavailable to monetize impact.`,
      });
      return {
        impactStage: "UNVERIFIED_IMPACT",
        draftQty: po.draftQty,
        actualExecutedQty: po.orderedQty,
        confirmedQty: po.confirmedQty,
        receivedQty: po.receivedQty,
        discrepancyQty: Math.max(0, (po.orderedQty ?? 0) - po.receivedQty),
        expectedDate,
        actualDate,
        delayDays,
        finalExecutionStatus: po.status,
        estimatedOpportunityValue: estOpp,
        realisedImpactValue: null,
        measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
        measurementExplanation: `Physical receipt (${String(po.receivedQty)} units) recorded, but missing unit cost keeps monetary impact UNVERIFIED.`,
        verificationWarnings: warnings,
      };
    }

    // PO created/confirmed/dispatched but not yet received -> EXECUTED_ACTION (not REALISED_IMPACT!)
    return {
      impactStage: "EXECUTED_ACTION",
      draftQty: po.draftQty,
      actualExecutedQty: po.orderedQty,
      confirmedQty: po.confirmedQty,
      receivedQty: po.receivedQty,
      discrepancyQty: null,
      expectedDate,
      actualDate,
      delayDays,
      finalExecutionStatus: `PO_${po.status}`,
      estimatedOpportunityValue: estOpp,
      realisedImpactValue: null,
      measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
      measurementExplanation: `Advisory PO (${po.status}) active for ${String(po.orderedQty ?? 0)} units; impact cannot be marked REALISED until verified GRN receipt.`,
      verificationWarnings: warnings,
    };
  }

  // Case 3: Linked Stock Transfer execution funnel
  if (input.stockTransfer) {
    const tr = input.stockTransfer;
    const expectedDate = tr.expectedArrivalDate;
    const actualDate = tr.actualArrivalDate;
    const delayDays =
      expectedDate && actualDate
        ? diffDaysSigned(expectedDate, actualDate)
        : expectedDate &&
            !actualDate &&
            !["CANCELLED", "REJECTED", "RECEIVED"].includes(tr.status) &&
            input.asOfDateIso.slice(0, 10) > expectedDate.slice(0, 10)
          ? diffDaysSigned(expectedDate, input.asOfDateIso)
          : null;

    if (tr.status === "CANCELLED" || tr.status === "REJECTED") {
      return {
        impactStage: "UNVERIFIED_IMPACT",
        draftQty: tr.draftQty,
        actualExecutedQty: tr.shippedQty || tr.requestedQty,
        confirmedQty: tr.requestedQty,
        receivedQty: tr.receivedQty,
        discrepancyQty: tr.discrepancyQty,
        expectedDate,
        actualDate,
        delayDays,
        finalExecutionStatus: `TRANSFER_${tr.status}`,
        estimatedOpportunityValue: estOpp,
        realisedImpactValue: null,
        measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
        measurementExplanation: `Transfer ended as ${tr.status}; no realised impact claimed.`,
        verificationWarnings: warnings,
      };
    }

    if (
      ["RECEIVED", "PARTIALLY_RECEIVED", "DISCREPANCY"].includes(tr.status) &&
      tr.receivedQty > 0
    ) {
      if (tr.status === "DISCREPANCY" || tr.discrepancyQty > 0 || tr.damagedQty > 0) {
        warnings.push({
          code: "TRANSFER_DISCREPANCY",
          message: `Transfer recorded discrepancy (${String(tr.discrepancyQty)} short, ${String(tr.damagedQty)} damaged); only accepted good units qualify for destination cover.`,
        });
      }

      if (input.baselineUnitCost !== null) {
        const acceptedUnits = tr.receivedQty;
        const realisedVal = round2(acceptedUnits * input.baselineUnitCost);
        return {
          impactStage:
            tr.status === "DISCREPANCY" && acceptedUnits === 0
              ? "UNVERIFIED_IMPACT"
              : "REALISED_IMPACT",
          draftQty: tr.draftQty,
          actualExecutedQty: tr.shippedQty || tr.requestedQty,
          confirmedQty: tr.requestedQty,
          receivedQty: acceptedUnits,
          discrepancyQty: tr.discrepancyQty,
          expectedDate,
          actualDate,
          delayDays,
          finalExecutionStatus: `TRANSFER_${tr.status}`,
          estimatedOpportunityValue: estOpp,
          realisedImpactValue: realisedVal,
          measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
          measurementExplanation: `Destination received ${String(acceptedUnits)} good unit(s) (dispatched ${String(tr.shippedQty)}, discrepancy ${String(tr.discrepancyQty)}, damaged ${String(tr.damagedQty)}) valued at ${input.currencyCode} ${String(input.baselineUnitCost)}/unit.`,
          verificationWarnings: warnings,
        };
      }

      return {
        impactStage: "UNVERIFIED_IMPACT",
        draftQty: tr.draftQty,
        actualExecutedQty: tr.shippedQty || tr.requestedQty,
        confirmedQty: tr.requestedQty,
        receivedQty: tr.receivedQty,
        discrepancyQty: tr.discrepancyQty,
        expectedDate,
        actualDate,
        delayDays,
        finalExecutionStatus: `TRANSFER_${tr.status}`,
        estimatedOpportunityValue: estOpp,
        realisedImpactValue: null,
        measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
        measurementExplanation: `Transfer receipt (${String(tr.receivedQty)} units) logged without verified unit cost; monetary outcome stays UNVERIFIED.`,
        verificationWarnings: warnings,
      };
    }

    return {
      impactStage: "EXECUTED_ACTION",
      draftQty: tr.draftQty,
      actualExecutedQty: tr.shippedQty > 0 ? tr.shippedQty : tr.requestedQty,
      confirmedQty: tr.requestedQty,
      receivedQty: tr.receivedQty,
      discrepancyQty: tr.discrepancyQty,
      expectedDate,
      actualDate,
      delayDays,
      finalExecutionStatus: `TRANSFER_${tr.status}`,
      estimatedOpportunityValue: estOpp,
      realisedImpactValue: null,
      measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
      measurementExplanation: `Transfer ${tr.status}; impact stays EXECUTED_ACTION until destination confirms arrival.`,
      verificationWarnings: warnings,
    };
  }

  // Case 4: Approved / In Progress / Completed without linked PO/Transfer receipt verification
  if (input.lifecycleStatus === "COMPLETED") {
    warnings.push({
      code: "NO_LINKED_RECEIPT_EVIDENCE",
      message:
        "Recommendation marked COMPLETED without linked PO GRN or Transfer receipt record; impact cannot be verified automatically.",
    });
    return {
      impactStage: "UNVERIFIED_IMPACT",
      draftQty: null,
      actualExecutedQty: null,
      confirmedQty: null,
      receivedQty: null,
      discrepancyQty: null,
      expectedDate: null,
      actualDate: null,
      delayDays: null,
      finalExecutionStatus: "COMPLETED_NO_RECEIPT",
      estimatedOpportunityValue: estOpp,
      realisedImpactValue: null,
      measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
      measurementExplanation:
        "Marked COMPLETED without linked receipt/movement verification; impact classified as UNVERIFIED_IMPACT.",
      verificationWarnings: warnings,
    };
  }

  if (
    input.lifecycleStatus === "APPROVED" ||
    input.lifecycleStatus === "EDITED" ||
    input.lifecycleStatus === "IN_PROGRESS"
  ) {
    return {
      impactStage:
        input.lifecycleStatus === "IN_PROGRESS"
          ? "EXECUTED_ACTION"
          : "APPROVED_ACTION",
      draftQty: null,
      actualExecutedQty: null,
      confirmedQty: null,
      receivedQty: null,
      discrepancyQty: null,
      expectedDate: null,
      actualDate: null,
      delayDays: null,
      finalExecutionStatus: input.lifecycleStatus,
      estimatedOpportunityValue: estOpp,
      realisedImpactValue: null,
      measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
      measurementExplanation: `Recommendation is ${input.lifecycleStatus}; approval alone never claims realised savings or prevented stockouts.`,
      verificationWarnings: warnings,
    };
  }

  // Case 5: Proposed / Under Review
  return {
    impactStage: "ESTIMATED_OPPORTUNITY",
    draftQty: null,
    actualExecutedQty: null,
    confirmedQty: null,
    receivedQty: null,
    discrepancyQty: null,
    expectedDate: null,
    actualDate: null,
    delayDays: null,
    finalExecutionStatus: input.lifecycleStatus,
    estimatedOpportunityValue: estOpp,
    realisedImpactValue: null,
    measurementRuleVersion: `${CALCULATION_ENGINE_VERSION}-outcome`,
    measurementExplanation:
      "Pending decision review; impact reflects baseline estimated opportunity only.",
    verificationWarnings: warnings,
  };
}
