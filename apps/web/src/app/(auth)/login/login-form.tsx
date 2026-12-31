"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { type AuthUserProfile, LoginSchema } from "@aii/shared";
import { ApiError, apiRequest } from "@/lib/api-client";
import {
  authErrorClass,
  authFieldClass as fieldClass,
  authInlineLinkClass,
  authLabelClass as labelClass,
  authMutedLinkClass,
  authSubmitClass,
} from "@/components/auth/field-styles";

export function LoginForm({
  sessionExpired,
}: Readonly<{ sessionExpired: boolean }>) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The API may be cold-starting on a sleeping host; after a few seconds we
  // say so rather than leaving the user staring at a dead button.
  const [slowHint, setSlowHint] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = LoginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid login details.");
      return;
    }

    setSubmitting(true);
    const slowTimer = window.setTimeout(() => setSlowHint(true), 5000);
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
      window.clearTimeout(slowTimer);
      setSlowHint(false);
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-md flex-col justify-center px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-12">
      <div className="rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--elev-raised) sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight text-(--foreground) sm:text-2xl">
          Sign in
        </h1>
        <p className="mt-1 text-sm text-(--foreground-muted)">
          Access your Predixa workspace.
        </p>

        {sessionExpired && (
          <div className="mt-4 rounded-lg border border-(--warning) bg-(--warning-soft) px-3 py-2.5 text-sm text-(--foreground)">
            Your session has expired or requires sign-in. Please log in again.
          </div>
        )}

        {error && (
          <div role="alert" className={authErrorClass}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="email" className={labelClass}>
              Work Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              inputMode="email"
              enterKeyHint="next"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={fieldClass}
            />
          </div>

          <div>
            <label htmlFor="password" className={labelClass}>
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                enterKeyHint="go"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${fieldClass} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute right-1 top-1.5 grid h-11 w-11 place-items-center rounded-lg text-(--foreground-muted) transition-colors duration-150 hover:text-(--foreground) focus:outline-none focus-visible:shadow-[0_0_0_3px_var(--accent-primary-soft)]"
              >
                {showPassword ? (
                  <EyeOff className="h-4.5 w-4.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-4.5 w-4.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button type="submit" disabled={submitting} className={authSubmitClass}>
            {submitting ? "Signing in…" : "Sign in"}
          </button>

          {slowHint && (
            <p
              aria-live="polite"
              className="text-center text-xs leading-relaxed text-(--foreground-muted)"
            >
              Still working — the server may be waking up after a period of
              inactivity. This can take up to a minute the first time.
            </p>
          )}
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 border-t border-(--border) pt-2 text-sm">
          <Link href="/register" className={authInlineLinkClass}>
            Create account &amp; org
          </Link>
          <Link href="/forgot-password" className={authMutedLinkClass}>
            Forgot password?
          </Link>
        </div>
      </div>
    </main>
  );
}
