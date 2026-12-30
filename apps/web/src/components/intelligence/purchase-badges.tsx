import type { PoStatus, PoWorkflowStage } from "@aii/shared";

const PO_STATUS_STYLES: Record<PoStatus, { label: string; className: string }> =
  {
    UNCONFIRMED: {
      label: "Unconfirmed",
      className: "border-(--border-strong) bg-(--surface-subtle) text-(--foreground)",
    },
    CONFIRMED: {
      label: "Confirmed",
      className: "border-blue-500/30 bg-blue-500/10 text-blue-400",
    },
    PARTIALLY_RECEIVED: {
      label: "Partially Received",
      className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    },
    FULLY_RECEIVED: {
      label: "Fully Received",
      className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
    },
    CANCELLED: {
      label: "Cancelled",
      className: "border-rose-500/30 bg-rose-500/10 text-rose-400",
    },
  };

export function PoStatusBadge({ status }: { status: PoStatus }) {
  const s = PO_STATUS_STYLES[status] ?? PO_STATUS_STYLES.UNCONFIRMED;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.className}`}
    >
      {s.label}
    </span>
  );
}

const PO_STAGE_STYLES: Record<
  PoWorkflowStage,
  { label: string; className: string }
> = {
  DRAFT: {
    label: "Draft",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
  RAISED: {
    label: "Marked Raised",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  SUPPLIER_CONFIRMED: {
    label: "Supplier Confirmed",
    className: "border-blue-500/30 bg-blue-500/10 text-blue-400",
  },
  DISPATCHED: {
    label: "Dispatched",
    className: "border-indigo-500/30 bg-indigo-500/10 text-indigo-400",
  },
  PARTIALLY_RECEIVED: {
    label: "Partial Receipt",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  FULLY_RECEIVED: {
    label: "Final Receipt",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  CANCELLED: {
    label: "Cancelled",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-400",
  },
  IMPORTED: {
    label: "Imported",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export function PoWorkflowStageBadge({ stage }: { stage: PoWorkflowStage }) {
  const s = PO_STAGE_STYLES[stage] ?? PO_STAGE_STYLES.IMPORTED;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.className}`}
    >
      {s.label}
    </span>
  );
}
