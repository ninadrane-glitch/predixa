import { describe, expect, it } from "vitest";
import {
  describeMappingGaps,
  findDuplicateTargetMappings,
  suggestColumnMappings,
} from "./import-specs.js";

/** The real header row of a Unicommerce sales listing export. */
const UNICOMMERCE_HEADERS = [
  "Order Code",
  "Order Date",
  "Last Updated Date",
  "Order Status",
  "Marketplace",
  "Vendor Name",
  "Category Name",
  "Product Type",
  "Listing Parent Sku",
  "Listing Child Sku",
  "Listing Parent Shortname",
  "Shipping City",
  "Shipping State",
  "Shipping Pincode",
  "Qty",
  "Mrp",
  "Listing Selling Price",
];

const UNICOMMERCE_ROWS = [
  {
    "Order Code": "#ORD1001",
    "Order Date": "2026-07-28",
    "Order Status": "COMPLETE",
    Marketplace: "D2C",
    "Listing Parent Sku": "SKU-10001",
    "Listing Child Sku": "SKU-10001",
    "Shipping City": "Chennai Region",
    Qty: "1",
    Mrp: "1530",
    "Listing Selling Price": "868",
  },
];

function mapOf(headers: string[], rows: Record<string, string>[]) {
  const { suggestions } = suggestColumnMappings("SALES_HISTORY", headers, rows);
  return new Map(suggestions.map((s) => [s.sourceHeader, s]));
}

describe("Unicommerce sales export mapping", () => {
  const got = mapOf(UNICOMMERCE_HEADERS, UNICOMMERCE_ROWS);

  it("maps the order code, so order lines are not thrown out as duplicates", () => {
    const orderCode = got.get("Order Code");
    expect(orderCode?.targetField).toBe("orderId");
    expect(orderCode?.confidence).toBe("HIGH");
  });

  it("maps the child SKU, which is the one that actually sold", () => {
    expect(got.get("Listing Child Sku")?.targetField).toBe("skuCode");
    expect(got.get("Listing Child Sku")?.confidence).toBe("HIGH");
  });

  it("does not let the parent SKU claim the same field as the child", () => {
    expect(got.get("Listing Parent Sku")?.targetField).not.toBe("skuCode");
  });

  it("maps the remaining columns it can be sure about", () => {
    expect(got.get("Order Date")?.targetField).toBe("salesDate");
    expect(got.get("Marketplace")?.targetField).toBe("channel");
    expect(got.get("Order Status")?.targetField).toBe("orderStatus");
    expect(got.get("Qty")?.targetField).toBe("unitsSold");
    expect(got.get("Listing Selling Price")?.targetField).toBe("netRevenue");
  });

  it("never mistakes the customer's shipping address for a warehouse", () => {
    for (const header of ["Shipping City", "Shipping State", "Shipping Pincode"]) {
      expect(got.get(header)?.targetField).not.toBe("warehouseCode");
    }
  });

  it("leaves no two columns pointing at one field", () => {
    const columnMap: Record<string, string> = {};
    for (const [header, s] of got) {
      if (s.targetField) columnMap[header] = s.targetField;
    }
    expect(findDuplicateTargetMappings("SALES_HISTORY", columnMap)).toEqual([]);
  });

  it("still maps a parent SKU when it is the only SKU column", () => {
    const only = mapOf(
      ["Order Code", "Order Date", "Listing Parent Sku", "Qty"],
      [{ "Listing Parent Sku": "SKU-10001" }],
    );
    expect(only.get("Listing Parent Sku")?.targetField).toBe("skuCode");
  });
});

describe("findDuplicateTargetMappings", () => {
  it("reports the field two columns both claim, with their names", () => {
    const dupes = findDuplicateTargetMappings("SALES_HISTORY", {
      "Listing Child Sku": "skuCode",
      "Listing Parent Sku": "skuCode",
      "Order Date": "salesDate",
    });
    expect(dupes).toEqual([
      {
        targetField: "skuCode",
        targetLabel: "SKU Code",
        sourceHeaders: ["Listing Child Sku", "Listing Parent Sku"],
      },
    ]);
  });

  it("ignores unmapped columns and passes a clean map", () => {
    expect(
      findDuplicateTargetMappings("SALES_HISTORY", {
        A: "",
        B: "",
        "Order Date": "salesDate",
      }),
    ).toEqual([]);
  });
});

describe("describeMappingGaps", () => {
  it("warns that unmapped order references cost rows", () => {
    const notes = describeMappingGaps("SALES_HISTORY", {
      "Listing Child Sku": "skuCode",
      "Order Date": "salesDate",
      Qty: "unitsSold",
    });
    expect(notes.join(" ")).toContain("rejected as duplicates");
  });

  it("warns that without a warehouse column demand cannot be placed", () => {
    const notes = describeMappingGaps("SALES_HISTORY", {
      "Order Code": "orderId",
      "Listing Child Sku": "skuCode",
      "Order Date": "salesDate",
      Qty: "unitsSold",
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("per-warehouse low-stock view");
  });

  it("says nothing when the mapping is complete", () => {
    expect(
      describeMappingGaps("SALES_HISTORY", {
        "Order Code": "orderId",
        "Listing Child Sku": "skuCode",
        "Order Date": "salesDate",
        Qty: "unitsSold",
        Warehouse: "warehouseCode",
      }),
    ).toEqual([]);
  });
});
