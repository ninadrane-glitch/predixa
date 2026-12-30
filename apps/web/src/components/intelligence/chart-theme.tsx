"use client";

import { useId, useState, type ReactNode } from "react";

/**
 * Shared chart system.
 *
 * Every chart in the app draws its colours, type sizes and chrome from this
 * file so the dashboards read as one system. Three palettes, each for a
 * different job — never mix them:
 *
 *  - RISK_STATUS   state (ordered severity). Status colours are reserved and
 *                  are never reused as a series colour. They are always paired
 *                  with a visible axis label and a value label, so meaning is
 *                  never carried by hue alone.
 *  - SERIES        identity (two or more unrelated measures). Assigned in fixed
 *                  slot order, never cycled.
 *  - AGEING_SCALE  ordered magnitude (ageing buckets), one hue light → dark.
 *
 * Palette provenance — every value below was run through the data-viz
 * validator against this app's real chart surface (white cards on the #F4F5FB
 * ground), not chosen by eye. These are the light-surface steps: the earlier
 * set was mixed for a near-black surface, and against white its gridline was
 * invisible and its bar labels were white-on-white.
 *
 *  - SERIES slots 1-3 (#4F5FF0, #C2410C, #0D9488), checked with `--pairs all`
 *    so slot 1 and slot 3 are compared too, not only neighbours: lightness
 *    band PASS, chroma floor PASS, CVD separation PASS (worst pair ΔE 13.7
 *    deutan), normal-vision PASS (worst ΔE 23.9), contrast PASS (all ≥ 3:1
 *    against white). Slot 1 is the product's own accent.
 *  - AGEING_SCALE: ordinal checks all PASS (monotone lightness, adjacent ΔL
 *    gaps ≥ 0.06, light end 2.98:1 against the surface, single hue, 0° spread).
 *  - RISK_STATUS is a status palette, deliberately outside the categorical
 *    gates: critical→high→medium is an ordered severity ramp, so adjacent
 *    steps are meant to be neighbouring hues and can never clear a
 *    categorical CVD gate. The check that does apply is contrast, and all five
 *    sit at or above 3.5:1 against white. Its relief is that severity is never
 *    carried by hue alone — every bar wears its value, the axis names the
 *    bucket, and the count row repeats both underneath.
 */

/** Ordered severity. Keys match the API's stockout risk classifications. */
export const RISK_STATUS: Record<string, string> = {
  CRITICAL: "#DC2626", // 4.83:1
  HIGH: "#EA580C", // 3.56:1
  MEDIUM: "#B45309", // 5.02:1
  HEALTHY: "#15803D", // 5.02:1
  UNAVAILABLE: "#64748B", // 4.76:1 — a neutral, because "not known" is not a severity
};

/** Categorical identity, in fixed slot order. Never cycle past the last slot. */
export const SERIES = {
  slot1: "#4F5FF0",
  slot2: "#C2410C",
  slot3: "#0D9488",
} as const;

/** Ordered magnitude, light → dark indigo, for ageing buckets. */
export const AGEING_SCALE = [
  "#818CF8",
  "#6366F1",
  "#4F46E5",
  "#3730A3",
] as const;

/** Chart chrome. Ticks and labels wear the app's text inks, never a series
 *  colour, so a figure is never mistaken for a category. */
export const CHART_INK = {
  grid: "#E9EBF5", // the app's --border: a hairline that reads as structure, not data
  axis: "#636985", // --foreground-subtle, 5.4:1
  label: "#171A2B", // --foreground, 17.2:1 — a direct label is a datum, so it is read first
  surface: "#FFFFFF",
} as const;

const TICK = { fontSize: 11, fill: CHART_INK.axis } as const;

/** Spread onto every `CartesianGrid`. A hairline, horizontal only. */
export const gridProps = {
  stroke: CHART_INK.grid,
  strokeDasharray: "0",
  vertical: false,
} as const;

/** Spread onto every `XAxis`. */
export const xAxisProps = {
  tick: TICK,
  tickLine: false,
  axisLine: { stroke: CHART_INK.grid },
} as const;

/**
 * Spread onto an `XAxis` whose categories are names rather than codes
 * (warehouses, suppliers). Recharts silently drops ticks that would collide,
 * so with labels like "Bengaluru Central Hub" only one of two bars ends up
 * labelled. `interval={0}` forces every category to show, and the formatter
 * clips the long ones; the full name stays in the tooltip.
 */
export const nameAxisProps = {
  ...xAxisProps,
  interval: 0,
  tickFormatter: (value: unknown) => {
    const text = String(value ?? "");
    return text.length > 16 ? `${text.slice(0, 15)}\u2026` : text;
  },
} as const;

/** Spread onto every `YAxis`. */
export const yAxisProps = {
  tick: TICK,
  tickLine: false,
  axisLine: false,
  width: 48,
} as const;

/** Spread onto every `Tooltip`. The hover cursor is a faint indigo wash, not a
 *  white one — on a white surface the old value drew nothing at all. */
export const tooltipProps = {
  cursor: { fill: "rgb(79 95 240 / 0.07)" },
  contentStyle: {
    borderRadius: 12,
    border: "1px solid #E9EBF5",
    background: "#FFFFFF",
    boxShadow:
      "0 0 0 1px rgb(70 84 160 / 0.06), 0 24px 56px -20px rgb(35 42 90 / 0.30), 0 4px 10px -4px rgb(35 42 90 / 0.12)",
    fontSize: 12,
    padding: "8px 10px",
  },
  labelStyle: { color: CHART_INK.label, fontWeight: 600, marginBottom: 2 },
  itemStyle: { color: "#4F556F", padding: 0 },
} as const;

/**
 * Spread onto every `Legend`. Recharts renders the legend at the inherited font
 * size, which made it compete with the data; this pins it to caption size.
 */
export const legendProps = {
  wrapperStyle: { fontSize: 11, color: CHART_INK.axis, paddingTop: 8 },
  iconSize: 9,
  iconType: "circle",
} as const;

/**
 * Indian digit grouping, matching the currency formatting used app-wide.
 * `Intl.NumberFormat` defaults to 3 fraction digits, which rendered a quantity
 * of 509.202 units on a bar label; axis ticks and bar labels round to whole
 * units, while tooltips and the data table keep two decimals.
 */
const axisFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const valueFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** Whole units, for axis ticks and direct bar labels. */
export function formatUnits(value: number | string): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  return axisFormat.format(n);
}

/** Up to two decimals, for tooltips and the data table. */
export function formatValue(value: number | string): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  return valueFormat.format(n);
}

/**
 * Direct labels are selective, not universal: a zero bar has no bar to label,
 * so printing "0" above empty categories is noise that competes with the
 * values that matter.
 */
export function formatBarLabel(value: number | string): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n === 0) return "";
  return axisFormat.format(n);
}

/** Shared empty state, so all charts fail the same way. */
export function ChartEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-(--border-strong) bg-(--surface-subtle) px-4 py-10 text-center text-xs text-(--foreground-subtle)">
      {children}
    </div>
  );
}

/** A labelled sub-plot, used to split measures that do not share a scale. */
export function ChartPane({
  label,
  height = 190,
  children,
}: {
  label: string;
  height?: number;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-(--foreground-muted)">
        {label}
      </p>
      <div style={{ height }} className="w-full">
        {children}
      </div>
    </div>
  );
}

export interface ChartTable {
  columns: readonly string[];
  rows: readonly (readonly (string | number)[])[];
}

/**
 * Wraps a chart with the accessible equivalent of its data.
 *
 * Every palette slot now clears 3:1 against the surface, but a chart still
 * owes a non-colour route to the same numbers: this toggle is that route, and
 * it serves screen-reader and forced-colours users, for whom the SVG is
 * opaque, as well as anyone who wants the figure rather than the shape.
 */
export function ChartFrame({
  ariaLabel,
  table,
  children,
}: {
  ariaLabel: string;
  table: ChartTable;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();

  return (
    <div>
      {showTable ? (
        <div id={tableId} className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{ariaLabel}</caption>
            <thead>
              <tr className="border-b border-(--border)">
                {table.columns.map((c) => (
                  <th
                    key={c}
                    scope="col"
                    className="py-1.5 pr-3 font-semibold text-(--foreground-muted)"
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr
                  key={`${String(row[0])}-${String(i)}`}
                  className="border-b border-(--border) last:border-0"
                >
                  {row.map((cell, j) => (
                    <td
                      key={`${String(j)}`}
                      className="py-1.5 pr-3 tabular-nums text-(--foreground-muted)"
                    >
                      {typeof cell === "number" ? formatValue(cell) : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div role="img" aria-label={ariaLabel}>
          {children}
        </div>
      )}

      <button
        type="button"
        aria-expanded={showTable}
        aria-controls={showTable ? tableId : undefined}
        onClick={() => setShowTable((v) => !v)}
        className="mt-2 rounded-md px-2 py-1 text-[11px] font-medium text-(--foreground-subtle) transition-colors hover:bg-(--surface-subtle) hover:text-(--foreground)"
      >
        {showTable ? "Show chart" : "Show data table"}
      </button>
    </div>
  );
}
