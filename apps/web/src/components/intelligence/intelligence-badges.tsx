import type {
  ConfidenceStatus,
  ForecastAccuracyStatus,
  StockoutRiskLabel,
} from "@aii/shared";

const CONFIDENCE_STYLES: Record<
  ConfidenceStatus,
  { label: string; className: string }
> = {
  AVAILABLE: {
    label: "Available",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  LOW_CONFIDENCE: {
    label: "Low Confidence",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  INSUFFICIENT_HISTORY: {
    label: "Insufficient History",
    className: "border-orange-500/40 bg-orange-500/10 text-orange-400",
  },
  UNAVAILABLE: {
    label: "Unavailable",
    className: "border-(--border-strong) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export function ForecastConfidenceBadge({
  status,
}: {
  status: ConfidenceStatus;
}) {
  const s = CONFIDENCE_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.className}`}
    >
      {s.label}
    </span>
  );
}

const RISK_STYLES: Record<
  StockoutRiskLabel,
  { label: string; className: string }
> = {
  CRITICAL: {
    label: "Critical",
    className: "border-rose-500/40 bg-rose-500/10 text-rose-400",
  },
  HIGH: {
    label: "High",
    className: "border-orange-500/40 bg-orange-500/10 text-orange-400",
  },
  MEDIUM: {
    label: "Medium",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  HEALTHY: {
    label: "Healthy",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  UNAVAILABLE: {
    label: "Unavailable",
    className: "border-(--border-strong) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export function StockoutRiskBadge({ label }: { label: StockoutRiskLabel }) {
  const s = RISK_STYLES[label];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${s.className}`}
    >
      {s.label}
    </span>
  );
}

const WAPE_STYLES: Record<
  ForecastAccuracyStatus,
  { label: string; className: string }
> = {
  COMPUTED: {
    label: "Computed",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  EXCLUDED_ZERO_DENOMINATOR: {
    label: "Excluded (0 Actual)",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  INSUFFICIENT_DATA: {
    label: "Insufficient Data",
    className: "border-(--border) bg-(--surface-subtle) text-(--foreground-muted)",
  },
};

export function AccuracyStatusBadge({
  status,
}: {
  status: ForecastAccuracyStatus;
}) {
  const s = WAPE_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.className}`}
    >
      {s.label}
    </span>
  );
}
