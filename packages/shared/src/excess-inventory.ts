import { CALCULATION_ENGINE_VERSION } from "./constants.js";
import type {
  ConfidenceStatus,
  ExcessClassification,
  InventoryAgeBucket,
} from "./enums.js";
import type { CalculationWarning } from "./inventory-calculations.js";
import type { ExcessActionSuggestion } from "./types.js";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function diffDays(startIso: string, endIso: string): number {
  const s = new Date(`${startIso.slice(0, 10)}T00:00:00.000Z`).getTime();
  const e = new Date(`${endIso.slice(0, 10)}T00:00:00.000Z`).getTime();
  return Math.max(0, Math.round((e - s) / 86_400_000));
}

export interface AnalyzeExcessPositionInput {
  skuId: string;
  skuCode: string;
  warehouseId: string;
  warehouseCode: string;
  availableQty: number | null;
  onHandQty: number | null;
  targetStockQty: number | null;
  stockCoverDays: number | null;
  forecastDailyDemand: number | null;
  forecastConfidenceStatus: ConfidenceStatus;
  observedSalesDaysCount: number;
  minHistoryDaysForForecast: number;
  unitsSoldInWindow: number;
  slowMovingWindowDays: number;
  excessCoverDaysThreshold: number;
  recentDailyDemand: number | null;
  priorDailyDemand: number | null;
  lastSaleDate: string | null;
  lastReceiptDate: string | null;
  lastMovementDate: string | null;
  unitCost: number | null;
  costBasis: string | null;
  sellingPrice: number | null;
  currencyCode: string;
  openUnconfirmedPoQty: number;
  openConfirmedPoQty: number;
  otherWarehouseShortageCount: number;
  sourceRecords: Record<string, string[]>;
  asOfDate: string;
}

export interface AnalyzeExcessPositionResult {
  classification: ExcessClassification;
  isExcess: boolean;
  isSlowMoving: boolean;
  isNonMoving: boolean;
  isHighCover: boolean;
  isDecliningDemand: boolean;
  hasNoRecentSales: boolean;
  excessUnits: number | null;
  excessValueAmount: number | null;
  availableInventoryValue: number | null;
  onHandInventoryValue: number | null;
  demandTrendPct: number | null;
  daysSinceLastSale: number | null;
  inventoryAgeDays: number | null;
  ageBasis: string | null;
  ageBucket: InventoryAgeBucket;
  suggestedActions: ExcessActionSuggestion[];
  warnings: CalculationWarning[];
  trace: {
    inputs: Record<string, unknown>;
    formulaOrRule: string;
    assumptions: string[];
    sourceRecords: Record<string, string[]>;
  };
}

/**
 * Computes excess, slow-moving, non-moving, declining-demand, ageing, and verified-cost valuation.
 * Strictly separates MISSING_SALES_HISTORY from NON_MOVING (0 demand across verified sales coverage).
 */
export function analyzeExcessPosition(
  input: AnalyzeExcessPositionInput,
): AnalyzeExcessPositionResult {
  const warnings: CalculationWarning[] = [];
  const assumptions: string[] = [
    `Calculation engine ${CALCULATION_ENGINE_VERSION}; decision suggestions are advisory only.`,
  ];
  const asOfDay = input.asOfDate.slice(0, 10);

  // Inventory Ageing (strictly from real receipt or movement dates; never guessed)
  let ageRefDate: string | null = null;
  let ageBasis: string | null = null;
  if (input.lastReceiptDate) {
    ageRefDate = input.lastReceiptDate.slice(0, 10);
    ageBasis = "LAST_RECEIPT_AGE";
  } else if (input.lastMovementDate) {
    ageRefDate = input.lastMovementDate.slice(0, 10);
    ageBasis = "LAST_MOVEMENT_AGE";
  }

  const inventoryAgeDays = ageRefDate ? diffDays(ageRefDate, asOfDay) : null;
  let ageBucket: InventoryAgeBucket = "UNKNOWN";
  if (inventoryAgeDays !== null) {
    if (inventoryAgeDays <= 30) ageBucket = "0-30 days";
    else if (inventoryAgeDays <= 60) ageBucket = "31-60 days";
    else if (inventoryAgeDays <= 90) ageBucket = "61-90 days";
    else ageBucket = "90+ days";
  } else {
    warnings.push({
      code: "INVENTORY_AGE_UNKNOWN",
      message:
        "No inbound receipt or inventory movement date recorded; inventory age bucket marked UNKNOWN rather than assumed.",
    });
  }

  const daysSinceLastSale = input.lastSaleDate
    ? diffDays(input.lastSaleDate.slice(0, 10), asOfDay)
    : null;

  // Declining Demand detection (only when both prior and recent rates exist cleanly)
  const demandTrendPct =
    input.priorDailyDemand !== null &&
    input.priorDailyDemand > 0 &&
    input.recentDailyDemand !== null
      ? round2(
          ((input.recentDailyDemand - input.priorDailyDemand) /
            input.priorDailyDemand) *
            100,
        )
      : null;

  const isDecliningDemand = demandTrendPct !== null && demandTrendPct <= -25;
  if (isDecliningDemand) {
    warnings.push({
      code: "DECLINING_DEMAND_DETECTED",
      message: `Recent daily demand (${String(input.recentDailyDemand)}) fell ${String(Math.abs(demandTrendPct ?? 0))}% vs prior baseline (${String(input.priorDailyDemand)}).`,
    });
  }

  // Verified Cost Valuation (null if missing — never coerced to 0)
  const hasVerifiedCost =
    input.unitCost !== null && input.unitCost >= 0 && Boolean(input.costBasis);

  if (!hasVerifiedCost) {
    warnings.push({
      code: "MISSING_UNIT_COST",
      message:
        "Verified unit cost is unavailable; excess units are reported while monetary values stay UNAVAILABLE.",
    });
  } else {
    assumptions.push(
      `Valued using verified cost basis ${String(input.costBasis)} (${String(input.unitCost)} ${input.currencyCode}).`,
    );
  }

  const availableInventoryValue =
    hasVerifiedCost && input.availableQty !== null
      ? round2(input.availableQty * (input.unitCost as number))
      : null;

  const onHandInventoryValue =
    hasVerifiedCost && input.onHandQty !== null
      ? round2(input.onHandQty * (input.unitCost as number))
      : null;

  // History Missing vs Verified No-Demand Separation
  const hasReliableHistory =
    input.forecastConfidenceStatus !== "UNAVAILABLE" &&
    input.forecastDailyDemand !== null &&
    input.observedSalesDaysCount >= input.minHistoryDaysForForecast;

  if (!hasReliableHistory) {
    warnings.push({
      code: "MISSING_OR_INSUFFICIENT_SALES_HISTORY",
      message: `Observed ${String(input.observedSalesDaysCount)} sales day(s) vs required minimum ${String(input.minHistoryDaysForForecast)}; missing history is never classified as zero sales / non-moving.`,
    });

    return {
      classification: "MISSING_SALES_HISTORY",
      isExcess: false,
      isSlowMoving: false,
      isNonMoving: false,
      isHighCover: false,
      isDecliningDemand,
      hasNoRecentSales: false,
      excessUnits: null,
      excessValueAmount: null,
      availableInventoryValue,
      onHandInventoryValue,
      demandTrendPct,
      daysSinceLastSale,
      inventoryAgeDays,
      ageBasis,
      ageBucket,
      suggestedActions: [
        {
          actionType: "REVIEW_DEMAND",
          title: "Import Verified Sales History Before Liquidating",
          reason:
            "Sales history is missing or unattributed for this SKU-warehouse; cannot reliably flag excess or non-moving status.",
          formulaOrRule: "observedSalesDaysCount < minHistoryDaysForForecast -> MISSING_SALES_HISTORY",
          isAdvisoryOnly: true,
        },
      ],
      warnings,
      trace: {
        inputs: {
          availableQty: input.availableQty,
          onHandQty: input.onHandQty,
          observedSalesDaysCount: input.observedSalesDaysCount,
          minHistoryDaysForForecast: input.minHistoryDaysForForecast,
          unitCost: input.unitCost,
          costBasis: input.costBasis,
        },
        formulaOrRule: "MISSING_SALES_HISTORY guard prevents equating absent sales logs to zero demand.",
        assumptions,
        sourceRecords: input.sourceRecords,
      },
    };
  }

  const avail = input.availableQty;
  const target = input.targetStockQty;
  const excessUnits =
    avail !== null && target !== null
      ? round4(Math.max(0, avail - target))
      : null;

  const isExcess = excessUnits !== null && excessUnits > 0;
  const isHighCover =
    (avail ?? 0) > 0 &&
    input.stockCoverDays !== null &&
    input.stockCoverDays > input.excessCoverDaysThreshold;

  const isNonMoving =
    (avail ?? 0) > 0 &&
    input.unitsSoldInWindow === 0 &&
    input.forecastDailyDemand === 0;

  const isSlowMoving =
    !isNonMoving &&
    (avail ?? 0) > 0 &&
    (isHighCover ||
      ((input.forecastDailyDemand ?? 0) > 0 &&
        (input.forecastDailyDemand as number) < 0.2 &&
        (input.stockCoverDays ?? 0) > 45));

  const hasNoRecentSales =
    !isNonMoving &&
    (avail ?? 0) > 0 &&
    daysSinceLastSale !== null &&
    daysSinceLastSale > 30;

  const classification: ExcessClassification = isNonMoving
    ? "NON_MOVING"
    : isSlowMoving
      ? "SLOW_MOVING"
      : isExcess
        ? "EXCESS"
        : "HEALTHY";

  const excessValueAmount =
    hasVerifiedCost && excessUnits !== null
      ? round2(excessUnits * (input.unitCost as number))
      : null;

  const suggestedActions: ExcessActionSuggestion[] = [];

  if (
    (isExcess || isNonMoving || isSlowMoving) &&
    (input.openUnconfirmedPoQty > 0 || input.openConfirmedPoQty > 0)
  ) {
    suggestedActions.push({
      actionType: "STOP_OR_REDUCE_PURCHASING",
      title: "Stop or Defer Incoming Purchase Orders",
      reason: `SKU holds ${String(excessUnits ?? avail ?? 0)} excess/slow units while ${String(input.openUnconfirmedPoQty)} unconfirmed and ${String(input.openConfirmedPoQty)} confirmed inbound PO units remain open.`,
      formulaOrRule: "(isExcess || isSlowMoving || isNonMoving) && openPoQty > 0",
      isAdvisoryOnly: true,
    });
  }

  if ((isExcess || isNonMoving || isHighCover) && input.otherWarehouseShortageCount > 0) {
    suggestedActions.push({
      actionType: "CONSIDER_WAREHOUSE_TRANSFER",
      title: "Rebalance Stock via Inter-Warehouse Transfer",
      reason: `${String(input.otherWarehouseShortageCount)} sibling warehouse(s) report deficit for this SKU; transfer excess stock instead of buying more.`,
      formulaOrRule: "(isExcess || isHighCover) && siblingShortageCount > 0",
      isAdvisoryOnly: true,
    });
  }

  if (isDecliningDemand) {
    suggestedActions.push({
      actionType: "REVIEW_DEMAND",
      title: "Audit Demand Contraction & Marketing Pullback",
      reason: `Demand velocity dropped ${String(Math.abs(demandTrendPct ?? 0))}% compared to prior window; update forecast horizon before ordering.`,
      formulaOrRule: "demandTrendPct <= -25%",
      isAdvisoryOnly: true,
    });
  }

  if (isSlowMoving || isHighCover || hasNoRecentSales) {
    const hasMarginHeadroom =
      input.sellingPrice === null ||
      input.unitCost === null ||
      input.sellingPrice > input.unitCost;
    if (hasMarginHeadroom) {
      suggestedActions.push({
        actionType: "REVIEW_PRICING_OR_PROMOTIONS",
        title: "Evaluate Promotional Liquidation or Bundle Pricing",
        reason: `Stock cover (${input.stockCoverDays !== null ? `${input.stockCoverDays.toFixed(1)}d` : "Non-Moving"}) exceeds threshold (${String(input.excessCoverDaysThreshold)}d).`,
        formulaOrRule: "isSlowMoving || isHighCover || hasNoRecentSales",
        isAdvisoryOnly: true,
      });
    }
  }

  if (isNonMoving || ageBucket === "90+ days") {
    suggestedActions.push({
      actionType: "INVESTIGATE_OBSOLETE_STOCK",
      title: "Inspect Shelf-Life, Damage, or Obsolete Write-Off Risk",
      reason: isNonMoving
        ? `Zero verified units sold across ${String(input.slowMovingWindowDays)}-day active window.`
        : `Inventory batch aged ${String(inventoryAgeDays ?? 0)} days (90+ days bucket).`,
      formulaOrRule: "isNonMoving || ageBucket === '90+ days'",
      isAdvisoryOnly: true,
    });
  }

  return {
    classification,
    isExcess,
    isSlowMoving,
    isNonMoving,
    isHighCover,
    isDecliningDemand,
    hasNoRecentSales,
    excessUnits,
    excessValueAmount,
    availableInventoryValue,
    onHandInventoryValue,
    demandTrendPct,
    daysSinceLastSale,
    inventoryAgeDays,
    ageBasis,
    ageBucket,
    suggestedActions,
    warnings,
    trace: {
      inputs: {
        availableQty: avail,
        onHandQty: input.onHandQty,
        targetStockQty: target,
        excessUnits,
        unitCost: input.unitCost,
        costBasis: input.costBasis,
        stockCoverDays: input.stockCoverDays,
        unitsSoldInWindow: input.unitsSoldInWindow,
        slowMovingWindowDays: input.slowMovingWindowDays,
        excessCoverDaysThreshold: input.excessCoverDaysThreshold,
        recentDailyDemand: input.recentDailyDemand,
        priorDailyDemand: input.priorDailyDemand,
        lastSaleDate: input.lastSaleDate,
        lastReceiptDate: input.lastReceiptDate,
        lastMovementDate: input.lastMovementDate,
      },
      formulaOrRule:
        "excessUnits = max(0, availableQty - targetStockQty); excessValue = excessUnits * verifiedUnitCost",
      assumptions,
      sourceRecords: input.sourceRecords,
    },
  };
}
