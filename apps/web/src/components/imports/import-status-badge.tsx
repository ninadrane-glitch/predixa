import type { ImportBatchStatus, MappingConfidence } from "@aii/shared";

const JOB_STATUS_STYLES: Record<
  ImportBatchStatus,
  { label: string; className: string }
> = {
  PENDING_CONFIRMATION: {
    label: "Awaiting Confirmation",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  QUEUED: {
    label: "Queued",
    className: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  },
  PROCESSING: {
    label: "Processing",
    className: "border-indigo-500/30 bg-indigo-500/10 text-indigo-400",
  },
  COMPLETED: {
    label: "Completed",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  COMPLETED_WITH_ERRORS: {
    label: "Completed With Errors",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  },
  FAILED: {
    label: "Failed",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-400",
  },
};

export function ImportStatusBadge({ status }: { status: ImportBatchStatus }) {
  const style = JOB_STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.className}`}
    >
      {style.label}
    </span>
  );
}

const CONFIDENCE_STYLES: Record<
  MappingConfidence,
  { label: string; className: string }
> = {
  HIGH: {
    label: "High confidence",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  AMBIGUOUS: {
    label: "Ambiguous — confirm",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  },
  UNMAPPED: {
    label: "Unmapped",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export function MappingConfidenceBadge({
  confidence,
}: {
  confidence: MappingConfidence;
}) {
  const style = CONFIDENCE_STYLES[confidence];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${style.className}`}
    >
      {style.label}
    </span>
  );
}
