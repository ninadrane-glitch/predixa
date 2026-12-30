"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type {
  CleanDemandDayEntry,
  DemandForecastItem,
  ForecastAccuracyItem,
} from "@aii/shared";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import {
  AccuracyStatusBadge,
  ForecastConfidenceBadge,
} from "@/components/intelligence/intelligence-badges";
import { DemandHistoryChart } from "@/components/intelligence/stock-projection-chart";
import { ApiError, apiRequest } from "@/lib/api-client";

export default function SkuForecastDetailPage() {
  const params = useParams<{ skuId: string }>();
  const skuId = params.skuId;

  const [detail, setDetail] = useState<{
    sku: { id: string; skuCode: string; name: string };
    forecasts: DemandForecastItem[];
    accuracies: ForecastAccuracyItem[];
    dailySeries: CleanDemandDayEntry[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const res = await apiRequest<{
          sku: { id: string; skuCode: string; name: string };
          forecasts: DemandForecastItem[];
          accuracies: ForecastAccuracyItem[];
          dailySeries: CleanDemandDayEntry[];
        }>(`/forecasting/sku/${skuId}`);
        setDetail(res);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load SKU forecast details.",
        );
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [skuId]);

  if (loading) {
    return <p className="text-sm text-(--foreground-subtle)">Loading SKU demand history...</p>;
  }
  if (error || !detail) {
    return (
      <div className="space-y-3">
        <Link
          href="/app/forecasting"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-(--accent-primary)"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Demand Forecasting
        </Link>
        <p className="text-sm text-rose-400">{error ?? "SKU not found."}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/app/forecasting"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Demand Forecasting
        </Link>
        <Link
          href={`/app/stockout-intelligence/${detail.sku.id}`}
          className="rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
        >
          Open Stockout Projection &amp; Simulator →
        </Link>
      </div>

      <PageHeader
        title={`${detail.sku.skuCode} — ${detail.sku.name}`}
        description="SKU-level and warehouse-level moving-average forecasts, return deductions, stockout-suppressed dates, and WAPE backtest accuracy."
      />

      <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
        <h2 className="mb-3 text-sm font-semibold text-(--foreground)">
          Historical Daily Demand, Returns &amp; Net Consumption
        </h2>
        <DemandHistoryChart data={detail.dailySeries} />
      </div>

      <div className="space-y-3 rounded-xl border border-(--border) bg-(--surface) p-5">
        <h2 className="text-sm font-semibold text-(--foreground)">
          SKU &amp; Warehouse Forecast Breakdown
        </h2>
        <div className="overflow-x-auto rounded-lg border border-(--border)">
          <table className="min-w-full divide-y divide-(--border) text-xs">
            <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
              <tr>
                <th className="px-3 py-2 font-medium">Scope</th>
                <th className="px-3 py-2 font-medium">Method &amp; Source Dates</th>
                <th className="px-3 py-2 font-medium">Daily Rate</th>
                <th className="px-3 py-2 font-medium">7 / 15 / 30 / 60 / 90d</th>
                <th className="px-3 py-2 font-medium">Gross / Ret / Suppressed</th>
                <th className="px-3 py-2 font-medium">Status &amp; Warnings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-(--border) bg-(--surface)">
              {detail.forecasts.map((f) => (
                <tr key={f.id}>
                  <td className="px-3 py-2.5 font-medium text-(--foreground)">
                    {f.warehouseCode ?? "SKU Aggregate"}
                  </td>
                  <td className="px-3 py-2.5 text-(--foreground-muted)">
                    <span className="font-mono">{f.methodCode}</span>
                    <div className="text-[11px] text-(--foreground-subtle)">
                      {f.windowStartDate ?? "—"} .. {f.windowEndDate ?? "—"} (
                      {f.historyDaysUsed}d)
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono font-semibold text-(--foreground)">
                    {f.expectedDailyQty ?? "UNAVAILABLE"}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-(--foreground-muted)">
                    {[f.proj7d, f.proj15d, f.proj30d, f.proj60d, f.proj90d]
                      .map((n) => (n === null ? "—" : String(n)))
                      .join(" / ")}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-(--foreground-muted)">
                    {f.grossUnitsSold ?? "—"} / {f.returnedUnits ?? "—"} /{" "}
                    {f.stockoutSuppressedDays}d
                  </td>
                  <td className="px-3 py-2.5">
                    <ForecastConfidenceBadge status={f.confidenceStatus} />
                    {f.warnings.map((w, idx) => (
                      <div
                        key={idx}
                        className="mt-1 flex items-start gap-1 text-[11px] text-amber-400"
                      >
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                        <span>{w.message}</span>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-(--border) bg-(--surface) p-5">
        <h2 className="text-sm font-semibold text-(--foreground)">
          WAPE Accuracy Evaluations
        </h2>
        <div className="overflow-x-auto rounded-lg border border-(--border)">
          <table className="min-w-full divide-y divide-(--border) text-xs">
            <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
              <tr>
                <th className="px-3 py-2 font-medium">Period</th>
                <th className="px-3 py-2 font-medium">Method</th>
                <th className="px-3 py-2 font-medium">Forecasted / Actual</th>
                <th className="px-3 py-2 font-medium">WAPE</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Explanation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-(--border) bg-(--surface)">
              {detail.accuracies.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2 font-mono text-(--foreground-muted)">
                    {a.periodStart} .. {a.periodEnd}
                  </td>
                  <td className="px-3 py-2 font-mono text-(--foreground)">
                    {a.methodCode}
                  </td>
                  <td className="px-3 py-2 font-mono text-(--foreground-muted)">
                    {a.forecastedQty} / {a.actualQty}
                  </td>
                  <td className="px-3 py-2 font-mono font-semibold text-(--foreground)">
                    {a.wape === null ? "N/A" : `${String(a.wape)}%`}
                  </td>
                  <td className="px-3 py-2">
                    <AccuracyStatusBadge status={a.status} />
                  </td>
                  <td className="px-3 py-2 text-(--foreground-muted)">{a.explanation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
