import type { Metadata } from "next";
import { Boxes, Calculator, FileCheck2, ShieldAlert, Truck } from "lucide-react";
import { CtaBand } from "@/components/marketing/cta-band";
import { LimitationsBand } from "@/components/marketing/limitations-band";
import { SectionContainer, SectionHeading, StatusPill } from "@/components/marketing/ui";
import { InteractiveProductPreviews } from "@/components/previews/product-previews";

export const metadata: Metadata = {
  title: "Platform",
  description:
    "Explore the five deterministic inventory decision engines, stock bucket separation, inbound PO lifecycle integrity, and provenance model.",
};

const NINE_QUESTIONS = [
  "How much stock do I have for each SKU at each warehouse?",
  "Which SKUs may stock out before replenishment arrives?",
  "Which warehouse needs stock?",
  "Can I transfer stock from another warehouse instead of buying more?",
  "How much should I purchase, when and from which supplier?",
  "Which SKUs have excess or slow-moving inventory?",
  "How much money is tied up in excess inventory?",
  "Which supplier or inbound order creates replenishment risk?",
  "Which inventory decisions should the business prioritise today?",
] as const;

const ENGINE_DETAILS = [
  {
    title: "1. Stock Bucket Reconciliation",
    detail:
      "Tracks on-hand, reserved, damaged, blocked, available, and in-transit pools separately. In-transit units never inflate destination available stock prior to receipt.",
    icon: Boxes,
  },
  {
    title: "2. Stockout & Demand Coverage",
    detail:
      "Evaluates trailing demand velocity against supplier lead times and confirmed inbound deliveries—returning an explicit Insufficient History warning when sales days are sparse.",
    icon: ShieldAlert,
  },
  {
    title: "3. Warehouse Allocation & Transfers",
    detail:
      "Checks whether surplus stock at sibling warehouses can cover regional shortages safely before recommending external supplier spend.",
    icon: Truck,
  },
  {
    title: "4. Purchase Order & Supplier Risk",
    detail:
      "Distinguishes unconfirmed, confirmed, partially received, fully received, and cancelled POs to prevent double counting while factoring in MOQs and overdue dates.",
    icon: FileCheck2,
  },
  {
    title: "5. Daily Priority & Provenance",
    detail:
      "Scores operational actions deterministically and attaches exact inputs, formula/rule expression, assumptions, source records, and calculation timestamp.",
    icon: Calculator,
  },
] as const;

export default function PlatformPage() {
  return (
    <>
      <section className="border-b border-(--border) bg-(--surface) py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-3xl space-y-4">
            <StatusPill tone="green">Platform Architecture</StatusPill>
            <h1 className="text-3xl font-semibold tracking-tight text-(--foreground) sm:text-4xl">
              An evidence-backed decision layer over your inventory data
            </h1>
            <p className="text-base leading-7 text-(--foreground-muted)">
              Predixa answers the nine operational questions Indian D2C
              teams face every week—without replacing your existing ERP, WMS, or OMS.
            </p>
          </div>

          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {NINE_QUESTIONS.map((question, idx) => (
              <div
                key={question}
                className="rounded-xl border border-(--border) bg-(--background) p-4"
              >
                <span className="font-mono text-xs font-semibold text-(--accent-primary)">
                  Q{String(idx + 1).padStart(2, "0")}
                </span>
                <p className="mt-1.5 text-sm font-medium text-(--foreground)">{question}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <SectionContainer>
        <SectionHeading
          eyebrow="Engine Breakdown"
          title="Deterministic rules you can inspect and audit"
          description="LLMs are never used for arithmetic. Every number traces back to imported rows, explicit stock buckets, and verifiable formulas."
        />
        <div className="mt-10 grid gap-5 md:grid-cols-2">
          {ENGINE_DETAILS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-(--border) bg-(--surface) p-6"
              >
                <Icon className="mb-3 h-5 w-5 text-(--accent-primary)" />
                <h2 className="text-base font-semibold text-(--foreground)">{item.title}</h2>
                <p className="mt-2 text-sm leading-6 text-(--foreground-muted)">{item.detail}</p>
              </div>
            );
          })}
        </div>
      </SectionContainer>

      <SectionContainer subtle>
        <SectionHeading
          eyebrow="Interface Walkthrough"
          title="Interactive product preview"
          description="Explore how multi-warehouse stock buckets, transfer recommendations, and excess capital views are structured."
        />
        <div className="mt-8">
          <InteractiveProductPreviews />
        </div>
      </SectionContainer>

      <LimitationsBand subtle={false} />
      <CtaBand />
    </>
  );
}
