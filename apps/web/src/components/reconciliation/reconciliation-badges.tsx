import type {
  AliasConfidence,
  AliasMappingStatus,
  ReconciliationConflictStatus,
  ReconciliationStatus,
} from "@aii/shared";

const ALIAS_STATUS_STYLE: Record<
  AliasMappingStatus,
  { label: string; className: string }
> = {
  UNMAPPED: {
    label: "Unmapped",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-400",
  },
  PENDING_CONFIRMATION: {
    label: "Pending Confirmation",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  },
  CONFIRMED: {
    label: "Confirmed",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  REJECTED: {
    label: "Rejected",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export function AliasStatusBadge({ status }: { status: AliasMappingStatus }) {
  const s = ALIAS_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.className}`}
    >
      {s.label}
    </span>
  );
}

const CONFIDENCE_STYLE: Record<
  AliasConfidence,
  { label: string; className: string }
> = {
  HIGH: {
    label: "High",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  MEDIUM: {
    label: "Medium",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  LOW: {
    label: "Low",
    className: "border-orange-500/30 bg-orange-500/10 text-orange-400",
  },
  UNCERTAIN: {
    label: "Uncertain",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export function AliasConfidenceBadge({
  confidence,
  score,
}: {
  confidence: AliasConfidence;
  score: number | null;
}) {
  const s = CONFIDENCE_STYLE[confidence];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.className}`}
    >
      {s.label}
      {score !== null ? ` (${String(Math.round(score * 100))}%)` : ""}
    </span>
  );
}

const RECON_STATUS_STYLE: Record<
  ReconciliationStatus,
  { label: string; className: string }
> = {
  RECONCILED: {
    label: "Reconciled",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  RULE_RESOLVED_CONFLICT: {
    label: "Rule Resolved Conflict",
    className: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  },
  CONFLICT_UNRESOLVED: {
    label: "Conflict — Needs Review",
    className: "border-rose-500/40 bg-rose-500/10 text-rose-400",
  },
  MANUALLY_RESOLVED: {
    label: "Manually Resolved",
    className: "border-indigo-500/30 bg-indigo-500/10 text-indigo-400",
  },
  UNAVAILABLE: {
    label: "Unavailable",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export function ReconciliationStatusBadge({
  status,
}: {
  status: ReconciliationStatus;
}) {
  const s = RECON_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${s.className}`}
    >
      {s.label}
    </span>
  );
}

const CONFLICT_STATUS_STYLE: Record<
  ReconciliationConflictStatus,
  { label: string; className: string }
> = {
  OPEN: {
    label: "Open Conflict",
    className: "border-rose-500/40 bg-rose-500/10 text-rose-400",
  },
  RESOLVED_BY_RULE: {
    label: "Resolved by Rule",
    className: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  },
  RESOLVED_MANUALLY: {
    label: "Resolved Manually",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  DISMISSED: {
    label: "Dismissed",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export function ConflictStatusBadge({
  status,
}: {
  status: ReconciliationConflictStatus;
}) {
  const s = CONFLICT_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.className}`}
    >
      {s.label}
    </span>
  );
}
