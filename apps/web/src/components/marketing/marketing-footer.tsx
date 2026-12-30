import Link from "next/link";
import { BrandMark } from "./ui";

const FOOTER_COLUMNS = [
  {
    heading: "Product",
    links: [
      { href: "/platform", label: "Platform & Engines" },
      { href: "/how-it-works", label: "How It Works" },
      { href: "/integrations", label: "Imports & Integrations" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    heading: "Company & Fit",
    links: [
      { href: "/solutions", label: "Solutions" },
      { href: "/about", label: "About" },
      { href: "/book-demo", label: "Book a Demo" },
      { href: "/contact", label: "Contact" },
    ],
  },
  {
    heading: "Workspace Access",
    links: [
      { href: "/login", label: "Sign In" },
      { href: "/register", label: "Create Workspace" },
    ],
  },
] as const;

export function MarketingFooter() {
  return (
    <footer className="border-t border-(--border) bg-(--surface)">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="space-y-3">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <BrandMark />
              <span className="text-sm font-semibold text-(--foreground)">
                Predixa
              </span>
            </Link>
            <p className="text-sm leading-6 text-(--foreground-muted)">
              Know what to stock. Where to stock. When to reorder. Evidence-backed
              inventory decision intelligence built for Indian D2C and ecommerce brands.
            </p>
            <p className="font-mono text-xs text-(--foreground-subtle)">
              Defaults: INR &bull; Asia/Kolkata (configurable per organization)
            </p>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <div key={column.heading} className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-(--foreground)">
                {column.heading}
              </h3>
              <ul className="space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-sm text-(--foreground-muted) transition-colors hover:text-(--accent-primary-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-primary)"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col justify-between gap-3 border-t border-(--border) pt-6 text-xs text-(--foreground-subtle) sm:flex-row sm:items-center">
          <p>
            Decision-support layer only — not an ERP, WMS, or OMS replacement.
            Recommendations do not auto-submit purchase orders or execute physical transfers.
          </p>
          <p className="shrink-0">
            &copy; {new Date().getFullYear()} Predixa
          </p>
        </div>
      </div>
    </footer>
  );
}
