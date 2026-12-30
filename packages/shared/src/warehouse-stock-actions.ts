/**
 * Warehouse stock actions: "which warehouse is running low, and what should I
 * do about it?"
 *
 * The forecasting page used to show one row per SKU summed across every
 * warehouse ("All warehouses: stock 3"). That hides the real problem, which
 * is usually that stock sits in the wrong place: three units scattered over
 * Gurgaon and Kheda while every sale happens at Bhiwandi. This builds one row
 * per product per warehouse where it actually sells, with the stock *there*,
 * and lists where else the product is held so a transfer can be considered
 * before a reorder.
 *
 * Deterministic and side-effect free. It only suggests; it never creates a
 * transfer or a purchase order (AGENTS.md: Safety Boundary).
 */

export type StockActionUrgency = "CRITICAL" | "WARNING" | "HEALTHY";
export type StockActionKind = "TRANSFER" | "REORDER" | "TRANSFER_AND_REORDER" | "NONE";

export interface ForecastDemandInput {
  skuId: string;
  skuCode: string;
  skuName: string;
  /** null when sales are not split by warehouse. */
  warehouseId: string | null;
  warehouseName: string | null;
  expectedDailyQty: number | null;
  confidenceStatus: string;
  methodCode: string;
}

export interface StockPositionInput {
  skuId: string;
  warehouseId: string;
  warehouseName: string;
  /** null when the position exists but its quantity is unknown (e.g. an unresolved conflict). */
  availableQty: number | null;
}

export interface StockHolding {
  warehouseId: string;
  warehouseName: string;
  availableQty: number;
  /** Units this warehouse can give away while keeping its own cover. */
  spareQty: number;
}

export interface WarehouseStockAction {
  skuId: string;
  skuCode: string;
  skuName: string;
  /** Where the product sells. null = sales are not split by warehouse. */
  warehouseId: string | null;
  warehouseName: string | null;
  dailyDemand: number;
  /**
   * Stock at this warehouse. null means the latest stock file has no row for
   * this product here: shown as "not in stock file", never as 0.
   */
  stockHere: number | null;
  daysLeft: number | null;
  runsOutOn: string | null;
  /** Units needed here to reach the cover target. */
  needQty: number;
  urgency: StockActionUrgency;
  /** Other warehouses holding this product, largest first. */
  stockElsewhere: StockHolding[];
  /** Sum of every known quantity for this product. null when none is known. */
  networkStock: number | null;
  suggestion: {
    kind: StockActionKind;
    transferFromWarehouseId: string | null;
    transferFromWarehouseName: string | null;
    transferQty: number;
    reorderQty: number;
    text: string;
  };
  confidenceStatus: string;
  methodCode: string;
  provenance: {
    inputs: Record<string, number | string | null>;
    formulaOrRule: string;
    assumptions: string[];
    sourceRecords: { forecast: string; stockPositions: string[] };
    calculatedAt: string;
  };
}

export interface BuildWarehouseStockActionsOptions {
  /** Days of demand each warehouse should hold. Default 30. */
  coverDays?: number;
  /** Runs out within this many days: act today. Default 7. */
  criticalDays?: number;
  /** Runs out within this many days: reorder soon. Default 21. */
  warningDays?: number;
  asOf?: Date;
}

const URGENCY_ORDER: Record<StockActionUrgency, number> = {
  CRITICAL: 0,
  WARNING: 1,
  HEALTHY: 2,
};

function addDays(base: Date, days: number): string {
  const d = new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function buildWarehouseStockActions(
  forecasts: readonly ForecastDemandInput[],
  positions: readonly StockPositionInput[],
  options: BuildWarehouseStockActionsOptions = {},
): WarehouseStockAction[] {
  const coverDays = options.coverDays ?? 30;
  const criticalDays = options.criticalDays ?? 7;
  const warningDays = options.warningDays ?? 21;
  const asOf = options.asOf ?? new Date();
  const calculatedAt = asOf.toISOString();

  // Only forecasts that predict demand create work.
  const selling = forecasts.filter(
    (f) => f.expectedDailyQty !== null && f.expectedDailyQty > 0,
  );

  // A product with warehouse-level demand is judged warehouse by warehouse;
  // its all-warehouse total would only double-report the same demand.
  const skusWithWarehouseDemand = new Set(
    selling.filter((f) => f.warehouseId !== null).map((f) => f.skuId),
  );
  const rows = selling.filter(
    (f) => f.warehouseId !== null || !skusWithWarehouseDemand.has(f.skuId),
  );

  // Demand per (sku, warehouse), so a donor keeps enough for its own sales.
  const demandAt = new Map<string, number>();
  for (const f of selling) {
    if (f.warehouseId) {
      demandAt.set(`${f.skuId}:${f.warehouseId}`, f.expectedDailyQty as number);
    }
  }

  const positionsBySku = new Map<string, StockPositionInput[]>();
  for (const p of positions) {
    const list = positionsBySku.get(p.skuId) ?? [];
    list.push(p);
    positionsBySku.set(p.skuId, list);
  }

  const result: WarehouseStockAction[] = rows.map((f) => {
    const daily = f.expectedDailyQty as number;
    const skuPositions = positionsBySku.get(f.skuId) ?? [];
    const known = skuPositions.filter(
      (p): p is StockPositionInput & { availableQty: number } =>
        p.availableQty !== null,
    );
    const networkStock =
      known.length === 0 ? null : known.reduce((s, p) => s + p.availableQty, 0);

    const assumptions: string[] = [];
    let stockHere: number | null;
    if (f.warehouseId === null) {
      stockHere = networkStock;
      assumptions.push(
        "Sales history is not split by warehouse, so demand is judged against stock across all warehouses combined.",
      );
    } else {
      const here = skuPositions.find((p) => p.warehouseId === f.warehouseId);
      stockHere = here ? here.availableQty : null;
      if (!here) {
        assumptions.push(
          "The latest stock file has no row for this product at this warehouse. It is shown as 'not in stock file', and only the shortfall calculation treats it as nothing on hand.",
        );
      } else if (here.availableQty === null) {
        assumptions.push(
          "The quantity here is unknown (sources disagree and are unresolved); the shortfall treats it as nothing on hand.",
        );
      }
    }

    const daysLeft = stockHere === null ? null : Math.floor(stockHere / daily);
    const runsOutOn = daysLeft === null ? null : addDays(asOf, daysLeft);
    const targetQty = Math.ceil(daily * coverDays);
    const needQty = Math.max(0, targetQty - (stockHere ?? 0));

    const urgency: StockActionUrgency =
      daysLeft === null || daysLeft <= criticalDays
        ? "CRITICAL"
        : daysLeft <= warningDays
          ? "WARNING"
          : "HEALTHY";

    const stockElsewhere: StockHolding[] = known
      .filter((p) => p.warehouseId !== f.warehouseId && p.availableQty > 0)
      .map((p) => {
        const ownDemand = demandAt.get(`${f.skuId}:${p.warehouseId}`) ?? 0;
        const keep = Math.ceil(ownDemand * coverDays);
        return {
          warehouseId: p.warehouseId,
          warehouseName: p.warehouseName,
          availableQty: p.availableQty,
          spareQty: Math.max(0, p.availableQty - keep),
        };
      })
      .sort((a, b) => b.availableQty - a.availableQty);

    // Suggestion: transfer from the warehouse with the most spare stock first,
    // reorder whatever that cannot cover. A combined-network row cannot
    // transfer to itself, so it can only reorder.
    let kind: StockActionKind = "NONE";
    let transferFrom: StockHolding | null = null;
    let transferQty = 0;
    let reorderQty = 0;
    if (needQty > 0) {
      if (f.warehouseId !== null) {
        const donor = [...stockElsewhere].sort((a, b) => b.spareQty - a.spareQty)[0];
        if (donor && donor.spareQty > 0) {
          transferFrom = donor;
          transferQty = Math.min(needQty, donor.spareQty);
        }
      }
      reorderQty = needQty - transferQty;
      kind =
        transferQty > 0 && reorderQty > 0
          ? "TRANSFER_AND_REORDER"
          : transferQty > 0
            ? "TRANSFER"
            : "REORDER";
    }

    const fmt = (n: number) => n.toLocaleString("en-IN");
    const text =
      kind === "NONE"
        ? `Covered for ${String(daysLeft ?? 0)} days`
        : kind === "TRANSFER"
          ? `Move ${fmt(transferQty)} from ${transferFrom!.warehouseName}`
          : kind === "TRANSFER_AND_REORDER"
            ? `Move ${fmt(transferQty)} from ${transferFrom!.warehouseName}, reorder ${fmt(reorderQty)}`
            : `Reorder ${fmt(reorderQty)}`;

    if (transferFrom) {
      assumptions.push(
        `${transferFrom.warehouseName} keeps ${String(coverDays)} days of its own demand; only the units above that are offered for transfer.`,
      );
    }

    return {
      skuId: f.skuId,
      skuCode: f.skuCode,
      skuName: f.skuName,
      warehouseId: f.warehouseId,
      warehouseName: f.warehouseName,
      dailyDemand: daily,
      stockHere,
      daysLeft,
      runsOutOn,
      needQty,
      urgency,
      stockElsewhere,
      networkStock,
      suggestion: {
        kind,
        transferFromWarehouseId: transferFrom?.warehouseId ?? null,
        transferFromWarehouseName: transferFrom?.warehouseName ?? null,
        transferQty,
        reorderQty,
        text,
      },
      confidenceStatus: f.confidenceStatus,
      methodCode: f.methodCode,
      provenance: {
        inputs: {
          dailyDemand: daily,
          stockHere,
          coverDays,
          criticalDays,
          warningDays,
          method: f.methodCode,
        },
        formulaOrRule:
          "daysLeft = floor(stockHere / dailyDemand); need = max(0, ceil(dailyDemand x coverDays) - stockHere); transfer = min(need, donor available - ceil(donor dailyDemand x coverDays)); reorder = need - transfer",
        assumptions,
        sourceRecords: {
          forecast: `${f.skuId}:${f.warehouseId ?? "ALL"}:${f.methodCode}`,
          stockPositions: skuPositions.map((p) => `${p.skuId}:${p.warehouseId}`),
        },
        calculatedAt,
      },
    };
  });

  return result.sort((a, b) => {
    const u = URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency];
    if (u !== 0) return u;
    const da = a.daysLeft ?? -1;
    const db = b.daysLeft ?? -1;
    if (da !== db) return da - db;
    return b.dailyDemand - a.dailyDemand;
  });
}
