"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type AuthUserProfile,
  DEFAULT_CURRENCY_CODE,
  DEFAULT_TIMEZONE,
  RegisterSchema,
} from "@aii/shared";
import { ApiError, apiRequest } from "@/lib/api-client";

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [currencyCode, setCurrencyCode] = useState(DEFAULT_CURRENCY_CODE);
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-12">
      <div className="rounded-2xl border border-(--border) bg-(--surface) p-6 shadow-(--elev-raised) sm:p-8">
        <h1 className="text-xl font-semibold text-(--foreground)">
          Create account &amp; organization
        </h1>
        <p className="mt-1 text-sm text-(--foreground-muted)">
          Set up your first tenant workspace (defaults to INR and Asia/Kolkata).
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="fullName" className="block text-sm font-medium text-slate-700">
              Full Name
            </label>
            <input
              id="fullName"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-slate-700">
              Work Email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Password (min 10 characters)
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="organizationName"
              className="block text-sm font-medium text-slate-700"
            >
              Organization Name
            </label>
            <input
              id="organizationName"
              required
              value={organizationName}
              onChange={(e) => setOrganizationName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="currencyCode"
                className="block text-sm font-medium text-slate-700"
              >
                Currency
              </label>
              <input
                id="currencyCode"
                maxLength={3}
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="timezone"
                className="block text-sm font-medium text-slate-700"
              >
                Timezone
              </label>
              <input
                id="timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors duration-150"
          >
            {submitting ? "Creating workspace..." : "Register & Create Workspace"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-(--foreground-muted)">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-(--foreground) underline">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
