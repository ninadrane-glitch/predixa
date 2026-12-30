"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type AuthUserProfile, LoginSchema } from "@aii/shared";
import { ApiError, apiRequest } from "@/lib/api-client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [expiredBanner, setExpiredBanner] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("expired") === "1") {
        setExpiredBanner(true);
      }
    }
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = LoginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid login details.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ user: AuthUserProfile }>("/auth/login", {
        method: "POST",
        body: parsed.data,
      });
      if (
        res.user.activeOrganization &&
        !res.user.activeOrganization.onboardingCompletedAt
      ) {
        router.push("/onboarding");
      } else {
        router.push("/app/dashboard");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to sign in.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-2xl border border-(--border) bg-(--surface) p-6 shadow-(--elev-raised) sm:p-8">
        <h1 className="text-xl font-semibold text-(--foreground)">Sign in</h1>
        <p className="mt-1 text-sm text-(--foreground-muted)">
          Access your Predixa workspace.
        </p>

        {expiredBanner && (
          <div className="mt-4 rounded-lg border border-amber-500/30 bg-(--warning-soft) px-3 py-2 text-sm text-amber-400">
            Your session has expired or requires sign-in. Please log in again.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-500/30 bg-(--danger-soft) px-3 py-2 text-sm text-(--danger)"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-(--foreground-muted)">
              Work Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm transition-colors duration-150 placeholder:text-(--foreground-subtle) hover:border-zinc-400 focus:border-(--accent-primary)"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-(--foreground-muted)">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-(--border-strong) bg-(--surface) px-3 py-2 text-sm transition-colors duration-150 placeholder:text-(--foreground-subtle) hover:border-zinc-400 focus:border-(--accent-primary)"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-(--accent-primary) px-4 py-2.5 text-sm font-medium text-white hover:bg-(--accent-primary-hover) disabled:opacity-60 transition-colors duration-150 disabled:cursor-not-allowed"
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="mt-5 flex items-center justify-between text-xs text-(--foreground-muted)">
          <Link href="/register" className="font-medium text-(--foreground) underline">
            Create account &amp; org
          </Link>
          <Link
            href="/forgot-password"
            className="text-(--foreground-muted) underline transition-colors duration-150 hover:text-(--foreground)"
          >
            Forgot password?
          </Link>
        </div>
      </div>
    </main>
  );
}
