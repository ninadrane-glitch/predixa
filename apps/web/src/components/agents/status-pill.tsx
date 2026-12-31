import {
  AlertCircle,
  CheckCircle2,
  CircleDashed,
  CircleSlash,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import type { AgentRunStatus, WorkflowRunStatus } from "@aii/shared";
import { cn } from "@/lib/utils";

type Status = AgentRunStatus | WorkflowRunStatus | "NEVER" | "OFF";

const STATUS: Record<Status, { label: string; icon: LucideIcon; pill: string; tint: string }> = {
  COMPLETED: { label: "Up to date", icon: CheckCircle2, pill: "bg-(--success-soft)", tint: "text-(--success)" },
  COMPLETED_WITH_ERRORS: { label: "Finished with errors", icon: AlertCircle, pill: "bg-(--warning-soft)", tint: "text-(--warning)" },
  FAILED: { label: "Failed", icon: AlertCircle, pill: "bg-(--danger-soft)", tint: "text-(--danger)" },
  RUNNING: { label: "Running", icon: Loader2, pill: "bg-(--accent-primary-soft)", tint: "text-(--accent-primary)" },
  QUEUED: { label: "Waiting", icon: CircleDashed, pill: "bg-(--surface-subtle)", tint: "text-(--foreground-subtle)" },
  SKIPPED: { label: "Skipped", icon: CircleSlash, pill: "bg-(--warning-soft)", tint: "text-(--warning)" },
  SUPERSEDED: { label: "Covered by a newer run", icon: CircleSlash, pill: "bg-(--surface-subtle)", tint: "text-(--foreground-subtle)" },
  NEVER: { label: "Not run yet", icon: CircleDashed, pill: "bg-(--surface-subtle)", tint: "text-(--foreground-subtle)" },
  OFF: { label: "Off", icon: CircleSlash, pill: "bg-(--surface-subtle)", tint: "text-(--foreground-subtle)" },
};

export function StatusIcon({ status, className }: { status: Status; className?: string }) {
  const { icon: Icon, tint } = STATUS[status];
  return (
    <Icon
      aria-hidden
      className={cn(
        "h-4 w-4 shrink-0",
        tint,
        status === "RUNNING" && "animate-spin motion-reduce:animate-none",
        className,
      )}
    />
  );
}

/** The colour sits on the icon; the word stays in ink so it is readable. */
export function StatusPill({ status, label }: { status: Status; label?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium text-(--foreground)",
        STATUS[status].pill,
      )}
    >
      <StatusIcon status={status} className="h-3.5 w-3.5" />
      {label ?? STATUS[status].label}
    </span>
  );
}

export function statusLabel(status: Status): string {
  return STATUS[status].label;
}
