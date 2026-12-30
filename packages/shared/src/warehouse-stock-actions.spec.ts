import { describe, expect, it } from "vitest";
import {
  buildWarehouseStockActions,
  type ForecastDemandInput,
  type StockPositionInput,
} from "./warehouse-stock-actions.js";

const AS_OF = new Date("2026-12-22T00:00:00.000Z");

function fc(
  skuId: string,
  warehouseId: string | null,
  daily: number | null,
): ForecastDemandInput {
  return {
    skuId,
    skuCode: skuId.toUpperCase(),
    skuName: `Product ${skuId}`,
    warehouseId,
    warehouseName: warehouseId ? `WH-${warehouseId}` : null,
    expectedDailyQty: daily,
    confidenceStatus: "AVAILABLE",
    methodCode: "MA_30",
  };
}

function pos(skuId: string, warehouseId: string, qty: number | null): StockPositionInput {
  return { skuId, warehouseId, warehouseName: `WH-${warehouseId}`, availableQty: qty };
}

describe("buildWarehouseStockActions", () => {
  it("names the warehouse that sells but holds nothing, and where the stock actually is", () => {
    // Medisorb XXL in the real data: sells 12.4/day at Bhiwandi, 1 unit each elsewhere.
    const [row] = buildWarehouseStockActions(
      [fc("xxl", null, 12.4), fc("xxl", "bhiwandi", 12.4)],
      [pos("xxl", "gurgaon", 1), pos("xxl", "gurgaon-b2b", 1), pos("xxl", "kheda", 1)],
      { asOf: AS_OF },
    );

    expect(row!.warehouseName).toBe("WH-bhiwandi");
    expect(row!.stockHere).toBeNull(); // not in stock file, never 0
    expect(row!.daysLeft).toBeNull();
    expect(row!.urgency).toBe("CRITICAL");
    expect(row!.networkStock).toBe(3);
    expect(row!.stockElsewhere.map((h) => h.warehouseName)).toEqual([
      "WH-gurgaon",
      "WH-gurgaon-b2b",
      "WH-kheda",
    ]);
    expect(row!.provenance.assumptions.join(" ")).toContain("not in stock file");
  });

  it("drops the all-warehouse row when warehouse-level demand exists", () => {
    const rows = buildWarehouseStockActions(
      [fc("a", null, 10), fc("a", "w1", 10)],
      [pos("a", "w1", 50)],
      { asOf: AS_OF },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.warehouseId).toBe("w1");
  });

  it("keeps an all-warehouse row when sales are not split by warehouse", () => {
    const [row] = buildWarehouseStockActions(
      [fc("a", null, 10)],
      [pos("a", "w1", 40), pos("a", "w2", 60)],
      { asOf: AS_OF },
    );
    expect(row!.warehouseId).toBeNull();
    expect(row!.stockHere).toBe(100);
    expect(row!.daysLeft).toBe(10);
    expect(row!.urgency).toBe("WARNING");
    expect(row!.suggestion.kind).toBe("REORDER");
  });

  it("computes days left, run-out date and the 30-day shortfall", () => {
    const [row] = buildWarehouseStockActions(
      [fc("a", "w1", 11.5)],
      [pos("a", "w1", 98)],
      { asOf: AS_OF },
    );
    expect(row!.daysLeft).toBe(8); // floor(98 / 11.5)
    expect(row!.runsOutOn).toBe("2026-12-30");
    expect(row!.needQty).toBe(345 - 98); // ceil(11.5 x 30) - 98
    expect(row!.urgency).toBe("WARNING");
  });

  it("suggests a transfer first and never drains the donor below its own cover", () => {
    const [low] = buildWarehouseStockActions(
      [fc("a", "w1", 10), fc("a", "w2", 2)],
      [pos("a", "w1", 0), pos("a", "w2", 200)],
      { asOf: AS_OF },
    );
    // w2 keeps ceil(2 x 30) = 60, so 140 are spare; w1 needs 300.
    expect(low!.warehouseId).toBe("w1");
    expect(low!.stockElsewhere[0]!.spareQty).toBe(140);
    expect(low!.suggestion.kind).toBe("TRANSFER_AND_REORDER");
    expect(low!.suggestion.transferQty).toBe(140);
    expect(low!.suggestion.reorderQty).toBe(160);
    expect(low!.suggestion.text).toBe("Move 140 from WH-w2, reorder 160");
  });

  it("asks for nothing when the warehouse is covered", () => {
    const [row] = buildWarehouseStockActions(
      [fc("a", "w1", 1)],
      [pos("a", "w1", 100)],
      { asOf: AS_OF },
    );
    expect(row!.urgency).toBe("HEALTHY");
    expect(row!.needQty).toBe(0);
    expect(row!.suggestion.kind).toBe("NONE");
  });

  it("ignores forecasts with no or unknown demand", () => {
    const rows = buildWarehouseStockActions(
      [fc("a", "w1", 0), fc("b", "w1", null)],
      [pos("a", "w1", 5)],
      { asOf: AS_OF },
    );
    expect(rows).toHaveLength(0);
  });

  it("orders the most urgent first", () => {
    const rows = buildWarehouseStockActions(
      [fc("ok", "w1", 1), fc("soon", "w1", 10), fc("now", "w1", 10)],
      [pos("ok", "w1", 500), pos("soon", "w1", 150), pos("now", "w1", 20)],
      { asOf: AS_OF },
    );
    expect(rows.map((r) => r.skuId)).toEqual(["now", "soon", "ok"]);
  });
});
