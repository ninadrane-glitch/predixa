/**
 * The agent catalogue and the pure rules for running agents in order.
 *
 * An agent is a named wrapper around a deterministic engine. Nothing here
 * calculates a business figure, and nothing here calls a language model.
 */

export const AGENT_KEYS = [
  "DATA_INTELLIGENCE",
  "DEMAND_FORECASTING",
  "STOCKOUT_PREVENTION",
  "WAREHOUSE_OPTIMIZATION",
  "EXCESS_STOCK",
  "PROCUREMENT",
  "DECISIONS",
] as const;
export type AgentKey = (typeof AGENT_KEYS)[number];

export const WORKFLOW_TRIGGERS = ["IMPORT_COMPLETED", "SCHEDULE", "MANUAL", "RETRY"] as const;
export type WorkflowTrigger = (typeof WORKFLOW_TRIGGERS)[number];

export const WORKFLOW_RUN_STATUSES = [
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "COMPLETED_WITH_ERRORS",
  "FAILED",
  /** A newer queued upload covered the same data, so this one never needed to run. */
  "SUPERSEDED",
] as const;
export type WorkflowRunStatus = (typeof WORKFLOW_RUN_STATUSES)[number];

export const AGENT_RUN_STATUSES = [
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "SKIPPED",
] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export interface AgentCatalogEntry {
  key: AgentKey;
  name: string;
  /** What it does, for someone who has never seen the engine names. */
  purpose: string;
  dependsOn: readonly AgentKey[];
  /** The page showing this agent's results. */
  href: string;
  /** What `recordsProcessed` counts. */
  recordLabel: string;
  /** Stock and forecasts feed everything else, so they cannot be turned off. */
  canDisable: boolean;
}

/** In execution order: every agent appears after everything it depends on. */
export const AGENT_CATALOG: readonly AgentCatalogEntry[] = [
  {
    key: "DATA_INTELLIGENCE",
    name: "Data Intelligence",
    purpose: "Reconciles stock across sources and recalculates every position.",
    dependsOn: [],
    href: "/app/reconciliation",
    recordLabel: "stock positions",
    canDisable: false,
  },
  {
    key: "DEMAND_FORECASTING",
    name: "Demand Forecasting",
    purpose: "Forecasts daily demand from your sales history.",
    dependsOn: ["DATA_INTELLIGENCE"],
    href: "/app/forecasting",
    recordLabel: "forecasts",
    canDisable: false,
  },
  {
    key: "STOCKOUT_PREVENTION",
    name: "Stockout Prevention",
    purpose: "Finds positions that will run out before new stock can arrive.",
    dependsOn: ["DEMAND_FORECASTING"],
    href: "/app/stockout-intelligence",
    recordLabel: "positions checked",
    canDisable: true,
  },
  {
    key: "WAREHOUSE_OPTIMIZATION",
    name: "Warehouse Optimization",
    purpose: "Suggests moving spare stock to warehouses that are short.",
    dependsOn: ["DEMAND_FORECASTING"],
    href: "/app/warehouse-intelligence",
    recordLabel: "transfer options",
    canDisable: true,
  },
  {
    key: "EXCESS_STOCK",
    name: "Dead & Excess Stock",
    purpose: "Finds slow, unsold and overstocked items.",
    dependsOn: ["DEMAND_FORECASTING"],
    href: "/app/excess-inventory",
    recordLabel: "positions checked",
    canDisable: true,
  },
  {
    key: "PROCUREMENT",
    name: "Procurement",
    purpose: "Works out what to buy, how much, and from which supplier.",
    dependsOn: ["DEMAND_FORECASTING"],
    href: "/app/purchase-planning",
    recordLabel: "purchase needs",
    canDisable: true,
  },
  {
    key: "DECISIONS",
    name: "Alerts & Recommendations",
    purpose: "Turns the findings into alerts and one ranked list of actions.",
    dependsOn: ["DEMAND_FORECASTING", "EXCESS_STOCK"],
    href: "/app/recommendations",
    recordLabel: "issues evaluated",
    canDisable: true,
  },
];

export function getAgent(key: AgentKey): AgentCatalogEntry {
  const entry = AGENT_CATALOG.find((a) => a.key === key);
  if (!entry) throw new Error(`Unknown agent: ${key}`);
  return entry;
}

export type AgentFindingSeverity = "info" | "warning" | "critical";

export interface AgentFinding {
  code: string;
  label: string;
  value: number;
  severity: AgentFindingSeverity;
}

/** An agent's position within one workflow, as far as ordering is concerned. */
export interface AgentStepState {
  status: AgentRunStatus;
  /** Skipped because it is switched off, not because something broke. */
  disabled: boolean;
}

/**
 * The agent that stops this one from running, or null if it may run.
 *
 * A failed dependency blocks. So does one that was itself skipped by a failure.
 * One that is switched off does not: that was a choice, and dependants use the
 * most recent results it left.
 */
export function findBlockingDependency(
  key: AgentKey,
  steps: ReadonlyMap<AgentKey, AgentStepState>,
): AgentKey | null {
  for (const dep of getAgent(key).dependsOn) {
    const step = steps.get(dep);
    // Not part of this run (a retry covers only what failed): already done.
    if (!step || step.disabled) continue;
    if (step.status === "FAILED" || step.status === "SKIPPED") return dep;
  }
  return null;
}

/** The agent and everything downstream of it, in execution order. */
export function agentWithDependants(key: AgentKey): AgentKey[] {
  const included = new Set<AgentKey>([key]);
  for (const agent of AGENT_CATALOG) {
    if (agent.dependsOn.some((d) => included.has(d))) included.add(agent.key);
  }
  return AGENT_CATALOG.filter((a) => included.has(a.key)).map((a) => a.key);
}

export function summarizeWorkflowStatus(
  steps: readonly AgentStepState[],
): "COMPLETED" | "COMPLETED_WITH_ERRORS" | "FAILED" {
  const failed = steps.some((s) => s.status === "FAILED");
  if (!failed) return "COMPLETED";
  return steps.some((s) => s.status === "COMPLETED") ? "COMPLETED_WITH_ERRORS" : "FAILED";
}

/**
 * The organization's local date if its daily refresh is due, otherwise null.
 * The date doubles as the duplicate guard: one scheduled run per local day.
 */
export function dueScheduleDate(params: {
  now: Date;
  timezone: string;
  dailyHour: number | null;
}): string | null {
  const { now, timezone, dailyHour } = params;
  if (dailyHour === null) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  if (Number(get("hour")) < dailyHour) return null;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export interface AgentRunItem {
  id: string;
  workflowRunId: string;
  agentKey: AgentKey;
  agentName: string;
  status: AgentRunStatus;
  attempt: number;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  /** Null when the agent did not get far enough to count anything. */
  recordsProcessed: number | null;
  recommendationsCount: number | null;
  findings: AgentFinding[];
  errorMessage: string | null;
  /** Why it did not run, when `status` is SKIPPED. */
  skipReason: string | null;
}

export interface WorkflowRunItem {
  id: string;
  trigger: WorkflowTrigger;
  /** The file behind an import, for the timeline. */
  sourceLabel: string | null;
  status: WorkflowRunStatus;
  triggeredByName: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  agents: AgentRunItem[];
}

export interface AgentOverviewItem {
  key: AgentKey;
  name: string;
  purpose: string;
  href: string;
  recordLabel: string;
  dependsOn: AgentKey[];
  canDisable: boolean;
  isEnabled: boolean;
  /** Most recent run, whatever its result. Null if it has never run. */
  lastRun: AgentRunItem | null;
  /** When it last finished successfully: how old its current results are. */
  lastSuccessAt: string | null;
  /** Proposals of this agent's kind still waiting for a person. */
  pendingApprovals: number;
  canRetry: boolean;
}

export interface AgentOverview {
  activeWorkflow: WorkflowRunItem | null;
  queuedCount: number;
  agents: AgentOverviewItem[];
  schedule: {
    /** False when no external trigger is configured on this server. */
    available: boolean;
    dailyHour: number | null;
    timezone: string;
  };
}
