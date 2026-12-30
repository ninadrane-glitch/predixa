import { CALCULATION_ENGINE_VERSION } from "./constants.js";
import type { PoStatus, TransferStatus } from "./enums.js";
import { calculateOpenPoQuantity } from "./stock-position.js";

export type CalculationStatus =
  | "COMPUTED"
  | "LOW_CONFIDENCE"
  | "INSUFFICIENT_HISTORY"
  | "ZERO_DEMAND"
  | "UNAVAILABLE"
  | "STALE";

export interface CalculationWarning {
  code: string;
  message: string;
}

export interface CalculationTraceResult<TValue> {
  value: TValue | null;
  status: CalculationStatus;
  inputs: Record<string, unknown>;
  formulaOrRule: string;
  formulaVersion: string;
  assumptions: string[];
  sourceRecords: Record<string, string[]>;
  calculatedAt: string;
  warnings: CalculationWarning[];
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseIsoDayUtc(iso: string): Date {
  const datePart = iso.slice(0, 10);
  return new Date(`${datePart}T00:00:00.000Z`);
}

function formatDayIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDaysUtc(baseIso: string, wholeDays: number): string {
  const d = parseIsoDayUtc(baseIso);
  d.setUTCDate(d.getUTCDate() + wholeDays);
  return formatDayIso(d);
}

function diffCalendarDays(startIso: string, endIso: string): number {
  const ms =
    parseIsoDayUtc(endIso).getTime() - parseIsoDayUtc(startIso).getTime();
  return Math.round(ms / 86_400_000);
}

function worseStatus(
  a: CalculationStatus,
  b: CalculationStatus,
): CalculationStatus {
  const rank: Record<CalculationStatus, number> = {
    UNAVAILABLE: 6,
    STALE: 5,
    ZERO_DEMAND: 4,
    INSUFFICIENT_HISTORY: 3,
    LOW_CONFIDENCE: 2,
    COMPUTED: 1,
  };
  return rank[a] >= rank[b] ? a : b;
}

// ============================================================================
// 1. calculateAvailableStock
// ============================================================================

export interface CalculateAvailableStockInput {
  onHandQty: number | null;
  reservedQty: number | null;
  damagedQty: number | null;
  blockedQty: number | null;
  reportedAvailableQty: number | null;
  inTransitQty: number | null;
  /** True when reported onHandQty still contains reserved units. False prevents double subtraction. */
  sourceIncludesReserved?: boolean;
  /** True when reported onHandQty still contains damaged units. False prevents double subtraction. */
  sourceIncludesDamaged?: boolean;
  /** True when reported onHandQty still contains blocked units. False prevents double subtraction. */
  sourceIncludesBlocked?: boolean;
  /** True if source erroneously includes in-transit stock inside primary physical qty. */
  sourceIncludesInTransit?: boolean;
  /** True when reportedAvailableQty already excluded reserved/damaged/blocked counts. */
  reportedAvailableAlreadyExcludesUnavailable?: boolean;
  /** Signed subsequent stock correction (e.g. -5 cycle count shrinkage, +4 count adjustment). */
  signedCorrectionQty?: number | null;
  snapshotAt?: string | null;
  asOfDate: string;
  staleAfterDays?: number;
  hasUnresolvedConflict?: boolean;
  sourceRecordIds?: string[];
}

export interface AvailableStockValue {
  onHandQty: number | null;
  reservedQty: number | null;
  damagedQty: number | null;
  blockedQty: number | null;
  availableQty: number | null;
  inTransitQty: number | null;
  isStale: boolean;
  ageDays: number | null;
}

export function calculateAvailableStock(
  input: CalculateAvailableStockInput,
): CalculationTraceResult<AvailableStockValue> {
  const asOfIso = input.asOfDate;
  const sourceIncludesReserved = input.sourceIncludesReserved ?? true;
  const sourceIncludesDamaged = input.sourceIncludesDamaged ?? true;
  const sourceIncludesBlocked = input.sourceIncludesBlocked ?? true;
  const sourceIncludesInTransit = input.sourceIncludesInTransit ?? false;
  const reportedExcludes =
    input.reportedAvailableAlreadyExcludesUnavailable ?? true;
  const staleAfterDays = input.staleAfterDays ?? 7;

  const warnings: CalculationWarning[] = [];
  const assumptions: string[] = [
    "All six stock buckets (onHand, reserved, damaged, blocked, available, inTransit) remain stored separately.",
    "inTransitQty is strictly excluded from destination availableQty before goods receipt.",
  ];

  const baseInputs: Record<string, unknown> = {
    onHandQty: input.onHandQty,
    reservedQty: input.reservedQty,
    damagedQty: input.damagedQty,
    blockedQty: input.blockedQty,
    reportedAvailableQty: input.reportedAvailableQty,
    inTransitQty: input.inTransitQty,
    sourceIncludesReserved,
    sourceIncludesDamaged,
    sourceIncludesBlocked,
    sourceIncludesInTransit,
    reportedAvailableAlreadyExcludesUnavailable: reportedExcludes,
    signedCorrectionQty: input.signedCorrectionQty ?? null,
    snapshotAt: input.snapshotAt ?? null,
    asOfDate: asOfIso,
  };

  if (input.hasUnresolvedConflict) {
    warnings.push({
      code: "UNRESOLVED_SOURCE_CONFLICT",
      message:
        "Competing inventory sources disagree without a configured ownership winner or manual resolution.",
    });
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: baseInputs,
      formulaOrRule: "AVAILABLE_BLOCKED_BY_UNRESOLVED_CONFLICT",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions,
      sourceRecords: { snapshots: input.sourceRecordIds ?? [] },
      calculatedAt: asOfIso,
      warnings,
    };
  }

  if (input.reportedAvailableQty === null && input.onHandQty === null) {
    warnings.push({
      code: "MISSING_STOCK_QUANTITIES",
      message:
        "Both reportedAvailableQty and onHandQty are null; stock cannot be coerced to 0.",
    });
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: baseInputs,
      formulaOrRule: "MISSING_STOCK_POSITION_UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions,
      sourceRecords: { snapshots: input.sourceRecordIds ?? [] },
      calculatedAt: asOfIso,
      warnings,
    };
  }

  let ageDays: number | null = null;
  let isStale = false;
  if (input.snapshotAt) {
    ageDays = Math.max(0, diffCalendarDays(input.snapshotAt, asOfIso));
    if (ageDays > staleAfterDays) {
      isStale = true;
      warnings.push({
        code: "STALE_INVENTORY_SNAPSHOT",
        message: `Latest inventory snapshot is ${String(ageDays)} days old (stale threshold: ${String(staleAfterDays)} days).`,
      });
    }
  }

  let available: number;
  let lowConfidence = false;
  let formulaOrRule: string;

  if (input.reportedAvailableQty !== null && reportedExcludes) {
    available = Math.max(0, input.reportedAvailableQty);
    formulaOrRule =
      "available = reportedAvailableQty (already excludes unavailable buckets; double subtraction prevented)";
    assumptions.push(
      "Used reportedAvailableQty directly because source semantics confirm reserved/damaged/blocked units are already excluded.",
    );

    if (input.onHandQty !== null) {
      const rDeduct = sourceIncludesReserved ? (input.reservedQty ?? 0) : 0;
      const dDeduct = sourceIncludesDamaged ? (input.damagedQty ?? 0) : 0;
      const bDeduct = sourceIncludesBlocked ? (input.blockedQty ?? 0) : 0;
      const tDeduct = sourceIncludesInTransit ? (input.inTransitQty ?? 0) : 0;
      const derived = Math.max(
        0,
        input.onHandQty - rDeduct - dDeduct - bDeduct - tDeduct,
      );
      if (derived !== available) {
        lowConfidence = true;
        warnings.push({
          code: "SOURCE_AVAILABLE_BUCKET_MISMATCH",
          message: `Reported available (${String(available)}) differs from derived onHand net (${String(derived)}).`,
        });
      }
    }
  } else if (input.onHandQty !== null) {
    const deductReserved = sourceIncludesReserved ? (input.reservedQty ?? 0) : 0;
    const deductDamaged = sourceIncludesDamaged ? (input.damagedQty ?? 0) : 0;
    const deductBlocked = sourceIncludesBlocked ? (input.blockedQty ?? 0) : 0;
    const deductInTransit = sourceIncludesInTransit ? (input.inTransitQty ?? 0) : 0;

    if (!sourceIncludesReserved && input.reservedQty !== null) {
      assumptions.push(
        "Source semantics mark reservedQty as already excluded from onHandQty; skipped deducting reservedQty to prevent double subtraction.",
      );
    }
    if (!sourceIncludesDamaged && input.damagedQty !== null) {
      assumptions.push(
        "Source semantics mark damagedQty as already excluded from onHandQty; skipped deducting damagedQty.",
      );
    }
    if (!sourceIncludesBlocked && input.blockedQty !== null) {
      assumptions.push(
        "Source semantics mark blockedQty as already excluded from onHandQty; skipped deducting blockedQty.",
      );
    }
    if (sourceIncludesInTransit && input.inTransitQty === null) {
      lowConfidence = true;
      warnings.push({
        code: "UNSEPARATED_IN_TRANSIT",
        message:
          "Source bundles in-transit units inside physical stock without an explicit inTransitQty breakdown.",
      });
    }

    const rawNet =
      input.onHandQty -
      deductReserved -
      deductDamaged -
      deductBlocked -
      deductInTransit;
    if (rawNet < 0) {
      lowConfidence = true;
      warnings.push({
        code: "NEGATIVE_AVAILABLE_CLAMPED",
        message: `On-hand net (${String(rawNet)}) was negative; clamped availableQty to 0.`,
      });
    }
    available = Math.max(0, rawNet);
    formulaOrRule =
      "available = max(0, onHand - (sourceIncludesReserved ? reserved : 0) - (sourceIncludesDamaged ? damaged : 0) - (sourceIncludesBlocked ? blocked : 0) - (sourceIncludesInTransit ? inTransit : 0))";
  } else {
    // Fallback when only reportedAvailableQty exists but flag wasn't marked clean
    available = Math.max(0, input.reportedAvailableQty ?? 0);
    formulaOrRule = "available = reportedAvailableQty";
  }

  if (
    input.signedCorrectionQty !== undefined &&
    input.signedCorrectionQty !== null &&
    input.signedCorrectionQty !== 0
  ) {
    const corrected = available + input.signedCorrectionQty;
    if (corrected < 0) {
      lowConfidence = true;
      warnings.push({
        code: "NEGATIVE_CORRECTION_EXCEEDED_STOCK",
        message: `Negative correction (${String(input.signedCorrectionQty)}) reduced available (${String(available)}) below zero (${String(corrected)}); clamped availableQty to 0.`,
      });
    }
    available = Math.max(0, corrected);
    assumptions.push(
      `Applied signed stock correction (${String(input.signedCorrectionQty)}) after snapshot baseline.`,
    );
  }

  const status: CalculationStatus = isStale
    ? "STALE"
    : lowConfidence
      ? "LOW_CONFIDENCE"
      : "COMPUTED";

  return {
    value: {
      onHandQty: input.onHandQty,
      reservedQty: input.reservedQty,
      damagedQty: input.damagedQty,
      blockedQty: input.blockedQty,
      availableQty: available,
      inTransitQty: input.inTransitQty,
      isStale,
      ageDays,
    },
    status,
    inputs: baseInputs,
    formulaOrRule,
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions,
    sourceRecords: { snapshots: input.sourceRecordIds ?? [] },
    calculatedAt: asOfIso,
    warnings,
  };
}

// ============================================================================
// 2. calculateEligibleInbound
// ============================================================================

export interface InboundPoLineInput {
  poLineId: string;
  poNumber: string;
  status: PoStatus;
  orderedQty: number;
  receivedQty: number;
  cancelledQty: number;
  expectedDeliveryDate: string | null;
  /** True when the same physical shipment is already reflected in warehouse on-hand/available or snapshot inTransit. */
  alreadyReflectedInStock?: boolean;
}

export interface InboundTransferLineInput {
  transferItemId: string;
  transferNumber: string;
  status: TransferStatus;
  requestedQty: number;
  shippedQty: number;
  receivedQty: number;
  expectedArrivalDate: string | null;
  alreadyReflectedInStock?: boolean;
}

export interface OtherApprovedSupplyInput {
  supplyId: string;
  qty: number;
  expectedArrivalDate: string | null;
  alreadyReflectedInAvailableStock?: boolean;
}

export interface ScheduledArrivalBatch {
  sourceType: "PO" | "TRANSFER" | "OTHER_APPROVED";
  refId: string;
  label: string;
  qty: number;
  expectedArrivalDate: string | null;
}

export interface CalculateEligibleInboundInput {
  purchaseOrderLines: InboundPoLineInput[];
  transferLines: InboundTransferLineInput[];
  otherApprovedSupply?: OtherApprovedSupplyInput[];
  asOfDate: string;
  horizonEndDate?: string | null;
}

export interface EligibleInboundValue {
  totalEligibleInboundQty: number;
  poInboundQty: number;
  transferInboundQty: number;
  otherApprovedInboundQty: number;
  unconfirmedPoQty: number;
  scheduledArrivals: ScheduledArrivalBatch[];
}

export function calculateEligibleInbound(
  input: CalculateEligibleInboundInput,
): CalculationTraceResult<EligibleInboundValue> {
  const warnings: CalculationWarning[] = [];
  const assumptions: string[] = [
    "Only CONFIRMED and PARTIALLY_RECEIVED purchase orders contribute remaining open quantities (ordered - received - cancelled).",
    "UNCONFIRMED, CANCELLED, and FULLY_RECEIVED POs are strictly excluded from eligible inbound.",
    "Only APPROVED and IN_TRANSIT stock transfers contribute remaining unreceived inbound units.",
    "Supply already reflected in destination stock/availableQty is excluded to guarantee zero double counting.",
  ];

  const poIds: string[] = [];
  const transferIds: string[] = [];
  const otherIds: string[] = [];
  const scheduledArrivals: ScheduledArrivalBatch[] = [];

  let poInboundQty = 0;
  let unconfirmedPoQty = 0;
  let transferInboundQty = 0;
  let otherApprovedInboundQty = 0;

  for (const line of input.purchaseOrderLines) {
    poIds.push(line.poLineId);
    if (line.status === "UNCONFIRMED") {
      const pending = Math.max(0, line.orderedQty - line.cancelledQty);
      unconfirmedPoQty += pending;
      if (pending > 0) {
        warnings.push({
          code: "UNCONFIRMED_PO_EXCLUDED",
          message: `PO ${line.poNumber} is UNCONFIRMED (${String(pending)} units) and excluded from eligible inbound.`,
        });
      }
      continue;
    }

    if (line.alreadyReflectedInStock) {
      warnings.push({
        code: "PO_ALREADY_IN_STOCK_EXCLUDED",
        message: `PO ${line.poNumber} skipped from inbound because it is already counted inside destination stock.`,
      });
      continue;
    }

    const open = calculateOpenPoQuantity({
      status: line.status,
      orderedQty: line.orderedQty,
      receivedQty: line.receivedQty,
      cancelledQty: line.cancelledQty,
    });
    if (open <= 0) continue;

    if (
      input.horizonEndDate &&
      line.expectedDeliveryDate &&
      line.expectedDeliveryDate.slice(0, 10) > input.horizonEndDate.slice(0, 10)
    ) {
      assumptions.push(
        `Excluded PO ${line.poNumber} (${String(open)} units) arriving after planning horizon (${line.expectedDeliveryDate.slice(0, 10)}).`,
      );
      continue;
    }

    if (!line.expectedDeliveryDate) {
      warnings.push({
        code: "MISSING_PO_EXPECTED_DELIVERY",
        message: `Open PO ${line.poNumber} (${String(open)} units) has no expectedDeliveryDate.`,
      });
    }

    poInboundQty += open;
    scheduledArrivals.push({
      sourceType: "PO",
      refId: line.poLineId,
      label: line.poNumber,
      qty: open,
      expectedArrivalDate: line.expectedDeliveryDate,
    });
  }

  for (const tr of input.transferLines) {
    transferIds.push(tr.transferItemId);
    if (tr.status !== "APPROVED" && tr.status !== "IN_TRANSIT") {
      continue;
    }
    if (tr.alreadyReflectedInStock) {
      warnings.push({
        code: "TRANSFER_ALREADY_IN_STOCK_EXCLUDED",
        message: `Transfer ${tr.transferNumber} skipped to avoid counting stock already reflected in destination warehouse.`,
      });
      continue;
    }

    const dispatchedOrReq =
      tr.status === "IN_TRANSIT" && tr.shippedQty > 0
        ? tr.shippedQty
        : tr.requestedQty;
    const openTr = Math.max(0, dispatchedOrReq - tr.receivedQty);
    if (openTr <= 0) continue;

    if (
      input.horizonEndDate &&
      tr.expectedArrivalDate &&
      tr.expectedArrivalDate.slice(0, 10) > input.horizonEndDate.slice(0, 10)
    ) {
      continue;
    }

    transferInboundQty += openTr;
    scheduledArrivals.push({
      sourceType: "TRANSFER",
      refId: tr.transferItemId,
      label: tr.transferNumber,
      qty: openTr,
      expectedArrivalDate: tr.expectedArrivalDate,
    });
  }

  for (const other of input.otherApprovedSupply ?? []) {
    otherIds.push(other.supplyId);
    if (other.alreadyReflectedInAvailableStock || other.qty <= 0) {
      if (other.alreadyReflectedInAvailableStock) {
        warnings.push({
          code: "OTHER_SUPPLY_ALREADY_IN_STOCK_EXCLUDED",
          message: `Approved supply ${other.supplyId} excluded because it is already counted in available stock.`,
        });
      }
      continue;
    }
    if (
      input.horizonEndDate &&
      other.expectedArrivalDate &&
      other.expectedArrivalDate.slice(0, 10) > input.horizonEndDate.slice(0, 10)
    ) {
      continue;
    }
    otherApprovedInboundQty += other.qty;
    scheduledArrivals.push({
      sourceType: "OTHER_APPROVED",
      refId: other.supplyId,
      label: other.supplyId,
      qty: other.qty,
      expectedArrivalDate: other.expectedArrivalDate,
    });
  }

  scheduledArrivals.sort((a, b) => {
    if (!a.expectedArrivalDate && !b.expectedArrivalDate) return 0;
    if (!a.expectedArrivalDate) return 1;
    if (!b.expectedArrivalDate) return -1;
    return a.expectedArrivalDate.localeCompare(b.expectedArrivalDate);
  });

  const totalEligibleInboundQty =
    poInboundQty + transferInboundQty + otherApprovedInboundQty;

  return {
    value: {
      totalEligibleInboundQty,
      poInboundQty,
      transferInboundQty,
      otherApprovedInboundQty,
      unconfirmedPoQty,
      scheduledArrivals,
    },
    status: "COMPUTED",
    inputs: {
      poLineCount: input.purchaseOrderLines.length,
      transferLineCount: input.transferLines.length,
      otherSupplyCount: input.otherApprovedSupply?.length ?? 0,
      horizonEndDate: input.horizonEndDate ?? null,
    },
    formulaOrRule:
      "eligibleInbound = sum(open CONFIRMED/PARTIAL POs) + sum(open APPROVED/IN_TRANSIT transfers) + non-overlapping approved supply",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions,
    sourceRecords: {
      purchaseOrderLines: poIds,
      transferLines: transferIds,
      otherApprovedSupply: otherIds,
    },
    calculatedAt: input.asOfDate,
    warnings,
  };
}

// ============================================================================
// 3. calculateHistoricalDailyDemand
// ============================================================================

export interface DailySalesObservation {
  recordId?: string;
  salesDate: string;
  unitsSold: number;
}

export interface SalesReturnObservation {
  returnId?: string;
  returnDate: string;
  returnedQty: number;
  deductFromDemand?: boolean;
}

export interface CalculateHistoricalDailyDemandInput {
  dailySales: DailySalesObservation[];
  returns?: SalesReturnObservation[];
  asOfDate: string;
  lookbackDays?: number;
  minUnavailableDays?: number;
  minHistoryDaysForForecast?: number;
  historyStartDate?: string | null;
}

export interface HistoricalDemandValue {
  dailyDemand: number;
  grossUnitsSold: number;
  returnedUnitsDeducted: number;
  netUnitsSold: number;
  observedDays: number;
  windowDays: number;
}

export function calculateHistoricalDailyDemand(
  input: CalculateHistoricalDailyDemandInput,
): CalculationTraceResult<HistoricalDemandValue> {
  const lookbackDays = input.lookbackDays ?? 30;
  const minUnavailableDays = input.minUnavailableDays ?? 7;
  const minHistoryDays = input.minHistoryDaysForForecast ?? 14;
  const warnings: CalculationWarning[] = [];
  const assumptions: string[] = [];

  const asOfDay = input.asOfDate.slice(0, 10);
  let windowStartDay = addDaysUtc(asOfDay, -(lookbackDays - 1));
  let windowDays = lookbackDays;

  if (input.historyStartDate) {
    const startDay = input.historyStartDate.slice(0, 10);
    if (startDay > windowStartDay && startDay <= asOfDay) {
      windowStartDay = startDay;
      windowDays = Math.max(1, diffCalendarDays(windowStartDay, asOfDay) + 1);
      assumptions.push(
        `Adjusted denominator window to ${String(windowDays)} days anchored to SKU historyStartDate (${startDay}).`,
      );
    }
  }

  const salesIds: string[] = [];
  const returnIds: string[] = [];
  const distinctDays = new Set<string>();

  let grossUnitsSold = 0;
  for (const s of input.dailySales) {
    const day = s.salesDate.slice(0, 10);
    if (day < windowStartDay || day > asOfDay) continue;
    if (s.recordId) salesIds.push(s.recordId);
    distinctDays.add(day);
    grossUnitsSold += s.unitsSold;
  }

  let returnedUnitsDeducted = 0;
  for (const r of input.returns ?? []) {
    const day = r.returnDate.slice(0, 10);
    if (day < windowStartDay || day > asOfDay) continue;
    if (r.returnId) returnIds.push(r.returnId);
    if (r.deductFromDemand !== false) {
      returnedUnitsDeducted += r.returnedQty;
      distinctDays.add(day);
    }
  }

  const observedDays = distinctDays.size;

  const traceInputs: Record<string, unknown> = {
    asOfDate: asOfDay,
    windowStartDay,
    windowDays,
    observedDays,
    grossUnitsSold,
    returnedUnitsDeducted,
    minUnavailableDays,
    minHistoryDaysForForecast: minHistoryDays,
  };

  if (observedDays === 0 || observedDays < minUnavailableDays) {
    warnings.push({
      code: "INSUFFICIENT_SALES_HISTORY_UNAVAILABLE",
      message: `Only ${String(observedDays)} day(s) of demand observations within [${windowStartDay}, ${asOfDay}]; minimum ${String(minUnavailableDays)} days required.`,
    });
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: traceInputs,
      formulaOrRule: "HISTORICAL_DEMAND_UNAVAILABLE_BELOW_MIN_DAYS",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [
        "Forecast and daily demand are suppressed rather than fabricated when sales history is below threshold.",
      ],
      sourceRecords: { salesDaily: salesIds, salesReturns: returnIds },
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const rawNet = grossUnitsSold - returnedUnitsDeducted;
  if (rawNet < 0) {
    warnings.push({
      code: "NEGATIVE_NET_DEMAND",
      message: `Returns (${String(returnedUnitsDeducted)}) exceeded gross units sold (${String(grossUnitsSold)}); net demand clamped to 0.`,
    });
    return {
      value: {
        dailyDemand: 0,
        grossUnitsSold,
        returnedUnitsDeducted,
        netUnitsSold: 0,
        observedDays,
        windowDays,
      },
      status: "LOW_CONFIDENCE",
      inputs: { ...traceInputs, rawNetUnits: rawNet },
      formulaOrRule:
        "historicalDailyDemand = max(0, grossUnitsSold - returnedUnitsDeducted) / windowDays",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [
        ...assumptions,
        "Negative net sales clamped to zero daily demand with explicit data-quality warning.",
      ],
      sourceRecords: { salesDaily: salesIds, salesReturns: returnIds },
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const dailyDemand = round4(rawNet / windowDays);

  if (rawNet === 0) {
    return {
      value: {
        dailyDemand: 0,
        grossUnitsSold,
        returnedUnitsDeducted,
        netUnitsSold: 0,
        observedDays,
        windowDays,
      },
      status: "ZERO_DEMAND",
      inputs: traceInputs,
      formulaOrRule:
        "historicalDailyDemand = (grossUnitsSold - returnedUnitsDeducted) / windowDays",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [
        ...assumptions,
        `Verified ${String(observedDays)} observation days with net zero demand.`,
      ],
      sourceRecords: { salesDaily: salesIds, salesReturns: returnIds },
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const isShort = observedDays < minHistoryDays;
  if (isShort) {
    warnings.push({
      code: "INSUFFICIENT_HISTORY_WARNING",
      message: `Observed ${String(observedDays)} demand days (recommended minimum: ${String(minHistoryDays)} days); interpret resulting velocity cautiously.`,
    });
  }

  return {
    value: {
      dailyDemand,
      grossUnitsSold,
      returnedUnitsDeducted,
      netUnitsSold: rawNet,
      observedDays,
      windowDays,
    },
    status: isShort ? "INSUFFICIENT_HISTORY" : "COMPUTED",
    inputs: traceInputs,
    formulaOrRule:
      "historicalDailyDemand = (grossUnitsSold - returnedUnitsDeducted) / windowDays",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [
      ...assumptions,
      `Computed average net sales over ${String(windowDays)}-day calendar window.`,
    ],
    sourceRecords: { salesDaily: salesIds, salesReturns: returnIds },
    calculatedAt: input.asOfDate,
    warnings,
  };
}

// ============================================================================
// 4. calculateForecastDailyDemand (input contract + deterministic baseline)
// ============================================================================

export type ForecastMethod =
  | "TRAILING_MEAN"
  | "WEIGHTED_RECENT_MEAN"
  | "MANUAL_OVERRIDE";

export interface CalculateForecastDailyDemandInput {
  historical: CalculationTraceResult<HistoricalDemandValue>;
  method?: ForecastMethod;
  recent7DayDailyDemand?: number | null;
  recentWeight?: number;
  seasonalityFactor?: number | null;
  promotionalFactor?: number | null;
  manualOverrideDailyDemand?: number | null;
  asOfDate: string;
}

export interface ForecastDemandValue {
  dailyDemand: number;
  method: ForecastMethod;
  historyDaysUsed: number;
}

export function calculateForecastDailyDemand(
  input: CalculateForecastDailyDemandInput,
): CalculationTraceResult<ForecastDemandValue> {
  const method = input.method ?? "TRAILING_MEAN";
  const seasonality = input.seasonalityFactor ?? 1;
  const promo = input.promotionalFactor ?? 1;
  const recentWeight = input.recentWeight ?? 0.6;
  const warnings: CalculationWarning[] = [...input.historical.warnings];
  const assumptions: string[] = [];

  if (method === "MANUAL_OVERRIDE") {
    if (
      input.manualOverrideDailyDemand === undefined ||
      input.manualOverrideDailyDemand === null ||
      input.manualOverrideDailyDemand < 0
    ) {
      return {
        value: null,
        status: "UNAVAILABLE",
        inputs: {
          method,
          manualOverrideDailyDemand: input.manualOverrideDailyDemand ?? null,
        },
        formulaOrRule: "FORECAST_MANUAL_OVERRIDE_MISSING",
        formulaVersion: CALCULATION_ENGINE_VERSION,
        assumptions: ["Manual forecast override selected without a valid non-negative rate."],
        sourceRecords: input.historical.sourceRecords,
        calculatedAt: input.asOfDate,
        warnings,
      };
    }

    const rate = round4(input.manualOverrideDailyDemand * seasonality * promo);
    return {
      value: {
        dailyDemand: rate,
        method,
        historyDaysUsed: input.historical.value?.observedDays ?? 0,
      },
      status: rate === 0 ? "ZERO_DEMAND" : "COMPUTED",
      inputs: {
        method,
        manualOverrideDailyDemand: input.manualOverrideDailyDemand,
        seasonalityFactor: seasonality,
        promotionalFactor: promo,
      },
      formulaOrRule:
        "forecastDailyDemand = manualOverrideDailyDemand * seasonalityFactor * promotionalFactor",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: ["Using operator-supplied manual daily demand override."],
      sourceRecords: input.historical.sourceRecords,
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  if (
    input.historical.status === "UNAVAILABLE" ||
    input.historical.value === null
  ) {
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: {
        method,
        historicalStatus: input.historical.status,
      },
      formulaOrRule: "FORECAST_UNAVAILABLE_WITHOUT_HISTORY",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [
        "Forecast demand refuses to guess when historical demand is UNAVAILABLE.",
      ],
      sourceRecords: input.historical.sourceRecords,
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const baseRate = input.historical.value.dailyDemand;
  let blendedRate = baseRate;
  let formulaOrRule =
    "forecastDailyDemand = historicalDailyDemand * seasonalityFactor * promotionalFactor";

  if (
    method === "WEIGHTED_RECENT_MEAN" &&
    input.recent7DayDailyDemand !== undefined &&
    input.recent7DayDailyDemand !== null &&
    input.recent7DayDailyDemand >= 0
  ) {
    blendedRate =
      recentWeight * input.recent7DayDailyDemand +
      (1 - recentWeight) * baseRate;
    formulaOrRule =
      "forecastDailyDemand = (recentWeight * recent7DayRate + (1 - recentWeight) * historicalDailyDemand) * seasonalityFactor * promotionalFactor";
    assumptions.push(
      `Weighted recent 7-day demand (${String(recentWeight)}) against lookback baseline.`,
    );
  } else {
    assumptions.push("Deterministic trailing mean from historical net sales.");
  }

  const finalDaily = round4(Math.max(0, blendedRate * seasonality * promo));

  return {
    value: {
      dailyDemand: finalDaily,
      method,
      historyDaysUsed: input.historical.value.observedDays,
    },
    status: finalDaily === 0 ? "ZERO_DEMAND" : input.historical.status,
    inputs: {
      method,
      historicalDailyDemand: baseRate,
      recent7DayDailyDemand: input.recent7DayDailyDemand ?? null,
      recentWeight,
      seasonalityFactor: seasonality,
      promotionalFactor: promo,
    },
    formulaOrRule,
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions,
    sourceRecords: input.historical.sourceRecords,
    calculatedAt: input.asOfDate,
    warnings,
  };
}

// ============================================================================
// 5. calculateSafetyStock
// ============================================================================

export type SafetyStockStrategyMethod =
  | "DAYS_OF_COVER"
  | "STATISTICAL_SERVICE_LEVEL";

export interface CalculateSafetyStockInput {
  forecast: CalculationTraceResult<ForecastDemandValue>;
  method?: SafetyStockStrategyMethod;
  safetyStockDays: number | null;
  targetServiceLevelPct?: number | null;
  demandStdDevDaily?: number | null;
  leadTimeDays?: number | null;
  asOfDate: string;
}

export interface SafetyStockValue {
  units: number;
  method: SafetyStockStrategyMethod;
  safetyStockDays: number | null;
}

export function calculateSafetyStock(
  input: CalculateSafetyStockInput,
): CalculationTraceResult<SafetyStockValue> {
  const method = input.method ?? "DAYS_OF_COVER";
  const warnings: CalculationWarning[] = [];

  if (method === "STATISTICAL_SERVICE_LEVEL") {
    warnings.push({
      code: "STATISTICAL_MODEL_NOT_ACTIVE_IN_MVP",
      message:
        "Statistical service-level safety stock is reserved for future variance modeling; switch to configurable DAYS_OF_COVER.",
    });
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: {
        method,
        targetServiceLevelPct: input.targetServiceLevelPct ?? null,
        demandStdDevDaily: input.demandStdDevDaily ?? null,
        leadTimeDays: input.leadTimeDays ?? null,
      },
      formulaOrRule: "SAFETY_STOCK_STATISTICAL_UNIMPLEMENTED",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [
        "MVP refuses to simulate statistical z-score models silently when DAYS_OF_COVER is not configured.",
      ],
      sourceRecords: input.forecast.sourceRecords,
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  if (
    input.forecast.value === null ||
    input.forecast.status === "UNAVAILABLE" ||
    input.safetyStockDays === null ||
    input.safetyStockDays < 0
  ) {
    if (input.safetyStockDays === null) {
      warnings.push({
        code: "MISSING_SAFETY_STOCK_DAYS",
        message: "safetyStockDays is null; cannot compute buffer.",
      });
    }
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: {
        method,
        forecastDailyDemand: input.forecast.value?.dailyDemand ?? null,
        safetyStockDays: input.safetyStockDays,
      },
      formulaOrRule: "SAFETY_STOCK_UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: ["Requires valid forecast daily demand and configured safetyStockDays."],
      sourceRecords: input.forecast.sourceRecords,
      calculatedAt: input.asOfDate,
      warnings: [...input.forecast.warnings, ...warnings],
    };
  }

  const units = round4(input.forecast.value.dailyDemand * input.safetyStockDays);

  return {
    value: {
      units,
      method: "DAYS_OF_COVER",
      safetyStockDays: input.safetyStockDays,
    },
    status: input.forecast.value.dailyDemand === 0 ? "ZERO_DEMAND" : input.forecast.status,
    inputs: {
      method: "DAYS_OF_COVER",
      forecastDailyDemand: input.forecast.value.dailyDemand,
      safetyStockDays: input.safetyStockDays,
    },
    formulaOrRule: "safetyStock = forecastDailyDemand * safetyStockDays",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [
      `Using transparent MVP DAYS_OF_COVER buffer (${String(input.safetyStockDays)} days).`,
    ],
    sourceRecords: input.forecast.sourceRecords,
    calculatedAt: input.asOfDate,
    warnings: [...input.forecast.warnings],
  };
}

// ============================================================================
// 6. calculateStockCover
// ============================================================================

export interface CalculateStockCoverInput {
  availableStock: CalculationTraceResult<AvailableStockValue>;
  forecast: CalculationTraceResult<ForecastDemandValue>;
  asOfDate: string;
}

export interface StockCoverValue {
  coverDays: number | null;
  depletable: boolean;
}

export function calculateStockCover(
  input: CalculateStockCoverInput,
): CalculationTraceResult<StockCoverValue> {
  const availableQty = input.availableStock.value?.availableQty ?? null;
  const dailyDemand = input.forecast.value?.dailyDemand ?? null;
  const combinedWarnings = [
    ...input.availableStock.warnings,
    ...input.forecast.warnings,
  ];

  if (
    availableQty === null ||
    input.availableStock.status === "UNAVAILABLE" ||
    dailyDemand === null ||
    input.forecast.status === "UNAVAILABLE"
  ) {
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: { availableQty, forecastDailyDemand: dailyDemand },
      formulaOrRule: "STOCK_COVER_UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: ["Stock cover requires valid available stock and forecast demand."],
      sourceRecords: {
        ...input.availableStock.sourceRecords,
        ...input.forecast.sourceRecords,
      },
      calculatedAt: input.asOfDate,
      warnings: combinedWarnings,
    };
  }

  if (dailyDemand === 0) {
    return {
      value: { coverDays: null, depletable: false },
      status: "ZERO_DEMAND",
      inputs: { availableQty, forecastDailyDemand: 0 },
      formulaOrRule:
        "stockCover = undefined when forecastDailyDemand == 0 (never infinite)",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [
        "Forecast demand is zero; coverDays set to null with ZERO_DEMAND status instead of returning Infinity.",
      ],
      sourceRecords: {
        ...input.availableStock.sourceRecords,
        ...input.forecast.sourceRecords,
      },
      calculatedAt: input.asOfDate,
      warnings: [
        ...combinedWarnings,
        {
          code: "ZERO_DEMAND_NO_COVER_DAYS",
          message:
            "Forecast demand is 0 units/day; days of stock cover cannot be computed.",
        },
      ],
    };
  }

  const coverDays = round4(availableQty / dailyDemand);

  return {
    value: { coverDays, depletable: true },
    status: worseStatus(input.availableStock.status, input.forecast.status),
    inputs: { availableQty, forecastDailyDemand: dailyDemand },
    formulaOrRule: "stockCover = availableStock / forecastDailyDemand",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [],
    sourceRecords: {
      ...input.availableStock.sourceRecords,
      ...input.forecast.sourceRecords,
    },
    calculatedAt: input.asOfDate,
    warnings: combinedWarnings,
  };
}

// ============================================================================
// 7. calculateLeadTimeDemand
// ============================================================================

export interface CalculateLeadTimeDemandInput {
  forecast: CalculationTraceResult<ForecastDemandValue>;
  supplierLeadTimeDays: number | null;
  asOfDate: string;
}

export function calculateLeadTimeDemand(
  input: CalculateLeadTimeDemandInput,
): CalculationTraceResult<number> {
  const dailyDemand = input.forecast.value?.dailyDemand ?? null;
  const warnings = [...input.forecast.warnings];

  if (
    input.supplierLeadTimeDays === null ||
    input.supplierLeadTimeDays < 0
  ) {
    warnings.push({
      code: "MISSING_SUPPLIER_LEAD_TIME",
      message:
        "Supplier lead time is missing or invalid; never coerced to 0.",
    });
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: {
        forecastDailyDemand: dailyDemand,
        supplierLeadTimeDays: input.supplierLeadTimeDays,
      },
      formulaOrRule: "LEAD_TIME_DEMAND_UNAVAILABLE_MISSING_LEAD_TIME",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: ["Lead-time demand requires a known supplier lead time."],
      sourceRecords: input.forecast.sourceRecords,
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  if (dailyDemand === null || input.forecast.status === "UNAVAILABLE") {
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: {
        forecastDailyDemand: null,
        supplierLeadTimeDays: input.supplierLeadTimeDays,
      },
      formulaOrRule: "LEAD_TIME_DEMAND_UNAVAILABLE_NO_FORECAST",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [],
      sourceRecords: input.forecast.sourceRecords,
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const units = round4(dailyDemand * input.supplierLeadTimeDays);
  return {
    value: units,
    status: dailyDemand === 0 ? "ZERO_DEMAND" : input.forecast.status,
    inputs: {
      forecastDailyDemand: dailyDemand,
      supplierLeadTimeDays: input.supplierLeadTimeDays,
    },
    formulaOrRule:
      "leadTimeDemand = forecastDailyDemand * supplierLeadTimeDays",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [],
    sourceRecords: input.forecast.sourceRecords,
    calculatedAt: input.asOfDate,
    warnings,
  };
}

// ============================================================================
// 8. calculateReorderPoint
// ============================================================================

export interface CalculateReorderPointInput {
  leadTimeDemand: CalculationTraceResult<number>;
  safetyStock: CalculationTraceResult<SafetyStockValue>;
  asOfDate: string;
}

export function calculateReorderPoint(
  input: CalculateReorderPointInput,
): CalculationTraceResult<number> {
  const ltd = input.leadTimeDemand.value;
  const ss = input.safetyStock.value?.units ?? null;
  const warnings = [
    ...input.leadTimeDemand.warnings,
    ...input.safetyStock.warnings,
  ];

  if (
    ltd === null ||
    ss === null ||
    input.leadTimeDemand.status === "UNAVAILABLE" ||
    input.safetyStock.status === "UNAVAILABLE"
  ) {
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: { leadTimeDemand: ltd, safetyStock: ss },
      formulaOrRule: "REORDER_POINT_UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [],
      sourceRecords: {
        ...input.leadTimeDemand.sourceRecords,
        ...input.safetyStock.sourceRecords,
      },
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const rop = round4(ltd + ss);
  return {
    value: rop,
    status: worseStatus(input.leadTimeDemand.status, input.safetyStock.status),
    inputs: { leadTimeDemand: ltd, safetyStock: ss },
    formulaOrRule: "reorderPoint = leadTimeDemand + safetyStock",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [],
    sourceRecords: {
      ...input.leadTimeDemand.sourceRecords,
      ...input.safetyStock.sourceRecords,
    },
    calculatedAt: input.asOfDate,
    warnings,
  };
}

// ============================================================================
// 9. calculateTargetStock
// ============================================================================

export interface CalculateTargetStockInput {
  forecast: CalculationTraceResult<ForecastDemandValue>;
  supplierLeadTimeDays: number | null;
  reviewPeriodDays: number | null;
  safetyStock: CalculationTraceResult<SafetyStockValue>;
  asOfDate: string;
}

export function calculateTargetStock(
  input: CalculateTargetStockInput,
): CalculationTraceResult<number> {
  const dailyDemand = input.forecast.value?.dailyDemand ?? null;
  const ss = input.safetyStock.value?.units ?? null;
  const warnings = [
    ...input.forecast.warnings,
    ...input.safetyStock.warnings,
  ];

  if (
    dailyDemand === null ||
    input.forecast.status === "UNAVAILABLE" ||
    ss === null ||
    input.safetyStock.status === "UNAVAILABLE" ||
    input.supplierLeadTimeDays === null ||
    input.supplierLeadTimeDays < 0 ||
    input.reviewPeriodDays === null ||
    input.reviewPeriodDays < 0
  ) {
    if (input.supplierLeadTimeDays === null) {
      warnings.push({
        code: "MISSING_SUPPLIER_LEAD_TIME",
        message: "Target stock requires verified supplierLeadTimeDays.",
      });
    }
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: {
        forecastDailyDemand: dailyDemand,
        supplierLeadTimeDays: input.supplierLeadTimeDays,
        reviewPeriodDays: input.reviewPeriodDays,
        safetyStock: ss,
      },
      formulaOrRule: "TARGET_STOCK_UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [],
      sourceRecords: {
        ...input.forecast.sourceRecords,
        ...input.safetyStock.sourceRecords,
      },
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const target = round4(
    dailyDemand * (input.supplierLeadTimeDays + input.reviewPeriodDays) + ss,
  );
  return {
    value: target,
    status: worseStatus(input.forecast.status, input.safetyStock.status),
    inputs: {
      forecastDailyDemand: dailyDemand,
      supplierLeadTimeDays: input.supplierLeadTimeDays,
      reviewPeriodDays: input.reviewPeriodDays,
      safetyStock: ss,
    },
    formulaOrRule:
      "targetStock = forecastDailyDemand * (supplierLeadTimeDays + reviewPeriodDays) + safetyStock",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [],
    sourceRecords: {
      ...input.forecast.sourceRecords,
      ...input.safetyStock.sourceRecords,
    },
    calculatedAt: input.asOfDate,
    warnings,
  };
}

// ============================================================================
// 10. calculateNetPurchaseRequirement
// ============================================================================

export interface CalculateNetPurchaseRequirementInput {
  targetStock: CalculationTraceResult<number>;
  availableStock: CalculationTraceResult<AvailableStockValue>;
  eligibleInbound: CalculationTraceResult<EligibleInboundValue>;
  otherApprovedIncomingSupplyNotInStock?: number;
  asOfDate: string;
}

export interface NetPurchaseRequirementValue {
  netRequirementExact: number;
  recommendedOrderQty: number;
  targetStockQty: number;
  availableQty: number;
  eligibleInboundQty: number;
  otherApprovedSupplyQty: number;
}

export function calculateNetPurchaseRequirement(
  input: CalculateNetPurchaseRequirementInput,
): CalculationTraceResult<NetPurchaseRequirementValue> {
  const target = input.targetStock.value;
  const available = input.availableStock.value?.availableQty ?? null;
  const inbound = input.eligibleInbound.value?.totalEligibleInboundQty ?? 0;
  const other = Math.max(0, input.otherApprovedIncomingSupplyNotInStock ?? 0);

  const warnings = [
    ...input.targetStock.warnings,
    ...input.availableStock.warnings,
    ...input.eligibleInbound.warnings,
  ];

  if (
    target === null ||
    input.targetStock.status === "UNAVAILABLE" ||
    available === null ||
    input.availableStock.status === "UNAVAILABLE"
  ) {
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: {
        targetStock: target,
        availableStock: available,
        eligibleInbound: inbound,
        otherApprovedIncomingSupplyNotInStock: other,
      },
      formulaOrRule: "NET_PURCHASE_REQUIREMENT_UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [],
      sourceRecords: {
        ...input.targetStock.sourceRecords,
        ...input.availableStock.sourceRecords,
        ...input.eligibleInbound.sourceRecords,
      },
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const netExact = Math.max(0, round4(target - available - inbound - other));
  const recommendedOrderQty = Math.ceil(netExact);

  return {
    value: {
      netRequirementExact: netExact,
      recommendedOrderQty,
      targetStockQty: target,
      availableQty: available,
      eligibleInboundQty: inbound,
      otherApprovedSupplyQty: other,
    },
    status: worseStatus(input.targetStock.status, input.availableStock.status),
    inputs: {
      targetStock: target,
      availableStock: available,
      eligibleInbound: inbound,
      otherApprovedIncomingSupplyNotInStock: other,
    },
    formulaOrRule:
      "netPurchaseRequirement = max(0, targetStock - availableStock - eligibleInbound - otherApprovedIncomingSupply)",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [
      "Purchase order and transfer quantities already included inside available stock are excluded from eligible inbound.",
    ],
    sourceRecords: {
      ...input.targetStock.sourceRecords,
      ...input.availableStock.sourceRecords,
      ...input.eligibleInbound.sourceRecords,
    },
    calculatedAt: input.asOfDate,
    warnings,
  };
}

// ============================================================================
// 11. calculateStockoutDate
// ============================================================================

export interface StockoutGapWindow {
  stockoutStartDate: string;
  resumedAtDate: string | null;
  uncoveredDays: number | null;
}

export interface CalculateStockoutDateInput {
  availableStock: CalculationTraceResult<AvailableStockValue>;
  forecast: CalculationTraceResult<ForecastDemandValue>;
  eligibleInbound: CalculationTraceResult<EligibleInboundValue>;
  asOfDate: string;
}

export interface StockoutProjectionValue {
  stockoutDate: string | null;
  daysUntilStockout: number | null;
  hasPartialStockout: boolean;
  gapWindows: StockoutGapWindow[];
}

export function calculateStockoutDate(
  input: CalculateStockoutDateInput,
): CalculationTraceResult<StockoutProjectionValue> {
  const available = input.availableStock.value?.availableQty ?? null;
  const dailyDemand = input.forecast.value?.dailyDemand ?? null;
  const asOfDay = input.asOfDate.slice(0, 10);
  const warnings = [
    ...input.availableStock.warnings,
    ...input.forecast.warnings,
    ...input.eligibleInbound.warnings,
  ];

  if (
    available === null ||
    input.availableStock.status === "UNAVAILABLE" ||
    dailyDemand === null ||
    input.forecast.status === "UNAVAILABLE"
  ) {
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: { availableQty: available, forecastDailyDemand: dailyDemand },
      formulaOrRule: "STOCKOUT_DATE_UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [],
      sourceRecords: {
        ...input.availableStock.sourceRecords,
        ...input.forecast.sourceRecords,
        ...input.eligibleInbound.sourceRecords,
      },
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  if (dailyDemand === 0) {
    return {
      value: {
        stockoutDate: null,
        daysUntilStockout: null,
        hasPartialStockout: false,
        gapWindows: [],
      },
      status: "ZERO_DEMAND",
      inputs: { availableQty: available, forecastDailyDemand: 0 },
      formulaOrRule: "STOCKOUT_NONE_WHEN_ZERO_DEMAND",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: ["Forecast demand is zero; no stockout date projected."],
      sourceRecords: {
        ...input.availableStock.sourceRecords,
        ...input.forecast.sourceRecords,
      },
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  let currentQty = available;
  let currentDay = asOfDay;
  const gapWindows: StockoutGapWindow[] = [];
  let firstStockoutDate: string | null = available === 0 ? asOfDay : null;

  const datedArrivals = (input.eligibleInbound.value?.scheduledArrivals ?? [])
    .filter((a) => a.expectedArrivalDate !== null && a.qty > 0)
    .map((a) => ({
      day: (a.expectedArrivalDate as string).slice(0, 10),
      qty: a.qty,
    }))
    .sort((a, b) => a.day.localeCompare(b.day));

  for (const arrival of datedArrivals) {
    const daysCovered = Math.floor(currentQty / dailyDemand);
    const depletionDay = addDaysUtc(currentDay, daysCovered);

    if (arrival.day > depletionDay) {
      // Partial stockout occurs before replenishment arrives!
      if (!firstStockoutDate) {
        firstStockoutDate = depletionDay;
      }
      gapWindows.push({
        stockoutStartDate: depletionDay,
        resumedAtDate: arrival.day,
        uncoveredDays: diffCalendarDays(depletionDay, arrival.day),
      });
      currentQty = arrival.qty;
      currentDay = arrival.day;
    } else {
      const elapsedDays = Math.max(0, diffCalendarDays(currentDay, arrival.day));
      const remainingBeforeArrival = Math.max(
        0,
        currentQty - elapsedDays * dailyDemand,
      );
      currentQty = remainingBeforeArrival + arrival.qty;
      currentDay = arrival.day;
    }
  }

  const finalDaysCovered = Math.floor(currentQty / dailyDemand);
  const finalDepletionDay = addDaysUtc(currentDay, finalDaysCovered);
  if (!firstStockoutDate) {
    firstStockoutDate = finalDepletionDay;
  }

  const daysUntilFirst = diffCalendarDays(asOfDay, firstStockoutDate);
  const hasPartialStockout = gapWindows.length > 0;

  return {
    value: {
      stockoutDate: firstStockoutDate,
      daysUntilStockout: Math.max(0, daysUntilFirst),
      hasPartialStockout,
      gapWindows,
    },
    status: worseStatus(input.availableStock.status, input.forecast.status),
    inputs: {
      availableQty: available,
      forecastDailyDemand: dailyDemand,
      datedArrivalsCount: datedArrivals.length,
    },
    formulaOrRule:
      "stockoutDate = earliest depletion day across chronological consumption and scheduled inbound arrivals",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [
      "Whole-day floor(availableQty / forecastDailyDemand) projection anchored to asOfDate.",
      ...(hasPartialStockout
        ? ["Partial stockout detected prior to scheduled replenishment delivery."]
        : []),
    ],
    sourceRecords: {
      ...input.availableStock.sourceRecords,
      ...input.forecast.sourceRecords,
      ...input.eligibleInbound.sourceRecords,
    },
    calculatedAt: input.asOfDate,
    warnings,
  };
}

// ============================================================================
// 12. calculateExcessUnits
// ============================================================================

export interface CalculateExcessUnitsInput {
  availableStock: CalculationTraceResult<AvailableStockValue>;
  targetStock: CalculationTraceResult<number>;
  asOfDate: string;
}

export function calculateExcessUnits(
  input: CalculateExcessUnitsInput,
): CalculationTraceResult<number> {
  const available = input.availableStock.value?.availableQty ?? null;
  const target = input.targetStock.value;
  const warnings = [
    ...input.availableStock.warnings,
    ...input.targetStock.warnings,
  ];

  if (
    available === null ||
    input.availableStock.status === "UNAVAILABLE" ||
    target === null ||
    input.targetStock.status === "UNAVAILABLE"
  ) {
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: { availableQty: available, targetStock: target },
      formulaOrRule: "EXCESS_UNITS_UNAVAILABLE",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: ["Excess units require valid available stock and computed target stock."],
      sourceRecords: {
        ...input.availableStock.sourceRecords,
        ...input.targetStock.sourceRecords,
      },
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const excess = round4(Math.max(0, available - target));
  return {
    value: excess,
    status: worseStatus(input.availableStock.status, input.targetStock.status),
    inputs: { availableQty: available, targetStock: target },
    formulaOrRule: "excessUnits = max(0, availableStock - targetStock)",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [],
    sourceRecords: {
      ...input.availableStock.sourceRecords,
      ...input.targetStock.sourceRecords,
    },
    calculatedAt: input.asOfDate,
    warnings,
  };
}

// ============================================================================
// 13. calculateExcessValue
// ============================================================================

export type VerifiedCostBasis =
  | "SKU_UNIT_COST"
  | "SUPPLIER_PRIMARY_COST"
  | "SNAPSHOT_UNIT_COST";

export interface CalculateExcessValueInput {
  excessUnits: CalculationTraceResult<number>;
  unitCost: number | null;
  costBasis?: VerifiedCostBasis | null;
  currencyCode?: string;
  asOfDate: string;
}

export interface ExcessValueResult {
  amount: number;
  currencyCode: string;
  costBasis: VerifiedCostBasis;
  unitCost: number;
}

export function calculateExcessValue(
  input: CalculateExcessValueInput,
): CalculationTraceResult<ExcessValueResult> {
  const units = input.excessUnits.value;
  const currencyCode = input.currencyCode ?? "INR";
  const warnings = [...input.excessUnits.warnings];

  if (units === null || input.excessUnits.status === "UNAVAILABLE") {
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: {
        excessUnits: null,
        unitCost: input.unitCost,
        costBasis: input.costBasis ?? null,
      },
      formulaOrRule: "EXCESS_VALUE_UNAVAILABLE_NO_EXCESS_UNITS",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: [],
      sourceRecords: input.excessUnits.sourceRecords,
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  if (input.unitCost === null || input.unitCost < 0 || !input.costBasis) {
    warnings.push({
      code: "MISSING_UNIT_COST",
      message:
        "Verified unit cost is missing; monetary excess value is UNAVAILABLE and never coerced to 0.",
    });
    return {
      value: null,
      status: "UNAVAILABLE",
      inputs: {
        excessUnits: units,
        unitCost: input.unitCost,
        costBasis: input.costBasis ?? null,
        currencyCode,
      },
      formulaOrRule: "EXCESS_VALUE_UNAVAILABLE_MISSING_COST",
      formulaVersion: CALCULATION_ENGINE_VERSION,
      assumptions: ["Missing unit cost stays null/UNAVAILABLE rather than fabricating 0 INR."],
      sourceRecords: input.excessUnits.sourceRecords,
      calculatedAt: input.asOfDate,
      warnings,
    };
  }

  const amount = round2(units * input.unitCost);
  return {
    value: {
      amount,
      currencyCode,
      costBasis: input.costBasis,
      unitCost: input.unitCost,
    },
    status: input.excessUnits.status,
    inputs: {
      excessUnits: units,
      unitCost: input.unitCost,
      costBasis: input.costBasis,
      currencyCode,
    },
    formulaOrRule: "excessValue = round2(excessUnits * verifiedUnitCost)",
    formulaVersion: CALCULATION_ENGINE_VERSION,
    assumptions: [`Valued at verified ${input.costBasis} (${String(input.unitCost)} ${currencyCode}).`],
    sourceRecords: input.excessUnits.sourceRecords,
    calculatedAt: input.asOfDate,
    warnings,
  };
}
