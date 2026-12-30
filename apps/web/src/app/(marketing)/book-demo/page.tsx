import type { Metadata } from "next";
import { CheckCircle2 } from "lucide-react";
import { DemoRequestForm } from "@/components/forms/demo-request-form";
import { StatusPill } from "@/components/marketing/ui";

export const metadata: Metadata = {
  title: "Book a Demo",
  description:
    "Schedule an operational walkthrough of Predixa for your D2C or ecommerce supply chain.",
};

const WALKTHROUGH_TOPICS = [
  "Mapping your Excel (.xlsx) and CSV stock, sales, and PO exports",
  "Separating on-hand, reserved, damaged, blocked, available, and in-transit buckets",
  "Evaluating inter-warehouse transfers before placing new vendor POs",
  "Reviewing slow-moving stock, tied-up INR capital, and inbound PO risk",
] as const;

export default function BookDemoPage() {
  return (
    <section className="py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-5">
            <StatusPill tone="green">Book a Demo</StatusPill>
            <h1 className="text-3xl font-semibold tracking-tight text-(--foreground)">
              See how Predixa fits your stack
            </h1>
            <p className="text-base leading-7 text-(--foreground-muted)">
              Share your warehouse and SKU footprint. We will walk through real planning
              workflows without generic slide decks.
            </p>

            <div className="rounded-xl border border-(--border) bg-(--surface) p-5">
              <h2 className="text-sm font-semibold text-(--foreground)">
                What we cover in the walkthrough
              </h2>
              <ul className="mt-3 space-y-2.5 text-sm text-(--foreground-muted)">
                {WALKTHROUGH_TOPICS.map((topic) => (
                  <li key={topic} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-(--accent-primary)" />
                    <span>{topic}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="lg:col-span-7">
            <DemoRequestForm />
          </div>
        </div>
      </div>
    </section>
  );
}
