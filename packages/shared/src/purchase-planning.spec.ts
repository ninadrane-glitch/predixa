import { describe, expect, it } from "vitest";
import {
  applySupplierOrderConstraints,
  evaluateSupplierPurchaseOption,
  selectPreferredSupplierCandidate,
} from "./purchase-planning.js";

const AS_OF = "2026-12-17T12:00:00.000Z";

describe("Stage 10 deterministic purchase planning engine", () => {
  it("applySupplierOrderConstraints bumps upward cleanly through MOQ, order multiple, and MOV without inventing missing cost", () => {
    const zero = applySupplierOrderConstraints({
      netRequirementQty: 0,
      moqUnits: 50,
      orderMultiple: 25,
      minOrderValue: 5000,
      unitCost: 100,
      currencyCode: "INR",
    });
    expect(zero.suggestedQty).toBe(0);

    // 43 -> MOQ 50 -> Multiple 15 gives 60 -> MOV 7000 @ 100/u needs 70 -> re-align multiple 15 gives 75 (INR 7,500)
    const stacked = applySupplierOrderConstraints({
      netRequirementQty: 43,
      moqUnits: 50,
      orderMultiple: 15,
      minOrderValue: 7000,
      unitCost: 100,
      currencyCode: "INR",
    });
    expect(stacked.baseNetRequirementQty).toBe(43);
    expect(stacked.suggestedQty).toBe(75);
    expect(stacked.estimatedPurchaseValue).toBe(7500);
    expect(stacked.adjustmentSteps.length).toBeGreaterThanOrEqual(4);

    // Missing unit cost with MOV must warn and NOT fabricate price
    const noCost = applySupplierOrderConstraints({
      netRequirementQty: 22,
      moqUnits: 30,
      orderMultiple: 10,
      minOrderValue: 10000,
      unitCost: null,
      currencyCode: "INR",
    });
    expect(noCost.suggestedQty).toBe(30);
    expect(noCost.estimatedPurchaseValue).toBeNull();
    expect(
      noCost.warnings.some((w) => w.code === "MOV_UNVERIFIED_MISSING_COST"),
    ).toBe(true);
  });

  it("evaluateSupplierPurchaseOption & selectPreferredSupplierCandidate never pick suppliers using missing lead times or missing costs", () => {
    // target (8d LT + 2d review)*10 + 50 safety = 150. avail=30, eligibleInboundPo=40, eligibleInboundTransfer=20 -> baseNet = 150 - 30 - 40 - 20 = 60
    const optValid = evaluateSupplierPurchaseOption({
      supplierId: "sup-b",
      supplierCode: "SUP-B",
      supplierName: "Verified Supplier B",
      supplierSkuId: "ss-b",
      isPrimary: false,
      leadTimeDays: 8,
      actualAvgLeadTimeDays: 8.5,
      actualReceiptSamplesCount: 4,
      delayedOpenPoCount: 0,
      unitCost: 120,
      currencyCode: "INR",
      moqUnits: 50,
      orderMultiple: 25,
      minOrderValue: null,
      availableQty: 30,
      eligibleInboundPoQty: 40,
      eligibleInboundTransferQty: 20,
      forecastDailyDemand: 10,
      safetyStockQty: 50,
      reviewPeriodDays: 2,
      projectedStockoutDate: "2026-12-27",
      asOfDate: AS_OF,
    });

    expect(optValid.targetStockQty).toBe(150);
    expect(optValid.baseNetRequirementQty).toBe(60);
    expect(optValid.suggestedQty).toBe(75); // rounded UP to multiple of 25
    expect(optValid.estimatedPurchaseValue).toBe(9000);
    expect(optValid.expectedArrivalDate).toBe("2026-12-25");
    expect(optValid.arrivesBeforeStockout).toBe(true);

    // Primary supplier missing lead time & cost must NOT beat verified supplier even with isPrimary=true
    const optMissing = evaluateSupplierPurchaseOption({
      supplierId: "sup-a",
      supplierCode: "SUP-A",
      supplierName: "Incomplete Primary A",
      supplierSkuId: "ss-a",
      isPrimary: true,
      leadTimeDays: null,
      actualAvgLeadTimeDays: null,
      actualReceiptSamplesCount: 0,
      delayedOpenPoCount: 1,
      unitCost: null,
      currencyCode: "INR",
      moqUnits: 20,
      orderMultiple: null,
      minOrderValue: null,
      availableQty: 30,
      eligibleInboundPoQty: 40,
      eligibleInboundTransferQty: 20,
      forecastDailyDemand: 10,
      safetyStockQty: 50,
      reviewPeriodDays: 2,
      projectedStockoutDate: "2026-12-27",
      asOfDate: AS_OF,
    });
    expect(optMissing.targetStockQty).toBeNull();
    expect(optMissing.suggestedQty).toBeNull();

    const winner = selectPreferredSupplierCandidate([optMissing, optValid]);
    expect(winner?.supplierId).toBe("sup-b");
  });
});
