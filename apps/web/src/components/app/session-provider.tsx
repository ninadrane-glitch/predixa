"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type { AuthUserProfile } from "@aii/shared";
import { ApiError, apiRequest } from "@/lib/api-client";

interface SessionContextValue {
  user: AuthUserProfile | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  switchOrganization: (organizationId: string) => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({
  requireOnboardingComplete = false,
  children,
}: {
  requireOnboardingComplete?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSession = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: AuthUserProfile }>("/auth/me");
      setUser(data.user);

      if (
        requireOnboardingComplete &&
        data.user.activeOrganization &&
        !data.user.activeOrganization.onboardingCompletedAt &&
        pathname !== "/onboarding"
      ) {
        router.replace("/onboarding");
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        router.replace("/login?expired=1");
        return;
      }
      setUser(null);
      router.replace("/login");
    } finally {
      setLoading(false);
    }
  }, [pathname, requireOnboardingComplete, router]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const switchOrganization = useCallback(
    async (organizationId: string) => {
      await apiRequest("/organizations/switch", {
        method: "POST",
        body: { organizationId },
      });
      await loadSession();
      router.refresh();
    },
    [loadSession, router],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      router.replace("/login");
    }
  }, [router]);

  return (
    <SessionContext.Provider
      value={{
        user,
        loading,
        refreshUser: loadSession,
        switchOrganization,
        logout,
      }}
    >
      {loading ? (
        <div className="flex min-h-screen items-center justify-center bg-(--background) text-sm text-(--foreground-muted)">
          Verifying authenticated session...
        </div>
      ) : user ? (
        children
      ) : null}
    </SessionContext.Provider>
  );
}

export function useAppSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useAppSession must be used inside SessionProvider.");
  }
  return ctx;
}
