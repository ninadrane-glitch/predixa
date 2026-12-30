import { describe, expect, it } from "vitest";
import { buildSupersededCheck, type SnapshotScope } from "./supersede.js";

const D21 = new Date("2026-12-21T10:54:00.000Z");
const D22 = new Date("2026-12-22T09:10:00.000Z");

function snap(
  id: string,
  sourceSystemId: string | null,
  snapshotAt: Date,
  warehouseId: string | null = null,
): SnapshotScope {
  return { id, sourceSystemId, warehouseId, snapshotAt };
}

describe("buildSupersededCheck", () => {
  it("retires every row of an older network-wide file once a newer one arrives", () => {
    const check = buildSupersededCheck([
      snap("old", "FILE", D21),
      snap("new", "FILE", D22),
    ]);
    expect(check("old", "kolkata")).toBe(true);
    // Including a warehouse the new file no longer lists at all.
    expect(check("old", "chennai")).toBe(true);
    expect(check("new", "kolkata")).toBe(false);
  });

  it("never lets one source retire another source's rows", () => {
    const check = buildSupersededCheck([
      snap("unicommerce", "UNI", D21),
      snap("file", "FILE", D22),
    ]);
    expect(check("unicommerce", "kheda")).toBe(false);
    expect(check("file", "kheda")).toBe(false);
  });

  it("limits a single-warehouse file to its own warehouse", () => {
    const check = buildSupersededCheck([
      snap("network", "FILE", D21),
      snap("bangalore-only", "FILE", D22, "bangalore"),
    ]);
    expect(check("network", "bangalore")).toBe(true);
    expect(check("network", "kheda")).toBe(false);
    expect(check("bangalore-only", "bangalore")).toBe(false);
  });

  it("lets a newer network-wide file retire an older single-warehouse file", () => {
    const check = buildSupersededCheck([
      snap("bangalore-only", "FILE", D21, "bangalore"),
      snap("network", "FILE", D22),
    ]);
    expect(check("bangalore-only", "bangalore")).toBe(true);
  });

  it("keeps both files when they share the same timestamp", () => {
    const check = buildSupersededCheck([
      snap("a", "FILE", D22),
      snap("b", "FILE", D22),
    ]);
    expect(check("a", "x")).toBe(false);
    expect(check("b", "x")).toBe(false);
  });

  it("never retires rows it cannot place", () => {
    const check = buildSupersededCheck([
      snap("orphan", null, D21),
      snap("new", "FILE", D22),
    ]);
    expect(check("orphan", "x")).toBe(false);
    expect(check("missing-id", "x")).toBe(false);
  });
});
