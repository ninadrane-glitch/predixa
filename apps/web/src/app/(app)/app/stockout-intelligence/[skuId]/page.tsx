"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type {
  StockoutRiskItem,
  StockoutSimulationResponse,
} from "@aii/shared";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  FlaskConical,
  RotateCcw,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { StockoutRiskBadge } from "@/components/intelligence/intelligence-badges";
import { StockoutProjectionChart } from "@/components/intelligence/stock-projection-chart";
import { ApiError, apiRequest } from "@/lib/api-client";

interface InboundOrderSummary {
  type: "PO" | "TRANSFER";
  number: string;
  warehouseCode: string;
  status: string;
  openQty: number;
  expectedDate: string | null;
}

export default function SkuStockoutDetailPage() {
  const params = useParams<{ skuId: string }>();
  const skuId = params.skuId;

  const [detail, setDetail] = useState<{
    sku: { id: string; skuCode: string; name: string };
    positions: StockoutRiskItem[];
    inboundOrders: InboundOrderSummary[];
  } | null>(null);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Hypothetical Simulator Form State
  const [dailyDemandOverride, setDailyDemandOverride] = useState("");
  const [demandGrowthPct, setDemandGrowthPct] = useState("");
  const [leadTimeOverride, setLeadTimeOverride] = useState("");
  const [safetyStockOverride, setSafetyStockOverride] = useState("");
  const [horizonOverride, setHorizonOverride] = useState("");
  const [hypotheticalInboundQty, setHypotheticalInboundQty] = useState("");
  const [hypotheticalInboundDate, setHypotheticalInboundDate] = useState("");
  const [simulating, setSimulating] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simulation, setSimulation] =
    useState<StockoutSimulationResponse | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await apiRequest<{
          sku: { id: string; skuCode: string; name: string };
          positions: StockoutRiskItem[];
          inboundOrders: InboundOrderSummary[];
        }>(`/stockout-intelligence/sku/${skuId}`);
        setDetail(res);
        if (res.positions.length > 0) {
          setSelectedWarehouseId(res.positions[0]!.warehouseId);
        }
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load SKU stockout projection.",
        );
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [skuId]);

  const activePosition = useMemo(() => {
    if (!detail) return null;
    return (
      detail.positions.find((p) => p.warehouseId === selectedWarehouseId) ??
      detail.positions[0] ??
      null
    );
  }, [detail, selectedWarehouseId]);

  async function handleRunSimulation(e: FormEvent) {
    e.preventDefault();
    if (!activePosition) return;
    setSimulating(true);
    setSimError(null);
    try {
      const payload: Record<string, unknown> = {
        skuId,
        warehouseId: activePosition.warehouseId,
      };
      if (dailyDemandOverride.trim() !== "") {
        payload.dailyDemandOverride = Number(dailyDemandOverride);
      }
      if (demandGrowthPct.trim() !== "") {
        payload.demandGrowthPct = Number(demandGrowthPct);
      }
      if (leadTimeOverride.trim() !== "") {
        payload.supplierLeadTimeDaysOverride = Number(leadTimeOverride);
      }
      if (safetyStockOverride.trim() !== "") {
        payload.safetyStockDaysOverride = Number(safetyStockOverride);
      }
      if (horizonOverride.trim() !== "") {
        payload.planningHorizonDaysOverride = Number(horizonOverride);
      }
      if (hypotheticalInboundQty.trim() !== "") {
        payload.hypotheticalInboundQty = Number(hypotheticalInboundQty);
      }
      if (hypotheticalInboundDate.trim() !== "") {
        payload.hypotheticalInboundDate = hypotheticalInboundDate.trim();
      }

      const res = await apiRequest<StockoutSimulationResponse>(
        "/stockout-intelligence/simulate",
        {
          method: "POST",
          body: payload,
        },
      );
      setSimulation(res);
    } catch (err) {
      setSimError(
        err instanceof ApiError
          ? err.message
          : "Failed to simulate hypothetical scenario.",
      );
    } finally {
      setSimulating(false);
    }
  }

  function handleResetSimulation() {
    setDailyDemandOverride("");
    setDemandGrowthPct("");
    setLeadTimeOverride("");
    setSafetyStockOverride("");
    setHorizonOverride("");
    setHypotheticalInboundQty("");
    setHypotheticalInboundDate("");
    setSimulation(null);
    setSimError(null);
  }

  if (loading) {
    return (
      <p className="text-sm text-(--foreground-subtle)">
        Loading SKU stockout analysis &amp; scenario simulator...
      </p>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-3">
        <Link
          href="/app/stockout-intelligence"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-(--accent-primary)"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Stockout Intelligence
        </Link>
        <p className="text-sm text-rose-400">{error ?? "SKU not found."}</p>
      </div>
    );
  }

  const chartBaseline =
    simulation?.baseline.curve ?? activePosition?.projectedCurve ?? [];
  const chartSimulated = simulation?.simulated.curve ?? null;
  const chartRop =
    simulation?.simulated.reorderPointQty ??
    activePosition?.reorderPointQty ??
    null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/app/stockout-intelligence"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Stockout Intelligence
        </Link>
        <Link
          href={`/app/forecasting/${detail.sku.id}`}
          className="rounded-lg border border-(--border) bg-(--surface) px-3 py-1.5 text-xs font-medium text-(--foreground) hover:bg-(--surface-subtle) transition-colors duration-150"
        >
          View Demand Forecast &amp; WAPE History →
        </Link>
      </div>

      <PageHeader
        title={`${detail.sku.skuCode} — ${detail.sku.name}`}
        description="Warehouse-level time-phased projection, confirmed inbound schedule, data quality warnings, and hypothetical scenario simulator."
      />

      {detail.positions.length === 0 ? (
        <div className="rounded-xl border border-(--border) bg-(--surface) p-6 text-sm text-(--foreground-muted)">
          No calculated stockout snapshots found for this SKU yet. Run the
          forecasting and stockout check from{" "}
          <Link
            href="/app/stockout-intelligence"
            className="font-medium text-emerald-400 underline"
          >
            Stockout Intelligence
          </Link>
          .
        </div>
      ) : (
        <>
          {/* Warehouse Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {detail.positions.map((pos) => (
              <button
                key={pos.warehouseId}
                type="button"
                onClick={() => {
                  setSelectedWarehouseId(pos.warehouseId);
                  setSimulation(null);
                }}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  pos.warehouseId === activePosition?.warehouseId
                    ? "border-(--accent-primary) bg-(--accent-primary-soft) text-(--accent-primary)"
                    : "border-(--border) bg-(--surface) text-(--foreground-muted) hover:bg-(--surface-subtle)"
                }`}
              >
                <span className="font-mono font-semibold">
                  {pos.warehouseCode}
                </span>
                <StockoutRiskBadge label={pos.riskLabel} />
              </button>
            ))}
          </div>

          {activePosition ? (
            <>
              {/* Metrics Overview */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-(--foreground-subtle)">
                      Current Risk Classification
                    </span>
                    <StockoutRiskBadge label={activePosition.riskLabel} />
                  </div>
                  <p className="mt-2 text-xs text-(--foreground-muted)">
                    {activePosition.thresholdExplanation}
                  </p>
                </div>

                <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
                  <div className="text-xs text-(--foreground-subtle)">
                    Available vs Eligible Inbound
                  </div>
                  <div className="mt-1.5 text-[24px] font-semibold leading-none tracking-tight tabular-nums text-(--foreground)">
                    {activePosition.availableQty ?? "—"} units
                  </div>
                  <div className="mt-1 text-xs text-(--foreground-muted)">
                    Confirmed Inbound: +{activePosition.eligibleInboundQty}{" "}
                    units
                  </div>
                </div>

                <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
                  <div className="text-xs text-(--foreground-subtle)">
                    Simple Cover vs Time-Phased Date
                  </div>
                  <div className="mt-1 text-sm font-semibold text-(--foreground)">
                    Simple Cover:{" "}
                    {activePosition.simpleStockCoverDays !== null
                      ? `${activePosition.simpleStockCoverDays.toFixed(1)} days`
                      : "Unavailable"}
                  </div>
                  <div
                    className={`mt-1 text-xs font-medium ${
                      activePosition.timePhasedStockoutDate
                        ? "text-rose-400"
                        : "text-(--accent-primary)"
                    }`}
                  >
                    Time-Phased:{" "}
                    {activePosition.timePhasedStockoutDate
                      ? `${activePosition.timePhasedStockoutDate} (${String(activePosition.daysUntilStockout ?? 0)}d)`
                      : `Clear (${String(activePosition.planningHorizonDays)}d)`}
                  </div>
                </div>

                <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
                  <div className="text-xs text-(--foreground-subtle)">
                    Planning Thresholds &amp; Sources
                  </div>
                  <div className="mt-1 text-xs text-(--foreground)">
                    Demand:{" "}
                    <strong>
                      {activePosition.forecastDailyDemand !== null
                        ? `${activePosition.forecastDailyDemand.toFixed(2)}/d`
                        : "—"}
                    </strong>{" "}
                    ({activePosition.forecastMethod})
                  </div>
                  <div className="mt-0.5 text-xs text-(--foreground-muted)">
                    Lead Time:{" "}
                    {activePosition.supplierLeadTimeDays !== null
                      ? `${String(activePosition.supplierLeadTimeDays)}d`
                      : "Missing"}{" "}
                    · ROP:{" "}
                    {activePosition.reorderPointQty !== null
                      ? activePosition.reorderPointQty.toFixed(1)
                      : "—"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-(--foreground-subtle)">
                    Inv: {activePosition.latestInventoryAt?.slice(0, 10) ?? "—"}{" "}
                    · Sales: {activePosition.latestSalesDate ?? "—"}
                  </div>
                </div>
              </div>

              {/* Warnings */}
              {activePosition.warnings.length > 0 ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
                  <h2 className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                    <AlertTriangle className="h-4 w-4" />
                    Data Quality &amp; Planning Warnings
                  </h2>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-400">
                    {activePosition.warnings.map((w, idx) => (
                      <li key={`${w.code}-${String(idx)}`}>
                        <span className="font-mono font-semibold">{w.code}</span>
                        : {w.message}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* Time-Phased Stock Projection Chart */}
              <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-(--foreground)">
                      Projected Inventory Trajectory ({activePosition.warehouseCode})
                    </h2>
                    <p className="text-xs text-(--foreground-subtle)">
                      Models daily net consumption against confirmed eligible receipts by date and overlays the Reorder Point (ROP).
                    </p>
                  </div>
                  {simulation ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-blue-400">
                      Overlaying Hypothetical Scenario (Unsaved)
                    </span>
                  ) : null}
                </div>
                <StockoutProjectionChart
                  baselineCurve={chartBaseline}
                  simulatedCurve={chartSimulated}
                  reorderPointQty={chartRop}
                />
              </div>

              {/* Hypothetical Scenario Simulator */}
              <div className="rounded-xl border-2 border-dashed border-blue-500/30 bg-blue-500/10 p-5">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <FlaskConical className="h-4 w-4 text-blue-400" />
                      <h2 className="text-sm font-semibold text-(--foreground)">
                        Hypothetical Scenario Simulator
                      </h2>
                      <span
                        data-testid="hypothetical-badge"
                        className="rounded-full border border-blue-500/40 bg-blue-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-blue-400"
                      >
                        Hypothetical Scenario — Not Saved to Actuals
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-(--foreground-muted)">
                      Test demand spikes, supplier lead-time delays, safety stock buffers, or a planned replenishment order. Results are computed ephemerally and never written to database records.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetSimulation}
                    className="inline-flex items-center gap-1 rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs font-medium text-(--foreground-muted) hover:bg-(--surface-subtle) transition-colors duration-150"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                </div>

                {simError ? (
                  <div
                    role="alert"
                    className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{simError}</span>
                  </div>
                ) : null}

                <form
                  onSubmit={(e) => void handleRunSimulation(e)}
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <div>
                    <label
                      htmlFor="sim-demand-override"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Daily Demand Override (units/day)
                    </label>
                    <input
                      id="sim-demand-override"
                      type="number"
                      step="0.01"
                      min={0}
                      placeholder={
                        activePosition.forecastDailyDemand !== null
                          ? String(activePosition.forecastDailyDemand)
                          : "e.g. 15"
                      }
                      value={dailyDemandOverride}
                      onChange={(e) => setDailyDemandOverride(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sim-growth-pct"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Demand Growth / Shock (%)
                    </label>
                    <input
                      id="sim-growth-pct"
                      type="number"
                      step="1"
                      min={-100}
                      max={1000}
                      placeholder="e.g. 25"
                      value={demandGrowthPct}
                      onChange={(e) => setDemandGrowthPct(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sim-lead-time"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Supplier Lead Time Override (days)
                    </label>
                    <input
                      id="sim-lead-time"
                      type="number"
                      min={0}
                      max={365}
                      placeholder={
                        activePosition.supplierLeadTimeDays !== null
                          ? String(activePosition.supplierLeadTimeDays)
                          : "e.g. 14"
                      }
                      value={leadTimeOverride}
                      onChange={(e) => setLeadTimeOverride(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sim-safety-days"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Safety Stock Override (days)
                    </label>
                    <input
                      id="sim-safety-days"
                      type="number"
                      min={0}
                      max={180}
                      placeholder="e.g. 7"
                      value={safetyStockOverride}
                      onChange={(e) => setSafetyStockOverride(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sim-horizon"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Planning Horizon Override (days)
                    </label>
                    <input
                      id="sim-horizon"
                      type="number"
                      min={7}
                      max={180}
                      placeholder={String(activePosition.planningHorizonDays)}
                      value={horizonOverride}
                      onChange={(e) => setHorizonOverride(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sim-inbound-qty"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Hypothetical Replenishment Qty
                    </label>
                    <input
                      id="sim-inbound-qty"
                      type="number"
                      min={0}
                      placeholder="e.g. 150"
                      value={hypotheticalInboundQty}
                      onChange={(e) =>
                        setHypotheticalInboundQty(e.target.value)
                      }
                      className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sim-inbound-date"
                      className="block text-[11px] font-medium text-(--foreground-muted)"
                    >
                      Hypothetical Receipt Date
                    </label>
                    <input
                      id="sim-inbound-date"
                      type="date"
                      value={hypotheticalInboundDate}
                      onChange={(e) =>
                        setHypotheticalInboundDate(e.target.value)
                      }
                      className="mt-1 w-full rounded-lg border border-(--border) bg-(--surface) px-2.5 py-1.5 text-xs text-(--foreground)"
                    />
                  </div>

                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={simulating}
                      className="w-full rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors duration-150"
                    >
                      {simulating
                        ? "Simulating..."
                        : "Run Hypothetical Simulation"}
                    </button>
                  </div>
                </form>

                {simulation ? (
                  <div className="mt-4 grid gap-3 rounded-lg border border-blue-500/30 bg-(--surface) p-4 text-xs sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-(--foreground-muted)">
                          Baseline Actual Position
                        </span>
                        <StockoutRiskBadge label={simulation.baseline.riskLabel} />
                      </div>
                      <div className="mt-2 space-y-1 text-(--foreground-muted)">
                        <div>
                          Daily Demand:{" "}
                          {simulation.baseline.forecastDailyDemand !== null
                            ? simulation.baseline.forecastDailyDemand.toFixed(2)
                            : "—"}
                        </div>
                        <div>
                          Simple Cover:{" "}
                          {simulation.baseline.simpleStockCoverDays !== null
                            ? `${simulation.baseline.simpleStockCoverDays.toFixed(1)}d`
                            : "—"}
                        </div>
                        <div>
                          Time-Phased Stockout:{" "}
                          {simulation.baseline.timePhasedStockoutDate ??
                            "None within horizon"}
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-(--border) pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-blue-400">
                          Hypothetical Simulated Result
                        </span>
                        <StockoutRiskBadge label={simulation.simulated.riskLabel} />
                      </div>
                      <div className="mt-2 space-y-1 text-(--foreground-muted)">
                        <div>
                          Daily Demand:{" "}
                          {simulation.simulated.forecastDailyDemand !== null
                            ? simulation.simulated.forecastDailyDemand.toFixed(2)
                            : "—"}
                        </div>
                        <div>
                          Simple Cover:{" "}
                          {simulation.simulated.simpleStockCoverDays !== null
                            ? `${simulation.simulated.simpleStockCoverDays.toFixed(1)}d`
                            : "—"}
                        </div>
                        <div>
                          Time-Phased Stockout:{" "}
                          {simulation.simulated.timePhasedStockoutDate ??
                            "None within horizon"}
                        </div>
                        <div className="text-[11px] text-(--foreground-subtle)">
                          {simulation.simulated.thresholdExplanation}
                        </div>
                        <div className="text-[11px] font-medium text-blue-400">
                          {simulation.persistenceNotice}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Inbound Purchase Orders & Transfers */}
              <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
                <h2 className="text-sm font-semibold text-(--foreground)">
                  Inbound Purchase Orders &amp; Transfers
                </h2>
                <p className="mb-3 text-xs text-(--foreground-subtle)">
                  Only confirmed/in-transit receipts (`CONFIRMED`, `PARTIALLY_RECEIVED`, `IN_TRANSIT`) count as eligible inbound in time-phased curves; unconfirmed drafts remain excluded.
                </p>
                {detail.inboundOrders.length === 0 ? (
                  <p className="text-xs text-(--foreground-subtle)">
                    No purchase orders or transfers recorded for this SKU.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-left text-xs">
                      <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                        <tr>
                          <th className="py-2 pr-4">Type</th>
                          <th className="py-2 pr-4">Number</th>
                          <th className="py-2 pr-4">Warehouse</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 pr-4 text-right">Open Qty</th>
                          <th className="py-2">Expected Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-(--border)">
                        {detail.inboundOrders.map((ord) => (
                          <tr key={`${ord.type}-${ord.number}`}>
                            <td className="py-2 pr-4 font-medium">
                              {ord.type}
                            </td>
                            <td className="py-2 pr-4 font-mono">{ord.number}</td>
                            <td className="py-2 pr-4 font-mono">
                              {ord.warehouseCode}
                            </td>
                            <td className="py-2 pr-4">{ord.status}</td>
                            <td className="py-2 pr-4 text-right font-medium">
                              {ord.openQty}
                            </td>
                            <td className="py-2 text-(--foreground-muted)">
                              {ord.expectedDate ?? "Unscheduled"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
