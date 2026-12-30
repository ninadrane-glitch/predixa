import { CALCULATION_ENGINE_VERSION } from "./constants.js";
import type {
  ConfidenceStatus,
  ForecastAccuracyStatus,
  ForecastMethodCode,
  StockoutRiskLabel,
} from "./enums.js";
import type { CalculationWarning } from "./inventory-calculations.js";
import type {
  StockoutProjectionPoint,
  WeightedForecastWeights,
} from "./types.js";

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function parseDay(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
}

function addDays(baseIso: string, days: number): string {
  const d = parseDay(baseIso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function diffDays(startIso: string, endIso: string): number {
  return Math.round(
    (parseDay(endIso).getTime() - parseDay(startIso).getTime()) / 86_400_000,
  );
}

export const DEFAULT_WEIGHTED_FORECAST_WEIGHTS: WeightedForecastWeights = {
  ma7Weight: 0.5,
  ma30Weight: 0.3,
  ma60Weight: 0.2,
};

/**
 * The share of days in the window that must carry a sale for the average to
 * count as a confident read. Below this the demand is intermittent and the
 * daily figure, while still the best estimate, is reported as low confidence.
 */
export const DEMAND_COVERAGE_CONFIDENT = 0.6;

export interface CleanDemandSeriesInput {
  dailySalesRows: Array<{ salesDate: string; unitsSold: number }>;
  salesOrders?: Array<{
    orderDate: string;
    status: string;
    quantity: number;
  }>;
  returns?: Array<{ returnDate: string; returnedQty: number }>;
  /** Calendar dates (YYYY-MM-DD) where available or on-hand stock was known to be 0. */
  zeroStockDates?: string[];
  asOfDate: string;
  lookbackDays?: number;
}

export interface CleanDemandDayEntry {
  date: string;
  grossUnits: number;
  returnedUnits: number;
  netUnits: number;
  isStockoutSuppressed: boolean;
}

export interface CleanDemandSeriesOutput {
  entries: CleanDemandDayEntry[];
  earliestRecordedDate: string | null;
  latestRecordedDate: string | null;
  observedDays: number;
  cancelledOrderCountExcluded: number;
  grossUnitsSold: number;
  returnedUnits: number;
  netUnitsSold: number;
  stockoutSuppressedDays: number;
  warnings: CalculationWarning[];
}

const CANCELLED_ORDER_STATUSES = new Set([
  "CANCELLED",
  "CANCELED",
  "VOID",
  "REJECTED",
]);

/**
 * Builds an auditable daily demand series:
 * - Excludes cancelled sales orders cleanly
 * - Tracks gross sales and returns separately
 * - Detects zero/low-sales days overlapping zero-stock snapshots (stockout suppression)
 * - Does not treat missing calendar dates as zero demand
 */
export function buildCleanDemandSeries(
  input: CleanDemandSeriesInput,
): CleanDemandSeriesOutput {
  const asOfDay = input.asOfDate.slice(0, 10);
  const lookbackDays = input.lookbackDays ?? 90;
  const startDay = addDays(asOfDay, -(lookbackDays - 1));
  const warnings: CalculationWarning[] = [];

  const byDate = new Map<
    string,
    { grossUnits: number; returnedUnits: number; hasSalesRecord: boolean }
  >();

  for (const row of input.dailySalesRows) {
    const day = row.salesDate.slice(0, 10);
    if (day < startDay || day > asOfDay) continue;
    const prev = byDate.get(day) ?? {
      grossUnits: 0,
      returnedUnits: 0,
      hasSalesRecord: false,
    };
    prev.grossUnits += Math.max(0, row.unitsSold);
    prev.hasSalesRecord = true;
    byDate.set(day, prev);
  }

  let cancelledOrderCountExcluded = 0;
  for (const order of input.salesOrders ?? []) {
    const day = order.orderDate.slice(0, 10);
    if (day < startDay || day > asOfDay) continue;
    if (CANCELLED_ORDER_STATUSES.has(order.status.trim().toUpperCase())) {
      cancelledOrderCountExcluded++;
      continue;
    }
    // Only fill order lines on dates not already populated by SalesDaily to prevent double-counting.
    const existing = byDate.get(day);
    if (existing?.hasSalesRecord) {
      continue;
    }
    const prev = existing ?? {
      grossUnits: 0,
      returnedUnits: 0,
      hasSalesRecord: false,
    };
    prev.grossUnits += Math.max(0, order.quantity);
    byDate.set(day, prev);
  }

  for (const ret of input.returns ?? []) {
    const day = ret.returnDate.slice(0, 10);
    if (day < startDay || day > asOfDay) continue;
    const prev = byDate.get(day) ?? {
      grossUnits: 0,
      returnedUnits: 0,
      hasSalesRecord: false,
    };
    prev.returnedUnits += Math.max(0, ret.returnedQty);
    byDate.set(day, prev);
  }

  const zeroStockSet = new Set(
    (input.zeroStockDates ?? []).map((d) => d.slice(0, 10)),
  );

  const sortedDates = Array.from(byDate.keys()).sort();
  let grossUnitsSold = 0;
  let returnedUnits = 0;
  let netUnitsSold = 0;
  let stockoutSuppressedDays = 0;

  const entries: CleanDemandDayEntry[] = sortedDates.map((date) => {
    const item = byDate.get(date)!;
    const net = Math.max(0, item.grossUnits - item.returnedUnits);
    const suppressed = zeroStockSet.has(date) && net === 0;
    if (suppressed) {
      stockoutSuppressedDays++;
    }
    grossUnitsSold += item.grossUnits;
    returnedUnits += item.returnedUnits;
    netUnitsSold += net;

    return {
      date,
      grossUnits: item.grossUnits,
      returnedUnits: item.returnedUnits,
      netUnits: net,
      isStockoutSuppressed: suppressed,
    };
  });

  if (stockoutSuppressedDays > 0) {
    warnings.push({
      code: "STOCKOUT_SUPPRESSION_DETECTED",
      message: `Detected ${String(stockoutSuppressedDays)} day(s) where zero sales coincided with zero stock; raw moving average may understate true demand.`,
    });
  }

  if (returnedUnits > grossUnitsSold && returnedUnits > 0) {
    warnings.push({
      code: "RETURNS_EXCEED_GROSS_SALES",
      message: `Returned units (${String(returnedUnits)}) exceeded gross sales (${String(grossUnitsSold)}) in window.`,
    });
  }

  return {
    entries,
    earliestRecordedDate: sortedDates[0] ?? null,
    latestRecordedDate: sortedDates[sortedDates.length - 1] ?? null,
    observedDays: entries.length,
    cancelledOrderCountExcluded,
    grossUnitsSold,
    returnedUnits,
    netUnitsSold,
    stockoutSuppressedDays,
    warnings,
  };
}

export interface MovingAverageForecastResult {
  methodCode: ForecastMethodCode;
  expectedDailyQty: number | null;
  proj7d: number | null;
  proj15d: number | null;
  proj30d: number | null;
  proj60d: number | null;
  proj90d: number | null;
  windowStartDate: string;
  windowEndDate: string;
  historyDaysUsed: number;
  grossUnitsSold: number;
  returnedUnits: number;
  stockoutSuppressedDays: number;
  confidenceStatus: ConfidenceStatus;
  formulaVersion: string;
  warnings: CalculationWarning[];
}

function windowDaysForMethod(method: ForecastMethodCode): number {
  switch (method) {
    case "MA_7":
      return 7;
    case "MA_30":
      return 30;
    case "MA_60":
      return 60;
    case "MA_90":
      return 90;
    case "WEIGHTED_MA":
      return 60;
    case "EXP_SMOOTHING":
      return 90;
  }
}

function computeSingleWindowAverage(params: {
  entries: CleanDemandDayEntry[];
  earliestRecordedDate: string | null;
  windowDays: number;
  asOfDay: string;
  minUnavailableDays: number;
  minHistoryDays: number;
}): {
  dailyQty: number | null;
  windowStartDate: string;
  historyDaysUsed: number;
  grossUnitsSold: number;
  returnedUnits: number;
  stockoutSuppressedDays: number;
  confidenceStatus: ConfidenceStatus;
  warnings: CalculationWarning[];
} {
  const {
    entries,
    earliestRecordedDate,
    windowDays,
    asOfDay,
    minUnavailableDays,
    minHistoryDays,
  } = params;
  const nominalStart = addDays(asOfDay, -(windowDays - 1));
  const warnings: CalculationWarning[] = [];

  const sliced = entries.filter(
    (e) => e.date >= nominalStart && e.date <= asOfDay,
  );
  const grossUnitsSold = sliced.reduce((acc, e) => acc + e.grossUnits, 0);
  const returnedUnits = sliced.reduce((acc, e) => acc + e.returnedUnits, 0);
  const netUnits = sliced.reduce((acc, e) => acc + e.netUnits, 0);
  const stockoutSuppressedDays = sliced.filter(
    (e) => e.isStockoutSuppressed,
  ).length;
  const observedCount = sliced.length;

  const effectiveMinUnavailable = Math.min(minUnavailableDays, windowDays);
  if (observedCount === 0 || observedCount < effectiveMinUnavailable) {
    warnings.push({
      code: "INSUFFICIENT_HISTORY_UNAVAILABLE",
      message: `Only ${String(observedCount)} day(s) recorded inside ${String(windowDays)}-day window (${nominalStart}..${asOfDay}); forecast unavailable without fabricating zero demand.`,
    });
    return {
      dailyQty: null,
      windowStartDate: nominalStart,
      historyDaysUsed: observedCount,
      grossUnitsSold,
      returnedUnits,
      stockoutSuppressedDays,
      confidenceStatus: "UNAVAILABLE",
      warnings,
    };
  }

  // Never divide over unimported calendar days prior to the earliest recorded history date.
  const effectiveStart =
    earliestRecordedDate && earliestRecordedDate > nominalStart
      ? earliestRecordedDate
      : nominalStart;
  const effectiveSpanDays = Math.max(1, diffDays(effectiveStart, asOfDay) + 1);

  if (effectiveSpanDays < windowDays) {
    warnings.push({
      code: "PARTIAL_WINDOW_SPAN",
      message: `Imported demand begins ${effectiveStart} (${String(effectiveSpanDays)} days available vs requested ${String(windowDays)}-day window); unimported earlier dates were excluded rather than treated as 0.`,
    });
  }

  // Distinguish missing unimported gaps inside active span vs full-coverage dates.
  const denominator = Math.max(observedCount, Math.min(effectiveSpanDays, windowDays));
  const dailyQty = round4(netUnits / denominator);

  const reqThreshold = Math.min(minHistoryDays, windowDays);
  let confidenceStatus: ConfidenceStatus =
    observedCount < reqThreshold || effectiveSpanDays < windowDays
      ? "INSUFFICIENT_HISTORY"
      : stockoutSuppressedDays > 0
        ? "LOW_CONFIDENCE"
        : "AVAILABLE";

  if (observedCount < reqThreshold) {
    warnings.push({
      code: "SHORT_HISTORY_WARNING",
      message: `Observed ${String(observedCount)} demand day(s); recommended minimum is ${String(reqThreshold)} day(s).`,
    });
  }

  // How much of the window actually carried sales. Demanding a sale on every
  // single day would mark almost every real product LOW_CONFIDENCE — a product
  // selling on 28 of 30 days is a solid signal, not a doubtful one. Judge the
  // series on how well it covers the window instead.
  const coverageRatio = observedCount / Math.min(effectiveSpanDays, windowDays);
  if (coverageRatio < DEMAND_COVERAGE_CONFIDENT && confidenceStatus === "AVAILABLE") {
    confidenceStatus = "LOW_CONFIDENCE";
    warnings.push({
      code: "PATCHY_DEMAND_WARNING",
      message: `Sold on ${String(observedCount)} of ${String(Math.min(effectiveSpanDays, windowDays))} days in the window (${String(Math.round(coverageRatio * 100))}% coverage); demand is intermittent, so the daily average is less reliable.`,
    });
  }

  return {
    dailyQty,
    windowStartDate: effectiveStart,
    historyDaysUsed: observedCount,
    grossUnitsSold,
    returnedUnits,
    stockoutSuppressedDays,
    confidenceStatus,
    warnings,
  };
}

/**
 * Computes transparent moving-average or configurable weighted moving-average forecasts.
 */
export function computeMovingAverageForecast(params: {
  series: CleanDemandSeriesOutput;
  method: ForecastMethodCode;
  weights?: WeightedForecastWeights | null;
  minUnavailableDays?: number;
  minHistoryDaysForForecast?: number;
  asOfDate: string;
}): MovingAverageForecastResult {
  const {
    series,
    method,
    weights = DEFAULT_WEIGHTED_FORECAST_WEIGHTS,
    minUnavailableDays = 7,
    minHistoryDaysForForecast = 14,
    asOfDate,
  } = params;

  const asOfDay = asOfDate.slice(0, 10);
  const warnings: CalculationWarning[] = [...series.warnings];

  if (method === "EXP_SMOOTHING") {
    const windowDays = 90;
    const nominalStart = addDays(asOfDay, -(windowDays - 1));
    const sliced = series.entries
      .filter((e) => e.date >= nominalStart && e.date <= asOfDay)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const observedCount = sliced.length;
    const grossUnitsSold = sliced.reduce((acc, e) => acc + e.grossUnits, 0);
    const returnedUnits = sliced.reduce((acc, e) => acc + e.returnedUnits, 0);
    const stockoutSuppressedDays = sliced.filter((e) => e.isStockoutSuppressed).length;

    if (observedCount < minHistoryDaysForForecast) {
      warnings.push({
        code: "INSUFFICIENT_HISTORY_UNAVAILABLE",
        message: `Only ${String(observedCount)} day(s) for exponential smoothing (need ${String(minHistoryDaysForForecast)}); forecast unavailable.`,
      });
      return {
        methodCode: "EXP_SMOOTHING",
        expectedDailyQty: null,
        proj7d: null, proj15d: null, proj30d: null, proj60d: null, proj90d: null,
        windowStartDate: nominalStart,
        windowEndDate: asOfDay,
        historyDaysUsed: observedCount,
        grossUnitsSold, returnedUnits, stockoutSuppressedDays,
        confidenceStatus: "UNAVAILABLE" as ConfidenceStatus,
        formulaVersion: CALCULATION_ENGINE_VERSION,
        warnings,
      };
    }

    // Simple Exponential Smoothing (SES) with alpha = 0.3
    const alpha = 0.3;
    const firstEntry = sliced[0]!;
    let smoothed = firstEntry.netUnits;
    for (let i = 1; i < sliced.length; i++) {
      smoothed = alpha * sliced[i]!.netUnits + (1 - alpha) * smoothed;
    }
    const daily = round4(smoothed);

    const confidenceStatus: ConfidenceStatus =
      observedCount < minHistoryDaysForForecast
        ? "INSUFFICIENT_HISTORY"
        : stockoutSuppressedDays > 0
          ? "LOW_CONFIDENCE"
          : "AVAILABLE";

    return {
      methodCode: "EXP_SMOOTHING",
      expectedDailyQty: daily,
      proj7d: round4(daily * 7),
      proj15d: round4(daily * 15),
      proj30d: round4(daily * 30),
      proj60d: round4(daily * 60),
      proj90d: round4(daily * 90),
      windowStartDate: firstEntry.date,
      windowEndDate: asOfDay,
      historyDaysUsed: observedCount,
      grossUnitsSold, returnedUnits, stockoutSuppressedDays,
      confidenceStatus,
      formulaVersion: CALCULATION_ENGINE_VERSION,
      warnings,
    };
  }

  if (method !== "WEIGHTED_MA") {
    const windowDays = windowDaysForMethod(method);
    const single = computeSingleWindowAverage({
      entries: series.entries,
      earliestRecordedDate: series.earliestRecordedDate,
      windowDays,
      asOfDay,
      minUnavailableDays: method === "MA_7" ? 5 : minUnavailableDays,
      minHistoryDays: method === "MA_7" ? 7 : minHistoryDaysForForecast,
    });
    const combinedWarnings = [...warnings, ...single.warnings];
    const daily = single.dailyQty;

    return {
      methodCode: method,
      expectedDailyQty: daily,
      proj7d: daily === null ? null : round4(daily * 7),
      proj15d: daily === null ? null : round4(daily * 15),
      proj30d: daily === null ? null : round4(daily * 30),
      proj60d: daily === null ? null : round4(daily * 60),
      proj90d: daily === null ? null : round4(daily * 90),
      windowStartDate: single.windowStartDate,
      windowEndDate: asOfDay,
      historyDaysUsed: single.historyDaysUsed,
      grossUnitsSold: single.grossUnitsSold,
      returnedUnits: single.returnedUnits,
      stockoutSuppressedDays: single.stockoutSuppressedDays,
      confidenceStatus: single.confidenceStatus,
      formulaVersion: CALCULATION_ENGINE_VERSION,
      warnings: combinedWarnings,
    };
  }

  // Configurable WEIGHTED_MA over 7d, 30d, 60d buckets
  const w = weights ?? DEFAULT_WEIGHTED_FORECAST_WEIGHTS;
  const weightSum = w.ma7Weight + w.ma30Weight + w.ma60Weight;
  if (
    w.ma7Weight < 0 ||
    w.ma30Weight < 0 ||
    w.ma60Weight < 0 ||
    Math.abs(weightSum - 1) > 0.001
  ) {
    warnings.push({
      code: "INVALID_WEIGHTED_MA_CONFIG",
      message: `Weighted MA weights must be non-negative and sum to 1.0 (got ${String(round4(weightSum))}).`,
    });
    return {
      methodCode: "WEIGHTED_MA",
      expectedDailyQty: null,
      proj7d: null,
      proj15d: null,
      proj30d: null,
      proj60d: null,
      proj90d: null,
      windowStartDate: addDays(asOfDay, -59),
      windowEndDate: asOfDay,
      historyDaysUsed: series.observedDays,
      grossUnitsSold: series.grossUnitsSold,
      returnedUnits: series.returnedUnits,
      stockoutSuppressedDays: series.stockoutSuppressedDays,
      confidenceStatus: "UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      warnings,
    };
  }

  const ma7 = computeSingleWindowAverage({
    entries: series.entries,
    earliestRecordedDate: series.earliestRecordedDate,
    windowDays: 7,
    asOfDay,
    minUnavailableDays: 5,
    minHistoryDays: 7,
  });
  const ma30 = computeSingleWindowAverage({
    entries: series.entries,
    earliestRecordedDate: series.earliestRecordedDate,
    windowDays: 30,
    asOfDay,
    minUnavailableDays,
    minHistoryDays: minHistoryDaysForForecast,
  });
  const ma60 = computeSingleWindowAverage({
    entries: series.entries,
    earliestRecordedDate: series.earliestRecordedDate,
    windowDays: 60,
    asOfDay,
    minUnavailableDays,
    minHistoryDays: minHistoryDaysForForecast,
  });

  if (
    ma7.dailyQty === null ||
    ma30.dailyQty === null ||
    ma60.dailyQty === null
  ) {
    warnings.push({
      code: "WEIGHTED_MA_INSUFFICIENT_COMPONENTS",
      message:
        "Weighted moving average requires valid observations across configured active windows without fabricating missing windows.",
    });
    return {
      methodCode: "WEIGHTED_MA",
      expectedDailyQty: null,
      proj7d: null,
      proj15d: null,
      proj30d: null,
      proj60d: null,
      proj90d: null,
      windowStartDate: ma60.windowStartDate,
      windowEndDate: asOfDay,
      historyDaysUsed: ma60.historyDaysUsed,
      grossUnitsSold: ma60.grossUnitsSold,
      returnedUnits: ma60.returnedUnits,
      stockoutSuppressedDays: ma60.stockoutSuppressedDays,
      confidenceStatus: "UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      warnings: [...warnings, ...ma7.warnings, ...ma30.warnings, ...ma60.warnings],
    };
  }

  const daily = round4(
    w.ma7Weight * ma7.dailyQty +
      w.ma30Weight * ma30.dailyQty +
      w.ma60Weight * ma60.dailyQty,
  );
  const worstConfidence: ConfidenceStatus =
    ma7.confidenceStatus === "INSUFFICIENT_HISTORY" ||
    ma30.confidenceStatus === "INSUFFICIENT_HISTORY" ||
    ma60.confidenceStatus === "INSUFFICIENT_HISTORY"
      ? "INSUFFICIENT_HISTORY"
      : ma60.confidenceStatus === "LOW_CONFIDENCE" ||
          ma30.confidenceStatus === "LOW_CONFIDENCE"
        ? "LOW_CONFIDENCE"
        : "AVAILABLE";

  return {
    methodCode: "WEIGHTED_MA",
    expectedDailyQty: daily,
    proj7d: round4(daily * 7),
    proj15d: round4(daily * 15),
    proj30d: round4(daily * 30),
    proj60d: round4(daily * 60),
    proj90d: round4(daily * 90),
    windowStartDate: ma60.windowStartDate,
    windowEndDate: asOfDay,
    historyDaysUsed: ma60.historyDaysUsed,
    grossUnitsSold: ma60.grossUnitsSold,
    returnedUnits: ma60.returnedUnits,
    stockoutSuppressedDays: ma60.stockoutSuppressedDays,
    confidenceStatus: worstConfidence,
    formulaVersion: CALCULATION_ENGINE_VERSION,
    warnings: Array.from(
      new Map(
        [...warnings, ...ma30.warnings, ...ma60.warnings].map((x) => [
          `${x.code}:${x.message}`,
          x,
        ]),
      ).values(),
    ),
  };
}

// ============================================================================
// FORECAST ACCURACY: WAPE
// ============================================================================

export interface ForecastAccuracyPair {
  forecastedQty: number;
  actualQty: number;
}

export interface WapeEvaluationResult {
  forecastedTotalQty: number;
  actualTotalQty: number;
  wapePct: number | null;
  bias: number;
  status: ForecastAccuracyStatus;
  explanation: string;
}

/**
 * Evaluates WAPE = sum(|actual - forecast|) / sum(|actual|) * 100.
 * Explicitly returns EXCLUDED_ZERO_DENOMINATOR when total actuals equal 0.
 */
export function calculateForecastWape(
  pairs: ForecastAccuracyPair[],
): WapeEvaluationResult {
  if (pairs.length === 0) {
    return {
      forecastedTotalQty: 0,
      actualTotalQty: 0,
      wapePct: null,
      bias: 0,
      status: "INSUFFICIENT_DATA",
      explanation:
        "No aligned backtest forecast and actual periods exist for WAPE computation.",
    };
  }

  let sumForecast = 0;
  let sumActual = 0;
  let sumAbsActual = 0;
  let sumAbsError = 0;

  for (const p of pairs) {
    sumForecast += p.forecastedQty;
    sumActual += p.actualQty;
    sumAbsActual += Math.abs(p.actualQty);
    sumAbsError += Math.abs(p.actualQty - p.forecastedQty);
  }

  const bias = round4(sumForecast - sumActual);

  if (sumAbsActual === 0) {
    return {
      forecastedTotalQty: round4(sumForecast),
      actualTotalQty: 0,
      wapePct: null,
      bias,
      status: "EXCLUDED_ZERO_DENOMINATOR",
      explanation:
        "Excluded from WAPE: sum of actual units sold during the evaluation window is 0 (denominator cannot be zero).",
    };
  }

  const wapePct = round4((sumAbsError / sumAbsActual) * 100);
  return {
    forecastedTotalQty: round4(sumForecast),
    actualTotalQty: round4(sumActual),
    wapePct,
    bias,
    status: "COMPUTED",
    explanation: `WAPE = ${String(round4(sumAbsError))} / ${String(round4(sumAbsActual))} = ${String(wapePct)}% across ${String(pairs.length)} period(s).`,
  };
}

// ============================================================================
// STOCKOUT PREDICTION & RISK LABELS
// ============================================================================

export interface StockoutScheduledReceipt {
  refLabel: string;
  expectedDate: string;
  qty: number;
}

export interface EvaluateTimePhasedStockoutInput {
  availableQty: number | null;
  forecastDailyDemand: number | null;
  confidenceStatus: ConfidenceStatus;
  supplierLeadTimeDays: number | null;
  safetyStockDays: number;
  planningHorizonDays: number;
  highRiskBufferPct: number;
  scheduledReceipts: StockoutScheduledReceipt[];
  asOfDate: string;
  extraWarnings?: CalculationWarning[];
}

export interface TimePhasedStockoutEvaluation {
  riskLabel: StockoutRiskLabel;
  simpleStockCoverDays: number | null;
  timePhasedStockoutDate: string | null;
  daysUntilStockout: number | null;
  firstShortageBeforeInbound: boolean;
  feasibleReplenishmentDate: string | null;
  reorderPointQty: number | null;
  highRiskThresholdQty: number | null;
  projectedCurve: StockoutProjectionPoint[];
  thresholdExplanation: string;
  warnings: CalculationWarning[];
}

export function evaluateTimePhasedStockout(
  input: EvaluateTimePhasedStockoutInput,
): TimePhasedStockoutEvaluation {
  const asOfDay = input.asOfDate.slice(0, 10);
  const warnings: CalculationWarning[] = [...(input.extraWarnings ?? [])];
  const horizon = Math.max(7, Math.min(180, input.planningHorizonDays));

  if (
    input.availableQty === null ||
    input.forecastDailyDemand === null ||
    input.confidenceStatus === "UNAVAILABLE"
  ) {
    return {
      riskLabel: "UNAVAILABLE",
      simpleStockCoverDays: null,
      timePhasedStockoutDate: null,
      daysUntilStockout: null,
      firstShortageBeforeInbound: false,
      feasibleReplenishmentDate:
        input.supplierLeadTimeDays !== null
          ? addDays(asOfDay, input.supplierLeadTimeDays)
          : null,
      reorderPointQty: null,
      highRiskThresholdQty: null,
      projectedCurve: [],
      thresholdExplanation:
        "Insufficient stock or demand data — risk cannot be evaluated without fabricating values.",
      warnings,
    };
  }

  const daily = input.forecastDailyDemand;
  const avail = input.availableQty;

  if (daily === 0) {
    const curve: StockoutProjectionPoint[] = [];
    let running = avail;
    const receiptsByDay = new Map<string, number>();
    for (const r of input.scheduledReceipts) {
      const d = r.expectedDate.slice(0, 10);
      receiptsByDay.set(d, (receiptsByDay.get(d) ?? 0) + r.qty);
    }
    for (let d = 0; d <= horizon; d++) {
      const dateStr = addDays(asOfDay, d);
      const rec = receiptsByDay.get(dateStr) ?? 0;
      running += rec;
      curve.push({
        dayOffset: d,
        date: dateStr,
        projectedAvailableQty: round4(running),
        inboundDeliveredQty: rec,
        demandUsed: 0,
        reorderPointQty: 0,
        safetyStockQty: 0,
      });
    }
    return {
      riskLabel: "HEALTHY",
      simpleStockCoverDays: null,
      timePhasedStockoutDate: null,
      daysUntilStockout: null,
      firstShortageBeforeInbound: false,
      feasibleReplenishmentDate:
        input.supplierLeadTimeDays !== null
          ? addDays(asOfDay, input.supplierLeadTimeDays)
          : null,
      reorderPointQty: 0,
      highRiskThresholdQty: 0,
      projectedCurve: curve,
      thresholdExplanation:
        "Forecast demand is 0 units/day; no stockout is projected under zero demand.",
      warnings,
    };
  }

  const simpleCover = round4(avail / daily);

  const receiptsByDay = new Map<string, number>();
  for (const r of input.scheduledReceipts) {
    const d = r.expectedDate.slice(0, 10);
    if (d >= asOfDay) {
      receiptsByDay.set(d, (receiptsByDay.get(d) ?? 0) + r.qty);
    }
  }

  const leadDays = input.supplierLeadTimeDays;
  const safetyStockQty = round4(daily * input.safetyStockDays);
  const reorderPointQty =
    leadDays !== null ? round4(daily * (leadDays + input.safetyStockDays)) : null;
  const highRiskThresholdQty =
    reorderPointQty !== null
      ? round4(reorderPointQty * (1 + input.highRiskBufferPct / 100))
      : null;
  const feasibleReplenishmentDate =
    leadDays !== null ? addDays(asOfDay, leadDays) : null;

  const curve: StockoutProjectionPoint[] = [];
  let runningBalance = avail;
  let timePhasedStockoutDate: string | null = avail <= 0 ? asOfDay : null;
  let daysUntilStockout: number | null = avail <= 0 ? 0 : null;
  let firstShortageBeforeInbound = false;
  let minPreReplenishBalance = avail;

  for (let d = 0; d <= horizon; d++) {
    const dateStr = addDays(asOfDay, d);
    const arrivalToday = receiptsByDay.get(dateStr) ?? 0;

    if (d === 0) {
      runningBalance = avail + arrivalToday;
    } else {
      runningBalance = runningBalance + arrivalToday - daily;
    }

    if (leadDays !== null && d <= leadDays && runningBalance < minPreReplenishBalance) {
      minPreReplenishBalance = runningBalance;
    }

    if (runningBalance <= 0 && timePhasedStockoutDate === null) {
      timePhasedStockoutDate = dateStr;
      daysUntilStockout = d;
      const laterArrivalExists = Array.from(receiptsByDay.keys()).some(
        (recDate) => recDate > dateStr,
      );
      if (laterArrivalExists) {
        firstShortageBeforeInbound = true;
      }
    }

    curve.push({
      dayOffset: d,
      date: dateStr,
      projectedAvailableQty: round4(runningBalance),
      inboundDeliveredQty: arrivalToday,
      demandUsed: d === 0 ? 0 : daily,
      reorderPointQty,
      safetyStockQty,
    });
  }

  // Missing supplier lead time while demand > 0 and stock > 0 -> UNAVAILABLE risk label unless already 0 stocked out
  if (leadDays === null) {
    warnings.push({
      code: "MISSING_SUPPLIER_LEAD_TIME",
      message:
        "Supplier lead time missing; feasible replenishment timing and reorder threshold are unavailable.",
    });
    if (avail <= 0) {
      return {
        riskLabel: "CRITICAL",
        simpleStockCoverDays: simpleCover,
        timePhasedStockoutDate: asOfDay,
        daysUntilStockout: 0,
        firstShortageBeforeInbound,
        feasibleReplenishmentDate: null,
        reorderPointQty: null,
        highRiskThresholdQty: null,
        projectedCurve: curve,
        thresholdExplanation:
          "CRITICAL: Available stock is 0 while demand is active (supplier lead time is missing).",
        warnings,
      };
    }
    // A missing supplier only makes the *reorder date* unknowable. How long
    // the stock lasts is still arithmetic we can do, and it is the thing the
    // planner most needs. Grade on cover against safety stock and report the
    // reorder point as unavailable, rather than discarding a usable answer.
    let noLeadRisk: StockoutRiskLabel;
    let noLeadExplanation: string;
    if (daysUntilStockout !== null && daysUntilStockout <= input.safetyStockDays) {
      noLeadRisk = "CRITICAL";
      noLeadExplanation = `CRITICAL: Stock runs out in ${String(daysUntilStockout)} day(s) at ${String(daily)} units/day, inside the ${String(input.safetyStockDays)}-day safety buffer. Reorder timing needs a supplier lead time.`;
    } else if (
      daysUntilStockout !== null &&
      daysUntilStockout <= input.safetyStockDays * 2
    ) {
      noLeadRisk = "HIGH";
      noLeadExplanation = `HIGH: Stock runs out in ${String(daysUntilStockout)} day(s) at ${String(daily)} units/day, within twice the ${String(input.safetyStockDays)}-day safety buffer. Reorder timing needs a supplier lead time.`;
    } else if (timePhasedStockoutDate !== null) {
      noLeadRisk = "MEDIUM";
      noLeadExplanation = `MEDIUM: Projected depletion on ${timePhasedStockoutDate} (${String(daysUntilStockout)}d) falls inside the ${String(horizon)}-day planning horizon. Reorder timing needs a supplier lead time.`;
    } else {
      noLeadRisk = "HEALTHY";
      noLeadExplanation = `HEALTHY: ${String(avail)} units sustain ${String(daily)} units/day beyond the ${String(horizon)}-day horizon. Reorder timing needs a supplier lead time.`;
    }

    return {
      riskLabel: noLeadRisk,
      simpleStockCoverDays: simpleCover,
      timePhasedStockoutDate,
      daysUntilStockout,
      firstShortageBeforeInbound,
      feasibleReplenishmentDate: null,
      reorderPointQty: null,
      highRiskThresholdQty: null,
      projectedCurve: curve,
      thresholdExplanation: noLeadExplanation,
      warnings,
    };
  }

  // Deterministic Risk Classification
  let inboundWithinLeadTime = 0;
  if (leadDays !== null) {
    const ltEndDay = addDays(asOfDay, leadDays);
    for (const [dStr, recQty] of receiptsByDay.entries()) {
      if (dStr >= asOfDay && dStr <= ltEndDay) {
        inboundWithinLeadTime += recQty;
      }
    }
  }
  const inventoryPositionWithInbound = avail + inboundWithinLeadTime;

  let riskLabel: StockoutRiskLabel;
  let thresholdExplanation: string;

  if (
    avail <= 0 ||
    (timePhasedStockoutDate !== null &&
      feasibleReplenishmentDate !== null &&
      timePhasedStockoutDate <= feasibleReplenishmentDate)
  ) {
    riskLabel = "CRITICAL";
    thresholdExplanation =
      avail <= 0
        ? `CRITICAL: Available stock is 0 with daily demand ${String(daily)} units/day.`
        : `CRITICAL: Projected shortage on ${String(timePhasedStockoutDate)} occurs on or before earliest feasible replenishment arrival (${String(feasibleReplenishmentDate)} at ${String(leadDays)}d lead time).`;
  } else if (
    highRiskThresholdQty !== null &&
    (inventoryPositionWithInbound <= highRiskThresholdQty ||
      minPreReplenishBalance < safetyStockQty)
  ) {
    riskLabel = "HIGH";
    thresholdExplanation = `HIGH: Net inventory position (${String(inventoryPositionWithInbound)}) or pre-replenishment trough (${String(round4(minPreReplenishBalance))}) breaches high-risk reorder band (${String(highRiskThresholdQty)}) or safety stock (${String(safetyStockQty)}).`;
  } else if (timePhasedStockoutDate !== null) {
    riskLabel = "MEDIUM";
    thresholdExplanation = `MEDIUM: Projected depletion on ${timePhasedStockoutDate} (${String(daysUntilStockout)}d) falls within the ${String(horizon)}-day planning horizon.`;
  } else {
    riskLabel = "HEALTHY";
    thresholdExplanation = `HEALTHY: Available stock (${String(avail)}) plus scheduled receipts sustain ${String(daily)} units/day demand beyond the ${String(horizon)}-day horizon and above ROP threshold (${String(highRiskThresholdQty)}).`;
  }

  return {
    riskLabel,
    simpleStockCoverDays: simpleCover,
    timePhasedStockoutDate,
    daysUntilStockout,
    firstShortageBeforeInbound,
    feasibleReplenishmentDate,
    reorderPointQty,
    highRiskThresholdQty,
    projectedCurve: curve,
    thresholdExplanation,
    warnings,
  };
}

export interface ScenarioSimulationOverrides {
  dailyDemandOverride?: number | null;
  demandGrowthPct?: number | null;
  supplierLeadTimeDaysOverride?: number | null;
  safetyStockDaysOverride?: number | null;
  planningHorizonDaysOverride?: number | null;
  hypotheticalInboundQty?: number | null;
  hypotheticalInboundDate?: string | null;
}

/**
 * Pure non-persisted what-if scenario simulator. Never modifies actual forecasts or stock records.
 */
export function simulateHypotheticalScenario(
  baselineInput: EvaluateTimePhasedStockoutInput,
  overrides: ScenarioSimulationOverrides,
) {
  const baseline = evaluateTimePhasedStockout(baselineInput);

  let simDaily = baselineInput.forecastDailyDemand;
  if (
    overrides.dailyDemandOverride !== undefined &&
    overrides.dailyDemandOverride !== null
  ) {
    simDaily = Math.max(0, overrides.dailyDemandOverride);
  } else if (
    simDaily !== null &&
    overrides.demandGrowthPct !== undefined &&
    overrides.demandGrowthPct !== null
  ) {
    simDaily = round4(
      Math.max(0, simDaily * (1 + overrides.demandGrowthPct / 100)),
    );
  }

  const simReceipts = [...baselineInput.scheduledReceipts];
  if (
    overrides.hypotheticalInboundQty &&
    overrides.hypotheticalInboundQty > 0 &&
    overrides.hypotheticalInboundDate
  ) {
    simReceipts.push({
      refLabel: "HYPOTHETICAL_INBOUND",
      expectedDate: overrides.hypotheticalInboundDate,
      qty: overrides.hypotheticalInboundQty,
    });
  }

  const simulated = evaluateTimePhasedStockout({
    availableQty: baselineInput.availableQty,
    forecastDailyDemand: simDaily,
    confidenceStatus:
      simDaily !== null && baselineInput.confidenceStatus === "UNAVAILABLE"
        ? "LOW_CONFIDENCE"
        : baselineInput.confidenceStatus,
    supplierLeadTimeDays:
      overrides.supplierLeadTimeDaysOverride !== undefined
        ? overrides.supplierLeadTimeDaysOverride
        : baselineInput.supplierLeadTimeDays,
    safetyStockDays:
      overrides.safetyStockDaysOverride !== undefined &&
      overrides.safetyStockDaysOverride !== null
        ? overrides.safetyStockDaysOverride
        : baselineInput.safetyStockDays,
    planningHorizonDays:
      overrides.planningHorizonDaysOverride !== undefined &&
      overrides.planningHorizonDaysOverride !== null
        ? overrides.planningHorizonDaysOverride
        : baselineInput.planningHorizonDays,
    highRiskBufferPct: baselineInput.highRiskBufferPct,
    scheduledReceipts: simReceipts,
    asOfDate: baselineInput.asOfDate,
  });

  return {
    isHypothetical: true as const,
    persistenceNotice:
      "Hypothetical scenario simulation only — no forecasts, stock levels, or purchase orders were saved.",
    baseline: {
      riskLabel: baseline.riskLabel,
      forecastDailyDemand: baselineInput.forecastDailyDemand,
      simpleStockCoverDays: baseline.simpleStockCoverDays,
      timePhasedStockoutDate: baseline.timePhasedStockoutDate,
      daysUntilStockout: baseline.daysUntilStockout,
      curve: baseline.projectedCurve,
    },
    simulated: {
      riskLabel: simulated.riskLabel,
      forecastDailyDemand: simDaily,
      simpleStockCoverDays: simulated.simpleStockCoverDays,
      timePhasedStockoutDate: simulated.timePhasedStockoutDate,
      daysUntilStockout: simulated.daysUntilStockout,
      reorderPointQty: simulated.reorderPointQty,
      highRiskThresholdQty: simulated.highRiskThresholdQty,
      thresholdExplanation: simulated.thresholdExplanation,
      curve: simulated.projectedCurve,
    },
  };
}
