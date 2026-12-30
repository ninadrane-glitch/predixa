import { describe, expect, it } from "vitest";
import { buildSalesTrend, type SalesTrendRow } from "./sales-trend.js";

const SKU_A = "11111111-1111-1111-1111-111111111111";
const SKU_B = "22222222-2222-2222-2222-222222222222";
const SKU_C = "33333333-3333-3333-3333-333333333333";
const WH_1 = "aaaaaaaa-1111-1111-1111-111111111111";
const WH_2 = "bbbbbbbb-2222-2222-2222-222222222222";

function row(
  date: string,
  unitsSold: number,
  skuId = SKU_A,
  warehouseId: string | null = WH_1,
): SalesTrendRow {
  return {
    skuId,
    warehouseId,
    salesDate: new Date(`${date}T00:00:00.000Z`),
    unitsSold,
  };
}

const ALL_SKUS = new Set([SKU_A, SKU_B, SKU_C]);

function build(rows: SalesTrendRow[], overrides = {}) {
  return buildSalesTrend({
    rows,
    scopedSkuIds: ALL_SKUS,
    ...overrides,
  });
}

describe("buildSalesTrend", () => {
  it("reports INSUFFICIENT_HISTORY with no rows at all", () => {
    const trend = build([]);
    expect(trend.status).toBe("INSUFFICIENT_HISTORY");
    expect(trend.points).toEqual([]);
    expect(trend.rangeStart).toBeNull();
    expect(trend.rangeEnd).toBeNull();
    expect(trend.totalUnits).toBe(0);
  });

  it("reports INSUFFICIENT_HISTORY when only one day carries sales", () => {
    const trend = build([row("2026-03-01", 5), row("2026-03-01", 7)]);
    expect(trend.status).toBe("INSUFFICIENT_HISTORY");
    // The figures are still returned; it is the verdict that is withheld.
    expect(trend.totalUnits).toBe(12);
    expect(trend.daysWithSales).toBe(1);
  });

  it("sums units per day and keeps the series in date order", () => {
    const trend = build([row("2026-03-03", 4), row("2026-03-01", 2), row("2026-03-01", 3, SKU_B)]);

    expect(trend.status).toBe("OK");
    expect(trend.rangeStart).toBe("2026-03-01");
    expect(trend.rangeEnd).toBe("2026-03-03");
    expect(trend.points).toEqual([
      { date: "2026-03-01", units: 5 },
      { date: "2026-03-02", units: 0 },
      { date: "2026-03-03", units: 4 },
    ]);
    expect(trend.totalUnits).toBe(9);
  });

  it("fills a gap inside the window with zero and counts the covered days", () => {
    const trend = build([row("2026-03-01", 10), row("2026-03-05", 6)]);
    expect(trend.windowDays).toBe(5);
    expect(trend.daysWithSales).toBe(2);
    expect(trend.points.map((p) => p.units)).toEqual([10, 0, 0, 0, 6]);
  });

  it("ends the window at the newest sales date, never at today", () => {
    const trend = build([row("2020-01-01", 1), row("2020-01-02", 1)]);
    expect(trend.rangeEnd).toBe("2020-01-02");
  });

  it("reaches back at most the window length", () => {
    const trend = build([row("2026-01-01", 3), row("2026-03-01", 4), row("2026-03-02", 5)], {
      windowDays: 7,
    });

    expect(trend.rangeStart).toBe("2026-02-24");
    expect(trend.rangeEnd).toBe("2026-03-02");
    expect(trend.windowDays).toBe(7);
    // The January row is outside the window, so it is not in the total.
    expect(trend.totalUnits).toBe(9);
  });

  it("ignores SKUs outside the filtered scope", () => {
    const trend = build(
      [row("2026-03-01", 10), row("2026-03-02", 99, SKU_B), row("2026-03-03", 5)],
      { scopedSkuIds: new Set([SKU_A]) },
    );
    // The out-of-scope SKU's 99 units are absent from the middle day.
    expect(trend.totalUnits).toBe(15);
    expect(trend.points.map((p) => p.units)).toEqual([10, 0, 5]);
  });

  it("keeps org-wide rows when filtered to one warehouse, drops other warehouses", () => {
    const trend = build(
      [
        row("2026-03-01", 10, SKU_A, WH_1),
        row("2026-03-02", 20, SKU_A, WH_2),
        row("2026-03-03", 5, SKU_A, null),
      ],
      { warehouseId: WH_1 },
    );

    expect(trend.totalUnits).toBe(15);
    expect(trend.points.map((p) => p.units)).toEqual([10, 0, 5]);
  });

  it("adds up every SKU that sold on the same day", () => {
    const trend = build([
      row("2026-03-01", 3, SKU_A),
      row("2026-03-02", 9, SKU_B),
      row("2026-03-02", 5, SKU_C),
    ]);

    expect(trend.points).toEqual([
      { date: "2026-03-01", units: 3 },
      { date: "2026-03-02", units: 14 },
    ]);
  });

  it("counts a day covered by a zero-unit row as covered", () => {
    const trend = build([row("2026-03-01", 0), row("2026-03-02", 4), row("2026-03-03", 6)]);

    // The day has a row, so its zero is the data speaking, not a gap.
    expect(trend.points[0]).toEqual({ date: "2026-03-01", units: 0 });
    expect(trend.daysWithSales).toBe(3);
  });
});
