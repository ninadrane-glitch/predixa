import { ChevronDown } from "lucide-react";
import type { WorkflowRunItem } from "@aii/shared";
import { duration, exactTime, timeAgo, triggerLabel } from "./format";
import { StatusIcon, statusLabel } from "./status-pill";

/** Every run, newest first. Each opens to show what every agent did in it. */
export function ActivityTimeline({
  runs,
  now,
  timeZone,
}: {
  runs: WorkflowRunItem[];
  now: number;
  timeZone: string;
}) {
  return (
    <ol className="divide-y divide-(--border) overflow-hidden rounded-xl border border-(--border) bg-(--surface)">
      {runs.map((run) => {
        const when = run.startedAt ?? run.createdAt;
        return (
          <li key={run.id}>
            <details className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-(--surface-subtle) sm:px-5 [&::-webkit-details-marker]:hidden">
                <StatusIcon status={run.status} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-(--foreground) wrap-anywhere">
                    {triggerLabel(run)}
                  </p>
                  <p className="mt-0.5 text-xs text-(--foreground-muted)">
                    {run.status === "COMPLETED" ? "Finished" : statusLabel(run.status)}
                    {run.durationMs !== null && run.agents.length > 0
                      ? ` in ${duration(run.durationMs)}`
                      : ""}
                    {run.triggeredByName ? ` · ${run.triggeredByName}` : ""}
                  </p>
                </div>
                <time
                  dateTime={when}
                  title={exactTime(when, timeZone)}
                  className="shrink-0 text-xs text-(--foreground-subtle)"
                >
                  {timeAgo(when, now)}
                </time>
                <ChevronDown
                  aria-hidden
                  className="h-4 w-4 shrink-0 text-(--foreground-subtle) transition-transform duration-150 group-open:rotate-180"
                />
              </summary>
              <div className="border-t border-(--border) bg-(--surface-subtle) px-4 py-3 sm:px-5">
                {run.agents.length === 0 ? (
                  <p className="text-[13px] text-(--foreground-muted)">
                    {run.status === "SUPERSEDED"
                      ? "Another upload arrived before this one started, so one run covered both."
                      : "No agent has started yet."}
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {run.agents.map((agent) => (
                      <li key={agent.id} className="flex items-start gap-2.5 text-[13px]">
                        <StatusIcon status={agent.status} className="mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <p className="text-(--foreground)">
                            {agent.agentName}
                            {agent.status !== "COMPLETED" && (
                              <span className="text-(--foreground-muted)">
                                {" "}
                                · {statusLabel(agent.status)}
                              </span>
                            )}
                          </p>
                          {(agent.errorMessage ?? agent.skipReason) && (
                            <p className="mt-0.5 text-xs text-(--foreground-muted) wrap-anywhere">
                              {agent.errorMessage ?? agent.skipReason}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 text-xs tabular-nums text-(--foreground-subtle)">
                          {agent.durationMs === null ? "" : duration(agent.durationMs)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ol>
  );
}
