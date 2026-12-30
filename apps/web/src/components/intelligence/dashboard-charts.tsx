"use client";

import type { DashboardOverviewResponse } from "@aii/shared";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import {
  AGEING_SCALE,
  ChartEmpty,
  ChartFrame,
  CHART_INK,
  formatUnits,
  gridProps,
  RISK_STATUS,
  SERIES,
  tooltipProps,
  xAxisProps,
  yAxisProps,
} from "./chart-theme";

/**
 * The health distribution, as one segmented bar rather than five columns.
 *
 * A distribution of parts of a whole is what a segmented bar is for, and it
 * reads in a glance: the eye compares lengths along one line instead of
 * heights across five baselines. It is also a quarter of the height, which
 * matters on a dashboard where this is the third thing down the page. The old
 * column chart spent 240px, repeated its own axis labels in a count row
 * underneath it, and clipped "UNAVAILABLE" off the right edge on a phone.
 */
export function InventoryHealthChart({
  data,
}: {
  data: DashboardOverviewResponse["inventoryHealthDistribution"];
}) {
  const total = data.reduce((sum, d) => sum + d.count, 0);

  if (data.length === 0 || total === 0) {
    return (
      <ChartEmpty>
        No stockout risk evaluations found for current filters. Import sales history and run
        stockout intelligence to classify inventory health.
      </ChartEmpty>
    );
  }

  const present = data.filter((d) => d.count > 0);

  return (
    <ChartFrame
      ariaLabel="Inventory health distribution by stockout risk classification"
      table={{
        columns: ["Risk classification", "SKU-warehouse positions"],
        rows: data.map((d) => [d.status, d.count]),
      }}
    >
      <p className="text-[11px] text-(--foreground-subtle)">
        {total.toLocaleString("en-IN")} SKU-warehouse position
        {total === 1 ? "" : "s"}
      </p>

      {/* A 2px gap between fills, so two adjacent segments never read as one.
          A one-position segment would be sub-pixel in a wide bar, so every
          segment keeps a floor of 10px — the figure beside it in the legend
          carries the exact count, and the bar carries the shape. */}
      <div className="mt-2 flex h-7 w-full gap-0.5 overflow-hidden rounded-lg">
        {present.map((d) => (
          <div
            key={d.status}
            className="min-w-2.5 first:rounded-l-lg last:rounded-r-lg"
            style={{
              flexGrow: d.count,
              flexBasis: 0,
              background: RISK_STATUS[d.status] ?? RISK_STATUS.UNAVAILABLE,
            }}
            title={`${d.status}: ${String(d.count)}`}
          />
        ))}
      </div>

      {/* Severity is never read from hue alone: every bucket is named and
          counted here, swatch beside it. */}
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {data.map((d) => (
          <li key={d.status} className="flex min-w-0 items-center gap-1.5">
            <span
              aria-hidden
              className="h-2 w-2 shrink-0 rounded-xs"
              style={{
                background: RISK_STATUS[d.status] ?? RISK_STATUS.UNAVAILABLE,
                opacity: d.count === 0 ? 0.35 : 1,
              }}
            />
            <span className="text-[11px] text-(--foreground-muted)">{d.status}</span>
            <span className="text-[11px] font-semibold tabular-nums text-(--foreground)">
              {d.count.toLocaleString("en-IN")}
            </span>
          </li>
        ))}
      </ul>
    </ChartFrame>
  );
}

/**
 * Days-of-cover bands, in order.
 *
 * The cut points are the decisions they imply, not round numbers: under a week
 * is inside almost any supplier's lead time, so it is already late; a month is
 * the usual reorder horizon; past two months the stock is a candidate for the
 * excess review. `max` is exclusive, so a warehouse sits in exactly one band.
 */
const COVER_BANDS = [
  { label: "Under 7 days", max: 7, colour: AGEING_SCALE[0] },
  { label: "7–30 days", max: 31, colour: AGEING_SCALE[1] },
  { label: "31–60 days", max: 61, colour: AGEING_SCALE[2] },
  { label: "Over 60 days", max: Infinity, colour: AGEING_SCALE[3] },
] as const;

/**
 * The height of the tallest column, in pixels.
 *
 * The columns are sized in pixels rather than as a share of a fixed track, so
 * the card is exactly as tall as its tallest bar plus its label. A fixed track
 * left eighty pixels of white space above every short column and floated the
 * direct labels at the top of the card, far from the bars they belonged to.
 */
const COLUMN_MAX_PX = 84;

/**
 * How long the stock on hand lasts, warehouse by warehouse.
 *
 * The panel above says how much stock there is and the one beside it says
 * where it sits. Neither answers the question an operator actually opens this
 * page with — how long does it last — and that is a distribution, not an
 * average: a mean of 40 days hides the three warehouses that run dry on
 * Thursday. Columns, because the bands are an ordered scale along an axis and
 * the eye reads a profile across them; a single hue light to dark, because the
 * bands are one measure in order, and reusing the risk reds here would give
 * the same colours two different meanings in one column of the page.
 *
 * A warehouse with no measurable cover is never folded into a band or counted
 * as zero. It gets a grey column of its own, and it only appears when there is
 * one to show.
 */
export function StockCoverProfileChart({
  warehouses,
}: {
  warehouses: DashboardOverviewResponse["warehouseComparison"];
}) {
  if (warehouses.length === 0) {
    return <ChartEmpty>No active warehouses match the selected filters.</ChartEmpty>;
  }

  const banded: number[] = [];
  let notMeasured = 0;

  for (const w of warehouses) {
    const cover = w.stockCoverDays;
    // Missing cover is missing, not zero: a warehouse with no sales history
    // behind it has not been measured, and dropping it into "under 7 days"
    // would invent an emergency.
    if (cover === null || !Number.isFinite(cover)) {
      notMeasured += 1;
      continue;
    }
    const i = COVER_BANDS.findIndex((b) => cover < b.max);
    banded.push(i === -1 ? COVER_BANDS.length - 1 : i);
  }

  const columns: { label: string; colour: string; count: number }[] = COVER_BANDS.map(
    (band, i) => ({
      label: band.label,
      colour: band.colour,
      count: banded.filter((b) => b === i).length,
    }),
  );

  if (notMeasured > 0) {
    columns.push({
      label: "Not measured",
      colour: CHART_INK.axis,
      count: notMeasured,
    });
  }

  if (notMeasured === warehouses.length) {
    return (
      <ChartEmpty>
        Days of cover cannot be measured for any warehouse yet — it is stock divided by forecast
        daily demand, and there is no sales history behind these locations.
      </ChartEmpty>
    );
  }

  const max = Math.max(...columns.map((c) => c.count), 1);

  return (
    <ChartFrame
      ariaLabel="Warehouses grouped by how many days of stock cover they hold"
      table={{
        columns: ["Days of cover", "Warehouses"],
        rows: columns.map((c) => [c.label, c.count]),
      }}
    >
      <div className="flex items-end gap-2">
        {columns.map((c) => (
          <div key={c.label} className="flex min-w-0 flex-1 flex-col">
            {/* The count is a direct label sitting on its own bar, so the
                column is never measured against an axis that is not drawn.
                An empty band keeps its figure, greyed: with only five bands
                on screen, "none in this band" is an answer, and a blank
                column would read as missing rather than empty. */}
            <span
              className={cn(
                "text-center text-[11px] font-semibold tabular-nums",
                c.count === 0 ? "text-(--foreground-subtle)" : "text-(--foreground)",
              )}
            >
              {c.count.toLocaleString("en-IN")}
            </span>
            <div
              className="mt-1 w-full rounded-t-sm"
              style={{
                // A band with one warehouse in it would otherwise be a
                // hairline next to a band with twenty-three; 3px is the floor
                // at which a bar still reads as a bar. An empty band keeps a
                // 2px stub so its slot on the baseline stays visible.
                height: c.count === 0 ? 2 : Math.max(3, (c.count / max) * COLUMN_MAX_PX),
                background: c.count === 0 ? "var(--border-strong)" : c.colour,
              }}
            />
          </div>
        ))}
      </div>

      {/* The band names live in a row of their own, matching the columns
          track for track. Inside the columns, a name that wrapped to two
          lines would have lifted its bar off the shared baseline. */}
      <div className="mt-1.5 flex gap-2">
        {columns.map((c) => (
          <span
            key={c.label}
            className="min-w-0 flex-1 wrap-break-word text-center text-[10px] leading-tight text-(--foreground-subtle)"
          >
            {c.label}
          </span>
        ))}
      </div>
    </ChartFrame>
  );
}

/**
 * The three stock pools, side by side and deliberately never added together.
 *
 * On hand, inbound and in transfer are separate pools: counting a purchase
 * order as stock you can sell is how a business promises goods it does not
 * have. Drawing them as three bars on one scale shows the relationship — how
 * much is coming relative to what is on the shelf — while keeping them
 * visibly apart, and the note under them says the rule out loud.
 */
export function StockInMotionChart({ kpis }: { kpis: DashboardOverviewResponse["kpis"] }) {
  const pools = [
    {
      key: "available",
      label: "On the shelf",
      note: "Available to sell",
      units: kpis.availableInventoryUnits,
      colour: SERIES.slot1,
    },
    {
      key: "inbound",
      label: "On open purchase orders",
      note:
        kpis.openPurchaseOrdersCount === 1
          ? "1 open PO"
          : `${kpis.openPurchaseOrdersCount.toLocaleString("en-IN")} open POs`,
      units: kpis.openPurchaseOrderUnits,
      colour: SERIES.slot2,
    },
    {
      key: "transfers",
      label: "Moving between warehouses",
      note:
        kpis.pendingTransfersCount === 1
          ? "1 pending transfer"
          : `${kpis.pendingTransfersCount.toLocaleString("en-IN")} pending transfers`,
      units: kpis.pendingTransferUnits,
      colour: SERIES.slot3,
    },
  ];

  const max = Math.max(...pools.map((p) => p.units), 1);

  return (
    <ChartFrame
      ariaLabel="Units on hand, on open purchase orders, and moving between warehouses"
      table={{
        columns: ["Stock pool", "Units", "Records"],
        rows: [
          ["On the shelf (available)", kpis.availableInventoryUnits, "—"],
          ["On open purchase orders", kpis.openPurchaseOrderUnits, kpis.openPurchaseOrdersCount],
          ["Moving between warehouses", kpis.pendingTransferUnits, kpis.pendingTransfersCount],
        ],
      }}
    >
      <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
        {pools.map((p) => (
          <li key={p.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
            <p className="min-w-0 truncate text-xs font-medium text-(--foreground)">
              {p.label}
            </p>
            <p className="text-xs font-semibold tabular-nums text-(--foreground)">
              {p.units.toLocaleString("en-IN")}
            </p>
            <div
              aria-hidden
              className="col-span-2 mt-1 h-2 w-full overflow-hidden rounded-full bg-(--surface-subtle)"
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${String(p.units === 0 ? 0 : Math.max(2, (p.units / max) * 100))}%`,
                  background: p.colour,
                }}
              />
            </div>
            <p className="col-span-2 mt-0.5 text-[10px] text-(--foreground-subtle)">
              {p.note}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-(--border) pt-2 text-[10px] leading-relaxed text-(--foreground-subtle)">
        Inbound and in-transfer units are not counted as available until they are received, so these
        three never add up to one number.
      </p>
    </ChartFrame>
  );
}

/** `12 Mar`, for an axis tick and a tooltip heading. */
const dayLabel = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function formatDay(iso: string): string {
  const ms = Date.parse(`${iso}T00:00:00.000Z`);
  return Number.isFinite(ms) ? dayLabel.format(new Date(ms)) : iso;
}

/**
 * Units sold per day, as a line over a faint area.
 *
 * The dashboard above this is entirely a picture of stock sitting still. This
 * is the only panel that shows the demand pulling against it, which is the
 * half of the question that decides whether a number is a problem: 400 units
 * is a year of cover or a fortnight depending on this line.
 *
 * A line, because the measure is continuous over time and the shape — rising,
 * flat, spiky — is the reading. The area underneath is a tint rather than a
 * second colour; it gives the line a body at 170px tall without claiming to
 * be a second series.
 */
export function DemandTrendChart({ trend }: { trend: DashboardOverviewResponse["salesTrend"] }) {
  if (trend.status === "INSUFFICIENT_HISTORY") {
    return (
      <ChartEmpty>
        {trend.points.length === 0
          ? "No sales rows fall inside the current filters, so there is no demand to plot. Upload sales history to see this."
          : "Only one day of sales history falls inside the current filters. One day is a reading, not a trend."}
      </ChartEmpty>
    );
  }

  const data = trend.points.map((p) => ({ ...p, label: formatDay(p.date) }));

  return (
    <ChartFrame
      ariaLabel={`Units sold per day from ${trend.rangeStart ?? ""} to ${trend.rangeEnd ?? ""}`}
      table={{
        columns: ["Date", "Units sold"],
        rows: trend.points.map((p) => [p.date, p.units]),
      }}
    >
      <div className="h-42.5 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {/* The right margin is the last date tick's half-width: the label
              is centred on the final point, so without it "17 Dec" hangs
              past the plot on a 320px screen. */}
          <AreaChart data={data} margin={{ top: 4, right: 14, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="demand-trend-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={SERIES.slot1} stopOpacity={0.22} />
                <stop offset="100%" stopColor={SERIES.slot1} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid {...gridProps} />
            <XAxis
              dataKey="label"
              {...xAxisProps}
              // Ninety daily ticks cannot all be drawn; this keeps the ones
              // that fit and guarantees the first and last date are among
              // them, so the window the line covers is always readable.
              minTickGap={44}
              interval="preserveStartEnd"
              // The last tick is centred on the last point. Without this
              // inset that label hangs past the plot's right edge, and at
              // 320px the final character is clipped by the SVG.
              padding={{ left: 2, right: 18 }}
            />
            <YAxis {...yAxisProps} width={38} tickFormatter={formatUnits} />
            <Tooltip
              {...tooltipProps}
              cursor={{ stroke: CHART_INK.axis, strokeWidth: 1 }}
              formatter={(v) => [formatUnits(v as number), "Units sold"]}
            />
            <Area
              type="monotone"
              dataKey="units"
              stroke={SERIES.slot1}
              strokeWidth={2}
              fill="url(#demand-trend-fill)"
              // A dot on every one of ninety days is a wall of dots; the
              // hovered point still gets one.
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </ChartFrame>
  );
}

/** How many warehouses get a bar of their own before the tail is folded up. */
const TOP_WAREHOUSES = 6;

/**
 * Where the stock sits, as a ranked horizontal bar list.
 *
 * This was two column charts. Column charts put every category's label on the
 * x-axis, which works for the three warehouses a demo has and falls apart at
 * the twenty-eight a real account has: Recharts drops colliding ticks, so most
 * bars end up anonymous, and the bars themselves become hairlines. A
 * horizontal bar gives each name a line of its own and reads top-down in rank
 * order, which is the question being asked — where is the stock?
 *
 * The second chart is gone rather than converted. It plotted critical SKU
 * counts, which are 0, 1 or 2 across almost every warehouse; twenty-eight bars
 * of nearly-equal height say nothing that the risk badges in the table beside
 * it do not say better. A chart that cannot be read is not neutral, it is
 * noise competing with the figures that matter.
 */
export function WarehouseStockChart({
  warehouses,
}: {
  warehouses: DashboardOverviewResponse["warehouseComparison"];
}) {
  if (warehouses.length === 0) {
    return <ChartEmpty>No active warehouses match the selected filters.</ChartEmpty>;
  }

  const ranked = [...warehouses].sort((a, b) => b.availableUnits - a.availableUnits);
  const top = ranked.slice(0, TOP_WAREHOUSES);
  const tail = ranked.slice(TOP_WAREHOUSES);
  const tailUnits = tail.reduce((sum, w) => sum + w.availableUnits, 0);

  // Lengths are compared against the largest bar, so the longest fills the
  // track and every other is read as a fraction of it.
  const max = Math.max(top[0]?.availableUnits ?? 0, tailUnits, 1);

  const rows: { key: string; label: string; sub: string | null; units: number; muted: boolean }[] =
    top.map((w) => ({
      key: w.warehouseId,
      label: w.warehouseName,
      // Three warehouses can be called "Amazon Warehouse Maharashtra". The
      // code is the only thing that tells them apart, and it was hidden in a
      // title attribute, which a touch screen never shows.
      sub: w.warehouseCode,
      units: w.availableUnits,
      muted: false,
    }));

  if (tail.length > 0) {
    rows.push({
      key: "__tail",
      label: `${String(tail.length)} smaller warehouse${tail.length === 1 ? "" : "s"}`,
      sub: null,
      units: tailUnits,
      muted: true,
    });
  }

  return (
    <ChartFrame
      ariaLabel="Available units per warehouse, largest first"
      table={{
        columns: ["Warehouse", "Code", "Available units", "Critical SKUs"],
        rows: ranked.map((w) => [
          w.warehouseName,
          w.warehouseCode,
          w.availableUnits,
          w.criticalSkuCount,
        ]),
      }}
    >
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
            <p className="flex min-w-0 items-baseline gap-1.5">
              <span
                className={cn(
                  "truncate text-xs",
                  row.muted
                    ? "italic text-(--foreground-subtle)"
                    : "font-medium text-(--foreground)",
                )}
                title={row.label}
              >
                {row.label}
              </span>
              {row.sub && (
                <span className="shrink-0 font-mono text-[10px] text-(--foreground-subtle)">
                  {row.sub}
                </span>
              )}
            </p>
            <p className="text-xs font-semibold tabular-nums text-(--foreground)">
              {row.units.toLocaleString("en-IN")}
            </p>
            <div
              aria-hidden
              className="col-span-2 h-2 w-full overflow-hidden rounded-full bg-(--surface-subtle)"
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${String(Math.max(2, (row.units / max) * 100))}%`,
                  background: row.muted ? CHART_INK.axis : SERIES.slot1,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </ChartFrame>
  );
}
