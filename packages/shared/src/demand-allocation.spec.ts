import { describe, expect, it } from "vitest";
import { allocateDemandByStockShare, unattributedDemandShare } from "./demand-allocation.js";

describe("allocateDemandByStockShare", () => {
  it("splits demand in proportion to stock held", () => {
    const r = allocateDemandByStockShare(10, [
      { warehouseId: "a", availableQty: 75 },
      { warehouseId: "b", availableQty: 25 },
    ]);
    expect(r.basis).toBe("STOCK_SHARE");
    expect(r.allocations).toEqual([
      { warehouseId: "a", dailyQty: 7.5, stockShare: 0.75 },
      { warehouseId: "b", dailyQty: 2.5, stockShare: 0.25 },
    ]);
  });

  it("never creates or loses demand", () => {
    const total = 12.7667;
    const r = allocateDemandByStockShare(total, [
      { warehouseId: "a", availableQty: 140 },
      { warehouseId: "b", availableQty: 33 },
      { warehouseId: "c", availableQty: 7 },
    ]);
    const summed = r.allocations.reduce((s, a) => s + a.dailyQty, 0);
    expect(summed).toBeCloseTo(total, 3);
    expect(r.allocations.reduce((s, a) => s + a.stockShare, 0)).toBeCloseTo(1, 4);
  });

  it("leaves out a warehouse that is not in the stock file, rather than calling it zero", () => {
    const r = allocateDemandByStockShare(10, [
      { warehouseId: "a", availableQty: 50 },
      { warehouseId: "missing", availableQty: null },
    ]);
    expect(r.allocations.map((a) => a.warehouseId)).toEqual(["a"]);
    expect(r.allocations[0]!.dailyQty).toBe(10);
  });

  it("splits evenly when every holder is at zero stock", () => {
    const r = allocateDemandByStockShare(9, [
      { warehouseId: "a", availableQty: 0 },
      { warehouseId: "b", availableQty: 0 },
      { warehouseId: "c", availableQty: 0 },
    ]);
    expect(r.basis).toBe("EVEN_SPLIT");
    expect(r.allocations.map((a) => a.dailyQty)).toEqual([3, 3, 3]);
    expect(r.explanation).toContain("Stock is zero");
  });

  it("places nothing when the product is in no stock file", () => {
    const r = allocateDemandByStockShare(10, [
      { warehouseId: "a", availableQty: null },
      { warehouseId: "b", availableQty: null },
    ]);
    expect(r.basis).toBe("NONE");
    expect(r.allocations).toEqual([]);
    expect(r.explanation).toContain("not in the stock file");
  });

  it("places nothing when there is no demand", () => {
    const r = allocateDemandByStockShare(0, [{ warehouseId: "a", availableQty: 50 }]);
    expect(r.basis).toBe("NONE");
    expect(r.allocations).toEqual([]);
  });

  it("places nothing when no warehouse is given", () => {
    const r = allocateDemandByStockShare(10, []);
    expect(r.basis).toBe("NONE");
    expect(r.allocations).toEqual([]);
  });

  it("gives the whole demand to a single stocking warehouse", () => {
    const r = allocateDemandByStockShare(27.3333, [{ warehouseId: "only", availableQty: 400 }]);
    expect(r.allocations).toEqual([
      { warehouseId: "only", dailyQty: 27.3333, stockShare: 1 },
    ]);
  });

  it("explains itself in terms a planner can check", () => {
    const r = allocateDemandByStockShare(10, [
      { warehouseId: "a", availableQty: 60 },
      { warehouseId: "b", availableQty: 40 },
    ]);
    expect(r.explanation).toContain("do not say which warehouse");
    expect(r.explanation).toContain("100 units");
  });
});

describe("unattributedDemandShare", () => {
  const day = (date: string, grossUnits: number) => ({ date, grossUnits });
  const all = [day("2026-12-01", 10), day("2026-12-02", 10)];

  it("is 1 when no sale names a warehouse", () => {
    expect(unattributedDemandShare(all, all, "2026-12-01", "2026-12-02")).toBe(1);
  });

  it("is 0 when every sale names one, so nothing is counted twice", () => {
    expect(unattributedDemandShare(all, [], "2026-12-01", "2026-12-02")).toBe(0);
  });

  it("covers only the part without a warehouse", () => {
    const without = [day("2026-12-02", 5)];
    expect(unattributedDemandShare(all, without, "2026-12-01", "2026-12-02")).toBe(0.25);
  });

  it("looks only at the forecast window, and is 0 with no sales in it", () => {
    const without = [day("2026-12-01", 10)];
    expect(unattributedDemandShare(all, without, "2026-12-02", "2026-12-02")).toBe(0);
    expect(unattributedDemandShare(all, all, "2027-01-01", "2027-01-31")).toBe(0);
  });
});
