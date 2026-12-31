"use client";

import { useState } from "react";
import { AlertCircle, ArrowRightLeft, Calculator, PackageCheck, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import { StatusPill } from "../marketing/ui";
import {
  PreviewTable,
  RowTitle,
  type PreviewColumn,
  type PreviewRow,
} from "./preview-table";

const PREVIEW_BADGE = "Illustrative Product Preview (Sample Data)";

const HERO_KPIS = [
  { label: "Stockout Risks", value: "14 SKUs", note: "Cover < Lead Time", tone: "text-(--foreground)" },
  { label: "Transfer Options", value: "420 units", note: "Before new PO", tone: "text-(--accent-primary-hover)" },
  { label: "Excess Capital", value: "₹4,82,000", note: ">90d cover", tone: "text-(--foreground)" },
];

const HERO_COLUMNS: PreviewColumn[] = [
  { key: "sku", label: "SKU / Warehouse", role: "title" },
  { key: "available", label: "Available", role: "field", className: "font-mono text-(--foreground)" },
  { key: "action", label: "Action", role: "lead", className: "font-medium text-(--foreground)" },
  { key: "confidence", label: "Confidence", role: "status" },
];

const HERO_ROWS: PreviewRow[] = [
  {
    id: "serum",
    cells: {
      sku: <RowTitle name="SERUM-VITC-30ML" detail="BLR-01 • 4.2d cover" />,
      available: "84",
      action: <span className="text-(--accent-primary-hover)">Transfer 180 from DEL-02</span>,
      confidence: <StatusPill tone="green">Verified</StatusPill>,
    },
  },
  {
    id: "facewash",
    cells: {
      sku: <RowTitle name="FACEWASH-NEEM-100" detail="BOM-01 • 9d cover" />,
      available: "210",
      action: "Order 600 (MOQ) by Fri",
      confidence: <StatusPill tone="green">Verified</StatusPill>,
    },
  },
  {
    id: "sunscreen",
    cells: {
      sku: <RowTitle name="SUNSCREEN-SPF50-50G" detail="HYD-01 • 6d sales history" />,
      available: "45",
      action: <span className="font-normal text-(--foreground-muted)">Hold forecast</span>,
      confidence: <StatusPill tone="amber">Insufficient History</StatusPill>,
    },
  },
];

const DECISION_COLUMNS: PreviewColumn[] = [
  { key: "priority", label: "Priority", role: "eyebrow", className: "font-mono font-semibold" },
  { key: "sku", label: "SKU & Node", role: "title" },
  { key: "decision", label: "Recommended Decision", role: "lead", className: "text-(--foreground)" },
  { key: "impact", label: "Financial Impact", role: "field", className: "font-mono text-(--foreground)" },
  { key: "status", label: "Guardrail Status", role: "status" },
];

const DECISION_ROWS: PreviewRow[] = [
  {
    id: "serum",
    cells: {
      priority: <span className="text-(--danger)">92 / CRITICAL</span>,
      sku: <RowTitle name="SERUM-VITC-30ML" detail="Bengaluru FC (BLR-01)" />,
      decision: "Transfer 180 units from Delhi FC (DEL-02) before issuing new PO",
      impact: "₹1,44,000 at risk",
      status: <StatusPill tone="green">Advisory Ready</StatusPill>,
    },
  },
  {
    id: "po",
    cells: {
      priority: <span className="text-(--warning)">74 / HIGH</span>,
      sku: <RowTitle name="PO-2026-0842" detail="Supplier: Aroma Labs → BOM-01" />,
      decision: "PO remains UNCONFIRMED 3 days past required order trigger",
      impact: "₹96,500 inbound risk",
      status: <StatusPill tone="blue">Excluded from Confirmed Supply</StatusPill>,
    },
  },
  {
    id: "balm",
    cells: {
      priority: <span className="text-(--foreground-muted)">INFO</span>,
      sku: <RowTitle name="BALM-MINT-15G" detail="Hyderabad FC (HYD-01)" />,
      decision: "Only 5 observed sales days; reorder forecast withheld",
      impact: <span className="text-(--foreground-subtle)">Unavailable (No unit cost)</span>,
      status: <StatusPill tone="amber">Insufficient History</StatusPill>,
    },
  },
];

const BUCKET_COLUMNS: PreviewColumn[] = [
  { key: "warehouse", label: "Warehouse", role: "title", className: "font-medium text-(--foreground)" },
  { key: "onHand", label: "On Hand", role: "field", className: "font-mono" },
  { key: "reserved", label: "Reserved", role: "field", className: "font-mono" },
  { key: "damaged", label: "Damaged", role: "field", className: "font-mono" },
  { key: "blocked", label: "Blocked", role: "field", className: "font-mono" },
  { key: "available", label: "Available", role: "field", className: "font-mono font-semibold text-(--accent-primary-hover)" },
  { key: "inTransit", label: "In Transit", role: "field", className: "font-mono text-(--accent-secondary)" },
  { key: "openPo", label: "Confirmed Open PO", role: "field", className: "font-mono" },
];

const BUCKET_ROWS: PreviewRow[] = [
  {
    id: "blr",
    cells: { warehouse: "BLR-01 (Bengaluru)", onHand: "110", reserved: "18", damaged: "5", blocked: "3", available: "84", inTransit: "40", openPo: "0" },
  },
  {
    id: "del",
    cells: { warehouse: "DEL-02 (Delhi NCR)", onHand: "640", reserved: "52", damaged: "8", blocked: "0", available: "580", inTransit: "0", openPo: "300 (Partial: 150 open)" },
  },
  {
    id: "bom",
    cells: { warehouse: "BOM-01 (Bhiwandi)", onHand: "255", reserved: "35", damaged: "4", blocked: "6", available: "210", inTransit: "60", openPo: "0 (1 Unconfirmed PO)" },
  },
];

const EXCESS_COLUMNS: PreviewColumn[] = [
  { key: "sku", label: "SKU", role: "title", className: "font-medium text-(--foreground)" },
  { key: "available", label: "Available", role: "field", className: "font-mono" },
  { key: "cover", label: "Days of Cover", role: "field", className: "font-mono" },
  { key: "excess", label: "Excess Units", role: "field", className: "font-mono" },
  { key: "capital", label: "Tied-Up Capital", role: "field", className: "font-mono font-semibold text-(--foreground)" },
];

const EXCESS_ROWS: PreviewRow[] = [
  {
    id: "mist",
    cells: { sku: "BODYMIST-ROSE-150", available: "1,120", cover: "168 days", excess: "520", capital: "₹1,76,800" },
  },
  {
    id: "toner",
    cells: {
      sku: "TONER-GIFTBOX-V1",
      available: "340",
      cover: "0 sales / 60d",
      excess: "340",
      capital: <span className="font-normal text-(--warning)">Unavailable (Missing unitCost)</span>,
    },
  },
];

export function HeroDashboardPreview() {
  return (
    <div className="sheen-once rounded-2xl border border-(--border) bg-(--surface) shadow-(--elev-card)">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border) bg-(--surface-subtle) px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-(--foreground)">
          <span className="h-2 w-2 rounded-full bg-(--accent-primary)" />
          Daily Decision Queue &bull; INR &bull; Asia/Kolkata
        </div>
        <span className="rounded bg-(--surface) px-2 py-0.5 font-mono text-[11px] text-(--foreground-muted) ring-1 ring-(--border)">
          {PREVIEW_BADGE}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 p-3.5 sm:p-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-3 lg:col-span-7">
          <dl className="divide-y divide-(--border) rounded-lg border border-(--border) bg-(--background) sm:grid sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {HERO_KPIS.map((kpi) => (
              <div
                key={kpi.label}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 sm:block sm:p-3"
              >
                <dt className="text-xs font-medium text-(--foreground-muted)">
                  {kpi.label}
                  <span className="block text-[11px] font-normal text-(--foreground-subtle) sm:hidden">
                    {kpi.note}
                  </span>
                </dt>
                <dd className={cn("whitespace-nowrap font-mono text-lg font-semibold sm:mt-1", kpi.tone)}>
                  {kpi.value}
                  <span className="hidden font-sans text-[11px] font-normal text-(--foreground-subtle) sm:block">
                    {kpi.note}
                  </span>
                </dd>
              </div>
            ))}
          </dl>

          <PreviewTable columns={HERO_COLUMNS} rows={HERO_ROWS} />
        </div>

        <div className="flex min-w-0 flex-col justify-between rounded-xl border border-(--border) bg-(--background) p-3.5 sm:p-4 lg:col-span-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-(--foreground)">
                Recommendation Provenance
              </span>
              <StatusPill tone="blue">Deterministic Rule</StatusPill>
            </div>
            <div className="rounded-lg border border-(--border) bg-(--surface) p-3 text-xs">
              <p className="font-mono text-[11px] text-(--foreground-subtle)">FORMULA / RULE</p>
              <p className="mt-1 font-mono text-[11px] leading-relaxed wrap-anywhere text-(--foreground)">
                transferQty = min(donorSurplus, max(0, targetStock - available - confirmedInbound))
              </p>
            </div>
            <div className="space-y-1.5 text-xs text-(--foreground-muted)">
              <p className="font-medium text-(--foreground)">Separated Stock Buckets (BLR-01)</p>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] sm:grid-cols-3">
                <div className="rounded bg-(--surface) p-1.5 ring-1 ring-(--border)">On Hand: 110</div>
                <div className="rounded bg-(--surface) p-1.5 ring-1 ring-(--border)">Reserved: 18</div>
                <div className="rounded bg-(--surface) p-1.5 ring-1 ring-(--border)">Damaged: 5</div>
                <div className="rounded bg-(--surface) p-1.5 ring-1 ring-(--border)">Blocked: 3</div>
                <div className="rounded bg-(--accent-primary-soft) p-1.5 font-semibold text-(--accent-primary-hover) ring-1 ring-(--accent-primary-border)">
                  Avail: 84
                </div>
                <div className="rounded bg-(--accent-secondary-soft) p-1.5 text-(--accent-secondary) ring-1 ring-(--accent-secondary-border)">
                  Transit: 40*
                </div>
              </div>
              <p className="text-[11px] text-(--foreground-subtle)">
                *In-transit stock is tracked separately and never counted as destination-available before receipt.
              </p>
            </div>
          </div>

          <div className="mt-3 border-t border-(--border) pt-2.5 text-[11px] text-(--foreground-subtle)">
            Source: Import Batch #2026-12-17 &bull; Advisory recommendation only
          </div>
        </div>
      </div>
    </div>
  );
}

const PREVIEW_TABS = [
  { id: "decisions", label: "Priority Queue", icon: Calculator },
  { id: "buckets", label: "Warehouse Stock", icon: PackageCheck },
  { id: "transfers", label: "Transfers & POs", icon: ArrowRightLeft },
  { id: "excess", label: "Excess Capital", icon: ShoppingCart },
] as const;

type PreviewTabId = (typeof PREVIEW_TABS)[number]["id"];

export function InteractiveProductPreviews() {
  const [activeTab, setActiveTab] = useState<PreviewTabId>("decisions");

  return (
    <div className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--elev-card)">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--border) bg-(--surface-subtle) px-4 py-3">
        <div role="tablist" aria-label="Product interface previews" className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:flex-wrap">
          {PREVIEW_TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={selected}
                aria-controls={`preview-panel-${tab.id}`}
                id={`preview-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs sm:min-h-0 font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-primary)",
                  selected
                    ? "bg-(--accent-primary) text-white"
                    : "bg-(--surface) text-(--foreground-muted) ring-1 ring-(--border) hover:bg-(--surface-subtle)",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
        <span className="font-mono text-[11px] text-(--foreground-subtle)">{PREVIEW_BADGE}</span>
      </div>

      <div className="p-3.5 sm:p-6">
        {activeTab === "decisions" && (
          <div
            role="tabpanel"
            id="preview-panel-decisions"
            aria-labelledby="preview-tab-decisions"
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-(--foreground)">
                  Prioritized Daily Decision Queue
                </h3>
                <p className="text-xs text-(--foreground-muted)">
                  Ranked deterministically by stockout urgency, revenue exposure in INR, and inbound PO risk.
                </p>
              </div>
              <StatusPill tone="green">Full Provenance Attached</StatusPill>
            </div>
            <PreviewTable columns={DECISION_COLUMNS} rows={DECISION_ROWS} />
          </div>
        )}

        {activeTab === "buckets" && (
          <div
            role="tabpanel"
            id="preview-panel-buckets"
            aria-labelledby="preview-tab-buckets"
            className="space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-(--foreground)">
                Multi-Warehouse Stock Buckets (No Double Counting)
              </h3>
              <p className="text-xs text-(--foreground-muted)">
                On-hand, reserved, damaged, blocked, available, and in-transit pools remain strictly separate per node.
              </p>
            </div>
            <PreviewTable columns={BUCKET_COLUMNS} rows={BUCKET_ROWS} />
          </div>
        )}

        {activeTab === "transfers" && (
          <div
            role="tabpanel"
            id="preview-panel-transfers"
            aria-labelledby="preview-tab-transfers"
            className="grid grid-cols-1 gap-4 md:grid-cols-2"
          >
            <div className="rounded-xl border border-(--border) bg-(--background) p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-(--foreground)">
                  Step 1: Inter-Warehouse Transfer Check
                </span>
                <StatusPill tone="green">Advisory Draft</StatusPill>
              </div>
              <p className="text-xs text-(--foreground-muted)">
                DEL-02 holds 580 available units vs 310 target stock, creating a 270-unit donor surplus.
              </p>
              <div className="rounded-lg bg-(--surface) p-3 font-mono text-xs ring-1 ring-(--border)">
                Recommend Transfer: DEL-02 &rarr; BLR-01 : 180 units
              </div>
            </div>
            <div className="rounded-xl border border-(--border) bg-(--background) p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-(--foreground)">
                  Step 2: Supplier Purchase Order Plan
                </span>
                <StatusPill tone="blue">MOQ &amp; Lead Time Applied</StatusPill>
              </div>
              <p className="text-xs text-(--foreground-muted)">
                Primary Supplier: Herbal Formulations (14d lead time, MOQ 500 units, &#8377;185/unit).
              </p>
              <div className="rounded-lg bg-(--surface) p-3 font-mono text-xs ring-1 ring-(--border)">
                Net Uncovered Deficit: 420 &rarr; Order 500 units (&#8377;92,500) by Dec 20
              </div>
            </div>
          </div>
        )}

        {activeTab === "excess" && (
          <div
            role="tabpanel"
            id="preview-panel-excess"
            aria-labelledby="preview-tab-excess"
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-(--foreground)">
                  Excess &amp; Slow-Moving Capital Breakdown
                </h3>
                <p className="text-xs text-(--foreground-muted)">
                  Identifies SKUs exceeding 90-day cover or showing zero sales over 60 days—excluding rows lacking unit cost rather than assuming zero.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs text-(--foreground-subtle)">
                <AlertCircle className="h-3.5 w-3.5 text-(--warning)" />
                1 SKU missing unitCost excluded from INR sum
              </span>
            </div>
            <PreviewTable columns={EXCESS_COLUMNS} rows={EXCESS_ROWS} />
          </div>
        )}
      </div>
    </div>
  );
}
