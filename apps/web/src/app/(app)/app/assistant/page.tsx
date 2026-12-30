"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type {
  AssistantConversationDetail,
  AssistantConversationSummary,
  AssistantSuggestedQuestion,
} from "@aii/shared";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bot,
  Clock,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { ApiError, apiRequest } from "@/lib/api-client";

export default function AssistantPage() {
  const [suggested, setSuggested] = useState<AssistantSuggestedQuestion[]>([]);
  const [conversations, setConversations] = useState<
    AssistantConversationSummary[]
  >([]);
  const [activeConv, setActiveConv] =
    useState<AssistantConversationDetail | null>(null);
  const [questionInput, setQuestionInput] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSidebar = useCallback(async () => {
    setLoadingList(true);
    try {
      const [sqRes, convRes] = await Promise.all([
        apiRequest<AssistantSuggestedQuestion[]>(
          "/assistant/suggested-questions",
        ),
        apiRequest<AssistantConversationSummary[]>("/assistant/conversations"),
      ]);
      setSuggested(sqRes);
      setConversations(convRes);
      if (convRes.length > 0 && !activeConv) {
        const detail = await apiRequest<AssistantConversationDetail>(
          `/assistant/conversations/${convRes[0]!.id}`,
        );
        setActiveConv(detail);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load assistant conversations.",
      );
    } finally {
      setLoadingList(false);
    }
  }, [activeConv]);

  useEffect(() => {
    void loadSidebar();
  }, [loadSidebar]);

  async function selectConversation(id: string) {
    setError(null);
    try {
      const detail = await apiRequest<AssistantConversationDetail>(
        `/assistant/conversations/${id}`,
      );
      setActiveConv(detail);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not open conversation.",
      );
    }
  }

  async function createNewConversation(initialQuestion?: string) {
    setSending(true);
    setError(null);
    try {
      const detail = await apiRequest<AssistantConversationDetail>(
        "/assistant/conversations",
        {
          method: "POST",
          body: initialQuestion ? { initialQuestion } : {},
        },
      );
      setActiveConv(detail);
      const list = await apiRequest<AssistantConversationSummary[]>(
        "/assistant/conversations",
      );
      setConversations(list);
      if (initialQuestion) setQuestionInput("");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to create conversation.",
      );
    } finally {
      setSending(false);
    }
  }

  async function deleteConversation(id: string) {
    setError(null);
    try {
      await apiRequest(`/assistant/conversations/${id}`, { method: "DELETE" });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConv?.id === id) {
        setActiveConv(null);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete conversation.",
      );
    }
  }

  async function askQuestion(rawText?: string) {
    const q = (rawText ?? questionInput).trim();
    if (!q) return;

    if (!activeConv) {
      await createNewConversation(q);
      return;
    }

    setSending(true);
    setError(null);
    try {
      const updated = await apiRequest<AssistantConversationDetail>(
        `/assistant/conversations/${activeConv.id}/messages`,
        {
          method: "POST",
          body: { question: q },
        },
      );
      setActiveConv(updated);
      setQuestionInput("");
      const list = await apiRequest<AssistantConversationSummary[]>(
        "/assistant/conversations",
      );
      setConversations(list);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Assistant query failed. Please retry.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Decision Assistant"
        description="Ask natural-language questions backed strictly by typed, permission-checked deterministic inventory tools—zero LLM arithmetic or fabricated numbers."
        actions={
          <button
            type="button"
            disabled={sending}
            onClick={() => void createNewConversation()}
            className="inline-flex items-center gap-2 rounded-lg bg-(--accent-primary) px-3.5 py-2 text-xs font-semibold text-white hover:bg-(--accent-primary-hover) disabled:opacity-60 transition-colors duration-150 disabled:cursor-not-allowed"
          >
            <MessageSquarePlus className="h-4 w-4" />
            New Conversation
          </button>
        }
      />

      <div className="flex items-center gap-3 rounded-xl border border-(--accent-primary-border) bg-(--accent-primary-soft) px-4 py-3 text-xs leading-relaxed text-(--foreground-muted)">
        <span className="icon-chip shrink-0">
          <ShieldCheck className="h-4.5 w-4.5" />
        </span>
        <span>
          <strong className="font-semibold text-(--accent-primary-hover)">
            Verified Tool Guardrail:
          </strong>{" "}
          Answers invoke tenant-scoped backend calculation services directly
          (never raw SQL) and disclose data timestamps, formulas, assumptions,
          and missing-data warnings.
        </span>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* `[&>*]:min-w-0`: a grid child defaults to `min-width: auto`, so the
          sidebar stayed as wide as the longest suggested question and pushed
          21px off the right of a 320px screen. */}
      <div className="grid gap-6 *:min-w-0 lg:grid-cols-12">
        {/* Conversation History Sidebar */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-4">
          <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-(--foreground-subtle)">
              Conversations
            </h2>
            {loadingList ? (
              <div className="mt-3 space-y-2">
                {[1, 2].map((n) => (
                  <div
                    key={n}
                    className="h-10 animate-pulse rounded bg-(--surface-subtle)"
                  />
                ))}
              </div>
            ) : conversations.length === 0 ? (
              <p className="mt-3 text-xs text-(--foreground-subtle)">
                No conversations yet. Pick a suggested question or ask below.
              </p>
            ) : (
              <div className="mt-3 space-y-1.5">
                {conversations.map((c) => {
                  const isActive = c.id === activeConv?.id;
                  return (
                    <div
                      key={c.id}
                      className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors duration-150 ${
                        isActive
                          ? "border-(--accent-primary-border) bg-(--accent-primary-soft)"
                          : "border-(--border) hover:border-(--accent-primary-border) hover:bg-(--surface-subtle)"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void selectConversation(c.id)}
                        className="flex-1 text-left"
                      >
                        <p className="font-medium text-(--foreground) line-clamp-1">
                          {c.title}
                        </p>
                        <p className="mt-0.5 text-[10px] text-(--foreground-subtle)">
                          {new Date(c.updatedAt).toLocaleString()}
                        </p>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete conversation ${c.title}`}
                        onClick={() => void deleteConversation(c.id)}
                        className="rounded p-1 text-(--foreground-subtle) hover:text-rose-400 transition-colors duration-150"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-(--foreground-subtle)">
              <Sparkles className="h-3.5 w-3.5 text-(--accent-primary)" />
              Suggested Questions
            </h2>
            <div className="mt-3 flex flex-col gap-1.5">
              {suggested.map((sq) => (
                <button
                  key={sq.id}
                  type="button"
                  disabled={sending}
                  onClick={() => void askQuestion(sq.question)}
                  className="group rounded-lg border border-(--border) bg-(--surface-subtle) px-3 py-2 text-left text-xs text-(--foreground) hover:border-(--accent-primary-border) hover:bg-(--accent-primary-soft) disabled:opacity-50 transition-colors duration-150"
                >
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-(--accent-primary)">
                    {sq.category}
                  </span>
                  {sq.question}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Main Chat Panel */}
        <section className="lg:col-span-8 xl:col-span-9 flex flex-col rounded-xl border border-(--border) bg-(--surface)">
          <div className="flex-1 space-y-5 p-5 max-h-170 overflow-y-auto">
            {!activeConv || activeConv.messages.length === 0 ? (
              <div className="enter-fade-up flex flex-col items-center px-4 py-10 text-center sm:py-14">
                <span className="ai-glow inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,var(--accent-primary),var(--accent-secondary))] text-white shadow-(--elev-raised)">
                  <Bot className="h-8 w-8" />
                </span>
                <h2 className="mt-5 text-xl font-semibold tracking-[-0.01em] text-(--foreground)">
                  Ask about your verified inventory state
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-(--foreground-muted)">
                  Every answer is computed by typed, permission-checked backend
                  tools — stockout risk, days of cover, delayed POs, transfer vs
                  purchase, or tied-up capital. No LLM arithmetic, no guessed
                  numbers.
                </p>

                {suggested.length > 0 && (
                  <div className="mt-8 w-full max-w-2xl text-left">
                    <p className="eyebrow mb-3 flex items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5 text-(--accent-primary)" />
                      Start with a question
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {suggested.slice(0, 4).map((sq) => (
                        <button
                          key={sq.id}
                          type="button"
                          disabled={sending}
                          onClick={() => void askQuestion(sq.question)}
                          className="card-lift btn-arrow group flex items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface-subtle) p-4 text-left disabled:opacity-50"
                        >
                          <span className="min-w-0">
                            <span className="block text-[10px] font-semibold uppercase tracking-wide text-(--accent-primary)">
                              {sq.category}
                            </span>
                            <span className="mt-1 block text-sm leading-snug text-(--foreground)">
                              {sq.question}
                            </span>
                          </span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-(--foreground-subtle)" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              activeConv.messages.map((msg) =>
                msg.role === "USER" ? (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-xl rounded-2xl rounded-br-md bg-(--accent-primary) px-4 py-2.5 text-sm leading-relaxed text-white shadow-(--elev-card)">
                      {msg.content}
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="space-y-3 rounded-xl border border-(--border) bg-(--surface-subtle)/60 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-semibold text-(--foreground)">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[linear-gradient(135deg,var(--accent-primary),var(--accent-secondary))] text-white">
                          <Bot className="h-3.5 w-3.5" />
                        </span>
                        Predixa
                        <span className="rounded bg-(--accent-primary-soft) px-1.5 py-0.5 text-[10px] font-medium text-(--accent-primary-hover)">
                          {msg.intent ?? "ANSWER"}
                        </span>
                      </span>
                      <div className="flex items-center gap-2 text-[10px] text-(--foreground-subtle)">
                        {msg.providerUsed && (
                          <span className="rounded bg-(--border) px-1.5 py-0.5 text-(--foreground-muted)">
                            {msg.providerUsed}
                          </span>
                        )}
                        {msg.dataTimestamp && (
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            Data: {new Date(msg.dataTimestamp).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="whitespace-pre-line text-sm leading-relaxed text-(--foreground)">
                      {msg.content}
                    </p>

                    {msg.supportingValues.length > 0 && (
                      <div className="rounded-lg border border-(--border) bg-(--surface) p-3">
                        <p className="mb-1.5 font-semibold text-(--foreground-muted)">
                          Supporting Verified Values
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {msg.supportingValues.map((sv, idx) => (
                            <div
                              key={idx}
                              className="rounded border border-(--border) bg-(--surface-subtle) px-2.5 py-1.5"
                            >
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="font-medium text-(--foreground)">
                                  {sv.label}
                                </span>
                                <span className="font-mono font-semibold text-(--foreground)">
                                  {sv.value}
                                </span>
                              </div>
                              {sv.context && (
                                <p className="mt-0.5 text-[11px] text-(--foreground-subtle)">
                                  {sv.context}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {msg.recommendedAction && (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-emerald-300">
                        <strong>Recommended Action:</strong>{" "}
                        {msg.recommendedAction}
                      </div>
                    )}

                    {msg.calculationExplanation && (
                      <div className="text-[11px] text-(--foreground-muted)">
                        <strong>Calculation & Rule:</strong>{" "}
                        {msg.calculationExplanation}
                      </div>
                    )}

                    {msg.assumptions.length > 0 && (
                      <div className="text-[11px] text-(--foreground-subtle)">
                        <strong>Assumptions:</strong>{" "}
                        {msg.assumptions.join(" · ")}
                      </div>
                    )}

                    {msg.warnings.length > 0 && (
                      <div className="space-y-1">
                        {msg.warnings.map((w, idx) => (
                          <div
                            key={idx}
                            className="flex items-start gap-1.5 rounded bg-amber-500/10 px-2.5 py-1.5 text-amber-400"
                          >
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.citations.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {msg.citations.map((cit, idx) => (
                          <Link
                            key={`${cit.id}-${idx}`}
                            href={cit.href}
                            className="inline-flex items-center rounded-md border border-(--accent-primary-border) bg-(--surface) px-2.5 py-1 text-[11px] font-medium text-(--accent-primary-hover) hover:bg-(--accent-primary-soft) transition-colors duration-150"
                          >
                            {cit.label} →
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                ),
              )
            )}
            {sending && (
              <div className="flex items-center gap-2 rounded-xl border border-(--border) bg-(--surface-subtle) px-4 py-3 text-xs text-(--foreground-muted)">
                <Bot className="h-4 w-4 animate-pulse text-(--accent-primary)" />
                Querying verified backend tools...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askQuestion();
            }}
            className="flex items-center gap-2.5 border-t border-(--border) bg-(--surface) p-4"
          >
            <input
              type="text"
              aria-label="Ask Predixa"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              disabled={sending}
              placeholder="Ask about stockouts, low cover, delayed POs, transfer vs purchase, or excess capital..."
              className="flex-1 rounded-xl border border-(--border) bg-(--surface-subtle) px-4 py-2.5 text-sm text-(--foreground) transition-[border-color,box-shadow] duration-150 focus:border-(--accent-primary) focus:bg-(--surface) focus:shadow-[0_0_0_3px_var(--accent-primary-soft)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || questionInput.trim().length < 2}
              className="pressable inline-flex items-center gap-1.5 rounded-xl bg-(--accent-primary) px-4 py-2.5 text-sm font-medium text-white shadow-[0_1px_2px_rgba(0,0,0,0.3),0_8px_20px_-10px_rgba(79,95,240,0.7)] transition-[background-color,box-shadow] duration-150 hover:bg-(--accent-primary-hover) disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
            >
              <Send className="h-4 w-4" />
              Ask
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
