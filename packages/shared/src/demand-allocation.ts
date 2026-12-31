/**
 * Splitting product-level demand across the warehouses that hold the stock.
 *
 * Marketplace sales exports (Amazon, Flipkart, a D2C store) say what sold and
 * when, but not which warehouse shipped it. Stock, meanwhile, is counted per
 * warehouse. Insisting the two line up leaves every warehouse with no demand
 * and every position reported UNAVAILABLE, which is useless to the person
 * trying to decide what to reorder.
 *
 * So when a product's demand is known only in total, split it across the
 * warehouses actually holding that product, in proportion to what each holds.
 * This is an assumption, not a measurement, and it is labelled as one
 * everywhere it is used. It never invents demand: the parts always sum back to
 * the product total.
 */

/** What one warehouse holds of a product. */
export interface WarehouseStockShare {
  warehouseId: string;
  /** Units available there. `null` means "not in the stock file", never zero. */
  availableQty: number | null;
}

export interface AllocatedDemand {
  warehouseId: string;
  /** Units a day attributed to this warehouse. */
  dailyQty: number;
  /** This warehouse's share of the product's stock, 0–1. */
  stockShare: number;
}

export interface DemandAllocationResult {
  allocations: AllocatedDemand[];
  /** Why the split came out the way it did, for the provenance record. */
  basis: "STOCK_SHARE" | "EVEN_SPLIT" | "NONE";
  explanation: string;
}

/** Rounds to 4 decimal places, the precision the forecast columns store. */
function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/**
 * Splits `totalDailyQty` across `warehouses` by how much stock each holds.
 *
 * - A warehouse whose stock is `null` ("not in the stock file") is left out
 *   rather than treated as a zero-stock location.
 * - When stock is known but every holder is at zero, the split is even: the
 *   product sells, the stock has simply run out, and each location that
 *   normally carries it still needs its share reordered.
 * - The returned parts always sum to `totalDailyQty` (bar 4dp rounding), so
 *   demand is never created or lost.
 */
export function allocateDemandByStockShare(
  totalDailyQty: number,
  warehouses: readonly WarehouseStockShare[],
): DemandAllocationResult {
  if (totalDailyQty <= 0 || warehouses.length === 0) {
    return {
      allocations: [],
      basis: "NONE",
      explanation:
        totalDailyQty <= 0
          ? "No product-level demand to split."
          : "No warehouse holds this product, so demand cannot be placed.",
    };
  }

  // "Not in the stock file" is not the same as "holds none of it".
  const known = warehouses.filter((w) => w.availableQty !== null);
  if (known.length === 0) {
    return {
      allocations: [],
      basis: "NONE",
      explanation:
        "This product is not in the stock file for any warehouse, so demand cannot be placed.",
    };
  }

  const totalStock = known.reduce((sum, w) => sum + (w.availableQty ?? 0), 0);

  if (totalStock <= 0) {
    const evenShare = 1 / known.length;
    return {
      allocations: known.map((w) => ({
        warehouseId: w.warehouseId,
        dailyQty: round4(totalDailyQty * evenShare),
        stockShare: round4(evenShare),
      })),
      basis: "EVEN_SPLIT",
      explanation: `Stock is zero at all ${String(known.length)} warehouses carrying this product, so demand is split evenly between them.`,
    };
  }

  const allocations = known.map((w) => {
    const share = (w.availableQty ?? 0) / totalStock;
    return {
      warehouseId: w.warehouseId,
      dailyQty: round4(totalDailyQty * share),
      stockShare: round4(share),
    };
  });

  return {
    allocations,
    basis: "STOCK_SHARE",
    explanation: `Sales do not say which warehouse shipped them, so ${String(round4(totalDailyQty))}/day is split across ${String(known.length)} warehouse(s) in proportion to the ${String(totalStock)} units each holds.`,
  };
}

/**
 * The part of a product's demand, 0–1, that no warehouse has claimed.
 *
 * Only this part may be placed by stock share. Demand already measured at a
 * warehouse is in that warehouse's own forecast, so sharing it out as well
 * would count it twice.
 */
export function unattributedDemandShare(
  allSales: readonly { date: string; grossUnits: number }[],
  salesWithoutWarehouse: readonly { date: string; grossUnits: number }[],
  windowStartDate: string,
  windowEndDate: string,
): number {
  const unitsInWindow = (entries: readonly { date: string; grossUnits: number }[]) =>
    entries
      .filter((e) => e.date >= windowStartDate && e.date <= windowEndDate)
      .reduce((sum, e) => sum + e.grossUnits, 0);

  const total = unitsInWindow(allSales);
  if (total <= 0) return 0;
  return Math.min(1, unitsInWindow(salesWithoutWarehouse) / total);
}

/** The assumption line recorded on any forecast built this way. */
export const ALLOCATED_DEMAND_ASSUMPTION =
  "Warehouse demand is apportioned from product-level sales by each warehouse's share of stock on hand, because the sales file carries no warehouse column. It is an allocation, not a measurement.";
