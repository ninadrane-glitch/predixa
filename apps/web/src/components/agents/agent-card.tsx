import Link from "next/link";
import {
  ArrowRight,
  Boxes,
  Database,
  Lightbulb,
  RotateCcw,
  ShieldAlert,
  ShoppingCart,
  TrendingUp,
  Truck,
  type LucideIcon,
} from "lucide-react";
import type { AgentFinding, AgentKey, AgentOverviewItem } from "@aii/shared";
import { cn } from "@/lib/utils";
import { count, duration, exactTime, timeAgo } from "./format";
import { StatusPill } from "./status-pill";

const ICON: Record<AgentKey, LucideIcon> = {
  DATA_INTELLIGENCE: Database,
  DEMAND_FORECASTING: TrendingUp,
  STOCKOUT_PREVENTION: ShieldAlert,
  WAREHOUSE_OPTIMIZATION: Truck,
  EXCESS_STOCK: Boxes,
  PROCUREMENT: ShoppingCart,
  DECISIONS: Lightbulb,
};

const DOT: Record<AgentFinding["severity"], string> = {
  critical: "bg-(--danger)",
  warning: "bg-(--warning)",
  info: "bg-(--accent-primary)",
};

export function AgentCard({
  agent,
  now,
  timeZone,
  canManage,
  canConfigure,
  busy,
  onRetry,
  onToggle,
}: {
  agent: AgentOverviewItem;
  now: number;
  timeZone: string;
  canManage: boolean;
  canConfigure: boolean;
  /** An action is in flight, so buttons wait for it. */
  busy: boolean;
  onRetry: (agentRunId: string) => void;
  onToggle: (agent: AgentOverviewItem) => void;
}) {
  const Icon = ICON[agent.key];
  const run = agent.lastRun;
  const status = !agent.isEnabled && run?.status !== "RUNNING" ? "OFF" : (run?.status ?? "NEVER");
  const showResults = run?.status === "COMPLETED";

  return (
    <article
      aria-label={agent.name}
      className="flex min-w-0 flex-col rounded-xl border border-(--border) bg-(--surface) p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-(--radius-tile) bg-(--accent-primary-soft) text-(--accent-primary)"
        >
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <h3 className="text-[15px] font-semibold text-(--foreground)">{agent.name}</h3>
            <StatusPill status={status} />
          </div>
          <p className="mt-1 text-[13px] leading-5 text-(--foreground-muted)">{agent.purpose}</p>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-(--border) pt-4 text-[13px]">
        <div className="min-w-0">
          <dt className="text-xs text-(--foreground-subtle)">Last run</dt>
          <dd
            className="mt-0.5 font-medium text-(--foreground)"
            title={run?.startedAt ? exactTime(run.startedAt, timeZone) : undefined}
          >
            {run?.startedAt ? timeAgo(run.startedAt, now) : "—"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-(--foreground-subtle)">Took</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-(--foreground)">
            {duration(run?.durationMs ?? null)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="truncate text-xs text-(--foreground-subtle)">Processed</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-(--foreground)">
            {showResults && run.recordsProcessed !== null ? (
              <>
                {count(run.recordsProcessed)}{" "}
                <span className="block text-xs font-normal text-(--foreground-muted)">
                  {agent.recordLabel}
                </span>
              </>
            ) : (
              "—"
            )}
          </dd>
        </div>
      </dl>

      {showResults && (
        <ul className="mt-4 space-y-1.5 text-[13px]" aria-label="Findings">
          {run.recommendationsCount !== null && run.recommendationsCount > 0 && (
            <FindingRow
              severity="info"
              label="New or updated recommendations"
              value={run.recommendationsCount}
            />
          )}
          {run.findings.map((f) => (
            <FindingRow key={f.code} severity={f.severity} label={f.label} value={f.value} />
          ))}
          {run.findings.length === 0 && !run.recommendationsCount && (
            <li className="text-(--foreground-muted)">Nothing needs attention.</li>
          )}
        </ul>
      )}

      {run?.status === "FAILED" && (
        <div className="mt-4 rounded-lg bg-(--danger-soft) p-3 text-[13px] text-(--foreground)">
          <p className="wrap-anywhere">{run.errorMessage ?? "This agent stopped unexpectedly."}</p>
          <p className="mt-1 text-xs text-(--foreground-muted)">
            {agent.lastSuccessAt
              ? `Its page still shows results from ${timeAgo(agent.lastSuccessAt, now)}.`
              : "It has no earlier results."}
          </p>
          {canManage && (
            <button
              type="button"
              disabled={busy || !agent.canRetry}
              onClick={() => {
                onRetry(run.id);
              }}
              className="pressable mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg border border-(--border-strong) bg-(--surface) px-4 text-[13px] font-medium text-(--foreground) transition-colors duration-150 hover:bg-(--surface-subtle) disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-9"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry
            </button>
          )}
        </div>
      )}

      {run?.status === "SKIPPED" && agent.isEnabled && (
        <p className="mt-4 rounded-lg bg-(--warning-soft) p-3 text-[13px] text-(--foreground)">
          {run.skipReason}
        </p>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-4">
        <Link
          href={agent.href}
          className="group inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-(--accent-primary) sm:min-h-8"
        >
          {agent.pendingApprovals > 0
            ? `${count(agent.pendingApprovals)} waiting for your decision`
            : "See results"}
          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
        </Link>
        {canConfigure && agent.canDisable && (
          <button
            type="button"
            role="switch"
            aria-checked={agent.isEnabled}
            aria-label={`${agent.name} runs automatically`}
            disabled={busy}
            onClick={() => {
              onToggle(agent);
            }}
            className="inline-flex min-h-11 items-center gap-2 text-xs text-(--foreground-muted) disabled:opacity-60 sm:min-h-8"
          >
            {agent.isEnabled ? "On" : "Off"}
            <span
              aria-hidden
              className={cn(
                "relative h-5 w-9 rounded-full transition-colors duration-150",
                agent.isEnabled ? "bg-(--accent-primary)" : "bg-(--border-strong)",
              )}
            >
              <span
                className={cn(
                  "absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150",
                  agent.isEnabled && "translate-x-4",
                )}
              />
            </span>
          </button>
        )}
      </div>
    </article>
  );
}

function FindingRow({
  severity,
  label,
  value,
}: {
  severity: AgentFinding["severity"];
  label: string;
  value: number;
}) {
  return (
    <li className="flex items-baseline gap-2">
      <span
        aria-hidden
        className={cn("h-1.5 w-1.5 shrink-0 -translate-y-px rounded-full", DOT[severity])}
      />
      <span className="min-w-0 flex-1 text-(--foreground-muted)">{label}</span>
      <span className="font-semibold tabular-nums text-(--foreground)">{count(value)}</span>
    </li>
  );
}
