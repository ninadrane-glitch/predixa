import { describe, expect, it } from "vitest";
import { formatCurrencyAmount } from "./currency.js";
import { calculateOpenPoQuantity, reconcileStockBuckets } from "./stock-position.js";

describe("reconcileStockBuckets", () => {
  it("never counts inTransitQty in derived availableQty", () => {
    const result = reconcileStockBuckets({
      onHandQty: 100,
      reservedQty: 20,
      damagedQty: 5,
      blockedQty: 5,
      availableQty: null,
      inTransitQty: 50,
    });

    expect(result.availableQty).toBe(70);
    expect(result.inTransitQty).toBe(50);
    expect(result.status).toBe("AVAILABLE");
  });

  it("returns UNAVAILABLE instead of 0 when both onHandQty and availableQty are missing", () => {
    const result = reconcileStockBuckets({
      onHandQty: null,
      reservedQty: null,
      damagedQty: null,
      blockedQty: null,
      availableQty: null,
      inTransitQty: 40,
    });

    expect(result.availableQty).toBeNull();
    expect(result.status).toBe("UNAVAILABLE");
  });

  it("flags discrepancy warning when reported availableQty mismatches component buckets", () => {
    const result = reconcileStockBuckets({
      onHandQty: 100,
      reservedQty: 10,
      damagedQty: 5,
      blockedQty: 5,
      availableQty: 95,
      inTransitQty: 15,
    });

    expect(result.status).toBe("LOW_CONFIDENCE");
    expect(result.warnings).toHaveLength(1);
    expect(result.availableQty).toBe(95);
  });
});

describe("calculateOpenPoQuantity", () => {
  it("excludes UNCONFIRMED, CANCELLED, and FULLY_RECEIVED POs", () => {
    expect(
      calculateOpenPoQuantity({
        status: "UNCONFIRMED",
        orderedQty: 100,
        receivedQty: 0,
        cancelledQty: 0,
      }),
    ).toBe(0);

    expect(
      calculateOpenPoQuantity({
        status: "CANCELLED",
        orderedQty: 100,
        receivedQty: 0,
        cancelledQty: 100,
      }),
    ).toBe(0);

    expect(
      calculateOpenPoQuantity({
        status: "FULLY_RECEIVED",
        orderedQty: 100,
        receivedQty: 100,
        cancelledQty: 0,
      }),
    ).toBe(0);
  });

  it("returns remaining open quantity for CONFIRMED and PARTIALLY_RECEIVED POs", () => {
    expect(
      calculateOpenPoQuantity({
        status: "CONFIRMED",
        orderedQty: 200,
        receivedQty: 0,
        cancelledQty: 20,
      }),
    ).toBe(180);

    expect(
      calculateOpenPoQuantity({
        status: "PARTIALLY_RECEIVED",
        orderedQty: 200,
        receivedQty: 120,
        cancelledQty: 10,
      }),
    ).toBe(70);
  });
});

describe("formatCurrencyAmount", () => {
  it("never coerces null amount to zero", () => {
    expect(formatCurrencyAmount(null)).toBe("Unavailable");
    expect(formatCurrencyAmount(0)).toContain("0");
    expect(formatCurrencyAmount(125000, "INR")).toContain("1,25,000");
  });
});
