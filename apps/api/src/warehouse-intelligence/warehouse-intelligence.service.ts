import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  buildWarehouseDashboard,
  loadWarehouseIntelligenceContext,
  runWarehouseTransferAnalysis,
} from "@aii/database/warehouse-intelligence";
import { syncExecutionOutcomes } from "@aii/database/outcomes";
import type {
  PaginatedResult,
  StockTransferRecordItem,
  SupplierReplenishmentComparison,
  TransferFeasibilityStatus,
  TransferWorkflowStatus,
  WarehouseComparisonItem,
  WarehouseTransferLaneItem,
  WarehouseTransferRecommendationItem,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  ApproveRecommendationDto,
  AssignRecommendationDto,
  CancelTransferDto,
  CreateTransferDraftDto,
  DispatchTransferDto,
  EditRecommendationQtyDto,
  RecordTransferDiscrepancyDto,
  RecordTransferReceiptDto,
  RejectRecommendationDto,
  ReviewRecommendationDto,
  RunWarehouseIntelligenceDto,
  TransferListQueryDto,
  TransferRecommendationQueryDto,
  UpsertTransferLaneDto,
  UpsertWarehouseRestrictionDto,
  WarehouseComparisonQueryDto,
} from "./warehouse-intelligence.dto.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

function addDays(baseDate: Date, days: number): Date {
  const d = new Date(baseDate);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

@Injectable()
export class WarehouseIntelligenceService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async getDashboard(authContext: AuthenticatedContext) {
    const prisma = this.prismaService.getClient();
    return buildWarehouseDashboard({
      prisma,
      organizationId: authContext.organizationId,
    });
  }

  async getComparison(
    authContext: AuthenticatedContext,
    query: WarehouseComparisonQueryDto,
  ): Promise<PaginatedResult<WarehouseComparisonItem>> {
    const prisma = this.prismaService.getClient();
    const ctx = await loadWarehouseIntelligenceContext({
      prisma,
      organizationId: authContext.organizationId,
    });

    const search = query.search?.trim().toLowerCase();
    let rows = ctx.comparisonRows;

    if (query.warehouseId) {
      rows = rows.filter((r) => r.warehouseId === query.warehouseId);
    }
    if (query.categoryId) {
      rows = rows.filter((r) => r.categoryId === query.categoryId);
    }
    if (query.onlyShortages) {
      rows = rows.filter(
        (r) =>
          (r.projectedShortageQty !== null && r.projectedShortageQty > 0) ||
          r.riskLabel === "CRITICAL" ||
          r.riskLabel === "HIGH",
      );
    }
    if (query.onlySurplus) {
      rows = rows.filter((r) => r.transferableSurplusQty > 0);
    }
    if (search) {
      rows = rows.filter(
        (r) =>
          r.skuCode.toLowerCase().includes(search) ||
          r.skuName.toLowerCase().includes(search) ||
          r.warehouseCode.toLowerCase().includes(search),
      );
    }

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const total = rows.length;
    const paged = rows.slice((page - 1) * pageSize, page * pageSize);

    return {
      items: paged,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async listLanes(
    authContext: AuthenticatedContext,
  ): Promise<WarehouseTransferLaneItem[]> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.warehouseTransferLane.findMany({
      where: { organizationId: authContext.organizationId },
      include: {
        sourceWarehouse: { select: { code: true, name: true } },
        destinationWarehouse: { select: { code: true, name: true } },
      },
      orderBy: [{ createdAt: "desc" }],
    });

    return rows.map((r) => ({
      id: r.id,
      sourceWarehouseId: r.sourceWarehouseId,
      sourceWarehouseCode: r.sourceWarehouse.code,
      sourceWarehouseName: r.sourceWarehouse.name,
      destinationWarehouseId: r.destinationWarehouseId,
      destinationWarehouseCode: r.destinationWarehouse.code,
      destinationWarehouseName: r.destinationWarehouse.name,
      transitDays: r.transitDays,
      transferCostPerUnit: toNum(r.transferCostPerUnit),
      fixedTransferCost: toNum(r.fixedTransferCost),
      packSize: r.packSize,
      minTransferQty: r.minTransferQty,
      isActive: r.isActive,
      notes: r.notes,
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async upsertLane(
    authContext: AuthenticatedContext,
    dto: UpsertTransferLaneDto,
    meta: RequestMeta,
  ): Promise<WarehouseTransferLaneItem> {
    if (dto.sourceWarehouseId === dto.destinationWarehouseId) {
      throw new BadRequestException(
        "Source and destination warehouses on a transfer lane must be different.",
      );
    }

    const prisma = this.prismaService.getClient();
    const [src, dst] = await Promise.all([
      prisma.warehouse.findFirst({
        where: {
          id: dto.sourceWarehouseId,
          organizationId: authContext.organizationId,
        },
      }),
      prisma.warehouse.findFirst({
        where: {
          id: dto.destinationWarehouseId,
          organizationId: authContext.organizationId,
        },
      }),
    ]);

    if (!src || !dst) {
      throw new NotFoundException(
        "Source or destination warehouse not found in this organization.",
      );
    }

    const saved = await prisma.$transaction(async (tx) => {
      const row = await tx.warehouseTransferLane.upsert({
        where: {
          organizationId_sourceWarehouseId_destinationWarehouseId: {
            organizationId: authContext.organizationId,
            sourceWarehouseId: dto.sourceWarehouseId,
            destinationWarehouseId: dto.destinationWarehouseId,
          },
        },
        update: {
          transitDays: dto.transitDays ?? null,
          transferCostPerUnit: dto.transferCostPerUnit ?? null,
          fixedTransferCost: dto.fixedTransferCost ?? null,
          packSize: dto.packSize ?? null,
          minTransferQty: dto.minTransferQty ?? null,
          isActive: dto.isActive ?? true,
          notes: dto.notes?.trim() || null,
        },
        create: {
          organizationId: authContext.organizationId,
          sourceWarehouseId: dto.sourceWarehouseId,
          destinationWarehouseId: dto.destinationWarehouseId,
          transitDays: dto.transitDays ?? null,
          transferCostPerUnit: dto.transferCostPerUnit ?? null,
          fixedTransferCost: dto.fixedTransferCost ?? null,
          packSize: dto.packSize ?? null,
          minTransferQty: dto.minTransferQty ?? null,
          isActive: dto.isActive ?? true,
          notes: dto.notes?.trim() || null,
        },
        include: {
          sourceWarehouse: { select: { code: true, name: true } },
          destinationWarehouse: { select: { code: true, name: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "WAREHOUSE_TRANSFER_LANE_UPSERTED",
          entityType: "WarehouseTransferLane",
          entityId: row.id,
          metadataJson: {
            source: src.code,
            destination: dst.code,
            transitDays: row.transitDays,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return {
      id: saved.id,
      sourceWarehouseId: saved.sourceWarehouseId,
      sourceWarehouseCode: saved.sourceWarehouse.code,
      sourceWarehouseName: saved.sourceWarehouse.name,
      destinationWarehouseId: saved.destinationWarehouseId,
      destinationWarehouseCode: saved.destinationWarehouse.code,
      destinationWarehouseName: saved.destinationWarehouse.name,
      transitDays: saved.transitDays,
      transferCostPerUnit: toNum(saved.transferCostPerUnit),
      fixedTransferCost: toNum(saved.fixedTransferCost),
      packSize: saved.packSize,
      minTransferQty: saved.minTransferQty,
      isActive: saved.isActive,
      notes: saved.notes,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  async deleteLane(
    authContext: AuthenticatedContext,
    laneId: string,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.warehouseTransferLane.findFirst({
      where: { id: laneId, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("Transfer lane not found in this organization.");
    }

    await prisma.$transaction(async (tx) => {
      await tx.warehouseTransferLane.delete({
        where: { id: existing.id },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "WAREHOUSE_TRANSFER_LANE_DELETED",
          entityType: "WarehouseTransferLane",
          entityId: existing.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return { deleted: true };
  }

  async upsertRestriction(
    authContext: AuthenticatedContext,
    dto: UpsertWarehouseRestrictionDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const [sku, warehouse] = await Promise.all([
      prisma.sKU.findFirst({
        where: { id: dto.skuId, organizationId: authContext.organizationId },
        select: { id: true, skuCode: true },
      }),
      prisma.warehouse.findFirst({
        where: {
          id: dto.warehouseId,
          organizationId: authContext.organizationId,
        },
        select: { id: true, code: true },
      }),
    ]);
    if (!sku || !warehouse) {
      throw new NotFoundException(
        "SKU or Warehouse not found in this organization.",
      );
    }

    return prisma.$transaction(async (tx) => {
      const cfg = await tx.warehouseSKUConfiguration.upsert({
        where: {
          organizationId_warehouseId_skuId: {
            organizationId: authContext.organizationId,
            warehouseId: warehouse.id,
            skuId: sku.id,
          },
        },
        update: {
          isTransferOutAllowed: dto.isTransferOutAllowed,
          minTransferReserveUnits: dto.minTransferReserveUnits,
          transferPackSize: dto.transferPackSize ?? null,
          minTransferQty: dto.minTransferQty ?? null,
        },
        create: {
          organizationId: authContext.organizationId,
          warehouseId: warehouse.id,
          skuId: sku.id,
          isTransferOutAllowed: dto.isTransferOutAllowed,
          minTransferReserveUnits: dto.minTransferReserveUnits,
          transferPackSize: dto.transferPackSize ?? null,
          minTransferQty: dto.minTransferQty ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "WAREHOUSE_SKU_RESTRICTION_UPDATED",
          entityType: "WarehouseSKUConfiguration",
          entityId: cfg.id,
          metadataJson: {
            skuCode: sku.skuCode,
            warehouseCode: warehouse.code,
            isTransferOutAllowed: cfg.isTransferOutAllowed,
            minTransferReserveUnits: cfg.minTransferReserveUnits,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return cfg;
    });
  }

  async runAnalysis(
    authContext: AuthenticatedContext,
    dto: RunWarehouseIntelligenceDto,
  ) {
    const prisma = this.prismaService.getClient();
    return runWarehouseTransferAnalysis({
      prisma,
      organizationId: authContext.organizationId,
      triggeredByUserId: authContext.userId,
      asOfDate: dto.asOfDate ? new Date(dto.asOfDate) : new Date(),
    });
  }

  private serializeRecommendation(
    row: {
      id: string;
      skuId: string | null;
      warehouseId: string | null;
      sourceWarehouseId: string | null;
      priorityScore: { toNumber(): number } | number;
      priorityBand: WarehouseTransferRecommendationItem["priorityBand"];
      confidenceStatus: WarehouseTransferRecommendationItem["confidenceStatus"];
      workflowStatus: string;
      recommendedQty: number | null;
      editedQty: number | null;
      assignedToUserId: string | null;
      stockTransferId: string | null;
      metadataJson: unknown;
      calculatedAt: Date;
      sku: { skuCode: string; name: string } | null;
      sourceWarehouse: { code: string; name: string } | null;
      warehouse: { code: string; name: string } | null;
      assignedToUser: { fullName: string } | null;
      stockTransfer: { transferNumber: string } | null;
      evidences: Array<{
        inputsJson: unknown;
        formulaOrRule: string;
        assumptionsJson: unknown;
        sourceRecordsJson: unknown;
        calculatedAt: Date;
      }>;
      actions: Array<{
        id: string;
        status: string;
        note: string | null;
        actedAt: Date;
        actorUser: { fullName: string } | null;
      }>;
    },
  ): WarehouseTransferRecommendationItem {
    const meta = (row.metadataJson ?? {}) as Record<string, unknown>;
    const recQty = row.recommendedQty ?? 0;
    const effectiveQty = row.editedQty ?? recQty;
    const ev = row.evidences[0];

    const sourceAvailableBefore = Number(meta.sourceAvailableBefore ?? 0);
    const maxSafeTransferQty = Number(meta.maxSafeTransferQty ?? recQty);

    return {
      id: row.id,
      skuId: row.skuId ?? "",
      skuCode: row.sku?.skuCode ?? "",
      skuName: row.sku?.name ?? "",
      sourceWarehouseId: row.sourceWarehouseId ?? "",
      sourceWarehouseCode: row.sourceWarehouse?.code ?? "",
      sourceWarehouseName: row.sourceWarehouse?.name ?? "",
      destinationWarehouseId: row.warehouseId ?? "",
      destinationWarehouseCode: row.warehouse?.code ?? "",
      destinationWarehouseName: row.warehouse?.name ?? "",
      priorityScore: Number(toNum(row.priorityScore) ?? 0),
      priorityBand: row.priorityBand,
      confidenceStatus: row.confidenceStatus,
      workflowStatus: row.workflowStatus as TransferWorkflowStatus,
      feasibilityStatus:
        (meta.feasibilityStatus as TransferFeasibilityStatus) ??
        "TRANSIT_TIME_UNKNOWN",
      isFeasibleForImmediateShortage: Boolean(
        meta.isFeasibleForImmediateShortage ?? true,
      ),
      feasibilityExplanation: String(meta.feasibilityExplanation ?? ""),
      recommendedQty: recQty,
      editedQty: row.editedQty,
      effectiveQty,
      maxSafeTransferQty,
      sourceAvailableBefore,
      sourceAvailableAfter: sourceAvailableBefore - effectiveQty,
      sourceSafetyStockBefore: Number(meta.sourceSafetyStockBefore ?? 0),
      sourceSafetyStockAfter: Number(meta.sourceSafetyStockAfter ?? 0),
      sourceCoverBeforeDays:
        meta.sourceCoverBeforeDays !== undefined &&
        meta.sourceCoverBeforeDays !== null
          ? Number(meta.sourceCoverBeforeDays)
          : null,
      sourceCoverAfterDays:
        meta.sourceCoverAfterDays !== undefined &&
        meta.sourceCoverAfterDays !== null
          ? Number(meta.sourceCoverAfterDays)
          : null,
      destinationShortageQty: Number(meta.destinationShortageQty ?? 0),
      destinationAvailableQty: Number(meta.destinationAvailableQty ?? 0),
      destinationEligibleInboundQty: Number(
        meta.destinationEligibleInboundQty ?? 0,
      ),
      destinationTargetStockQty: Number(meta.destinationTargetStockQty ?? 0),
      destinationStockoutDate:
        typeof meta.destinationStockoutDate === "string"
          ? meta.destinationStockoutDate
          : null,
      destinationDaysUntilStockout:
        meta.destinationDaysUntilStockout !== undefined &&
        meta.destinationDaysUntilStockout !== null
          ? Number(meta.destinationDaysUntilStockout)
          : null,
      transitDays:
        meta.transitDays !== undefined && meta.transitDays !== null
          ? Number(meta.transitDays)
          : null,
      expectedArrivalDate:
        typeof meta.expectedArrivalDate === "string"
          ? meta.expectedArrivalDate
          : null,
      transferCostPerUnit:
        meta.transferCostPerUnit !== undefined &&
        meta.transferCostPerUnit !== null
          ? Number(meta.transferCostPerUnit)
          : null,
      fixedTransferCost:
        meta.fixedTransferCost !== undefined && meta.fixedTransferCost !== null
          ? Number(meta.fixedTransferCost)
          : null,
      estimatedTransferCost:
        meta.estimatedTransferCost !== undefined &&
        meta.estimatedTransferCost !== null
          ? Number(meta.estimatedTransferCost)
          : null,
      supplierComparison:
        (meta.supplierComparison as SupplierReplenishmentComparison | null) ??
        null,
      warnings: Array.isArray(meta.warnings)
        ? (meta.warnings as Array<{ code: string; message: string }>)
        : [],
      provenance: ev
        ? {
            inputs: (ev.inputsJson ?? {}) as Record<string, unknown>,
            formulaOrRule: ev.formulaOrRule,
            assumptions: Array.isArray(ev.assumptionsJson)
              ? (ev.assumptionsJson as string[])
              : [],
            sourceRecords: (ev.sourceRecordsJson ?? {}) as Record<
              string,
              string[]
            >,
            calculatedAt: ev.calculatedAt.toISOString(),
          }
        : {
            inputs: {},
            formulaOrRule: "",
            assumptions: [],
            sourceRecords: {},
            calculatedAt: row.calculatedAt.toISOString(),
          },
      assignedToUserId: row.assignedToUserId,
      assignedToName: row.assignedToUser?.fullName ?? null,
      stockTransferId: row.stockTransferId,
      stockTransferNumber: row.stockTransfer?.transferNumber ?? null,
      actions: row.actions.map((a) => ({
        id: a.id,
        status: a.status,
        actorName: a.actorUser?.fullName ?? null,
        note: a.note,
        actedAt: a.actedAt.toISOString(),
      })),
      calculatedAt: row.calculatedAt.toISOString(),
    };
  }

  private readonly recInclude = {
    sku: { select: { skuCode: true, name: true } },
    sourceWarehouse: { select: { code: true, name: true } },
    warehouse: { select: { code: true, name: true } },
    assignedToUser: { select: { fullName: true } },
    stockTransfer: { select: { transferNumber: true } },
    evidences: { take: 1, orderBy: { createdAt: "desc" as const } },
    actions: {
      orderBy: { actedAt: "desc" as const },
      include: { actorUser: { select: { fullName: true } } },
    },
  };

  async listRecommendations(
    authContext: AuthenticatedContext,
    query: TransferRecommendationQueryDto,
  ): Promise<PaginatedResult<WarehouseTransferRecommendationItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim().toLowerCase();

    const rows = await prisma.recommendation.findMany({
      where: {
        organizationId: authContext.organizationId,
        type: "INTER_WAREHOUSE_TRANSFER",
        isLatest: true,
        ...(query.workflowStatus ? { workflowStatus: query.workflowStatus } : {}),
        ...(query.skuId ? { skuId: query.skuId } : {}),
        ...(query.warehouseId
          ? {
              OR: [
                { warehouseId: query.warehouseId },
                { sourceWarehouseId: query.warehouseId },
              ],
            }
          : {}),
      },
      include: this.recInclude,
      orderBy: [{ priorityScore: "desc" }, { createdAt: "desc" }],
    });

    let serialized = rows.map((r) => this.serializeRecommendation(r));

    if (query.feasibilityStatus) {
      serialized = serialized.filter(
        (r) => r.feasibilityStatus === query.feasibilityStatus,
      );
    }
    if (search) {
      serialized = serialized.filter(
        (r) =>
          r.skuCode.toLowerCase().includes(search) ||
          r.skuName.toLowerCase().includes(search) ||
          r.sourceWarehouseCode.toLowerCase().includes(search) ||
          r.destinationWarehouseCode.toLowerCase().includes(search),
      );
    }

    const total = serialized.length;
    const items = serialized.slice((page - 1) * pageSize, page * pageSize);

    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getRecommendation(
    authContext: AuthenticatedContext,
    recommendationId: string,
  ): Promise<WarehouseTransferRecommendationItem> {
    const prisma = this.prismaService.getClient();
    const row = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "INTER_WAREHOUSE_TRANSFER",
      },
      include: this.recInclude,
    });
    if (!row) {
      throw new NotFoundException(
        "Transfer recommendation not found in this organization.",
      );
    }
    return this.serializeRecommendation(row);
  }

  async reviewRecommendation(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: ReviewRecommendationDto,
    meta: RequestMeta,
  ): Promise<WarehouseTransferRecommendationItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "INTER_WAREHOUSE_TRANSFER",
      },
    });
    if (!existing) {
      throw new NotFoundException(
        "Transfer recommendation not found in this organization.",
      );
    }
    if (existing.workflowStatus === "REJECTED") {
      throw new BadRequestException("Cannot review a rejected recommendation.");
    }

    await prisma.$transaction(async (tx) => {
      if (existing.workflowStatus === "PROPOSED") {
        await tx.recommendation.update({
          where: { id: existing.id },
          data: {
            workflowStatus: "IN_REVIEW",
            lifecycleStatus: "UNDER_REVIEW",
            reviewedByUserId: authContext.userId,
            reviewedAt: new Date(),
          },
        });
      } else {
        await tx.recommendation.update({
          where: { id: existing.id },
          data: {
            reviewedByUserId: authContext.userId,
            reviewedAt: new Date(),
          },
        });
      }
      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: existing.id,
          actorUserId: authContext.userId,
          status: "REVIEWED",
          note: dto.note?.trim() || "Marked reviewed by operator",
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "TRANSFER_RECOMMENDATION_REVIEWED",
          entityType: "Recommendation",
          entityId: existing.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getRecommendation(authContext, existing.id);
  }

  async editRecommendationQty(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: EditRecommendationQtyDto,
    meta: RequestMeta,
  ): Promise<WarehouseTransferRecommendationItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "INTER_WAREHOUSE_TRANSFER",
      },
    });
    if (!existing) {
      throw new NotFoundException(
        "Transfer recommendation not found in this organization.",
      );
    }
    if (
      existing.workflowStatus === "REJECTED" ||
      existing.workflowStatus === "DRAFT_CREATED"
    ) {
      throw new BadRequestException(
        `Cannot edit quantity once recommendation is ${existing.workflowStatus}.`,
      );
    }

    const metaObj = (existing.metadataJson ?? {}) as Record<string, unknown>;
    const maxSafe = Number(
      metaObj.maxSafeTransferQty ?? existing.recommendedQty ?? 0,
    );

    if (dto.editedQty > maxSafe) {
      throw new BadRequestException(
        `Edited transfer quantity (${String(dto.editedQty)}) exceeds source transferable surplus (${String(maxSafe)}); source warehouse would fall below safety stock or minimum reserves.`,
      );
    }

    const perUnitCost =
      metaObj.transferCostPerUnit !== undefined &&
      metaObj.transferCostPerUnit !== null
        ? Number(metaObj.transferCostPerUnit)
        : null;
    const fixedCost =
      metaObj.fixedTransferCost !== undefined && metaObj.fixedTransferCost !== null
        ? Number(metaObj.fixedTransferCost)
        : null;
    const updatedCost =
      perUnitCost !== null || fixedCost !== null
        ? Math.round(
            ((fixedCost ?? 0) + (perUnitCost ?? 0) * dto.editedQty) * 100,
          ) / 100
        : null;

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
          workflowStatus:
            existing.workflowStatus === "PROPOSED"
              ? "IN_REVIEW"
              : existing.workflowStatus,
          financialImpactAmount: updatedCost,
          metadataJson: {
            ...metaObj,
            estimatedTransferCost: updatedCost,
          } as object,
        },
      });
      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: existing.id,
          actorUserId: authContext.userId,
          status: "REVIEWED",
          note:
            dto.note?.trim() ||
            `Edited transfer quantity from ${String(existing.recommendedQty ?? 0)} to ${String(dto.editedQty)}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "TRANSFER_RECOMMENDATION_EDITED",
          entityType: "Recommendation",
          entityId: existing.id,
          metadataJson: {
            previousQty: existing.editedQty ?? existing.recommendedQty,
            editedQty: dto.editedQty,
            maxSafeTransferQty: maxSafe,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getRecommendation(authContext, existing.id);
  }

  async approveRecommendation(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: ApproveRecommendationDto,
    meta: RequestMeta,
  ): Promise<WarehouseTransferRecommendationItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "INTER_WAREHOUSE_TRANSFER",
      },
    });
    if (!existing) {
      throw new NotFoundException(
        "Transfer recommendation not found in this organization.",
      );
    }
    if (existing.workflowStatus === "REJECTED") {
      throw new BadRequestException("Cannot approve a rejected recommendation.");
    }

    await prisma.$transaction(async (tx) => {
      if (existing.workflowStatus !== "DRAFT_CREATED") {
        await tx.recommendation.update({
          where: { id: existing.id },
          data: {
            workflowStatus: "APPROVED",
            lifecycleStatus: "APPROVED",
            approvedByUserId: authContext.userId,
            approvedAt: new Date(),
            approvedQty: existing.editedQty ?? existing.recommendedQty,
          },
        });
      }
      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: existing.id,
          actorUserId: authContext.userId,
          status: "ACCEPTED",
          note: dto.note?.trim() || "Approved for inter-warehouse transfer draft",
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "TRANSFER_RECOMMENDATION_APPROVED",
          entityType: "Recommendation",
          entityId: existing.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    // An approval is a stage in outcome tracking, so its record has to exist
    // from this moment and not only after the next full sync.
    await syncExecutionOutcomes({
      prisma,
      organizationId: authContext.organizationId,
      recommendationIds: [existing.id],
    });

    return this.getRecommendation(authContext, existing.id);
  }

  async rejectRecommendation(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: RejectRecommendationDto,
    meta: RequestMeta,
  ): Promise<WarehouseTransferRecommendationItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "INTER_WAREHOUSE_TRANSFER",
      },
    });
    if (!existing) {
      throw new NotFoundException(
        "Transfer recommendation not found in this organization.",
      );
    }
    if (existing.workflowStatus === "DRAFT_CREATED") {
      throw new BadRequestException(
        "Cannot reject a recommendation that already has a transfer draft.",
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.recommendation.update({
        where: { id: existing.id },
        data: {
          workflowStatus: "REJECTED",
          lifecycleStatus: "REJECTED",
          rejectedByUserId: authContext.userId,
          rejectedAt: new Date(),
          rejectionReason: dto.note.trim(),
        },
      });
      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: existing.id,
          actorUserId: authContext.userId,
          status: "DISMISSED",
          note: dto.note.trim(),
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "TRANSFER_RECOMMENDATION_REJECTED",
          entityType: "Recommendation",
          entityId: existing.id,
          metadataJson: { reason: dto.note.trim() },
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

    return this.getRecommendation(authContext, existing.id);
  }

  async assignRecommendation(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: AssignRecommendationDto,
    meta: RequestMeta,
  ): Promise<WarehouseTransferRecommendationItem> {
    const prisma = this.prismaService.getClient();
    const [existing, member] = await Promise.all([
      prisma.recommendation.findFirst({
        where: {
          id: recommendationId,
          organizationId: authContext.organizationId,
          type: "INTER_WAREHOUSE_TRANSFER",
        },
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
        "Transfer recommendation not found in this organization.",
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
          status: "REVIEWED",
          note:
            dto.note?.trim() ||
            `Assigned to ${member.user.fullName}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "TRANSFER_RECOMMENDATION_ASSIGNED",
          entityType: "Recommendation",
          entityId: existing.id,
          metadataJson: { assignedToUserId: member.userId },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getRecommendation(authContext, existing.id);
  }

  async createTransferDraft(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: CreateTransferDraftDto,
    meta: RequestMeta,
  ): Promise<StockTransferRecordItem> {
    const prisma = this.prismaService.getClient();
    const rec = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "INTER_WAREHOUSE_TRANSFER",
      },
    });
    if (!rec || !rec.skuId || !rec.sourceWarehouseId || !rec.warehouseId) {
      throw new NotFoundException(
        "Transfer recommendation not found in this organization.",
      );
    }
    if (rec.workflowStatus === "REJECTED") {
      throw new BadRequestException(
        "Cannot create transfer draft from a rejected recommendation.",
      );
    }
    if (rec.stockTransferId) {
      throw new BadRequestException(
        "A transfer draft already exists for this recommendation.",
      );
    }

    const qty = rec.editedQty ?? rec.recommendedQty ?? 0;
    const metaObj = (rec.metadataJson ?? {}) as Record<string, unknown>;
    const maxSafe = Number(metaObj.maxSafeTransferQty ?? rec.recommendedQty ?? 0);

    if (qty <= 0 || qty > maxSafe) {
      throw new BadRequestException(
        `Draft quantity (${String(qty)}) violates source safety-stock surplus limit (${String(maxSafe)}).`,
      );
    }

    const transitDays =
      metaObj.transitDays !== undefined && metaObj.transitDays !== null
        ? Number(metaObj.transitDays)
        : null;
    const estCost =
      metaObj.estimatedTransferCost !== undefined &&
      metaObj.estimatedTransferCost !== null
        ? Number(metaObj.estimatedTransferCost)
        : null;
    const now = new Date();
    const defaultExpectedArrival =
      dto.expectedArrivalDate
        ? new Date(dto.expectedArrivalDate)
        : transitDays !== null
          ? addDays(now, transitDays)
          : null;

    const transferNumber = `TRF-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 6).toUpperCase()}`;

    const createdId = await prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.create({
        data: {
          organizationId: authContext.organizationId,
          transferNumber,
          sourceWarehouseId: rec.sourceWarehouseId!,
          destinationWarehouseId: rec.warehouseId!,
          status: "DRAFT",
          isAdvisoryOnly: true,
          sourceRecommendationId: rec.id,
          assignedToUserId: rec.assignedToUserId,
          approvedByUserId:
            rec.workflowStatus === "APPROVED" ? authContext.userId : null,
          approvedAt: rec.workflowStatus === "APPROVED" ? now : null,
          estimatedTransitDays: transitDays,
          estimatedTransferCost: estCost,
          requestedAt: now,
          expectedArrivalDate: defaultExpectedArrival,
          notes: dto.notes?.trim() || null,
        },
      });

      // Created as a sibling write rather than a nested `items: { create }`.
      // Prisma only accepts scalar foreign keys (organizationId) in the
      // *unchecked* create input; mixing a nested relation write into the same
      // call forces the checked variant, which rejects `organizationId`.
      await tx.stockTransferItem.create({
        data: {
          organizationId: authContext.organizationId,
          stockTransferId: transfer.id,
          skuId: rec.skuId!,
          recommendedQty: rec.originalRecommendedQty ?? rec.recommendedQty,
          approvedQty: rec.approvedQty ?? rec.editedQty ?? rec.recommendedQty,
          draftQty: qty,
          requestedQty: qty,
        },
      });

      await tx.recommendation.update({
        where: { id: rec.id },
        data: {
          originalRecommendedQty:
            rec.originalRecommendedQty ?? rec.recommendedQty,
          approvedQty: rec.approvedQty ?? rec.editedQty ?? rec.recommendedQty,
          approvedByUserId: rec.approvedByUserId ?? authContext.userId,
          approvedAt: rec.approvedAt ?? now,
          workflowStatus: "DRAFT_CREATED",
          lifecycleStatus: "IN_PROGRESS",
          stockTransferId: transfer.id,
        },
      });

      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: rec.id,
          actorUserId: authContext.userId,
          status: "EXPORTED",
          note: `Created advisory transfer draft ${transferNumber} (${String(qty)} units).`,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "ADVISORY_TRANSFER_DRAFT_CREATED",
          entityType: "StockTransfer",
          entityId: transfer.id,
          metadataJson: {
            transferNumber,
            recommendationId: rec.id,
            requestedQty: qty,
            isAdvisoryOnly: true,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return transfer.id;
    });

    await syncExecutionOutcomes({
      prisma,
      organizationId: authContext.organizationId,
      recommendationIds: [rec.id],
    });

    return this.getTransfer(authContext, createdId);
  }

  private readonly transferInclude = {
    sourceWarehouse: { select: { code: true, name: true } },
    destinationWarehouse: { select: { code: true, name: true } },
    assignedToUser: { select: { fullName: true } },
    items: {
      include: {
        sku: { select: { skuCode: true, name: true } },
      },
    },
  };

  private serializeTransfer(row: {
    id: string;
    transferNumber: string;
    status: StockTransferRecordItem["status"];
    isAdvisoryOnly: boolean;
    sourceRecommendationId: string | null;
    sourceWarehouseId: string;
    destinationWarehouseId: string;
    assignedToUserId: string | null;
    estimatedTransitDays: number | null;
    estimatedTransferCost: { toNumber(): number } | number | null;
    requestedAt: Date;
    expectedArrivalDate: Date | null;
    approvedAt: Date | null;
    dispatchedAt: Date | null;
    receivedAt: Date | null;
    notes: string | null;
    discrepancyNotes: string | null;
    createdAt: Date;
    updatedAt: Date;
    sourceWarehouse: { code: string; name: string };
    destinationWarehouse: { code: string; name: string };
    assignedToUser: { fullName: string } | null;
    items: Array<{
      id: string;
      skuId: string;
      recommendedQty: number | null;
      requestedQty: number;
      shippedQty: number;
      receivedQty: number;
      damagedQty: number;
      discrepancyQty: number;
      discrepancyReason: string | null;
      sku: { skuCode: string; name: string };
    }>;
  }): StockTransferRecordItem {
    return {
      id: row.id,
      transferNumber: row.transferNumber,
      status: row.status,
      isAdvisoryOnly: row.isAdvisoryOnly,
      advisoryNotice:
        "Advisory tracking workflow only — physical warehouse transfers and carrier dispatches are never executed automatically.",
      sourceRecommendationId: row.sourceRecommendationId,
      sourceWarehouseId: row.sourceWarehouseId,
      sourceWarehouseCode: row.sourceWarehouse.code,
      sourceWarehouseName: row.sourceWarehouse.name,
      destinationWarehouseId: row.destinationWarehouseId,
      destinationWarehouseCode: row.destinationWarehouse.code,
      destinationWarehouseName: row.destinationWarehouse.name,
      assignedToUserId: row.assignedToUserId,
      assignedToName: row.assignedToUser?.fullName ?? null,
      estimatedTransitDays: row.estimatedTransitDays,
      estimatedTransferCost: toNum(row.estimatedTransferCost),
      requestedAt: row.requestedAt.toISOString(),
      expectedArrivalDate: row.expectedArrivalDate
        ? row.expectedArrivalDate.toISOString().slice(0, 10)
        : null,
      approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
      dispatchedAt: row.dispatchedAt ? row.dispatchedAt.toISOString() : null,
      receivedAt: row.receivedAt ? row.receivedAt.toISOString() : null,
      notes: row.notes,
      discrepancyNotes: row.discrepancyNotes,
      items: row.items.map((i) => ({
        id: i.id,
        skuId: i.skuId,
        skuCode: i.sku.skuCode,
        skuName: i.sku.name,
        recommendedQty: i.recommendedQty,
        requestedQty: i.requestedQty,
        shippedQty: i.shippedQty,
        receivedQty: i.receivedQty,
        damagedQty: i.damagedQty,
        discrepancyQty: i.discrepancyQty,
        discrepancyReason: i.discrepancyReason,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listTransfers(
    authContext: AuthenticatedContext,
    query: TransferListQueryDto,
  ): Promise<PaginatedResult<StockTransferRecordItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.warehouseId
        ? {
            OR: [
              { sourceWarehouseId: query.warehouseId },
              { destinationWarehouseId: query.warehouseId },
            ],
          }
        : {}),
      ...(search
        ? {
            OR: [
              {
                transferNumber: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                items: {
                  some: {
                    sku: {
                      skuCode: { contains: search, mode: "insensitive" as const },
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.stockTransfer.count({ where }),
      prisma.stockTransfer.findMany({
        where,
        include: this.transferInclude,
        orderBy: [{ createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => this.serializeTransfer(r)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getTransfer(
    authContext: AuthenticatedContext,
    transferId: string,
  ): Promise<StockTransferRecordItem> {
    const prisma = this.prismaService.getClient();
    const row = await prisma.stockTransfer.findFirst({
      where: { id: transferId, organizationId: authContext.organizationId },
      include: this.transferInclude,
    });
    if (!row) {
      throw new NotFoundException(
        "Stock transfer not found in this organization.",
      );
    }
    return this.serializeTransfer(row);
  }

  async markDispatched(
    authContext: AuthenticatedContext,
    transferId: string,
    dto: DispatchTransferDto,
    meta: RequestMeta,
  ): Promise<StockTransferRecordItem> {
    const prisma = this.prismaService.getClient();
    const transfer = await prisma.stockTransfer.findFirst({
      where: { id: transferId, organizationId: authContext.organizationId },
      include: { items: true },
    });
    if (!transfer) {
      throw new NotFoundException(
        "Stock transfer not found in this organization.",
      );
    }
    if (!["DRAFT", "RECOMMENDED", "APPROVED"].includes(transfer.status)) {
      throw new BadRequestException(
        `Transfer ${transfer.transferNumber} cannot be marked dispatched from status ${transfer.status}.`,
      );
    }

    const line = transfer.items[0];
    if (!line) {
      throw new BadRequestException("Transfer has no SKU line item.");
    }
    const shippedQty = dto.shippedQty ?? line.requestedQty;
    if (shippedQty > line.requestedQty) {
      throw new BadRequestException(
        `Dispatched quantity (${String(shippedQty)}) cannot exceed approved requested quantity (${String(line.requestedQty)}).`,
      );
    }

    const now = new Date();
    const expectedArrival = dto.expectedArrivalDate
      ? new Date(dto.expectedArrivalDate)
      : transfer.expectedArrivalDate ??
        (transfer.estimatedTransitDays !== null
          ? addDays(now, transfer.estimatedTransitDays)
          : null);

    await prisma.$transaction(async (tx) => {
      await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: "IN_TRANSIT",
          dispatchedByUserId: authContext.userId,
          dispatchedAt: now,
          expectedArrivalDate: expectedArrival,
          notes: dto.notes?.trim() ?? transfer.notes,
        },
      });
      await tx.stockTransferItem.update({
        where: { id: line.id },
        data: { shippedQty },
      });
      if (shippedQty > 0) {
        await tx.inventoryMovement.create({
          data: {
            organizationId: authContext.organizationId,
            skuId: line.skuId,
            warehouseId: transfer.sourceWarehouseId,
            movementType: "TRANSFER_OUT",
            quantityDelta: -shippedQty,
            occurredAt: now,
            referenceType: "STOCK_TRANSFER_DISPATCH",
            referenceId: transfer.id,
            externalRef: transfer.transferNumber,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "TRANSFER_MARKED_DISPATCHED",
          entityType: "StockTransfer",
          entityId: transfer.id,
          metadataJson: {
            transferNumber: transfer.transferNumber,
            shippedQty,
            advisoryOnly: true,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    if (transfer.sourceRecommendationId) {
      await syncExecutionOutcomes({
        prisma,
        organizationId: authContext.organizationId,
        recommendationIds: [transfer.sourceRecommendationId],
      });
    }

    return this.getTransfer(authContext, transfer.id);
  }

  async recordReceipt(
    authContext: AuthenticatedContext,
    transferId: string,
    dto: RecordTransferReceiptDto,
    meta: RequestMeta,
  ): Promise<StockTransferRecordItem> {
    const prisma = this.prismaService.getClient();
    const transfer = await prisma.stockTransfer.findFirst({
      where: { id: transferId, organizationId: authContext.organizationId },
      include: { items: true },
    });
    if (!transfer) {
      throw new NotFoundException(
        "Stock transfer not found in this organization.",
      );
    }
    if (!["IN_TRANSIT", "PARTIALLY_RECEIVED"].includes(transfer.status)) {
      throw new BadRequestException(
        `Cannot record receipt while transfer is in status ${transfer.status}.`,
      );
    }

    const line = transfer.items[0];
    if (!line) {
      throw new BadRequestException("Transfer has no SKU line item.");
    }

    const damagedQty = dto.damagedQty ?? 0;
    const totalAccounted = line.receivedQty + dto.receivedQty + line.damagedQty + damagedQty;
    const newReceived = line.receivedQty + dto.receivedQty;
    const newDamaged = line.damagedQty + damagedQty;
    const shortfall = Math.max(0, line.shippedQty - newReceived);

    const hasDiscrepancy =
      newDamaged > 0 || Boolean(dto.discrepancyReason?.trim());

    const nextStatus = hasDiscrepancy
      ? "DISCREPANCY"
      : totalAccounted >= line.shippedQty
        ? "RECEIVED"
        : "PARTIALLY_RECEIVED";

    const now = new Date();
    const actualDelayDays = transfer.expectedArrivalDate
      ? Math.round(
          (now.getTime() - transfer.expectedArrivalDate.getTime()) / 86_400_000,
        )
      : null;

    await prisma.$transaction(async (tx) => {
      await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: nextStatus,
          receivedByUserId: authContext.userId,
          receivedAt: now,
          ...(actualDelayDays !== null ? { actualDelayDays } : {}),
          notes: dto.notes?.trim() ?? transfer.notes,
          discrepancyNotes:
            dto.discrepancyReason?.trim() ?? transfer.discrepancyNotes,
        },
      });
      await tx.stockTransferItem.update({
        where: { id: line.id },
        data: {
          receivedQty: newReceived,
          damagedQty: newDamaged,
          discrepancyQty: hasDiscrepancy ? shortfall : 0,
          discrepancyReason:
            dto.discrepancyReason?.trim() ?? line.discrepancyReason,
        },
      });
      if (dto.receivedQty > 0) {
        await tx.inventoryMovement.create({
          data: {
            organizationId: authContext.organizationId,
            skuId: line.skuId,
            warehouseId: transfer.destinationWarehouseId,
            movementType: "TRANSFER_IN",
            quantityDelta: dto.receivedQty,
            occurredAt: now,
            referenceType: "STOCK_TRANSFER_RECEIPT",
            referenceId: transfer.id,
            externalRef: transfer.transferNumber,
          },
        });
      }
      if (damagedQty > 0) {
        await tx.inventoryMovement.create({
          data: {
            organizationId: authContext.organizationId,
            skuId: line.skuId,
            warehouseId: transfer.destinationWarehouseId,
            movementType: "DAMAGE",
            quantityDelta: damagedQty,
            occurredAt: now,
            referenceType: "STOCK_TRANSFER_RECEIPT_DAMAGE",
            referenceId: transfer.id,
            externalRef: transfer.transferNumber,
          },
        });
      }
      if (nextStatus === "RECEIVED" && transfer.sourceRecommendationId) {
        await tx.recommendation.update({
          where: { id: transfer.sourceRecommendationId },
          data: {
            lifecycleStatus: "COMPLETED",
            completedByUserId: authContext.userId,
            completedAt: now,
            completionNote: `Transfer ${transfer.transferNumber} received at destination.`,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "TRANSFER_RECEIPT_RECORDED",
          entityType: "StockTransfer",
          entityId: transfer.id,
          metadataJson: {
            transferNumber: transfer.transferNumber,
            receivedQtyAdded: dto.receivedQty,
            damagedQtyAdded: damagedQty,
            nextStatus,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    if (transfer.sourceRecommendationId) {
      await syncExecutionOutcomes({
        prisma,
        organizationId: authContext.organizationId,
        recommendationIds: [transfer.sourceRecommendationId],
        asOfDate: now,
      });
    }

    return this.getTransfer(authContext, transfer.id);
  }

  async recordDiscrepancy(
    authContext: AuthenticatedContext,
    transferId: string,
    dto: RecordTransferDiscrepancyDto,
    meta: RequestMeta,
  ): Promise<StockTransferRecordItem> {
    const prisma = this.prismaService.getClient();
    const transfer = await prisma.stockTransfer.findFirst({
      where: { id: transferId, organizationId: authContext.organizationId },
      include: { items: true },
    });
    if (!transfer) {
      throw new NotFoundException(
        "Stock transfer not found in this organization.",
      );
    }
    if (
      !["IN_TRANSIT", "PARTIALLY_RECEIVED", "RECEIVED", "DISCREPANCY"].includes(
        transfer.status,
      )
    ) {
      throw new BadRequestException(
        `Cannot record discrepancy for transfer in status ${transfer.status}.`,
      );
    }

    const line = transfer.items[0];
    if (!line) {
      throw new BadRequestException("Transfer has no SKU line item.");
    }

    await prisma.$transaction(async (tx) => {
      await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: "DISCREPANCY",
          discrepancyNotes: dto.discrepancyReason.trim(),
        },
      });
      await tx.stockTransferItem.update({
        where: { id: line.id },
        data: {
          discrepancyQty: dto.discrepancyQty,
          damagedQty: dto.damagedQty ?? line.damagedQty,
          discrepancyReason: dto.discrepancyReason.trim(),
        },
      });
      await tx.inventoryAlert.create({
        data: {
          organizationId: authContext.organizationId,
          alertType: "TRANSFER_DISCREPANCY",
          severity: "HIGH",
          status: "OPEN",
          skuId: line.skuId,
          warehouseId: transfer.destinationWarehouseId,
          message: `Discrepancy recorded on ${transfer.transferNumber} (${String(dto.discrepancyQty)} units): ${dto.discrepancyReason.trim()}`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "TRANSFER_DISCREPANCY_RECORDED",
          entityType: "StockTransfer",
          entityId: transfer.id,
          metadataJson: {
            transferNumber: transfer.transferNumber,
            discrepancyQty: dto.discrepancyQty,
            damagedQty: dto.damagedQty ?? 0,
            reason: dto.discrepancyReason.trim(),
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    if (transfer.sourceRecommendationId) {
      await syncExecutionOutcomes({
        prisma,
        organizationId: authContext.organizationId,
        recommendationIds: [transfer.sourceRecommendationId],
      });
    }

    return this.getTransfer(authContext, transfer.id);
  }

  async cancelTransfer(
    authContext: AuthenticatedContext,
    transferId: string,
    dto: CancelTransferDto,
    meta: RequestMeta,
  ): Promise<StockTransferRecordItem> {
    const prisma = this.prismaService.getClient();
    const transfer = await prisma.stockTransfer.findFirst({
      where: { id: transferId, organizationId: authContext.organizationId },
    });
    if (!transfer) {
      throw new NotFoundException(
        "Stock transfer not found in this organization.",
      );
    }
    if (!["DRAFT", "RECOMMENDED", "APPROVED"].includes(transfer.status)) {
      throw new BadRequestException(
        `Cannot cancel stock transfer after dispatch or completion (status: ${transfer.status}).`,
      );
    }

    const reason = dto.reason?.trim() || "Cancelled by user";
    await prisma.$transaction(async (tx) => {
      await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: "CANCELLED",
          cancellationReason: reason,
        },
      });
      if (transfer.sourceRecommendationId) {
        await tx.recommendation.update({
          where: { id: transfer.sourceRecommendationId },
          data: { lifecycleStatus: "EXPIRED", expiresAt: new Date() },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "TRANSFER_CANCELLED",
          entityType: "StockTransfer",
          entityId: transfer.id,
          metadataJson: {
            transferNumber: transfer.transferNumber,
            reason,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    if (transfer.sourceRecommendationId) {
      await syncExecutionOutcomes({
        prisma,
        organizationId: authContext.organizationId,
        recommendationIds: [transfer.sourceRecommendationId],
      });
    }

    return this.getTransfer(authContext, transfer.id);
  }
}
