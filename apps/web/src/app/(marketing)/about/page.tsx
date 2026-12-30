import type { Metadata } from "next";
import { Calculator, FileWarning, Lock, ShieldCheck } from "lucide-react";
import { CtaBand } from "@/components/marketing/cta-band";
import { SectionContainer, SectionHeading, StatusPill } from "@/components/marketing/ui";

export const metadata: Metadata = {
  title: "About",
  description:
    "Why we built Predixa: an auditable, deterministic decision layer for Indian D2C and ecommerce operations.",
};

const PRINCIPLES = [
  {
    title: "Deterministic Math Over Guesswork",
    body: "Inventory planning fails when numbers are opaque. Every stock calculation, reorder quantity, and tied-up capital figure runs in deterministic backend code—never LLM arithmetic.",
    icon: Calculator,
  },
  {
    title: "Honest Handling of Incomplete Data",
    body: "Missing unit costs are never coerced to ₹0, short demand histories never pretend to be confident forecasts, and invalid spreadsheet rows are preserved for inspection.",
    icon: FileWarning,
  },
  {
    title: "Tenant Isolation By Design",
    body: "Brand data is strictly isolated per organization in PostgreSQL and verified on every request via server-side membership checks.",
    icon: Lock,
  },
  {
    title: "Decision Support, Not Auto-Execution",
    body: "Your operations and finance teams remain in full control. Recommendations inform purchase orders and transfers without silently executing vendor orders or physical moves.",
    icon: ShieldCheck,
  },
] as const;

export default function AboutPage() {
  return (
    <>
      <section className="border-b border-(--border) bg-(--surface) py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-3xl space-y-4">
            <StatusPill tone="green">About Predixa</StatusPill>
            <h1 className="text-3xl font-semibold tracking-tight text-(--foreground) sm:text-4xl">
              Operational clarity for Indian D2C &amp; ecommerce brands
            </h1>
            <p className="text-base leading-7 text-(--foreground-muted)">
              Growing brands rarely lack raw spreadsheets—they lack a trustworthy way to
              reconcile warehouse stock, open purchase orders, and channel sales into clear
              daily decisions. Predixa bridges that gap without asking you
              to rip out your existing ERP, WMS, or accounting stack.
            </p>
          </div>
        </div>
      </section>

      <SectionContainer>
        <SectionHeading
          eyebrow="Engineering & Domain Principles"
          title="What guides every calculation and product decision"
        />
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {PRINCIPLES.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-(--border) bg-(--surface) p-6"
              >
                <Icon className="mb-3 h-5 w-5 text-(--accent-primary)" />
                <h2 className="text-base font-semibold text-(--foreground)">{item.title}</h2>
                <p className="mt-2 text-sm leading-6 text-(--foreground-muted)">{item.body}</p>
              </div>
            );
          })}
        </div>
      </SectionContainer>

      <CtaBand />
    </>
  );
}
