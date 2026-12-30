"use client";

import { useState } from "react";
import { AlertCircle, ArrowRightLeft, Calculator, PackageCheck, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import { StatusPill } from "../marketing/ui";

const PREVIEW_BADGE = "Illustrative Product Preview (Sample Data)";

export function HeroDashboardPreview() {
  return (
    <div className="sheen-once rounded-2xl border border-(--border) bg-(--surface) shadow-(--elev-card)">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border) bg-(--surface-subtle) px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-(--foreground)">
          <span className="h-2 w-2 rounded-full bg-(--accent-primary)" />
          Daily Decision Queue &bull; INR &bull; Asia/Kolkata
        </div>
        <span className="rounded bg-(--surface) px-2 py-0.5 font-mono text-[11px] text-(--foreground-muted) ring-1 ring-zinc-200">
          {PREVIEW_BADGE}
        </span>
      </div>

      <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-(--border) bg-(--background) p-3">
              <p className="text-[11px] font-medium text-(--foreground-subtle)">Stockout Risks</p>
              <p className="mt-1 font-mono text-lg font-semibold text-(--foreground)">14 SKUs</p>
              <p className="text-[11px] text-(--warning)">Cover &lt; Lead Time</p>
            </div>
            <div className="rounded-lg border border-(--border) bg-(--background) p-3">
              <p className="text-[11px] font-medium text-(--foreground-subtle)">Transfer Opportunities</p>
              <p className="mt-1 font-mono text-lg font-semibold text-(--accent-primary-hover)">
                420 units
              </p>
              <p className="text-[11px] text-(--foreground-muted)">Before new PO</p>
            </div>
            <div className="rounded-lg border border-(--border) bg-(--background) p-3">
              <p className="text-[11px] font-medium text-(--foreground-subtle)">Excess Capital</p>
              <p className="mt-1 font-mono text-lg font-semibold text-(--foreground)">
                &#8377;4,82,000
              </p>
              <p className="text-[11px] text-(--accent-secondary)">&gt;90d cover</p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-(--border)">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                <tr>
                  <th className="px-3 py-2 font-medium">SKU / Warehouse</th>
                  <th className="px-3 py-2 font-medium">Available</th>
                  <th className="px-3 py-2 font-medium">Action</th>
                  <th className="px-3 py-2 font-medium">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border) bg-(--surface)">
                <tr>
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-(--foreground)">SERUM-VITC-30ML</p>
                    <p className="text-[11px] text-(--foreground-subtle)">BLR-01 &bull; 4.2d cover</p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-(--foreground)">84</td>
                  <td className="px-3 py-2.5 font-medium text-(--accent-primary-hover)">
                    Transfer 180 from DEL-02
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusPill tone="green">Verified</StatusPill>
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-(--foreground)">FACEWASH-NEEM-100</p>
                    <p className="text-[11px] text-(--foreground-subtle)">BOM-01 &bull; 9d cover</p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-(--foreground)">210</td>
                  <td className="px-3 py-2.5 font-medium text-(--foreground)">
                    Order 600 (MOQ) by Fri
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusPill tone="green">Verified</StatusPill>
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-(--foreground)">SUNSCREEN-SPF50-50G</p>
                    <p className="text-[11px] text-(--foreground-subtle)">HYD-01 &bull; 6d sales history</p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-(--foreground)">45</td>
                  <td className="px-3 py-2.5 text-(--foreground-muted)">Hold forecast</td>
                  <td className="px-3 py-2.5">
                    <StatusPill tone="amber">Insufficient History</StatusPill>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-(--border) bg-(--background) p-4 lg:col-span-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-(--foreground)">
                Recommendation Provenance
              </span>
              <StatusPill tone="blue">Deterministic Rule</StatusPill>
            </div>
            <div className="rounded-lg border border-(--border) bg-(--surface) p-3 text-xs">
              <p className="font-mono text-[11px] text-(--foreground-subtle)">FORMULA / RULE</p>
              <p className="mt-1 font-mono text-[11px] text-(--foreground)">
                transferQty = min(donorSurplus, max(0, targetStock - available - confirmedInbound))
              </p>
            </div>
            <div className="space-y-1.5 text-xs text-(--foreground-muted)">
              <p className="font-medium text-(--foreground)">Separated Stock Buckets (BLR-01)</p>
              <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px]">
                <div className="rounded bg-(--surface) p-1.5 ring-1 ring-zinc-200">On Hand: 110</div>
                <div className="rounded bg-(--surface) p-1.5 ring-1 ring-zinc-200">Reserved: 18</div>
                <div className="rounded bg-(--surface) p-1.5 ring-1 ring-zinc-200">Damaged: 5</div>
                <div className="rounded bg-(--surface) p-1.5 ring-1 ring-zinc-200">Blocked: 3</div>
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
        <div role="tablist" aria-label="Product interface previews" className="flex flex-wrap gap-1.5">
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
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-primary)",
                  selected
                    ? "bg-(--accent-primary) text-white"
                    : "bg-(--surface) text-(--foreground-muted) ring-1 ring-zinc-200 hover:bg-(--surface-subtle)",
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

      <div className="p-5 sm:p-6">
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
            <div className="overflow-x-auto rounded-lg border border-(--border)">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Priority</th>
                    <th className="px-3 py-2.5 font-medium">SKU &amp; Node</th>
                    <th className="px-3 py-2.5 font-medium">Recommended Decision</th>
                    <th className="px-3 py-2.5 font-medium">Financial Impact</th>
                    <th className="px-3 py-2.5 font-medium">Guardrail Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border)">
                  <tr>
                    <td className="px-3 py-3 font-mono font-semibold text-red-400">92 / CRITICAL</td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-(--foreground)">SERUM-VITC-30ML</div>
                      <div className="text-(--foreground-subtle)">Bengaluru FC (BLR-01)</div>
                    </td>
                    <td className="px-3 py-3 text-(--foreground)">
                      Transfer 180 units from Delhi FC (DEL-02) before issuing new PO
                    </td>
                    <td className="px-3 py-3 font-mono text-(--foreground)">&#8377;1,44,000 at risk</td>
                    <td className="px-3 py-3">
                      <StatusPill tone="green">Advisory Ready</StatusPill>
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-3 font-mono font-semibold text-amber-400">74 / HIGH</td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-(--foreground)">PO-2026-0842</div>
                      <div className="text-(--foreground-subtle)">Supplier: Aroma Labs &rarr; BOM-01</div>
                    </td>
                    <td className="px-3 py-3 text-(--foreground)">
                      PO remains UNCONFIRMED 3 days past required order trigger
                    </td>
                    <td className="px-3 py-3 font-mono text-(--foreground)">&#8377;96,500 inbound risk</td>
                    <td className="px-3 py-3">
                      <StatusPill tone="blue">Excluded from Confirmed Supply</StatusPill>
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-3 font-mono font-semibold text-(--foreground-muted)">INFO</td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-(--foreground)">BALM-MINT-15G</div>
                      <div className="text-(--foreground-subtle)">Hyderabad FC (HYD-01)</div>
                    </td>
                    <td className="px-3 py-3 text-(--foreground-muted)">
                      Only 5 observed sales days; reorder forecast withheld
                    </td>
                    <td className="px-3 py-3 font-mono text-(--foreground-subtle)">Unavailable (No unit cost)</td>
                    <td className="px-3 py-3">
                      <StatusPill tone="amber">Insufficient History</StatusPill>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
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
            <div className="overflow-x-auto rounded-lg border border-(--border)">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Warehouse</th>
                    <th className="px-3 py-2.5 font-medium">On Hand</th>
                    <th className="px-3 py-2.5 font-medium">Reserved</th>
                    <th className="px-3 py-2.5 font-medium">Damaged</th>
                    <th className="px-3 py-2.5 font-medium">Blocked</th>
                    <th className="px-3 py-2.5 font-medium">Available</th>
                    <th className="px-3 py-2.5 font-medium">In Transit</th>
                    <th className="px-3 py-2.5 font-medium">Confirmed Open PO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border) font-mono">
                  <tr>
                    <td className="px-3 py-2.5 font-sans font-medium text-(--foreground)">BLR-01 (Bengaluru)</td>
                    <td className="px-3 py-2.5">110</td>
                    <td className="px-3 py-2.5">18</td>
                    <td className="px-3 py-2.5">5</td>
                    <td className="px-3 py-2.5">3</td>
                    <td className="px-3 py-2.5 font-semibold text-(--accent-primary-hover)">84</td>
                    <td className="px-3 py-2.5 text-(--accent-secondary)">40</td>
                    <td className="px-3 py-2.5">0</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 font-sans font-medium text-(--foreground)">DEL-02 (Delhi NCR)</td>
                    <td className="px-3 py-2.5">640</td>
                    <td className="px-3 py-2.5">52</td>
                    <td className="px-3 py-2.5">8</td>
                    <td className="px-3 py-2.5">0</td>
                    <td className="px-3 py-2.5 font-semibold text-(--accent-primary-hover)">580</td>
                    <td className="px-3 py-2.5 text-(--accent-secondary)">0</td>
                    <td className="px-3 py-2.5">300 (Partial: 150 open)</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 font-sans font-medium text-(--foreground)">BOM-01 (Bhiwandi)</td>
                    <td className="px-3 py-2.5">255</td>
                    <td className="px-3 py-2.5">35</td>
                    <td className="px-3 py-2.5">4</td>
                    <td className="px-3 py-2.5">6</td>
                    <td className="px-3 py-2.5 font-semibold text-(--accent-primary-hover)">210</td>
                    <td className="px-3 py-2.5 text-(--accent-secondary)">60</td>
                    <td className="px-3 py-2.5">0 (1 Unconfirmed PO)</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "transfers" && (
          <div
            role="tabpanel"
            id="preview-panel-transfers"
            aria-labelledby="preview-tab-transfers"
            className="grid gap-4 md:grid-cols-2"
          >
            <div className="rounded-xl border border-(--border) bg-(--background) p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-(--foreground)">
                  Step 1: Inter-Warehouse Transfer Check
                </span>
                <StatusPill tone="green">Advisory Draft</StatusPill>
              </div>
              <p className="text-xs text-(--foreground-muted)">
                DEL-02 holds 580 available units vs 310 target stock, creating a 270-unit donor surplus.
              </p>
              <div className="rounded-lg bg-(--surface) p-3 font-mono text-xs ring-1 ring-zinc-200">
                Recommend Transfer: DEL-02 &rarr; BLR-01 : 180 units
              </div>
            </div>
            <div className="rounded-xl border border-(--border) bg-(--background) p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-(--foreground)">
                  Step 2: Supplier Purchase Order Plan
                </span>
                <StatusPill tone="blue">MOQ &amp; Lead Time Applied</StatusPill>
              </div>
              <p className="text-xs text-(--foreground-muted)">
                Primary Supplier: Herbal Formulations (14d lead time, MOQ 500 units, &#8377;185/unit).
              </p>
              <div className="rounded-lg bg-(--surface) p-3 font-mono text-xs ring-1 ring-zinc-200">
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
                <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                1 SKU missing unitCost excluded from INR sum
              </span>
            </div>
            <div className="overflow-x-auto rounded-lg border border-(--border)">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-(--border) bg-(--surface-subtle) text-[11px] font-semibold uppercase tracking-wide text-(--foreground-subtle)">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">SKU</th>
                    <th className="px-3 py-2.5 font-medium">Available</th>
                    <th className="px-3 py-2.5 font-medium">Days of Cover</th>
                    <th className="px-3 py-2.5 font-medium">Excess Units</th>
                    <th className="px-3 py-2.5 font-medium">Tied-Up Capital</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border)">
                  <tr>
                    <td className="px-3 py-2.5 font-medium text-(--foreground)">BODYMIST-ROSE-150</td>
                    <td className="px-3 py-2.5 font-mono">1,120</td>
                    <td className="px-3 py-2.5 font-mono">168 days</td>
                    <td className="px-3 py-2.5 font-mono">520</td>
                    <td className="px-3 py-2.5 font-mono font-semibold text-(--foreground)">&#8377;1,76,800</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 font-medium text-(--foreground)">TONER-GIFTBOX-V1</td>
                    <td className="px-3 py-2.5 font-mono">340</td>
                    <td className="px-3 py-2.5 font-mono">0 sales / 60d</td>
                    <td className="px-3 py-2.5 font-mono">340</td>
                    <td className="px-3 py-2.5 font-mono text-amber-400">Unavailable (Missing unitCost)</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
