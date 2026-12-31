import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  AGENT_CATALOG,
  getAgent,
  type AgentFinding,
  type AgentKey,
  type AgentOverview,
  type AgentRunItem,
  type PaginatedResult,
  type RecommendationType,
  type WorkflowRunItem,
  type WorkflowTrigger,
} from "@aii/shared";
import type { Prisma } from "@aii/database";
import {
  beginAgentRetry,
  beginWorkflowNow,
  drainWorkflows,
  enqueueDueSchedules,
  executeAndDrain,
  readDailyHour,
  recoverStaleWorkflows,
  resumeInterruptedWorkflows,
  WorkflowActiveError,
} from "@aii/database/agents";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { timingSafeEqualStrings } from "../auth/crypto.util.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AgentRunsQueryDto, UpdateAgentSettingsDto } from "./agents.dto.js";

const RUN_INCLUDE = {
  triggeredByUser: { select: { fullName: true } },
  agentRuns: { orderBy: { position: "asc" } },
} satisfies Prisma.WorkflowRunInclude;

type WorkflowRow = Prisma.WorkflowRunGetPayload<{ include: typeof RUN_INCLUDE }>;
type AgentRow = WorkflowRow["agentRuns"][number];

/** Which agent's proposals each recommendation type belongs to. */
const TYPE_OWNER: Partial<Record<RecommendationType, AgentKey>> = {
  STOCKOUT_RISK: "STOCKOUT_PREVENTION",
  WAREHOUSE_NEED: "STOCKOUT_PREVENTION",
  INTER_WAREHOUSE_TRANSFER: "WAREHOUSE_OPTIMIZATION",
  EXCESS_INVENTORY: "EXCESS_STOCK",
  PURCHASE_ORDER: "PROCUREMENT",
  SUPPLIER_RISK: "DECISIONS",
  DATA_QUALITY_ISSUE: "DECISIONS",
};

const MIN_CRON_SECRET_LENGTH = 24;

function cronSecret(): string | null {
  const secret = process.env.AGENT_CRON_SECRET?.trim() ?? "";
  return secret.length >= MIN_CRON_SECRET_LENGTH ? secret : null;
}

function serializeAgentRun(row: AgentRow): AgentRunItem {
  const agentKey = row.agentKey as AgentKey;
  return {
    id: row.id,
    workflowRunId: row.workflowRunId,
    agentKey,
    agentName: getAgent(agentKey).name,
    status: row.status,
    attempt: row.attempt,
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    durationMs: row.durationMs,
    recordsProcessed: row.recordsProcessed,
    recommendationsCount: row.recommendationsCount,
    findings: (row.findingsJson as AgentFinding[] | null) ?? [],
    errorMessage: row.errorMessage,
    skipReason: row.skipReason,
  };
}

function serializeWorkflow(row: WorkflowRow): WorkflowRunItem {
  return {
    id: row.id,
    trigger: row.trigger as WorkflowTrigger,
    sourceLabel: row.sourceLabel,
    status: row.status,
    triggeredByName: row.triggeredByUser?.fullName ?? null,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    durationMs:
      row.startedAt && row.completedAt
        ? row.completedAt.getTime() - row.startedAt.getTime()
        : null,
    agents: row.agentRuns.map(serializeAgentRun),
  };
}

@Injectable()
export class AgentsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AgentsService.name);
  private readonly log = (message: string) => {
    this.logger.error(message);
  };

  constructor(@Inject(PrismaService) private readonly prismaService: PrismaService) {}

  /** Picks up uploads still waiting when the server last stopped. */
  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === "test") return;
    this.inBackground(
      resumeInterruptedWorkflows({ prisma: this.prismaService.getClient(), log: this.log }),
    );
  }

  private inBackground(work: Promise<unknown>): void {
    work.catch((error: unknown) => {
      this.logger.error(
        `Agent run stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
      );
    });
  }

  async overview(authContext: AuthenticatedContext): Promise<AgentOverview> {
    const prisma = this.prismaService.getClient();
    const { organizationId } = authContext;
    await recoverStaleWorkflows({ prisma, organizationId });

    const [active, queuedCount, settings, org, pending, runs] = await Promise.all([
      prisma.workflowRun.findFirst({
        where: { organizationId, status: "RUNNING" },
        include: RUN_INCLUDE,
      }),
      prisma.workflowRun.count({ where: { organizationId, status: "QUEUED" } }),
      prisma.agentSetting.findMany({ where: { organizationId } }),
      prisma.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { timezone: true },
      }),
      prisma.recommendation.groupBy({
        by: ["type"],
        where: {
          organizationId,
          isLatest: true,
          lifecycleStatus: { in: ["NEW", "UNDER_REVIEW", "EDITED"] },
        },
        _count: { _all: true },
      }),
      Promise.all(
        AGENT_CATALOG.map(async ({ key }) => {
          const where = { organizationId, agentKey: key };
          const [last, success] = await Promise.all([
            prisma.agentRun.findFirst({ where, orderBy: { createdAt: "desc" } }),
            prisma.agentRun.findFirst({
              where: { ...where, status: "COMPLETED" },
              orderBy: { createdAt: "desc" },
              select: { completedAt: true },
            }),
          ]);
          return { last, success };
        }),
      ),
    ]);

    return {
      activeWorkflow: active ? serializeWorkflow(active) : null,
      queuedCount,
      agents: AGENT_CATALOG.map((agent, i) => {
        const { last, success } = runs[i]!;
        const setting = settings.find((s) => s.agentKey === agent.key);
        return {
          key: agent.key,
          name: agent.name,
          purpose: agent.purpose,
          href: agent.href,
          recordLabel: agent.recordLabel,
          dependsOn: [...agent.dependsOn],
          canDisable: agent.canDisable,
          isEnabled: !agent.canDisable || (setting?.isEnabled ?? true),
          lastRun: last ? serializeAgentRun(last) : null,
          lastSuccessAt: success?.completedAt?.toISOString() ?? null,
          pendingApprovals: pending
            .filter((p) => TYPE_OWNER[p.type] === agent.key)
            .reduce((sum, p) => sum + p._count._all, 0),
          canRetry: last?.status === "FAILED" && active === null,
        };
      }),
      schedule: {
        available: cronSecret() !== null,
        dailyHour: readDailyHour(
          settings.find((s) => s.agentKey === "DATA_INTELLIGENCE")?.scheduleJson,
        ),
        timezone: org.timezone,
      },
    };
  }

  async listRuns(
    authContext: AuthenticatedContext,
    query: AgentRunsQueryDto,
  ): Promise<PaginatedResult<WorkflowRunItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;
    const where = { organizationId: authContext.organizationId };
    const [total, rows] = await Promise.all([
      prisma.workflowRun.count({ where }),
      prisma.workflowRun.findMany({
        where,
        include: RUN_INCLUDE,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return {
      items: rows.map(serializeWorkflow),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getRun(authContext: AuthenticatedContext, id: string): Promise<WorkflowRunItem> {
    const row = await this.prismaService.getClient().workflowRun.findFirst({
      where: { id, organizationId: authContext.organizationId },
      include: RUN_INCLUDE,
    });
    if (!row) throw new NotFoundException("Agent run not found in this organization.");
    return serializeWorkflow(row);
  }

  async startWorkflow(
    authContext: AuthenticatedContext,
    meta: RequestMeta,
  ): Promise<WorkflowRunItem> {
    const run = await this.orConflict(
      beginWorkflowNow({
        prisma: this.prismaService.getClient(),
        organizationId: authContext.organizationId,
        trigger: "MANUAL",
        idempotencyKey: `manual:${randomUUID()}`,
        triggeredByUserId: authContext.userId,
      }),
    );
    this.launch(authContext, run.id);
    await this.audit(authContext, meta, "AGENT_WORKFLOW_STARTED", "WorkflowRun", run.id, {});
    return this.getRun(authContext, run.id);
  }

  async retry(
    authContext: AuthenticatedContext,
    agentRunId: string,
    meta: RequestMeta,
  ): Promise<WorkflowRunItem> {
    const prisma = this.prismaService.getClient();
    const { organizationId } = authContext;
    const failed = await prisma.agentRun.findFirst({
      where: { id: agentRunId, organizationId },
    });
    if (!failed) throw new NotFoundException("Agent run not found in this organization.");
    if (failed.status !== "FAILED") {
      throw new BadRequestException("Only a failed agent can be retried.");
    }
    const newer = await prisma.agentRun.count({
      where: {
        organizationId,
        agentKey: failed.agentKey,
        createdAt: { gt: failed.createdAt },
      },
    });
    if (newer > 0) {
      throw new ConflictException("This agent has already run again since that failure.");
    }

    const agentKey = failed.agentKey as AgentKey;
    const run = await this.orConflict(
      beginAgentRetry({
        prisma,
        organizationId,
        agentKey,
        agentRunId,
        workflowRunId: failed.workflowRunId,
        triggeredByUserId: authContext.userId,
      }),
    );
    this.launch(authContext, run.id);
    await this.audit(authContext, meta, "AGENT_RETRIED", "AgentRun", agentRunId, { agentKey });
    return this.getRun(authContext, run.id);
  }

  async updateSettings(
    authContext: AuthenticatedContext,
    key: AgentKey,
    dto: UpdateAgentSettingsDto,
    meta: RequestMeta,
  ): Promise<AgentOverview> {
    const agent = getAgent(key);
    if (dto.isEnabled === undefined && dto.dailyHour === undefined) {
      throw new BadRequestException("Nothing to change.");
    }
    if (dto.isEnabled === false && !agent.canDisable) {
      throw new BadRequestException(
        `${agent.name} cannot be switched off: every other agent uses its results.`,
      );
    }
    if (dto.dailyHour !== undefined && key !== "DATA_INTELLIGENCE") {
      throw new BadRequestException(
        "The daily refresh covers all agents and is set on Data Intelligence.",
      );
    }
    if (typeof dto.dailyHour === "number" && cronSecret() === null) {
      throw new BadRequestException("Scheduled runs are not set up on this server.");
    }

    const { organizationId } = authContext;
    const data = {
      ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
      ...(dto.dailyHour !== undefined
        ? { scheduleJson: { dailyHour: dto.dailyHour } }
        : {}),
    };
    await this.prismaService.getClient().$transaction(async (tx) => {
      await tx.agentSetting.upsert({
        where: { organizationId_agentKey: { organizationId, agentKey: key } },
        create: { organizationId, agentKey: key, ...data },
        update: data,
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorUserId: authContext.userId,
          action: "AGENT_SETTINGS_UPDATED",
          entityType: "AgentSetting",
          entityId: key,
          metadataJson: data,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });
    return this.overview(authContext);
  }

  async runDueSchedules(secret: string | undefined): Promise<{ started: number }> {
    const expected = cronSecret();
    // The same answer whether scheduling is off or the secret is wrong.
    if (!expected || !secret || !timingSafeEqualStrings(secret, expected)) {
      throw new NotFoundException();
    }
    const prisma = this.prismaService.getClient();
    const due = await enqueueDueSchedules({ prisma });
    this.inBackground(
      (async () => {
        for (const organizationId of due) {
          await drainWorkflows({ prisma, organizationId, log: this.log });
        }
      })(),
    );
    return { started: due.length };
  }

  /** Started before anything else that could fail, so a claimed run is never left idle. */
  private launch(authContext: AuthenticatedContext, workflowRunId: string): void {
    this.inBackground(
      executeAndDrain({
        prisma: this.prismaService.getClient(),
        organizationId: authContext.organizationId,
        workflowRunId,
        log: this.log,
      }),
    );
  }

  private async orConflict<T>(work: Promise<T>): Promise<T> {
    try {
      return await work;
    } catch (error) {
      if (error instanceof WorkflowActiveError) throw new ConflictException(error.message);
      throw error;
    }
  }

  private async audit(
    authContext: AuthenticatedContext,
    meta: RequestMeta,
    action: string,
    entityType: string,
    entityId: string,
    metadataJson: Prisma.InputJsonObject,
  ): Promise<void> {
    await this.prismaService.getClient().auditLog.create({
      data: {
        organizationId: authContext.organizationId,
        actorUserId: authContext.userId,
        action,
        entityType,
        entityId,
        metadataJson,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
  }
}
