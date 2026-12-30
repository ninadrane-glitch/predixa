import { describe, expect, it } from "vitest";
import {
  buildRecommendationIssueKey,
  computeDeterministicPriority,
  computeEvidenceFingerprint,
} from "./recommendations-engine.js";

describe("Stage 12 deterministic recommendation priority & deduplication helpers", () => {
  it("computes CRITICAL score transparently from urgency, feasibility, exposure, and velocity", () => {
    const res = computeDeterministicPriority({
      type: "STOCKOUT_RISK",
      daysUntilStockout: 0,
      leadTimeDays: 10,
      planningHorizonDays: 30,
      isFeasible: true,
      verifiedFinancialExposure: 120_000,
      dailyDemand: 25,
      currencyCode: "INR",
    });

    // 40 + 20 + 25 + 15 = 100
    expect(res.priorityScore).toBe(100);
    expect(res.priorityBand).toBe("CRITICAL");
    expect(res.priorityReason).toContain("Urgency 40/40");
    expect(res.priorityReason).toContain("Feasibility 20/20");
    expect(res.priorityReason).toContain("Exposure 25/25");
    expect(res.priorityReason).toContain("15/15");
  });

  it("forces financial exposure component to 0 when verified unit cost / exposure is missing", () => {
    const res = computeDeterministicPriority({
      type: "EXCESS_INVENTORY",
      daysUntilStockout: null,
      leadTimeDays: null,
      planningHorizonDays: 30,
      isFeasible: true,
      verifiedFinancialExposure: null,
      dailyDemand: 1.5,
      currencyCode: "INR",
      isNonMoving: false,
    });

    // 15 + 20 + 0 + 7 = 42
    expect(res.priorityScore).toBe(42);
    expect(res.priorityBand).toBe("MEDIUM");
    expect(res.priorityReason).toContain(
      "Exposure 0/25 (verified value unavailable)",
    );
  });

  it("assigns INFO band and non-actionable weights to MONITOR_NO_ACTION", () => {
    const res = computeDeterministicPriority({
      type: "MONITOR_NO_ACTION",
      daysUntilStockout: null,
      leadTimeDays: 7,
      planningHorizonDays: 30,
      isFeasible: true,
      verifiedFinancialExposure: 50_000,
      dailyDemand: 10,
      currencyCode: "INR",
    });

    expect(res.priorityBand).toBe("INFO");
    expect(res.priorityScore).toBe(25); // 4 + 0 + 20 + 1
  });

  it("generates order-independent canonical issueKeys and stable evidence fingerprints", () => {
    const key1 = buildRecommendationIssueKey({
      type: "INTER_WAREHOUSE_TRANSFER",
      skuId: "sku-1",
      sourceWarehouseId: "wh-blr",
      warehouseId: "wh-mum",
    });
    expect(key1).toBe("TRANSFER:sku-1:wh-blr:wh-mum");

    const fpA = computeEvidenceFingerprint({
      recommendedQty: 40,
      financialImpactAmount: 12_000,
      priorityScore: 76,
      currentCondition: "Stock cover 4d",
      recommendedAction: "Order 40 units",
      inputs: { b: 2, a: 1 },
    });
    const fpB = computeEvidenceFingerprint({
      recommendedQty: 40,
      financialImpactAmount: 12_000,
      priorityScore: 76,
      currentCondition: "Stock cover 4d",
      recommendedAction: "Order 40 units",
      inputs: { a: 1, b: 2 },
    });
    const fpC = computeEvidenceFingerprint({
      recommendedQty: 60,
      financialImpactAmount: 12_000,
      priorityScore: 76,
      currentCondition: "Stock cover 4d",
      recommendedAction: "Order 60 units",
      inputs: { a: 1, b: 2 },
    });

    expect(fpA).toBe(fpB);
    expect(fpA).not.toBe(fpC);
  });
});
