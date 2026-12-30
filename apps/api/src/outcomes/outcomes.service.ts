import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  getExecutionOutcomesSummary,
  syncExecutionOutcomes,
} from "@aii/database/outcomes";
import type {
  ExecutionOutcomeSummaryStats,
  ImpactMeasurementStage,
  PaginatedResult,
  PriorityBand,
  RecommendationLifecycleStatus,
  RecommendationOutcomeItem,
  RecommendationType,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  OutcomesQueryDto,
  SyncOutcomesDto,
  UpdateOutcomeNotesDto,
} from "./outcomes.dto.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

@Injectable()
export class OutcomesService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async sync(authContext: AuthenticatedContext, dto: SyncOutcomesDto) {
    const prisma = this.prismaService.getClient();
    return syncExecutionOutcomes({
      prisma,
      organizationId: authContext.organizationId,
      asOfDate: dto.asOfDate ? new Date(dto.asOfDate) : new Date(),
    });
  }

  async summary(
    authContext: AuthenticatedContext,
  ): Promise<ExecutionOutcomeSummaryStats> {
    const prisma = this.prismaService.getClient();
    return getExecutionOutcomesSummary({
      prisma,
      organizationId: authContext.organizationId,
    });
  }

  private readonly outcomeInclude = {
    recommendation: {
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { id: true, code: true } },
        sourceWarehouse: { select: { code: true } },
        supplier: { select: { name: true } },
        createdByUser: { select: { fullName: true } },
        reviewedByUser: { select: { fullName: true } },
        editedByUser: { select: { fullName: true } },
        approvedByUser: { select: { fullName: true } },
        rejectedByUser: { select: { fullName: true } },
        completedByUser: { select: { fullName: true } },
      },
    },
    purchaseOrder: {
      select: { id: true, poNumber: true, status: true },
    },
    stockTransfer: {
      select: { id: true, transferNumber: true, status: true },
    },
  };

  private serialize(row: {
    id: string;
    organizationId: string;
    recommendationId: string;
    impactStage: ImpactMeasurementStage;
    suggestedQty: number | null;
    approvedQty: number | null;
    draftQty: number | null;
    actualExecutedQty: number | null;
    confirmedQty: number | null;
    receivedQty: number | null;
    discrepancyQty: number | null;
    expectedDate: Date | null;
    actualDate: Date | null;
    delayDays: number | null;
    finalExecutionStatus: string;
    baselineAvailableQty: number | null;
    baselineDailyDemand: { toNumber(): number } | number | null;
    baselineStockCoverDays: { toNumber(): number } | number | null;
    baselineUnitCost: { toNumber(): number } | number | null;
    currencyCode: string;
    estimatedOpportunityValue: { toNumber(): number } | number | null;
    realisedImpactValue: { toNumber(): number } | number | null;
    measurementRuleVersion: string;
    measurementExplanation: string;
    verificationWarningsJson: unknown;
    customerNotes: string | null;
    customerEvidenceRef: string | null;
    measuredAt: Date;
    recommendation: {
      type: RecommendationType;
      summary: string;
      lifecycleStatus: RecommendationLifecycleStatus;
      priorityBand: PriorityBand;
      skuId: string | null;
      warehouseId: string | null;
      originalRecommendedQty: number | null;
      recommendedQty: number | null;
      editedQty: number | null;
      approvedQty: number | null;
      createdAt: Date;
      reviewedAt: Date | null;
      editedAt: Date | null;
      approvedAt: Date | null;
      rejectedAt: Date | null;
      rejectionReason: string | null;
      completedAt: Date | null;
      completionNote: string | null;
      sku: { id: string; skuCode: string; name: string } | null;
      warehouse: { id: string; code: string } | null;
      sourceWarehouse: { code: string } | null;
      supplier: { name: string } | null;
      createdByUser: { fullName: string } | null;
      reviewedByUser: { fullName: string } | null;
      editedByUser: { fullName: string } | null;
      approvedByUser: { fullName: string } | null;
      rejectedByUser: { fullName: string } | null;
      completedByUser: { fullName: string } | null;
    };
    purchaseOrder: { id: string; poNumber: string; status: string } | null;
    stockTransfer: { id: string; transferNumber: string; status: string } | null;
  }): RecommendationOutcomeItem {
    const r = row.recommendation;
    return {
      id: row.id,
      organizationId: row.organizationId,
      recommendationId: row.recommendationId,
      recommendationType: r.type,
      recommendationSummary: r.summary,
      lifecycleStatus: r.lifecycleStatus,
      priorityBand: r.priorityBand,
      skuId: r.skuId,
      skuCode: r.sku?.skuCode ?? null,
      skuName: r.sku?.name ?? null,
      warehouseId: r.warehouseId,
      warehouseCode: r.warehouse?.code ?? null,
      sourceWarehouseCode: r.sourceWarehouse?.code ?? null,
      supplierName: r.supplier?.name ?? null,
      purchaseOrderId: row.purchaseOrder?.id ?? null,
      purchaseOrderNumber: row.purchaseOrder?.poNumber ?? null,
      purchaseOrderStatus: row.purchaseOrder?.status ?? null,
      stockTransferId: row.stockTransfer?.id ?? null,
      stockTransferNumber: row.stockTransfer?.transferNumber ?? null,
      stockTransferStatus: row.stockTransfer?.status ?? null,
      impactStage: row.impactStage,
      suggestedQty: row.suggestedQty,
      originalRecommendedQty: r.originalRecommendedQty ?? r.recommendedQty,
      editedQty: r.editedQty,
      approvedQty: row.approvedQty ?? r.approvedQty,
      draftQty: row.draftQty,
      actualExecutedQty: row.actualExecutedQty,
      confirmedQty: row.confirmedQty,
      receivedQty: row.receivedQty,
      discrepancyQty: row.discrepancyQty,
      expectedDate: row.expectedDate ? row.expectedDate.toISOString() : null,
      actualDate: row.actualDate ? row.actualDate.toISOString() : null,
      delayDays: row.delayDays,
      finalExecutionStatus: row.finalExecutionStatus,
      baselineAvailableQty: row.baselineAvailableQty,
      baselineDailyDemand: toNum(row.baselineDailyDemand),
      baselineStockCoverDays: toNum(row.baselineStockCoverDays),
      baselineUnitCost: toNum(row.baselineUnitCost),
      currencyCode: row.currencyCode,
      estimatedOpportunityValue: toNum(row.estimatedOpportunityValue),
      realisedImpactValue: toNum(row.realisedImpactValue),
      measurementRuleVersion: row.measurementRuleVersion,
      measurementExplanation: row.measurementExplanation,
      verificationWarnings: Array.isArray(row.verificationWarningsJson)
        ? (row.verificationWarningsJson as Array<{
            code: string;
            message: string;
          }>)
        : [],
      customerNotes: row.customerNotes,
      customerEvidenceRef: row.customerEvidenceRef,
      attribution: {
        createdByName: r.createdByUser?.fullName ?? "Engine",
        createdAt: r.createdAt.toISOString(),
        reviewedByName: r.reviewedByUser?.fullName ?? null,
        reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
        editedByName: r.editedByUser?.fullName ?? null,
        editedAt: r.editedAt ? r.editedAt.toISOString() : null,
        approvedByName: r.approvedByUser?.fullName ?? null,
        approvedAt: r.approvedAt ? r.approvedAt.toISOString() : null,
        rejectedByName: r.rejectedByUser?.fullName ?? null,
        rejectedAt: r.rejectedAt ? r.rejectedAt.toISOString() : null,
        rejectionReason: r.rejectionReason,
        completedByName: r.completedByUser?.fullName ?? null,
        completedAt: r.completedAt ? r.completedAt.toISOString() : null,
        completionNote: r.completionNote,
      },
      measuredAt: row.measuredAt.toISOString(),
    };
  }

  async list(
    authContext: AuthenticatedContext,
    query: OutcomesQueryDto,
  ): Promise<PaginatedResult<RecommendationOutcomeItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.impactStage ? { impactStage: query.impactStage } : {}),
      ...(query.finalStatus ? { finalExecutionStatus: query.finalStatus } : {}),
      ...((query.type || query.warehouseId || search)
        ? {
            recommendation: {
              ...(query.type ? { type: query.type } : {}),
              ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
              ...(search
                ? {
                    OR: [
                      { summary: { contains: search, mode: "insensitive" as const } },
                      {
                        sku: {
                          skuCode: { contains: search, mode: "insensitive" as const },
                        },
                      },
                      {
                        warehouse: {
                          code: { contains: search, mode: "insensitive" as const },
                        },
                      },
                    ],
                  }
                : {}),
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.recommendationOutcome.count({ where }),
      prisma.recommendationOutcome.findMany({
        where,
        include: this.outcomeInclude,
        orderBy: [{ measuredAt: "desc" }],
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
    recommendationId: string,
  ): Promise<RecommendationOutcomeItem> {
    const prisma = this.prismaService.getClient();
    const row = await prisma.recommendationOutcome.findFirst({
      where: {
        organizationId: authContext.organizationId,
        recommendationId,
      },
      include: this.outcomeInclude,
    });
    if (!row) {
      throw new NotFoundException(
        "Execution outcome not found in this organization.",
      );
    }
    return this.serialize(row);
  }

  async saveNotes(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: UpdateOutcomeNotesDto,
    meta: RequestMeta,
  ): Promise<RecommendationOutcomeItem> {
    const prisma = this.prismaService.getClient();
    let existing = await prisma.recommendationOutcome.findFirst({
      where: {
        organizationId: authContext.organizationId,
        recommendationId,
      },
    });
    if (!existing) {
      // Ensure outcome record exists if recommendation belongs to tenant
      const rec = await prisma.recommendation.findFirst({
        where: {
          id: recommendationId,
          organizationId: authContext.organizationId,
        },
      });
      if (!rec) {
        throw new NotFoundException(
          "Recommendation not found in this organization.",
        );
      }
      await syncExecutionOutcomes({
        prisma,
        organizationId: authContext.organizationId,
        recommendationIds: [recommendationId],
      });
      existing = await prisma.recommendationOutcome.findFirstOrThrow({
        where: {
          organizationId: authContext.organizationId,
          recommendationId,
        },
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.recommendationOutcome.update({
        where: { id: existing!.id },
        data: {
          ...(dto.customerNotes !== undefined
            ? { customerNotes: dto.customerNotes.trim() || null }
            : {}),
          ...(dto.customerEvidenceRef !== undefined
            ? { customerEvidenceRef: dto.customerEvidenceRef.trim() || null }
            : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "OUTCOME_CUSTOMER_NOTES_UPDATED",
          entityType: "RecommendationOutcome",
          entityId: existing!.id,
          metadataJson: {
            recommendationId,
            hasEvidenceRef: Boolean(dto.customerEvidenceRef?.trim()),
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getOne(authContext, recommendationId);
  }
}
