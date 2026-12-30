"use client";

import Link from "next/link";
import { ArrowRight, MapPin, Package, TriangleAlert } from "lucide-react";
import type { WarehouseStockAction } from "@aii/shared";
import { cn } from "@/lib/utils";

export interface WarehouseActionsResponse {
  items: WarehouseStockAction[];
  coverDays: number;
  method: string | null;
  calculatedAt: string;
  totals: { critical: number; warning: number; healthy: number };
  warnings: string[];
}

const SECTIONS = [
  {
    urgency: "CRITICAL" as const,
    title: "Act today",
    subtitle: "Out of stock here, or gone within 7 days",
    border: "border-red-500/30",
    bg: "bg-red-500/10",
    color: "text-red-400",
  },
  {
    urgency: "WARNING" as const,
    title: "Reorder soon",
    subtitle: "Runs out within 21 days",
    border: "border-amber-500/30",
    bg: "bg-amber-500/10",
    color: "text-amber-400",
  },
  {
    urgency: "HEALTHY" as const,
    title: "Healthy",
    subtitle: "More than 21 days of cover at this warehouse",
    border: "border-emerald-500/30",
    bg: "bg-emerald-500/10",
    color: "text-emerald-400",
  },
];

function qty(value: number | null): string {
  return value === null ? "\u2014" : value.toLocaleString("en-IN");
}

export function WarehouseActionsView({
  data,
  loading,
}: {
  data: WarehouseActionsResponse | null;
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="rounded-xl border border-(--border) bg-(--surface) p-8 text-center text-sm text-(--foreground-subtle)">
        Working out which warehouse is low…
      </div>
    );
  }

  if (!data || data.items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-(--border-strong) bg-(--surface-subtle) p-10 text-center">
        <Package className="mx-auto h-10 w-10 text-(--foreground-subtle)" />
        <p className="mt-3 text-sm font-medium text-(--foreground-muted)">
          Nothing to act on yet
        </p>
        <p className="mx-auto mt-1 max-w-md text-xs text-(--foreground-subtle)">
          {data?.warnings[0] ??
            "This list shows one line per product per warehouse that actually sells it. Upload sales history for more warehouses to widen it."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-xs text-(--foreground-subtle)">
        One line per product per warehouse where it sells, judged against{" "}
        <span className="font-medium text-(--foreground-muted)">
          {data.coverDays} days
        </span>{" "}
        of cover{data.method ? ` · method ${data.method}` : ""}. Transfers and reorders are
        suggestions only — nothing is sent anywhere.
      </p>

      {data.warnings.map((w) => (
        <div
          key={w}
          className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {w}
        </div>
      ))}

      {SECTIONS.map((section) => {
        const rows = data.items.filter((i) => i.urgency === section.urgency);
        if (rows.length === 0) return null;
        return (
          <div
            key={section.urgency}
            className={cn("rounded-xl border p-5", section.border, section.bg)}
          >
            <div className="mb-4">
              <h3 className={cn("text-sm font-bold", section.color)}>
                {section.title} — {rows.length} line{rows.length === 1 ? "" : "s"}
              </h3>
              <p className="mt-0.5 text-[11px] text-(--foreground-subtle)">
                {section.subtitle}
              </p>
            </div>
            <div className="space-y-3">
              {rows.map((row) => (
                <ActionCard key={`${row.skuId}:${row.warehouseId ?? "ALL"}`} row={row} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ActionCard({ row }: { row: WarehouseStockAction }) {
  const notStocked = row.stockHere === null;
  const isOrgLevel = row.warehouseId === null;
  const code = row.skuCode.trim();
  const name = row.skuName.trim();
  // A sales-created SKU often has no product name, so its "name" is just the
  // code — showing both reads as the code printed twice. Show the name only
  // when it actually adds something.
  const hasRealName = name !== "" && name.toLowerCase() !== code.toLowerCase();
  // Warehouses holding this product, by name. For a per-warehouse row these are
  // the other warehouses (possible donors); for an org-wide row they are the
  // full map of where the stock sits.
  const holdings = row.stockElsewhere;

  return (
    <div className="rounded-lg border border-(--border) bg-(--surface) p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/app/forecasting/${row.skuId}`}
            className={cn(
              "text-sm font-semibold text-(--foreground) transition-colors duration-150 hover:text-(--accent-primary)",
              !hasRealName && "font-mono",
            )}
          >
            {hasRealName ? name : code}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-(--foreground-subtle)">
            {hasRealName && <span className="font-mono">{code}</span>}
            {!isOrgLevel ? (
              <span className="inline-flex items-center gap-1 rounded bg-(--surface-subtle) px-1.5 py-0.5 font-medium text-(--foreground-muted)">
                <MapPin className="h-3 w-3" />
                {row.warehouseName}
              </span>
            ) : notStocked ? (
              <span className="inline-flex items-center gap-1 rounded bg-red-500/10 px-1.5 py-0.5 font-medium text-red-400">
                <TriangleAlert className="h-3 w-3" />
                Not in your latest stock upload
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-(--surface-subtle) px-1.5 py-0.5 font-medium text-(--foreground-muted)">
                <MapPin className="h-3 w-3" />
                Across all warehouses
              </span>
            )}
            <span>{row.confidenceStatus.replace(/_/g, " ").toLowerCase()}</span>
          </div>
        </div>
        <div className="shrink-0 rounded-md bg-(--accent-primary-soft) px-3 py-1.5 text-xs font-semibold text-(--accent-secondary)">
          {row.suggestion.text}
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-(--foreground-subtle)">
            {isOrgLevel ? "Selling" : "Sells here"}
          </dt>
          <dd className="font-mono tabular-nums text-(--foreground)">
            {row.dailyDemand.toLocaleString("en-IN", { maximumFractionDigits: 1 })}/day
          </dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-(--foreground-subtle)">
            {isOrgLevel ? "In stock" : "Stock here"}
          </dt>
          <dd
            className={cn(
              "font-mono tabular-nums",
              notStocked ? "text-red-400" : "text-(--foreground)",
            )}
          >
            {notStocked ? (
              <span className="font-sans text-[11px]">No stock record</span>
            ) : (
              qty(row.stockHere)
            )}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-(--foreground-subtle)">
            Runs out in
          </dt>
          <dd className="font-mono tabular-nums text-(--foreground)">
            {row.daysLeft === null ? "\u2014" : `${String(row.daysLeft)}d`}
            {row.runsOutOn && (
              <span className="ml-1.5 font-sans text-[10px] text-(--foreground-subtle)">
                on {row.runsOutOn}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-wide text-(--foreground-subtle)">
            Need to add
          </dt>
          <dd className="font-mono font-semibold tabular-nums text-(--foreground)">
            {row.needQty > 0 ? qty(row.needQty) : "\u2014"}
          </dd>
        </div>
      </dl>

      {holdings.length > 0 ? (
        <div className="mt-3 border-t border-(--border) pt-3">
          <p className="mb-1.5 text-[10px] uppercase tracking-wide text-(--foreground-subtle)">
            {isOrgLevel
              ? `Where this stock sits · ${qty(row.networkStock)} in total`
              : `Same product in other warehouses · ${qty(row.networkStock)} across the network`}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {holdings.slice(0, 8).map((holding) => (
              <span
                key={holding.warehouseId}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px]",
                  holding.warehouseId === row.suggestion.transferFromWarehouseId
                    ? "border-(--accent-primary-border) bg-(--accent-primary-soft) text-(--accent-secondary)"
                    : "border-(--border) text-(--foreground-muted)",
                )}
                title={
                  holding.spareQty < holding.availableQty
                    ? `${String(holding.availableQty - holding.spareQty)} held back for this warehouse's own demand`
                    : "No demand recorded here, so all of it is spare"
                }
              >
                {holding.warehouseId === row.suggestion.transferFromWarehouseId && (
                  <ArrowRight className="h-3 w-3" />
                )}
                <span className="font-medium">{holding.warehouseName}</span>
                <span className="font-mono tabular-nums">{holding.availableQty}</span>
              </span>
            ))}
          </div>
        </div>
      ) : (
        notStocked && (
          <div className="mt-3 border-t border-(--border) pt-3">
            <p className="text-[11px] text-(--foreground-subtle)">
              This product sells but is in none of your warehouses&rsquo; stock
              files. Add it to a stock upload to see where it sits, or reorder the{" "}
              {qty(row.needQty)} units above.
            </p>
          </div>
        )
      )}

      <details className="mt-3">
        <summary className="cursor-pointer text-[10px] uppercase tracking-wide text-(--foreground-subtle)">
          How this was worked out
        </summary>
        <div className="mt-2 space-y-1 text-[11px] text-(--foreground-muted)">
          <p className="font-mono text-[10px]">{row.provenance.formulaOrRule}</p>
          {row.provenance.assumptions.map((a) => (
            <p key={a}>• {a}</p>
          ))}
          <p className="text-(--foreground-subtle)">
            Calculated {new Date(row.provenance.calculatedAt).toLocaleString("en-IN")} from{" "}
            {row.provenance.sourceRecords.stockPositions.length} stock position
            {row.provenance.sourceRecords.stockPositions.length === 1 ? "" : "s"}.
          </p>
        </div>
      </details>
    </div>
  );
}
