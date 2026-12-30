/**
 * Product grouping for reporting views.
 *
 * A single commercial product is frequently listed under several SKU codes — one per
 * marketplace, pack change or re-listing. Reporting by raw SKU code therefore scatters one
 * product across many rows and no longer matches how the business reads its own stock sheet.
 *
 * Grouping is EXACT on a normalised name. No fuzzy or similarity matching is used: merging two
 * genuinely different products silently corrupts stock figures, which is far worse than leaving
 * two rows that a human can merge deliberately.
 */

/**
 * Normalises a product or SKU name for exact-match grouping.
 *
 * Case, surrounding whitespace and repeated internal whitespace are insignificant in supplier
 * and marketplace exports. Everything else — punctuation, pack wording, size — is significant
 * and is preserved, so "Pack of 1" and "Pack of 2" never collapse together.
 */
export function normalizeProductName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A display name chosen deterministically for a group of SKUs sharing a normalised name. */
export function pickDisplayName(names: readonly string[]): string {
  if (names.length === 0) return "";
  // Deterministic and stable: the alphabetically first spelling wins, so the label does not
  // change between runs purely because rows arrived in a different order.
  return [...names].sort((a, b) => a.localeCompare(b))[0]!.trim().replace(/\s+/g, " ");
}

export interface SkuLike {
  id: string;
  skuCode: string;
  name: string;
  /** Set once catalogue products exist; takes precedence over name-based grouping. */
  productId?: string | null;
  productName?: string | null;
}

export interface ProductGroup {
  /** `product:<uuid>` when the SKU is linked to a catalogue product, else `name:<normalised>`. */
  key: string;
  displayName: string;
  skuIds: string[];
  skuCodes: string[];
}

/**
 * Groups SKUs into products.
 *
 * A SKU linked to a catalogue `Product` groups by that product — an explicit, user-confirmed
 * relationship always outranks a name match. Unlinked SKUs fall back to their normalised name,
 * which lets the reporting views work before any catalogue backfill has been run.
 */
export function groupSkusIntoProducts(skus: readonly SkuLike[]): ProductGroup[] {
  const buckets = new Map<string, { names: string[]; skuIds: string[]; skuCodes: string[] }>();

  for (const sku of skus) {
    const key = sku.productId
      ? `product:${sku.productId}`
      : `name:${normalizeProductName(sku.name)}`;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { names: [], skuIds: [], skuCodes: [] };
      buckets.set(key, bucket);
    }
    bucket.names.push(sku.productName?.trim() || sku.name);
    bucket.skuIds.push(sku.id);
    bucket.skuCodes.push(sku.skuCode);
  }

  return [...buckets.entries()]
    .map(([key, bucket]) => ({
      key,
      displayName: pickDisplayName(bucket.names),
      skuIds: bucket.skuIds,
      skuCodes: [...bucket.skuCodes].sort((a, b) => a.localeCompare(b)),
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}
