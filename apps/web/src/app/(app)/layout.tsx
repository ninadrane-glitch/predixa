import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Workspace",
  robots: { index: false, follow: false },
};

/**
 * Authenticated area wrapper.
 *
 * This layout deliberately renders no chrome of its own. The routes beneath it
 * bring their own: `/app/*` renders `AppShell` (sidebar + sticky header) and
 * `/onboarding` renders its own page header. A bar here stacked a second,
 * near-empty header above both of those on every authenticated screen.
 */
export default function AuthenticatedAppLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return <div className="min-h-screen bg-(--background)">{children}</div>;
}
