import { describe, expect, it } from "vitest";
import { CALCULATION_ENGINE_VERSION } from "./constants.js";
import {
  calculateAvailableStock,
  calculateEligibleInbound,
  calculateExcessUnits,
  calculateExcessValue,
  calculateForecastDailyDemand,
  calculateHistoricalDailyDemand,
  calculateLeadTimeDemand,
  calculateNetPurchaseRequirement,
  calculateReorderPoint,
  calculateSafetyStock,
  calculateStockCover,
  calculateStockoutDate,
  calculateTargetStock,
} from "./inventory-calculations.js";

const AS_OF = "2026-12-17T12:00:00.000Z";

function make30DaySales(dailyUnits: number, days = 30) {
  const rows: Array<{ recordId: string; salesDate: string; unitsSold: number }> =
    [];
  for (let i = 0; i < days; i++) {
    const d = new Date("2026-12-17T00:00:00.000Z");
    d.setUTCDate(d.getUTCDate() - i);
    rows.push({
      recordId: `s-${String(i)}`,
      salesDate: d.toISOString(),
      unitsSold: dailyUnits,
    });
  }
  return rows;
}

describe("Stage 7 deterministic calculation engine (13 core functions)", () => {
  it("1. calculateAvailableStock preserves all 6 buckets, prevents double subtraction, and handles stale/negative/missing/conflict edges", () => {
    // Standard on-hand deduction keeping inTransit strictly separate
    const std = calculateAvailableStock({
      onHandQty: 120,
      reservedQty: 15,
      damagedQty: 5,
      blockedQty: 10,
      reportedAvailableQty: null,
      inTransitQty: 40,
      sourceIncludesReserved: true,
      sourceIncludesDamaged: true,
      sourceIncludesBlocked: true,
      snapshotAt: "2026-12-16T10:00:00.000Z",
      asOfDate: AS_OF,
      sourceRecordIds: ["snap-1"],
    });
    expect(std.status).toBe("COMPUTED");
    expect(std.value?.availableQty).toBe(90);
    expect(std.value?.inTransitQty).toBe(40);
    expect(std.formulaVersion).toBe(CALCULATION_ENGINE_VERSION);
    expect(std.sourceRecords.snapshots).toEqual(["snap-1"]);

    // Source already excludes reserved/damaged/blocked -> no double subtraction
    const noDoubleSub = calculateAvailableStock({
      onHandQty: 100,
      reservedQty: 20,
      damagedQty: 5,
      blockedQty: 5,
      reportedAvailableQty: null,
      inTransitQty: 10,
      sourceIncludesReserved: false,
      sourceIncludesDamaged: false,
      sourceIncludesBlocked: false,
      asOfDate: AS_OF,
    });
    expect(noDoubleSub.value?.availableQty).toBe(100);
    expect(noDoubleSub.value?.reservedQty).toBe(20);

    // Source provides already-netted reportedAvailableQty alongside onHand & reserved
    const reportedClean = calculateAvailableStock({
      onHandQty: 100,
      reservedQty: 15,
      damagedQty: null,
      blockedQty: null,
      reportedAvailableQty: 85,
      inTransitQty: 25,
      reportedAvailableAlreadyExcludesUnavailable: true,
      asOfDate: AS_OF,
    });
    expect(reportedClean.value?.availableQty).toBe(85);
    expect(reportedClean.status).toBe("COMPUTED");

    // Negative correction clamping & warning
    const negCorr = calculateAvailableStock({
      onHandQty: 15,
      reservedQty: 0,
      damagedQty: 0,
      blockedQty: 0,
      reportedAvailableQty: 15,
      inTransitQty: null,
      signedCorrectionQty: -25,
      asOfDate: AS_OF,
    });
    expect(negCorr.value?.availableQty).toBe(0);
    expect(negCorr.status).toBe("LOW_CONFIDENCE");
    expect(
      negCorr.warnings.some((w) => w.code === "NEGATIVE_CORRECTION_EXCEEDED_STOCK"),
    ).toBe(true);

    // Stale snapshot warning & status
    const stale = calculateAvailableStock({
      onHandQty: 60,
      reservedQty: 0,
      damagedQty: 0,
      blockedQty: 0,
      reportedAvailableQty: 60,
      inTransitQty: null,
      snapshotAt: "2026-12-01T00:00:00.000Z",
      staleAfterDays: 7,
      asOfDate: AS_OF,
    });
    expect(stale.status).toBe("STALE");
    expect(stale.value?.isStale).toBe(true);
    expect(stale.value?.ageDays).toBe(16);

    // Missing both available and onHand -> UNAVAILABLE, never 0
    const missing = calculateAvailableStock({
      onHandQty: null,
      reservedQty: null,
      damagedQty: null,
      blockedQty: null,
      reportedAvailableQty: null,
      inTransitQty: 15,
      asOfDate: AS_OF,
    });
    expect(missing.status).toBe("UNAVAILABLE");
    expect(missing.value).toBeNull();

    // Unresolved source conflict -> UNAVAILABLE
    const conflict = calculateAvailableStock({
      onHandQty: 100,
      reservedQty: 0,
      damagedQty: 0,
      blockedQty: 0,
      reportedAvailableQty: 100,
      inTransitQty: null,
      hasUnresolvedConflict: true,
      asOfDate: AS_OF,
    });
    expect(conflict.status).toBe("UNAVAILABLE");
    expect(conflict.value).toBeNull();
  });

  it("2. calculateEligibleInbound excludes UNCONFIRMED/CANCELLED/FULLY_RECEIVED POs and prevents double counting", () => {
    const res = calculateEligibleInbound({
      asOfDate: AS_OF,
      purchaseOrderLines: [
        {
          poLineId: "po1",
          poNumber: "PO-CONF",
          status: "CONFIRMED",
          orderedQty: 100,
          receivedQty: 30,
          cancelledQty: 10,
          expectedDeliveryDate: "2026-12-22",
        },
        {
          poLineId: "po2",
          poNumber: "PO-PART",
          status: "PARTIALLY_RECEIVED",
          orderedQty: 50,
          receivedQty: 20,
          cancelledQty: 0,
          expectedDeliveryDate: "2026-12-25",
        },
        {
          poLineId: "po3",
          poNumber: "PO-UNCONF",
          status: "UNCONFIRMED",
          orderedQty: 500,
          receivedQty: 0,
          cancelledQty: 0,
          expectedDeliveryDate: "2026-12-20",
        },
        {
          poLineId: "po4",
          poNumber: "PO-CANC",
          status: "CANCELLED",
          orderedQty: 80,
          receivedQty: 0,
          cancelledQty: 80,
          expectedDeliveryDate: null,
        },
        {
          poLineId: "po5",
          poNumber: "PO-DUP",
          status: "CONFIRMED",
          orderedQty: 80,
          receivedQty: 0,
          cancelledQty: 0,
          expectedDeliveryDate: "2026-12-21",
          alreadyReflectedInStock: true,
        },
      ],
      transferLines: [
        {
          transferItemId: "tr1",
          transferNumber: "TR-INTRANSIT",
          status: "IN_TRANSIT",
          requestedQty: 40,
          shippedQty: 35,
          receivedQty: 10,
          expectedArrivalDate: "2026-12-19",
        },
        {
          transferItemId: "tr2",
          transferNumber: "TR-REC",
          status: "RECEIVED",
          requestedQty: 40,
          shippedQty: 40,
          receivedQty: 40,
          expectedArrivalDate: "2026-12-16",
        },
      ],
    });

    expect(res.value?.poInboundQty).toBe(90); // 60 + 30
    expect(res.value?.transferInboundQty).toBe(25); // 35 - 10
    expect(res.value?.totalEligibleInboundQty).toBe(115);
    expect(res.value?.unconfirmedPoQty).toBe(500);
    expect(res.value?.scheduledArrivals[0]?.label).toBe("TR-INTRANSIT");
  });

  it("3 & 4. calculateHistoricalDailyDemand & calculateForecastDailyDemand handle returns, zero demand, missing history, and weighting", () => {
    // 15 days * 12 = 180 gross - 30 returns = 150 / 30 days = 5 units/day
    const hist = calculateHistoricalDailyDemand({
      dailySales: make30DaySales(12, 15),
      returns: [
        {
          returnId: "ret-1",
          returnDate: "2026-12-15",
          returnedQty: 30,
          deductFromDemand: true,
        },
      ],
      asOfDate: AS_OF,
      lookbackDays: 30,
    });
    expect(hist.status).toBe("COMPUTED");
    expect(hist.value?.grossUnitsSold).toBe(180);
    expect(hist.value?.returnedUnitsDeducted).toBe(30);
    expect(hist.value?.dailyDemand).toBe(5);

    const forecastTrailing = calculateForecastDailyDemand({
      historical: hist,
      method: "TRAILING_MEAN",
      seasonalityFactor: 1.2,
      asOfDate: AS_OF,
    });
    expect(forecastTrailing.value?.dailyDemand).toBe(6);

    const forecastWeighted = calculateForecastDailyDemand({
      historical: hist,
      method: "WEIGHTED_RECENT_MEAN",
      recent7DayDailyDemand: 10,
      recentWeight: 0.6,
      asOfDate: AS_OF,
    });
    // 0.6 * 10 + 0.4 * 5 = 8
    expect(forecastWeighted.value?.dailyDemand).toBe(8);

    // Missing history (<7 days) -> UNAVAILABLE, forecast refuses to guess
    const shortHist = calculateHistoricalDailyDemand({
      dailySales: make30DaySales(10, 4),
      asOfDate: AS_OF,
    });
    expect(shortHist.status).toBe("UNAVAILABLE");
    expect(shortHist.value).toBeNull();
    const noForecast = calculateForecastDailyDemand({
      historical: shortHist,
      asOfDate: AS_OF,
    });
    expect(noForecast.status).toBe("UNAVAILABLE");
    expect(noForecast.value).toBeNull();

    // Insufficient warning (10 days) -> INSUFFICIENT_HISTORY
    const mediumHist = calculateHistoricalDailyDemand({
      dailySales: make30DaySales(14, 10),
      historyStartDate: "2026-12-04",
      asOfDate: AS_OF,
    });
    expect(mediumHist.status).toBe("INSUFFICIENT_HISTORY");
    expect(mediumHist.value?.dailyDemand).toBe(10); // 140 / 14

    // Returns exceeding sales -> NEGATIVE_NET_DEMAND clamped to 0
    const negHist = calculateHistoricalDailyDemand({
      dailySales: make30DaySales(2, 20), // 40
      returns: [{ returnDate: "2026-12-16", returnedQty: 60 }],
      asOfDate: AS_OF,
    });
    expect(negHist.status).toBe("LOW_CONFIDENCE");
    expect(negHist.value?.dailyDemand).toBe(0);
    expect(negHist.warnings.some((w) => w.code === "NEGATIVE_NET_DEMAND")).toBe(
      true,
    );

    // Verified zero demand over 30 days -> ZERO_DEMAND
    const zeroHist = calculateHistoricalDailyDemand({
      dailySales: make30DaySales(0, 30),
      asOfDate: AS_OF,
    });
    expect(zeroHist.status).toBe("ZERO_DEMAND");
    expect(zeroHist.value?.dailyDemand).toBe(0);
  });

  it("5–13. computes safety stock, non-infinite stock cover, LTD, ROP, target stock, net purchase req, partial stockout, excess units & value", () => {
    const avail = calculateAvailableStock({
      onHandQty: 65,
      reservedQty: 15,
      damagedQty: 0,
      blockedQty: 0,
      reportedAvailableQty: null,
      inTransitQty: null,
      asOfDate: AS_OF,
    });
    expect(avail.value?.availableQty).toBe(50);

    const hist = calculateHistoricalDailyDemand({
      dailySales: make30DaySales(6, 30),
      asOfDate: AS_OF,
    });
    const forecast = calculateForecastDailyDemand({
      historical: hist,
      asOfDate: AS_OF,
    });
    expect(forecast.value?.dailyDemand).toBe(6);

    // 5. Safety stock (6/day * 7 days = 42)
    const safety = calculateSafetyStock({
      forecast,
      method: "DAYS_OF_COVER",
      safetyStockDays: 7,
      asOfDate: AS_OF,
    });
    expect(safety.value?.units).toBe(42);

    // Statistical safety stock explicitly returns UNAVAILABLE instead of pretending
    const statSafety = calculateSafetyStock({
      forecast,
      method: "STATISTICAL_SERVICE_LEVEL",
      safetyStockDays: null,
      asOfDate: AS_OF,
    });
    expect(statSafety.status).toBe("UNAVAILABLE");
    expect(statSafety.value).toBeNull();

    // 6. Stock cover (50 / 6 = 8.3333 days) & zero-demand non-infinite cover check
    const cover = calculateStockCover({
      availableStock: avail,
      forecast,
      asOfDate: AS_OF,
    });
    expect(cover.value?.coverDays).toBe(8.3333);

    const zeroForecast = calculateForecastDailyDemand({
      historical: calculateHistoricalDailyDemand({
        dailySales: make30DaySales(0, 30),
        asOfDate: AS_OF,
      }),
      asOfDate: AS_OF,
    });
    const zeroCover = calculateStockCover({
      availableStock: avail,
      forecast: zeroForecast,
      asOfDate: AS_OF,
    });
    expect(zeroCover.status).toBe("ZERO_DEMAND");
    expect(zeroCover.value?.coverDays).toBeNull();

    // 7. Lead-time demand (6/day * 10 days = 60) & missing lead time check
    const ltd = calculateLeadTimeDemand({
      forecast,
      supplierLeadTimeDays: 10,
      asOfDate: AS_OF,
    });
    expect(ltd.value).toBe(60);

    const missingLtd = calculateLeadTimeDemand({
      forecast,
      supplierLeadTimeDays: null,
      asOfDate: AS_OF,
    });
    expect(missingLtd.status).toBe("UNAVAILABLE");
    expect(missingLtd.value).toBeNull();

    // 8. Reorder point (60 + 42 = 102)
    const rop = calculateReorderPoint({
      leadTimeDemand: ltd,
      safetyStock: safety,
      asOfDate: AS_OF,
    });
    expect(rop.value).toBe(102);

    // 9. Target stock (6 * (10 + 7) + 42 = 144)
    const target = calculateTargetStock({
      forecast,
      supplierLeadTimeDays: 10,
      reviewPeriodDays: 7,
      safetyStock: safety,
      asOfDate: AS_OF,
    });
    expect(target.value).toBe(144);

    // 10. Net purchase requirement (max(0, 144 - 50 - 30 - 10) = 54)
    const inbound = calculateEligibleInbound({
      asOfDate: AS_OF,
      purchaseOrderLines: [
        {
          poLineId: "po1",
          poNumber: "PO-1",
          status: "CONFIRMED",
          orderedQty: 30,
          receivedQty: 0,
          cancelledQty: 0,
          expectedDeliveryDate: "2026-12-28",
        },
      ],
      transferLines: [],
    });
    const netReq = calculateNetPurchaseRequirement({
      targetStock: target,
      availableStock: avail,
      eligibleInbound: inbound,
      otherApprovedIncomingSupplyNotInStock: 10,
      asOfDate: AS_OF,
    });
    expect(netReq.value?.recommendedOrderQty).toBe(54);

    // 11. Partial stockout detection: available 50 / 6 = 8 whole days -> 2026-12-25, PO arrives 2026-12-28 -> 3-day gap!
    const stockout = calculateStockoutDate({
      availableStock: avail,
      forecast,
      eligibleInbound: inbound,
      asOfDate: AS_OF,
    });
    expect(stockout.value?.hasPartialStockout).toBe(true);
    expect(stockout.value?.stockoutDate).toBe("2026-12-25");
    expect(stockout.value?.gapWindows).toEqual([
      {
        stockoutStartDate: "2026-12-25",
        resumedAtDate: "2026-12-28",
        uncoveredDays: 3,
      },
    ]);

    // 12 & 13. Excess units & value (with verified cost vs missing cost)
    const surplusAvail = calculateAvailableStock({
      onHandQty: 240,
      reservedQty: 0,
      damagedQty: 0,
      blockedQty: 0,
      reportedAvailableQty: 240,
      inTransitQty: null,
      asOfDate: AS_OF,
    });
    const excessUnits = calculateExcessUnits({
      availableStock: surplusAvail,
      targetStock: target,
      asOfDate: AS_OF,
    });
    expect(excessUnits.value).toBe(96); // 240 - 144

    const excessValue = calculateExcessValue({
      excessUnits,
      unitCost: 150.5,
      costBasis: "SKU_UNIT_COST",
      currencyCode: "INR",
      asOfDate: AS_OF,
    });
    expect(excessValue.value?.amount).toBe(14448); // 96 * 150.5

    const noCostValue = calculateExcessValue({
      excessUnits,
      unitCost: null,
      costBasis: null,
      asOfDate: AS_OF,
    });
    expect(noCostValue.status).toBe("UNAVAILABLE");
    expect(noCostValue.value).toBeNull();
  });
});
