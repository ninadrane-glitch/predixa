import {
  groupSkusIntoProducts,
  groupWarehouses,
  type ProductGroup,
  type SkuLike,
  type WarehouseChannel,
} from "@aii/shared";
import type { PrismaClient } from "../generated/prisma/client.js";

/**
 * Stock buckets are reported strictly separately and are never summed together.
 * `available` is what can be sold now; `inTransit` has not been received anywhere yet.
 */
export const STOCK_MATRIX_BUCKETS = [
  "available",
  "onHand",
  "reserved",
  "damaged",
  "blocked",
  "inTransit",
] as const;

export type StockMatrixBucket = (typeof STOCK_MATRIX_BUCKETS)[number];

/**
 * How the warehouse columns are laid out.
 *  - `GROUPED`: one column per location, with every Amazon FC collapsed into a
 *    single "AMZ" column. This is the readable view.
 *  - `WAREHOUSE`: one column per warehouse, exactly as imported.
 */
export type StockMatrixGrouping = "GROUPED" | "WAREHOUSE";

export interface StockMatrixColumnMember {
  warehouseId: string;
  code: string;
  name: string;
  /** What tells this warehouse apart inside its column: "MSK", "MSK B2B". */
  memberLabel: string;
  total: number | null;
  conflictedCount: number;
}

export interface StockMatrixColumn {
  /** Stable key for the column; cells refer to it. */
  key: string;
  /** What the header shows: "Gurgaon", "AMZ", or a lone warehouse's name. */
  label: string;
  channel: WarehouseChannel;
  /** The warehouses rolled into this column. Always at least one. */
  members: StockMatrixColumnMember[];
  /** Column total across every product. `null` when no cell in the column carries data. */
  total: number | null;
  /** Positions in this column that could not be reconciled to a single source. */
  conflictedCount: number;
  /** Why these warehouses were put together, so the grouping can be judged. */
  groupingBasis: string;
}

export interface StockMatrixCellMember {
  warehouseId: string;
  quantity: number | null;
}

export interface StockMatrixCell {
  columnKey: string;
  /** `null` means no data for this product/column. It never means zero. */
  quantity: number | null;
  /** True when at least one underlying position is in unresolved source conflict. */
  hasConflict: boolean;
  conflictedSkuCount: number;
  /** Per-warehouse split, present only when the column rolls up more than one. */
  members: StockMatrixCellMember[];
}

export interface StockMatrixRow {
  productKey: string;
  productName: string;
  skuCodes: string[];
  cells: StockMatrixCell[];
  /** Row total across every column. `null` when the row has no data at all. */
  total: number | null;
  conflictedCount: number;
}

export interface StockMatrixResult {
  bucket: StockMatrixBucket;
  grouping: StockMatrixGrouping;
  asOf: string;
  columns: StockMatrixColumn[];
  rows: StockMatrixRow[];
  grandTotal: number | null;
  /** Organization-wide count of positions excluded because their source is contested. */
  conflictedPositionCount: number;
  /** True when no ownership rule exists, which is the usual cause of conflicts. */
  missingSourcePriority: boolean;
  productCount: number;
  skuCount: number;
  /** Number of columns shown. */
  warehouseCount: number;
  /** Number of physical warehouses behind those columns. */
  physicalWarehouseCount: number;
  /** Plain-language notes for the UI to surface rather than silently absorbing. */
  warnings: string[];
}

const BUCKET_COLUMN: Record<StockMatrixBucket, string> = {
  available: "availableQty",
  onHand: "onHandQty",
  reserved: "reservedQty",
  damaged: "damagedQty",
  blocked: "blockedQty",
  inTransit: "inTransitQty",
};

/** Adds two possibly-missing quantities while preserving the missing/zero distinction. */
function addQuantities(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return a + b;
}

/**
 * Builds a Product x Warehouse stock matrix from reconciled inventory positions.
 *
 * This is the view the business already keeps in a spreadsheet: one row per product, one column
 * per warehouse, with row and column totals. It reads reconciled positions rather than raw
 * snapshot rows so that it reflects the organization's agreed source of truth; positions whose
 * source is contested are reported as conflicts instead of being counted or silently dropped.
 */
export async function buildStockMatrix(params: {
  prisma: PrismaClient;
  organizationId: string;
  bucket?: StockMatrixBucket;
  /** Restrict to these warehouses. Omit for every warehouse holding data. */
  warehouseIds?: string[];
  /** Include warehouses with no stock in the selected bucket. Default false. */
  includeEmptyWarehouses?: boolean;
  /** Column layout. Default `GROUPED`. */
  grouping?: StockMatrixGrouping;
}): Promise<StockMatrixResult> {
  const {
    prisma,
    organizationId,
    bucket = "available",
    warehouseIds,
    includeEmptyWarehouses = false,
    grouping = "GROUPED",
  } = params;

  const quantityField = BUCKET_COLUMN[bucket];
  const warnings: string[] = [];

  const [positions, warehouses, skus, ownershipRuleCount] = await Promise.all([
    prisma.reconciledInventoryPosition.findMany({
      where: {
        organizationId,
        ...(warehouseIds?.length ? { warehouseId: { in: warehouseIds } } : {}),
      },
      select: {
        skuId: true,
        warehouseId: true,
        status: true,
        reconciledAt: true,
        onHandQty: true,
        reservedQty: true,
        damagedQty: true,
        blockedQty: true,
        availableQty: true,
        inTransitQty: true,
      },
    }),
    prisma.warehouse.findMany({
      where: {
        organizationId,
        ...(warehouseIds?.length ? { id: { in: warehouseIds } } : {}),
      },
      select: { id: true, code: true, name: true, city: true },
    }),
    prisma.sKU.findMany({
      where: { organizationId },
      select: { id: true, skuCode: true, name: true, productId: true },
    }),
    prisma.sourceOwnershipRule.count({
      where: { organizationId, datasetType: "INVENTORY_SNAPSHOT", isActive: true },
    }),
  ]);

  const warehouseById = new Map(warehouses.map((w) => [w.id, w]));

  const groups: ProductGroup[] = groupSkusIntoProducts(
    skus.map(
      (s): SkuLike => ({
        id: s.id,
        skuCode: s.skuCode,
        name: s.name,
        productId: s.productId,
      }),
    ),
  );
  const groupBySkuId = new Map<string, ProductGroup>();
  for (const group of groups) {
    for (const skuId of group.skuIds) groupBySkuId.set(skuId, group);
  }

  // (productKey, warehouseId) -> accumulated cell
  const cellMap = new Map<string, { quantity: number | null; conflictedSkuCount: number }>();
  const warehousesWithData = new Set<string>();
  const conflictsByWarehouse = new Map<string, number>();
  let conflictedPositionCount = 0;

  for (const position of positions) {
    if (!position.warehouseId || !warehouseById.has(position.warehouseId)) continue;
    const group = groupBySkuId.get(position.skuId);
    if (!group) continue;

    const key = `${group.key}\u0000${position.warehouseId}`;
    let cell = cellMap.get(key);
    if (!cell) {
      cell = { quantity: null, conflictedSkuCount: 0 };
      cellMap.set(key, cell);
    }

    if (position.status === "CONFLICT_UNRESOLVED") {
      cell.conflictedSkuCount += 1;
      conflictedPositionCount += 1;
      conflictsByWarehouse.set(
        position.warehouseId,
        (conflictsByWarehouse.get(position.warehouseId) ?? 0) + 1,
      );
      // A contested position contributes no quantity: counting it would publish a number
      // the organization has not agreed on, and zeroing it would understate real stock.
      continue;
    }

    const raw = (position as unknown as Record<string, unknown>)[quantityField];
    const value = raw === null || raw === undefined ? null : Number(raw);
    if (value !== null) {
      cell.quantity = addQuantities(cell.quantity, value);
      warehousesWithData.add(position.warehouseId);
    }
  }

  const activeWarehouses = warehouses
    .filter((w) => includeEmptyWarehouses || warehousesWithData.has(w.id) || conflictsByWarehouse.has(w.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Lay the warehouses out as columns. Every warehouse lands in exactly one
  // column, so a column total is the sum of its members and the grand total is
  // unchanged by the grouping.
  interface ResolvedColumn {
    key: string;
    label: string;
    channel: WarehouseChannel;
    groupingBasis: string;
    members: { id: string; code: string; name: string; memberLabel: string }[];
  }

  const resolvedColumns: ResolvedColumn[] =
    grouping === "GROUPED"
      ? groupWarehouses(activeWarehouses).map((g) => ({
          key: g.key,
          label: g.label,
          channel: g.channel,
          groupingBasis: g.basis,
          members: g.members.map((m) => ({
            id: m.id,
            code: m.code,
            name: m.name,
            memberLabel: m.memberLabel,
          })),
        }))
      : activeWarehouses.map((w) => ({
          key: w.id,
          label: w.name,
          channel: groupWarehouses([w])[0]!.channel,
          groupingBasis: "one column per warehouse, as imported",
          members: [{ id: w.id, code: w.code, name: w.name, memberLabel: w.code }],
        }));

  const rows: StockMatrixRow[] = [];
  for (const group of groups) {
    const cells: StockMatrixCell[] = [];
    let rowTotal: number | null = null;
    let rowConflicts = 0;

    for (const column of resolvedColumns) {
      let quantity: number | null = null;
      let conflictedSkuCount = 0;
      const members: StockMatrixCellMember[] = [];

      for (const member of column.members) {
        const cell = cellMap.get(`${group.key}\u0000${member.id}`);
        const memberQuantity = cell?.quantity ?? null;
        quantity = addQuantities(quantity, memberQuantity);
        conflictedSkuCount += cell?.conflictedSkuCount ?? 0;
        if (column.members.length > 1) {
          members.push({ warehouseId: member.id, quantity: memberQuantity });
        }
      }

      rowConflicts += conflictedSkuCount;
      rowTotal = addQuantities(rowTotal, quantity);
      cells.push({
        columnKey: column.key,
        quantity,
        hasConflict: conflictedSkuCount > 0,
        conflictedSkuCount,
        members,
      });
    }

    // A product with neither stock nor conflicts anywhere adds a blank line and no information.
    if (rowTotal === null && rowConflicts === 0) continue;

    rows.push({
      productKey: group.key,
      productName: group.displayName,
      skuCodes: group.skuCodes,
      cells,
      total: rowTotal,
      conflictedCount: rowConflicts,
    });
  }

  const columns: StockMatrixColumn[] = resolvedColumns.map((column, index) => {
    let total: number | null = null;
    for (const row of rows) total = addQuantities(total, row.cells[index]!.quantity);

    const members: StockMatrixColumnMember[] = column.members.map((member) => {
      let memberTotal: number | null = null;
      for (const row of rows) {
        const cell = cellMap.get(`${row.productKey}\u0000${member.id}`);
        memberTotal = addQuantities(memberTotal, cell?.quantity ?? null);
      }
      return {
        warehouseId: member.id,
        code: member.code,
        name: member.name,
        memberLabel: member.memberLabel,
        total: memberTotal,
        conflictedCount: conflictsByWarehouse.get(member.id) ?? 0,
      };
    });

    return {
      key: column.key,
      label: column.label,
      channel: column.channel,
      members,
      total,
      conflictedCount: members.reduce((sum, m) => sum + m.conflictedCount, 0),
      groupingBasis: column.groupingBasis,
    };
  });

  let grandTotal: number | null = null;
  for (const row of rows) grandTotal = addQuantities(grandTotal, row.total);

  if (conflictedPositionCount > 0) {
    warnings.push(
      `${String(conflictedPositionCount)} stock position${conflictedPositionCount === 1 ? "" : "s"} are excluded because two sources disagree and no source priority has been chosen.`,
    );
  }
  if (ownershipRuleCount === 0 && conflictedPositionCount > 0) {
    warnings.push(
      "No source priority is configured, so the system cannot decide which upload wins.",
    );
  }
  if (rows.length === 0) {
    warnings.push("No reconciled stock found. Import a stock file to populate this view.");
  }

  const latestReconciledAt = positions.reduce<Date | null>(
    (latest, p) => (!latest || p.reconciledAt > latest ? p.reconciledAt : latest),
    null,
  );

  return {
    bucket,
    grouping,
    asOf: (latestReconciledAt ?? new Date()).toISOString(),
    columns,
    rows,
    grandTotal,
    conflictedPositionCount,
    missingSourcePriority: ownershipRuleCount === 0,
    productCount: rows.length,
    skuCount: skus.length,
    warehouseCount: columns.length,
    physicalWarehouseCount: activeWarehouses.length,
    warnings,
  };
}
