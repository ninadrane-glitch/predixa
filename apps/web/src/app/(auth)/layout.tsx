import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { BrandMark } from "@/components/marketing/ui";

export const metadata: Metadata = {
  title: "Account Access",
  description: "Sign in or create an organization workspace in Predixa.",
};

export default function AuthLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <div data-app-theme="soft" className="min-h-screen bg-(--background)">
      <header className="border-b border-(--border) bg-(--surface) pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="-mx-2 flex min-h-11 items-center gap-2 rounded-md px-2 py-2 text-sm font-semibold tracking-tight text-(--foreground) focus:outline-none focus-visible:shadow-[0_0_0_3px_var(--accent-primary-soft)]"
          >
            <BrandMark className="h-6 w-6" />
            Predixa
          </Link>
          <Link
            href="/"
            className="-mx-2 inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 py-2 text-sm font-medium text-(--foreground-muted) transition-colors duration-150 hover:text-(--foreground) focus:outline-none focus-visible:shadow-[0_0_0_3px_var(--accent-primary-soft)]"
          >
            <span aria-hidden="true">&larr;</span>
            <span className="sm:hidden">Back</span>
            <span className="hidden sm:inline">Back to public site</span>
          </Link>
        </div>
      </header>
      {children}
    </div>
  );
}
