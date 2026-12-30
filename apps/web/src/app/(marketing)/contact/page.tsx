import type { Metadata } from "next";
import Link from "next/link";
import { ContactForm } from "@/components/forms/contact-form";
import { StatusPill } from "@/components/marketing/ui";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Contact the Predixa team with questions about file onboarding, multi-warehouse support, or architecture.",
};

export default function ContactPage() {
  return (
    <section className="py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-5">
            <StatusPill tone="green">Contact Us</StatusPill>
            <h1 className="text-3xl font-semibold tracking-tight text-(--foreground)">
              Talk with our team
            </h1>
            <p className="text-base leading-7 text-(--foreground-muted)">
              Share questions about your Excel/CSV export structure, multi-warehouse stock
              reconciliation, or tenant security controls.
            </p>

            <div className="space-y-3 rounded-xl border border-(--border) bg-(--surface) p-5 text-sm">
              <p className="font-semibold text-(--foreground)">Looking for a product walkthrough?</p>
              <p className="text-(--foreground-muted)">
                Include your warehouse and SKU range directly via our demo request form.
              </p>
              <Link
                href="/book-demo"
                className="inline-block font-medium text-(--accent-primary-hover) underline"
              >
                Go to Book a Demo &rarr;
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7">
            <ContactForm />
          </div>
        </div>
      </div>
    </section>
  );
}
