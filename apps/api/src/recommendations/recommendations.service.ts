import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { runCentralRecommendationEngine } from "@aii/database/recommendations";
import { syncExecutionOutcomes } from "@aii/database/outcomes";
import {
  CALCULATION_ENGINE_VERSION,
  type CentralRecommendationItem,
  type PaginatedResult,
  type RecommendationActionStatus,
  type RecommendationLifecycleStatus,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  AssignCentralRecDto,
  CommentCentralRecDto,
  EditCentralRecDto,
  LifecycleTransitionDto,
  RecommendationListQueryDto,
  RejectCentralRecDto,
  RunRecommendationsDto,
} from "./recommendations.dto.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

@Injectable()
export class RecommendationsService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async runEngine(
    authContext: AuthenticatedContext,
    dto: RunRecommendationsDto,
  ) {
    const prisma = this.prismaService.getClient();
    const asOfDate = dto.asOfDate ? new Date(dto.asOfDate) : new Date();
    const res = await runCentralRecommendationEngine({
      prisma,
      organizationId: authContext.organizationId,
      triggeredByUserId: authContext.userId,
      asOfDate,
    });
    await syncExecutionOutcomes({
      prisma,
      organizationId: authContext.organizationId,
      asOfDate,
    });
    return res;
  }

  private readonly recInclude = {
    sku: {
      select: {
        skuCode: true,
        name: true,
        product: { select: { name: true } },
      },
    },
    warehouse: { select: { code: true, name: true } },
    sourceWarehouse: { select: { code: true } },
    supplier: { select: { name: true } },
    assignedToUser: { select: { fullName: true } },
    evidences: { orderBy: { version: "desc" as const } },
    actions: {
      orderBy: { actedAt: "desc" as const },
      include: { actorUser: { select: { fullName: true } } },
    },
  };

  private serialize(row: {
    id: string;
    organizationId: string;
    type: CentralRecommendationItem["type"];
    issueKey: string | null;
    version: number;
    priorityScore: { toNumber(): number } | number;
    priorityBand: CentralRecommendationItem["priorityBand"];
    priorityReason: string | null;
    confidenceStatus: CentralRecommendationItem["confidenceStatus"];
    lifecycleStatus: RecommendationLifecycleStatus;
    workflowStatus: string;
    skuId: string | null;
    warehouseId: string | null;
    sourceWarehouseId: string | null;
    supplierId: string | null;
    assignedToUserId: string | null;
    recommendedQty: number | null;
    editedQty: number | null;
    financialImpactAmount: { toNumber(): number } | number | null;
    currencyCode: string;
    summary: string;
    currentCondition: string | null;
    recommendedAction: string | null;
    ruleVersion: string | null;
    dataFreshnessJson: unknown;
    warningsJson: unknown;
    calculatedAt: Date;
    createdAt: Date;
    sku: { skuCode: string; name: string; product: { name: string } | null } | null;
    warehouse: { code: string; name: string } | null;
    sourceWarehouse: { code: string } | null;
    supplier: { name: string } | null;
    assignedToUser: { fullName: string } | null;
    evidences: Array<{
      id: string;
      version: number;
      inputsJson: unknown;
      formulaOrRule: string;
      assumptionsJson: unknown;
      sourceRecordsJson: unknown;
      calculatedAt: Date;
    }>;
    actions: Array<{
      id: string;
      status: RecommendationActionStatus;
      note: string | null;
      actedAt: Date;
      actorUser: { fullName: string } | null;
    }>;
  }): CentralRecommendationItem {
    const latestEv = row.evidences[0];
    const effectiveQty = row.editedQty ?? row.recommendedQty ?? null;

    return {
      id: row.id,
      organizationId: row.organizationId,
      type: row.type,
      issueKey: row.issueKey,
      version: row.version,
      priorityScore: Number(toNum(row.priorityScore) ?? 0),
      priorityBand: row.priorityBand,
      priorityReason:
        row.priorityReason ??
        `Deterministic score ${String(toNum(row.priorityScore) ?? 0)} [${row.priorityBand}].`,
      confidenceStatus: row.confidenceStatus,
      lifecycleStatus: row.lifecycleStatus,
      workflowStatus: row.workflowStatus,
      skuId: row.skuId,
      skuCode: row.sku?.skuCode ?? null,
      skuName: row.sku?.name ?? null,
      productName: row.sku?.product?.name ?? null,
      warehouseId: row.warehouseId,
      warehouseCode: row.warehouse?.code ?? null,
      warehouseName: row.warehouse?.name ?? null,
      sourceWarehouseId: row.sourceWarehouseId,
      sourceWarehouseCode: row.sourceWarehouse?.code ?? null,
      supplierId: row.supplierId,
      supplierName: row.supplier?.name ?? null,
      assignedToUserId: row.assignedToUserId,
      assignedToName: row.assignedToUser?.fullName ?? null,
      currentCondition: row.currentCondition ?? row.summary,
      recommendedAction: row.recommendedAction ?? row.summary,
      recommendedQty: row.recommendedQty,
      editedQty: row.editedQty,
      effectiveQty,
      financialImpactAmount: toNum(row.financialImpactAmount),
      currencyCode: row.currencyCode,
      summary: row.summary,
      ruleVersion: row.ruleVersion ?? CALCULATION_ENGINE_VERSION,
      dataFreshness:
        (row.dataFreshnessJson as CentralRecommendationItem["dataFreshness"]) ?? {
          evaluatedAt: row.calculatedAt.toISOString(),
        },
      warnings: Array.isArray(row.warningsJson)
        ? (row.warningsJson as Array<{ code: string; message: string }>)
        : [],
      latestEvidence: latestEv
        ? {
            inputs: (latestEv.inputsJson ?? {}) as Record<string, unknown>,
            formulaOrRule: latestEv.formulaOrRule,
            assumptions: Array.isArray(latestEv.assumptionsJson)
              ? (latestEv.assumptionsJson as string[])
              : [],
            sourceRecords: (latestEv.sourceRecordsJson ?? {}) as Record<
              string,
              string[]
            >,
            calculatedAt: latestEv.calculatedAt.toISOString(),
          }
        : {
            inputs: {},
            formulaOrRule: "",
            assumptions: [],
            sourceRecords: {},
            calculatedAt: row.calculatedAt.toISOString(),
          },
      evidenceHistory: row.evidences.map((ev) => ({
        id: ev.id,
        version: ev.version,
        formulaOrRule: ev.formulaOrRule,
        inputsJson: (ev.inputsJson ?? {}) as Record<string, unknown>,
        assumptionsJson: Array.isArray(ev.assumptionsJson)
          ? (ev.assumptionsJson as string[])
          : [],
        sourceRecordsJson: (ev.sourceRecordsJson ?? {}) as Record<
          string,
          string[]
        >,
        calculatedAt: ev.calculatedAt.toISOString(),
      })),
      actions: row.actions.map((a) => ({
        id: a.id,
        status: a.status,
        actorName: a.actorUser?.fullName ?? null,
        note: a.note,
        actedAt: a.actedAt.toISOString(),
      })),
      calculatedAt: row.calculatedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(
    authContext: AuthenticatedContext,
    query: RecommendationListQueryDto,
  ): Promise<PaginatedResult<CentralRecommendationItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      isLatest: true,
      ...(query.type ? { type: query.type } : {}),
      ...(query.priorityBand ? { priorityBand: query.priorityBand } : {}),
      ...(query.lifecycleStatus ? { lifecycleStatus: query.lifecycleStatus } : {}),
      ...(query.skuId ? { skuId: query.skuId } : {}),
      ...(query.warehouseId
        ? {
            OR: [
              { warehouseId: query.warehouseId },
              { sourceWarehouseId: query.warehouseId },
            ],
          }
        : {}),
      ...(search
        ? {
            OR: [
              { summary: { contains: search, mode: "insensitive" as const } },
              { sku: { skuCode: { contains: search, mode: "insensitive" as const } } },
              { sku: { name: { contains: search, mode: "insensitive" as const } } },
              { warehouse: { code: { contains: search, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.recommendation.count({ where }),
      prisma.recommendation.findMany({
        where,
        include: this.recInclude,
        orderBy: [{ priorityScore: "desc" }, { calculatedAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => this.serialize(r)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getOne(
    authContext: AuthenticatedContext,
    id: string,
  ): Promise<CentralRecommendationItem> {
    const prisma = this.prismaService.getClient();
    const row = await prisma.recommendation.findFirst({
      where: { id, organizationId: authContext.organizationId },
      include: this.recInclude,
    });
    if (!row) {
      throw new NotFoundException(
        "Recommendation not found in this organization.",
      );
    }
    return this.serialize(row);
  }

  private async transitionLifecycle(
    authContext: AuthenticatedContext,
    id: string,
    targetLifecycle: RecommendationLifecycleStatus,
    actionStatus: RecommendationActionStatus,
    note: string,
    meta: RequestMeta,
    allowedFrom?: RecommendationLifecycleStatus[],
    workflowSync?: string,
  ) {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: { id, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException(
        "Recommendation not found in this organization.",
      );
    }
    if (allowedFrom && !allowedFrom.includes(existing.lifecycleStatus)) {
      throw new BadRequestException(
        `Cannot transition recommendation from ${existing.lifecycleStatus} to ${targetLifecycle}.`,
      );
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.recommendation.update({
        where: { id: existing.id },
        data: {
          lifecycleStatus: targetLifecycle,
          ...(workflowSync ? { workflowStatus: workflowSync } : {}),
          ...(targetLifecycle === "UNDER_REVIEW"
            ? { reviewedByUserId: authContext.userId, reviewedAt: now }
            : {}),
          ...(targetLifecycle === "APPROVED"
            ? {
                approvedByUserId: authContext.userId,
                approvedAt: now,
                approvedQty: existing.editedQty ?? existing.recommendedQty,
              }
            : {}),
          ...(targetLifecycle === "REJECTED"
            ? {
                rejectedByUserId: authContext.userId,
                rejectedAt: now,
                rejectionReason: note,
              }
            : {}),
          ...(targetLifecycle === "COMPLETED"
            ? {
                completedByUserId: authContext.userId,
                completedAt: now,
                completionNote: note,
              }
            : {}),
          ...(targetLifecycle === "EXPIRED" ? { expiresAt: now } : {}),
        },
      });
      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: existing.id,
          actorUserId: authContext.userId,
          status: actionStatus,
          note,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: `RECOMMENDATION_${targetLifecycle}`,
          entityType: "Recommendation",
          entityId: existing.id,
          metadataJson: { from: existing.lifecycleStatus, to: targetLifecycle },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    await syncExecutionOutcomes({
      prisma,
      organizationId: authContext.organizationId,
      recommendationIds: [existing.id],
    });

    return this.getOne(authContext, existing.id);
  }

  review(
    authContext: AuthenticatedContext,
    id: string,
    dto: LifecycleTransitionDto,
    meta: RequestMeta,
  ) {
    return this.transitionLifecycle(
      authContext,
      id,
      "UNDER_REVIEW",
      "REVIEWED",
      dto.note?.trim() || "Marked under review",
      meta,
      ["NEW", "UNDER_REVIEW", "EDITED"],
      "IN_REVIEW",
    );
  }

  async edit(
    authContext: AuthenticatedContext,
    id: string,
    dto: EditCentralRecDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: { id, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException(
        "Recommendation not found in this organization.",
      );
    }
    if (["REJECTED", "COMPLETED", "EXPIRED"].includes(existing.lifecycleStatus)) {
      throw new BadRequestException(
        `Cannot edit recommendation in status ${existing.lifecycleStatus}.`,
      );
    }

    const metaObj = (existing.metadataJson ?? {}) as Record<string, unknown>;
    if (existing.type === "INTER_WAREHOUSE_TRANSFER") {
      const maxSafe = Number(
        metaObj.maxSafeTransferQty ?? existing.recommendedQty ?? 0,
      );
      if (dto.editedQty > maxSafe) {
        throw new BadRequestException(
          `Edited transfer quantity (${String(dto.editedQty)}) exceeds source transferable surplus (${String(maxSafe)}).`,
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.recommendation.update({
        where: { id: existing.id },
        data: {
          originalRecommendedQty:
            existing.originalRecommendedQty ?? existing.recommendedQty,
          editedQty: dto.editedQty,
          editedByUserId: authContext.userId,
          editedAt: new Date(),
          lifecycleStatus: "EDITED",
          workflowStatus: "IN_REVIEW",
        },
      });
      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: existing.id,
          actorUserId: authContext.userId,
          status: "EDITED",
          note:
            dto.note?.trim() ||
            `Edited quantity from ${String(existing.recommendedQty ?? 0)} to ${String(dto.editedQty)}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "RECOMMENDATION_EDITED",
          entityType: "Recommendation",
          entityId: existing.id,
          metadataJson: { editedQty: dto.editedQty },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    await syncExecutionOutcomes({
      prisma,
      organizationId: authContext.organizationId,
      recommendationIds: [existing.id],
    });

    return this.getOne(authContext, existing.id);
  }

  approve(
    authContext: AuthenticatedContext,
    id: string,
    dto: LifecycleTransitionDto,
    meta: RequestMeta,
  ) {
    return this.transitionLifecycle(
      authContext,
      id,
      "APPROVED",
      "ACCEPTED",
      dto.note?.trim() || "Approved",
      meta,
      ["NEW", "UNDER_REVIEW", "EDITED"],
      "APPROVED",
    );
  }

  reject(
    authContext: AuthenticatedContext,
    id: string,
    dto: RejectCentralRecDto,
    meta: RequestMeta,
  ) {
    return this.transitionLifecycle(
      authContext,
      id,
      "REJECTED",
      "DISMISSED",
      dto.note.trim(),
      meta,
      ["NEW", "UNDER_REVIEW", "EDITED", "APPROVED"],
      "REJECTED",
    );
  }

  startProgress(
    authContext: AuthenticatedContext,
    id: string,
    dto: LifecycleTransitionDto,
    meta: RequestMeta,
  ) {
    return this.transitionLifecycle(
      authContext,
      id,
      "IN_PROGRESS",
      "IN_PROGRESS",
      dto.note?.trim() || "Execution in progress",
      meta,
      ["APPROVED", "EDITED", "UNDER_REVIEW"],
    );
  }

  complete(
    authContext: AuthenticatedContext,
    id: string,
    dto: LifecycleTransitionDto,
    meta: RequestMeta,
  ) {
    return this.transitionLifecycle(
      authContext,
      id,
      "COMPLETED",
      "COMPLETED",
      dto.note?.trim() || "Marked completed",
      meta,
      ["APPROVED", "IN_PROGRESS", "EDITED", "UNDER_REVIEW", "NEW"],
    );
  }

  expire(
    authContext: AuthenticatedContext,
    id: string,
    dto: LifecycleTransitionDto,
    meta: RequestMeta,
  ) {
    return this.transitionLifecycle(
      authContext,
      id,
      "EXPIRED",
      "EXPIRED",
      dto.note?.trim() || "Marked expired",
      meta,
    );
  }

  async assign(
    authContext: AuthenticatedContext,
    id: string,
    dto: AssignCentralRecDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const [existing, member] = await Promise.all([
      prisma.recommendation.findFirst({
        where: { id, organizationId: authContext.organizationId },
      }),
      prisma.organizationMember.findFirst({
        where: {
          organizationId: authContext.organizationId,
          userId: dto.assigneeUserId,
          isActive: true,
        },
        include: { user: { select: { fullName: true } } },
      }),
    ]);

    if (!existing) {
      throw new NotFoundException(
        "Recommendation not found in this organization.",
      );
    }
    if (!member) {
      throw new NotFoundException(
        "Assignee is not an active member of this organization.",
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.recommendation.update({
        where: { id: existing.id },
        data: { assignedToUserId: member.userId },
      });
      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: existing.id,
          actorUserId: authContext.userId,
          status: "ASSIGNED",
          note: dto.note?.trim() || `Assigned to ${member.user.fullName}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "RECOMMENDATION_ASSIGNED",
          entityType: "Recommendation",
          entityId: existing.id,
          metadataJson: { assignedToUserId: member.userId },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getOne(authContext, existing.id);
  }

  async addComment(
    authContext: AuthenticatedContext,
    id: string,
    dto: CommentCentralRecDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: { id, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException(
        "Recommendation not found in this organization.",
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: existing.id,
          actorUserId: authContext.userId,
          status: "COMMENTED",
          note: dto.comment.trim(),
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "RECOMMENDATION_COMMENTED",
          entityType: "Recommendation",
          entityId: existing.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getOne(authContext, existing.id);
  }
}
