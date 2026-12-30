import { describe, expect, it } from "vitest";
import {
  buildCleanDemandSeries,
  calculateForecastWape,
  computeMovingAverageForecast,
  evaluateTimePhasedStockout,
  simulateHypotheticalScenario,
} from "./forecasting-stockout.js";

const AS_OF = "2026-12-17T12:00:00.000Z";

function makeDailyRows(
  daysCount: number,
  unitsByOffset: (daysAgo: number) => number,
  anchor = "2026-12-17",
) {
  const rows: Array<{ salesDate: string; unitsSold: number }> = [];
  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date(`${anchor}T00:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() - i);
    rows.push({
      salesDate: d.toISOString().slice(0, 10),
      unitsSold: unitsByOffset(i),
    });
  }
  return rows;
}

describe("Stage 8 forecasting & stockout intelligence deterministic engine", () => {
  it("buildCleanDemandSeries excludes cancelled orders, tracks returns separately, detects stockout suppression, and preserves missing dates", () => {
    const series = buildCleanDemandSeries({
      dailySalesRows: [
        { salesDate: "2026-12-14", unitsSold: 12 },
        { salesDate: "2026-12-15", unitsSold: 0 }, // overlaps zero-stock date -> suppressed
        { salesDate: "2026-12-16", unitsSold: 10 },
      ],
      salesOrders: [
        { orderDate: "2026-12-16", status: "CANCELLED", quantity: 999 },
        { orderDate: "2026-12-13", status: "CANCELED", quantity: 250 },
        { orderDate: "2026-12-17", status: "CONFIRMED", quantity: 14 },
      ],
      returns: [
        { returnDate: "2026-12-16", returnedQty: 3 },
        { returnDate: "2026-12-17", returnedQty: 4 },
      ],
      zeroStockDates: ["2026-12-15"],
      asOfDate: AS_OF,
      lookbackDays: 30,
    });

    // Missing dates before 2026-12-13 are not fabricated into 0 rows
    expect(series.observedDays).toBe(4); // Dec 14, 15, 16, 17 (Dec 13 had only a CANCELED order)
    expect(series.cancelledOrderCountExcluded).toBe(2);
    expect(series.grossUnitsSold).toBe(12 + 0 + 10 + 14);
    expect(series.returnedUnits).toBe(7);
    expect(series.netUnitsSold).toBe(12 + 0 + 7 + 10);
    expect(series.stockoutSuppressedDays).toBe(1);
    expect(
      series.warnings.some((w) => w.code === "STOCKOUT_SUPPRESSION_DETECTED"),
    ).toBe(true);
  });

  it("computeMovingAverageForecast calculates MA_7, MA_30, MA_60, MA_90 and WEIGHTED_MA accurately and refuses missing/invalid inputs", () => {
    // 90 consecutive days: first 60 days (offsets 89..30) = 5/day, next 23 days (offsets 29..7) = 10/day, last 7 days (offsets 6..0) = 20/day
    const series90 = buildCleanDemandSeries({
      dailySalesRows: makeDailyRows(90, (daysAgo) => {
        if (daysAgo <= 6) return 20;
        if (daysAgo <= 29) return 10;
        return 5;
      }),
      asOfDate: AS_OF,
      lookbackDays: 90,
    });

    // MA_7 = 20
    const ma7 = computeMovingAverageForecast({
      series: series90,
      method: "MA_7",
      asOfDate: AS_OF,
    });
    expect(ma7.expectedDailyQty).toBe(20);
    expect(ma7.proj7d).toBe(140);
    expect(ma7.proj15d).toBe(300);
    expect(ma7.proj30d).toBe(600);
    expect(ma7.proj60d).toBe(1200);
    expect(ma7.proj90d).toBe(1800);
    expect(ma7.confidenceStatus).toBe("AVAILABLE");

    // MA_30 = (7*20 + 23*10) / 30 = 370 / 30 = 12.3333
    const ma30 = computeMovingAverageForecast({
      series: series90,
      method: "MA_30",
      asOfDate: AS_OF,
    });
    expect(ma30.expectedDailyQty).toBe(12.3333);
    expect(ma30.confidenceStatus).toBe("AVAILABLE");

    // MA_60 = (370 + 30*5) / 60 = 520 / 60 = 8.6667
    const ma60 = computeMovingAverageForecast({
      series: series90,
      method: "MA_60",
      asOfDate: AS_OF,
    });
    expect(ma60.expectedDailyQty).toBe(8.6667);

    // MA_90 = (370 + 60*5) / 90 = 670 / 90 = 7.4444
    const ma90 = computeMovingAverageForecast({
      series: series90,
      method: "MA_90",
      asOfDate: AS_OF,
    });
    expect(ma90.expectedDailyQty).toBe(7.4444);

    // WEIGHTED_MA (0.5*20 + 0.3*12.3333 + 0.2*8.6667) = 10 + 3.69999 + 1.73334 = 15.4333
    const wma = computeMovingAverageForecast({
      series: series90,
      method: "WEIGHTED_MA",
      weights: { ma7Weight: 0.5, ma30Weight: 0.3, ma60Weight: 0.2 },
      asOfDate: AS_OF,
    });
    expect(wma.expectedDailyQty).toBe(15.4333);

    // Invalid weights sum !== 1 -> UNAVAILABLE + INVALID_WEIGHTED_MA_CONFIG
    const badWma = computeMovingAverageForecast({
      series: series90,
      method: "WEIGHTED_MA",
      weights: { ma7Weight: 0.5, ma30Weight: 0.4, ma60Weight: 0.4 },
      asOfDate: AS_OF,
    });
    expect(badWma.expectedDailyQty).toBeNull();
    expect(badWma.confidenceStatus).toBe("UNAVAILABLE");
    expect(
      badWma.warnings.some((w) => w.code === "INVALID_WEIGHTED_MA_CONFIG"),
    ).toBe(true);

    // Short 10-day series under MA_60 must NOT divide 10 days of units by 60 (keeps actual velocity 10/day + emits PARTIAL_WINDOW_SPAN & INSUFFICIENT_HISTORY)
    const series10 = buildCleanDemandSeries({
      dailySalesRows: makeDailyRows(10, () => 10),
      asOfDate: AS_OF,
      lookbackDays: 90,
    });
    const partialMa60 = computeMovingAverageForecast({
      series: series10,
      method: "MA_60",
      asOfDate: AS_OF,
    });
    expect(partialMa60.expectedDailyQty).toBe(10);
    expect(partialMa60.confidenceStatus).toBe("INSUFFICIENT_HISTORY");
    expect(
      partialMa60.warnings.some((w) => w.code === "PARTIAL_WINDOW_SPAN"),
    ).toBe(true);

    // Too few days (< 7) -> UNAVAILABLE, null rate
    const series3 = buildCleanDemandSeries({
      dailySalesRows: makeDailyRows(3, () => 15),
      asOfDate: AS_OF,
      lookbackDays: 30,
    });
    const unavail = computeMovingAverageForecast({
      series: series3,
      method: "MA_30",
      asOfDate: AS_OF,
    });
    expect(unavail.expectedDailyQty).toBeNull();
    expect(unavail.confidenceStatus).toBe("UNAVAILABLE");
  });

  it("calculateForecastWape computes accurate WAPE and excludes zero-denominator and empty cases cleanly", () => {
    const valid = calculateForecastWape([
      { forecastedQty: 12, actualQty: 10 },
      { forecastedQty: 16, actualQty: 20 },
      { forecastedQty: 14, actualQty: 10 },
    ]);
    // |10-12| + |20-16| + |10-14| = 2 + 4 + 4 = 10; actual total = 40; WAPE = 25%
    expect(valid.status).toBe("COMPUTED");
    expect(valid.wapePct).toBe(25);
    expect(valid.bias).toBe(2);

    const zeroActual = calculateForecastWape([
      { forecastedQty: 5, actualQty: 0 },
      { forecastedQty: 5, actualQty: 0 },
    ]);
    expect(zeroActual.status).toBe("EXCLUDED_ZERO_DENOMINATOR");
    expect(zeroActual.wapePct).toBeNull();
    expect(zeroActual.explanation).toContain("0");

    const empty = calculateForecastWape([]);
    expect(empty.status).toBe("INSUFFICIENT_DATA");
    expect(empty.wapePct).toBeNull();
  });

  it("evaluateTimePhasedStockout distinguishes simple cover from inbound receipts and classifies all 5 risk labels", () => {
    // CRITICAL: avail=30, daily=10, LT=10 -> runs out day 3 (2026-12-20) before earliest feasible replenishment (2026-12-27), with late PO arriving day 8
    const critical = evaluateTimePhasedStockout({
      availableQty: 30,
      forecastDailyDemand: 10,
      confidenceStatus: "AVAILABLE",
      supplierLeadTimeDays: 10,
      safetyStockDays: 5,
      planningHorizonDays: 30,
      highRiskBufferPct: 20,
      scheduledReceipts: [
        { refLabel: "PO-LATE", expectedDate: "2026-12-25", qty: 100 },
      ],
      asOfDate: AS_OF,
    });
    expect(critical.riskLabel).toBe("CRITICAL");
    expect(critical.simpleStockCoverDays).toBe(3);
    expect(critical.timePhasedStockoutDate).toBe("2026-12-20");
    expect(critical.daysUntilStockout).toBe(3);
    expect(critical.firstShortageBeforeInbound).toBe(true);

    // HIGH: avail=135, daily=10, LT=10, safety=2 -> ROP=120, buffer 20% => highRiskThresholdQty=144 -> avail <= 144 -> HIGH
    const high = evaluateTimePhasedStockout({
      availableQty: 135,
      forecastDailyDemand: 10,
      confidenceStatus: "AVAILABLE",
      supplierLeadTimeDays: 10,
      safetyStockDays: 2,
      planningHorizonDays: 30,
      highRiskBufferPct: 20,
      scheduledReceipts: [],
      asOfDate: AS_OF,
    });
    expect(high.riskLabel).toBe("HIGH");
    expect(high.reorderPointQty).toBe(120);
    expect(high.highRiskThresholdQty).toBe(144);

    // MEDIUM: avail=220, daily=10, LT=5, safety=2 -> ROP=70, highRisk=84 -> above 84 today, depletes day 22 within 30d horizon -> MEDIUM
    const medium = evaluateTimePhasedStockout({
      availableQty: 220,
      forecastDailyDemand: 10,
      confidenceStatus: "AVAILABLE",
      supplierLeadTimeDays: 5,
      safetyStockDays: 2,
      planningHorizonDays: 30,
      highRiskBufferPct: 20,
      scheduledReceipts: [],
      asOfDate: AS_OF,
    });
    expect(medium.riskLabel).toBe("MEDIUM");
    expect(medium.timePhasedStockoutDate).toBe("2027-01-08");
    expect(medium.daysUntilStockout).toBe(22);

    // HEALTHY despite low simple cover (5d) when confirmed PO arrives on day 2 with 500 units!
    const healthyInbound = evaluateTimePhasedStockout({
      availableQty: 50,
      forecastDailyDemand: 10,
      confidenceStatus: "AVAILABLE",
      supplierLeadTimeDays: 3,
      safetyStockDays: 1,
      planningHorizonDays: 30,
      highRiskBufferPct: 20,
      scheduledReceipts: [
        { refLabel: "PO-ON-TIME", expectedDate: "2026-12-19", qty: 500 },
      ],
      asOfDate: AS_OF,
    });
    expect(healthyInbound.simpleStockCoverDays).toBe(5);
    expect(healthyInbound.timePhasedStockoutDate).toBeNull();
    expect(healthyInbound.riskLabel).toBe("HEALTHY");

    // A missing supplier lead time only makes the reorder point unknowable.
    // Days of cover is still arithmetic, so the risk is still graded.
    // 80 units at 10/day = 8 days, inside twice the 5-day safety buffer.
    const missingLt = evaluateTimePhasedStockout({
      availableQty: 80,
      forecastDailyDemand: 10,
      confidenceStatus: "AVAILABLE",
      supplierLeadTimeDays: null,
      safetyStockDays: 5,
      planningHorizonDays: 30,
      highRiskBufferPct: 20,
      scheduledReceipts: [],
      asOfDate: AS_OF,
    });
    expect(missingLt.riskLabel).toBe("HIGH");
    expect(missingLt.simpleStockCoverDays).toBe(8);
    expect(missingLt.daysUntilStockout).toBe(8);
    // Still honest about what the missing supplier costs us.
    expect(missingLt.reorderPointQty).toBeNull();
    expect(missingLt.feasibleReplenishmentDate).toBeNull();
    expect(missingLt.thresholdExplanation).toContain("supplier lead time");
    expect(
      missingLt.warnings.some((w) => w.code === "MISSING_SUPPLIER_LEAD_TIME"),
    ).toBe(true);

    // Plenty of cover and no supplier: healthy, not unknown.
    const missingLtHealthy = evaluateTimePhasedStockout({
      availableQty: 900,
      forecastDailyDemand: 10,
      confidenceStatus: "AVAILABLE",
      supplierLeadTimeDays: null,
      safetyStockDays: 5,
      planningHorizonDays: 30,
      highRiskBufferPct: 20,
      scheduledReceipts: [],
      asOfDate: AS_OF,
    });
    expect(missingLtHealthy.riskLabel).toBe("HEALTHY");

    // Running out inside the safety buffer is critical, supplier or not.
    const missingLtCritical = evaluateTimePhasedStockout({
      availableQty: 20,
      forecastDailyDemand: 10,
      confidenceStatus: "AVAILABLE",
      supplierLeadTimeDays: null,
      safetyStockDays: 5,
      planningHorizonDays: 30,
      highRiskBufferPct: 20,
      scheduledReceipts: [],
      asOfDate: AS_OF,
    });
    expect(missingLtCritical.riskLabel).toBe("CRITICAL");
  });

  it("simulateHypotheticalScenario projects demand shocks and hypothetical inbound without persistence", () => {
    const baseInput = {
      availableQty: 30,
      forecastDailyDemand: 10,
      confidenceStatus: "AVAILABLE" as const,
      supplierLeadTimeDays: 10,
      safetyStockDays: 5,
      planningHorizonDays: 30,
      highRiskBufferPct: 20,
      scheduledReceipts: [],
      asOfDate: AS_OF,
    };

    const sim = simulateHypotheticalScenario(baseInput, {
      demandGrowthPct: 50, // 15/day
      hypotheticalInboundQty: 600,
      hypotheticalInboundDate: "2026-12-18", // Day 1 arrival keeps running stock > ROP!
    });

    expect(sim.isHypothetical).toBe(true);
    expect(sim.persistenceNotice).toContain("no forecasts");
    expect(sim.baseline.riskLabel).toBe("CRITICAL");
    expect(sim.simulated.forecastDailyDemand).toBe(15);
    expect(sim.simulated.timePhasedStockoutDate).toBeNull();
    expect(sim.simulated.riskLabel).toBe("HIGH"); // Day 0 avail (30) still <= simulated ROP (225)
  });
});
