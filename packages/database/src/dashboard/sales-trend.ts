import type { DashboardSalesTrend } from "@aii/shared";

/**
 * One sales row, reduced to the fields the trend needs.
 *
 * Deliberately not the Prisma row type: keeping this a plain shape is what
 * lets the whole calculation be unit-tested without a database.
 */
export interface SalesTrendRow {
  skuId: string;
  warehouseId: string | null;
  /** Midnight UTC of the sales day, as stored in a Prisma `@db.Date` column. */
  salesDate: Date;
  unitsSold: number;
}

/** The longest window the chart will draw, in days. */
export const SALES_TREND_WINDOW_DAYS = 90;

const DAY_MS = 86_400_000;

function toIsoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Midnight UTC of an ISO day, so day arithmetic never crosses a DST edge. */
function fromIsoDay(iso: string): number {
  return Date.parse(`${iso}T00:00:00.000Z`);
}

const EMPTY: DashboardSalesTrend = {
  status: "INSUFFICIENT_HISTORY",
  granularity: "DAY",
  rangeStart: null,
  rangeEnd: null,
  windowDays: 0,
  daysWithSales: 0,
  totalUnits: 0,
  points: [],
};

/**
 * Builds the daily demand series.
 *
 * Pure arithmetic over rows the caller has already scoped to the
 * organization and to the dashboard's filters — it does no scoping of its
 * own, because an aggregate that decides its own tenancy is a tenancy bug
 * waiting to happen.
 */
export function buildSalesTrend(params: {
  rows: readonly SalesTrendRow[];
  /** SKUs in the filtered scope; rows for any other SKU are ignored. */
  scopedSkuIds: ReadonlySet<string>;
  /** Set when the dashboard is filtered to one warehouse. */
  warehouseId?: string | null;
  windowDays?: number;
}): DashboardSalesTrend {
  const { rows, scopedSkuIds, warehouseId = null, windowDays = SALES_TREND_WINDOW_DAYS } = params;

  const unitsByDay = new Map<string, number>();

  for (const row of rows) {
    if (!scopedSkuIds.has(row.skuId)) continue;
    // A row with no warehouse is an organization-wide sale and belongs to
    // every scope; a row for another warehouse does not belong to this one.
    if (warehouseId && row.warehouseId && row.warehouseId !== warehouseId) {
      continue;
    }
    if (!Number.isFinite(row.unitsSold)) continue;

    const day = toIsoDay(row.salesDate);
    unitsByDay.set(day, (unitsByDay.get(day) ?? 0) + row.unitsSold);
  }

  if (unitsByDay.size === 0) return EMPTY;

  const observedDays = Array.from(unitsByDay.keys()).sort();
  const rangeEnd = observedDays[observedDays.length - 1]!;
  const earliest = observedDays[0]!;

  // The window ends on the newest day that carries data, and reaches back at
  // most `windowDays` — or to the first day of data, when there is less.
  const windowStartMs = fromIsoDay(rangeEnd) - (windowDays - 1) * DAY_MS;
  const rangeStart =
    fromIsoDay(earliest) > windowStartMs ? earliest : toIsoDay(new Date(windowStartMs));

  const points: { date: string; units: number }[] = [];
  let totalUnits = 0;
  let daysWithSales = 0;

  for (let ms = fromIsoDay(rangeStart); ms <= fromIsoDay(rangeEnd); ms += DAY_MS) {
    const date = toIsoDay(new Date(ms));
    const units = unitsByDay.get(date);
    if (units !== undefined) {
      daysWithSales += 1;
      totalUnits += units;
    }
    // A day inside the covered range with no row sold nothing, by the data we
    // hold. Dropping it instead would compress the x-axis and make a quiet
    // fortnight look like a busy one.
    points.push({ date, units: units ?? 0 });
  }

  return {
    // One day of sales is a reading, not a trend, and a line needs two points
    // to be a line at all.
    status: daysWithSales >= 2 ? "OK" : "INSUFFICIENT_HISTORY",
    granularity: "DAY",
    rangeStart,
    rangeEnd,
    windowDays: points.length,
    daysWithSales,
    totalUnits,
    points,
  };
}
