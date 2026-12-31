import { createHash } from "node:crypto";
import {
  classifyAliasConfidence,
  computeNameSimilarityScore,
  DATASET_SPECS,
  type DatasetType,
  type ImportIssueItem,
  type ImportValidationResult,
  parseFlexibleIsoDate,
  parseInventoryDisposition,
  parseNullableNonNegDecimal,
  parseNullableNonNegInt,
  parsePoStatusValue,
  type PoStatus,
  type SourceSystemType,
} from "@aii/shared";
import type { PrismaClient } from "../index.js";
import { parseTabularBuffer, type ParsedTabularRow } from "./tabular-parser.js";

export type IssueDraft = Omit<ImportIssueItem, "id">;

/**
 * Rows per INSERT when writing an imported file.
 *
 * A single `createMany` carrying tens of thousands of rows produces one huge
 * statement: it can exceed PostgreSQL's 65535 bind-parameter limit, and it
 * holds the transaction open long enough to hit the interactive-transaction
 * timeout. Writing in batches keeps each statement small and the whole import
 * inside one transaction, so it is still all-or-nothing.
 */
const WRITE_CHUNK_SIZE = 1_000;

/** Runs `write` over `rows` in fixed-size batches, summing the rows written. */
export async function createInChunks<T>(
  rows: readonly T[],
  write: (chunk: T[]) => Promise<{ count: number }>,
): Promise<number> {
  let written = 0;
  for (let i = 0; i < rows.length; i += WRITE_CHUNK_SIZE) {
    const result = await write(rows.slice(i, i + WRITE_CHUNK_SIZE));
    written += result.count;
  }
  return written;
}

/**
 * How long the import transaction may run, from how much it has to write.
 *
 * The default 5s is fine for a hundred rows and nowhere near enough for a
 * 15,000-row sales export, which is what made real imports fail after the work
 * had already been done.
 */
export function importTransactionTimeoutMs(rowCount: number): number {
  const MIN_MS = 60_000;
  const MAX_MS = 10 * 60_000;
  const PER_ROW_MS = 20;
  return Math.min(MAX_MS, Math.max(MIN_MS, rowCount * PER_ROW_MS));
}

export interface ValidatedRecord {
  rowNumber: number;
  raw: Record<string, string>;
  normalized: Record<string, unknown>;
}

export interface UnmappedEntityDiscovery {
  externalCode: string;
  externalName: string | null;
  sourceSystemId: string | null;
}

export interface ValidationEngineOutput {
  summary: ImportValidationResult;
  /** logicalRowKeys whose earlier-imported rows this file replaces. */
  replacedRowKeys: string[];
  validRecords: ValidatedRecord[];
  issues: IssueDraft[];
  logicalSnapshotKey: string | null;
  unknownSkus: UnmappedEntityDiscovery[];
  unknownWarehouses: UnmappedEntityDiscovery[];
}

function getMappedValue(
  raw: Record<string, string>,
  reverseMap: Map<string, string>,
  targetField: string,
): string {
  const sourceHeader = reverseMap.get(targetField);
  if (!sourceHeader) return "";
  return (raw[sourceHeader] ?? "").trim();
}

export async function validateImportDataset(params: {
  prisma: PrismaClient;
  organizationId: string;
  importJobId: string;
  datasetType: DatasetType;
  rows: ParsedTabularRow[];
  columnMap: Record<string, string>;
  snapshotAt: Date;
  sourceSystemCode: string;
  sourceSystemId?: string | null;
  fileHash: string;
}): Promise<ValidationEngineOutput> {
  const {
    prisma,
    organizationId,
    importJobId,
    datasetType,
    rows,
    columnMap,
    snapshotAt,
    sourceSystemCode,
    sourceSystemId = null,
    fileHash,
  } = params;

  const reverseMap = new Map<string, string>();
  for (const [sourceHeader, targetField] of Object.entries(columnMap)) {
    if (targetField) {
      reverseMap.set(targetField, sourceHeader);
    }
  }

  const spec = DATASET_SPECS[datasetType];
  const missingRequiredMappings = spec.fields
    .filter((f) => f.required && !reverseMap.has(f.key))
    .map((f) => f.label);

  const [
    skus,
    aliases,
    warehouses,
    warehouseAliases,
    suppliers,
    supplierSkus,
    purchaseOrders,
    existingSnapshot,
    existingDailyRows,
  ] = await Promise.all([
    prisma.sKU.findMany({
      where: { organizationId },
      select: { id: true, skuCode: true },
    }),
    prisma.sKUAlias.findMany({
      where: {
        organizationId,
        status: "CONFIRMED",
        skuId: { not: null },
      },
      select: { aliasCode: true, skuId: true, sourceSystemId: true },
    }),
    prisma.warehouse.findMany({
      where: { organizationId },
      select: { id: true, code: true },
    }),
    prisma.warehouseAlias.findMany({
      where: {
        organizationId,
        status: "CONFIRMED",
        warehouseId: { not: null },
      },
      select: { externalCode: true, warehouseId: true, sourceSystemId: true },
    }),
    prisma.supplier.findMany({
      where: { organizationId },
      select: { id: true, code: true },
    }),
    prisma.supplierSKU.findMany({
      where: { organizationId, isActive: true },
      select: { supplierId: true, skuId: true },
    }),
    prisma.purchaseOrder.findMany({
      where: { organizationId },
      select: {
        id: true,
        poNumber: true,
        items: { select: { id: true, skuId: true } },
      },
    }),
    datasetType === "INVENTORY_SNAPSHOT"
      ? prisma.inventorySnapshot.findUnique({
          where: {
            organizationId_logicalSnapshotKey: {
              organizationId,
              logicalSnapshotKey: `${sourceSystemCode}:${snapshotAt.toISOString()}:${fileHash}`,
            },
          },
          select: { id: true, snapshotAt: true },
        })
      : Promise.resolve(null),
    datasetType === "SALES_HISTORY"
      ? prisma.salesDaily.findMany({
          where: { organizationId, logicalRowKey: { not: null } },
          select: { logicalRowKey: true },
        })
      : Promise.resolve([]),
  ]);

  const skuByCode = new Map(skus.map((s) => [s.skuCode.toUpperCase(), s.id]));
  // Apply global confirmed aliases first, then source-specific confirmed aliases override cleanly.
  for (const alias of aliases) {
    if (!alias.skuId || alias.sourceSystemId !== null) continue;
    const code = alias.aliasCode.toUpperCase();
    if (!skuByCode.has(code)) {
      skuByCode.set(code, alias.skuId);
    }
  }
  if (sourceSystemId) {
    for (const alias of aliases) {
      if (!alias.skuId || alias.sourceSystemId !== sourceSystemId) continue;
      skuByCode.set(alias.aliasCode.toUpperCase(), alias.skuId);
    }
  }

  const warehouseByCode = new Map(
    warehouses.map((w) => [w.code.toUpperCase(), w.id]),
  );
  for (const alias of warehouseAliases) {
    if (!alias.warehouseId || alias.sourceSystemId !== null) continue;
    const code = alias.externalCode.toUpperCase();
    if (!warehouseByCode.has(code)) {
      warehouseByCode.set(code, alias.warehouseId);
    }
  }
  if (sourceSystemId) {
    for (const alias of warehouseAliases) {
      if (!alias.warehouseId || alias.sourceSystemId !== sourceSystemId) continue;
      warehouseByCode.set(alias.externalCode.toUpperCase(), alias.warehouseId);
    }
  }
  const supplierByCode = new Map(
    suppliers.map((s) => [s.code.toUpperCase(), s.id]),
  );
  const supplierSkuSet = new Set(
    supplierSkus.map((m) => `${m.supplierId}:${m.skuId}`),
  );
  const poByNumber = new Map(
    purchaseOrders.map((p) => [p.poNumber.toUpperCase(), p]),
  );
  const existingSalesKeys = new Set(
    existingDailyRows
      .map((r) => r.logicalRowKey)
      .filter((k): k is string => Boolean(k)),
  );

  const logicalSnapshotKey =
    datasetType === "INVENTORY_SNAPSHOT"
      ? `${sourceSystemCode}:${snapshotAt.toISOString()}:${fileHash}`
      : null;

  const duplicateSnapshotWarning = existingSnapshot
    ? `An identical snapshot from ${sourceSystemCode} (${snapshotAt.toISOString()}) was already imported.`
    : null;

  const issues: IssueDraft[] = [];
  const validRecords: ValidatedRecord[] = [];
  const seenRowKeys = new Set<string>();
  const unknownSkuMap = new Map<string, UnmappedEntityDiscovery>();
  const unknownWarehouseMap = new Map<string, UnmappedEntityDiscovery>();

  const extractRawHeader = (rowRaw: Record<string, string>, keys: string[]): string | null => {
    for (const [col, val] of Object.entries(rowRaw)) {
      if (keys.includes(col.trim().toLowerCase()) && val.trim()) {
        return val.trim();
      }
    }
    return null;
  };

  const recordUnknownSku = (code: string, rowRaw: Record<string, string>) => {
    if (!code || unknownSkuMap.has(code)) return;
    const extName =
      getMappedValue(rowRaw, reverseMap, "name") ||
      extractRawHeader(rowRaw, ["sku name", "product name", "item name", "title", "description"]) ||
      null;
    unknownSkuMap.set(code, {
      externalCode: code,
      externalName: extName,
      sourceSystemId,
    });
  };
  const recordUnknownWarehouse = (code: string, rowRaw: Record<string, string>) => {
    if (!code || unknownWarehouseMap.has(code)) return;
    const extName =
      extractRawHeader(rowRaw, ["warehouse name", "fc name", "facility name", "location name"]) ??
      null;
    unknownWarehouseMap.set(code, {
      externalCode: code,
      externalName: extName,
      sourceSystemId,
    });
  };

  let errorRows = 0;
  let warningRows = 0;
  let duplicateRows = 0;
  /** Rows that supersede an identical row from an earlier import. */
  let replacedRows = 0;
  const replacedRowKeys = new Set<string>();
  let unmappedSkuRows = 0;
  let unmappedWarehouseRows = 0;

  const TOTAL_ROW_PATTERNS = /^(grand\s*total|total|sub\s*total|subtotal)$/i;

  for (const row of rows) {
    // Auto-skip total/summary rows (e.g. Unicommerce "Grand Total")
    if (datasetType === "INVENTORY_SNAPSHOT" || datasetType === "SALES_HISTORY") {
      const skuVal = getMappedValue(row.raw, reverseMap, "skuCode").trim();
      const whVal = getMappedValue(row.raw, reverseMap, "warehouseCode").trim();
      const allRawValues = Object.values(row.raw).map((v) => v.trim()).filter(Boolean);
      const isTotalRow =
        TOTAL_ROW_PATTERNS.test(skuVal) ||
        TOTAL_ROW_PATTERNS.test(whVal) ||
        (skuVal === "" && whVal === "" && allRawValues.some((v) => TOTAL_ROW_PATTERNS.test(v)));
      if (isTotalRow) {
        issues.push({
          rowNumber: row.rowNumber,
          field: null,
          severity: "WARNING",
          errorCode: "TOTAL_ROW_SKIPPED",
          message: "Summary/total row detected and skipped.",
          rawPayloadJson: row.raw,
        });
        warningRows++;
        continue;
      }
    }

    const rowErrors: IssueDraft[] = [];
    const rowWarnings: IssueDraft[] = [];

    const pushError = (field: string | null, errorCode: string, message: string) => {
      rowErrors.push({
        rowNumber: row.rowNumber,
        field,
        severity: "ERROR",
        errorCode,
        message,
        rawPayloadJson: row.raw,
      });
    };

    const pushWarning = (field: string | null, errorCode: string, message: string) => {
      rowWarnings.push({
        rowNumber: row.rowNumber,
        field,
        severity: "WARNING",
        errorCode,
        message,
        rawPayloadJson: row.raw,
      });
    };

    // Check required fields present on this row
    for (const field of spec.fields) {
      if (field.required) {
        const val = getMappedValue(row.raw, reverseMap, field.key);
        if (val === "") {
          pushError(
            field.key,
            "MISSING_REQUIRED_FIELD",
            `Missing required field "${field.label}".`,
          );
        }
      }
    }

    const normalized: Record<string, unknown> = {};

    if (datasetType === "SKUS") {
      const skuCode = getMappedValue(row.raw, reverseMap, "skuCode").toUpperCase();
      const name = getMappedValue(row.raw, reverseMap, "name");
      const unitCostRes = parseNullableNonNegDecimal(
        getMappedValue(row.raw, reverseMap, "unitCost"),
      );
      const priceRes = parseNullableNonNegDecimal(
        getMappedValue(row.raw, reverseMap, "sellingPrice"),
      );
      if (!unitCostRes.ok) pushError("unitCost", "INVALID_NUMBER", unitCostRes.error);
      if (!priceRes.ok) pushError("sellingPrice", "INVALID_NUMBER", priceRes.error);
      if (unitCostRes.ok && unitCostRes.value === null) {
        pushWarning("unitCost", "MISSING_PRODUCT_COST", "Unit cost is missing (kept null, not 0).");
      }
      if (skuCode && seenRowKeys.has(skuCode)) {
        duplicateRows++;
        pushError("skuCode", "DUPLICATE_ROW_IN_FILE", `Duplicate SKU code "${skuCode}" in file.`);
      } else if (skuCode) {
        seenRowKeys.add(skuCode);
      }

      Object.assign(normalized, {
        skuCode,
        name,
        productCode: getMappedValue(row.raw, reverseMap, "productCode").toUpperCase() || null,
        variant: getMappedValue(row.raw, reverseMap, "variant") || null,
        categoryCode: getMappedValue(row.raw, reverseMap, "categoryCode").toUpperCase() || null,
        uom: getMappedValue(row.raw, reverseMap, "uom").toUpperCase() || "UNIT",
        barcode: getMappedValue(row.raw, reverseMap, "barcode") || null,
        costBasis: getMappedValue(row.raw, reverseMap, "costBasis").toUpperCase() || null,
        unitCost: unitCostRes.ok ? unitCostRes.value : null,
        sellingPrice: priceRes.ok ? priceRes.value : null,
        currencyCode: getMappedValue(row.raw, reverseMap, "currencyCode").toUpperCase() || "INR",
      });
    } else if (datasetType === "WAREHOUSES") {
      const code = getMappedValue(row.raw, reverseMap, "code").toUpperCase();
      const name = getMappedValue(row.raw, reverseMap, "name");
      if (code && seenRowKeys.has(code)) {
        duplicateRows++;
        pushError("code", "DUPLICATE_ROW_IN_FILE", `Duplicate warehouse code "${code}" in file.`);
      } else if (code) {
        seenRowKeys.add(code);
      }
      Object.assign(normalized, {
        code,
        name,
        city: getMappedValue(row.raw, reverseMap, "city") || null,
        state: getMappedValue(row.raw, reverseMap, "state") || null,
        address: getMappedValue(row.raw, reverseMap, "address") || null,
        timezone: getMappedValue(row.raw, reverseMap, "timezone") || null,
        notes: getMappedValue(row.raw, reverseMap, "notes") || null,
      });
    } else if (datasetType === "SUPPLIERS") {
      const code = getMappedValue(row.raw, reverseMap, "code").toUpperCase();
      const name = getMappedValue(row.raw, reverseMap, "name");
      const skuCode = getMappedValue(row.raw, reverseMap, "skuCode").toUpperCase();
      const leadRes = parseNullableNonNegInt(
        getMappedValue(row.raw, reverseMap, "defaultLeadTimeDays"),
      );
      const moqRes = parseNullableNonNegInt(
        getMappedValue(row.raw, reverseMap, "defaultMoqUnits"),
      );
      const costRes = parseNullableNonNegDecimal(
        getMappedValue(row.raw, reverseMap, "unitCost"),
      );
      const multRes = parseNullableNonNegInt(
        getMappedValue(row.raw, reverseMap, "orderMultiple"),
      );
      if (!leadRes.ok) pushError("defaultLeadTimeDays", "INVALID_NUMBER", leadRes.error);
      if (!moqRes.ok) pushError("defaultMoqUnits", "INVALID_NUMBER", moqRes.error);
      if (!costRes.ok) pushError("unitCost", "INVALID_NUMBER", costRes.error);
      if (!multRes.ok) pushError("orderMultiple", "INVALID_NUMBER", multRes.error);

      let skuId: string | null = null;
      if (skuCode) {
        skuId = skuByCode.get(skuCode) ?? null;
        if (!skuId) {
          unmappedSkuRows++;
          recordUnknownSku(skuCode, row.raw);
          pushError("skuCode", "UNKNOWN_SKU", `Unknown SKU "${skuCode}" for supplier mapping.`);
        }
      }

      const rowKey = `${code}:${skuCode}`;
      if (code && seenRowKeys.has(rowKey)) {
        duplicateRows++;
        pushError("code", "DUPLICATE_ROW_IN_FILE", `Duplicate supplier/SKU row "${rowKey}" in file.`);
      } else if (code) {
        seenRowKeys.add(rowKey);
      }

      Object.assign(normalized, {
        code,
        name,
        contactPerson: getMappedValue(row.raw, reverseMap, "contactPerson") || null,
        contactEmail: getMappedValue(row.raw, reverseMap, "contactEmail").toLowerCase() || null,
        phone: getMappedValue(row.raw, reverseMap, "phone") || null,
        paymentTerms: getMappedValue(row.raw, reverseMap, "paymentTerms") || null,
        currencyCode: getMappedValue(row.raw, reverseMap, "currencyCode").toUpperCase() || "INR",
        defaultLeadTimeDays: leadRes.ok ? leadRes.value : null,
        defaultMoqUnits: moqRes.ok ? moqRes.value : null,
        skuId,
        supplierSkuRef: getMappedValue(row.raw, reverseMap, "supplierSkuRef") || null,
        unitCost: costRes.ok ? costRes.value : null,
        orderMultiple: multRes.ok ? multRes.value : null,
      });
    } else if (datasetType === "INVENTORY_SNAPSHOT") {
      const skuCode = getMappedValue(row.raw, reverseMap, "skuCode").toUpperCase();
      const whCode = getMappedValue(row.raw, reverseMap, "warehouseCode").toUpperCase();

      const skuId = skuCode ? skuByCode.get(skuCode) ?? null : null;
      const warehouseId = whCode ? warehouseByCode.get(whCode) ?? null : null;
      if (skuCode && !skuId) {
        unmappedSkuRows++;
        recordUnknownSku(skuCode, row.raw);
        pushError("skuCode", "UNKNOWN_SKU", `Unknown SKU "${skuCode}".`);
      }
      if (whCode && !warehouseId) {
        unmappedWarehouseRows++;
        recordUnknownWarehouse(whCode, row.raw);
        pushError("warehouseCode", "UNKNOWN_WAREHOUSE", `Unknown warehouse "${whCode}".`);
      }

      const snapDateRes = parseFlexibleIsoDate(
        getMappedValue(row.raw, reverseMap, "snapshotAt"),
      );
      if (!snapDateRes.ok) {
        pushError("snapshotAt", "INVALID_DATE", snapDateRes.error);
      }

      const onHand = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "onHandQty"));
      const reserved = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "reservedQty"));
      const damaged = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "damagedQty"));
      const blocked = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "blockedQty"));
      const available = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "availableQty"));
      const inTransit = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "inTransitQty"));
      const unitCostRes = parseNullableNonNegDecimal(getMappedValue(row.raw, reverseMap, "unitCost"));
      const mrpRes = parseNullableNonNegDecimal(getMappedValue(row.raw, reverseMap, "mrp"));
      const valueCostRes = parseNullableNonNegDecimal(getMappedValue(row.raw, reverseMap, "inventoryValueCost"));
      const valueMrpRes = parseNullableNonNegDecimal(getMappedValue(row.raw, reverseMap, "inventoryValueMrp"));
      const expiryRes = parseFlexibleIsoDate(getMappedValue(row.raw, reverseMap, "expiryDate"));
      const disposition = parseInventoryDisposition(
        getMappedValue(row.raw, reverseMap, "disposition"),
      );
      if (!mrpRes.ok) pushError("mrp", "INVALID_NUMBER", mrpRes.error);
      if (!valueCostRes.ok) pushError("inventoryValueCost", "INVALID_NUMBER", valueCostRes.error);
      if (!valueMrpRes.ok) pushError("inventoryValueMrp", "INVALID_NUMBER", valueMrpRes.error);
      if (!expiryRes.ok) pushError("expiryDate", "INVALID_DATE", expiryRes.error);
      if (disposition === "UNKNOWN") {
        pushWarning(
          "disposition",
          "UNRECOGNIZED_DISPOSITION",
          `Stock disposition "${getMappedValue(row.raw, reverseMap, "disposition")}" not recognized as sellable/unsellable; stored as UNKNOWN.`,
        );
      }

      for (const [field, res] of [
        ["onHandQty", onHand],
        ["reservedQty", reserved],
        ["damagedQty", damaged],
        ["blockedQty", blocked],
        ["availableQty", available],
        ["inTransitQty", inTransit],
      ] as const) {
        if (!res.ok) pushError(field, "INVALID_NUMBER", res.error);
      }
      if (!unitCostRes.ok) pushError("unitCost", "INVALID_NUMBER", unitCostRes.error);
      else if (
        reverseMap.has("unitCost") &&
        unitCostRes.value === null &&
        (!valueCostRes.ok || valueCostRes.value === null)
      ) {
        pushWarning("unitCost", "MISSING_PRODUCT_COST", "Unit cost is missing (kept null, not 0).");
      }

      if (
        onHand.ok &&
        reserved.ok &&
        damaged.ok &&
        blocked.ok &&
        available.ok &&
        inTransit.ok
      ) {
        if (
          onHand.value === null &&
          reserved.value === null &&
          damaged.value === null &&
          blocked.value === null &&
          available.value === null &&
          inTransit.value === null
        ) {
          pushError(
            "availableQty",
            "EMPTY_STOCK_BUCKETS",
            "At least one stock quantity bucket must be provided.",
          );
        }
      }

      // Snapshot rows represent per-batch lines (expiry / disposition); the same
      // SKU+warehouse recurs legitimately and is aggregated post-loop, so repeats
      // are NOT treated as duplicates here.
      Object.assign(normalized, {
        skuId,
        warehouseId,
        onHandQty: onHand.ok ? onHand.value : null,
        reservedQty: reserved.ok ? reserved.value : null,
        damagedQty: damaged.ok ? damaged.value : null,
        blockedQty: blocked.ok ? blocked.value : null,
        availableQty: available.ok ? available.value : null,
        inTransitQty: inTransit.ok ? inTransit.value : null,
        unitCost: unitCostRes.ok ? unitCostRes.value : null,
        mrp: mrpRes.ok ? mrpRes.value : null,
        inventoryValueCost: valueCostRes.ok ? valueCostRes.value : null,
        inventoryValueMrp: valueMrpRes.ok ? valueMrpRes.value : null,
        expiryDate: expiryRes.ok ? expiryRes.value : null,
        disposition,
      });
    } else if (datasetType === "SALES_HISTORY") {
      const skuCode = getMappedValue(row.raw, reverseMap, "skuCode").toUpperCase();
      const whCode = getMappedValue(row.raw, reverseMap, "warehouseCode").toUpperCase();
      const channel = (getMappedValue(row.raw, reverseMap, "channel") || "ALL").toUpperCase();

      const skuId = skuCode ? skuByCode.get(skuCode) ?? null : null;
      const warehouseId = whCode ? warehouseByCode.get(whCode) ?? null : null;
      if (skuCode && !skuId) {
        unmappedSkuRows++;
        recordUnknownSku(skuCode, row.raw);
        pushError("skuCode", "UNKNOWN_SKU", `Unknown SKU "${skuCode}".`);
      }
      if (whCode && !warehouseId) {
        unmappedWarehouseRows++;
        recordUnknownWarehouse(whCode, row.raw);
        pushError("warehouseCode", "UNKNOWN_WAREHOUSE", `Unknown warehouse "${whCode}".`);
      }

      // Skip cancelled orders when status is mapped
      const orderStatus = getMappedValue(row.raw, reverseMap, "orderStatus").toUpperCase().trim();
      const CANCELLED_STATUSES = /^(CANCEL+ED|CANCEL+ED_BEFORE_DISPATCH|RETURN_TO_ORIGIN|RTO|REJECTED|FAILED)$/i;
      if (orderStatus && CANCELLED_STATUSES.test(orderStatus)) {
        pushWarning("orderStatus", "CANCELLED_ORDER_SKIPPED", `Skipping cancelled order (status: ${orderStatus}).`);
        continue;
      }

      const dateRes = parseFlexibleIsoDate(getMappedValue(row.raw, reverseMap, "salesDate"));
      if (!dateRes.ok || !dateRes.value) {
        pushError("salesDate", "INVALID_DATE", dateRes.ok ? "Missing sales date." : dateRes.error);
      }

      const unitsRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "unitsSold"));
      if (!unitsRes.ok || unitsRes.value === null) {
        pushError("unitsSold", "INVALID_NUMBER", unitsRes.ok ? "Missing unitsSold." : unitsRes.error);
      }

      const cancelledRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "cancelledQty"));
      if (!cancelledRes.ok) pushError("cancelledQty", "INVALID_NUMBER", cancelledRes.error);
      const returnedRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "returnedQty"));
      if (!returnedRes.ok) pushError("returnedQty", "INVALID_NUMBER", returnedRes.error);

      const grossUnits = unitsRes.ok ? (unitsRes.value ?? 0) : 0;
      const cancelledUnits = cancelledRes.ok ? (cancelledRes.value ?? 0) : 0;
      const returnedUnits = returnedRes.ok ? (returnedRes.value ?? 0) : 0;
      const netUnits = Math.max(0, grossUnits - cancelledUnits - returnedUnits);

      const revRes = parseNullableNonNegDecimal(getMappedValue(row.raw, reverseMap, "netRevenue"));
      if (!revRes.ok) pushError("netRevenue", "INVALID_NUMBER", revRes.error);

      const dateIso = dateRes.ok && dateRes.value ? dateRes.value.toISOString().slice(0, 10) : "";
      const orderId = getMappedValue(row.raw, reverseMap, "orderId").trim();
      const logicalRowKey = orderId
        ? `${dateIso}:${channel}:${whCode || "ALL"}:${skuCode}:${orderId}:${sourceSystemCode}`
        : `${dateIso}:${channel}:${whCode || "ALL"}:${skuCode}:${sourceSystemCode}`;

      if (dateIso && skuCode && seenRowKeys.has(logicalRowKey)) {
        // The same order line appears twice inside this one file. Counting it
        // twice would overstate demand, so it is rejected and kept for review.
        duplicateRows++;
        pushError(
          "salesDate",
          "DUPLICATE_SALES_ROW",
          `This same order line appears earlier in this file (${logicalRowKey}). It was counted once, not twice.`,
        );
      } else if (dateIso && skuCode && existingSalesKeys.has(logicalRowKey)) {
        // Already imported from an earlier file. The newer file is the better
        // record (it may carry corrections), so it replaces the old row rather
        // than being thrown away as an error.
        replacedRows++;
        seenRowKeys.add(logicalRowKey);
        replacedRowKeys.add(logicalRowKey);
        pushWarning(
          "salesDate",
          "SALES_ROW_REPLACED",
          `This order line was already imported; the newer file's version replaces it, so it is not double-counted.`,
        );
      } else if (dateIso && skuCode) {
        seenRowKeys.add(logicalRowKey);
      }

      Object.assign(normalized, {
        skuId,
        warehouseId,
        channel,
        salesDate: dateRes.ok ? dateRes.value : null,
        unitsSold: netUnits,
        netRevenue: revRes.ok ? revRes.value : null,
        logicalRowKey,
      });
    } else if (datasetType === "PURCHASE_ORDERS") {
      const poNumber = getMappedValue(row.raw, reverseMap, "poNumber").toUpperCase();
      const supCode = getMappedValue(row.raw, reverseMap, "supplierCode").toUpperCase();
      const whCode = getMappedValue(row.raw, reverseMap, "destinationWarehouseCode").toUpperCase();
      const skuCode = getMappedValue(row.raw, reverseMap, "skuCode").toUpperCase();

      const supplierId = supCode ? supplierByCode.get(supCode) ?? null : null;
      const warehouseId = whCode ? warehouseByCode.get(whCode) ?? null : null;
      const skuId = skuCode ? skuByCode.get(skuCode) ?? null : null;

      if (supCode && !supplierId) pushError("supplierCode", "UNKNOWN_SUPPLIER", `Unknown supplier "${supCode}".`);
      if (whCode && !warehouseId) {
        unmappedWarehouseRows++;
        recordUnknownWarehouse(whCode, row.raw);
        pushError("destinationWarehouseCode", "UNKNOWN_WAREHOUSE", `Unknown warehouse "${whCode}".`);
      }
      if (skuCode && !skuId) {
        unmappedSkuRows++;
        recordUnknownSku(skuCode, row.raw);
        pushError("skuCode", "UNKNOWN_SKU", `Unknown SKU "${skuCode}".`);
      }

      if (supplierId && skuId && !supplierSkuSet.has(`${supplierId}:${skuId}`)) {
        pushWarning(
          "skuCode",
          "SUPPLIER_SKU_UNMAPPED",
          `Supplier "${supCode}" has no active SKU mapping for "${skuCode}".`,
        );
      }

      const statusRes = parsePoStatusValue(getMappedValue(row.raw, reverseMap, "status"));
      if (!statusRes.ok) pushError("status", "INVALID_PO_STATUS", statusRes.error);

      const orderDateRes = parseFlexibleIsoDate(getMappedValue(row.raw, reverseMap, "orderDate"));
      if (!orderDateRes.ok || !orderDateRes.value) {
        pushError("orderDate", "INVALID_DATE", orderDateRes.ok ? "Missing orderDate." : orderDateRes.error);
      }
      const etaRes = parseFlexibleIsoDate(getMappedValue(row.raw, reverseMap, "expectedDeliveryDate"));
      if (!etaRes.ok) pushError("expectedDeliveryDate", "INVALID_DATE", etaRes.error);

      const orderedRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "orderedQty"));
      const receivedRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "receivedQty"));
      const cancelledRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "cancelledQty"));
      const costRes = parseNullableNonNegDecimal(getMappedValue(row.raw, reverseMap, "unitCost"));

      if (!orderedRes.ok || orderedRes.value === null) {
        pushError("orderedQty", "INVALID_NUMBER", orderedRes.ok ? "Missing orderedQty." : orderedRes.error);
      }
      if (!receivedRes.ok) pushError("receivedQty", "INVALID_NUMBER", receivedRes.error);
      if (!cancelledRes.ok) pushError("cancelledQty", "INVALID_NUMBER", cancelledRes.error);
      if (!costRes.ok) pushError("unitCost", "INVALID_NUMBER", costRes.error);

      const rowKey = `${poNumber}:${skuCode}`;
      if (poNumber && skuCode && seenRowKeys.has(rowKey)) {
        duplicateRows++;
        pushError("poNumber", "DUPLICATE_ROW_IN_FILE", `Duplicate PO line "${rowKey}" in file.`);
      } else if (poNumber && skuCode) {
        seenRowKeys.add(rowKey);
      }

      Object.assign(normalized, {
        poNumber,
        supplierId,
        destinationWarehouseId: warehouseId,
        skuId,
        status: statusRes.ok ? statusRes.value : ("UNCONFIRMED" as PoStatus),
        orderDate: orderDateRes.ok ? orderDateRes.value : null,
        expectedDeliveryDate: etaRes.ok ? etaRes.value : null,
        orderedQty: orderedRes.ok ? orderedRes.value : 0,
        receivedQty: receivedRes.ok ? (receivedRes.value ?? 0) : 0,
        cancelledQty: cancelledRes.ok ? (cancelledRes.value ?? 0) : 0,
        unitCost: costRes.ok ? costRes.value : null,
      });
    } else if (datasetType === "GOODS_RECEIPTS") {
      const receiptNumber = getMappedValue(row.raw, reverseMap, "receiptNumber").toUpperCase();
      const poNumber = getMappedValue(row.raw, reverseMap, "poNumber").toUpperCase();
      const whCode = getMappedValue(row.raw, reverseMap, "warehouseCode").toUpperCase();
      const skuCode = getMappedValue(row.raw, reverseMap, "skuCode").toUpperCase();

      const po = poNumber ? poByNumber.get(poNumber) ?? null : null;
      const warehouseId = whCode ? warehouseByCode.get(whCode) ?? null : null;
      const skuId = skuCode ? skuByCode.get(skuCode) ?? null : null;

      if (poNumber && !po) pushError("poNumber", "UNKNOWN_PO", `Purchase order "${poNumber}" not found.`);
      if (whCode && !warehouseId) {
        unmappedWarehouseRows++;
        recordUnknownWarehouse(whCode, row.raw);
        pushError("warehouseCode", "UNKNOWN_WAREHOUSE", `Unknown warehouse "${whCode}".`);
      }
      if (skuCode && !skuId) {
        unmappedSkuRows++;
        recordUnknownSku(skuCode, row.raw);
        pushError("skuCode", "UNKNOWN_SKU", `Unknown SKU "${skuCode}".`);
      }

      const poItem = po && skuId ? po.items.find((i) => i.skuId === skuId) ?? null : null;
      if (po && skuId && !poItem) {
        pushError("skuCode", "SKU_NOT_ON_PO", `SKU "${skuCode}" is not on PO "${poNumber}".`);
      }

      const acceptedRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "acceptedQty"));
      const damagedRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "damagedQty"));
      const recDateRes = parseFlexibleIsoDate(getMappedValue(row.raw, reverseMap, "receivedAt"));

      if (!acceptedRes.ok || acceptedRes.value === null) {
        pushError("acceptedQty", "INVALID_NUMBER", acceptedRes.ok ? "Missing acceptedQty." : acceptedRes.error);
      }
      if (!damagedRes.ok) pushError("damagedQty", "INVALID_NUMBER", damagedRes.error);
      if (!recDateRes.ok || !recDateRes.value) {
        pushError("receivedAt", "INVALID_DATE", recDateRes.ok ? "Missing receivedAt." : recDateRes.error);
      }

      const rowKey = `${receiptNumber}:${poNumber}:${skuCode}`;
      if (receiptNumber && poNumber && skuCode && seenRowKeys.has(rowKey)) {
        duplicateRows++;
        pushError("receiptNumber", "DUPLICATE_ROW_IN_FILE", `Duplicate GRN line "${rowKey}" in file.`);
      } else if (receiptNumber && poNumber && skuCode) {
        seenRowKeys.add(rowKey);
      }

      Object.assign(normalized, {
        receiptNumber,
        purchaseOrderId: po?.id ?? null,
        purchaseOrderItemId: poItem?.id ?? null,
        warehouseId,
        acceptedQty: acceptedRes.ok ? acceptedRes.value : 0,
        damagedQty: damagedRes.ok ? (damagedRes.value ?? 0) : 0,
        receivedAt: recDateRes.ok ? recDateRes.value : null,
      });
    } else if (datasetType === "STOCK_TRANSFERS") {
      const transferNumber = getMappedValue(row.raw, reverseMap, "transferNumber").toUpperCase();
      const srcWh = getMappedValue(row.raw, reverseMap, "sourceWarehouseCode").toUpperCase();
      const dstWh = getMappedValue(row.raw, reverseMap, "destinationWarehouseCode").toUpperCase();
      const skuCode = getMappedValue(row.raw, reverseMap, "skuCode").toUpperCase();

      const sourceWarehouseId = srcWh ? warehouseByCode.get(srcWh) ?? null : null;
      const destinationWarehouseId = dstWh ? warehouseByCode.get(dstWh) ?? null : null;
      const skuId = skuCode ? skuByCode.get(skuCode) ?? null : null;

      if (srcWh && !sourceWarehouseId) {
        unmappedWarehouseRows++;
        recordUnknownWarehouse(srcWh, row.raw);
        pushError("sourceWarehouseCode", "UNKNOWN_WAREHOUSE", `Unknown source warehouse "${srcWh}".`);
      }
      if (dstWh && !destinationWarehouseId) {
        unmappedWarehouseRows++;
        recordUnknownWarehouse(dstWh, row.raw);
        pushError("destinationWarehouseCode", "UNKNOWN_WAREHOUSE", `Unknown destination warehouse "${dstWh}".`);
      }
      if (srcWh && dstWh && srcWh === dstWh) {
        pushError("destinationWarehouseCode", "SAME_WAREHOUSE_TRANSFER", "Source and destination warehouses cannot match.");
      }
      if (skuCode && !skuId) {
        unmappedSkuRows++;
        pushError("skuCode", "UNKNOWN_SKU", `Unknown SKU "${skuCode}".`);
      }

      const reqQtyRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "requestedQty"));
      const shipQtyRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "shippedQty"));
      const recQtyRes = parseNullableNonNegInt(getMappedValue(row.raw, reverseMap, "receivedQty"));
      const reqAtRes = parseFlexibleIsoDate(getMappedValue(row.raw, reverseMap, "requestedAt"));
      const etaRes = parseFlexibleIsoDate(getMappedValue(row.raw, reverseMap, "expectedArrivalDate"));

      if (!reqQtyRes.ok || reqQtyRes.value === null) {
        pushError("requestedQty", "INVALID_NUMBER", reqQtyRes.ok ? "Missing requestedQty." : reqQtyRes.error);
      }
      if (!shipQtyRes.ok) pushError("shippedQty", "INVALID_NUMBER", shipQtyRes.error);
      if (!recQtyRes.ok) pushError("receivedQty", "INVALID_NUMBER", recQtyRes.error);
      if (!reqAtRes.ok || !reqAtRes.value) {
        pushError("requestedAt", "INVALID_DATE", reqAtRes.ok ? "Missing requestedAt." : reqAtRes.error);
      }
      if (!etaRes.ok) pushError("expectedArrivalDate", "INVALID_DATE", etaRes.error);

      const rowKey = `${transferNumber}:${skuCode}`;
      if (transferNumber && skuCode && seenRowKeys.has(rowKey)) {
        duplicateRows++;
        pushError("transferNumber", "DUPLICATE_ROW_IN_FILE", `Duplicate transfer line "${rowKey}".`);
      } else if (transferNumber && skuCode) {
        seenRowKeys.add(rowKey);
      }

      Object.assign(normalized, {
        transferNumber,
        sourceWarehouseId,
        destinationWarehouseId,
        skuId,
        requestedQty: reqQtyRes.ok ? reqQtyRes.value : 0,
        shippedQty: shipQtyRes.ok ? (shipQtyRes.value ?? 0) : 0,
        receivedQty: recQtyRes.ok ? (recQtyRes.value ?? 0) : 0,
        requestedAt: reqAtRes.ok ? reqAtRes.value : null,
        expectedArrivalDate: etaRes.ok ? etaRes.value : null,
      });
    } else if (datasetType === "PRODUCT_COSTS") {
      const skuCode = getMappedValue(row.raw, reverseMap, "skuCode").toUpperCase();
      const supCode = getMappedValue(row.raw, reverseMap, "supplierCode").toUpperCase();
      const skuId = skuCode ? skuByCode.get(skuCode) ?? null : null;
      const supplierId = supCode ? supplierByCode.get(supCode) ?? null : null;

      if (skuCode && !skuId) {
        unmappedSkuRows++;
        recordUnknownSku(skuCode, row.raw);
        pushError("skuCode", "UNKNOWN_SKU", `Unknown SKU "${skuCode}".`);
      }
      if (supCode && !supplierId) {
        pushError("supplierCode", "UNKNOWN_SUPPLIER", `Unknown supplier "${supCode}".`);
      }

      const costRes = parseNullableNonNegDecimal(getMappedValue(row.raw, reverseMap, "unitCost"));
      const priceRes = parseNullableNonNegDecimal(getMappedValue(row.raw, reverseMap, "sellingPrice"));
      if (!costRes.ok || costRes.value === null) {
        pushError("unitCost", "INVALID_NUMBER", costRes.ok ? "Missing unitCost." : costRes.error);
      }
      if (!priceRes.ok) pushError("sellingPrice", "INVALID_NUMBER", priceRes.error);

      const rowKey = `${skuCode}:${supCode}`;
      if (skuCode && seenRowKeys.has(rowKey)) {
        duplicateRows++;
        pushError("skuCode", "DUPLICATE_ROW_IN_FILE", `Duplicate cost row "${rowKey}".`);
      } else if (skuCode) {
        seenRowKeys.add(rowKey);
      }

      Object.assign(normalized, {
        skuId,
        supplierId,
        unitCost: costRes.ok ? costRes.value : null,
        costBasis: getMappedValue(row.raw, reverseMap, "costBasis").toUpperCase() || null,
        currencyCode: getMappedValue(row.raw, reverseMap, "currencyCode").toUpperCase() || null,
        sellingPrice: priceRes.ok ? priceRes.value : null,
      });
    }

    if (rowWarnings.length > 0) {
      warningRows++;
      issues.push(...rowWarnings);
    }

    if (rowErrors.length > 0) {
      errorRows++;
      issues.push(...rowErrors);
    } else {
      validRecords.push({
        rowNumber: row.rowNumber,
        raw: row.raw,
        normalized,
      });
    }
  }

  // Aggregate INVENTORY_SNAPSHOT batch rows into one record per SKU+warehouse.
  // Multiple rows per pair are legitimate expiry/disposition batches: sum their
  // quantities and value totals, derive qty-weighted per-unit cost/MRP, split
  // sellable->available / unsellable->blocked, and keep the nearest expiry.
  // Exact-duplicate batch lines are counted once.
  let finalValidRecords = validRecords;
  if (datasetType === "INVENTORY_SNAPSHOT") {
    const addNullable = (a: number | null, b: number | null): number | null =>
      a === null && b === null ? null : (a ?? 0) + (b ?? 0);
    const round2 = (v: number): number => Math.round(v * 100) / 100;

    interface SnapshotAgg {
      skuId: string;
      warehouseId: string;
      firstRowNumber: number;
      raw: Record<string, string>;
      onHandQty: number | null;
      reservedQty: number | null;
      damagedQty: number | null;
      blockedQty: number | null;
      availableQty: number | null;
      inTransitQty: number | null;
      totalCostValue: number | null;
      totalMrpValue: number | null;
      directUnitCostSum: number | null;
      directUnitCostQty: number | null;
      directMrpSum: number | null;
      directMrpQty: number | null;
      earliestExpiry: Date | null;
      hasSellable: boolean;
      hasUnsellable: boolean;
      batchCount: number;
      signatures: Set<string>;
    }

    const groups = new Map<string, SnapshotAgg>();
    let collapsedBatches = 0;

    for (const rec of validRecords) {
      const n = rec.normalized;
      const skuId = n.skuId as string | null;
      const warehouseId = n.warehouseId as string | null;
      if (!skuId || !warehouseId) continue;
      const key = `${skuId}:${warehouseId}`;

      const qty = n.onHandQty as number | null;
      const disposition = n.disposition as string | null;
      const valueCost = n.inventoryValueCost as number | null;
      const valueMrp = n.inventoryValueMrp as number | null;
      const unitCost = n.unitCost as number | null;
      const mrp = n.mrp as number | null;
      const expiry = n.expiryDate as Date | null;

      const sig = `${expiry ? expiry.toISOString() : ""}|${disposition ?? ""}|${qty ?? ""}|${valueCost ?? ""}|${valueMrp ?? ""}|${unitCost ?? ""}|${mrp ?? ""}`;

      let g = groups.get(key);
      if (!g) {
        g = {
          skuId,
          warehouseId,
          firstRowNumber: rec.rowNumber,
          raw: rec.raw,
          onHandQty: null,
          reservedQty: null,
          damagedQty: null,
          blockedQty: null,
          availableQty: null,
          inTransitQty: null,
          totalCostValue: null,
          totalMrpValue: null,
          directUnitCostSum: null,
          directUnitCostQty: null,
          directMrpSum: null,
          directMrpQty: null,
          earliestExpiry: null,
          hasSellable: false,
          hasUnsellable: false,
          batchCount: 0,
          signatures: new Set(),
        };
        groups.set(key, g);
      }

      if (g.signatures.has(sig)) {
        collapsedBatches++;
        continue;
      }
      g.signatures.add(sig);
      g.batchCount++;

      g.onHandQty = addNullable(g.onHandQty, qty);
      g.reservedQty = addNullable(g.reservedQty, n.reservedQty as number | null);
      g.damagedQty = addNullable(g.damagedQty, n.damagedQty as number | null);
      g.inTransitQty = addNullable(g.inTransitQty, n.inTransitQty as number | null);

      if (disposition === "UNSELLABLE") {
        g.hasUnsellable = true;
        g.blockedQty = addNullable(g.blockedQty, qty);
      } else if (disposition === "SELLABLE") {
        g.hasSellable = true;
        g.availableQty = addNullable(g.availableQty, qty);
      } else {
        g.availableQty = addNullable(g.availableQty, n.availableQty as number | null);
        g.blockedQty = addNullable(g.blockedQty, n.blockedQty as number | null);
      }

      g.totalCostValue = addNullable(g.totalCostValue, valueCost);
      g.totalMrpValue = addNullable(g.totalMrpValue, valueMrp);

      if (unitCost !== null && qty !== null) {
        g.directUnitCostSum = (g.directUnitCostSum ?? 0) + unitCost * qty;
        g.directUnitCostQty = (g.directUnitCostQty ?? 0) + qty;
      }
      if (mrp !== null && qty !== null) {
        g.directMrpSum = (g.directMrpSum ?? 0) + mrp * qty;
        g.directMrpQty = (g.directMrpQty ?? 0) + qty;
      }

      if (expiry && (!g.earliestExpiry || expiry < g.earliestExpiry)) {
        g.earliestExpiry = expiry;
      }
    }

    finalValidRecords = [...groups.values()].map((g) => {
      const totalQty = g.onHandQty;
      let unitCost: number | null = null;
      if (g.totalCostValue !== null && totalQty && totalQty > 0) {
        unitCost = round2(g.totalCostValue / totalQty);
      } else if (g.directUnitCostQty && g.directUnitCostQty > 0 && g.directUnitCostSum !== null) {
        unitCost = round2(g.directUnitCostSum / g.directUnitCostQty);
      }
      let mrp: number | null = null;
      if (g.totalMrpValue !== null && totalQty && totalQty > 0) {
        mrp = round2(g.totalMrpValue / totalQty);
      } else if (g.directMrpQty && g.directMrpQty > 0 && g.directMrpSum !== null) {
        mrp = round2(g.directMrpSum / g.directMrpQty);
      }

      let disposition: string | null = null;
      if (g.hasSellable && g.hasUnsellable) disposition = "UNKNOWN";
      else if (g.hasSellable) disposition = "SELLABLE";
      else if (g.hasUnsellable) disposition = "UNSELLABLE";

      return {
        rowNumber: g.firstRowNumber,
        raw: g.raw,
        normalized: {
          skuId: g.skuId,
          warehouseId: g.warehouseId,
          onHandQty: g.onHandQty,
          reservedQty: g.reservedQty,
          damagedQty: g.damagedQty,
          blockedQty: g.blockedQty,
          availableQty: g.availableQty,
          inTransitQty: g.inTransitQty,
          unitCost,
          mrp,
          expiryDate: g.earliestExpiry,
          disposition,
        },
      };
    });

    duplicateRows += collapsedBatches;
  }

  return {
    summary: {
      importJobId,
      totalRows: rows.length,
      validRows: finalValidRecords.length,
      errorRows,
      warningRows,
      duplicateRows,
      replacedRows,
      unmappedSkuRows,
      unmappedWarehouseRows,
      missingRequiredMappings,
      duplicateSnapshotWarning,
      sampleIssues: issues.slice(0, 50),
      canConfirm: missingRequiredMappings.length === 0 && rows.length > 0,
    },
    replacedRowKeys: Array.from(replacedRowKeys),
    validRecords: finalValidRecords,
    issues,
    logicalSnapshotKey,
    unknownSkus: Array.from(unknownSkuMap.values()),
    unknownWarehouses: Array.from(unknownWarehouseMap.values()),
  };
}

const AUTO_PROVISION_TOTAL_PATTERNS = /^(grand\s*total|total|sub\s*total|subtotal)$/i;

async function autoProvisionMasters(params: {
  prisma: PrismaClient;
  organizationId: string;
  sourceSystemId: string;
  rows: ParsedTabularRow[];
  columnMap: Record<string, string>;
  sourceFileName: string;
}) {
  const { prisma, organizationId, sourceSystemId, rows, columnMap, sourceFileName } =
    params;

  const reverseMap = new Map<string, string>();
  for (const [src, tgt] of Object.entries(columnMap)) {
    if (tgt) reverseMap.set(tgt, src);
  }

  const getVal = (raw: Record<string, string>, target: string) => {
    const src = reverseMap.get(target);
    return src ? (raw[src] ?? "").trim() : "";
  };

  const getRawCol = (raw: Record<string, string>, ...names: string[]): string | null => {
    for (const name of names) {
      for (const [col, val] of Object.entries(raw)) {
        if (col.trim().toLowerCase() === name.toLowerCase() && val.trim()) {
          return val.trim();
        }
      }
    }
    return null;
  };

  const warehouseInfoMap = new Map<
    string,
    { name: string | null; city: string | null; state: string | null }
  >();
  const skuInfoMap = new Map<
    string,
    { name: string | null; category: string | null }
  >();

  for (const row of rows) {
    const whCode = getVal(row.raw, "warehouseCode").toUpperCase();
    if (whCode && !AUTO_PROVISION_TOTAL_PATTERNS.test(whCode) && !warehouseInfoMap.has(whCode)) {
      warehouseInfoMap.set(whCode, {
        name:
          getRawCol(row.raw, "warehouse name", "fc name", "facility name", "location name") ??
          whCode,
        city: getRawCol(row.raw, "city"),
        state: getRawCol(row.raw, "zone", "state", "region"),
      });
    }

    const skuCode = getVal(row.raw, "skuCode").toUpperCase();
    if (skuCode && !AUTO_PROVISION_TOTAL_PATTERNS.test(skuCode) && !skuInfoMap.has(skuCode)) {
      skuInfoMap.set(skuCode, {
        name:
          getRawCol(
            row.raw,
            "product short name",
            "sku name",
            "product name",
            "item name",
            "title",
            "description",
          ) ?? skuCode,
        category: getRawCol(row.raw, "category name", "category"),
      });
    }
  }

  if (warehouseInfoMap.size === 0 && skuInfoMap.size === 0) return;

  // A code someone has confirmed as another name for an existing SKU or
  // warehouse is already known. Creating a master for it would leave a
  // duplicate, and stock could be recorded against the duplicate.
  const confirmedForThisSource = {
    organizationId,
    status: "CONFIRMED" as const,
    OR: [{ sourceSystemId: null }, { sourceSystemId }],
  };
  const [existingWarehouses, existingSkus, warehouseAliases, skuAliases] =
    await Promise.all([
      prisma.warehouse.findMany({
        where: { organizationId },
        select: { code: true },
      }),
      prisma.sKU.findMany({
        where: { organizationId },
        select: { skuCode: true },
      }),
      prisma.warehouseAlias.findMany({
        where: { ...confirmedForThisSource, warehouseId: { not: null } },
        select: { externalCode: true },
      }),
      prisma.sKUAlias.findMany({
        where: { ...confirmedForThisSource, skuId: { not: null } },
        select: { aliasCode: true },
      }),
    ]);

  const existingWhCodes = new Set([
    ...existingWarehouses.map((w) => w.code.toUpperCase()),
    ...warehouseAliases.map((a) => a.externalCode.toUpperCase()),
  ]);
  const existingSkuCodes = new Set([
    ...existingSkus.map((s) => s.skuCode.toUpperCase()),
    ...skuAliases.map((a) => a.aliasCode.toUpperCase()),
  ]);

  const newWarehouses = [...warehouseInfoMap.entries()].filter(
    ([code]) => !existingWhCodes.has(code),
  );
  const newSkus = [...skuInfoMap.entries()].filter(
    ([code]) => !existingSkuCodes.has(code),
  );

  if (newWarehouses.length === 0 && newSkus.length === 0) return;

  await prisma.$transaction(
    async (tx) => {
      if (newWarehouses.length > 0) {
        const warehouseRows = newWarehouses.map(([code, info]) => ({
          organizationId,
          code,
          name: info.name ?? code,
          city: info.city,
          state: info.state,
          sourceRef: `auto:${sourceFileName}`,
        }));
        await createInChunks(warehouseRows, (chunk) =>
          tx.warehouse.createMany({ data: chunk, skipDuplicates: true }),
        );
      }

      if (newSkus.length > 0) {
        const skuRows = newSkus.map(([code, info]) => ({
          organizationId,
          skuCode: code,
          name: info.name ?? code,
          sourceRef: `auto:${sourceFileName}`,
        }));
        await createInChunks(skuRows, (chunk) =>
          tx.sKU.createMany({ data: chunk, skipDuplicates: true }),
        );
      }
    },
    {
      timeout: importTransactionTimeoutMs(newWarehouses.length + newSkus.length),
      maxWait: 30_000,
    },
  );
}

export async function executeImportJob(params: {
  prisma: PrismaClient;
  organizationId: string;
  importJobId: string;
  /**
   * Run a finished import again to pick up rows that were rejected, usually
   * because a SKU or warehouse code has been confirmed since. Only those rows
   * are written: rows that already loaded may have been updated by a newer file.
   */
  retryRejectedRows?: boolean;
}) {
  const { prisma, organizationId, importJobId, retryRejectedRows = false } = params;

  const job = await prisma.importJob.findFirst({
    where: { id: importJobId, organizationId },
    include: {
      filePayload: true,
      sourceSystem: true,
    },
  });

  if (!job || !job.filePayload) {
    throw new Error(`Import job "${importJobId}" or its uploaded payload was not found.`);
  }

  const retryingRejected = retryRejectedRows && job.status === "COMPLETED_WITH_ERRORS";

  // Idempotency guard: never re-run a finished or concurrently-claimed job after retry
  if (
    job.status === "COMPLETED" ||
    (job.status === "COMPLETED_WITH_ERRORS" && !retryingRejected)
  ) {
    return job;
  }

  const claim = await prisma.importJob.updateMany({
    where: {
      id: job.id,
      organizationId,
      status: retryingRejected
        ? "COMPLETED_WITH_ERRORS"
        : { in: ["QUEUED", "PENDING_CONFIRMATION", "FAILED"] },
    },
    data: { status: "PROCESSING", startedAt: new Date(), errorMessage: null },
  });
  if (claim.count === 0) {
    return prisma.importJob.findUniqueOrThrow({
      where: { organizationId_id: { organizationId, id: job.id } },
    });
  }

  try {
    const parsed = await parseTabularBuffer(
      Buffer.from(job.filePayload.contentBytes),
      job.fileName,
      job.sheetName ?? undefined,
      job.datasetType,
    );

    const sourceCode =
      job.sourceSystem?.code ??
      (job.sourceSystemName?.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_") ||
        "FILE_UPLOAD");
    const sourceType: SourceSystemType =
      job.sourceSystem?.type ?? "FILE_UPLOAD";
    const snapshotAt = job.snapshotAt ?? job.createdAt;
    const columnMap = (job.columnMapJson ?? {}) as Record<string, string>;

    const sourceSystem = await prisma.sourceSystem.upsert({
      where: {
        organizationId_code: { organizationId, code: sourceCode },
      },
      update: {},
      create: {
        organizationId,
        code: sourceCode,
        name: job.sourceSystemName ?? "Uploaded File Source",
        type: sourceType,
        isActive: true,
      },
    });

    // Auto-provision missing warehouses and SKUs for snapshot and sales imports
    if (job.datasetType === "INVENTORY_SNAPSHOT" || job.datasetType === "SALES_HISTORY") {
      await autoProvisionMasters({
        prisma,
        organizationId,
        sourceSystemId: sourceSystem.id,
        rows: parsed.rows,
        columnMap,
        sourceFileName: job.fileName,
      });
    }

    const validation = await validateImportDataset({
      prisma,
      organizationId,
      importJobId: job.id,
      datasetType: job.datasetType,
      rows: parsed.rows,
      columnMap,
      snapshotAt,
      sourceSystemCode: sourceCode,
      sourceSystemId: sourceSystem.id,
      fileHash: job.fileHash,
    });

    // Snapshots are left whole here: they only ever add positions that are missing.
    if (retryingRejected && job.datasetType !== "INVENTORY_SNAPSHOT") {
      const rejected = await prisma.dataQualityIssue.findMany({
        where: { organizationId, importJobId: job.id, severity: "ERROR" },
        select: { rowNumber: true },
      });
      const rejectedRows = new Set(rejected.map((r) => r.rowNumber));
      const loadedByAnotherFile = new Set(validation.replacedRowKeys);
      validation.validRecords = validation.validRecords.filter(
        (rec) =>
          rejectedRows.has(rec.rowNumber) &&
          !loadedByAnotherFile.has(String(rec.normalized.logicalRowKey)),
      );
      validation.replacedRowKeys = [];
      // Nothing is replaced on a retry, so the file's own rows must not say so.
      validation.issues = validation.issues.filter(
        (issue) => issue.errorCode !== "SALES_ROW_REPLACED",
      );
      validation.summary.warningRows = new Set(
        validation.issues.filter((i) => i.severity === "WARNING").map((i) => i.rowNumber),
      ).size;
    }

    const resultSummary = await prisma.$transaction(async (tx) => {
      // Preserve raw uploaded rows immutably for auditability & repeatable reprocessing.
      if (parsed.rows.length > 0) {
        const revCol = new Map<string, string>();
        for (const [srcHeader, target] of Object.entries(columnMap)) {
          if (target) revCol.set(target, srcHeader);
        }
        const rawGet = (raw: Record<string, string>, target: string): string | null => {
          const col = revCol.get(target);
          if (!col) return null;
          const v = (raw[col] ?? "").trim();
          return v || null;
        };

        const rawRecordRows = parsed.rows.map((r) => ({
            organizationId,
            importJobId: job.id,
            sourceSystemId: sourceSystem.id,
            datasetType: job.datasetType,
            rowNumber: r.rowNumber,
            externalSkuCode: rawGet(r.raw, "skuCode")?.toUpperCase() ?? null,
            externalSkuName:
              rawGet(r.raw, "name") ??
              ((r.raw["SKU Name"] ?? r.raw["Product Name"] ?? r.raw["Item Name"] ?? "").trim() || null),
            externalWarehouseCode:
              rawGet(r.raw, "warehouseCode")?.toUpperCase() ??
              rawGet(r.raw, "destinationWarehouseCode")?.toUpperCase() ??
              rawGet(r.raw, "sourceWarehouseCode")?.toUpperCase() ??
              null,
            externalWarehouseName:
              ((r.raw["Warehouse Name"] ?? r.raw["warehouse_name"] ?? r.raw["Location Name"] ?? r.raw["Facility Name"] ?? "").trim() || null),
            rawTimestampText:
              rawGet(r.raw, "snapshotAt") ??
              rawGet(r.raw, "salesDate") ??
              rawGet(r.raw, "orderDate") ??
              rawGet(r.raw, "receivedAt"),
            rawPayloadJson: r.raw as object,
            rowChecksum: createHash("sha256")
              .update(JSON.stringify(r.raw))
              .digest("hex"),
        }));

        await createInChunks(rawRecordRows, (chunk) =>
          tx.rawImportRecord.createMany({ data: chunk, skipDuplicates: true }),
        );
      }

      // Record newly discovered unmapped SKUs & Warehouses without auto-merging similar names.
      if (validation.unknownSkus.length > 0) {
        const catalogSkus = await tx.sKU.findMany({
          where: { organizationId, isActive: true },
          select: { id: true, skuCode: true, name: true },
        });
        const skuAliasRows = validation.unknownSkus.map((u) => {
          let bestSkuId: string | null = null;
          let bestScore = 0;
          if (u.externalName) {
            for (const s of catalogSkus) {
              const score = computeNameSimilarityScore(u.externalName, s.name);
              if (score >= 0.75 && score > bestScore) {
                bestScore = score;
                bestSkuId = s.id;
              }
            }
          }
          const isCandidate = bestSkuId !== null;
          return {
            organizationId,
            skuId: isCandidate ? bestSkuId : null,
            sourceSystemId: sourceSystem.id,
            sourceScopeKey: sourceSystem.id,
            aliasCode: u.externalCode,
            externalName: u.externalName,
            status: (isCandidate ? "PENDING_CONFIRMATION" : "UNMAPPED") as
              | "PENDING_CONFIRMATION"
              | "UNMAPPED",
            mappingMethod: (isCandidate ? "NAME_CANDIDATE" : "IMPORT_DISCOVERED") as
              | "NAME_CANDIDATE"
              | "IMPORT_DISCOVERED",
            confidence: isCandidate
              ? classifyAliasConfidence("NAME_CANDIDATE", bestScore)
              : ("UNCERTAIN" as const),
            confidenceScore: isCandidate ? bestScore : null,
            notes: isCandidate
              ? "Auto-suggested from external name similarity; awaiting explicit user confirmation."
              : `Discovered in ${job.fileName}; awaiting SKU mapping.`,
          };
        });
        await tx.sKUAlias.createMany({
          data: skuAliasRows,
          skipDuplicates: true,
        });
      }

      if (validation.unknownWarehouses.length > 0) {
        const catalogWh = await tx.warehouse.findMany({
          where: { organizationId, isActive: true },
          select: { id: true, code: true, name: true },
        });
        const whAliasRows = validation.unknownWarehouses.map((u) => {
          let bestWhId: string | null = null;
          let bestScore = 0;
          const probe = u.externalName ?? u.externalCode;
          for (const w of catalogWh) {
            const score = computeNameSimilarityScore(probe, w.name);
            if (score >= 0.75 && score > bestScore) {
              bestScore = score;
              bestWhId = w.id;
            }
          }
          const isCandidate = bestWhId !== null;
          return {
            organizationId,
            warehouseId: isCandidate ? bestWhId : null,
            sourceSystemId: sourceSystem.id,
            sourceScopeKey: sourceSystem.id,
            externalCode: u.externalCode,
            externalName: u.externalName,
            status: (isCandidate ? "PENDING_CONFIRMATION" : "UNMAPPED") as
              | "PENDING_CONFIRMATION"
              | "UNMAPPED",
            mappingMethod: (isCandidate ? "NAME_CANDIDATE" : "IMPORT_DISCOVERED") as
              | "NAME_CANDIDATE"
              | "IMPORT_DISCOVERED",
            confidence: isCandidate
              ? classifyAliasConfidence("NAME_CANDIDATE", bestScore)
              : ("UNCERTAIN" as const),
            confidenceScore: isCandidate ? bestScore : null,
            notes: isCandidate
              ? "Candidate warehouse match; awaiting explicit user confirmation."
              : `Discovered in ${job.fileName}; awaiting warehouse mapping.`,
          };
        });
        await tx.warehouseAlias.createMany({
          data: whAliasRows,
          skipDuplicates: true,
        });
      }

      await tx.dataQualityIssue.deleteMany({
        where: { organizationId, importJobId: job.id },
      });

      if (retryingRejected) {
        await tx.dataQualityIssue.deleteMany({
          where: { organizationId, importJobId: job.id },
        });
      }

      if (validation.issues.length > 0) {
        const issueRows = validation.issues.map((issue) => ({
          organizationId,
          importJobId: job.id,
          rowNumber: issue.rowNumber,
          field: issue.field,
          severity: issue.severity,
          errorCode: issue.errorCode,
          message: issue.message,
          rawPayloadJson: (issue.rawPayloadJson ?? undefined) as object | undefined,
        }));
        await createInChunks(issueRows, (chunk) =>
          tx.dataQualityIssue.createMany({ data: chunk }),
        );
      }

      let duplicateRows = validation.summary.duplicateRows;
      let createdSnapshotsCount = 0;

      if (job.datasetType === "SKUS") {
        for (const rec of validation.validRecords) {
          const n = rec.normalized;
          let productId: string | null = null;
          if (typeof n.productCode === "string" && n.productCode) {
            let catId: string | null = null;
            if (typeof n.categoryCode === "string" && n.categoryCode) {
              const cat = await tx.productCategory.upsert({
                where: {
                  organizationId_code: { organizationId, code: n.categoryCode },
                },
                update: {},
                create: { organizationId, code: n.categoryCode, name: n.categoryCode },
              });
              catId = cat.id;
            }
            const prod = await tx.product.upsert({
              where: {
                organizationId_productCode: { organizationId, productCode: n.productCode },
              },
              update: {},
              create: {
                organizationId,
                productCode: n.productCode,
                name: String(n.name),
                categoryId: catId,
                sourceRef: job.fileName,
              },
            });
            productId = prod.id;
          }

          await tx.sKU.upsert({
            where: {
              organizationId_skuCode: { organizationId, skuCode: String(n.skuCode) },
            },
            update: {
              name: String(n.name),
              productId,
              variant: (n.variant as string | null) ?? undefined,
              uom: String(n.uom ?? "UNIT"),
              barcode: (n.barcode as string | null) ?? undefined,
              costBasis: (n.costBasis as string | null) ?? undefined,
              unitCost: n.unitCost !== null ? (n.unitCost as number) : undefined,
              sellingPrice: n.sellingPrice !== null ? (n.sellingPrice as number) : undefined,
              currencyCode: String(n.currencyCode ?? "INR"),
              sourceRef: job.fileName,
            },
            create: {
              organizationId,
              productId,
              skuCode: String(n.skuCode),
              name: String(n.name),
              variant: n.variant as string | null,
              uom: String(n.uom ?? "UNIT"),
              barcode: n.barcode as string | null,
              costBasis: n.costBasis as string | null,
              unitCost: n.unitCost as number | null,
              sellingPrice: n.sellingPrice as number | null,
              currencyCode: String(n.currencyCode ?? "INR"),
              sourceRef: job.fileName,
            },
          });
        }
      } else if (job.datasetType === "WAREHOUSES") {
        for (const rec of validation.validRecords) {
          const n = rec.normalized;
          await tx.warehouse.upsert({
            where: {
              organizationId_code: { organizationId, code: String(n.code) },
            },
            update: {
              name: String(n.name),
              city: n.city as string | null,
              state: n.state as string | null,
              address: n.address as string | null,
              timezone: n.timezone as string | null,
              notes: n.notes as string | null,
              sourceRef: job.fileName,
            },
            create: {
              organizationId,
              code: String(n.code),
              name: String(n.name),
              city: n.city as string | null,
              state: n.state as string | null,
              address: n.address as string | null,
              timezone: n.timezone as string | null,
              notes: n.notes as string | null,
              sourceRef: job.fileName,
            },
          });
        }
      } else if (job.datasetType === "SUPPLIERS") {
        for (const rec of validation.validRecords) {
          const n = rec.normalized;
          const supplier = await tx.supplier.upsert({
            where: {
              organizationId_code: { organizationId, code: String(n.code) },
            },
            update: {
              name: String(n.name),
              contactPerson: n.contactPerson as string | null,
              contactEmail: n.contactEmail as string | null,
              phone: n.phone as string | null,
              paymentTerms: n.paymentTerms as string | null,
              currencyCode: String(n.currencyCode ?? "INR"),
              defaultLeadTimeDays: n.defaultLeadTimeDays as number | null,
              defaultMoqUnits: n.defaultMoqUnits as number | null,
              sourceRef: job.fileName,
            },
            create: {
              organizationId,
              code: String(n.code),
              name: String(n.name),
              contactPerson: n.contactPerson as string | null,
              contactEmail: n.contactEmail as string | null,
              phone: n.phone as string | null,
              paymentTerms: n.paymentTerms as string | null,
              currencyCode: String(n.currencyCode ?? "INR"),
              defaultLeadTimeDays: n.defaultLeadTimeDays as number | null,
              defaultMoqUnits: n.defaultMoqUnits as number | null,
              sourceRef: job.fileName,
            },
          });

          if (typeof n.skuId === "string" && n.skuId) {
            await tx.supplierSKU.upsert({
              where: {
                organizationId_supplierId_skuId: {
                  organizationId,
                  supplierId: supplier.id,
                  skuId: n.skuId,
                },
              },
              update: {
                supplierSkuRef: n.supplierSkuRef as string | null,
                unitCost: n.unitCost !== null ? (n.unitCost as number) : undefined,
                moqUnits: n.defaultMoqUnits as number | null,
                orderMultiple: n.orderMultiple as number | null,
                leadTimeDays: n.defaultLeadTimeDays as number | null,
                isActive: true,
              },
              create: {
                organizationId,
                supplierId: supplier.id,
                skuId: n.skuId,
                supplierSkuRef: n.supplierSkuRef as string | null,
                unitCost: n.unitCost as number | null,
                currencyCode: String(n.currencyCode ?? "INR"),
                moqUnits: n.defaultMoqUnits as number | null,
                orderMultiple: n.orderMultiple as number | null,
                leadTimeDays: n.defaultLeadTimeDays as number | null,
                isActive: true,
              },
            });
          }
        }
      } else if (job.datasetType === "INVENTORY_SNAPSHOT") {
        if (validation.validRecords.length > 0 && validation.logicalSnapshotKey) {
          const alreadyExists = await tx.inventorySnapshot.findUnique({
            where: {
              organizationId_logicalSnapshotKey: {
                organizationId,
                logicalSnapshotKey: validation.logicalSnapshotKey,
              },
            },
            include: {
              items: {
                select: { skuId: true, warehouseId: true },
              },
            },
          });

          if (alreadyExists) {
            const existingPairs = new Set(
              alreadyExists.items.map((it) => `${it.skuId}:${it.warehouseId}`),
            );
            const missingRecords = validation.validRecords.filter(
              (rec) =>
                !existingPairs.has(
                  `${String(rec.normalized.skuId)}:${String(rec.normalized.warehouseId)}`,
                ),
            );
            duplicateRows += validation.validRecords.length - missingRecords.length;

            if (missingRecords.length > 0) {
              const itemRows = missingRecords.map((rec) => ({
                  organizationId,
                  snapshotId: alreadyExists.id,
                  skuId: String(rec.normalized.skuId),
                  warehouseId: String(rec.normalized.warehouseId),
                  onHandQty: rec.normalized.onHandQty as number | null,
                  reservedQty: rec.normalized.reservedQty as number | null,
                  damagedQty: rec.normalized.damagedQty as number | null,
                  blockedQty: rec.normalized.blockedQty as number | null,
                  availableQty: rec.normalized.availableQty as number | null,
                  inTransitQty: rec.normalized.inTransitQty as number | null,
                  unitCost: rec.normalized.unitCost as number | null,
                  mrp: rec.normalized.mrp as number | null,
                  expiryDate: rec.normalized.expiryDate as Date | null,
                  disposition:
                    (rec.normalized.disposition as
                      | "SELLABLE"
                      | "UNSELLABLE"
                      | "UNKNOWN"
                      | null) ?? null,
                  sourceRef: `${sourceCode}:row:${String(rec.rowNumber)}`,
              }));
              await createInChunks(itemRows, (chunk) =>
                tx.inventorySnapshotItem.createMany({
                  data: chunk,
                  skipDuplicates: true,
                }),
              );
            }
          } else {
            const snapshot = await tx.inventorySnapshot.create({
              data: {
                organizationId,
                sourceSystemId: sourceSystem.id,
                importJobId: job.id,
                snapshotAt,
                logicalSnapshotKey: validation.logicalSnapshotKey,
                externalRef: job.fileName,
              },
            });
            createdSnapshotsCount = 1;

            const newItemRows = validation.validRecords.map((rec) => ({
                organizationId,
                snapshotId: snapshot.id,
                skuId: String(rec.normalized.skuId),
                warehouseId: String(rec.normalized.warehouseId),
                onHandQty: rec.normalized.onHandQty as number | null,
                reservedQty: rec.normalized.reservedQty as number | null,
                damagedQty: rec.normalized.damagedQty as number | null,
                blockedQty: rec.normalized.blockedQty as number | null,
                availableQty: rec.normalized.availableQty as number | null,
                inTransitQty: rec.normalized.inTransitQty as number | null,
                unitCost: rec.normalized.unitCost as number | null,
                mrp: rec.normalized.mrp as number | null,
                expiryDate: rec.normalized.expiryDate as Date | null,
                disposition:
                  (rec.normalized.disposition as
                    | "SELLABLE"
                    | "UNSELLABLE"
                    | "UNKNOWN"
                    | null) ?? null,
                sourceRef: `${sourceCode}:row:${String(rec.rowNumber)}`,
            }));
            await createInChunks(newItemRows, (chunk) =>
              tx.inventorySnapshotItem.createMany({ data: chunk }),
            );
          }
        }
      } else if (job.datasetType === "SALES_HISTORY") {
        // The newest file wins: drop the rows an earlier import left behind
        // for these exact order lines, so the corrected figures take effect
        // and nothing is counted twice.
        if (validation.replacedRowKeys.length > 0) {
          for (let i = 0; i < validation.replacedRowKeys.length; i += WRITE_CHUNK_SIZE) {
            await tx.salesDaily.deleteMany({
              where: {
                organizationId,
                logicalRowKey: {
                  in: validation.replacedRowKeys.slice(i, i + WRITE_CHUNK_SIZE),
                },
              },
            });
          }
        }

        if (validation.validRecords.length > 0) {
          const salesRows = validation.validRecords.map((rec) => ({
            organizationId,
            skuId: String(rec.normalized.skuId),
            warehouseId: (rec.normalized.warehouseId as string | null) ?? null,
            sourceSystemId: sourceSystem.id,
            importJobId: job.id,
            channel: String(rec.normalized.channel),
            salesDate: rec.normalized.salesDate as Date,
            unitsSold: Number(rec.normalized.unitsSold),
            netRevenue: rec.normalized.netRevenue as number | null,
            logicalRowKey: String(rec.normalized.logicalRowKey),
            sourceRef: `${sourceCode}:row:${String(rec.rowNumber)}`,
          }));
          const written = await createInChunks(salesRows, (chunk) =>
            tx.salesDaily.createMany({ data: chunk, skipDuplicates: true }),
          );
          duplicateRows += validation.validRecords.length - written;
        }
      } else if (job.datasetType === "PURCHASE_ORDERS") {
        for (const rec of validation.validRecords) {
          const n = rec.normalized;
          const po = await tx.purchaseOrder.upsert({
            where: {
              organizationId_poNumber: { organizationId, poNumber: String(n.poNumber) },
            },
            // A retry adds its missing lines and leaves the order as it is now.
            update: retryingRejected
              ? {}
              : {
                  status: n.status as PoStatus,
                  expectedDeliveryDate: n.expectedDeliveryDate as Date | null,
                  confirmedAt: n.status === "CONFIRMED" ? new Date() : undefined,
                  sourceSystemId: sourceSystem.id,
                  importJobId: job.id,
                },
            create: {
              organizationId,
              poNumber: String(n.poNumber),
              supplierId: String(n.supplierId),
              destinationWarehouseId: String(n.destinationWarehouseId),
              sourceSystemId: sourceSystem.id,
              importJobId: job.id,
              status: n.status as PoStatus,
              orderDate: n.orderDate as Date,
              expectedDeliveryDate: n.expectedDeliveryDate as Date | null,
              confirmedAt: n.status === "CONFIRMED" ? new Date() : null,
              externalRef: job.fileName,
            },
          });

          await tx.purchaseOrderItem.upsert({
            where: {
              organizationId_purchaseOrderId_skuId: {
                organizationId,
                purchaseOrderId: po.id,
                skuId: String(n.skuId),
              },
            },
            update: retryingRejected
              ? {}
              : {
                  orderedQty: Number(n.orderedQty),
                  receivedQty: Number(n.receivedQty ?? 0),
                  cancelledQty: Number(n.cancelledQty ?? 0),
                  unitCost: n.unitCost !== null ? (n.unitCost as number) : undefined,
                },
            create: {
              organizationId,
              purchaseOrderId: po.id,
              skuId: String(n.skuId),
              orderedQty: Number(n.orderedQty),
              receivedQty: Number(n.receivedQty ?? 0),
              cancelledQty: Number(n.cancelledQty ?? 0),
              unitCost: n.unitCost as number | null,
            },
          });
        }
      } else if (job.datasetType === "GOODS_RECEIPTS") {
        for (const rec of validation.validRecords) {
          const n = rec.normalized;
          const existingGrn = await tx.purchaseOrderReceipt.findUnique({
            where: {
              organizationId_receiptNumber_purchaseOrderItemId: {
                organizationId,
                receiptNumber: String(n.receiptNumber),
                purchaseOrderItemId: String(n.purchaseOrderItemId),
              },
            },
          });

          if (existingGrn) {
            duplicateRows++;
          } else {
            await tx.purchaseOrderReceipt.create({
              data: {
                organizationId,
                purchaseOrderId: String(n.purchaseOrderId),
                purchaseOrderItemId: String(n.purchaseOrderItemId),
                warehouseId: String(n.warehouseId),
                receiptNumber: String(n.receiptNumber),
                acceptedQty: Number(n.acceptedQty),
                damagedQty: Number(n.damagedQty ?? 0),
                receivedAt: n.receivedAt as Date,
                sourceRef: job.fileName,
              },
            });

            const updatedLine = await tx.purchaseOrderItem.update({
              where: {
                organizationId_id: {
                  organizationId,
                  id: String(n.purchaseOrderItemId),
                },
              },
              data: {
                receivedQty: { increment: Number(n.acceptedQty) },
              },
            });

            const poLines = await tx.purchaseOrderItem.findMany({
              where: {
                organizationId,
                purchaseOrderId: String(n.purchaseOrderId),
              },
            });
            const allReceived = poLines.every(
              (line) => line.receivedQty + line.cancelledQty >= line.orderedQty,
            );
            await tx.purchaseOrder.update({
              where: {
                organizationId_id: {
                  organizationId,
                  id: String(n.purchaseOrderId),
                },
              },
              data: {
                status: allReceived ? "FULLY_RECEIVED" : "PARTIALLY_RECEIVED",
              },
            });
            void updatedLine;
          }
        }
      } else if (job.datasetType === "STOCK_TRANSFERS") {
        for (const rec of validation.validRecords) {
          const n = rec.normalized;
          const transfer = await tx.stockTransfer.upsert({
            where: {
              organizationId_transferNumber: {
                organizationId,
                transferNumber: String(n.transferNumber),
              },
            },
            update: retryingRejected
              ? {}
              : { expectedArrivalDate: n.expectedArrivalDate as Date | null },
            create: {
              organizationId,
              transferNumber: String(n.transferNumber),
              sourceWarehouseId: String(n.sourceWarehouseId),
              destinationWarehouseId: String(n.destinationWarehouseId),
              status: "IN_TRANSIT",
              isAdvisoryOnly: false,
              requestedAt: n.requestedAt as Date,
              expectedArrivalDate: n.expectedArrivalDate as Date | null,
            },
          });

          await tx.stockTransferItem.upsert({
            where: {
              organizationId_stockTransferId_skuId: {
                organizationId,
                stockTransferId: transfer.id,
                skuId: String(n.skuId),
              },
            },
            update: retryingRejected
              ? {}
              : {
                  requestedQty: Number(n.requestedQty),
                  shippedQty: Number(n.shippedQty ?? 0),
                  receivedQty: Number(n.receivedQty ?? 0),
                },
            create: {
              organizationId,
              stockTransferId: transfer.id,
              skuId: String(n.skuId),
              requestedQty: Number(n.requestedQty),
              shippedQty: Number(n.shippedQty ?? 0),
              receivedQty: Number(n.receivedQty ?? 0),
            },
          });
        }
      } else if (job.datasetType === "PRODUCT_COSTS") {
        for (const rec of validation.validRecords) {
          const n = rec.normalized;
          await tx.sKU.update({
            where: {
              organizationId_id: { organizationId, id: String(n.skuId) },
            },
            data: {
              unitCost: n.unitCost as number,
              costBasis: (n.costBasis as string | null) ?? undefined,
              currencyCode: (n.currencyCode as string | null) ?? undefined,
              sellingPrice: n.sellingPrice !== null ? (n.sellingPrice as number) : undefined,
            },
          });

          if (typeof n.supplierId === "string" && n.supplierId) {
            await tx.supplierSKU.upsert({
              where: {
                organizationId_supplierId_skuId: {
                  organizationId,
                  supplierId: n.supplierId,
                  skuId: String(n.skuId),
                },
              },
              update: { unitCost: n.unitCost as number },
              create: {
                organizationId,
                supplierId: n.supplierId,
                skuId: String(n.skuId),
                unitCost: n.unitCost as number,
                currencyCode: String(n.currencyCode ?? "INR"),
              },
            });
          }
        }
      }

      const finalStatus =
        validation.summary.errorRows > 0 ? "COMPLETED_WITH_ERRORS" : "COMPLETED";

      const updatedJob = await tx.importJob.update({
        where: { organizationId_id: { organizationId, id: job.id } },
        data: {
          sourceSystemId: sourceSystem.id,
          logicalKey: validation.logicalSnapshotKey ?? `${job.datasetType}:${job.fileHash}`,
          status: finalStatus,
          totalRows: validation.summary.totalRows,
          validRows: validation.summary.validRows,
          errorRows: validation.summary.errorRows,
          warningRows: validation.summary.warningRows,
          duplicateRows,
          unmappedSkuRows: validation.summary.unmappedSkuRows,
          unmappedWarehouseRows: validation.summary.unmappedWarehouseRows,
          createdSnapshotsCount,
          completedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorUserId: job.uploadedByUserId,
          action: "IMPORT_JOB_FINISHED",
          entityType: "ImportJob",
          entityId: job.id,
          metadataJson: {
            datasetType: job.datasetType,
            status: finalStatus,
            totalRows: validation.summary.totalRows,
            validRows: validation.summary.validRows,
            errorRows: validation.summary.errorRows,
            duplicateRows,
            createdSnapshotsCount,
          },
        },
      });

      return updatedJob;
    },
    {
      // A large file needs more than the 5s default, which previously failed
      // the job after all of its work had already been done.
      timeout: importTransactionTimeoutMs(parsed.rows.length),
      maxWait: 30_000,
    });

    return resultSummary;
  } catch (error) {
    await prisma.importJob.update({
      where: { organizationId_id: { organizationId, id: job.id } },
      data: {
        // A failed retry changes nothing, so the rows loaded earlier still stand.
        status: retryingRejected ? "COMPLETED_WITH_ERRORS" : "FAILED",
        errorMessage:
          error instanceof Error ? error.message : "Import processing failed.",
        completedAt: retryingRejected ? job.completedAt : new Date(),
      },
    });
    throw error;
  }
}
