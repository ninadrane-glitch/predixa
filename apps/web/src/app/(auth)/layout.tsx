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
      <header className="border-b border-(--border) bg-(--surface)">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-(--foreground)"
          >
            <BrandMark className="h-6 w-6" />
            Predixa
          </Link>
          <Link
            href="/"
            className="text-xs font-medium text-(--foreground-muted) hover:text-(--foreground) transition-colors duration-150"
          >
            &larr; Back to public site
          </Link>
        </div>
      </header>
      {children}
    </div>
  );
}
