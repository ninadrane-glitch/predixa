import type { WorkflowRunItem, WorkflowTrigger } from "@aii/shared";

const RELATIVE = new Intl.RelativeTimeFormat("en-IN", { numeric: "auto" });

export function timeAgo(iso: string, now: number): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "just now";
  if (abs < 45 * 60) return RELATIVE.format(Math.round(seconds / 60), "minute");
  if (abs < 22 * 3600) return RELATIVE.format(Math.round(seconds / 3600), "hour");
  return RELATIVE.format(Math.round(seconds / 86_400), "day");
}

export function exactTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function duration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return "under 1 s";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${String(seconds)} s`;
  return `${String(Math.floor(seconds / 60))} min ${String(seconds % 60)} s`;
}

export function count(n: number): string {
  return new Intl.NumberFormat("en-IN").format(n);
}

const TRIGGER: Record<WorkflowTrigger, string> = {
  IMPORT_COMPLETED: "New file uploaded",
  SCHEDULE: "Daily refresh",
  MANUAL: "Started by hand",
  RETRY: "Retry after a failure",
};

/** "stock.xlsx uploaded" says more than "New file uploaded" when the name is known. */
export function triggerLabel(run: WorkflowRunItem): string {
  if (run.trigger === "IMPORT_COMPLETED" && run.sourceLabel) {
    return `${run.sourceLabel} uploaded`;
  }
  return TRIGGER[run.trigger];
}
