"use client";

import type { ExcessDashboardSummary } from "@aii/shared";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AGEING_SCALE,
  ChartEmpty,
  ChartFrame,
  ChartPane,
  CHART_INK,
  RISK_STATUS,
  SERIES,
  formatBarLabel,
  formatUnits,
  formatValue,
  gridProps,
  legendProps,
  tooltipProps,
  xAxisProps,
  yAxisProps,
} from "./chart-theme";

export function ExcessAgeingChart({
  buckets,
}: {
  buckets: ExcessDashboardSummary["ageingBuckets"];
}) {
  if (buckets.every((b) => b.positionCount === 0)) {
    return (
      <ChartEmpty>
        Run excess analysis to compute inventory ageing distribution.
      </ChartEmpty>
    );
  }

  return (
    <ChartFrame
      ariaLabel="Inventory ageing distribution by bucket"
      table={{
        columns: ["Age bucket", "Units", "SKU-warehouse positions"],
        rows: buckets.map((b) => [b.bucket, b.units, b.positionCount]),
      }}
    >
      {/*
        Units and position counts were drawn as two series on one axis, where a
        four-figure unit bar flattened every count bar to the baseline. They are
        separate measures, so they get separate panes.

        Ageing is ordered magnitude, not identity, so the bars take a single-hue
        light-to-dark ramp that moves with the bucket rather than arbitrary
        categorical hues. Buckets past the ramp (for example UNKNOWN) stay grey:
        they are not a point on the scale.
      */}
      <div className="grid gap-4 sm:grid-cols-2">
        <ChartPane label="Units in bucket">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={buckets} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="bucket" {...xAxisProps} />
              <YAxis {...yAxisProps} tickFormatter={formatUnits} />
              <Tooltip {...tooltipProps} formatter={(v) => formatValue(v as number)} />
              <Bar dataKey="units" name="Units" radius={[4, 4, 0, 0]} maxBarSize={48}>
                <LabelList
                  dataKey="units"
                  position="top"
                  fontSize={11}
                  fill={CHART_INK.label}
                  formatter={(v: number) => formatBarLabel(v)}
                />
                {buckets.map((b, i) => (
                  <Cell
                    key={b.bucket}
                    fill={AGEING_SCALE[i] ?? RISK_STATUS.UNAVAILABLE}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPane>

        <ChartPane label="SKU-warehouse positions">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={buckets} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="bucket" {...xAxisProps} />
              <YAxis allowDecimals={false} {...yAxisProps} tickFormatter={formatUnits} />
              <Tooltip {...tooltipProps} formatter={(v) => formatValue(v as number)} />
              <Bar
                dataKey="positionCount"
                name="Positions"
                radius={[4, 4, 0, 0]}
                maxBarSize={48}
              >
                <LabelList
                  dataKey="positionCount"
                  position="top"
                  fontSize={11}
                  fill={CHART_INK.label}
                  formatter={(v: number) => formatBarLabel(v)}
                />
                {buckets.map((b, i) => (
                  <Cell
                    key={b.bucket}
                    fill={AGEING_SCALE[i] ?? RISK_STATUS.UNAVAILABLE}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPane>
      </div>
    </ChartFrame>
  );
}

export function ExcessWarehouseChart({
  warehouses,
}: {
  warehouses: ExcessDashboardSummary["warehouseBreakdown"];
}) {
  if (warehouses.length === 0) {
    return <ChartEmpty>No warehouse excess data available.</ChartEmpty>;
  }

  const data = warehouses.map((w) => ({
    warehouse: w.warehouseCode,
    excessUnits: w.excessUnits,
    slowMoving: w.slowMovingCount,
    nonMoving: w.nonMovingCount,
  }));

  return (
    <ChartFrame
      ariaLabel="Excess units and slow or non-moving SKU counts per warehouse"
      table={{
        columns: ["Warehouse", "Excess units", "Slow-moving SKUs", "Non-moving SKUs"],
        rows: data.map((d) => [
          d.warehouse,
          d.excessUnits,
          d.slowMoving,
          d.nonMoving,
        ]),
      }}
    >
      {/*
        Excess units sit in the hundreds while the two SKU counts are single
        digits; on a shared axis the counts disappeared entirely and their
        legend entries pointed at bars nobody could see. Units get their own
        pane; the two counts share a pane because they are the same measure.
      */}
      <div className="grid gap-4 sm:grid-cols-2">
        <ChartPane label="Excess units">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="warehouse" {...xAxisProps} />
              <YAxis {...yAxisProps} tickFormatter={formatUnits} />
              <Tooltip {...tooltipProps} formatter={(v) => formatValue(v as number)} />
              <Bar
                dataKey="excessUnits"
                name="Excess units"
                fill={SERIES.slot2}
                radius={[4, 4, 0, 0]}
                maxBarSize={48}
              >
                <LabelList
                  dataKey="excessUnits"
                  position="top"
                  fontSize={11}
                  fill={CHART_INK.label}
                  formatter={(v: number) => formatBarLabel(v)}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPane>

        <ChartPane label="SKU counts">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="warehouse" {...xAxisProps} />
              <YAxis allowDecimals={false} {...yAxisProps} tickFormatter={formatUnits} />
              <Tooltip {...tooltipProps} formatter={(v) => formatValue(v as number)} />
              <Legend {...legendProps} />
              <Bar
                dataKey="slowMoving"
                name="Slow-moving"
                fill={SERIES.slot1}
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
              <Bar
                dataKey="nonMoving"
                name="Non-moving"
                fill={SERIES.slot3}
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartPane>
      </div>
    </ChartFrame>
  );
}
