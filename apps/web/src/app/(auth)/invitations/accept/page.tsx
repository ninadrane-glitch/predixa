"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcceptInvitationSchema } from "@aii/shared";
import { ApiError, apiRequest } from "@/lib/api-client";

export default function AcceptInvitationPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = AcceptInvitationSchema.safeParse({ token });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid invitation token.");
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest("/organizations/invitations/accept", {
        method: "POST",
        body: parsed.data,
      });
      router.push("/app/dashboard");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in with the invited email address first.");
        return;
      }
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to accept invitation.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-xl border border-(--border) bg-(--surface) p-6 shadow-(--elev-card)">
        <h1 className="text-xl font-semibold text-(--foreground)">
          Accept Organization Invitation
        </h1>
        <p className="mt-1 text-sm text-(--foreground-muted)">
          Sign in with the invited email account, then enter your invitation token.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="token" className="block text-sm font-medium text-slate-700">
              Invitation Token
            </label>
            <input
              id="token"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors duration-150"
          >
            {submitting ? "Accepting..." : "Accept & Switch to Organization"}
          </button>
        </form>

        <div className="mt-5 flex justify-between text-xs text-(--foreground-muted)">
          <Link href="/login" className="text-(--foreground-muted) underline transition-colors duration-150 hover:text-(--foreground)">
            Sign in
          </Link>
          <Link href="/workspace" className="text-(--foreground-muted) underline transition-colors duration-150 hover:text-(--foreground)">
            Back to workspace
          </Link>
        </div>
      </div>
    </main>
  );
}
