import {
  AGENT_KEYS,
  agentWithDependants,
  dueScheduleDate,
  findBlockingDependency,
  getAgent,
  summarizeWorkflowStatus,
  type AgentKey,
  type AgentStepState,
  type WorkflowTrigger,
} from "@aii/shared";
import { Prisma, type PrismaClient } from "../index.js";
import { AGENT_RUNNERS, type AgentResult, type AgentRunners } from "./runners.js";

/**
 * Runs the agents over one organization's data, in order.
 *
 * The database is the queue and the lock, so this behaves the same with or
 * without Redis, and in the API or the worker:
 * - `idempotencyKey` is unique, so one event starts at most one run;
 * - `activeSlot` is unique, so one run at a time per organization;
 * - an upload arriving mid-run waits as `QUEUED` and is picked up by whichever
 *   process finishes the current run.
 */

const ACTIVE = "ACTIVE";
const HEARTBEAT_MS = 15_000;
/** Longer than the engines' transaction limit, so a slow step is not mistaken for a dead one. */
const STALE_AFTER_MS = 4 * 60_000;
const RETRY_DELAYS_MS: readonly number[] = [1_000, 4_000];

const TRIGGER_TYPES: Record<WorkflowTrigger, string> = {
  IMPORT_COMPLETED: "POST_IMPORT",
  SCHEDULE: "SCHEDULE",
  MANUAL: "MANUAL",
  RETRY: "MANUAL",
};

export interface OrchestratorOptions {
  /** Replaced in tests to make a chosen agent fail. */
  runners?: Partial<AgentRunners>;
  retryDelaysMs?: readonly number[];
  /** Receives full error detail; users are shown a short version. */
  log?: (message: string) => void;
}

/** A run is already in progress for this organization. */
export class WorkflowActiveError extends Error {
  constructor() {
    super("The agents are already running for this organization.");
    this.name = "WorkflowActiveError";
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Database errors quote queries and code paths, which are not for the screen. */
function publicErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name.startsWith("PrismaClient")) {
    const code = (error as { code?: unknown }).code;
    return `The database could not complete this step${typeof code === "string" ? ` (${code})` : ""}.`;
  }
  const message = error instanceof Error ? error.message : String(error);
  return (message.split("\n")[0] || "Unknown error").slice(0, 300);
}

/** Records an event to process. Returns the existing run if it was seen before. */
export async function enqueueWorkflow(params: {
  prisma: PrismaClient;
  organizationId: string;
  trigger: WorkflowTrigger;
  idempotencyKey: string;
  triggeredByUserId?: string | null;
  sourceLabel?: string | null;
}): Promise<{ id: string; created: boolean }> {
  const { prisma, organizationId, idempotencyKey } = params;
  try {
    const run = await prisma.workflowRun.create({
      data: {
        organizationId,
        trigger: params.trigger,
        idempotencyKey,
        agentKeysJson: [...AGENT_KEYS],
        triggeredByUserId: params.triggeredByUserId ?? null,
        sourceLabel: params.sourceLabel ?? null,
      },
      select: { id: true },
    });
    return { id: run.id, created: true };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await prisma.workflowRun.findUniqueOrThrow({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
      select: { id: true },
    });
    return { id: existing.id, created: false };
  }
}

/**
 * Claims the organization's single running slot for something a person asked
 * for now. Throws `WorkflowActiveError` rather than queueing behind another run.
 */
export async function beginWorkflowNow(params: {
  prisma: PrismaClient;
  organizationId: string;
  trigger: "MANUAL" | "RETRY";
  idempotencyKey: string;
  agentKeys?: readonly AgentKey[];
  triggeredByUserId: string | null;
}): Promise<{ id: string }> {
  const now = new Date();
  await recoverStaleWorkflows({
    prisma: params.prisma,
    organizationId: params.organizationId,
  });
  try {
    return await params.prisma.workflowRun.create({
      data: {
        organizationId: params.organizationId,
        trigger: params.trigger,
        idempotencyKey: params.idempotencyKey,
        activeSlot: ACTIVE,
        status: "RUNNING",
        startedAt: now,
        heartbeatAt: now,
        agentKeysJson: [...(params.agentKeys ?? AGENT_KEYS)],
        triggeredByUserId: params.triggeredByUserId,
      },
      select: { id: true },
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new WorkflowActiveError();
    throw error;
  }
}

/** Reruns a failed agent and everything that was skipped because of it. */
export async function beginAgentRetry(params: {
  prisma: PrismaClient;
  organizationId: string;
  agentKey: AgentKey;
  agentRunId: string;
  workflowRunId: string;
  triggeredByUserId: string | null;
}): Promise<{ id: string }> {
  const { prisma, organizationId, workflowRunId } = params;
  // An interrupted run also skips steps that do not depend on the failed one.
  const skipped = await prisma.agentRun.findMany({
    where: { organizationId, workflowRunId, status: "SKIPPED" },
    select: { agentKey: true },
  });
  const keys = new Set<string>([
    ...agentWithDependants(params.agentKey),
    ...skipped.map((s) => s.agentKey),
  ]);
  return beginWorkflowNow({
    prisma,
    organizationId,
    trigger: "RETRY",
    // One retry per failure: pressing twice cannot start it twice.
    idempotencyKey: `retry:${params.agentRunId}`,
    agentKeys: AGENT_KEYS.filter((k) => keys.has(k)),
    triggeredByUserId: params.triggeredByUserId,
  });
}

/**
 * Closes runs whose process died: without this, one crash would block the
 * organization's slot forever.
 */
export async function recoverStaleWorkflows(params: {
  prisma: PrismaClient;
  organizationId?: string;
  now?: Date;
}): Promise<number> {
  const { prisma, organizationId, now = new Date() } = params;
  const stale = await prisma.workflowRun.findMany({
    where: {
      ...(organizationId ? { organizationId } : {}),
      status: "RUNNING",
      heartbeatAt: { lt: new Date(now.getTime() - STALE_AFTER_MS) },
    },
    select: { id: true, organizationId: true },
  });
  for (const run of stale) {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.workflowRun.updateMany({
        where: { id: run.id, status: "RUNNING" },
        data: { status: "FAILED", activeSlot: null, completedAt: now },
      });
      if (claimed.count === 0) return;
      const scope = { organizationId: run.organizationId, workflowRunId: run.id };
      await tx.agentRun.updateMany({
        where: { ...scope, status: "RUNNING" },
        data: {
          status: "FAILED",
          completedAt: now,
          errorMessage: "The server restarted while this was running. Retry to finish it.",
        },
      });
      await tx.agentRun.updateMany({
        where: { ...scope, status: "QUEUED" },
        data: { status: "SKIPPED", skipReason: "The run was interrupted before this step." },
      });
    });
  }
  return stale.length;
}

/** Takes the newest waiting event; older ones are covered by the same pass. */
async function claimNextQueued(
  prisma: PrismaClient,
  organizationId: string,
): Promise<string | null> {
  const queued = await prisma.workflowRun.findMany({
    where: { organizationId, status: "QUEUED" },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const newest = queued[0];
  if (!newest) return null;
  const now = new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      const claimed = await tx.workflowRun.updateMany({
        where: { id: newest.id, status: "QUEUED" },
        data: { status: "RUNNING", activeSlot: ACTIVE, startedAt: now, heartbeatAt: now },
      });
      if (claimed.count === 0) return null;
      await tx.workflowRun.updateMany({
        where: { id: { in: queued.slice(1).map((q) => q.id) }, status: "QUEUED" },
        data: { status: "SUPERSEDED", completedAt: now },
      });
      return newest.id;
    });
  } catch (error) {
    // Another process holds the slot. It checks the queue again when it finishes.
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}

/** Runs everything waiting for this organization, one after another. */
export async function drainWorkflows(
  params: { prisma: PrismaClient; organizationId: string } & OrchestratorOptions,
): Promise<string[]> {
  const { prisma, organizationId } = params;
  await recoverStaleWorkflows({ prisma, organizationId });
  const completed: string[] = [];
  for (;;) {
    const id = await claimNextQueued(prisma, organizationId);
    if (!id) return completed;
    await executeWorkflow({ ...params, workflowRunId: id });
    completed.push(id);
  }
}

/** Runs a workflow already begun, then anything that arrived meanwhile. */
export async function executeAndDrain(
  params: {
    prisma: PrismaClient;
    organizationId: string;
    workflowRunId: string;
  } & OrchestratorOptions,
): Promise<void> {
  await executeWorkflow(params);
  await drainWorkflows(params);
}

/** Restarts work left behind by a stopped server. Safe to call at every start-up. */
export async function resumeInterruptedWorkflows(
  params: { prisma: PrismaClient } & OrchestratorOptions,
): Promise<void> {
  await recoverStaleWorkflows({ prisma: params.prisma });
  const waiting = await params.prisma.workflowRun.findMany({
    where: { status: "QUEUED" },
    distinct: ["organizationId"],
    select: { organizationId: true },
  });
  for (const { organizationId } of waiting) {
    await drainWorkflows({ ...params, organizationId });
  }
}

/** Queues today's run for every organization whose daily refresh is due. */
export async function enqueueDueSchedules(params: {
  prisma: PrismaClient;
  now?: Date;
}): Promise<string[]> {
  const { prisma, now = new Date() } = params;
  const settings = await prisma.agentSetting.findMany({
    where: { agentKey: "DATA_INTELLIGENCE", scheduleJson: { not: Prisma.DbNull } },
    select: {
      organizationId: true,
      scheduleJson: true,
      organization: { select: { timezone: true } },
    },
  });
  const due: string[] = [];
  for (const s of settings) {
    const date = dueScheduleDate({
      now,
      timezone: s.organization.timezone,
      dailyHour: readDailyHour(s.scheduleJson),
    });
    if (!date) continue;
    const run = await enqueueWorkflow({
      prisma,
      organizationId: s.organizationId,
      trigger: "SCHEDULE",
      idempotencyKey: `schedule:${date}`,
    });
    if (run.created) due.push(s.organizationId);
  }
  return due;
}

export function readDailyHour(scheduleJson: unknown): number | null {
  const hour = (scheduleJson as { dailyHour?: unknown } | null)?.dailyHour;
  return typeof hour === "number" && Number.isInteger(hour) && hour >= 0 && hour <= 23
    ? hour
    : null;
}

async function executeWorkflow(
  params: {
    prisma: PrismaClient;
    organizationId: string;
    workflowRunId: string;
  } & OrchestratorOptions,
): Promise<void> {
  const { prisma, organizationId, workflowRunId, log = () => undefined } = params;
  const runners: AgentRunners = { ...AGENT_RUNNERS, ...params.runners };
  const retryDelays = params.retryDelaysMs ?? RETRY_DELAYS_MS;
  // Every write is conditional on still owning the run, in case another process
  // decided this one had died and closed it.
  const owned = { id: workflowRunId, organizationId, status: "RUNNING" as const };

  const heartbeat = setInterval(() => {
    prisma.workflowRun
      .updateMany({ where: owned, data: { heartbeatAt: new Date() } })
      .catch((error: unknown) => {
        log(`Heartbeat failed for workflow ${workflowRunId}: ${String(error)}`);
      });
  }, HEARTBEAT_MS);
  heartbeat.unref();

  try {
    const workflow = await prisma.workflowRun.findFirstOrThrow({ where: owned });
    const requested = new Set(workflow.agentKeysJson as string[]);
    const keys = AGENT_KEYS.filter((k) => requested.has(k));
    const settings = await prisma.agentSetting.findMany({
      where: { organizationId, isEnabled: false },
      select: { agentKey: true },
    });
    const switchedOff = new Set(settings.map((s) => s.agentKey));
    const steps = new Map<AgentKey, AgentStepState>();

    await prisma.agentRun.createMany({
      data: keys.map((agentKey, position) => ({
        organizationId,
        workflowRunId,
        agentKey,
        position,
      })),
      skipDuplicates: true,
    });
    const updateStep = (agentKey: AgentKey, data: Prisma.AgentRunUpdateInput) =>
      prisma.agentRun.update({
        where: {
          organizationId_workflowRunId_agentKey: { organizationId, workflowRunId, agentKey },
        },
        data,
      });

    const context = {
      prisma,
      organizationId,
      triggeredByUserId: workflow.triggeredByUserId,
      triggerType: TRIGGER_TYPES[workflow.trigger as WorkflowTrigger],
      asOfDate: new Date(),
    };

    for (const key of keys) {
      if (getAgent(key).canDisable && switchedOff.has(key)) {
        steps.set(key, { status: "SKIPPED", disabled: true });
        await updateStep(key, { status: "SKIPPED", skipReason: "Switched off in settings." });
        continue;
      }
      const blockedBy = findBlockingDependency(key, steps);
      if (blockedBy) {
        steps.set(key, { status: "SKIPPED", disabled: false });
        await updateStep(key, {
          status: "SKIPPED",
          skipReason: `${getAgent(blockedBy).name} did not finish, so this would have used old figures.`,
        });
        continue;
      }

      const startedAt = new Date();
      let result: AgentResult | null = null;
      let failure: unknown = null;
      for (let attempt = 1; attempt <= retryDelays.length + 1; attempt++) {
        const stillOwned = await prisma.workflowRun.updateMany({
          where: owned,
          data: { heartbeatAt: new Date() },
        });
        if (stillOwned.count === 0) return;
        await updateStep(key, { status: "RUNNING", attempt, startedAt });
        try {
          result = await runners[key](context);
          break;
        } catch (error) {
          failure = error;
          log(
            `${key} attempt ${String(attempt)} failed for workflow ${workflowRunId}: ${
              error instanceof Error ? (error.stack ?? error.message) : String(error)
            }`,
          );
          const delay = retryDelays[attempt - 1];
          if (delay !== undefined) await new Promise((r) => setTimeout(r, delay));
        }
      }

      const completedAt = new Date();
      const timing = { completedAt, durationMs: completedAt.getTime() - startedAt.getTime() };
      if (result) {
        steps.set(key, { status: "COMPLETED", disabled: false });
        await updateStep(key, {
          status: "COMPLETED",
          ...timing,
          recordsProcessed: result.recordsProcessed,
          recommendationsCount: result.recommendationsCount,
          findingsJson: result.findings as unknown as Prisma.InputJsonValue,
        });
      } else {
        steps.set(key, { status: "FAILED", disabled: false });
        await updateStep(key, {
          status: "FAILED",
          ...timing,
          errorMessage: publicErrorMessage(failure),
        });
      }
    }

    const status = summarizeWorkflowStatus([...steps.values()]);
    await prisma.$transaction(async (tx) => {
      const closed = await tx.workflowRun.updateMany({
        where: owned,
        data: { status, activeSlot: null, completedAt: new Date() },
      });
      if (closed.count === 0) return;
      await tx.auditLog.create({
        data: {
          organizationId,
          actorUserId: workflow.triggeredByUserId,
          action: "AGENT_WORKFLOW_FINISHED",
          entityType: "WorkflowRun",
          entityId: workflowRunId,
          metadataJson: {
            trigger: workflow.trigger,
            status,
            agents: Object.fromEntries([...steps].map(([k, s]) => [k, s.status])),
          },
        },
      });
    });
  } catch (error) {
    // The orchestrator itself broke, not an agent. Free the slot so the next
    // upload is not blocked by it.
    log(`Workflow ${workflowRunId} stopped: ${String(error)}`);
    await prisma.workflowRun.updateMany({
      where: owned,
      data: { status: "FAILED", activeSlot: null, completedAt: new Date() },
    });
  } finally {
    clearInterval(heartbeat);
  }
}
