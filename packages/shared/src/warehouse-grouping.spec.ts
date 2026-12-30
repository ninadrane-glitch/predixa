import { describe, expect, it } from "vitest";
import {
  groupKeyByWarehouseId,
  groupWarehouses,
  isAmazonWarehouse,
  locationKeyOf,
} from "./warehouse-grouping.js";

function wh(code: string, name: string, city?: string) {
  return { id: `id-${code}`, code, name, city };
}

describe("groupWarehouses", () => {
  it("collapses every Amazon fulfilment centre into one AMZ column", () => {
    const groups = groupWarehouses([
      wh("BOM5", "Amazon Warehouse Maharashtra"),
      wh("DEL5", "Amazon Warehouse Haryana"),
      wh("CCX2", "Amazon Seller Services Private Limited"),
      wh("KHEDA_PRM", "Kheda_PRM"),
    ]);
    const amz = groups.find((g) => g.key === "AMAZON");
    expect(amz?.label).toBe("AMZ");
    expect(amz?.members.map((m) => m.code)).toEqual(["BOM5", "CCX2", "DEL5"]);
    expect(groups.filter((g) => g.channel === "OWN")).toHaveLength(1);
  });

  it("leaves a name that carries no operator suffix exactly as written", () => {
    const groups = groupWarehouses([
      wh("MUM-01", "Mumbai West FC", "Mumbai"),
      wh("BLR-01", "Bengaluru Central Hub", "Bengaluru"),
    ]);
    expect(groups.map((g) => g.label)).toEqual([
      "Bengaluru Central Hub",
      "Mumbai West FC",
    ]);
  });

  it("drops the operator suffix so a location reads plainly", () => {
    const groups = groupWarehouses([wh("KHEDA_PRM", "Kheda_PRM"), wh("GJ01", "Holisol-Ahmedabad")]);
    expect(groups.map((g) => g.label)).toEqual(["Ahmedabad", "Kheda"]);
  });

  it("merges the same location under two codes into one column", () => {
    // The pair in the screenshot.
    const [gurgaon] = groupWarehouses([
      wh("GURGAON_MSK", "GURGAON_MSK"),
      wh("GURGAON_MSK_B2B", "GURGAON_MSK_B2B"),
    ]);
    expect(gurgaon!.label).toBe("Gurgaon");
    expect(gurgaon!.members.map((m) => m.memberLabel)).toEqual(["MSK", "MSK B2B"]);
  });

  it("merges a location across operators", () => {
    const [kolkata] = groupWarehouses([
      wh("KOLKATA_HOLISOL", "Kolkata_Holisol"),
      wh("PRMRETAIL_MSK_KOL", "kolkata_MSK"),
      wh("KO04", "Holisol-Kolkata"),
    ]);
    expect(kolkata!.label).toBe("Kolkata");
    expect(kolkata!.members).toHaveLength(3);
    // Two of them are Holisol, so each carries its code to stay distinguishable.
    expect(kolkata!.members.map((m) => m.memberLabel)).toEqual([
      "Holisol (KO04)",
      "Holisol (KOLKATA_HOLISOL)",
      "MSK",
    ]);
  });

  it("leaves an unambiguous sub-label alone", () => {
    const [gurgaon] = groupWarehouses([
      wh("GURGAON_MSK", "GURGAON_MSK"),
      wh("GN03", "Maersk-Gurgaon"),
    ]);
    expect(gurgaon!.members.map((m) => m.memberLabel)).toEqual(["Maersk", "MSK"]);
  });

  it("keeps different locations apart", () => {
    const groups = groupWarehouses([
      wh("BHIWANDI_MSK_B2B", "Bhiwandi_MSK_B2B"),
      wh("PRMRETAIL_MSK_BI", "Bhiwandi_MSK"),
      wh("BI17", "Maersk-Bhiwandi"),
      wh("CHENNAI_PRM", "Chennai_PRM"),
      wh("CH02", "Holisol-Chennai"),
    ]);
    expect(groups.map((g) => g.label)).toEqual(["Bhiwandi", "Chennai"]);
    expect(groups[0]!.members).toHaveLength(3);
    expect(groups[1]!.members).toHaveLength(2);
  });

  it("gives every warehouse exactly one group, so nothing is counted twice", () => {
    const list = [
      wh("GURGAON_MSK", "GURGAON_MSK"),
      wh("GURGAON_MSK_B2B", "GURGAON_MSK_B2B"),
      wh("GN03", "Maersk-Gurgaon"),
      wh("BOM5", "Amazon Warehouse Maharashtra"),
    ];
    const groups = groupWarehouses(list);
    const byId = groupKeyByWarehouseId(groups);
    expect(byId.size).toBe(list.length);
    const total = groups.reduce((s, g) => s + g.members.length, 0);
    expect(total).toBe(list.length);
  });

  it("falls back to the city when the name carries no location", () => {
    const got = locationKeyOf(wh("W1", "MSK_B2B", "Pune"));
    expect(got.key).toBe("PUNE");
    expect(got.basis).toContain("city");
  });

  it("falls back to the code when there is neither", () => {
    const got = locationKeyOf(wh("W9", "MSK"));
    expect(got.key).toBe("W9");
  });

  it("does not call a 3PL warehouse Amazon", () => {
    expect(isAmazonWarehouse({ name: "Maersk-Bhiwandi" })).toBe(false);
    expect(isAmazonWarehouse({ name: "Holisol-Kolkata" })).toBe(false);
    expect(isAmazonWarehouse({ name: "Amazon Warehouse Indore" })).toBe(true);
  });
});
