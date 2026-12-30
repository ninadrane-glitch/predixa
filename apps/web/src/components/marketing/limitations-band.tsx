import { AlertTriangle, FileSpreadsheet, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { SectionContainer, SectionHeading } from "./ui";

const LIMITATIONS = [
  {
    title: "File-Based Imports Available First",
    detail:
      "Start with structured Excel (.xlsx) and CSV exports from your warehouse, marketplace, and accounting reports. Live third-party connectors are listed as planned until built and verified.",
    icon: FileSpreadsheet,
  },
  {
    title: "Decision Intelligence — Not Automated Execution",
    detail:
      "The platform surfaces evidence-backed purchase, transfer, and stockout decisions for planner review. It never auto-submits real POs, changes ad spend, or triggers physical stock moves.",
    icon: ShieldCheck,
  },
  {
    title: "Explicit Gaps Instead of Guessed Numbers",
    detail:
      "Missing unit costs stay marked Unavailable rather than zero, short demand histories emit insufficient-history warnings, and unconfirmed POs are excluded from confirmed inbound supply.",
    icon: AlertTriangle,
  },
  {
    title: "Complements Your Existing ERP, WMS & OMS",
    detail:
      "Designed as an operational planning layer over your existing systems of record rather than forcing a disruptive ERP replacement.",
    icon: SlidersHorizontal,
  },
] as const;

export function LimitationsBand({ subtle = true }: { subtle?: boolean }) {
  return (
    <SectionContainer subtle={subtle}>
      <SectionHeading
        eyebrow="Operational Honesty & Guardrails"
        title="Clear boundaries before you deploy"
        description="Operational teams rely on trustworthy math, not opaque claims. Every calculation and integration status is explicit."
      />
      <div className="mt-10 grid gap-5 sm:grid-cols-2">
        {LIMITATIONS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="rounded-xl border border-(--border) bg-(--surface) p-6"
            >
              <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-(--accent-secondary-soft) text-(--accent-secondary)">
                <Icon className="h-4.5 w-4.5" />
              </div>
              <h3 className="text-base font-semibold text-(--foreground)">{item.title}</h3>
              <p className="mt-2 text-sm leading-6 text-(--foreground-muted)">{item.detail}</p>
            </div>
          );
        })}
      </div>
    </SectionContainer>
  );
}
