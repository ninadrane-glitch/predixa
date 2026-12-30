"use client";

import type { WarehouseDashboardCard } from "@aii/shared";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartEmpty,
  ChartFrame,
  ChartPane,
  RISK_STATUS,
  SERIES,
  formatUnits,
  formatValue,
  gridProps,
  legendProps,
  tooltipProps,
  xAxisProps,
  yAxisProps,
} from "../intelligence/chart-theme";

export function WarehouseDashboardChart({
  warehouses,
}: {
  warehouses: WarehouseDashboardCard[];
}) {
  if (warehouses.length === 0) {
    return <ChartEmpty>No active warehouses configured to plot.</ChartEmpty>;
  }

  const data = warehouses.map((w) => ({
    warehouse: w.warehouseCode,
    availableUnits: w.availableUnits,
    surplusUnits: w.transferableSurplusUnits,
    criticalSkus: w.criticalSkuCount,
    excessSkus: w.excessSkuCount,
  }));

  return (
    <ChartFrame
      ariaLabel="Warehouse stock position: available and transferable surplus units, and critical and excess SKU counts"
      table={{
        columns: [
          "Warehouse",
          "Available units",
          "Transferable surplus",
          "Critical SKUs",
          "Excess SKUs",
        ],
        rows: data.map((d) => [
          d.warehouse,
          d.availableUnits,
          d.surplusUnits,
          d.criticalSkus,
          d.excessSkus,
        ]),
      }}
    >
      {/*
        Four series shared one axis: two unit measures in the thousands and two
        SKU counts in single digits. The counts were drawn flat against the
        baseline and unreadable. Grouped by measure instead — units with units,
        counts with counts — so each pane has one scale and both are legible.
      */}
      <div className="grid gap-4 sm:grid-cols-2">
        <ChartPane label="Units">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="warehouse" {...xAxisProps} />
              <YAxis {...yAxisProps} tickFormatter={formatUnits} />
              <Tooltip {...tooltipProps} formatter={(v) => formatValue(v as number)} />
              <Legend {...legendProps} />
              <Bar
                dataKey="availableUnits"
                name="Available"
                fill={SERIES.slot1}
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
              <Bar
                dataKey="surplusUnits"
                name="Transferable surplus"
                fill={SERIES.slot3}
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartPane>

        <ChartPane label="SKU counts">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="warehouse" {...xAxisProps} />
              <YAxis allowDecimals={false} {...yAxisProps} tickFormatter={formatUnits} />
              <Tooltip {...tooltipProps} formatter={(v) => formatValue(v as number)} />
              <Legend {...legendProps} />
              <Bar
                dataKey="criticalSkus"
                name="Critical"
                fill={RISK_STATUS.CRITICAL}
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
              <Bar
                dataKey="excessSkus"
                name="Excess"
                fill={SERIES.slot2}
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
