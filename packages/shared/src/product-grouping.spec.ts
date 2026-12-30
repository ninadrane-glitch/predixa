import { describe, expect, it } from "vitest";
import {
  groupSkusIntoProducts,
  normalizeProductName,
  pickDisplayName,
  type SkuLike,
} from "./product-grouping.js";

describe("normalizeProductName", () => {
  it("ignores case and surrounding whitespace", () => {
    expect(normalizeProductName("  Medisorb Small Pack of 1 ")).toBe(
      "medisorb small pack of 1",
    );
  });

  it("collapses repeated internal whitespace", () => {
    expect(normalizeProductName("Medisorb   Small\tPack of 1")).toBe(
      "medisorb small pack of 1",
    );
  });

  it("keeps pack size significant so different packs never merge", () => {
    expect(normalizeProductName("Medisorb Small Pack of 1")).not.toBe(
      normalizeProductName("Medisorb Small Pack of 2"),
    );
  });

  it("keeps size significant", () => {
    expect(normalizeProductName("Medisorb XL")).not.toBe(
      normalizeProductName("Medisorb XXL"),
    );
  });
});

describe("pickDisplayName", () => {
  it("returns an empty string for no names", () => {
    expect(pickDisplayName([])).toBe("");
  });

  it("is deterministic regardless of input order", () => {
    const names = ["Medisorb Small", "medisorb small", "MEDISORB SMALL"];
    expect(pickDisplayName(names)).toBe(pickDisplayName([...names].reverse()));
  });
});

describe("groupSkusIntoProducts", () => {
  const sku = (id: string, skuCode: string, name: string, productId?: string): SkuLike => ({
    id,
    skuCode,
    name,
    productId: productId ?? null,
  });

  it("collapses the five Medisorb XXL listings into one product row", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "HPCA33668", "Medisorb XXL Pack of 1"),
      sku("2", "HPCA35250", "Medisorb XXL Pack of 1"),
      sku("3", "HPCA46311", "Medisorb XXL Pack of 1"),
      sku("4", "HPCA35577", "Medisorb XXL Pack of 1"),
      sku("5", "HPCA38035", "Medisorb XXL Pack of 1"),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]!.displayName).toBe("Medisorb XXL Pack of 1");
    expect(groups[0]!.skuCodes).toEqual([
      "HPCA33668",
      "HPCA35250",
      "HPCA35577",
      "HPCA38035",
      "HPCA46311",
    ]);
  });

  it("does not merge different sizes", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "A", "Medisorb XL Pack of 1"),
      sku("2", "B", "Medisorb XXL Pack of 1"),
    ]);
    expect(groups).toHaveLength(2);
  });

  it("prefers an explicit catalogue product over a name match", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "A", "Medisorb Small Pack of 1", "prod-1"),
      sku("2", "B", "Medisorb Small Pack of 1", "prod-2"),
    ]);
    // Same name, deliberately different catalogue products: they must stay apart.
    expect(groups).toHaveLength(2);
  });

  it("groups unlinked SKUs by name while linked ones follow their product", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "A", "Medisorb Small Pack of 1", "prod-1"),
      sku("2", "B", "Medisorb Small Pack of 1"),
      sku("3", "C", "Medisorb Small Pack of 1"),
    ]);
    expect(groups).toHaveLength(2);
    const byName = groups.find((g) => g.key.startsWith("name:"));
    expect(byName?.skuCodes).toEqual(["B", "C"]);
  });

  it("sorts groups by display name", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "A", "Medisuperdry Small Pack of 1"),
      sku("2", "B", "Medisorb Small Pack of 1"),
    ]);
    expect(groups.map((g) => g.displayName)).toEqual([
      "Medisorb Small Pack of 1",
      "Medisuperdry Small Pack of 1",
    ]);
  });

  it("returns nothing for no SKUs", () => {
    expect(groupSkusIntoProducts([])).toEqual([]);
  });
});
