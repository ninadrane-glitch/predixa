import type { Metadata } from "next";
import { Boxes, Building2, IndianRupee, ShoppingBag, Store, Warehouse } from "lucide-react";
import { CtaBand } from "@/components/marketing/cta-band";
import { SectionContainer, SectionHeading, StatusPill } from "@/components/marketing/ui";

export const metadata: Metadata = {
  title: "Solutions",
  description:
    "How D2C brands, multi-warehouse operators, marketplace sellers, and finance teams use Predixa.",
};

const SOLUTIONS = [
  {
    audience: "D2C Consumer Brands",
    headline: "Protect hero SKU availability across campaigns without overbuying",
    points: [
      "Separate sellable available stock from reserved, damaged, and QC-blocked inventory.",
      "Spot short sales history early so newly launched SKUs trigger warnings instead of distorted forecasts.",
      "Account for supplier MOQs and lead times when scheduling vendor POs.",
    ],
    icon: Store,
  },
  {
    audience: "Multi-Warehouse Networks",
    headline: "Balance regional fulfillment nodes before placing new POs",
    points: [
      "Compare node-level days of cover across regional warehouses (e.g., Bengaluru, Mumbai, Delhi NCR).",
      "Detect donor nodes holding safe surplus stock and generate advisory transfer quantities.",
      "Keep in-transit transfers strictly separate from destination available stock until received.",
    ],
    icon: Warehouse,
  },
  {
    audience: "Marketplace & Omnichannel Sellers",
    headline: "Unify marketplace, storefront, and warehouse exports into one source of truth",
    points: [
      "Map marketplace SKU aliases back to canonical internal SKUs.",
      "Preserve source system identifiers and import batch references for every record.",
      "Surface row-level data quality issues rather than silently dropping mismatched lines.",
    ],
    icon: ShoppingBag,
  },
  {
    audience: "Finance & Supply Chain Leadership",
    headline: "Quantify excess capital locked in slow-moving stock",
    points: [
      "Identify inventory exceeding healthy cover thresholds or showing zero sales over lookback windows.",
      "Calculate tied-up capital in INR strictly where unit cost data exists—never assuming zero.",
      "Flag unconfirmed or overdue purchase orders creating replenishment risk.",
    ],
    icon: IndianRupee,
  },
] as const;

export default function SolutionsPage() {
  return (
    <>
      <section className="border-b border-(--border) bg-(--surface) py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-3xl space-y-4">
            <StatusPill tone="green">Solutions By Team &amp; Operating Model</StatusPill>
            <h1 className="text-3xl font-semibold tracking-tight text-(--foreground) sm:text-4xl">
              Built for teams outgrowing manual inventory spreadsheets
            </h1>
            <p className="text-base leading-7 text-(--foreground-muted)">
              Whether you operate from two regional 3PLs or sell across D2C and Indian
              marketplaces, every team shares one reconciled view of stock, supply, and risk.
            </p>
          </div>
        </div>
      </section>

      <SectionContainer>
        <div className="grid gap-6 md:grid-cols-2">
          {SOLUTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.audience}
                className="rounded-2xl border border-(--border) bg-(--surface) p-7"
              >
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-(--accent-primary-soft) text-(--accent-primary)">
                    <Icon className="h-4.5 w-4.5" />
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-(--foreground-subtle)">
                    {item.audience}
                  </span>
                </div>
                <h2 className="mt-4 text-lg font-semibold text-(--foreground)">{item.headline}</h2>
                <ul className="mt-4 space-y-2.5 text-sm leading-6 text-(--foreground-muted)">
                  {item.points.map((point) => (
                    <li key={point} className="flex items-start gap-2">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-(--accent-primary)" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </SectionContainer>

      <SectionContainer subtle>
        <SectionHeading
          eyebrow="Role-Based Access"
          title="Built for cross-functional teams with clear permissions"
          description="Control access across Owners, Admins, Managers, Analysts, and Viewers—all scoped strictly to your verified organization."
        />
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: Building2, title: "Multi-Entity Organizations", copy: "Switch seamlessly between authorized brand organizations without cross-tenant data leakage." },
            { icon: Boxes, title: "Auditability Built In", copy: "Inspect which import batch, snapshot, and formula produced every stock or purchase recommendation." },
            { icon: IndianRupee, title: "India-First Defaults", copy: "Configured out of the box with INR formatting and Asia/Kolkata timestamps, customizable per organization." },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.title} className="rounded-xl border border-(--border) bg-(--surface) p-5">
                <Icon className="mb-2.5 h-5 w-5 text-(--accent-secondary)" />
                <h3 className="text-sm font-semibold text-(--foreground)">{card.title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-(--foreground-muted)">{card.copy}</p>
              </div>
            );
          })}
        </div>
      </SectionContainer>

      <CtaBand />
    </>
  );
}
