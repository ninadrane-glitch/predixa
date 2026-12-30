import { ArrowRight } from "lucide-react";
import { ButtonLink, SectionContainer } from "./ui";

export function CtaBand({
  title = "Bring clarity to your next replenishment cycle",
  description = "Walk through how Predixa reconciles stock buckets, warehouse deficits, inbound purchase orders, and tied-up capital using your own Excel or CSV exports.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <SectionContainer>
      <div className="relative overflow-hidden rounded-2xl border border-(--accent-primary-border) bg-gradient-to-br from-(--accent-primary-soft) via-(--surface) to-(--accent-secondary-soft) p-8 sm:p-12">
        {/* A single periwinkle bloom drifting behind the ask — the same
            atmosphere as the hero, closing the page where it opened. */}
        <div
          aria-hidden="true"
          className="aurora-blob aurora-2 pointer-events-none -right-16 -top-20 h-80 w-80 bg-[radial-gradient(circle,rgba(91,108,255,0.22),transparent_66%)]"
        />
        <div className="relative flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-3">
            <h2 className="text-2xl font-semibold tracking-tight text-(--foreground) sm:text-3xl">
              {title}
            </h2>
            <p className="text-base leading-7 text-(--foreground-muted)">{description}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href="/book-demo" variant="primary" size="lg">
              Book a Demo
              <ArrowRight className="h-4 w-4" />
            </ButtonLink>
            <ButtonLink href="/platform" variant="secondary" size="lg">
              Explore Platform
            </ButtonLink>
          </div>
        </div>
      </div>
    </SectionContainer>
  );
}
