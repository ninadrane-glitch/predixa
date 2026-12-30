"use client";

import { useState } from "react";
import { Sparkles, X } from "lucide-react";
import type { ScreenBriefResponse, ScreenBriefTarget } from "@aii/shared";
import { ApiError, apiRequest } from "@/lib/api-client";

/**
 * "Explain these numbers in plain English" — a button that asks the server for a
 * short written read-out of the current screen. Every figure it shows was
 * computed deterministically on the server; the language model only turns those
 * exact figures into sentences (and the verified figures are listed beneath the
 * wording so a reader can always check it). When no model is configured, or the
 * call is slow or fails, the server returns a fixed template instead, so the
 * button always works.
 */
export function ScreenBrief({ screen }: { screen: ScreenBriefTarget }) {
  const [loading, setLoading] = useState(false);
  const [brief, setBrief] = useState<ScreenBriefResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    setOpen(true);
    try {
      const res = await apiRequest<ScreenBriefResponse>(
        "/ai/screen-brief",
        { method: "POST", body: { screen } },
      );
      setBrief(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not write the summary just now. The numbers above are still correct.",
      );
    } finally {
      setLoading(false);
    }
  }

  const byAi = brief ? brief.providerUsed.startsWith("gemini") ||
    brief.providerUsed.startsWith("openai") ||
    brief.providerUsed.startsWith("anthropic") : false;

  return (
    <div>
      <button
        type="button"
        onClick={() => void load()}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-lg border border-(--accent-primary)/30 bg-(--accent-primary)/10 px-3.5 py-2 text-xs font-medium text-(--accent-primary) transition-colors duration-150 hover:bg-(--accent-primary)/15 disabled:opacity-60"
      >
        <Sparkles className="h-3.5 w-3.5" />
        {loading
          ? "Writing a plain-English summary…"
          : brief
            ? "Refresh plain-English summary"
            : "Explain these numbers in plain English"}
      </button>

      {open && (loading || brief || error) && (
        <div className="mt-3 rounded-xl border border-(--accent-primary)/25 bg-(--accent-primary)/5 p-4">
          <div className="mb-2 flex items-start justify-between gap-3">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-(--accent-primary)">
              <Sparkles className="h-3.5 w-3.5" />
              In plain English
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Hide summary"
              className="text-(--foreground-subtle) transition-colors duration-150 hover:text-(--foreground)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {loading && (
            <p className="text-sm text-(--foreground-subtle)">
              Reading the numbers above and writing them up…
            </p>
          )}

          {error && !loading && (
            <p className="text-sm text-(--foreground-muted)">{error}</p>
          )}

          {brief && !loading && (
            <>
              <p className="whitespace-pre-line text-sm leading-relaxed text-(--foreground)">
                {/* Models often return markdown bold/italics; we render plain
                    text, so strip the markers rather than show raw asterisks. */}
                {brief.narrative.replace(/\*\*(.*?)\*\*/g, "$1").replace(/(?<!\*)\*(?!\*)/g, "")}
              </p>

              {brief.figures.length > 0 && (
                <div className="mt-3 border-t border-(--border) pt-3">
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-(--foreground-muted)">
                    The exact figures this is based on
                  </p>
                  <ul className="space-y-1">
                    {brief.figures.map((f, i) => (
                      <li key={i} className="text-xs text-(--foreground-subtle)">
                        <span className="font-semibold text-(--foreground)">
                          {f.value}
                        </span>{" "}
                        — {f.label}
                        {f.context ? (
                          <span className="text-(--foreground-subtle)">
                            {" "}
                            ({f.context})
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="mt-3 text-[11px] text-(--foreground-subtle)">
                {byAi
                  ? "Wording written by AI from the figures above. The figures themselves are calculated by Predixa, never by the AI."
                  : "Written from the figures above. (AI wording is off right now, so a fixed summary is shown.)"}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
