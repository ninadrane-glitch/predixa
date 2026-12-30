"use client";

import type {
  CleanDemandDayEntry,
  StockoutProjectionPoint,
} from "@aii/shared";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartEmpty,
  SERIES,
  RISK_STATUS,
  formatUnits,
  gridProps,
  legendProps,
  tooltipProps,
  xAxisProps,
  yAxisProps,
} from "./chart-theme";

export function DemandHistoryChart({
  data,
}: {
  data: CleanDemandDayEntry[];
}) {
  if (data.length === 0) {
    return (
      <ChartEmpty>
        No recorded historical sales observations to plot.
      </ChartEmpty>
    );
  }

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="date" {...xAxisProps} />
          <YAxis {...yAxisProps} tickFormatter={formatUnits} />
          <Tooltip {...tooltipProps} formatter={(v) => formatUnits(v as number)} />
          <Legend {...legendProps} />
          <Bar
            dataKey="grossUnits"
            name="Gross Units Sold"
            fill={SERIES.slot1}
            radius={[3, 3, 0, 0]}
          />
          <Bar
            dataKey="returnedUnits"
            name="Returns"
            fill={RISK_STATUS.CRITICAL}
            radius={[3, 3, 0, 0]}
          />
          <Line
            type="monotone"
            dataKey="netUnits"
            name="Net Demand"
            stroke={SERIES.slot3}
            strokeWidth={2}
            dot={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StockoutProjectionChart({
  baselineCurve,
  simulatedCurve,
  reorderPointQty,
}: {
  baselineCurve: StockoutProjectionPoint[];
  simulatedCurve?: StockoutProjectionPoint[] | null;
  reorderPointQty: number | null;
}) {
  if (baselineCurve.length === 0) {
    return (
      <ChartEmpty>
        Time-phased projection unavailable without valid stock and demand history.
      </ChartEmpty>
    );
  }

  const merged = baselineCurve.map((pt, idx) => ({
    date: pt.date,
    baselineQty: pt.projectedAvailableQty,
    inboundQty: pt.inboundDeliveredQty,
    simulatedQty:
      simulatedCurve && simulatedCurve[idx]
        ? simulatedCurve[idx]!.projectedAvailableQty
        : undefined,
  }));

  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={merged}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="date" {...xAxisProps} />
          <YAxis {...yAxisProps} tickFormatter={formatUnits} />
          <Tooltip {...tooltipProps} formatter={(v) => formatUnits(v as number)} />
          <Legend {...legendProps} />
          <ReferenceLine y={0} stroke={RISK_STATUS.CRITICAL} strokeDasharray="4 4" />
          {reorderPointQty !== null ? (
            <ReferenceLine
              y={reorderPointQty}
              stroke={RISK_STATUS.MEDIUM}
              strokeDasharray="3 3"
              label={{
                value: `ROP (${String(reorderPointQty)})`,
                position: "insideTopRight",
                fontSize: 11,
                fill: "#666666",
              }}
            />
          ) : null}
          <Line
            type="monotone"
            dataKey="baselineQty"
            name="Actual Projected Available"
            stroke={SERIES.slot1}
            strokeWidth={2.5}
            dot={false}
          />
          {simulatedCurve && simulatedCurve.length > 0 ? (
            <Line
              type="monotone"
              dataKey="simulatedQty"
              name="Hypothetical Scenario Available"
              stroke={SERIES.slot3}
              strokeDasharray="5 5"
              strokeWidth={2}
              dot={false}
            />
          ) : null}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
