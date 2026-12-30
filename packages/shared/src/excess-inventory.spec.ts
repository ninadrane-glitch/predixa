import { describe, expect, it } from "vitest";
import { analyzeExcessPosition } from "./excess-inventory.js";

const AS_OF = "2026-12-17T12:00:00.000Z";

describe("Stage 11 deterministic excess & slow-moving inventory engine", () => {
  it("distinguishes missing sales history from verified 0-demand non-moving stock and preserves null cost honesty", () => {
    const missingHist = analyzeExcessPosition({
      skuId: "s1",
      skuCode: "NEW-SKU",
      warehouseId: "w1",
      warehouseCode: "BLR-01",
      availableQty: 200,
      onHandQty: 200,
      targetStockQty: null,
      stockCoverDays: null,
      forecastDailyDemand: null,
      forecastConfidenceStatus: "UNAVAILABLE",
      observedSalesDaysCount: 3,
      minHistoryDaysForForecast: 14,
      unitsSoldInWindow: 0,
      slowMovingWindowDays: 60,
      excessCoverDaysThreshold: 90,
      recentDailyDemand: null,
      priorDailyDemand: null,
      lastSaleDate: null,
      lastReceiptDate: "2026-10-01",
      lastMovementDate: null,
      unitCost: 150,
      costBasis: "SKU_LATEST_COST",
      sellingPrice: 399,
      currencyCode: "INR",
      openUnconfirmedPoQty: 0,
      openConfirmedPoQty: 0,
      otherWarehouseShortageCount: 0,
      sourceRecords: {},
      asOfDate: AS_OF,
    });
    expect(missingHist.classification).toBe("MISSING_SALES_HISTORY");
    expect(missingHist.isNonMoving).toBe(false);
    expect(missingHist.excessUnits).toBeNull();
    expect(
      missingHist.warnings.some(
        (w) => w.code === "MISSING_OR_INSUFFICIENT_SALES_HISTORY",
      ),
    ).toBe(true);

    // Verified 60d coverage with 0 sales + missing unit cost -> NON_MOVING with numeric excessUnits & null excessValueAmount
    const verifiedNonMovingNoCost = analyzeExcessPosition({
      skuId: "s2",
      skuCode: "DEAD-SKU",
      warehouseId: "w1",
      warehouseCode: "BLR-01",
      availableQty: 140,
      onHandQty: 150,
      targetStockQty: 0,
      stockCoverDays: null,
      forecastDailyDemand: 0,
      forecastConfidenceStatus: "AVAILABLE",
      observedSalesDaysCount: 60,
      minHistoryDaysForForecast: 14,
      unitsSoldInWindow: 0,
      slowMovingWindowDays: 60,
      excessCoverDaysThreshold: 90,
      recentDailyDemand: 0,
      priorDailyDemand: 0,
      lastSaleDate: null,
      lastReceiptDate: "2026-08-01", // > 90 days ago
      lastMovementDate: null,
      unitCost: null,
      costBasis: null,
      sellingPrice: null,
      currencyCode: "INR",
      openUnconfirmedPoQty: 50,
      openConfirmedPoQty: 0,
      otherWarehouseShortageCount: 1,
      sourceRecords: {},
      asOfDate: AS_OF,
    });

    expect(verifiedNonMovingNoCost.classification).toBe("NON_MOVING");
    expect(verifiedNonMovingNoCost.isNonMoving).toBe(true);
    expect(verifiedNonMovingNoCost.excessUnits).toBe(140);
    expect(verifiedNonMovingNoCost.excessValueAmount).toBeNull();
    expect(verifiedNonMovingNoCost.availableInventoryValue).toBeNull();
    expect(verifiedNonMovingNoCost.ageBucket).toBe("90+ days");
    expect(
      verifiedNonMovingNoCost.warnings.some(
        (w) => w.code === "MISSING_UNIT_COST",
      ),
    ).toBe(true);
    expect(
      verifiedNonMovingNoCost.suggestedActions.map((a) => a.actionType),
    ).toContain("INVESTIGATE_OBSOLETE_STOCK");
    expect(
      verifiedNonMovingNoCost.suggestedActions.map((a) => a.actionType),
    ).toContain("STOP_OR_REDUCE_PURCHASING");
    expect(
      verifiedNonMovingNoCost.suggestedActions.map((a) => a.actionType),
    ).toContain("CONSIDER_WAREHOUSE_TRANSFER");
  });

  it("computes verified excess value, declining demand, and inventory value across selected bases", () => {
    const excessCosted = analyzeExcessPosition({
      skuId: "s3",
      skuCode: "EX-SKU",
      warehouseId: "w1",
      warehouseCode: "MUM-01",
      availableQty: 500,
      onHandQty: 550,
      targetStockQty: 200,
      stockCoverDays: 125, // > 90 -> high cover + slow moving
      forecastDailyDemand: 4,
      forecastConfidenceStatus: "AVAILABLE",
      observedSalesDaysCount: 60,
      minHistoryDaysForForecast: 14,
      unitsSoldInWindow: 240,
      slowMovingWindowDays: 60,
      excessCoverDaysThreshold: 90,
      recentDailyDemand: 3, // -50% vs prior 6
      priorDailyDemand: 6,
      lastSaleDate: "2026-12-16",
      lastReceiptDate: "2026-11-05", // 42d ago -> 31-60 days
      lastMovementDate: null,
      unitCost: 120,
      costBasis: "WEIGHTED_AVG_PO_COST",
      sellingPrice: 450,
      currencyCode: "INR",
      openUnconfirmedPoQty: 0,
      openConfirmedPoQty: 0,
      otherWarehouseShortageCount: 0,
      sourceRecords: {},
      asOfDate: AS_OF,
    });

    expect(excessCosted.excessUnits).toBe(300);
    expect(excessCosted.excessValueAmount).toBe(36000); // 300 * 120
    expect(excessCosted.availableInventoryValue).toBe(60000); // 500 * 120
    expect(excessCosted.onHandInventoryValue).toBe(66000); // 550 * 120
    expect(excessCosted.isDecliningDemand).toBe(true);
    expect(excessCosted.demandTrendPct).toBe(-50);
    expect(excessCosted.ageBucket).toBe("31-60 days");
    expect(excessCosted.ageBasis).toBe("LAST_RECEIPT_AGE");
    expect(excessCosted.suggestedActions.map((a) => a.actionType)).toContain(
      "REVIEW_DEMAND",
    );
    expect(excessCosted.suggestedActions.map((a) => a.actionType)).toContain(
      "REVIEW_PRICING_OR_PROMOTIONS",
    );
  });
});
