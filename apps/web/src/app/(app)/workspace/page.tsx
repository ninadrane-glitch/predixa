"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { SessionProvider, useAppSession } from "@/components/app/session-provider";

function WorkspaceRedirectInner() {
  const router = useRouter();
  const { user } = useAppSession();

  useEffect(() => {
    if (!user) return;
    if (
      user.activeOrganization &&
      !user.activeOrganization.onboardingCompletedAt
    ) {
      router.replace("/onboarding");
    } else {
      router.replace("/app/dashboard");
    }
  }, [router, user]);

  return (
    <div className="p-8 text-sm text-(--foreground-muted)">
      Redirecting to workspace...
    </div>
  );
}

export default function LegacyWorkspaceRedirectPage() {
  return (
    <SessionProvider>
      <WorkspaceRedirectInner />
    </SessionProvider>
  );
}
