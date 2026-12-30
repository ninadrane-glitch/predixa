import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  buildExcessDashboard,
  runExcessInventoryAnalysis,
  serializeExcessSnapshot,
} from "@aii/database/excess-inventory";
import type {
  ExcessDashboardSummary,
  ExcessInventorySnapshotItem,
  PaginatedResult,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  ExcessDashboardQueryDto,
  ExcessItemsQueryDto,
  RecordExcessDecisionDto,
  RunExcessAnalysisDto,
} from "./excess-inventory.dto.js";

@Injectable()
export class ExcessInventoryService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async runAnalysis(
    authContext: AuthenticatedContext,
    dto: RunExcessAnalysisDto,
  ) {
    const prisma = this.prismaService.getClient();
    return runExcessInventoryAnalysis({
      prisma,
      organizationId: authContext.organizationId,
      triggeredByUserId: authContext.userId,
      costBasisPreference: dto.costBasisPreference ?? "LATEST_SKU_COST",
      asOfDate: dto.asOfDate ? new Date(dto.asOfDate) : new Date(),
    });
  }

  async getDashboard(
    authContext: AuthenticatedContext,
    query: ExcessDashboardQueryDto,
  ): Promise<ExcessDashboardSummary> {
    const prisma = this.prismaService.getClient();
    return buildExcessDashboard({
      prisma,
      organizationId: authContext.organizationId,
      quantityBasis: query.quantityBasis ?? "AVAILABLE",
      costBasisPreference: query.costBasisPreference ?? "LATEST_SKU_COST",
    });
  }

  async listItems(
    authContext: AuthenticatedContext,
    query: ExcessItemsQueryDto,
  ): Promise<PaginatedResult<ExcessInventorySnapshotItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.classification ? { classification: query.classification } : {}),
      ...(query.ageBucket ? { ageBucket: query.ageBucket } : {}),
      ...(query.decliningOnly ? { isDecliningDemand: true } : {}),
      ...(query.missingCostOnly ? { unitCost: null } : {}),
      ...(query.categoryId
        ? { sku: { product: { categoryId: query.categoryId } } }
        : {}),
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
      prisma.excessInventorySnapshot.count({ where }),
      prisma.excessInventorySnapshot.findMany({
        where,
        include: {
          sku: {
            select: {
              skuCode: true,
              name: true,
              product: {
                select: { name: true, category: { select: { name: true } } },
              },
            },
          },
          warehouse: { select: { code: true, name: true } },
        },
        orderBy: [
          { excessValueAmount: { sort: "desc", nulls: "last" } },
          { excessUnits: { sort: "desc", nulls: "last" } },
        ],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map(serializeExcessSnapshot),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async recordDecision(
    authContext: AuthenticatedContext,
    snapshotId: string,
    dto: RecordExcessDecisionDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const snap = await prisma.excessInventorySnapshot.findFirst({
      where: { id: snapshotId, organizationId: authContext.organizationId },
      include: { sku: { select: { skuCode: true } }, warehouse: { select: { code: true } } },
    });
    if (!snap) {
      throw new NotFoundException(
        "Excess inventory snapshot not found in this organization.",
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const recType = snap.isSlowMoving ? "SLOW_MOVING" : "EXCESS_INVENTORY";
      const rec = await tx.recommendation.create({
        data: {
          organizationId: authContext.organizationId,
          type: recType,
          priorityScore: snap.isNonMoving ? 75 : 60,
          priorityBand: snap.isNonMoving ? "HIGH" : "MEDIUM",
          confidenceStatus:
            snap.classification === "MISSING_SALES_HISTORY"
              ? "UNAVAILABLE"
              : "AVAILABLE",
          workflowStatus:
            dto.decision === "ACCEPTED"
              ? "APPROVED"
              : dto.decision === "DISMISSED"
                ? "REJECTED"
                : "IN_REVIEW",
          skuId: snap.skuId,
          warehouseId: snap.warehouseId,
          recommendedQty:
            snap.excessUnits !== null ? Math.round(Number(snap.excessUnits)) : null,
          financialImpactAmount:
            snap.excessValueAmount !== null ? Number(snap.excessValueAmount) : null,
          currencyCode: snap.currencyCode,
          summary: `${dto.actionType} on ${snap.sku.skuCode} @ ${snap.warehouse.code} (${dto.decision})`,
          calculatedAt: snap.calculatedAt,
        },
      });

      await tx.recommendationEvidence.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: rec.id,
          inputsJson: snap.traceJson as object,
          formulaOrRule: "EXCESS_DECISION_TRACKING",
          assumptionsJson: ["Decision logged strictly as advisory; no automatic price or PO changes."],
          sourceRecordsJson: { excessSnapshotId: [snap.id] },
          calculatedAt: snap.calculatedAt,
        },
      });

      const action = await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: rec.id,
          actorUserId: authContext.userId,
          status: dto.decision,
          note: `${dto.actionType}${dto.note?.trim() ? `: ${dto.note.trim()}` : ""}`,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "EXCESS_ADVISORY_DECISION_RECORDED",
          entityType: "ExcessInventorySnapshot",
          entityId: snap.id,
          metadataJson: {
            recommendationId: rec.id,
            actionType: dto.actionType,
            decision: dto.decision,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return { recommendationId: rec.id, actionId: action.id, decision: dto.decision };
    });

    return result;
  }
}
