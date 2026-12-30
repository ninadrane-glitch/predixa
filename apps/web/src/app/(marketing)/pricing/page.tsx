import type { Metadata } from "next";
import { Check } from "lucide-react";
import { CtaBand } from "@/components/marketing/cta-band";
import { ButtonLink, SectionContainer, StatusPill } from "@/components/marketing/ui";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Structured plans for growing D2C brands and multi-warehouse ecommerce teams in India. Request a demo for tailored INR pricing.",
};

const TIERS = [
  {
    name: "Starter Ops",
    fit: "Single-brand D2C teams starting with Excel & CSV planning",
    ctaLabel: "Book a Demo",
    ctaHref: "/book-demo",
    highlighted: false,
    features: [
      "1 organization workspace (INR & Asia/Kolkata defaults)",
      "Excel (.xlsx) & CSV ingestion with row-level issue logs",
      "Stock bucket visibility (on-hand, reserved, damaged, blocked, available, in-transit)",
      "Stockout risk & purchase recommendation engine",
      "Role-based access (Owner, Admin, Manager, Analyst, Viewer)",
    ],
  },
  {
    name: "Multi-Warehouse Growth",
    fit: "Omnichannel & multi-FC brands balancing regional inventory",
    ctaLabel: "Book a Demo",
    ctaHref: "/book-demo",
    highlighted: true,
    features: [
      "Multiple warehouses & SKU-level warehouse overrides",
      "Inter-warehouse transfer recommendations before external POs",
      "Excess & slow-moving tied-up INR capital reporting",
      "Inbound PO lifecycle & supplier risk scoring",
      "Recommendation provenance & advisory export workflows",
    ],
  },
  {
    name: "Enterprise & Multi-Brand",
    fit: "Groups operating multiple brand entities and custom governance",
    ctaLabel: "Contact Team",
    ctaHref: "/contact",
    highlighted: false,
    features: [
      "Multi-organization workspaces with strict tenant isolation",
      "Custom import mapping templates & source ownership rules",
      "Dedicated onboarding for ERP/WMS export schemas",
      "Full audit log visibility and security review support",
      "Priority rollout for planned connectors as they release",
    ],
  },
] as const;

export default function PricingPage() {
  return (
    <>
      <section className="border-b border-(--border) bg-(--surface) py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-3xl space-y-4">
            <StatusPill tone="green">Transparent Packaging</StatusPill>
            <h1 className="text-3xl font-semibold tracking-tight text-(--foreground) sm:text-4xl">
              Plans structured around SKU volume, warehouses, and entities
            </h1>
            <p className="text-base leading-7 text-(--foreground-muted)">
              All plans run in INR billing with guided onboarding for your current Excel
              and CSV exports. Book a walkthrough for a tailored commercial proposal.
            </p>
          </div>
        </div>
      </section>

      <SectionContainer>
        <div className="grid gap-6 lg:grid-cols-3">
          {TIERS.map((tier) => (
            <div
              key={tier.name}
              className={
                tier.highlighted
                  ? "flex flex-col justify-between rounded-2xl border-2 border-(--accent-primary) bg-(--surface) p-7 shadow-(--elev-card)"
                  : "flex flex-col justify-between rounded-2xl border border-(--border) bg-(--surface) p-7"
              }
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold text-(--foreground)">{tier.name}</h2>
                  {tier.highlighted && <StatusPill tone="green">Most Common Fit</StatusPill>}
                </div>
                <p className="mt-2 text-sm text-(--foreground-muted)">{tier.fit}</p>
                <p className="mt-5 border-y border-(--border) py-3 font-mono text-sm font-semibold text-(--foreground)">
                  Custom INR quote via walkthrough
                </p>

                <ul className="mt-5 space-y-3">
                  {tier.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5 text-sm text-(--foreground-muted)">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-(--accent-primary)" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8">
                <ButtonLink
                  href={tier.ctaHref}
                  variant={tier.highlighted ? "primary" : "secondary"}
                  className="w-full"
                >
                  {tier.ctaLabel}
                </ButtonLink>
              </div>
            </div>
          ))}
        </div>
      </SectionContainer>

      <CtaBand
        title="Not sure which plan fits your SKU and warehouse count?"
        description="Share your warehouse and SKU range in a short demo request and we will map out the right setup."
      />
    </>
  );
}
