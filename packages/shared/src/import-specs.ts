import type { DatasetType, MappingConfidence, PoStatus } from "./enums.js";
import type { ColumnMappingSuggestion } from "./types.js";

export interface DatasetFieldSpec {
  key: string;
  label: string;
  required: boolean;
  synonyms: readonly string[];
  ambiguousSynonyms?: readonly string[];
}

export interface DatasetSpec {
  datasetType: DatasetType;
  label: string;
  description: string;
  fields: readonly DatasetFieldSpec[];
}

export const DATASET_SPECS: Record<DatasetType, DatasetSpec> = {
  SKUS: {
    datasetType: "SKUS",
    label: "Product / SKU Master",
    description: "Canonical SKUs, product links, variants, UoM, barcodes, and optional costs.",
    fields: [
      {
        key: "skuCode",
        label: "SKU Code",
        required: true,
        synonyms: ["sku code", "sku_code", "item sku", "product sku", "variant sku", "internal sku", "skucode"],
        ambiguousSynonyms: ["sku", "code", "item code"],
      },
      {
        key: "name",
        label: "SKU / Product Name",
        required: true,
        synonyms: ["sku name", "product name", "item name", "title"],
        ambiguousSynonyms: ["name", "description"],
      },
      { key: "productCode", label: "Product Code", required: false, synonyms: ["product code", "parent code", "style code"] },
      { key: "variant", label: "Variant", required: false, synonyms: ["variant", "size", "pack size", "flavor", "color"] },
      { key: "categoryCode", label: "Category Code", required: false, synonyms: ["category code", "category", "product category"] },
      { key: "uom", label: "Unit of Measure", required: false, synonyms: ["uom", "unit", "unit of measure"] },
      { key: "barcode", label: "Barcode / EAN", required: false, synonyms: ["barcode", "ean", "upc", "gtin"] },
      { key: "costBasis", label: "Cost Basis", required: false, synonyms: ["cost basis", "valuation basis"] },
      { key: "unitCost", label: "Unit Cost", required: false, synonyms: ["unit cost", "cost price", "cogs", "landed cost"], ambiguousSynonyms: ["cost"] },
      { key: "sellingPrice", label: "Selling Price", required: false, synonyms: ["selling price", "mrp", "retail price"], ambiguousSynonyms: ["price"] },
      { key: "currencyCode", label: "Currency", required: false, synonyms: ["currency", "currency code"] },
    ],
  },
  WAREHOUSES: {
    datasetType: "WAREHOUSES",
    label: "Warehouse Master",
    description: "Fulfillment centers, dark stores, and regional nodes.",
    fields: [
      { key: "code", label: "Warehouse Code", required: true, synonyms: ["warehouse code", "wh code", "fc code", "node code", "location code"], ambiguousSynonyms: ["code", "warehouse"] },
      { key: "name", label: "Warehouse Name", required: true, synonyms: ["warehouse name", "fc name", "facility name", "location name"], ambiguousSynonyms: ["name"] },
      { key: "city", label: "City", required: false, synonyms: ["city", "town"] },
      { key: "state", label: "State", required: false, synonyms: ["state", "region", "province"] },
      { key: "address", label: "Address", required: false, synonyms: ["address", "street address"] },
      { key: "timezone", label: "Timezone", required: false, synonyms: ["timezone", "time zone"] },
      { key: "notes", label: "Notes", required: false, synonyms: ["notes", "remarks"] },
    ],
  },
  SUPPLIERS: {
    datasetType: "SUPPLIERS",
    label: "Supplier Master",
    description: "Vendors, contact info, payment terms, default MOQ, lead times, and optional SKU terms.",
    fields: [
      { key: "code", label: "Supplier Code", required: true, synonyms: ["supplier code", "vendor code"], ambiguousSynonyms: ["code", "supplier"] },
      { key: "name", label: "Supplier Name", required: true, synonyms: ["supplier name", "vendor name", "company name"], ambiguousSynonyms: ["name"] },
      { key: "contactPerson", label: "Contact Person", required: false, synonyms: ["contact person", "contact name", "poc"] },
      { key: "contactEmail", label: "Contact Email", required: false, synonyms: ["contact email", "email", "vendor email"] },
      { key: "phone", label: "Phone", required: false, synonyms: ["phone", "mobile", "contact phone"] },
      { key: "paymentTerms", label: "Payment Terms", required: false, synonyms: ["payment terms", "terms"] },
      { key: "currencyCode", label: "Currency", required: false, synonyms: ["currency", "currency code"] },
      { key: "defaultLeadTimeDays", label: "Default Lead Time (Days)", required: false, synonyms: ["default lead time", "lead time days", "lead time"], ambiguousSynonyms: ["lead"] },
      { key: "defaultMoqUnits", label: "Default MOQ", required: false, synonyms: ["default moq", "moq", "minimum order quantity"] },
      { key: "skuCode", label: "Mapped SKU Code", required: false, synonyms: ["sku code", "item sku", "product sku"], ambiguousSynonyms: ["sku"] },
      { key: "supplierSkuRef", label: "Supplier SKU Ref", required: false, synonyms: ["supplier sku", "vendor sku", "supplier sku ref"] },
      { key: "unitCost", label: "Unit Cost", required: false, synonyms: ["unit cost", "vendor cost", "purchase cost"], ambiguousSynonyms: ["cost"] },
      { key: "orderMultiple", label: "Order Multiple", required: false, synonyms: ["order multiple", "pack multiple", "case size"] },
    ],
  },
  INVENTORY_SNAPSHOT: {
    datasetType: "INVENTORY_SNAPSHOT",
    label: "Inventory Snapshot",
    description: "Point-in-time stock buckets per SKU and warehouse preserving source system.",
    fields: [
      { key: "skuCode", label: "SKU Code", required: true, synonyms: ["sku code", "item sku", "product sku", "merchant sku", "skucode", "product code", "item code", "product id", "item id", "sku id"], ambiguousSynonyms: ["sku"] },
      { key: "warehouseCode", label: "Warehouse Code", required: true, synonyms: ["warehouse code", "wh code", "fc code", "facility code", "location code"], ambiguousSynonyms: ["warehouse", "fc", "location"] },
      { key: "snapshotAt", label: "Snapshot Timestamp", required: false, synonyms: ["snapshot date", "snapshot at", "as of date", "report date", "inventory date time", "inventory datetime", "stock date"], ambiguousSynonyms: ["date"] },
      { key: "onHandQty", label: "On Hand Qty", required: false, synonyms: ["on hand", "on hand qty", "onhand", "physical qty", "total stock", "good inventory", "sellable quantity", "closing stock", "closingstock", "current stock"], ambiguousSynonyms: ["qty", "quantity", "stock", "inventory"] },
      { key: "reservedQty", label: "Reserved Qty", required: false, synonyms: ["reserved", "reserved qty", "allocated qty", "open order qty"] },
      { key: "damagedQty", label: "Damaged Qty", required: false, synonyms: ["damaged", "damaged qty", "unsellable qty", "defective"] },
      { key: "blockedQty", label: "Blocked Qty", required: false, synonyms: ["blocked", "blocked qty", "qc hold", "hold qty"] },
      { key: "availableQty", label: "Available Qty", required: false, synonyms: ["available", "available qty", "sellable", "sellable qty", "net available"], ambiguousSynonyms: ["qty", "stock"] },
      { key: "inTransitQty", label: "In Transit Qty", required: false, synonyms: ["in transit", "in transit qty", "intransit", "inbound transit"] },
      { key: "unitCost", label: "Unit Cost", required: false, synonyms: ["unit cost", "cost price", "valuation rate", "cost"], ambiguousSynonyms: ["cogs"] },
      { key: "mrp", label: "MRP / Selling Price", required: false, synonyms: ["mrp", "m r p", "maximum retail price", "retail price", "list price", "selling price"], ambiguousSynonyms: ["price"] },
      { key: "inventoryValueCost", label: "Inventory Value (Cost)", required: false, synonyms: ["inventory value cost excl tax", "inventory value cost", "inventory value cost excluding tax", "stock value cost", "cost value", "total cost value", "inventory cost value"] },
      { key: "inventoryValueMrp", label: "Inventory Value (MRP)", required: false, synonyms: ["inventory value mrp", "stock value mrp", "mrp value", "total mrp value", "inventory mrp value", "retail value"] },
      { key: "expiryDate", label: "Expiry Date", required: false, synonyms: ["expiry date", "expiry", "expiration date", "expiration", "best before", "batch expiry", "exp date"] },
      { key: "disposition", label: "Stock Disposition (Sellable/Unsellable)", required: false, synonyms: ["disposition", "sellable unsellable", "sellable unssellable", "sellable unsellable status", "stock type", "inventory type", "stock status"], ambiguousSynonyms: ["type", "status"] },
    ],
  },
  SALES_HISTORY: {
    datasetType: "SALES_HISTORY",
    label: "Historical Sales",
    description: "Daily SKU sales velocity and net revenue across channels and warehouses.",
    fields: [
      {
        key: "skuCode",
        label: "SKU Code",
        required: true,
        synonyms: [
          "sku code", "item sku", "product sku", "merchant sku", "product code",
          "item code", "product id", "item id", "sku id", "skucode", "asin",
          "flipkart sku", "fsn", "listing sku", "seller sku", "variant sku",
          "lineitem sku", "line item sku",
          // Unicommerce order exports carry both a parent (grouping) and a
          // child (actually sold) SKU. The child is the one that moves stock,
          // so it is matched exactly and claims this field; the parent is then
          // left for the user to map or ignore rather than silently colliding.
          "listing child sku", "child sku", "item sku code",
        ],
        ambiguousSynonyms: ["sku"],
      },
      {
        key: "salesDate",
        label: "Sales Date",
        required: true,
        synonyms: [
          "sales date", "order date", "date", "day", "purchase date",
          "created date", "invoice date", "shipped date", "dispatch date",
          "sale date", "transaction date", "order created date",
        ],
      },
      {
        key: "unitsSold",
        label: "Units Sold",
        required: true,
        synonyms: [
          "units sold", "sold qty", "net units", "units", "quantity sold",
          "total qty", "shipped qty", "dispatched qty", "delivered qty",
          "net qty", "sale qty", "order qty", "item quantity", "lineitem quantity",
          "line item quantity",
        ],
        ambiguousSynonyms: ["qty", "quantity"],
      },
      {
        key: "warehouseCode",
        label: "Warehouse Code",
        required: false,
        synonyms: [
          "warehouse code", "wh code", "fc code", "facility code",
          "fulfillment center", "ship from", "warehouse", "fc",
          "location code", "node code", "dispatch location",
        ],
        ambiguousSynonyms: ["fc", "location"],
      },
      {
        key: "channel",
        label: "Channel",
        required: false,
        synonyms: [
          "channel", "sales channel", "marketplace", "source", "platform",
          "channel name", "order source", "store", "storefront",
          "selling channel", "order channel",
        ],
      },
      {
        key: "netRevenue",
        label: "Net Revenue",
        required: false,
        synonyms: [
          "net revenue", "revenue", "net sales", "amount", "total amount",
          "net amount", "selling price", "order value", "line total",
          "net line total", "total price", "invoice amount",
          "settlement amount", "item price", "listing selling price",
        ],
        ambiguousSynonyms: ["price", "value", "total"],
      },
      {
        key: "orderId",
        label: "Order ID",
        required: false,
        synonyms: [
          "order id", "order number", "order no", "order ref", "order#",
          "amazon order id", "flipkart order id", "shopify order id",
          "external order id", "reference number",
          // Without one of these, every order line sharing a date, channel and
          // SKU collapses into a single logical row and the rest are thrown out
          // as duplicates. Order-line exports must be able to map this.
          "order code", "sale order code", "display order code",
          "channel order code", "order item code", "sub order id",
          "suborder id", "order line id", "line item id", "invoice number",
        ],
      },
      {
        key: "orderStatus",
        label: "Order Status",
        required: false,
        synonyms: [
          "order status", "status", "fulfillment status", "delivery status",
          "shipment status", "line status", "order state",
        ],
      },
      {
        key: "cancelledQty",
        label: "Cancelled Qty",
        required: false,
        synonyms: [
          "cancelled qty", "canceled qty", "cancellation qty",
          "cancelled quantity", "canceled quantity",
        ],
      },
      {
        key: "returnedQty",
        label: "Returned Qty",
        required: false,
        synonyms: [
          "returned qty", "return qty", "returned quantity",
          "return quantity", "rto qty", "rto quantity",
        ],
      },
    ],
  },
  PURCHASE_ORDERS: {
    datasetType: "PURCHASE_ORDERS",
    label: "Purchase Orders",
    description: "Inbound supplier POs distinguishing confirmed, unconfirmed, partial, received, and cancelled.",
    fields: [
      { key: "poNumber", label: "PO Number", required: true, synonyms: ["po number", "po no", "po#", "purchase order number"], ambiguousSynonyms: ["po"] },
      { key: "supplierCode", label: "Supplier Code", required: true, synonyms: ["supplier code", "vendor code"], ambiguousSynonyms: ["supplier", "vendor"] },
      { key: "destinationWarehouseCode", label: "Destination Warehouse Code", required: true, synonyms: ["destination warehouse", "warehouse code", "wh code", "ship to warehouse"], ambiguousSynonyms: ["warehouse"] },
      { key: "status", label: "PO Status", required: true, synonyms: ["po status", "order status", "status"] },
      { key: "orderDate", label: "Order Date", required: true, synonyms: ["order date", "po date", "created date"], ambiguousSynonyms: ["date"] },
      { key: "expectedDeliveryDate", label: "Expected Delivery Date", required: false, synonyms: ["expected delivery date", "eta", "expected date", "delivery date"] },
      { key: "skuCode", label: "SKU Code", required: true, synonyms: ["sku code", "item sku", "product sku", "product code", "item code", "product id", "item id", "sku id"], ambiguousSynonyms: ["sku"] },
      { key: "orderedQty", label: "Ordered Qty", required: true, synonyms: ["ordered qty", "order qty", "po qty"], ambiguousSynonyms: ["qty", "quantity"] },
      { key: "receivedQty", label: "Received Qty", required: false, synonyms: ["received qty", "grn qty"] },
      { key: "cancelledQty", label: "Cancelled Qty", required: false, synonyms: ["cancelled qty", "canceled qty"] },
      { key: "unitCost", label: "Unit Cost", required: false, synonyms: ["unit cost", "po unit cost", "rate"], ambiguousSynonyms: ["cost"] },
    ],
  },
  GOODS_RECEIPTS: {
    datasetType: "GOODS_RECEIPTS",
    label: "Goods Receipts (GRN)",
    description: "Actual warehouse inward receipts reconciled against purchase order lines.",
    fields: [
      { key: "receiptNumber", label: "Receipt / GRN Number", required: true, synonyms: ["receipt number", "grn number", "grn no", "grn"] },
      { key: "poNumber", label: "PO Number", required: true, synonyms: ["po number", "po no", "purchase order"] },
      { key: "warehouseCode", label: "Warehouse Code", required: true, synonyms: ["warehouse code", "wh code", "fc code"], ambiguousSynonyms: ["warehouse"] },
      { key: "skuCode", label: "SKU Code", required: true, synonyms: ["sku code", "item sku", "product sku", "product code", "item code", "product id", "item id", "sku id"], ambiguousSynonyms: ["sku"] },
      { key: "acceptedQty", label: "Accepted Qty", required: true, synonyms: ["accepted qty", "received qty", "good qty"], ambiguousSynonyms: ["qty", "quantity"] },
      { key: "damagedQty", label: "Damaged Qty", required: false, synonyms: ["damaged qty", "rejected qty"] },
      { key: "receivedAt", label: "Receipt Date", required: true, synonyms: ["received at", "received date", "receipt date", "grn date"], ambiguousSynonyms: ["date"] },
    ],
  },
  STOCK_TRANSFERS: {
    datasetType: "STOCK_TRANSFERS",
    label: "Stock Transfers",
    description: "Inter-warehouse stock transfer orders and quantities.",
    fields: [
      { key: "transferNumber", label: "Transfer Number", required: true, synonyms: ["transfer number", "transfer no", "sto number", "transfer id"] },
      { key: "sourceWarehouseCode", label: "Source Warehouse Code", required: true, synonyms: ["source warehouse", "from warehouse", "source wh", "origin warehouse"] },
      { key: "destinationWarehouseCode", label: "Destination Warehouse Code", required: true, synonyms: ["destination warehouse", "to warehouse", "dest warehouse", "target warehouse"] },
      { key: "skuCode", label: "SKU Code", required: true, synonyms: ["sku code", "item sku", "product sku", "product code", "item code", "product id", "item id", "sku id"], ambiguousSynonyms: ["sku"] },
      { key: "requestedQty", label: "Requested Qty", required: true, synonyms: ["requested qty", "transfer qty"], ambiguousSynonyms: ["qty", "quantity"] },
      { key: "shippedQty", label: "Shipped Qty", required: false, synonyms: ["shipped qty", "dispatched qty"] },
      { key: "receivedQty", label: "Received Qty", required: false, synonyms: ["received qty"] },
      { key: "status", label: "Transfer Status", required: false, synonyms: ["transfer status", "status"] },
      { key: "requestedAt", label: "Requested Date", required: true, synonyms: ["requested date", "transfer date", "created date"], ambiguousSynonyms: ["date"] },
      { key: "expectedArrivalDate", label: "Expected Arrival Date", required: false, synonyms: ["expected arrival", "eta"] },
    ],
  },
  PRODUCT_COSTS: {
    datasetType: "PRODUCT_COSTS",
    label: "Product Cost",
    description: "Unit cost updates, cost basis, selling price, and optional supplier cost updates.",
    fields: [
      { key: "skuCode", label: "SKU Code", required: true, synonyms: ["sku code", "item sku", "product sku", "product code", "item code", "product id", "item id", "sku id"], ambiguousSynonyms: ["sku"] },
      { key: "unitCost", label: "Unit Cost", required: true, synonyms: ["unit cost", "cogs", "landed cost", "cost price"], ambiguousSynonyms: ["cost"] },
      { key: "costBasis", label: "Cost Basis", required: false, synonyms: ["cost basis", "valuation basis"] },
      { key: "currencyCode", label: "Currency", required: false, synonyms: ["currency", "currency code"] },
      { key: "sellingPrice", label: "Selling Price", required: false, synonyms: ["selling price", "mrp"] },
      { key: "supplierCode", label: "Supplier Code", required: false, synonyms: ["supplier code", "vendor code"], ambiguousSynonyms: ["supplier"] },
    ],
  },
};

export function normalizeHeaderName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9# ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Fuzzy-match thresholds. A fuzzy hit is only promoted to HIGH when it is
// effectively an exact match written differently (reordered / de-spaced /
// punctuation). Weaker overlaps become AMBIGUOUS guesses the user confirms.
const FUZZY_CONFIDENT_SCORE = 0.9;
const FUZZY_CONFIDENT_MARGIN = 0.12;
const FUZZY_CANDIDATE_SCORE = 0.5;

/** Similarity in [0,1] between two already-normalized header strings. */
function headerSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;

  const collapsedA = a.replace(/ /g, "");
  const collapsedB = b.replace(/ /g, "");
  if (collapsedA === collapsedB) return 0.97; // e.g. "skucode" vs "sku code"

  const tokensA = new Set(a.split(" ").filter(Boolean));
  const tokensB = new Set(b.split(" ").filter(Boolean));
  if (tokensA.size > 0 && tokensB.size > 0) {
    let intersection = 0;
    for (const token of tokensA) {
      if (tokensB.has(token)) intersection += 1;
    }
    if (intersection > 0) {
      const union = tokensA.size + tokensB.size - intersection;
      const jaccard = intersection / union; // 1 when the token sets are equal

      // Direction matters: `a` is the file header, `b` is a known field name.
      // A header that is a terse form of the field name (header tokens ⊆ field
      // tokens, e.g. "Available" ⊆ "available qty") is a strong match. But a
      // field name that is only a minority of a much longer header (field ⊆
      // header, e.g. "cost" inside "inventory value cost excl tax") is weak —
      // the extra header words usually change the meaning — so it is scored by
      // token overlap alone and will not reach the confident band.
      const headerSubsetOfField = [...tokensA].every((t) => tokensB.has(t));
      if (headerSubsetOfField) return Math.max(jaccard, 0.8);
      return Math.min(0.75, jaccard + 0.1);
    }
  }

  if (collapsedA.includes(collapsedB) || collapsedB.includes(collapsedA)) {
    // Only credit a substring when the two are of comparable length — a short
    // fragment ("mrp") inside a long header ("inventoryvaluemrp") is noise.
    const ratio =
      Math.min(collapsedA.length, collapsedB.length) /
      Math.max(collapsedA.length, collapsedB.length);
    return ratio >= 0.6 ? 0.55 : 0;
  }
  return 0;
}

/** Best similarity of a normalized header against one field's known names. */
function fuzzyFieldScore(norm: string, field: DatasetFieldSpec): number {
  let best = 0;
  for (const candidate of [field.key, field.label, ...field.synonyms]) {
    best = Math.max(best, headerSimilarity(norm, normalizeHeaderName(candidate)));
    if (best === 1) return 1;
  }
  // Ambiguous synonyms are weaker signals, so discount them.
  for (const candidate of field.ambiguousSynonyms ?? []) {
    best = Math.max(
      best,
      headerSimilarity(norm, normalizeHeaderName(candidate)) * 0.7,
    );
  }
  return best;
}

export function suggestColumnMappings(
  datasetType: DatasetType,
  headers: string[],
  previewRows: Record<string, string>[],
  savedColumnMap?: Record<string, string> | null,
): {
  suggestions: ColumnMappingSuggestion[];
  requiresAmbiguousConfirmation: boolean;
} {
  const spec = DATASET_SPECS[datasetType];
  const initialTargets = new Map<string, { target: string | null; confidence: MappingConfidence; candidates: string[] }>();

  // Phase 1 — exact synonym / key / label matches. Headers that find no exact
  // or ambiguous synonym are deferred to the fuzzy fallback in phase 2.
  const pendingFuzzy: string[] = [];

  for (const header of headers) {
    if (savedColumnMap && savedColumnMap[header]) {
      initialTargets.set(header, {
        target: savedColumnMap[header] ?? null,
        confidence: "HIGH",
        candidates: [savedColumnMap[header] as string],
      });
      continue;
    }

    const norm = normalizeHeaderName(header);
    const exactMatches: string[] = [];
    const ambiguousMatches: string[] = [];

    for (const field of spec.fields) {
      if (
        norm === normalizeHeaderName(field.key) ||
        norm === normalizeHeaderName(field.label) ||
        field.synonyms.some((syn) => normalizeHeaderName(syn) === norm)
      ) {
        exactMatches.push(field.key);
      } else if (
        field.ambiguousSynonyms?.some((syn) => normalizeHeaderName(syn) === norm)
      ) {
        ambiguousMatches.push(field.key);
      }
    }

    if (exactMatches.length === 1) {
      initialTargets.set(header, {
        target: exactMatches[0] ?? null,
        confidence: "HIGH",
        candidates: exactMatches,
      });
    } else if (exactMatches.length > 1 || ambiguousMatches.length > 0) {
      const candidates = Array.from(new Set([...exactMatches, ...ambiguousMatches]));
      initialTargets.set(header, {
        target: candidates.length === 1 ? (candidates[0] ?? null) : null,
        confidence: "AMBIGUOUS",
        candidates,
      });
    } else {
      pendingFuzzy.push(header);
    }
  }

  // Phase 2 — fuzzy fallback for headers no exact synonym caught, so arbitrary
  // real-world export headers still map. Fields already claimed with HIGH
  // confidence are excluded so a weak fuzzy guess can never demote a clean
  // exact match (e.g. "WAREHOUSE NAME" must not steal from "WAREHOUSE CODE").
  const claimedHigh = new Set<string>();
  for (const entry of initialTargets.values()) {
    if (entry.confidence === "HIGH" && entry.target) {
      claimedHigh.add(entry.target);
    }
  }

  for (const header of pendingFuzzy) {
    const norm = normalizeHeaderName(header);
    const scored = spec.fields
      .filter((field) => !claimedHigh.has(field.key))
      .map((field) => ({ key: field.key, score: fuzzyFieldScore(norm, field) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    const second = scored[1];

    if (
      best &&
      best.score >= FUZZY_CONFIDENT_SCORE &&
      (!second || best.score - second.score >= FUZZY_CONFIDENT_MARGIN)
    ) {
      initialTargets.set(header, {
        target: best.key,
        confidence: "HIGH",
        candidates: [best.key],
      });
      claimedHigh.add(best.key);
    } else if (best && best.score >= FUZZY_CANDIDATE_SCORE) {
      initialTargets.set(header, {
        target: best.key,
        confidence: "AMBIGUOUS",
        candidates: scored
          .filter((entry) => entry.score >= FUZZY_CANDIDATE_SCORE)
          .map((entry) => entry.key),
      });
    } else {
      initialTargets.set(header, {
        target: null,
        confidence: "UNMAPPED",
        candidates: [],
      });
    }
  }

  // Flag collision if two different headers mapped to the same target field.
  const targetUsage = new Map<string, number>();
  for (const entry of initialTargets.values()) {
    if (entry.target) {
      targetUsage.set(entry.target, (targetUsage.get(entry.target) ?? 0) + 1);
    }
  }

  const suggestions: ColumnMappingSuggestion[] = headers.map((header) => {
    const entry = initialTargets.get(header) ?? {
      target: null,
      confidence: "UNMAPPED" as const,
      candidates: [],
    };
    const isCollision = Boolean(
      entry.target && (targetUsage.get(entry.target) ?? 0) > 1,
    );
    const confidence: MappingConfidence = isCollision ? "AMBIGUOUS" : entry.confidence;

    const sampleValues = previewRows
      .slice(0, 3)
      .map((row) => row[header] ?? "")
      .filter((val) => val.length > 0);

    return {
      sourceHeader: header,
      targetField: entry.target,
      confidence,
      candidateTargets: entry.candidates,
      sampleValues,
    };
  });

  const requiresAmbiguousConfirmation = suggestions.some(
    (s) => s.confidence === "AMBIGUOUS",
  );

  return { suggestions, requiresAmbiguousConfirmation };
}

export interface DuplicateTargetMapping {
  targetField: string;
  targetLabel: string;
  sourceHeaders: string[];
}

/**
 * Finds target fields that more than one file column claims.
 *
 * Two columns feeding one field is never meaningful: one of them silently wins
 * and the other's values are discarded. Unicommerce order exports make this
 * easy to hit, because they carry both a parent and a child SKU column.
 */
export function findDuplicateTargetMappings(
  datasetType: DatasetType,
  columnMap: Record<string, string>,
): DuplicateTargetMapping[] {
  const spec = DATASET_SPECS[datasetType];
  const headersByTarget = new Map<string, string[]>();

  for (const [header, target] of Object.entries(columnMap)) {
    if (!target) continue;
    const list = headersByTarget.get(target) ?? [];
    list.push(header);
    headersByTarget.set(target, list);
  }

  const duplicates: DuplicateTargetMapping[] = [];
  for (const [target, headers] of headersByTarget) {
    if (headers.length < 2) continue;
    duplicates.push({
      targetField: target,
      targetLabel: spec.fields.find((f) => f.key === target)?.label ?? target,
      sourceHeaders: [...headers].sort(),
    });
  }
  return duplicates.sort((a, b) => a.targetLabel.localeCompare(b.targetLabel));
}

/**
 * Non-blocking notes about a mapping that is valid but will produce weaker
 * intelligence than the file could support. These are shown, never enforced.
 */
export function describeMappingGaps(
  datasetType: DatasetType,
  columnMap: Record<string, string>,
): string[] {
  const mapped = new Set(Object.values(columnMap).filter(Boolean));
  const notes: string[] = [];

  if (datasetType === "SALES_HISTORY") {
    if (!mapped.has("orderId")) {
      notes.push(
        "No order reference is mapped. If this file has one row per order line, lines that share a date, channel and SKU will be treated as the same record and all but the first will be rejected as duplicates. Map the order code column to avoid losing rows.",
      );
    }
    if (!mapped.has("warehouseCode")) {
      notes.push(
        "No warehouse column is mapped, so these sales cannot be attributed to a warehouse. Demand will be forecast across the whole network, and the per-warehouse low-stock view will not be able to say which warehouse is short. A customer's shipping city is not the warehouse that shipped it.",
      );
    }
  }

  return notes;
}

export function parseNullableNonNegInt(
  raw: string | undefined,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }
  const normalized = trimmed.replace(/,/g, "");
  if (!/^-?\d+$/.test(normalized)) {
    return { ok: false, error: `Invalid integer value "${trimmed}"` };
  }
  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return { ok: false, error: `Negative or out-of-range integer "${trimmed}"` };
  }
  return { ok: true, value: parsed };
}

export function parseNullableNonNegDecimal(
  raw: string | undefined,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }
  const normalized = trimmed.replace(/[₹,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    return { ok: false, error: `Invalid numeric value "${trimmed}"` };
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false, error: `Negative or invalid number "${trimmed}"` };
  }
  return { ok: true, value: parsed };
}

export function parseFlexibleIsoDate(
  raw: string | undefined,
): { ok: true; value: Date | null } | { ok: false; error: string } {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }

  // Handle DD/MM/YYYY or DD-MM-YYYY common in Indian exports
  const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const iso = new Date(Date.UTC(year, month - 1, day));
      if (
        iso.getUTCFullYear() === year &&
        iso.getUTCMonth() === month - 1 &&
        iso.getUTCDate() === day
      ) {
        return { ok: true, value: iso };
      }
    }
    return { ok: false, error: `Invalid DD/MM/YYYY date "${trimmed}"` };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: `Invalid date "${trimmed}"` };
  }
  return { ok: true, value: parsed };
}

export type InventoryDispositionValue = "SELLABLE" | "UNSELLABLE" | "UNKNOWN";

/**
 * Classifies a free-text stock disposition (e.g. "SELLABLE", "Un-Sellable",
 * the common "UNSSELLABLE" export typo) into a canonical value. A blank cell
 * stays null (missing is never coerced); an unrecognized non-blank value is
 * reported as UNKNOWN rather than silently dropped.
 */
export function parseInventoryDisposition(
  raw: string | undefined,
): InventoryDispositionValue | null {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "") {
    return null;
  }
  const norm = trimmed.toLowerCase().replace(/[^a-z]/g, "");
  // Match the unsellable spellings first ("unsellable", "unssellable", "nonsellable").
  if (/^(un+|non)s+ell?able$/.test(norm) || norm.includes("unsell") || norm.includes("unsaleable") || norm.includes("nonsellable")) {
    return "UNSELLABLE";
  }
  if (norm.includes("sellable") || norm.includes("saleable") || norm === "good") {
    return "SELLABLE";
  }
  return "UNKNOWN";
}

export function parsePoStatusValue(
  raw: string | undefined,
): { ok: true; value: PoStatus } | { ok: false; error: string } {
  const norm = (raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  switch (norm) {
    case "UNCONFIRMED":
    case "DRAFT":
    case "PENDING_CONFIRMATION":
      return { ok: true, value: "UNCONFIRMED" };
    case "CONFIRMED":
    case "OPEN":
    case "ISSUED":
      return { ok: true, value: "CONFIRMED" };
    case "PARTIALLY_RECEIVED":
    case "PARTIAL":
      return { ok: true, value: "PARTIALLY_RECEIVED" };
    case "FULLY_RECEIVED":
    case "RECEIVED":
    case "CLOSED":
      return { ok: true, value: "FULLY_RECEIVED" };
    case "CANCELLED":
    case "CANCELED":
      return { ok: true, value: "CANCELLED" };
    default:
      return { ok: false, error: `Unsupported PO status "${raw ?? ""}"` };
  }
}
