import type { ReactNode } from "react";
import { AppShell } from "@/components/app/app-shell";
import { SessionProvider } from "@/components/app/session-provider";

export default function ProtectedAppRoutesLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <SessionProvider requireOnboardingComplete>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
