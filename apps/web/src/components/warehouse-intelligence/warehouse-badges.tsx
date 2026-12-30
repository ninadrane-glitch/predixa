import type {
  TransferFeasibilityStatus,
  TransferStatus,
  TransferWorkflowStatus,
} from "@aii/shared";

const FEASIBILITY_STYLES: Record<
  TransferFeasibilityStatus,
  { label: string; className: string }
> = {
  FEASIBLE_TIMELY: {
    label: "Feasible for Shortage",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  LATE_FOR_SHORTAGE: {
    label: "Late (Infeasible for Immediate Shortage)",
    className: "border-rose-500/40 bg-rose-500/10 text-rose-400",
  },
  TRANSIT_TIME_UNKNOWN: {
    label: "Transit Time Unknown",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
};

export function TransferFeasibilityBadge({
  status,
}: {
  status: TransferFeasibilityStatus;
}) {
  const s = FEASIBILITY_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.className}`}
    >
      {s.label}
    </span>
  );
}

const WORKFLOW_STYLES: Record<
  TransferWorkflowStatus,
  { label: string; className: string }
> = {
  PROPOSED: {
    label: "Proposed",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
  IN_REVIEW: {
    label: "In Review",
    className: "border-blue-500/30 bg-blue-500/10 text-blue-400",
  },
  APPROVED: {
    label: "Approved",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  REJECTED: {
    label: "Rejected",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-400",
  },
  DRAFT_CREATED: {
    label: "Draft Created",
    className: "border-teal-200 bg-teal-50 text-teal-800",
  },
};

export function TransferWorkflowBadge({
  status,
}: {
  status: TransferWorkflowStatus;
}) {
  const s = WORKFLOW_STYLES[status] ?? WORKFLOW_STYLES.PROPOSED;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.className}`}
    >
      {s.label}
    </span>
  );
}

const TRANSFER_STATUS_STYLES: Record<
  TransferStatus,
  { label: string; className: string }
> = {
  DRAFT: {
    label: "Draft (Advisory)",
    className: "border-(--border-strong) bg-(--surface-subtle) text-(--foreground)",
  },
  RECOMMENDED: {
    label: "Recommended",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
  APPROVED: {
    label: "Approved",
    className: "border-blue-500/30 bg-blue-500/10 text-blue-400",
  },
  IN_TRANSIT: {
    label: "Dispatched (In Transit)",
    className: "border-indigo-500/30 bg-indigo-500/10 text-indigo-400",
  },
  PARTIALLY_RECEIVED: {
    label: "Partially Received",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  RECEIVED: {
    label: "Received",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  DISCREPANCY: {
    label: "Discrepancy Reported",
    className: "border-rose-500/40 bg-rose-500/10 text-rose-400",
  },
  CANCELLED: {
    label: "Cancelled",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-subtle)",
  },
  REJECTED: {
    label: "Rejected",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-400",
  },
};

export function StockTransferStatusBadge({
  status,
}: {
  status: TransferStatus;
}) {
  const s = TRANSFER_STATUS_STYLES[status] ?? TRANSFER_STATUS_STYLES.DRAFT;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.className}`}
    >
      {s.label}
    </span>
  );
}
