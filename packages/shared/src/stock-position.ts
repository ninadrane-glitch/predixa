import type {
  PurchaseOrderLineInput,
  ReconciledStockPosition,
  StockBuckets,
} from "./types.js";

/**
 * Deterministically reconciles stock buckets while enforcing:
 * 1. Missing (`null`) values are never silently treated as `0`.
 * 2. `inTransitQty` is never added to `availableQty`.
 * 3. Component discrepancies are surfaced as explicit warnings.
 */
export function reconcileStockBuckets(buckets: StockBuckets): ReconciledStockPosition {
  const assumptions: string[] = [
    "inTransitQty is excluded from destination availableQty until goods receipt.",
  ];
  const warnings: string[] = [];

  if (buckets.availableQty === null && buckets.onHandQty === null) {
    return {
      ...buckets,
      status: "UNAVAILABLE",
      formulaOrRule: "AVAILABLE_STOCK_UNAVAILABLE: missing both availableQty and onHandQty",
      assumptions,
      warnings: ["Both availableQty and onHandQty are missing; stock position cannot be inferred as zero."],
    };
  }

  if (buckets.availableQty === null && buckets.onHandQty !== null) {
    const missingSubBuckets: string[] = [];
    if (buckets.reservedQty === null) missingSubBuckets.push("reservedQty");
    if (buckets.damagedQty === null) missingSubBuckets.push("damagedQty");
    if (buckets.blockedQty === null) missingSubBuckets.push("blockedQty");

    if (missingSubBuckets.length > 0) {
      assumptions.push(
        `Missing deduction buckets treated as 0 during derived available calculation: ${missingSubBuckets.join(", ")}.`,
      );
    }

    const derivedAvailable = Math.max(
      0,
      buckets.onHandQty -
        (buckets.reservedQty ?? 0) -
        (buckets.damagedQty ?? 0) -
        (buckets.blockedQty ?? 0),
    );

    return {
      ...buckets,
      availableQty: derivedAvailable,
      status: missingSubBuckets.length > 0 ? "LOW_CONFIDENCE" : "AVAILABLE",
      formulaOrRule:
        "availableQty = max(0, onHandQty - coalesce(reservedQty,0) - coalesce(damagedQty,0) - coalesce(blockedQty,0))",
      assumptions,
      warnings,
    };
  }

  // Explicit availableQty was provided.
  if (
    buckets.onHandQty !== null &&
    buckets.reservedQty !== null &&
    buckets.damagedQty !== null &&
    buckets.blockedQty !== null
  ) {
    const expectedAvailable = Math.max(
      0,
      buckets.onHandQty - buckets.reservedQty - buckets.damagedQty - buckets.blockedQty,
    );
    if (expectedAvailable !== buckets.availableQty) {
      warnings.push(
        `Reported availableQty (${String(buckets.availableQty)}) differs from onHand - reserved - damaged - blocked (${String(expectedAvailable)}).`,
      );
    }
  }

  return {
    ...buckets,
    status: warnings.length > 0 ? "LOW_CONFIDENCE" : "AVAILABLE",
    formulaOrRule: "availableQty = reported availableQty (validated against component buckets)",
    assumptions,
    warnings,
  };
}

/**
 * Computes open inbound supply for a PO line without double-counting received or cancelled units,
 * and strictly excluding UNCONFIRMED, CANCELLED, and FULLY_RECEIVED purchase orders.
 */
export function calculateOpenPoQuantity(line: PurchaseOrderLineInput): number {
  if (
    line.status === "UNCONFIRMED" ||
    line.status === "CANCELLED" ||
    line.status === "FULLY_RECEIVED"
  ) {
    return 0;
  }

  return Math.max(0, line.orderedQty - line.receivedQty - line.cancelledQty);
}
