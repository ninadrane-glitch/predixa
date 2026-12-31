import { describe, expect, it } from "vitest";
import {
  groupSkusIntoProducts,
  normalizeProductName,
  pickDisplayName,
  type SkuLike,
} from "./product-grouping.js";

describe("normalizeProductName", () => {
  it("ignores case and surrounding whitespace", () => {
    expect(normalizeProductName("  ComfyPad Small Pack of 1 ")).toBe(
      "comfypad small pack of 1",
    );
  });

  it("collapses repeated internal whitespace", () => {
    expect(normalizeProductName("ComfyPad   Small\tPack of 1")).toBe(
      "comfypad small pack of 1",
    );
  });

  it("keeps pack size significant so different packs never merge", () => {
    expect(normalizeProductName("ComfyPad Small Pack of 1")).not.toBe(
      normalizeProductName("ComfyPad Small Pack of 2"),
    );
  });

  it("keeps size significant", () => {
    expect(normalizeProductName("ComfyPad XL")).not.toBe(
      normalizeProductName("ComfyPad XXL"),
    );
  });
});

describe("pickDisplayName", () => {
  it("returns an empty string for no names", () => {
    expect(pickDisplayName([])).toBe("");
  });

  it("is deterministic regardless of input order", () => {
    const names = ["ComfyPad Small", "comfypad small", "COMFYPAD SMALL"];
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

  it("collapses the five ComfyPad XXL listings into one product row", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "SKU-33668", "ComfyPad XXL Pack of 1"),
      sku("2", "SKU-35250", "ComfyPad XXL Pack of 1"),
      sku("3", "SKU-46311", "ComfyPad XXL Pack of 1"),
      sku("4", "SKU-35577", "ComfyPad XXL Pack of 1"),
      sku("5", "SKU-38035", "ComfyPad XXL Pack of 1"),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]!.displayName).toBe("ComfyPad XXL Pack of 1");
    expect(groups[0]!.skuCodes).toEqual([
      "SKU-33668",
      "SKU-35250",
      "SKU-35577",
      "SKU-38035",
      "SKU-46311",
    ]);
  });

  it("does not merge different sizes", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "A", "ComfyPad XL Pack of 1"),
      sku("2", "B", "ComfyPad XXL Pack of 1"),
    ]);
    expect(groups).toHaveLength(2);
  });

  it("prefers an explicit catalogue product over a name match", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "A", "ComfyPad Small Pack of 1", "prod-1"),
      sku("2", "B", "ComfyPad Small Pack of 1", "prod-2"),
    ]);
    // Same name, deliberately different catalogue products: they must stay apart.
    expect(groups).toHaveLength(2);
  });

  it("groups unlinked SKUs by name while linked ones follow their product", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "A", "ComfyPad Small Pack of 1", "prod-1"),
      sku("2", "B", "ComfyPad Small Pack of 1"),
      sku("3", "C", "ComfyPad Small Pack of 1"),
    ]);
    expect(groups).toHaveLength(2);
    const byName = groups.find((g) => g.key.startsWith("name:"));
    expect(byName?.skuCodes).toEqual(["B", "C"]);
  });

  it("sorts groups by display name", () => {
    const groups = groupSkusIntoProducts([
      sku("1", "A", "DryLeaf Small Pack of 1"),
      sku("2", "B", "ComfyPad Small Pack of 1"),
    ]);
    expect(groups.map((g) => g.displayName)).toEqual([
      "ComfyPad Small Pack of 1",
      "DryLeaf Small Pack of 1",
    ]);
  });

  it("returns nothing for no SKUs", () => {
    expect(groupSkusIntoProducts([])).toEqual([]);
  });
});
