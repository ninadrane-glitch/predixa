import { describe, expect, it } from "vitest";
import { DATASET_TYPES } from "./enums.js";
import {
  DATASET_SPECS,
  parseFlexibleIsoDate,
  parseInventoryDisposition,
  parseNullableNonNegDecimal,
  parseNullableNonNegInt,
  parsePoStatusValue,
  suggestColumnMappings,
} from "./import-specs.js";

describe("DATASET_SPECS & suggestColumnMappings", () => {
  it("defines mapping specs for all 9 supported report types", () => {
    for (const type of DATASET_TYPES) {
      expect(DATASET_SPECS[type]).toBeDefined();
      expect(DATASET_SPECS[type].fields.length).toBeGreaterThan(0);
    }
  });

  it("maps exact synonyms with HIGH confidence and detects ambiguous columns", () => {
    const result = suggestColumnMappings(
      "INVENTORY_SNAPSHOT",
      ["Item SKU", "WH Code", "On Hand Qty", "Qty", "Unknown Extra"],
      [
        {
          "Item SKU": "SERUM-30ML",
          "WH Code": "BLR-01",
          "On Hand Qty": "120",
          Qty: "100",
          "Unknown Extra": "foo",
        },
      ],
    );

    const byHeader = new Map(
      result.suggestions.map((s) => [s.sourceHeader, s]),
    );
    expect(byHeader.get("Item SKU")?.targetField).toBe("skuCode");
    expect(byHeader.get("Item SKU")?.confidence).toBe("HIGH");
    expect(byHeader.get("WH Code")?.targetField).toBe("warehouseCode");
    expect(byHeader.get("WH Code")?.confidence).toBe("HIGH");
    expect(byHeader.get("On Hand Qty")?.targetField).toBe("onHandQty");
    expect(byHeader.get("On Hand Qty")?.confidence).toBe("HIGH");

    // "Qty" matches ambiguous synonyms on both onHandQty and availableQty
    expect(byHeader.get("Qty")?.confidence).toBe("AMBIGUOUS");
    expect(result.requiresAmbiguousConfirmation).toBe(true);

    expect(byHeader.get("Unknown Extra")?.confidence).toBe("UNMAPPED");
    expect(byHeader.get("Unknown Extra")?.targetField).toBeNull();
  });

  it("flags AMBIGUOUS collision when two headers resolve to the same target field", () => {
    const result = suggestColumnMappings(
      "SKUS",
      ["SKU Code", "Product SKU", "SKU Name"],
      [],
    );
    const skuCodeMap = result.suggestions.filter(
      (s) => s.targetField === "skuCode",
    );
    expect(skuCodeMap).toHaveLength(2);
    expect(skuCodeMap.every((s) => s.confidence === "AMBIGUOUS")).toBe(true);
    expect(result.requiresAmbiguousConfirmation).toBe(true);
  });

  it("applies saved column mapping overrides cleanly", () => {
    const result = suggestColumnMappings(
      "PRODUCT_COSTS",
      ["Custom SKU Header", "Custom COGS"],
      [],
      {
        "Custom SKU Header": "skuCode",
        "Custom COGS": "unitCost",
      },
    );
    expect(result.suggestions[0]?.targetField).toBe("skuCode");
    expect(result.suggestions[0]?.confidence).toBe("HIGH");
    expect(result.suggestions[1]?.targetField).toBe("unitCost");
    expect(result.requiresAmbiguousConfirmation).toBe(false);
  });

  it("maps real-world export headers (UNICOMMERCE-style) so SKU Code is not left unmapped", () => {
    const result = suggestColumnMappings(
      "INVENTORY_SNAPSHOT",
      [
        "INVENTORY DATE",
        "INVENTORY DATE TIME",
        "SOURCE",
        "PRODUCT CODE",
        "Product short name",
        "CATEGORY NAME",
        "VENDOR NAME",
        "WAREHOUSE NAME",
        "WAREHOUSE CODE",
        "On Hand Qty",
      ],
      [],
    );
    const byHeader = new Map(
      result.suggestions.map((s) => [s.sourceHeader, s]),
    );

    // The product identifier column is recognised as the SKU code.
    expect(byHeader.get("PRODUCT CODE")?.targetField).toBe("skuCode");
    expect(byHeader.get("PRODUCT CODE")?.confidence).toBe("HIGH");

    // The exact warehouse-code match stays HIGH and is not demoted by the
    // sibling "WAREHOUSE NAME" header, which has no target field here.
    expect(byHeader.get("WAREHOUSE CODE")?.targetField).toBe("warehouseCode");
    expect(byHeader.get("WAREHOUSE CODE")?.confidence).toBe("HIGH");
    expect(byHeader.get("WAREHOUSE NAME")?.targetField).toBeNull();

    expect(byHeader.get("INVENTORY DATE TIME")?.targetField).toBe("snapshotAt");
    expect(byHeader.get("On Hand Qty")?.targetField).toBe("onHandQty");

    // Both required fields are mapped, so the import is no longer blocked.
    const mappedTargets = new Set(
      result.suggestions
        .map((s) => s.targetField)
        .filter((t): t is string => Boolean(t)),
    );
    expect(mappedTargets.has("skuCode")).toBe(true);
    expect(mappedTargets.has("warehouseCode")).toBe(true);
  });

  it("fuzzy-maps a reordered header variant with HIGH confidence", () => {
    const result = suggestColumnMappings(
      "INVENTORY_SNAPSHOT",
      ["Qty On Hand"],
      [],
    );
    expect(result.suggestions[0]?.targetField).toBe("onHandQty");
    expect(result.suggestions[0]?.confidence).toBe("HIGH");
  });

  it("maps expiry, cost, MRP, closing stock and disposition columns from a Unicommerce file", () => {
    const result = suggestColumnMappings(
      "INVENTORY_SNAPSHOT",
      [
        "PRODUCT CODE",
        "WAREHOUSE CODE",
        "EXPIRY DATE",
        "CLOSINGSTOCK",
        "COST",
        "MRP",
        "SELLABLE UNSELLABLE",
      ],
      [],
    );
    const byHeader = new Map(
      result.suggestions.map((s) => [s.sourceHeader, s.targetField]),
    );
    expect(byHeader.get("EXPIRY DATE")).toBe("expiryDate");
    expect(byHeader.get("CLOSINGSTOCK")).toBe("onHandQty");
    expect(byHeader.get("COST")).toBe("unitCost");
    expect(byHeader.get("MRP")).toBe("mrp");
    expect(byHeader.get("SELLABLE UNSELLABLE")).toBe("disposition");
  });

  it("maps extended-value columns to the total-value fields, never to unit cost or MRP", () => {
    const result = suggestColumnMappings(
      "INVENTORY_SNAPSHOT",
      ["INVENTORY VALUE COST EXCL TAX", "INVENTORY VALUE MRP"],
      [],
    );
    const byHeader = new Map(
      result.suggestions.map((s) => [s.sourceHeader, s.targetField]),
    );
    // "...value cost..." / "...value mrp..." are per-row totals (unit price x qty),
    // captured as inventory-value fields and divided by qty later -- never the
    // per-unit unitCost / mrp fields.
    expect(byHeader.get("INVENTORY VALUE COST EXCL TAX")).toBe("inventoryValueCost");
    expect(byHeader.get("INVENTORY VALUE MRP")).toBe("inventoryValueMrp");
  });
});

describe("parseInventoryDisposition", () => {
  it("classifies sellable and unsellable values, including the common typo", () => {
    expect(parseInventoryDisposition("SELLABLE")).toBe("SELLABLE");
    expect(parseInventoryDisposition("Sellable")).toBe("SELLABLE");
    expect(parseInventoryDisposition("UNSELLABLE")).toBe("UNSELLABLE");
    expect(parseInventoryDisposition("Un-Sellable")).toBe("UNSELLABLE");
    expect(parseInventoryDisposition("UNSSELLABLE")).toBe("UNSELLABLE");
  });

  it("keeps a blank value null and flags unrecognized values as UNKNOWN", () => {
    expect(parseInventoryDisposition("")).toBeNull();
    expect(parseInventoryDisposition("   ")).toBeNull();
    expect(parseInventoryDisposition(undefined)).toBeNull();
    expect(parseInventoryDisposition("quarantine")).toBe("UNKNOWN");
  });
});

describe("deterministic cell parsers (preserving missing vs zero)", () => {
  it("parses nullable integers without coercing blanks to 0", () => {
    expect(parseNullableNonNegInt("")).toEqual({ ok: true, value: null });
    expect(parseNullableNonNegInt("   ")).toEqual({ ok: true, value: null });
    expect(parseNullableNonNegInt("0")).toEqual({ ok: true, value: 0 });
    expect(parseNullableNonNegInt("1,250")).toEqual({ ok: true, value: 1250 });
    expect(parseNullableNonNegInt("-4").ok).toBe(false);
    expect(parseNullableNonNegInt("12.5").ok).toBe(false);
  });

  it("parses nullable currency decimals while stripping rupee symbols and commas", () => {
    expect(parseNullableNonNegDecimal(undefined)).toEqual({
      ok: true,
      value: null,
    });
    expect(parseNullableNonNegDecimal("₹1,450.75")).toEqual({
      ok: true,
      value: 1450.75,
    });
    expect(parseNullableNonNegDecimal("-10").ok).toBe(false);
    expect(parseNullableNonNegDecimal("abc").ok).toBe(false);
  });

  it("parses ISO and Indian DD/MM/YYYY dates and rejects invalid calendar dates", () => {
    const iso = parseFlexibleIsoDate("2026-12-01");
    expect(iso.ok).toBe(true);
    if (iso.ok) {
      expect(iso.value?.toISOString().slice(0, 10)).toBe("2026-12-01");
    }

    const dmy = parseFlexibleIsoDate("17/12/2026");
    expect(dmy.ok).toBe(true);
    if (dmy.ok) {
      expect(dmy.value?.toISOString().slice(0, 10)).toBe("2026-12-17");
    }

    expect(parseFlexibleIsoDate("31/02/2026").ok).toBe(false);
    expect(parseFlexibleIsoDate("invalid-date").ok).toBe(false);
  });

  it("maps PO status synonyms accurately and rejects unknown statuses", () => {
    expect(parsePoStatusValue("open")).toEqual({ ok: true, value: "CONFIRMED" });
    expect(parsePoStatusValue("Draft")).toEqual({
      ok: true,
      value: "UNCONFIRMED",
    });
    expect(parsePoStatusValue("partial")).toEqual({
      ok: true,
      value: "PARTIALLY_RECEIVED",
    });
    expect(parsePoStatusValue("canceled")).toEqual({
      ok: true,
      value: "CANCELLED",
    });
    expect(parsePoStatusValue("UNKNOWN_STATE").ok).toBe(false);
  });
});
