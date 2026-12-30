"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ForgotPasswordSchema } from "@aii/shared";
import { ApiError, apiRequest } from "@/lib/api-client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [devPreviewToken, setDevPreviewToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setDevPreviewToken(null);

    const parsed = ForgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid email.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{
        message: string;
        devPreviewToken?: string;
      }>("/auth/forgot-password", {
        method: "POST",
        body: parsed.data,
      });
      setMessage(res.message);
      if (res.devPreviewToken) {
        setDevPreviewToken(res.devPreviewToken);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to request reset.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-2xl border border-(--border) bg-(--surface) p-6 shadow-(--elev-raised) sm:p-8">
        <h1 className="text-xl font-semibold text-(--foreground)">
          Reset password request
        </h1>
        <p className="mt-1 text-sm text-(--foreground-muted)">
          Enter your email to generate a single-use password reset token.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
            {error}
          </div>
        )}
        {message && (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-400">
            {message}
          </div>
        )}
        {devPreviewToken && (
          <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-400">
            <p className="font-semibold">
              Development-Only Reset Token (disabled in production):
            </p>
            <code className="mt-1 block break-all font-mono">{devPreviewToken}</code>
            <Link
              href="/reset-password"
              className="mt-2 inline-block font-medium text-(--accent-secondary) underline transition-colors duration-150 hover:text-(--accent-primary-hover)"
            >
              Go to Reset Password &rarr;
            </Link>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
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
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors duration-150"
          >
            {submitting ? "Generating..." : "Request Reset Token"}
          </button>
        </form>

        <div className="mt-5 flex justify-between text-xs text-(--foreground-muted)">
          <Link href="/login" className="text-(--foreground-muted) underline transition-colors duration-150 hover:text-(--foreground)">
            Back to login
          </Link>
          <Link href="/reset-password" className="text-(--foreground-muted) underline transition-colors duration-150 hover:text-(--foreground)">
            Have a reset token?
          </Link>
        </div>
      </div>
    </main>
  );
}
