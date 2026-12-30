"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  Info,
} from "lucide-react";
import type { DataReadinessSummary, ReadinessLevel } from "@aii/shared";

const LEVEL_TEXT: Record<ReadinessLevel, string> = {
  READY: "text-emerald-400",
  PARTIAL: "text-amber-400",
  MISSING: "text-rose-400",
};

function LevelIcon({ level }: { level: ReadinessLevel }) {
  if (level === "READY") {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />;
  }
  if (level === "PARTIAL") {
    return <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />;
  }
  return <CircleDashed className="h-4 w-4 shrink-0 text-rose-400" />;
}

function describeAge(hours: number | null): string {
  if (hours === null) return "never";
  if (hours < 1) return "just now";
  if (hours < 24) return `${String(hours)}h ago`;
  return `${String(Math.floor(hours / 24))}d ago`;
}

/**
 * "What do I still need?" — the first thing an operator should see when the
 * app looks empty. Every line states what is actually in the database, so a
 * blank dashboard is explained rather than mistaken for a broken page.
 */
export function DataReadinessPanel({
  readiness,
  compact = false,
}: {
  readiness: DataReadinessSummary;
  compact?: boolean;
}) {
  const { stock, sales, masters, calculations, blockers } = readiness;

  const rows: Array<{
    label: string;
    level: ReadinessLevel;
    detail: string;
  }> = [
    {
      label: "Products & places",
      level: masters.level,
      detail:
        masters.skuCount === 0
          ? "No SKU list uploaded"
          : `${String(masters.skuCount)} products · ${String(masters.warehouseCount)} warehouses · ${String(masters.supplierCount)} suppliers`,
    },
    {
      label: "Stock on hand",
      level: stock.level,
      detail:
        stock.positionCount === 0
          ? "No stock uploaded"
          : `${String(stock.positionCount)} positions across ${String(stock.warehouseCount)} warehouses · updated ${describeAge(stock.snapshotAgeHours)}${
              stock.openConflictCount > 0
                ? ` · ${String(stock.openConflictCount)} excluded by source conflicts`
                : ""
            }`,
    },
    {
      label: "Sales history",
      level: sales.level,
      detail:
        sales.skusWithSales === 0
          ? "No sales history uploaded — forecasting and inventory health cannot run"
          : `${String(sales.daysSpanned ?? 0)} days · ${String(sales.skusWithSales)} of ${String(sales.totalActiveSkus)} products covered`,
    },
    {
      label: "Calculations",
      level: calculations.level,
      detail: calculations.isStale
        ? (calculations.staleReason ?? "Out of date")
        : `Last run ${
            calculations.lastRunAt
              ? new Date(calculations.lastRunAt).toLocaleString()
              : "never"
          }`,
    },
  ];

  const headline =
    readiness.overall === "READY"
      ? "Your data is complete"
      : readiness.overall === "MISSING"
        ? "Predixa needs your data before it can answer anything"
        : "Some answers are limited by missing data";

  return (
    <section
      aria-labelledby="data-readiness-heading"
      className="rounded-xl border border-(--border) bg-(--surface) p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="data-readiness-heading"
            className="text-base font-semibold text-(--foreground)"
          >
            {headline}
          </h2>
          <p className="mt-0.5 text-xs text-(--foreground-subtle)">
            Figures are withheld rather than guessed when an input is missing,
            so an empty panel below always has a reason listed here.
          </p>
        </div>
        <span
          className={`rounded-lg border border-(--border) px-2.5 py-1 text-xs font-semibold ${LEVEL_TEXT[readiness.overall]}`}
        >
          {readiness.canForecast ? "Forecasting on" : "Forecasting off"}
        </span>
      </div>

      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {rows.map((row) => (
          <li
            key={row.label}
            className="flex items-start gap-2.5 rounded-lg border border-(--border) bg-(--surface-subtle) px-3 py-2.5"
          >
            <span className="mt-0.5">
              <LevelIcon level={row.level} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-(--foreground)">
                {row.label}
              </span>
              <span className="block text-xs text-(--foreground-subtle)">
                {row.detail}
              </span>
            </span>
          </li>
        ))}
      </ul>

      {blockers.length > 0 && !compact ? (
        <div className="mt-4 border-t border-(--border) pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-(--foreground-muted)">
            Do these next
          </h3>
          <ol className="mt-2 space-y-2">
            {blockers.map((blocker) => (
              <li
                key={blocker.code}
                className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                  blocker.severity === "BLOCKING"
                    ? "border-rose-500/30 bg-rose-500/10"
                    : "border-amber-500/30 bg-amber-500/10"
                }`}
              >
                <span className="min-w-[14rem] flex-1">
                  <span
                    className={`block text-sm font-medium ${
                      blocker.severity === "BLOCKING"
                        ? "text-rose-300"
                        : "text-amber-300"
                    }`}
                  >
                    {blocker.title}
                  </span>
                  <span className="mt-0.5 block text-xs text-(--foreground-muted)">
                    {blocker.detail}
                  </span>
                </span>
                <Link
                  href={blocker.actionHref}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:opacity-90"
                >
                  {blocker.actionLabel}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {blockers.length === 0 ? (
        <p className="mt-4 flex items-start gap-2 border-t border-(--border) pt-4 text-xs text-(--foreground-subtle)">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Nothing is missing. Every figure on the pages below is calculated
            from committed records, with its inputs and formula recorded.
          </span>
        </p>
      ) : null}
    </section>
  );
}
