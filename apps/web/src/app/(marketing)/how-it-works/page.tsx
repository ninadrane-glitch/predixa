import type { Metadata } from "next";
import { Calculator, CheckCircle2, FileSpreadsheet, Layers } from "lucide-react";
import { CtaBand } from "@/components/marketing/cta-band";
import { LimitationsBand } from "@/components/marketing/limitations-band";
import { SectionContainer, StatusPill } from "@/components/marketing/ui";

export const metadata: Metadata = {
  title: "How It Works",
  description:
    "Four-step operational pipeline: upload Excel/CSV data, reconcile stock and POs, run deterministic calculations, and act with evidence.",
};

const WORKFLOW_STAGES = [
  {
    number: "01",
    title: "Upload Your Existing Exports",
    subtitle: "Excel (.xlsx) and CSV files with server-side validation",
    details: [
      "Upload SKU masters, warehouse lists, inventory snapshots, sales history, purchase orders, and goods receipts.",
      "Every file is validated server-side for structure, data types, and missing vs explicit zero values.",
      "Invalid rows are recorded with exact row numbers and messages for inspection—never silently discarded.",
    ],
    icon: FileSpreadsheet,
  },
  {
    number: "02",
    title: "Reconcile Buckets, Aliases & PO Statuses",
    subtitle: "Zero double counting across physical and inbound pools",
    details: [
      "Keep on-hand, reserved, damaged, blocked, available, and in-transit stock strictly distinct.",
      "Map marketplace/channel SKU aliases back to canonical internal SKUs.",
      "Separate UNCONFIRMED, CONFIRMED, PARTIALLY_RECEIVED, FULLY_RECEIVED, and CANCELLED POs so received goods are never counted twice.",
    ],
    icon: Layers,
  },
  {
    number: "03",
    title: "Run Deterministic Calculations",
    subtitle: "Auditable backend TypeScript math with explicit confidence flags",
    details: [
      "Evaluate days of cover, lead-time exposure, donor-warehouse transfer eligibility, MOQ-adjusted purchase quantities, and slow-moving INR capital.",
      "Return explicit INSUFFICIENT_HISTORY or UNAVAILABLE statuses whenever demand days or unit costs are missing.",
      "Attach inputs, formula/rule expression, assumptions, source records, and timestamp to every output.",
    ],
    icon: Calculator,
  },
  {
    number: "04",
    title: "Review & Act Safely",
    subtitle: "Human approval on every replenishment and transfer decision",
    details: [
      "Start each day with a prioritized queue ranked by stockout urgency, INR exposure, and inbound risk.",
      "Export reviewed purchase or transfer plans for execution in your ERP/WMS.",
      "Predixa never automatically submits vendor POs or moves physical inventory.",
    ],
    icon: CheckCircle2,
  },
] as const;

export default function HowItWorksPage() {
  return (
    <>
      <section className="border-b border-(--border) bg-(--surface) py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-3xl space-y-4">
            <StatusPill tone="blue">4-Step Operational Workflow</StatusPill>
            <h1 className="text-3xl font-semibold tracking-tight text-(--foreground) sm:text-4xl">
              Upload data, reconcile, calculate, act
            </h1>
            <p className="text-base leading-7 text-(--foreground-muted)">
              Start delivering clear inventory decisions from your existing spreadsheets
              without disrupting warehouse or accounting operations.
            </p>
          </div>
        </div>
      </section>

      <SectionContainer>
        <div className="space-y-6">
          {WORKFLOW_STAGES.map((stage) => {
            const Icon = stage.icon;
            return (
              <div
                key={stage.number}
                className="grid gap-6 rounded-2xl border border-(--border) bg-(--surface) p-6 sm:p-8 lg:grid-cols-12"
              >
                <div className="lg:col-span-4">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-(--accent-primary-soft) font-mono text-sm font-semibold text-(--accent-primary-hover)">
                      {stage.number}
                    </span>
                    <Icon className="h-5 w-5 text-(--foreground-subtle)" />
                  </div>
                  <h2 className="mt-4 text-xl font-semibold text-(--foreground)">{stage.title}</h2>
                  <p className="mt-1 text-sm text-(--foreground-muted)">{stage.subtitle}</p>
                </div>

                <ul className="space-y-3 border-t border-(--border) pt-4 lg:col-span-8 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
                  {stage.details.map((detail) => (
                    <li key={detail} className="flex items-start gap-2.5 text-sm leading-6 text-(--foreground-muted)">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-(--accent-primary)" />
                      <span>{detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </SectionContainer>

      <LimitationsBand subtle />
      <CtaBand />
    </>
  );
}
