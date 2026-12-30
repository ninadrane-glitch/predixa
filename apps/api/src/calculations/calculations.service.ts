import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
} from "@nestjs/common";
import { runOrganizationCalculations } from "@aii/database/calculations";
import {
  CALCULATION_ENGINE_VERSION,
  QUEUE_NAMES,
  type CalculationRunSummary,
  type InventoryCalculationResultItem,
  type PaginatedResult,
} from "@aii/shared";
import { type ConnectionOptions, Queue } from "bullmq";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  CalculationResultQueryDto,
  RunCalculationsDto,
} from "./calculations.dto.js";

export interface CalculationJobQueuePayload {
  organizationId: string;
  triggeredByUserId: string;
  asOfDateIso: string;
  skuId?: string;
  warehouseId?: string;
}

function toNumber(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

function serializeRun(row: {
  id: string;
  triggerType: string;
  status: string;
  asOfDate: Date;
  formulaVersion: string;
  totalPositionsEvaluated: number;
  computedCount: number;
  warningCount: number;
  unavailableCount: number;
  startedAt: Date;
  completedAt: Date | null;
}): CalculationRunSummary {
  return {
    id: row.id,
    triggerType: row.triggerType,
    status: row.status,
    asOfDate: row.asOfDate.toISOString(),
    formulaVersion: row.formulaVersion,
    totalPositionsEvaluated: row.totalPositionsEvaluated,
    computedCount: row.computedCount,
    warningCount: row.warningCount,
    unavailableCount: row.unavailableCount,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

function hasRedisConfigured(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.REDIS_URL?.trim() || env.REDIS_HOST?.trim());
}

function buildRedisConnection(env: NodeJS.ProcessEnv): ConnectionOptions {
  if (env.REDIS_URL?.trim()) {
    const parsed = new URL(env.REDIS_URL.trim());
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 6379,
      password: parsed.password || undefined,
      username: parsed.username || undefined,
      maxRetriesPerRequest: null,
    };
  }
  return {
    host: env.REDIS_HOST?.trim() || "localhost",
    port: Number(env.REDIS_PORT ?? 6379),
    maxRetriesPerRequest: null,
  };
}

@Injectable()
export class CalculationsService implements OnModuleDestroy {
  private readonly logger = new Logger(CalculationsService.name);
  private queue: Queue<CalculationJobQueuePayload> | null = null;

  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  private getOrCreateQueue(): Queue<CalculationJobQueuePayload> | null {
    if (!hasRedisConfigured(process.env)) return null;
    if (!this.queue) {
      this.queue = new Queue<CalculationJobQueuePayload>(
        QUEUE_NAMES.CALCULATION_RUN,
        {
          connection: buildRedisConnection(process.env),
          defaultJobOptions: {
            attempts: 2,
            backoff: { type: "exponential", delay: 2000 },
            removeOnComplete: 100,
            removeOnFail: 100,
          },
        },
      );
    }
    return this.queue;
  }

  async runCalculations(
    authContext: AuthenticatedContext,
    dto: RunCalculationsDto,
    _meta: RequestMeta,
  ): Promise<CalculationRunSummary> {
    const prisma = this.prismaService.getClient();

    if (dto.skuId) {
      const sku = await prisma.sKU.findFirst({
        where: { id: dto.skuId, organizationId: authContext.organizationId },
        select: { id: true },
      });
      if (!sku) {
        throw new NotFoundException("SKU not found in this organization.");
      }
    }

    if (dto.warehouseId) {
      const wh = await prisma.warehouse.findFirst({
        where: {
          id: dto.warehouseId,
          organizationId: authContext.organizationId,
        },
        select: { id: true },
      });
      if (!wh) {
        throw new NotFoundException("Warehouse not found in this organization.");
      }
    }

    const asOfDate = dto.asOfDate ? new Date(dto.asOfDate) : new Date();
    const queue = this.getOrCreateQueue();

    if (
      queue &&
      !(dto.processSync && process.env.NODE_ENV !== "production")
    ) {
      try {
        const workers = await queue.getWorkers();
        if (dto.forceAsync || workers.length > 0) {
          const queuedRun = await prisma.calculationRun.create({
            data: {
              organizationId: authContext.organizationId,
              triggeredByUserId: authContext.userId,
              triggerType: "BACKGROUND_QUEUE",
              status: "QUEUED",
              asOfDate,
              formulaVersion: CALCULATION_ENGINE_VERSION,
            },
          });
          await queue.add(
            "run-org-calculations",
            {
              organizationId: authContext.organizationId,
              triggeredByUserId: authContext.userId,
              asOfDateIso: asOfDate.toISOString(),
              skuId: dto.skuId,
              warehouseId: dto.warehouseId,
            },
            { jobId: `calc-${queuedRun.id}` },
          );
          return serializeRun(queuedRun);
        }
      } catch (error) {
        if (process.env.NODE_ENV === "production" || dto.forceAsync) {
          throw error;
        }
        this.logger.warn(
          `Calculation queue fallback to synchronous run (${error instanceof Error ? error.message : String(error)}).`,
        );
      }
    }

    const run = await runOrganizationCalculations({
      prisma,
      organizationId: authContext.organizationId,
      triggeredByUserId: authContext.userId,
      triggerType: "MANUAL",
      asOfDate,
      skuId: dto.skuId,
      warehouseId: dto.warehouseId,
    });
    return serializeRun(run);
  }

  async listRuns(
    authContext: AuthenticatedContext,
    page = 1,
    pageSize = 20,
  ): Promise<PaginatedResult<CalculationRunSummary>> {
    const prisma = this.prismaService.getClient();
    const where = { organizationId: authContext.organizationId };
    const [total, rows] = await Promise.all([
      prisma.calculationRun.count({ where }),
      prisma.calculationRun.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map(serializeRun),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async listResults(
    authContext: AuthenticatedContext,
    query: CalculationResultQueryDto,
  ): Promise<PaginatedResult<InventoryCalculationResultItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.skuId ? { skuId: query.skuId } : {}),
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(search
        ? {
            OR: [
              {
                sku: { skuCode: { contains: search, mode: "insensitive" as const } },
              },
              {
                sku: { name: { contains: search, mode: "insensitive" as const } },
              },
              {
                warehouse: {
                  code: { contains: search, mode: "insensitive" as const },
                },
              },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.inventoryCalculationResult.count({ where }),
      prisma.inventoryCalculationResult.findMany({
        where,
        include: {
          sku: { select: { skuCode: true, name: true } },
          warehouse: { select: { code: true, name: true } },
        },
        orderBy: [{ status: "desc" }, { updatedAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        calculationRunId: r.calculationRunId,
        skuId: r.skuId,
        skuCode: r.sku.skuCode,
        skuName: r.sku.name,
        warehouseId: r.warehouseId,
        warehouseCode: r.warehouse.code,
        warehouseName: r.warehouse.name,
        onHandQty: r.onHandQty,
        reservedQty: r.reservedQty,
        damagedQty: r.damagedQty,
        blockedQty: r.blockedQty,
        availableQty: r.availableQty,
        inTransitQty: r.inTransitQty,
        eligibleInboundQty: r.eligibleInboundQty,
        unconfirmedPoQty: r.unconfirmedPoQty,
        historicalDailyDemand: toNumber(r.historicalDailyDemand),
        forecastDailyDemand: toNumber(r.forecastDailyDemand),
        safetyStockQty: toNumber(r.safetyStockQty),
        safetyStockMethod: r.safetyStockMethod,
        stockCoverDays: toNumber(r.stockCoverDays),
        leadTimeDemandQty: toNumber(r.leadTimeDemandQty),
        reorderPointQty: toNumber(r.reorderPointQty),
        targetStockQty: toNumber(r.targetStockQty),
        netPurchaseRequirementQty: toNumber(r.netPurchaseRequirementQty),
        recommendedOrderQty: r.recommendedOrderQty,
        stockoutDate: r.stockoutDate ? r.stockoutDate.toISOString().slice(0, 10) : null,
        daysUntilStockout: r.daysUntilStockout,
        hasPartialStockout: r.hasPartialStockout,
        excessUnits: toNumber(r.excessUnits),
        excessValueAmount: toNumber(r.excessValueAmount),
        unitCost: toNumber(r.unitCost),
        costBasis: r.costBasis,
        currencyCode: r.currencyCode,
        effectiveLeadTimeDays: r.effectiveLeadTimeDays,
        status: r.status,
        calculatedAt: r.calculatedAt.toISOString(),
        traceJson: (r.traceJson ?? {}) as Record<string, unknown>,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.queue) {
      await this.queue.close();
      this.queue = null;
    }
  }
}
