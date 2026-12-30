import { describe, expect, it } from "vitest";
import { evaluateRecommendationOutcome } from "./outcomes-math.js";

const AS_OF = "2026-12-18T12:00:00.000Z";

describe("Stage 14 deterministic recommendation outcome measurement", () => {
  it("never claims realised savings when recommendation is merely approved or PO draft is created", () => {
    const approvedOnly = evaluateRecommendationOutcome({
      recommendationType: "PURCHASE_ORDER",
      lifecycleStatus: "APPROVED",
      suggestedQty: 200,
      approvedQty: 250,
      editedQty: 250,
      financialImpactAmount: 50_000,
      baselineAvailableQty: 20,
      baselineDailyDemand: 10,
      baselineUnitCost: 200,
      currencyCode: "INR",
      purchaseOrder: null,
      stockTransfer: null,
      asOfDateIso: AS_OF,
    });
    expect(approvedOnly.impactStage).toBe("APPROVED_ACTION");
    expect(approvedOnly.realisedImpactValue).toBeNull();
    expect(approvedOnly.estimatedOpportunityValue).toBe(50_000);

    const draftPo = evaluateRecommendationOutcome({
      recommendationType: "PURCHASE_ORDER",
      lifecycleStatus: "IN_PROGRESS",
      suggestedQty: 200,
      approvedQty: 200,
      editedQty: null,
      financialImpactAmount: 40_000,
      baselineAvailableQty: 20,
      baselineDailyDemand: 10,
      baselineUnitCost: 200,
      currencyCode: "INR",
      purchaseOrder: {
        status: "UNCONFIRMED",
        draftQty: 200,
        orderedQty: 200,
        confirmedQty: null,
        receivedQty: 0,
        cancelledQty: 0,
        expectedDeliveryDate: "2026-12-25T00:00:00.000Z",
        actualFinalReceiptAt: null,
        actualFirstReceiptAt: null,
      },
      stockTransfer: null,
      asOfDateIso: AS_OF,
    });
    expect(draftPo.impactStage).toBe("EXECUTED_ACTION");
    expect(draftPo.realisedImpactValue).toBeNull();
  });

  it("measures verified partial receipt with supplier delay and keeps unpriced receipts UNVERIFIED_IMPACT", () => {
    const delayedPartial = evaluateRecommendationOutcome({
      recommendationType: "PURCHASE_ORDER",
      lifecycleStatus: "IN_PROGRESS",
      suggestedQty: 200,
      approvedQty: 200,
      editedQty: null,
      financialImpactAmount: 40_000,
      baselineAvailableQty: 20,
      baselineDailyDemand: 10,
      baselineUnitCost: 200,
      currencyCode: "INR",
      purchaseOrder: {
        status: "PARTIALLY_RECEIVED",
        draftQty: 200,
        orderedQty: 200,
        confirmedQty: 200,
        receivedQty: 120,
        cancelledQty: 0,
        expectedDeliveryDate: "2026-12-10T00:00:00.000Z",
        actualFirstReceiptAt: "2026-12-14T10:00:00.000Z",
        actualFinalReceiptAt: null,
      },
      stockTransfer: null,
      asOfDateIso: AS_OF,
    });
    expect(delayedPartial.impactStage).toBe("REALISED_IMPACT");
    expect(delayedPartial.delayDays).toBe(4);
    expect(delayedPartial.realisedImpactValue).toBe(24_000);
    expect(
      delayedPartial.verificationWarnings.some(
        (w) => w.code === "SUPPLIER_DELIVERY_DELAY",
      ),
    ).toBe(true);

    const noCostReceipt = evaluateRecommendationOutcome({
      recommendationType: "PURCHASE_ORDER",
      lifecycleStatus: "COMPLETED",
      suggestedQty: 100,
      approvedQty: 100,
      editedQty: null,
      financialImpactAmount: null,
      baselineAvailableQty: 10,
      baselineDailyDemand: 5,
      baselineUnitCost: null,
      currencyCode: "INR",
      purchaseOrder: {
        status: "FULLY_RECEIVED",
        draftQty: 100,
        orderedQty: 100,
        confirmedQty: 100,
        receivedQty: 100,
        cancelledQty: 0,
        expectedDeliveryDate: "2026-12-15T00:00:00.000Z",
        actualFirstReceiptAt: "2026-12-15T09:00:00.000Z",
        actualFinalReceiptAt: "2026-12-15T09:00:00.000Z",
      },
      stockTransfer: null,
      asOfDateIso: AS_OF,
    });
    expect(noCostReceipt.impactStage).toBe("UNVERIFIED_IMPACT");
    expect(noCostReceipt.realisedImpactValue).toBeNull();
  });

  it("handles cancelled POs and transfer discrepancies honestly", () => {
    const cancelled = evaluateRecommendationOutcome({
      recommendationType: "PURCHASE_ORDER",
      lifecycleStatus: "EXPIRED",
      suggestedQty: 100,
      approvedQty: 100,
      editedQty: null,
      financialImpactAmount: 15_000,
      baselineAvailableQty: 5,
      baselineDailyDemand: 4,
      baselineUnitCost: 150,
      currencyCode: "INR",
      purchaseOrder: {
        status: "CANCELLED",
        draftQty: 100,
        orderedQty: 100,
        confirmedQty: 100,
        receivedQty: 0,
        cancelledQty: 100,
        expectedDeliveryDate: "2026-12-20T00:00:00.000Z",
        actualFirstReceiptAt: null,
        actualFinalReceiptAt: null,
      },
      stockTransfer: null,
      asOfDateIso: AS_OF,
    });
    expect(cancelled.impactStage).toBe("UNVERIFIED_IMPACT");
    expect(cancelled.finalExecutionStatus).toBe("PO_CANCELLED");
    expect(cancelled.realisedImpactValue).toBeNull();

    const transferDisc = evaluateRecommendationOutcome({
      recommendationType: "INTER_WAREHOUSE_TRANSFER",
      lifecycleStatus: "IN_PROGRESS",
      suggestedQty: 50,
      approvedQty: 50,
      editedQty: null,
      financialImpactAmount: 10_000,
      baselineAvailableQty: 10,
      baselineDailyDemand: 5,
      baselineUnitCost: 200,
      currencyCode: "INR",
      purchaseOrder: null,
      stockTransfer: {
        status: "DISCREPANCY",
        draftQty: 50,
        requestedQty: 50,
        shippedQty: 50,
        receivedQty: 40,
        damagedQty: 5,
        discrepancyQty: 10,
        expectedArrivalDate: "2026-12-16T00:00:00.000Z",
        actualArrivalDate: "2026-12-16T12:00:00.000Z",
      },
      asOfDateIso: AS_OF,
    });
    expect(transferDisc.impactStage).toBe("REALISED_IMPACT");
    expect(transferDisc.receivedQty).toBe(40);
    expect(transferDisc.realisedImpactValue).toBe(8_000); // Strictly accepted good units only
    expect(
      transferDisc.verificationWarnings.some(
        (w) => w.code === "TRANSFER_DISCREPANCY",
      ),
    ).toBe(true);
  });
});
