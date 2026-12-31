"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import {
  type AuthUserProfile,
  DEFAULT_CURRENCY_CODE,
  DEFAULT_TIMEZONE,
  RegisterSchema,
} from "@aii/shared";
import { ApiError, apiRequest } from "@/lib/api-client";
import {
  authErrorClass,
  authFieldClass as fieldClass,
  authInlineLinkClass,
  authLabelClass as labelClass,
  authSubmitClass,
} from "@/components/auth/field-styles";

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [organizationName, setOrganizationName] = useState("");
  const [currencyCode, setCurrencyCode] = useState(DEFAULT_CURRENCY_CODE);
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The API may be cold-starting on a sleeping free host; after a few seconds
  // we say so rather than leaving the user staring at a dead button.
  const [slowHint, setSlowHint] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = RegisterSchema.safeParse({
      fullName,
      email,
      password,
      organizationName,
      currencyCode,
      timezone,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid registration input.");
      return;
    }

    setSubmitting(true);
    const slowTimer = window.setTimeout(() => setSlowHint(true), 5000);
    try {
      const res = await apiRequest<{ user: AuthUserProfile }>("/auth/register", {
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
      setError(err instanceof ApiError ? err.message : "Registration failed.");
    } finally {
      window.clearTimeout(slowTimer);
      setSlowHint(false);
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-lg flex-col justify-center px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-12">
      <div className="rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--elev-raised) sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight text-(--foreground) sm:text-2xl">
          Create account &amp; organization
        </h1>
        <p className="mt-1 text-sm text-(--foreground-muted)">
          Set up your first tenant workspace (defaults to INR and Asia/Kolkata).
        </p>

        {error && (
          <div role="alert" className={authErrorClass}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="fullName" className={labelClass}>
              Full Name
            </label>
            <input
              id="fullName"
              required
              autoComplete="name"
              enterKeyHint="next"
              autoCapitalize="words"
              placeholder="Your name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={fieldClass}
            />
          </div>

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
              Password{" "}
              <span className="font-normal text-(--foreground-subtle)">
                (min 10 characters)
              </span>
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                minLength={10}
                autoComplete="new-password"
                enterKeyHint="next"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="••••••••••"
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

          <div>
            <label htmlFor="organizationName" className={labelClass}>
              Organization Name
            </label>
            <input
              id="organizationName"
              required
              autoComplete="organization"
              enterKeyHint="next"
              placeholder="Your brand"
              value={organizationName}
              onChange={(e) => setOrganizationName(e.target.value)}
              className={fieldClass}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-3">
            <div>
              <label htmlFor="currencyCode" className={labelClass}>
                Currency
              </label>
              <input
                id="currencyCode"
                maxLength={3}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                className={`${fieldClass} font-mono`}
              />
            </div>

            <div>
              <label htmlFor="timezone" className={labelClass}>
                Timezone
              </label>
              <input
                id="timezone"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className={`${fieldClass} font-mono`}
              />
            </div>
          </div>

          <button type="submit" disabled={submitting} className={authSubmitClass}>
            {submitting ? "Creating workspace…" : "Register & Create Workspace"}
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

        <p className="mt-4 border-t border-(--border) pt-2 text-center text-sm text-(--foreground-muted)">
          Already have an account?{" "}
          <Link href="/login" className={authInlineLinkClass}>
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
