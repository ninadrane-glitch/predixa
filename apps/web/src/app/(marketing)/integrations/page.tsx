import type { Metadata } from "next";
import { FileSpreadsheet, Plug } from "lucide-react";
import { CtaBand } from "@/components/marketing/cta-band";
import { LimitationsBand } from "@/components/marketing/limitations-band";
import { SectionContainer, SectionHeading, StatusPill } from "@/components/marketing/ui";

export const metadata: Metadata = {
  title: "Imports & Integrations",
  description:
    "File-based Excel (.xlsx) and CSV ingestion ships first. Explore supported import datasets and planned future connectors.",
};

const FILE_IMPORTS = [
  { name: "Inventory Snapshots", format: "Excel (.xlsx) / CSV", scope: "On-hand, reserved, damaged, blocked, available, and in-transit per SKU & warehouse" },
  { name: "Sales History & Orders", format: "Excel (.xlsx) / CSV", scope: "Daily SKU/channel sales, order lines, and returns with date & warehouse attribution" },
  { name: "Purchase Orders & Receipts", format: "Excel (.xlsx) / CSV", scope: "UNCONFIRMED, CONFIRMED, PARTIALLY_RECEIVED, FULLY_RECEIVED, and CANCELLED POs + GRNs" },
  { name: "Catalog, Warehouses & Suppliers", format: "Excel (.xlsx) / CSV", scope: "Canonical SKUs, SKU aliases, unit costs in INR, warehouse rules, supplier MOQs & lead times" },
] as const;

const PLANNED_CONNECTORS = [
  { name: "Shopify", category: "D2C Storefront", status: "Planned — Not Live Yet" },
  { name: "Amazon India", category: "Marketplace", status: "Planned — Not Live Yet" },
  { name: "Flipkart", category: "Marketplace", status: "Planned — Not Live Yet" },
  { name: "Unicommerce", category: "OMS / WMS", status: "Planned — Not Live Yet" },
  { name: "EasyEcom", category: "OMS / WMS", status: "Planned — Not Live Yet" },
  { name: "Zoho Books", category: "Accounting / POs", status: "Planned — Not Live Yet" },
  { name: "Tally", category: "Accounting / Inventory", status: "Planned — Not Live Yet" },
] as const;

export default function IntegrationsPage() {
  return (
    <>
      <section className="border-b border-(--border) bg-(--surface) py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-3xl space-y-4">
            <StatusPill tone="green">File Ingestion First &bull; Planned Connectors</StatusPill>
            <h1 className="text-3xl font-semibold tracking-tight text-(--foreground) sm:text-4xl">
              Start with Excel &amp; CSV today; scale into connectors as they ship
            </h1>
            <p className="text-base leading-7 text-(--foreground-muted)">
              Predixa starts with structured file uploads and builds on a
              canonical adapter model. Live third-party API syncs are never claimed until
              implemented and tested.
            </p>
          </div>
        </div>
      </section>

      <SectionContainer>
        <SectionHeading
          eyebrow="Available First"
          title="Supported Excel (.xlsx) & CSV import datasets"
          description="Upload exports directly from your WMS, marketplace seller panels, or accounting software with full row-level validation."
        />
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {FILE_IMPORTS.map((item) => (
            <div
              key={item.name}
              className="rounded-xl border border-(--border) bg-(--surface) p-6"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-base font-semibold text-(--foreground)">
                  <FileSpreadsheet className="h-4.5 w-4.5 text-(--accent-primary)" />
                  {item.name}
                </span>
                <StatusPill tone="green">{item.format}</StatusPill>
              </div>
              <p className="mt-2.5 text-sm leading-6 text-(--foreground-muted)">{item.scope}</p>
            </div>
          ))}
        </div>
      </SectionContainer>

      <SectionContainer subtle>
        <SectionHeading
          eyebrow="Roadmap Connectors"
          title="Planned ecosystem adapters (not live yet)"
          description="Our data model preserves source-system IDs, SKU aliases, and ownership rules so direct connectors can plug into the same pipeline later."
        />
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLANNED_CONNECTORS.map((connector) => (
            <div
              key={connector.name}
              className="flex flex-col justify-between rounded-xl border border-(--border) bg-(--surface) p-5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-(--foreground)">{connector.name}</h3>
                  <p className="text-xs text-(--foreground-subtle)">{connector.category}</p>
                </div>
                <Plug className="h-4 w-4 text-(--accent-secondary)" />
              </div>
              <div className="mt-4">
                <StatusPill tone="blue">{connector.status}</StatusPill>
              </div>
            </div>
          ))}
        </div>
      </SectionContainer>

      <LimitationsBand subtle={false} />
      <CtaBand />
    </>
  );
}
