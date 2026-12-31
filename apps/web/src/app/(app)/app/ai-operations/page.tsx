"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type {
  AgentOverview,
  AgentOverviewItem,
  PaginatedResult,
  WorkflowRunItem,
} from "@aii/shared";
import { AlertCircle, CheckCircle2, Clock, Hourglass, Play } from "lucide-react";
import { ActivityTimeline } from "@/components/agents/activity-timeline";
import { AgentCard } from "@/components/agents/agent-card";
import { count, timeAgo, triggerLabel } from "@/components/agents/format";
import { StatusIcon } from "@/components/agents/status-pill";
import { PageHeader } from "@/components/app/not-implemented-panel";
import { useAppSession } from "@/components/app/session-provider";
import { StatCard, StatGrid } from "@/components/app/stat-card";
import { ApiError, apiRequest, isAbortError } from "@/lib/api-client";

const POLL_MS = 1_500;
const PAGE_SIZE = 10;

export default function AiOperationsPage() {
  const { user } = useAppSession();
  const role = user?.activeOrganization?.role ?? "VIEWER";
  const canConfigure = role === "OWNER" || role === "ADMIN";
  const canManage = canConfigure || role === "MANAGER";

  const [overview, setOverview] = useState<AgentOverview | null>(null);
  const [runs, setRuns] = useState<WorkflowRunItem[]>([]);
  const [totalRuns, setTotalRuns] = useState(0);
  const [visible, setVisible] = useState(PAGE_SIZE);
  /** When the figures were fetched, so "5 minutes ago" is measured from then. */
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [nextOverview, nextRuns] = await Promise.all([
          apiRequest<AgentOverview>("/agents", { signal }),
          apiRequest<PaginatedResult<WorkflowRunItem>>(
            `/agents/runs?pageSize=${String(visible)}`,
            { signal },
          ),
        ]);
        setOverview(nextOverview);
        setRuns(nextRuns.items);
        setTotalRuns(nextRuns.total);
        setNow(Date.now());
        setError(null);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(err instanceof ApiError ? err.message : "Unable to load the agents.");
      }
    },
    [visible],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => {
      controller.abort();
    };
  }, [load]);

  const working =
    overview !== null && (overview.activeWorkflow !== null || overview.queuedCount > 0);

  // Follows a run while there is one, and stays quiet otherwise.
  useEffect(() => {
    if (!working) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      timer = setTimeout(() => {
        void load(controller.signal).then(() => {
          if (!controller.signal.aborted) tick();
        });
      }, POLL_MS);
    };
    tick();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [working, load]);

  async function act(path: string, method: "POST" | "PATCH", body?: unknown) {
    setBusy(true);
    try {
      await apiRequest(path, { method, body });
      await load();
    } catch (err) {
      await load();
      setError(err instanceof ApiError ? err.message : "That did not go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const agents = overview?.agents ?? [];
  const failed = agents.filter((a) => a.isEnabled && a.lastRun?.status === "FAILED").length;
  const upToDate = agents.filter((a) => a.isEnabled && a.lastRun?.status === "COMPLETED").length;
  const enabled = agents.filter((a) => a.isEnabled).length;
  const waiting = agents.reduce((sum, a) => sum + a.pendingApprovals, 0);
  const lastFinished = runs.find((r) => r.completedAt !== null && r.status !== "SUPERSEDED");
  const neverRun = overview !== null && !working && totalRuns === 0;
  const timeZone = overview?.schedule.timezone ?? "Asia/Kolkata";

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Operations Centre"
        description="The agents run by themselves after every upload. They suggest and draft; you approve."
        actions={
          canManage ? (
            <button
              type="button"
              disabled={busy || working || overview === null}
              onClick={() => void act("/agents/workflows", "POST")}
              className="pressable inline-flex min-h-11 items-center gap-2 rounded-lg bg-(--accent-primary) px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-(--accent-primary-hover) disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-10"
            >
              <Play className="h-4 w-4" />
              {working ? "Agents are running" : "Run all agents"}
            </button>
          ) : undefined
        }
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg bg-(--danger-soft) px-4 py-3 text-sm text-(--foreground)"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-(--danger)" />
          <span className="min-w-0 wrap-anywhere">{error}</span>
        </div>
      )}

      {overview === null ? (
        error === null && <LoadingCards />
      ) : (
        <>
          {overview.activeWorkflow && (
            <RunningBanner run={overview.activeWorkflow} queued={overview.queuedCount} />
          )}

          <StatGrid label="Agent status">
            <StatCard
              label="Agents up to date"
              icon={CheckCircle2}
              value={`${String(upToDate)} of ${String(enabled)}`}
              tone={enabled > 0 && upToDate === enabled ? "positive" : "neutral"}
            />
            <StatCard
              label="Failed agents"
              icon={AlertCircle}
              value={failed}
              tone={failed > 0 ? "critical" : "neutral"}
              caption={failed > 0 ? "Retry them below" : "No errors"}
            />
            <StatCard
              label="Waiting for your decision"
              icon={Hourglass}
              value={waiting}
              href="/app/recommendations"
            />
            <StatCard
              label="Last run"
              icon={Clock}
              value={lastFinished?.completedAt ? timeAgo(lastFinished.completedAt, now) : "Never"}
              caption={lastFinished ? triggerLabel(lastFinished) : undefined}
            />
          </StatGrid>

          {neverRun && (
            <div className="rounded-xl border border-dashed border-(--border-strong) bg-(--surface) p-6 text-center">
              <h2 className="text-base font-semibold text-(--foreground)">
                No agent has run yet
              </h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-(--foreground-muted)">
                Upload a stock or sales file and they all run on it automatically.
              </p>
              <Link
                href="/app/data-imports"
                className="pressable mt-4 inline-flex min-h-11 items-center rounded-lg border border-(--border-strong) bg-(--surface) px-4 text-sm font-medium text-(--foreground) transition-colors duration-150 hover:bg-(--surface-subtle)"
              >
                Upload a file
              </Link>
            </div>
          )}

          <section aria-labelledby="agents-heading">
            <h2 id="agents-heading" className="mb-3 text-sm font-semibold text-(--foreground)">
              Agents, in the order they run
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {agents.map((agent) => (
                <AgentCard
                  key={agent.key}
                  agent={agent}
                  now={now}
                  timeZone={timeZone}
                  canManage={canManage}
                  canConfigure={canConfigure}
                  busy={busy}
                  onRetry={(id) => void act(`/agents/runs/${id}/retry`, "POST")}
                  onToggle={(a: AgentOverviewItem) =>
                    void act(`/agents/${a.key}/settings`, "PATCH", { isEnabled: !a.isEnabled })
                  }
                />
              ))}
            </div>
          </section>

          {overview.schedule.available && canConfigure && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface) px-4 py-3.5 sm:px-5">
              <div className="min-w-0">
                <label htmlFor="daily-hour" className="text-sm font-medium text-(--foreground)">
                  Daily refresh
                </label>
                <p className="text-xs text-(--foreground-muted)">
                  Keeps days-to-stockout and overdue orders current between uploads.
                </p>
              </div>
              <select
                id="daily-hour"
                disabled={busy}
                value={overview.schedule.dailyHour ?? ""}
                onChange={(e) =>
                  void act("/agents/DATA_INTELLIGENCE/settings", "PATCH", {
                    dailyHour: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                className="min-h-11 rounded-lg border border-(--border-strong) bg-(--surface) px-3 text-base text-(--foreground) sm:min-h-9 sm:text-sm"
              >
                <option value="">Off</option>
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={hour}>
                    {`After ${String(hour).padStart(2, "0")}:00`}
                  </option>
                ))}
              </select>
            </section>
          )}

          {runs.length > 0 && (
            <section aria-labelledby="activity-heading">
              <h2 id="activity-heading" className="mb-3 text-sm font-semibold text-(--foreground)">
                Activity
              </h2>
              <ActivityTimeline runs={runs} now={now} timeZone={timeZone} />
              {totalRuns > runs.length && visible < 50 && (
                <button
                  type="button"
                  onClick={() => {
                    setVisible((v) => Math.min(50, v + PAGE_SIZE));
                  }}
                  className="mt-3 min-h-11 text-[13px] font-medium text-(--accent-primary)"
                >
                  Show more of {count(totalRuns)} runs
                </button>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function RunningBanner({ run, queued }: { run: WorkflowRunItem; queued: number }) {
  const current = run.agents.find((a) => a.status === "RUNNING");
  const done = run.agents.filter((a) => a.status !== "RUNNING" && a.status !== "QUEUED").length;
  const total = Math.max(1, run.agents.length);
  return (
    <div
      role="status"
      className="rounded-xl border border-(--accent-primary-border) bg-(--accent-primary-soft) px-4 py-3.5 sm:px-5"
    >
      <div className="flex items-start gap-2.5">
        <StatusIcon status="RUNNING" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-(--foreground)">
            {current ? `${current.agentName} is working` : "Starting the agents"}
          </p>
          <p className="mt-0.5 text-xs text-(--foreground-muted) wrap-anywhere">
            {triggerLabel(run)}
            {queued > 0 ? " · newer data is waiting and runs next" : ""}
          </p>
        </div>
        <span className="shrink-0 text-xs tabular-nums text-(--foreground-muted)">
          {String(done)} of {String(run.agents.length)}
        </span>
      </div>
      <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-(--accent-primary-border)">
        <div
          className="h-full origin-left rounded-full bg-(--accent-primary) transition-transform duration-300 ease-out"
          style={{ transform: `scaleX(${String(done / total)})` }}
        />
      </div>
    </div>
  );
}

function LoadingCards() {
  return (
    <div role="status" aria-label="Loading agents" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, i) => (
        <div
          key={i}
          className="h-52 animate-pulse rounded-xl border border-(--border) bg-(--surface) motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}
