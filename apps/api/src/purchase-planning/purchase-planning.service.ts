import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { runPurchasePlanningAnalysis } from "@aii/database/purchase-planning";
import { syncExecutionOutcomes } from "@aii/database/outcomes";
import {
  evaluateSupplierPurchaseOption,
  type PaginatedResult,
  type PoWorkflowStage,
  type PurchaseOrderLifecycleItem,
  type PurchasePlanRecommendationItem,
  type SupplierComparisonCandidate,
  type TransferWorkflowStatus,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  ApprovePurchaseDto,
  CancelPoDto,
  ChangePurchaseSupplierDto,
  ConfirmPoDto,
  CreatePoDraftDto,
  DispatchPoDto,
  EditPurchaseQtyDto,
  MarkPoRaisedDto,
  PurchaseOrderQueryDto,
  PurchaseRecommendationQueryDto,
  PurchaseReviewDto,
  RecordPoReceiptDto,
  RejectPurchaseDto,
  RunPurchasePlanningDto,
} from "./purchase-planning.dto.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

@Injectable()
export class PurchasePlanningService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async runAnalysis(
    authContext: AuthenticatedContext,
    dto: RunPurchasePlanningDto,
  ) {
    const prisma = this.prismaService.getClient();
    return runPurchasePlanningAnalysis({
      prisma,
      organizationId: authContext.organizationId,
      triggeredByUserId: authContext.userId,
      asOfDate: dto.asOfDate ? new Date(dto.asOfDate) : new Date(),
    });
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
    supplier: { select: { code: true, name: true } },
    purchaseOrder: { select: { poNumber: true } },
    evidences: { take: 1, orderBy: { createdAt: "desc" as const } },
    actions: {
      orderBy: { actedAt: "desc" as const },
      include: { actorUser: { select: { fullName: true } } },
    },
  };

  private serializeRecommendation(row: {
    id: string;
    skuId: string | null;
    warehouseId: string | null;
    supplierId: string | null;
    priorityScore: { toNumber(): number } | number;
    priorityBand: PurchasePlanRecommendationItem["priorityBand"];
    confidenceStatus: PurchasePlanRecommendationItem["confidenceStatus"];
    workflowStatus: string;
    recommendedQty: number | null;
    editedQty: number | null;
    currencyCode: string;
    purchaseOrderId: string | null;
    metadataJson: unknown;
    calculatedAt: Date;
    sku: {
      skuCode: string;
      name: string;
      product: { name: string } | null;
    } | null;
    warehouse: { code: string; name: string } | null;
    supplier: { code: string; name: string } | null;
    purchaseOrder: { poNumber: string } | null;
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
  }): PurchasePlanRecommendationItem {
    const meta = (row.metadataJson ?? {}) as Record<string, unknown>;
    const recQty = row.recommendedQty ?? 0;
    const effectiveQty = row.editedQty ?? recQty;
    const unitCost =
      meta.unitCost !== undefined && meta.unitCost !== null
        ? Number(meta.unitCost)
        : null;
    const eligiblePo = Number(meta.eligibleInboundPoQty ?? 0);
    const eligibleTransfer = Number(meta.eligibleInboundTransferQty ?? 0);
    const ev = row.evidences[0];

    return {
      id: row.id,
      skuId: row.skuId ?? "",
      skuCode: row.sku?.skuCode ?? "",
      skuName: row.sku?.name ?? "",
      productName: row.sku?.product?.name ?? null,
      warehouseId: row.warehouseId ?? "",
      warehouseCode: row.warehouse?.code ?? "",
      warehouseName: row.warehouse?.name ?? "",
      supplierId: row.supplierId,
      supplierCode: row.supplier?.code ?? null,
      supplierName: row.supplier?.name ?? null,
      priorityScore: Number(toNum(row.priorityScore) ?? 0),
      priorityBand: row.priorityBand,
      confidenceStatus: row.confidenceStatus,
      workflowStatus: row.workflowStatus as TransferWorkflowStatus,
      availableQty:
        meta.availableQty !== undefined && meta.availableQty !== null
          ? Number(meta.availableQty)
          : null,
      forecastDailyDemand:
        meta.forecastDailyDemand !== undefined &&
        meta.forecastDailyDemand !== null
          ? Number(meta.forecastDailyDemand)
          : null,
      stockCoverDays:
        meta.stockCoverDays !== undefined && meta.stockCoverDays !== null
          ? Number(meta.stockCoverDays)
          : null,
      leadTimeDays:
        meta.leadTimeDays !== undefined && meta.leadTimeDays !== null
          ? Number(meta.leadTimeDays)
          : null,
      actualAvgLeadTimeDays:
        meta.actualAvgLeadTimeDays !== undefined &&
        meta.actualAvgLeadTimeDays !== null
          ? Number(meta.actualAvgLeadTimeDays)
          : null,
      delayedOpenPoCount: Number(meta.delayedOpenPoCount ?? 0),
      safetyStockQty:
        meta.safetyStockQty !== undefined && meta.safetyStockQty !== null
          ? Number(meta.safetyStockQty)
          : null,
      reorderPointQty:
        meta.reorderPointQty !== undefined && meta.reorderPointQty !== null
          ? Number(meta.reorderPointQty)
          : null,
      targetStockQty:
        meta.targetStockQty !== undefined && meta.targetStockQty !== null
          ? Number(meta.targetStockQty)
          : null,
      eligibleInboundPoQty: eligiblePo,
      eligibleInboundTransferQty: eligibleTransfer,
      totalEligibleInboundQty: eligiblePo + eligibleTransfer,
      baseNetRequirementQty: Number(meta.baseNetRequirementQty ?? 0),
      moqUnits:
        meta.moqUnits !== undefined && meta.moqUnits !== null
          ? Number(meta.moqUnits)
          : null,
      orderMultiple:
        meta.orderMultiple !== undefined && meta.orderMultiple !== null
          ? Number(meta.orderMultiple)
          : null,
      minOrderValue:
        meta.minOrderValue !== undefined && meta.minOrderValue !== null
          ? Number(meta.minOrderValue)
          : null,
      recommendedQty: recQty,
      editedQty: row.editedQty,
      effectiveQty,
      unitCost,
      currencyCode: row.currencyCode,
      estimatedPurchaseValue:
        unitCost !== null ? round2(effectiveQty * unitCost) : null,
      expectedArrivalDate:
        typeof meta.expectedArrivalDate === "string"
          ? meta.expectedArrivalDate
          : null,
      recommendedOrderByDate:
        typeof meta.recommendedOrderByDate === "string"
          ? meta.recommendedOrderByDate
          : null,
      adjustmentSteps: Array.isArray(meta.adjustmentSteps)
        ? (meta.adjustmentSteps as string[])
        : [],
      supplierCandidates: Array.isArray(meta.supplierCandidates)
        ? (meta.supplierCandidates as SupplierComparisonCandidate[])
        : [],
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
      purchaseOrderId: row.purchaseOrderId,
      purchaseOrderNumber: row.purchaseOrder?.poNumber ?? null,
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

  async listRecommendations(
    authContext: AuthenticatedContext,
    query: PurchaseRecommendationQueryDto,
  ): Promise<PaginatedResult<PurchasePlanRecommendationItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim().toLowerCase();

    const rows = await prisma.recommendation.findMany({
      where: {
        organizationId: authContext.organizationId,
        type: "PURCHASE_ORDER",
        isLatest: true,
        ...(query.workflowStatus ? { workflowStatus: query.workflowStatus } : {}),
        ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
        ...(query.supplierId ? { supplierId: query.supplierId } : {}),
      },
      include: this.recInclude,
      orderBy: [{ priorityScore: "desc" }, { createdAt: "desc" }],
    });

    let items = rows.map((r) => this.serializeRecommendation(r));
    if (search) {
      items = items.filter(
        (r) =>
          r.skuCode.toLowerCase().includes(search) ||
          r.skuName.toLowerCase().includes(search) ||
          (r.supplierName ?? "").toLowerCase().includes(search) ||
          r.warehouseCode.toLowerCase().includes(search),
      );
    }

    const total = items.length;
    return {
      items: items.slice((page - 1) * pageSize, page * pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getRecommendation(
    authContext: AuthenticatedContext,
    recommendationId: string,
  ): Promise<PurchasePlanRecommendationItem> {
    const prisma = this.prismaService.getClient();
    const row = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "PURCHASE_ORDER",
      },
      include: this.recInclude,
    });
    if (!row) {
      throw new NotFoundException(
        "Purchase recommendation not found in this organization.",
      );
    }
    return this.serializeRecommendation(row);
  }

  async reviewRecommendation(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: PurchaseReviewDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "PURCHASE_ORDER",
      },
    });
    if (!existing) {
      throw new NotFoundException(
        "Purchase recommendation not found in this organization.",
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
          note: dto.note?.trim() || "Marked in review",
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PURCHASE_RECOMMENDATION_REVIEWED",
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
    dto: EditPurchaseQtyDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "PURCHASE_ORDER",
      },
    });
    if (!existing) {
      throw new NotFoundException(
        "Purchase recommendation not found in this organization.",
      );
    }
    if (
      existing.workflowStatus === "REJECTED" ||
      existing.workflowStatus === "DRAFT_CREATED"
    ) {
      throw new BadRequestException(
        `Cannot edit quantity when status is ${existing.workflowStatus}.`,
      );
    }

    const metaObj = (existing.metadataJson ?? {}) as Record<string, unknown>;
    const unitCost =
      metaObj.unitCost !== undefined && metaObj.unitCost !== null
        ? Number(metaObj.unitCost)
        : null;
    const estVal =
      unitCost !== null ? round2(dto.editedQty * unitCost) : null;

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
          financialImpactAmount: estVal,
          metadataJson: {
            ...metaObj,
            estimatedPurchaseValue: estVal,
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
            `Edited suggested PO quantity to ${String(dto.editedQty)}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PURCHASE_RECOMMENDATION_EDITED",
          entityType: "Recommendation",
          entityId: existing.id,
          metadataJson: {
            editedQty: dto.editedQty,
            recommendedQty: existing.recommendedQty,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getRecommendation(authContext, existing.id);
  }

  async changeSupplier(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: ChangePurchaseSupplierDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "PURCHASE_ORDER",
      },
      include: { evidences: { take: 1, orderBy: { createdAt: "desc" } } },
    });
    if (!existing || !existing.skuId) {
      throw new NotFoundException(
        "Purchase recommendation not found in this organization.",
      );
    }
    if (
      existing.workflowStatus === "REJECTED" ||
      existing.workflowStatus === "DRAFT_CREATED"
    ) {
      throw new BadRequestException(
        `Cannot change supplier when status is ${existing.workflowStatus}.`,
      );
    }

    const supSku = await prisma.supplierSKU.findFirst({
      where: {
        organizationId: authContext.organizationId,
        supplierId: dto.supplierId,
        skuId: existing.skuId,
        isActive: true,
        supplier: { isActive: true },
      },
      include: {
        supplier: true,
        leadTimes: { orderBy: { effectiveFrom: "desc" }, take: 1 },
      },
    });
    if (!supSku) {
      throw new NotFoundException(
        "Active supplier mapping for this SKU not found in this organization.",
      );
    }

    const org = await prisma.organization.findUniqueOrThrow({
      where: { id: authContext.organizationId },
    });
    const metaObj = (existing.metadataJson ?? {}) as Record<string, unknown>;
    const existingCandidates = Array.isArray(metaObj.supplierCandidates)
      ? (metaObj.supplierCandidates as SupplierComparisonCandidate[])
      : [];

    let chosenCandidate = existingCandidates.find(
      (c) => c.supplierId === supSku.supplierId,
    );

    if (!chosenCandidate) {
      const lt =
        supSku.leadTimes[0]?.leadTimeDays ??
        supSku.leadTimeDays ??
        supSku.supplier.defaultLeadTimeDays ??
        null;
      chosenCandidate = evaluateSupplierPurchaseOption({
        supplierId: supSku.supplierId,
        supplierCode: supSku.supplier.code,
        supplierName: supSku.supplier.name,
        supplierSkuId: supSku.id,
        isPrimary: supSku.isPrimary,
        leadTimeDays: lt,
        actualAvgLeadTimeDays: null,
        actualReceiptSamplesCount: 0,
        delayedOpenPoCount: 0,
        unitCost: toNum(supSku.unitCost),
        currencyCode:
          supSku.currencyCode || supSku.supplier.currencyCode || org.currencyCode,
        moqUnits: supSku.moqUnits ?? supSku.supplier.defaultMoqUnits ?? null,
        orderMultiple: supSku.orderMultiple,
        minOrderValue:
          toNum(supSku.minOrderValue) ?? toNum(supSku.supplier.minOrderValue),
        availableQty:
          metaObj.availableQty !== undefined && metaObj.availableQty !== null
            ? Number(metaObj.availableQty)
            : null,
        eligibleInboundPoQty: Number(metaObj.eligibleInboundPoQty ?? 0),
        eligibleInboundTransferQty: Number(
          metaObj.eligibleInboundTransferQty ?? 0,
        ),
        forecastDailyDemand:
          metaObj.forecastDailyDemand !== undefined &&
          metaObj.forecastDailyDemand !== null
            ? Number(metaObj.forecastDailyDemand)
            : null,
        safetyStockQty:
          metaObj.safetyStockQty !== undefined && metaObj.safetyStockQty !== null
            ? Number(metaObj.safetyStockQty)
            : null,
        reviewPeriodDays: org.defaultReviewPeriodDays,
        projectedStockoutDate: null,
        asOfDate: existing.calculatedAt.toISOString(),
      });
    }

    const nextQty = chosenCandidate.suggestedQty ?? 0;

    await prisma.$transaction(async (tx) => {
      await tx.recommendation.update({
        where: { id: existing.id },
        data: {
          supplierId: supSku.supplierId,
          recommendedQty: nextQty,
          editedQty: null,
          financialImpactAmount: chosenCandidate.estimatedPurchaseValue,
          currencyCode: chosenCandidate.currencyCode,
          workflowStatus:
            existing.workflowStatus === "PROPOSED"
              ? "IN_REVIEW"
              : existing.workflowStatus,
          summary: `Purchase ${String(nextQty)} units from ${supSku.supplier.name} (Base net: ${String(chosenCandidate.baseNetRequirementQty ?? 0)})`,
          metadataJson: {
            ...metaObj,
            leadTimeDays: chosenCandidate.leadTimeDays,
            actualAvgLeadTimeDays: chosenCandidate.actualAvgLeadTimeDays,
            delayedOpenPoCount: chosenCandidate.delayedOpenPoCount,
            reorderPointQty: chosenCandidate.reorderPointQty,
            targetStockQty: chosenCandidate.targetStockQty,
            baseNetRequirementQty: chosenCandidate.baseNetRequirementQty ?? 0,
            moqUnits: chosenCandidate.moqUnits,
            orderMultiple: chosenCandidate.orderMultiple,
            minOrderValue: chosenCandidate.minOrderValue,
            unitCost: chosenCandidate.unitCost,
            estimatedPurchaseValue: chosenCandidate.estimatedPurchaseValue,
            expectedArrivalDate: chosenCandidate.expectedArrivalDate,
            recommendedOrderByDate: chosenCandidate.recommendedOrderByDate,
            adjustmentSteps: chosenCandidate.adjustmentSteps,
            warnings: chosenCandidate.warnings,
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
            `Changed supplier to ${supSku.supplier.name} (${String(nextQty)} units).`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PURCHASE_SUPPLIER_CHANGED",
          entityType: "Recommendation",
          entityId: existing.id,
          metadataJson: {
            supplierId: supSku.supplierId,
            supplierCode: supSku.supplier.code,
            recalculatedQty: nextQty,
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
    dto: ApprovePurchaseDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "PURCHASE_ORDER",
      },
    });
    if (!existing) {
      throw new NotFoundException(
        "Purchase recommendation not found in this organization.",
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
          note: dto.note?.trim() || "Approved for PO draft creation",
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PURCHASE_RECOMMENDATION_APPROVED",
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
    dto: RejectPurchaseDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "PURCHASE_ORDER",
      },
    });
    if (!existing) {
      throw new NotFoundException(
        "Purchase recommendation not found in this organization.",
      );
    }
    if (existing.workflowStatus === "DRAFT_CREATED") {
      throw new BadRequestException(
        "Cannot reject a recommendation with an existing PO draft.",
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
          action: "PURCHASE_RECOMMENDATION_REJECTED",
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

  async createPoDraft(
    authContext: AuthenticatedContext,
    recommendationId: string,
    dto: CreatePoDraftDto,
    meta: RequestMeta,
  ): Promise<PurchaseOrderLifecycleItem> {
    const prisma = this.prismaService.getClient();
    const rec = await prisma.recommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId: authContext.organizationId,
        type: "PURCHASE_ORDER",
      },
    });
    if (!rec || !rec.skuId || !rec.warehouseId) {
      throw new NotFoundException(
        "Purchase recommendation not found in this organization.",
      );
    }
    if (rec.workflowStatus === "REJECTED") {
      throw new BadRequestException(
        "Cannot create PO draft from a rejected recommendation.",
      );
    }
    if (rec.purchaseOrderId) {
      throw new BadRequestException(
        "A PO draft already exists for this recommendation.",
      );
    }
    if (!rec.supplierId) {
      throw new BadRequestException(
        "Select or map an active supplier before creating a PO draft.",
      );
    }

    const qty = rec.editedQty ?? rec.recommendedQty ?? 0;
    if (qty <= 0) {
      throw new BadRequestException("Order quantity must be greater than 0.");
    }

    const metaObj = (rec.metadataJson ?? {}) as Record<string, unknown>;
    const unitCost =
      metaObj.unitCost !== undefined && metaObj.unitCost !== null
        ? Number(metaObj.unitCost)
        : null;
    const ltDays =
      metaObj.leadTimeDays !== undefined && metaObj.leadTimeDays !== null
        ? Number(metaObj.leadTimeDays)
        : null;
    const adjNotes = Array.isArray(metaObj.adjustmentSteps)
      ? (metaObj.adjustmentSteps as string[]).join(" | ")
      : null;

    const now = new Date();
    const expectedDelivery = dto.expectedDeliveryDate
      ? new Date(dto.expectedDeliveryDate)
      : ltDays !== null
        ? addDays(now, ltDays)
        : null;

    const poNumber = `PO-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 6).toUpperCase()}`;

    const poId = await prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.create({
        data: {
          organizationId: authContext.organizationId,
          poNumber,
          supplierId: rec.supplierId!,
          destinationWarehouseId: rec.warehouseId!,
          status: "UNCONFIRMED",
          isAdvisoryOnly: true,
          workflowStage: "DRAFT",
          sourceRecommendationId: rec.id,
          assignedToUserId: authContext.userId,
          orderDate: now,
          expectedDeliveryDate: expectedDelivery,
          notes: dto.notes?.trim() || null,
        },
      });

      // Created as a sibling write rather than a nested `items: { create }`.
      // Prisma only accepts scalar foreign keys (organizationId) in the
      // *unchecked* create input; mixing a nested relation write into the same
      // call forces the checked variant, which rejects `organizationId`.
      await tx.purchaseOrderItem.create({
        data: {
          organizationId: authContext.organizationId,
          purchaseOrderId: po.id,
          skuId: rec.skuId!,
          recommendedQty: rec.originalRecommendedQty ?? rec.recommendedQty,
          approvedQty: rec.approvedQty ?? rec.editedQty ?? rec.recommendedQty,
          draftQty: qty,
          orderedQty: qty,
          unitCost,
          currencyCode: rec.currencyCode,
          adjustmentNotes: adjNotes,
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
          purchaseOrderId: po.id,
        },
      });

      await tx.recommendationAction.create({
        data: {
          organizationId: authContext.organizationId,
          recommendationId: rec.id,
          actorUserId: authContext.userId,
          status: "EXPORTED",
          note: `Created advisory PO draft ${poNumber} (${String(qty)} units, UNCONFIRMED).`,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "ADVISORY_PO_DRAFT_CREATED",
          entityType: "PurchaseOrder",
          entityId: po.id,
          metadataJson: {
            poNumber,
            recommendationId: rec.id,
            orderedQty: qty,
            isAdvisoryOnly: true,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return po.id;
    });

    if (rec.id) {
      await syncExecutionOutcomes({
        prisma,
        organizationId: authContext.organizationId,
        recommendationIds: [rec.id],
      });
    }

    return this.getPurchaseOrder(authContext, poId);
  }

  private readonly poInclude = {
    supplier: { select: { code: true, name: true, currencyCode: true } },
    destinationWarehouse: { select: { code: true, name: true } },
    items: {
      include: { sku: { select: { skuCode: true, name: true } } },
    },
    receipts: {
      orderBy: { receivedAt: "desc" as const },
    },
  };

  private serializePo(row: {
    id: string;
    poNumber: string;
    status: PurchaseOrderLifecycleItem["status"];
    workflowStage: string;
    isAdvisoryOnly: boolean;
    supplierId: string;
    destinationWarehouseId: string;
    orderDate: Date;
    expectedDeliveryDate: Date | null;
    markedRaisedAt: Date | null;
    confirmedAt: Date | null;
    dispatchedAt: Date | null;
    notes: string | null;
    supplier: { code: string; name: string; currencyCode: string };
    destinationWarehouse: { code: string; name: string };
    items: Array<{
      id: string;
      skuId: string;
      recommendedQty: number | null;
      orderedQty: number;
      receivedQty: number;
      cancelledQty: number;
      unitCost: { toNumber(): number } | number | null;
      currencyCode: string;
      adjustmentNotes: string | null;
      sku: { skuCode: string; name: string };
    }>;
    receipts: Array<{
      id: string;
      receiptNumber: string;
      acceptedQty: number;
      damagedQty: number;
      receivedAt: Date;
      notes: string | null;
    }>;
  }): PurchaseOrderLifecycleItem {
    const now = new Date();
    const totalOrderedQty = row.items.reduce((a, i) => a + i.orderedQty, 0);
    const totalReceivedQty = row.items.reduce((a, i) => a + i.receivedQty, 0);
    const totalOpenQty = row.items.reduce(
      (a, i) => a + Math.max(0, i.orderedQty - i.receivedQty - i.cancelledQty),
      0,
    );

    const hasAllCosts =
      row.items.length > 0 && row.items.every((i) => i.unitCost !== null);
    const estimatedTotalValue = hasAllCosts
      ? round2(
          row.items.reduce(
            (a, i) => a + i.orderedQty * Number(toNum(i.unitCost) ?? 0),
            0,
          ),
        )
      : null;

    const isOverdue =
      ["CONFIRMED", "PARTIALLY_RECEIVED"].includes(row.status) &&
      totalOpenQty > 0 &&
      row.expectedDeliveryDate !== null &&
      row.expectedDeliveryDate < now;

    return {
      id: row.id,
      poNumber: row.poNumber,
      status: row.status,
      workflowStage: row.workflowStage as PoWorkflowStage,
      isAdvisoryOnly: row.isAdvisoryOnly,
      advisoryNotice:
        "Advisory internal PO tracking only — orders are never transmitted automatically and only recorded receipts update on-hand stock.",
      isOverdue,
      supplierId: row.supplierId,
      supplierCode: row.supplier.code,
      supplierName: row.supplier.name,
      destinationWarehouseId: row.destinationWarehouseId,
      destinationWarehouseCode: row.destinationWarehouse.code,
      destinationWarehouseName: row.destinationWarehouse.name,
      orderDate: row.orderDate.toISOString().slice(0, 10),
      expectedDeliveryDate: row.expectedDeliveryDate
        ? row.expectedDeliveryDate.toISOString().slice(0, 10)
        : null,
      markedRaisedAt: row.markedRaisedAt
        ? row.markedRaisedAt.toISOString()
        : null,
      confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
      dispatchedAt: row.dispatchedAt ? row.dispatchedAt.toISOString() : null,
      notes: row.notes,
      totalOrderedQty,
      totalReceivedQty,
      totalOpenQty,
      estimatedTotalValue,
      currencyCode:
        row.items[0]?.currencyCode ?? row.supplier.currencyCode ?? "INR",
      items: row.items.map((i) => ({
        id: i.id,
        skuId: i.skuId,
        skuCode: i.sku.skuCode,
        skuName: i.sku.name,
        recommendedQty: i.recommendedQty,
        orderedQty: i.orderedQty,
        receivedQty: i.receivedQty,
        cancelledQty: i.cancelledQty,
        openQty: Math.max(0, i.orderedQty - i.receivedQty - i.cancelledQty),
        unitCost: toNum(i.unitCost),
        adjustmentNotes: i.adjustmentNotes,
      })),
      receipts: row.receipts.map((r) => ({
        id: r.id,
        receiptNumber: r.receiptNumber,
        acceptedQty: r.acceptedQty,
        damagedQty: r.damagedQty,
        receivedAt: r.receivedAt.toISOString(),
        notes: r.notes,
      })),
    };
  }

  async listPurchaseOrders(
    authContext: AuthenticatedContext,
    query: PurchaseOrderQueryDto,
  ): Promise<PaginatedResult<PurchaseOrderLifecycleItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const rows = await prisma.purchaseOrder.findMany({
      where: {
        organizationId: authContext.organizationId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.workflowStage ? { workflowStage: query.workflowStage } : {}),
        ...(query.supplierId ? { supplierId: query.supplierId } : {}),
        ...(query.warehouseId
          ? { destinationWarehouseId: query.warehouseId }
          : {}),
        ...(search
          ? {
              OR: [
                { poNumber: { contains: search, mode: "insensitive" as const } },
                {
                  supplier: {
                    name: { contains: search, mode: "insensitive" as const },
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
      },
      include: this.poInclude,
      orderBy: [{ createdAt: "desc" }],
    });

    let serialized = rows.map((r) => this.serializePo(r));
    if (query.overdueOnly) {
      serialized = serialized.filter((p) => p.isOverdue);
    }

    const total = serialized.length;
    return {
      items: serialized.slice((page - 1) * pageSize, page * pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getPurchaseOrder(
    authContext: AuthenticatedContext,
    poId: string,
  ): Promise<PurchaseOrderLifecycleItem> {
    const prisma = this.prismaService.getClient();
    const row = await prisma.purchaseOrder.findFirst({
      where: { id: poId, organizationId: authContext.organizationId },
      include: this.poInclude,
    });
    if (!row) {
      throw new NotFoundException(
        "Purchase order not found in this organization.",
      );
    }
    return this.serializePo(row);
  }

  async exportPoCsv(authContext: AuthenticatedContext, poId: string) {
    const po = await this.getPurchaseOrder(authContext, poId);
    const headers = [
      "advisoryStatus",
      "poNumber",
      "status",
      "workflowStage",
      "supplierCode",
      "supplierName",
      "destinationWarehouseCode",
      "skuCode",
      "skuName",
      "recommendedQty",
      "orderedQty",
      "receivedQty",
      "openQty",
      "unitCost",
      "currencyCode",
      "expectedDeliveryDate",
      "adjustmentNotes",
    ];
    const lines = [headers.join(",")];
    for (const item of po.items) {
      lines.push(
        [
          "ADVISORY_DRAFT_EXPORT_NOT_SENT_EXTERNALLY",
          po.poNumber,
          po.status,
          po.workflowStage,
          po.supplierCode,
          po.supplierName,
          po.destinationWarehouseCode,
          item.skuCode,
          item.skuName,
          item.recommendedQty ?? "",
          item.orderedQty,
          item.receivedQty,
          item.openQty,
          item.unitCost ?? "",
          po.currencyCode,
          po.expectedDeliveryDate ?? "",
          item.adjustmentNotes ?? "",
        ]
          .map(csvCell)
          .join(","),
      );
    }
    return {
      fileName: `${po.poNumber}-draft.csv`,
      csv: `${lines.join("\r\n")}\r\n`,
    };
  }

  async markPoRaised(
    authContext: AuthenticatedContext,
    poId: string,
    dto: MarkPoRaisedDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: poId, organizationId: authContext.organizationId },
    });
    if (!po) {
      throw new NotFoundException(
        "Purchase order not found in this organization.",
      );
    }
    if (po.status !== "UNCONFIRMED") {
      throw new BadRequestException(
        `Only UNCONFIRMED PO drafts can be marked raised (current status: ${po.status}).`,
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          workflowStage: "RAISED",
          markedRaisedByUserId: authContext.userId,
          markedRaisedAt: new Date(),
          notes: dto.notes?.trim() ?? po.notes,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PO_MARKED_RAISED",
          entityType: "PurchaseOrder",
          entityId: po.id,
          metadataJson: { poNumber: po.poNumber, advisoryOnly: true },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getPurchaseOrder(authContext, po.id);
  }

  async confirmPo(
    authContext: AuthenticatedContext,
    poId: string,
    dto: ConfirmPoDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: poId, organizationId: authContext.organizationId },
    });
    if (!po) {
      throw new NotFoundException(
        "Purchase order not found in this organization.",
      );
    }
    if (po.status !== "UNCONFIRMED") {
      throw new BadRequestException(
        `Cannot record confirmation while PO status is ${po.status}.`,
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          status: "CONFIRMED",
          workflowStage: "SUPPLIER_CONFIRMED",
          confirmedAt: new Date(),
          expectedDeliveryDate: dto.expectedDeliveryDate
            ? new Date(dto.expectedDeliveryDate)
            : po.expectedDeliveryDate,
          notes: dto.notes?.trim() ?? po.notes,
        },
      });
      const poItems = await tx.purchaseOrderItem.findMany({
        where: { organizationId: authContext.organizationId, purchaseOrderId: po.id },
      });
      for (const item of poItems) {
        await tx.purchaseOrderItem.update({
          where: { id: item.id },
          data: { confirmedQty: item.orderedQty },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PO_SUPPLIER_CONFIRMED",
          entityType: "PurchaseOrder",
          entityId: po.id,
          metadataJson: { poNumber: po.poNumber },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    if (po.sourceRecommendationId) {
      await syncExecutionOutcomes({
        prisma,
        organizationId: authContext.organizationId,
        recommendationIds: [po.sourceRecommendationId],
      });
    }

    return this.getPurchaseOrder(authContext, po.id);
  }

  async markPoDispatched(
    authContext: AuthenticatedContext,
    poId: string,
    dto: DispatchPoDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: poId, organizationId: authContext.organizationId },
    });
    if (!po) {
      throw new NotFoundException(
        "Purchase order not found in this organization.",
      );
    }
    if (!["CONFIRMED", "PARTIALLY_RECEIVED"].includes(po.status)) {
      throw new BadRequestException(
        `Only CONFIRMED or PARTIALLY_RECEIVED POs can be marked dispatched (current status: ${po.status}).`,
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          workflowStage: "DISPATCHED",
          dispatchedAt: new Date(),
          expectedDeliveryDate: dto.expectedDeliveryDate
            ? new Date(dto.expectedDeliveryDate)
            : po.expectedDeliveryDate,
          notes: dto.notes?.trim() ?? po.notes,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PO_SUPPLIER_DISPATCHED",
          entityType: "PurchaseOrder",
          entityId: po.id,
          metadataJson: { poNumber: po.poNumber },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getPurchaseOrder(authContext, po.id);
  }

  async recordPoReceipt(
    authContext: AuthenticatedContext,
    poId: string,
    dto: RecordPoReceiptDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: poId, organizationId: authContext.organizationId },
      include: { items: true },
    });
    if (!po) {
      throw new NotFoundException(
        "Purchase order not found in this organization.",
      );
    }
    if (!["CONFIRMED", "PARTIALLY_RECEIVED"].includes(po.status)) {
      throw new BadRequestException(
        `Cannot record goods receipt for PO in status ${po.status}. Confirm the PO first.`,
      );
    }

    const damagedQty = dto.damagedQty ?? 0;
    if (dto.acceptedQty + damagedQty <= 0) {
      throw new BadRequestException(
        "Accepted or damaged quantity must be greater than 0.",
      );
    }

    const line = dto.purchaseOrderItemId
      ? po.items.find((i) => i.id === dto.purchaseOrderItemId)
      : po.items.length === 1
        ? po.items[0]
        : null;
    if (!line) {
      throw new NotFoundException("Purchase order line item not found.");
    }

    const remainingOpen = Math.max(
      0,
      line.orderedQty - line.receivedQty - line.cancelledQty,
    );
    if (dto.acceptedQty > remainingOpen) {
      throw new BadRequestException(
        `Accepted receipt quantity (${String(dto.acceptedQty)}) exceeds open balance (${String(remainingOpen)}).`,
      );
    }

    const dupGrn = await prisma.purchaseOrderReceipt.findUnique({
      where: {
        organizationId_receiptNumber_purchaseOrderItemId: {
          organizationId: authContext.organizationId,
          receiptNumber: dto.receiptNumber.trim(),
          purchaseOrderItemId: line.id,
        },
      },
    });
    if (dupGrn) {
      throw new ConflictException(
        `Receipt number "${dto.receiptNumber.trim()}" already exists for this PO line (duplicate inbound prevented).`,
      );
    }

    const receivedAt = dto.receivedAt ? new Date(dto.receivedAt) : new Date();

    await prisma.$transaction(async (tx) => {
      const receipt = await tx.purchaseOrderReceipt.create({
        data: {
          organizationId: authContext.organizationId,
          purchaseOrderId: po.id,
          purchaseOrderItemId: line.id,
          warehouseId: po.destinationWarehouseId,
          receivedByUserId: authContext.userId,
          receiptNumber: dto.receiptNumber.trim(),
          acceptedQty: dto.acceptedQty,
          damagedQty,
          notes: dto.notes?.trim() || null,
          receivedAt,
        },
      });

      await tx.purchaseOrderItem.update({
        where: { id: line.id },
        data: {
          receivedQty: { increment: dto.acceptedQty },
          lineStatus:
            line.receivedQty + dto.acceptedQty + line.cancelledQty >=
            line.orderedQty
              ? "FULLY_RECEIVED"
              : "PARTIALLY_RECEIVED",
        },
      });

      const updatedLines = await tx.purchaseOrderItem.findMany({
        where: { organizationId: authContext.organizationId, purchaseOrderId: po.id },
      });
      const allReceived = updatedLines.every(
        (l) => l.receivedQty + l.cancelledQty >= l.orderedQty,
      );

      const delayDays = po.expectedDeliveryDate
        ? Math.round(
            (receivedAt.getTime() - po.expectedDeliveryDate.getTime()) /
              86_400_000,
          )
        : null;

      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          status: allReceived ? "FULLY_RECEIVED" : "PARTIALLY_RECEIVED",
          workflowStage: allReceived ? "FULLY_RECEIVED" : "PARTIALLY_RECEIVED",
          actualFirstReceiptAt: po.actualFirstReceiptAt ?? receivedAt,
          ...(allReceived ? { actualFinalReceiptAt: receivedAt } : {}),
          ...(delayDays !== null ? { supplierDelayDays: delayDays } : {}),
        },
      });

      if (allReceived && po.sourceRecommendationId) {
        await tx.recommendation.update({
          where: { id: po.sourceRecommendationId },
          data: {
            lifecycleStatus: "COMPLETED",
            completedByUserId: authContext.userId,
            completedAt: receivedAt,
            completionNote: `PO ${po.poNumber} fully received via GRN ${dto.receiptNumber.trim()}.`,
          },
        });
      }

      // Strictly ONLY receipt records add accepted goods to destination available/on-hand movements
      if (dto.acceptedQty > 0) {
        await tx.inventoryMovement.create({
          data: {
            organizationId: authContext.organizationId,
            skuId: line.skuId,
            warehouseId: po.destinationWarehouseId,
            movementType: "RECEIPT",
            quantityDelta: dto.acceptedQty,
            occurredAt: receivedAt,
            referenceType: "PURCHASE_ORDER_RECEIPT",
            referenceId: receipt.id,
            externalRef: dto.receiptNumber.trim(),
          },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: allReceived ? "PO_FINAL_RECEIPT_RECORDED" : "PO_PARTIAL_RECEIPT_RECORDED",
          entityType: "PurchaseOrderReceipt",
          entityId: receipt.id,
          metadataJson: {
            poNumber: po.poNumber,
            receiptNumber: receipt.receiptNumber,
            acceptedQty: dto.acceptedQty,
            damagedQty,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    if (po.sourceRecommendationId) {
      await syncExecutionOutcomes({
        prisma,
        organizationId: authContext.organizationId,
        recommendationIds: [po.sourceRecommendationId],
        asOfDate: receivedAt,
      });
    }

    return this.getPurchaseOrder(authContext, po.id);
  }

  async cancelPo(
    authContext: AuthenticatedContext,
    poId: string,
    dto: CancelPoDto,
    meta: RequestMeta,
  ) {
    const prisma = this.prismaService.getClient();
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: poId, organizationId: authContext.organizationId },
      include: { items: true },
    });
    if (!po) {
      throw new NotFoundException(
        "Purchase order not found in this organization.",
      );
    }
    if (po.status === "FULLY_RECEIVED" || po.status === "CANCELLED") {
      throw new BadRequestException(
        `Cannot cancel PO in status ${po.status}.`,
      );
    }

    await prisma.$transaction(async (tx) => {
      for (const item of po.items) {
        const rem = Math.max(0, item.orderedQty - item.receivedQty);
        await tx.purchaseOrderItem.update({
          where: { id: item.id },
          data: { cancelledQty: rem, lineStatus: "CANCELLED" },
        });
      }

      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          status: "CANCELLED",
          workflowStage: "CANCELLED",
          cancellationReason: dto.notes?.trim() ?? "Cancelled by user",
          notes: dto.notes?.trim() ?? po.notes,
        },
      });

      if (po.sourceRecommendationId) {
        await tx.recommendation.update({
          where: { id: po.sourceRecommendationId },
          data: { lifecycleStatus: "EXPIRED", expiresAt: new Date() },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PO_CANCELLED",
          entityType: "PurchaseOrder",
          entityId: po.id,
          metadataJson: { poNumber: po.poNumber },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    if (po.sourceRecommendationId) {
      await syncExecutionOutcomes({
        prisma,
        organizationId: authContext.organizationId,
        recommendationIds: [po.sourceRecommendationId],
      });
    }

    return this.getPurchaseOrder(authContext, po.id);
  }
}
