import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Boxes,
  Calculator,
  CheckCircle2,
  ClipboardList,
  DatabaseZap,
  FileSpreadsheet,
  Layers,
  PackageX,
  ShoppingBag,
  Store,
  TrendingDown,
  Warehouse,
} from "lucide-react";
import { CtaBand } from "@/components/marketing/cta-band";
import { LimitationsBand } from "@/components/marketing/limitations-band";
import { CountUp, RevealGroup } from "@/components/marketing/motion";
import {
  ButtonLink,
  Eyebrow,
  SectionContainer,
  SectionHeading,
} from "@/components/marketing/ui";
import {
  HeroDashboardPreview,
  InteractiveProductPreviews,
} from "@/components/previews/product-previews";

export const metadata: Metadata = {
  title: "Know what to stock. Where to stock. When to reorder.",
  description:
    "Turn scattered inventory data into clear decisions. Identify stockout risks, understand warehouse shortages, plan purchases and find excess stock before it hurts cash flow.",
};

const PROBLEMS = [
  {
    title: "Unexpected Stockouts",
    description:
      "Fast-moving SKUs run out at key fulfillment centers while confirmed vs unconfirmed POs sit buried in separate spreadsheets.",
    icon: PackageX,
  },
  {
    title: "Excess & Slow-Moving Stock",
    description:
      "Working capital gets locked in slow-moving variants and seasonal leftovers without visibility into tied-up INR value.",
    icon: TrendingDown,
  },
  {
    title: "Fragmented Reports",
    description:
      "Warehouse exports, marketplace sales CSVs, and Tally/accounting sheets disagree on what is on hand, reserved, or in transit.",
    icon: FileSpreadsheet,
  },
  {
    title: "Poor Purchase Planning",
    description:
      "Reorder decisions ignore supplier MOQs, actual lead-time delays, and partially received PO balances.",
    icon: ClipboardList,
  },
  {
    title: "Warehouse Imbalance",
    description:
      "One city warehouse carries surplus stock while another node stocks out—leading to unnecessary vendor reorders.",
    icon: Warehouse,
  },
] as const;

const ENGINES = [
  {
    title: "Stockout Prediction",
    description:
      "Compares strictly available stock and daily velocity against supplier lead times and scheduled confirmed POs—flagging short histories honestly.",
    icon: AlertTriangle,
  },
  {
    title: "Warehouse Allocation",
    description:
      "Pinpoints per-warehouse deficits and surfaces donor warehouses with safe transferable surplus before spending new purchase budget.",
    icon: ArrowRightLeft,
  },
  {
    title: "Purchase Intelligence",
    description:
      "Calculates net order quantities, order-by dates, supplier selection, and MOQ adjustments with full inbound PO non-double-counting.",
    icon: ShoppingBag,
  },
  {
    title: "Excess Inventory",
    description:
      "Separates healthy safety stock from over-covered and slow-moving SKUs and quantifies INR capital tied up when unit costs exist.",
    icon: Boxes,
  },
  {
    title: "Decision Recommendations",
    description:
      "Ranks daily priorities with deterministic formulas, exact inputs, assumptions, and source batch references attached to every card.",
    icon: Calculator,
  },
] as const;

const STEPS = [
  {
    step: "01",
    title: "Upload Data",
    description:
      "Import Excel (.xlsx) and CSV exports for SKUs, warehouses, stock snapshots, sales history, and purchase orders. Invalid rows are surfaced, never silently dropped.",
    icon: FileSpreadsheet,
  },
  {
    step: "02",
    title: "Reconcile",
    description:
      "Normalize SKU aliases and strictly separate on-hand, reserved, damaged, blocked, available, and in-transit stock buckets without double counting.",
    icon: Layers,
  },
  {
    step: "03",
    title: "Calculate",
    description:
      "Run deterministic TypeScript inventory math across demand coverage, lead times, MOQs, transfers, excess capital, and supplier risk.",
    icon: DatabaseZap,
  },
  {
    step: "04",
    title: "Act",
    description:
      "Review prioritized daily decisions with transparent evidence, export draft plans, and retain human sign-off on every PO or transfer.",
    icon: CheckCircle2,
  },
] as const;

const IDEAL_CUSTOMERS = [
  {
    title: "D2C Brands",
    description:
      "Growing consumer brands managing multi-SKU catalogs across regional fulfillment hubs and seasonal campaigns in INR.",
    icon: Store,
  },
  {
    title: "Ecommerce Businesses",
    description:
      "Online retail teams outgrowing error-prone spreadsheet VLOOKUPs for weekly replenishment and working-capital planning.",
    icon: ShoppingBag,
  },
  {
    title: "Multi-Warehouse Brands",
    description:
      "Operations teams balancing regional inventory across Bengaluru, Mumbai, Delhi NCR, and partner 3PL centers.",
    icon: Warehouse,
  },
  {
    title: "Marketplace Sellers",
    description:
      "Brands selling across Shopify, Amazon India, Flipkart, and B2B channels needing one reconciled inventory decision layer.",
    icon: Boxes,
  },
] as const;

export default function HomePage() {
  return (
    <>
      {/* 1. Hero — asymmetric: the claim is read, the preview is proof.
             Left-aligned rather than centred so the eye has one entry point
             and the measure stays readable at every width. */}
      <section className="relative overflow-hidden border-b border-(--border)">
        {/* Aurora: periwinkle blooms that drift slowly behind the headline,
            giving the large light field depth and a sense of life without a
            single word of content. All atmosphere — aria-hidden, no pointer
            events — and switched off entirely under reduced motion. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="aurora-blob aurora-1 -top-44 left-[-8%] h-[34rem] w-[34rem] bg-[radial-gradient(circle,rgba(91,108,255,0.22),transparent_66%)]" />
          <div className="aurora-blob aurora-2 -top-32 right-[-6%] h-[30rem] w-[30rem] bg-[radial-gradient(circle,rgba(139,124,255,0.20),transparent_66%)]" />
          <div className="aurora-blob aurora-3 top-24 left-[38%] h-[26rem] w-[26rem] bg-[radial-gradient(circle,rgba(129,140,248,0.16),transparent_68%)]" />
        </div>

        <div className="relative mx-auto max-w-6xl px-4 pt-16 pb-14 sm:px-6 sm:pt-24 sm:pb-20">
          {/* Copy block: left-aligned and held to a readable measure, with the
              action and the capability strip stacked under it. */}
          <div className="enter-fade-up">
            <Eyebrow>Inventory decision intelligence · India</Eyebrow>

            {/* The headline takes the full measure while the body stays narrow:
                the size difference is the hierarchy, so neither needs a rule or
                a box to separate them. */}
            <h1 className="display-xl mt-5 max-w-[22ch] text-(--foreground)">
              Know what to stock, where, and{" "}
              <span className="text-gradient-brand">when to reorder</span>.
            </h1>

            <p className="mt-6 max-w-xl text-[17px] leading-[1.65] text-(--foreground-muted)">
              Turn scattered inventory data into clear decisions. Identify stockout
              risks, understand warehouse shortages, plan purchases and find excess
              stock before it hurts cash flow.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink href="/book-demo" variant="primary" size="lg">
                Book a Demo
                <ArrowRight className="h-4 w-4" />
              </ButtonLink>
              <ButtonLink href="/platform" variant="secondary" size="lg">
                Explore Platform
              </ButtonLink>
            </div>

            {/* What the product actually is, in the mono voice it uses for data.
                Capability facts, never invented customer or revenue numbers. */}
            <dl className="mt-10 grid max-w-xl grid-cols-3 gap-px overflow-hidden rounded-xl border border-(--border) bg-(--border)">
              {[
                { k: "Decision engines", v: 5 },
                { k: "Stock buckets", v: 6 },
                { k: "LLM arithmetic", v: 0 },
              ].map((s) => (
                <div key={s.k} className="bg-(--surface) px-4 py-3">
                  <dt className="eyebrow !tracking-[0.1em]">{s.k}</dt>
                  <dd className="mt-1 font-mono text-lg font-medium text-(--foreground)">
                    <CountUp value={s.v} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* The preview is evidence, and it needs the full measure to stay
              legible — squeezed into a side column its figures and labels clip.
              A soft periwinkle glow sits behind it so the panel reads as lifted
              off the page, not pasted onto it. */}
          <div className="enter-fade-up relative mt-14">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-6 -top-6 bottom-0 -z-10 rounded-[2rem] bg-[radial-gradient(60%_60%_at_50%_0%,rgba(91,108,255,0.20),transparent_70%)] blur-2xl"
            />
            <HeroDashboardPreview />
          </div>
        </div>
      </section>

      {/* 2. Problem */}
      <SectionContainer>
        <SectionHeading
          eyebrow="The Operational Problem"
          title="Why growing brands still guess every reorder"
          description="When inventory, sales, and purchase order reports live across disconnected exports, small reconciliation errors compound into missed sales and locked cash."
        />
        <RevealGroup className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {PROBLEMS.map((problem) => {
            const Icon = problem.icon;
            return (
              <div
                key={problem.title}
                className="card-lift rounded-xl border border-(--border) bg-(--surface) p-6"
              >
                <span className="icon-chip mb-4">
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-(--foreground)">{problem.title}</h3>
                <p className="mt-2 text-[13.5px] leading-[1.65] text-(--foreground-muted)">{problem.description}</p>
              </div>
            );
          })}
        </RevealGroup>
      </SectionContainer>

      {/* 3. Five Decision Engines */}
      <SectionContainer tint>
        <SectionHeading
          eyebrow="Five Deterministic Engines"
          title="Evidence-backed math for every inventory question"
          description="Every calculation runs in deterministic backend code with strict rules against double counting and missing-data distortion."
        />

        <RevealGroup className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {ENGINES.map((engine) => {
            const Icon = engine.icon;
            return (
              <div
                key={engine.title}
                className="card-lift rounded-xl border border-(--border) bg-(--surface) p-6"
              >
                <span className="icon-chip mb-4">
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-(--foreground)">{engine.title}</h3>
                <p className="mt-2 text-[13.5px] leading-[1.65] text-(--foreground-muted)">{engine.description}</p>
              </div>
            );
          })}

          {/* The sixth slot is the one the five engines leave open in a 3-up
              grid. Rather than an empty gap, it carries the section's call to
              action as a filled gradient tile — the one deliberate block of
              solid brand colour in the page body. */}
          <Link
            href="/platform"
            className="btn-arrow pressable group flex flex-col justify-between overflow-hidden rounded-xl bg-[linear-gradient(135deg,var(--accent-primary),var(--accent-secondary))] p-6 text-white shadow-(--elev-raised) transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5"
          >
            <div>
              <h3 className="text-[15px] font-semibold tracking-[-0.01em]">
                Inspect the methodology
              </h3>
              <p className="mt-2 text-[13.5px] leading-[1.65] text-white/85">
                Every recommendation shows its inputs, formula, assumptions, and
                source records. Nothing is a black box.
              </p>
            </div>
            <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium">
              Explore all five engines
              <ArrowRight className="h-4 w-4" />
            </span>
          </Link>
        </RevealGroup>
      </SectionContainer>

      {/* 4. How It Works */}
      <SectionContainer>
        <SectionHeading
          eyebrow="How It Works"
          title="From raw spreadsheets to auditable decisions in four steps"
          description="Keep your existing ERP, WMS, and marketplace workflows intact while adding a structured intelligence layer."
        />
        {/* A process rail rather than four more boxes: gradient-filled step
            badges linked by a connector line that bridges the gaps on desktop,
            so the four steps read as one sequence. The badges stack cleanly on
            mobile, where the connectors are hidden. */}
        <RevealGroup className="mt-12 grid gap-x-5 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((item, i) => {
            const Icon = item.icon;
            const isLast = i === STEPS.length - 1;
            return (
              <div key={item.step} className="relative">
                <div className="flex items-center">
                  <span className="step-badge z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-mono text-sm font-semibold">
                    {item.step}
                  </span>
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className="-mr-5 ml-3 hidden h-[2px] flex-1 rounded-full bg-[linear-gradient(90deg,var(--accent-primary-border),var(--accent-secondary-border)_60%,transparent)] lg:block"
                    />
                  )}
                </div>
                <div className="mt-5">
                  <Icon className="mb-2 h-4.5 w-4.5 text-(--accent-primary)" />
                  <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-(--foreground)">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-[13.5px] leading-[1.65] text-(--foreground-muted)">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </RevealGroup>
      </SectionContainer>

      {/* 5. Product Interface Previews */}
      <SectionContainer subtle>
        <SectionHeading
          eyebrow="Product Interface Previews"
          title="Inspect stock buckets, transfers, purchase timing, and capital exposure"
          description="Switch across core operational views below. All preview values are labeled sample data illustrating how deterministic provenance appears in the product."
        />
        <div className="mt-8">
          <InteractiveProductPreviews />
        </div>
      </SectionContainer>

      {/* 6. Ideal Customers */}
      <SectionContainer>
        <SectionHeading
          eyebrow="Built For Indian Ecommerce Operations"
          title="Who Predixa is designed for"
          description="Built around INR currency formatting, Asia/Kolkata planning windows, multi-warehouse fulfillment, and marketplace-heavy D2C supply chains."
        />
        <RevealGroup className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {IDEAL_CUSTOMERS.map((segment) => {
            const Icon = segment.icon;
            return (
              <div
                key={segment.title}
                className="card-lift rounded-xl border border-(--border) bg-(--surface) p-6"
              >
                <span className="icon-chip icon-chip-violet mb-4">
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-(--foreground)">{segment.title}</h3>
                <p className="mt-2 text-[13.5px] leading-[1.65] text-(--foreground-muted)">{segment.description}</p>
              </div>
            );
          })}
        </RevealGroup>
      </SectionContainer>

      {/* 7. Clear Limitations */}
      <LimitationsBand subtle />

      {/* 8. Final CTA */}
      <CtaBand />
    </>
  );
}
