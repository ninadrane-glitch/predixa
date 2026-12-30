import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  reconcileOrganizationInventory,
  reprocessImportJobWithAliases,
  suggestSkuAliasCandidates,
} from "@aii/database/reconciliation";
import {
  classifyAliasConfidence,
  type ConflictCandidateObservation,
  type PaginatedResult,
  type RawImportRecordItem,
  type ReconciledPositionItem,
  type RecommendationProvenance,
  type ReconciliationConflictItem,
  type ReconciliationRunSummary,
  type SkuAliasItem,
  type SourceOwnershipRuleItem,
  type SourceSystemOption,
  type SourceSystemType,
  type WarehouseAliasItem,
} from "@aii/shared";
import { validateTimezoneOrThrow } from "../auth/auth.service.js";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  AliasListQueryDto,
  ConflictListQueryDto,
  CreateSkuAliasDto,
  CreateSourceSystemDto,
  CreateWarehouseAliasDto,
  PositionListQueryDto,
  RawRecordListQueryDto,
  ReconciliationRunDto,
  ResolveConflictDto,
  UpdateSkuAliasDto,
  UpdateWarehouseAliasDto,
  UpsertSourceOwnershipRuleDto,
} from "./reconciliation.dto.js";

function serializeSkuAlias(row: {
  id: string;
  skuId: string | null;
  aliasCode: string;
  externalName: string | null;
  sourceSystemId: string | null;
  channel: string | null;
  status: SkuAliasItem["status"];
  mappingMethod: SkuAliasItem["mappingMethod"];
  confidence: SkuAliasItem["confidence"];
  confidenceScore: { toNumber(): number } | number | null;
  notes: string | null;
  confirmedAt: Date | null;
  updatedAt: Date;
  createdAt: Date;
  sku: { skuCode: string; name: string } | null;
  sourceSystem: { code: string; name: string; type: SourceSystemType } | null;
}): SkuAliasItem {
  return {
    id: row.id,
    skuId: row.skuId,
    internalSkuCode: row.sku?.skuCode ?? null,
    internalSkuName: row.sku?.name ?? null,
    externalCode: row.aliasCode,
    externalName: row.externalName,
    sourceSystemId: row.sourceSystemId,
    sourceSystemCode: row.sourceSystem?.code ?? null,
    sourceSystemName: row.sourceSystem?.name ?? null,
    sourceSystemType: row.sourceSystem?.type ?? null,
    channel: row.channel,
    status: row.status,
    mappingMethod: row.mappingMethod,
    confidence: row.confidence,
    confidenceScore:
      row.confidenceScore === null
        ? null
        : typeof row.confidenceScore === "number"
          ? row.confidenceScore
          : row.confidenceScore.toNumber(),
    notes: row.notes,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeWarehouseAlias(row: {
  id: string;
  warehouseId: string | null;
  externalCode: string;
  externalName: string | null;
  sourceSystemId: string | null;
  status: WarehouseAliasItem["status"];
  mappingMethod: WarehouseAliasItem["mappingMethod"];
  confidence: WarehouseAliasItem["confidence"];
  confidenceScore: { toNumber(): number } | number | null;
  notes: string | null;
  confirmedAt: Date | null;
  updatedAt: Date;
  createdAt: Date;
  warehouse: { code: string; name: string } | null;
  sourceSystem: { code: string; name: string; type: SourceSystemType } | null;
}): WarehouseAliasItem {
  return {
    id: row.id,
    warehouseId: row.warehouseId,
    internalWarehouseCode: row.warehouse?.code ?? null,
    internalWarehouseName: row.warehouse?.name ?? null,
    externalCode: row.externalCode,
    externalName: row.externalName,
    sourceSystemId: row.sourceSystemId,
    sourceSystemCode: row.sourceSystem?.code ?? null,
    sourceSystemName: row.sourceSystem?.name ?? null,
    sourceSystemType: row.sourceSystem?.type ?? null,
    status: row.status,
    mappingMethod: row.mappingMethod,
    confidence: row.confidence,
    confidenceScore:
      row.confidenceScore === null
        ? null
        : typeof row.confidenceScore === "number"
          ? row.confidenceScore
          : row.confidenceScore.toNumber(),
    notes: row.notes,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeRule(row: {
  id: string;
  sourceSystemId: string;
  warehouseId: string | null;
  scopeKey: string;
  datasetType: SourceOwnershipRuleItem["datasetType"];
  priority: number;
  isPrimary: boolean;
  reportGranularity: SourceOwnershipRuleItem["reportGranularity"];
  quantityFieldMeaning: SourceOwnershipRuleItem["quantityFieldMeaning"];
  snapshotTimezone: string;
  dateInterpretation: SourceOwnershipRuleItem["dateInterpretation"];
  includesReservedQty: boolean;
  includesBlockedQty: boolean;
  includesDamagedQty: boolean;
  includesInTransitQty: boolean;
  poolRelationship: SourceOwnershipRuleItem["poolRelationship"];
  relatedSourceSystemId: string | null;
  autoResolveConflicts: boolean;
  isActive: boolean;
  notes: string | null;
  updatedAt: Date;
  createdAt: Date;
  sourceSystem: { code: string; name: string; type: SourceSystemType };
  warehouse: { code: string; name: string } | null;
  relatedSourceSystem: { code: string } | null;
}): SourceOwnershipRuleItem {
  return {
    id: row.id,
    sourceSystemId: row.sourceSystemId,
    sourceSystemCode: row.sourceSystem.code,
    sourceSystemName: row.sourceSystem.name,
    sourceSystemType: row.sourceSystem.type,
    warehouseId: row.warehouseId,
    warehouseCode: row.warehouse?.code ?? null,
    warehouseName: row.warehouse?.name ?? null,
    scopeKey: row.scopeKey,
    datasetType: row.datasetType,
    priority: row.priority,
    isPrimary: row.isPrimary,
    reportGranularity: row.reportGranularity,
    quantityFieldMeaning: row.quantityFieldMeaning,
    snapshotTimezone: row.snapshotTimezone,
    dateInterpretation: row.dateInterpretation,
    includesReservedQty: row.includesReservedQty,
    includesBlockedQty: row.includesBlockedQty,
    includesDamagedQty: row.includesDamagedQty,
    includesInTransitQty: row.includesInTransitQty,
    poolRelationship: row.poolRelationship,
    relatedSourceSystemId: row.relatedSourceSystemId,
    relatedSourceSystemCode: row.relatedSourceSystem?.code ?? null,
    autoResolveConflicts: row.autoResolveConflicts,
    isActive: row.isActive,
    notes: row.notes,
    updatedAt: row.updatedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class ReconciliationService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async listSourceSystems(
    authContext: AuthenticatedContext,
  ): Promise<SourceSystemOption[]> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.sourceSystem.findMany({
      where: { organizationId: authContext.organizationId },
      orderBy: [{ name: "asc" }],
      select: { id: true, code: true, name: true, type: true, isActive: true },
    });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      type: r.type,
      isActive: r.isActive,
    }));
  }

  async createSourceSystem(
    authContext: AuthenticatedContext,
    dto: CreateSourceSystemDto,
    meta: RequestMeta,
  ): Promise<SourceSystemOption> {
    const prisma = this.prismaService.getClient();
    const code = dto.code
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]+/g, "_");
    const name = dto.name.trim();

    const existing = await prisma.sourceSystem.findUnique({
      where: {
        organizationId_code: { organizationId: authContext.organizationId, code },
      },
    });
    if (existing) {
      throw new ConflictException(`Source system code "${code}" already exists.`);
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.sourceSystem.create({
        data: {
          organizationId: authContext.organizationId,
          code,
          name,
          type: dto.type,
          isActive: true,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SOURCE_SYSTEM_CREATED",
          entityType: "SourceSystem",
          entityId: row.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: { code: row.code, name: row.name, type: row.type },
        },
      });
      return row;
    });

    return {
      id: created.id,
      code: created.code,
      name: created.name,
      type: created.type,
      isActive: created.isActive,
    };
  }

  async listSkuAliases(
    authContext: AuthenticatedContext,
    query: AliasListQueryDto,
  ): Promise<PaginatedResult<SkuAliasItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.sourceSystemId ? { sourceSystemId: query.sourceSystemId } : {}),
      ...(search
        ? {
            OR: [
              { aliasCode: { contains: search, mode: "insensitive" as const } },
              {
                externalName: { contains: search, mode: "insensitive" as const },
              },
              {
                sku: {
                  skuCode: { contains: search, mode: "insensitive" as const },
                },
              },
              {
                sku: {
                  name: { contains: search, mode: "insensitive" as const },
                },
              },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.sKUAlias.count({ where }),
      prisma.sKUAlias.findMany({
        where,
        include: {
          sku: { select: { skuCode: true, name: true } },
          sourceSystem: { select: { code: true, name: true, type: true } },
        },
        orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map(serializeSkuAlias),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async createSkuAlias(
    authContext: AuthenticatedContext,
    dto: CreateSkuAliasDto,
    meta: RequestMeta,
  ): Promise<SkuAliasItem> {
    const prisma = this.prismaService.getClient();
    const status = dto.status ?? "CONFIRMED";
    if (status === "CONFIRMED" && !dto.skuId) {
      throw new BadRequestException(
        "Confirmed SKU aliases must reference an internal SKU.",
      );
    }

    if (dto.skuId) {
      const sku = await prisma.sKU.findFirst({
        where: { id: dto.skuId, organizationId: authContext.organizationId },
        select: { id: true },
      });
      if (!sku) {
        throw new NotFoundException("Internal SKU not found in this organization.");
      }
    }

    if (dto.sourceSystemId) {
      const ss = await prisma.sourceSystem.findFirst({
        where: {
          id: dto.sourceSystemId,
          organizationId: authContext.organizationId,
        },
        select: { id: true },
      });
      if (!ss) {
        throw new NotFoundException(
          "Source system not found in this organization.",
        );
      }
    }

    const aliasCode = dto.externalCode.trim().toUpperCase();
    const sourceScopeKey = dto.sourceSystemId ?? "GLOBAL";

    const existing = await prisma.sKUAlias.findUnique({
      where: {
        organizationId_sourceScopeKey_aliasCode: {
          organizationId: authContext.organizationId,
          sourceScopeKey,
          aliasCode,
        },
      },
    });
    if (existing) {
      throw new ConflictException(
        `SKU alias "${aliasCode}" already exists for this source scope.`,
      );
    }

    const method = dto.mappingMethod ?? "MANUAL";
    const confidence = classifyAliasConfidence(method, null);

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.sKUAlias.create({
        data: {
          organizationId: authContext.organizationId,
          skuId: dto.skuId ?? null,
          sourceSystemId: dto.sourceSystemId ?? null,
          sourceScopeKey,
          aliasCode,
          externalName: dto.externalName?.trim() || null,
          channel: dto.channel?.trim().toUpperCase() || null,
          status,
          mappingMethod: method,
          confidence: status === "CONFIRMED" ? "HIGH" : confidence,
          confidenceScore: status === "CONFIRMED" ? 1 : null,
          notes: dto.notes?.trim() || null,
          confirmedByUserId:
            status === "CONFIRMED" ? authContext.userId : null,
          confirmedAt: status === "CONFIRMED" ? new Date() : null,
        },
        include: {
          sku: { select: { skuCode: true, name: true } },
          sourceSystem: { select: { code: true, name: true, type: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SKU_ALIAS_CREATED",
          entityType: "SKUAlias",
          entityId: row.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            externalCode: row.aliasCode,
            skuId: row.skuId,
            status: row.status,
            sourceSystemId: row.sourceSystemId,
          },
        },
      });

      return row;
    });

    return serializeSkuAlias(created);
  }

  async updateSkuAlias(
    authContext: AuthenticatedContext,
    id: string,
    dto: UpdateSkuAliasDto,
    meta: RequestMeta,
  ): Promise<SkuAliasItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.sKUAlias.findFirst({
      where: { id, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("SKU alias mapping not found.");
    }

    const nextSkuId =
      dto.skuId !== undefined ? dto.skuId : existing.skuId;
    if (dto.status === "CONFIRMED" && !nextSkuId) {
      throw new BadRequestException(
        "Select an internal SKU before confirming this alias mapping.",
      );
    }

    if (nextSkuId) {
      const sku = await prisma.sKU.findFirst({
        where: { id: nextSkuId, organizationId: authContext.organizationId },
        select: { id: true },
      });
      if (!sku) {
        throw new NotFoundException("Internal SKU not found in this organization.");
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.sKUAlias.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: existing.id,
          },
        },
        data: {
          skuId: dto.status === "REJECTED" ? null : nextSkuId,
          ...(dto.externalName !== undefined
            ? { externalName: dto.externalName.trim() || null }
            : {}),
          status: dto.status,
          ...(dto.mappingMethod ? { mappingMethod: dto.mappingMethod } : {}),
          confidence:
            dto.status === "CONFIRMED"
              ? "HIGH"
              : dto.status === "REJECTED"
                ? "UNCERTAIN"
                : existing.confidence,
          notes:
            dto.notes !== undefined ? dto.notes.trim() || null : existing.notes,
          confirmedByUserId:
            dto.status === "CONFIRMED" ? authContext.userId : null,
          confirmedAt: dto.status === "CONFIRMED" ? new Date() : null,
        },
        include: {
          sku: { select: { skuCode: true, name: true } },
          sourceSystem: { select: { code: true, name: true, type: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SKU_ALIAS_UPDATED",
          entityType: "SKUAlias",
          entityId: row.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            externalCode: row.aliasCode,
            previousStatus: existing.status,
            nextStatus: row.status,
            previousSkuId: existing.skuId,
            nextSkuId: row.skuId,
          },
        },
      });

      return row;
    });

    return serializeSkuAlias(updated);
  }

  async suggestCandidates(
    authContext: AuthenticatedContext,
    meta: RequestMeta,
  ): Promise<{ updatedCount: number }> {
    const prisma = this.prismaService.getClient();
    const res = await suggestSkuAliasCandidates({
      prisma,
      organizationId: authContext.organizationId,
    });
    await prisma.auditLog.create({
      data: {
        organizationId: authContext.organizationId,
        actorUserId: authContext.userId,
        action: "SKU_ALIAS_CANDIDATES_GENERATED",
        entityType: "Organization",
        entityId: authContext.organizationId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadataJson: { updatedCount: res.updatedCount },
      },
    });
    return res;
  }

  async listWarehouseAliases(
    authContext: AuthenticatedContext,
    query: AliasListQueryDto,
  ): Promise<PaginatedResult<WarehouseAliasItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.sourceSystemId ? { sourceSystemId: query.sourceSystemId } : {}),
      ...(search
        ? {
            OR: [
              {
                externalCode: { contains: search, mode: "insensitive" as const },
              },
              {
                externalName: { contains: search, mode: "insensitive" as const },
              },
              {
                warehouse: {
                  code: { contains: search, mode: "insensitive" as const },
                },
              },
              {
                warehouse: {
                  name: { contains: search, mode: "insensitive" as const },
                },
              },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.warehouseAlias.count({ where }),
      prisma.warehouseAlias.findMany({
        where,
        include: {
          warehouse: { select: { code: true, name: true } },
          sourceSystem: { select: { code: true, name: true, type: true } },
        },
        orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map(serializeWarehouseAlias),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async createWarehouseAlias(
    authContext: AuthenticatedContext,
    dto: CreateWarehouseAliasDto,
    meta: RequestMeta,
  ): Promise<WarehouseAliasItem> {
    const prisma = this.prismaService.getClient();
    const status = dto.status ?? "CONFIRMED";
    if (status === "CONFIRMED" && !dto.warehouseId) {
      throw new BadRequestException(
        "Confirmed warehouse aliases must reference an internal warehouse.",
      );
    }

    if (dto.warehouseId) {
      const wh = await prisma.warehouse.findFirst({
        where: { id: dto.warehouseId, organizationId: authContext.organizationId },
        select: { id: true },
      });
      if (!wh) {
        throw new NotFoundException(
          "Internal warehouse not found in this organization.",
        );
      }
    }

    if (dto.sourceSystemId) {
      const ss = await prisma.sourceSystem.findFirst({
        where: {
          id: dto.sourceSystemId,
          organizationId: authContext.organizationId,
        },
        select: { id: true },
      });
      if (!ss) {
        throw new NotFoundException(
          "Source system not found in this organization.",
        );
      }
    }

    const externalCode = dto.externalCode.trim().toUpperCase();
    const sourceScopeKey = dto.sourceSystemId ?? "GLOBAL";

    const existing = await prisma.warehouseAlias.findUnique({
      where: {
        organizationId_sourceScopeKey_externalCode: {
          organizationId: authContext.organizationId,
          sourceScopeKey,
          externalCode,
        },
      },
    });
    if (existing) {
      throw new ConflictException(
        `Warehouse alias "${externalCode}" already exists for this source scope.`,
      );
    }

    const method = dto.mappingMethod ?? "MANUAL";
    const confidence = classifyAliasConfidence(method, null);

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.warehouseAlias.create({
        data: {
          organizationId: authContext.organizationId,
          warehouseId: dto.warehouseId ?? null,
          sourceSystemId: dto.sourceSystemId ?? null,
          sourceScopeKey,
          externalCode,
          externalName: dto.externalName?.trim() || null,
          status,
          mappingMethod: method,
          confidence: status === "CONFIRMED" ? "HIGH" : confidence,
          confidenceScore: status === "CONFIRMED" ? 1 : null,
          notes: dto.notes?.trim() || null,
          confirmedByUserId:
            status === "CONFIRMED" ? authContext.userId : null,
          confirmedAt: status === "CONFIRMED" ? new Date() : null,
        },
        include: {
          warehouse: { select: { code: true, name: true } },
          sourceSystem: { select: { code: true, name: true, type: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "WAREHOUSE_ALIAS_CREATED",
          entityType: "WarehouseAlias",
          entityId: row.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            externalCode: row.externalCode,
            warehouseId: row.warehouseId,
            status: row.status,
          },
        },
      });

      return row;
    });

    return serializeWarehouseAlias(created);
  }

  async updateWarehouseAlias(
    authContext: AuthenticatedContext,
    id: string,
    dto: UpdateWarehouseAliasDto,
    meta: RequestMeta,
  ): Promise<WarehouseAliasItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.warehouseAlias.findFirst({
      where: { id, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("Warehouse alias mapping not found.");
    }

    const nextWarehouseId =
      dto.warehouseId !== undefined ? dto.warehouseId : existing.warehouseId;
    if (dto.status === "CONFIRMED" && !nextWarehouseId) {
      throw new BadRequestException(
        "Select an internal warehouse before confirming this alias mapping.",
      );
    }

    if (nextWarehouseId) {
      const wh = await prisma.warehouse.findFirst({
        where: {
          id: nextWarehouseId,
          organizationId: authContext.organizationId,
        },
        select: { id: true },
      });
      if (!wh) {
        throw new NotFoundException(
          "Internal warehouse not found in this organization.",
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.warehouseAlias.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: existing.id,
          },
        },
        data: {
          warehouseId: dto.status === "REJECTED" ? null : nextWarehouseId,
          ...(dto.externalName !== undefined
            ? { externalName: dto.externalName.trim() || null }
            : {}),
          status: dto.status,
          ...(dto.mappingMethod ? { mappingMethod: dto.mappingMethod } : {}),
          confidence:
            dto.status === "CONFIRMED"
              ? "HIGH"
              : dto.status === "REJECTED"
                ? "UNCERTAIN"
                : existing.confidence,
          notes:
            dto.notes !== undefined ? dto.notes.trim() || null : existing.notes,
          confirmedByUserId:
            dto.status === "CONFIRMED" ? authContext.userId : null,
          confirmedAt: dto.status === "CONFIRMED" ? new Date() : null,
        },
        include: {
          warehouse: { select: { code: true, name: true } },
          sourceSystem: { select: { code: true, name: true, type: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "WAREHOUSE_ALIAS_UPDATED",
          entityType: "WarehouseAlias",
          entityId: row.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            externalCode: row.externalCode,
            previousStatus: existing.status,
            nextStatus: row.status,
            warehouseId: row.warehouseId,
          },
        },
      });

      return row;
    });

    return serializeWarehouseAlias(updated);
  }

  async listSourceRules(
    authContext: AuthenticatedContext,
  ): Promise<SourceOwnershipRuleItem[]> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.sourceOwnershipRule.findMany({
      where: { organizationId: authContext.organizationId },
      include: {
        sourceSystem: { select: { code: true, name: true, type: true } },
        warehouse: { select: { code: true, name: true } },
        relatedSourceSystem: { select: { code: true } },
      },
      orderBy: [{ datasetType: "asc" }, { priority: "asc" }, { updatedAt: "desc" }],
    });
    return rows.map(serializeRule);
  }

  /**
   * Creates a default inventory-snapshot ownership rule for every active source system that
   * does not already have one, ranked by how recently each source reported stock.
   *
   * Without any rule, every source ties at priority 100 and the reconciler cannot name a
   * winner, so overlapping positions stay CONFLICT_UNRESOLVED with a null quantity and the
   * stock simply disappears from every downstream view. This gives the organization a
   * defensible starting point — most recently reporting source wins — which it can then
   * reorder. Existing rules are never overwritten.
   */
  async autoPrioritizeSourceRules(
    authContext: AuthenticatedContext,
    meta: RequestMeta,
  ): Promise<{
    createdCount: number;
    skippedExistingCount: number;
    rules: SourceOwnershipRuleItem[];
  }> {
    const prisma = this.prismaService.getClient();
    const organizationId = authContext.organizationId;

    const [sources, existingRules] = await Promise.all([
      prisma.sourceSystem.findMany({
        where: { organizationId, isActive: true },
        select: { id: true, code: true, name: true },
      }),
      prisma.sourceOwnershipRule.findMany({
        where: { organizationId, datasetType: "INVENTORY_SNAPSHOT", scopeKey: "ALL" },
        select: { sourceSystemId: true },
      }),
    ]);

    if (sources.length === 0) {
      throw new NotFoundException(
        "No active source systems exist yet. Import stock data before setting source priority.",
      );
    }

    const alreadyRuled = new Set(existingRules.map((r) => r.sourceSystemId));
    const candidates = sources.filter((s) => !alreadyRuled.has(s.id));

    // Rank by the most recent snapshot each source produced; a source that has never
    // reported stock sorts last rather than being given authority it has not earned.
    const latestBySource = new Map<string, string>();
    for (const source of candidates) {
      const latest = await prisma.inventorySnapshot.findFirst({
        where: { organizationId, sourceSystemId: source.id },
        orderBy: { snapshotAt: "desc" },
        select: { snapshotAt: true },
      });
      latestBySource.set(source.id, latest?.snapshotAt.toISOString() ?? "");
    }

    const ranked = [...candidates].sort((a, b) => {
      const diff = (latestBySource.get(b.id) ?? "").localeCompare(
        latestBySource.get(a.id) ?? "",
      );
      return diff !== 0 ? diff : a.code.localeCompare(b.code);
    });

    const organization = await prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { timezone: true },
    });

    const createdIds: string[] = [];
    await prisma.$transaction(async (tx) => {
      for (const [index, source] of ranked.entries()) {
        const created = await tx.sourceOwnershipRule.create({
          data: {
            organizationId,
            sourceSystemId: source.id,
            datasetType: "INVENTORY_SNAPSHOT",
            scopeKey: "ALL",
            priority: (index + 1) * 10,
            isPrimary: index === 0,
            snapshotTimezone: organization.timezone,
            autoResolveConflicts: true,
            updatedByUserId: authContext.userId,
            notes:
              index === 0
                ? "Auto-assigned: most recently reporting source. Reorder at any time."
                : "Auto-assigned by recency of last stock report. Reorder at any time.",
          },
          select: { id: true },
        });
        createdIds.push(created.id);
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorUserId: authContext.userId,
          action: "SOURCE_OWNERSHIP_RULES_AUTO_PRIORITIZED",
          entityType: "SourceOwnershipRule",
          entityId: null,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            createdCount: createdIds.length,
            order: ranked.map((s) => s.code),
          },
        },
      });
    });

    return {
      createdCount: createdIds.length,
      skippedExistingCount: sources.length - candidates.length,
      rules: await this.listSourceRules(authContext),
    };
  }

  async upsertSourceRule(
    authContext: AuthenticatedContext,
    dto: UpsertSourceOwnershipRuleDto,
    meta: RequestMeta,
  ): Promise<SourceOwnershipRuleItem> {
    validateTimezoneOrThrow(dto.snapshotTimezone);
    const prisma = this.prismaService.getClient();

    const sourceSystem = await prisma.sourceSystem.findFirst({
      where: {
        id: dto.sourceSystemId,
        organizationId: authContext.organizationId,
      },
      select: { id: true },
    });
    if (!sourceSystem) {
      throw new NotFoundException("Source system not found in organization.");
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
        throw new NotFoundException("Warehouse not found in organization.");
      }
    }

    if (dto.relatedSourceSystemId) {
      if (dto.relatedSourceSystemId === dto.sourceSystemId) {
        throw new BadRequestException(
          "relatedSourceSystemId must reference a distinct source system.",
        );
      }
      const related = await prisma.sourceSystem.findFirst({
        where: {
          id: dto.relatedSourceSystemId,
          organizationId: authContext.organizationId,
        },
        select: { id: true },
      });
      if (!related) {
        throw new NotFoundException(
          "Related source system not found in organization.",
        );
      }
    }

    const scopeKey = dto.warehouseId ?? "ALL";

    const saved = await prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        await tx.sourceOwnershipRule.updateMany({
          where: {
            organizationId: authContext.organizationId,
            datasetType: dto.datasetType,
            scopeKey,
            sourceSystemId: { not: dto.sourceSystemId },
            isPrimary: true,
          },
          data: { isPrimary: false },
        });
      }

      const row = await tx.sourceOwnershipRule.upsert({
        where: {
          organizationId_sourceSystemId_datasetType_scopeKey: {
            organizationId: authContext.organizationId,
            sourceSystemId: dto.sourceSystemId,
            datasetType: dto.datasetType,
            scopeKey,
          },
        },
        update: {
          priority: dto.priority,
          isPrimary: dto.isPrimary,
          reportGranularity: dto.reportGranularity,
          quantityFieldMeaning: dto.quantityFieldMeaning,
          snapshotTimezone: dto.snapshotTimezone,
          dateInterpretation: dto.dateInterpretation,
          includesReservedQty: dto.includesReservedQty,
          includesBlockedQty: dto.includesBlockedQty,
          includesDamagedQty: dto.includesDamagedQty,
          includesInTransitQty: dto.includesInTransitQty,
          poolRelationship: dto.poolRelationship,
          relatedSourceSystemId: dto.relatedSourceSystemId ?? null,
          autoResolveConflicts: dto.autoResolveConflicts ?? true,
          isActive: dto.isActive ?? true,
          notes: dto.notes?.trim() || null,
          updatedByUserId: authContext.userId,
        },
        create: {
          organizationId: authContext.organizationId,
          sourceSystemId: dto.sourceSystemId,
          warehouseId: dto.warehouseId ?? null,
          scopeKey,
          datasetType: dto.datasetType,
          priority: dto.priority,
          isPrimary: dto.isPrimary,
          reportGranularity: dto.reportGranularity,
          quantityFieldMeaning: dto.quantityFieldMeaning,
          snapshotTimezone: dto.snapshotTimezone,
          dateInterpretation: dto.dateInterpretation,
          includesReservedQty: dto.includesReservedQty,
          includesBlockedQty: dto.includesBlockedQty,
          includesDamagedQty: dto.includesDamagedQty,
          includesInTransitQty: dto.includesInTransitQty,
          poolRelationship: dto.poolRelationship,
          relatedSourceSystemId: dto.relatedSourceSystemId ?? null,
          autoResolveConflicts: dto.autoResolveConflicts ?? true,
          isActive: dto.isActive ?? true,
          notes: dto.notes?.trim() || null,
          updatedByUserId: authContext.userId,
        },
        include: {
          sourceSystem: { select: { code: true, name: true, type: true } },
          warehouse: { select: { code: true, name: true } },
          relatedSourceSystem: { select: { code: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SOURCE_OWNERSHIP_RULE_SAVED",
          entityType: "SourceOwnershipRule",
          entityId: row.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            sourceSystemId: row.sourceSystemId,
            datasetType: row.datasetType,
            scopeKey: row.scopeKey,
            priority: row.priority,
            isPrimary: row.isPrimary,
            poolRelationship: row.poolRelationship,
            reportGranularity: row.reportGranularity,
          },
        },
      });

      return row;
    });

    return serializeRule(saved);
  }

  async deactivateSourceRule(
    authContext: AuthenticatedContext,
    id: string,
    meta: RequestMeta,
  ): Promise<SourceOwnershipRuleItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.sourceOwnershipRule.findFirst({
      where: { id, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("Source ownership rule not found.");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.sourceOwnershipRule.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: existing.id,
          },
        },
        data: {
          isActive: false,
          isPrimary: false,
          updatedByUserId: authContext.userId,
        },
        include: {
          sourceSystem: { select: { code: true, name: true, type: true } },
          warehouse: { select: { code: true, name: true } },
          relatedSourceSystem: { select: { code: true } },
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SOURCE_OWNERSHIP_RULE_DEACTIVATED",
          entityType: "SourceOwnershipRule",
          entityId: row.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: { sourceSystemId: row.sourceSystemId, scopeKey: row.scopeKey },
        },
      });
      return row;
    });

    return serializeRule(updated);
  }

  async runReconciliation(
    authContext: AuthenticatedContext,
    dto: ReconciliationRunDto,
  ): Promise<ReconciliationRunSummary> {
    const prisma = this.prismaService.getClient();
    const run = await reconcileOrganizationInventory({
      prisma,
      organizationId: authContext.organizationId,
      triggeredByUserId: authContext.userId,
      triggerType: dto.triggerType ?? "MANUAL",
      skuId: dto.skuId,
      warehouseId: dto.warehouseId,
    });
    return {
      id: run.id,
      triggerType: run.triggerType,
      status: run.status,
      totalPositionsEvaluated: run.totalPositionsEvaluated,
      reconciledCount: run.reconciledCount,
      ruleResolvedCount: run.ruleResolvedCount,
      openConflictCount: run.openConflictCount,
      manuallyResolvedCount: run.manuallyResolvedCount,
      unavailableCount: run.unavailableCount,
      startedAt: run.startedAt.toISOString(),
      completedAt: run.completedAt ? run.completedAt.toISOString() : null,
    };
  }

  async reprocessImport(
    authContext: AuthenticatedContext,
    importJobId: string,
  ): Promise<{
    importJobStatus: string;
    validRows: number;
    errorRows: number;
    duplicateRows: number;
  }> {
    const prisma = this.prismaService.getClient();
    const job = await prisma.importJob.findFirst({
      where: { id: importJobId, organizationId: authContext.organizationId },
      select: { id: true },
    });
    if (!job) {
      throw new NotFoundException("Import job not found in this organization.");
    }

    const updated = await reprocessImportJobWithAliases({
      prisma,
      organizationId: authContext.organizationId,
      importJobId: job.id,
      triggeredByUserId: authContext.userId,
    });

    return {
      importJobStatus: updated.status,
      validRows: updated.validRows,
      errorRows: updated.errorRows,
      duplicateRows: updated.duplicateRows,
    };
  }

  async listPositions(
    authContext: AuthenticatedContext,
    query: PositionListQueryDto,
  ): Promise<PaginatedResult<ReconciledPositionItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.skuId ? { skuId: query.skuId } : {}),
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
      prisma.reconciledInventoryPosition.count({ where }),
      prisma.reconciledInventoryPosition.findMany({
        where,
        include: {
          sku: { select: { skuCode: true, name: true } },
          warehouse: { select: { code: true, name: true } },
          authoritativeSourceSystem: { select: { code: true, name: true } },
        },
        orderBy: [{ status: "asc" }, { reconciledAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        skuId: row.skuId,
        skuCode: row.sku.skuCode,
        skuName: row.sku.name,
        warehouseId: row.warehouseId,
        warehouseCode: row.warehouse.code,
        warehouseName: row.warehouse.name,
        onHandQty: row.onHandQty,
        reservedQty: row.reservedQty,
        damagedQty: row.damagedQty,
        blockedQty: row.blockedQty,
        availableQty: row.availableQty,
        inTransitQty: row.inTransitQty,
        status: row.status,
        authoritativeSourceSystemId: row.authoritativeSourceSystemId,
        authoritativeSourceCode: row.authoritativeSourceSystem?.code ?? null,
        authoritativeSourceName: row.authoritativeSourceSystem?.name ?? null,
        authoritativeSnapshotId: row.authoritativeSnapshotId,
        ruleExplanation: row.ruleExplanation,
        provenance: row.provenanceJson as unknown as RecommendationProvenance,
        reconciledAt: row.reconciledAt.toISOString(),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async listConflicts(
    authContext: AuthenticatedContext,
    query: ConflictListQueryDto,
  ): Promise<PaginatedResult<ReconciliationConflictItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.status ? { status: query.status } : {}),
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
      prisma.reconciliationConflict.count({ where }),
      prisma.reconciliationConflict.findMany({
        where,
        include: {
          sku: { select: { skuCode: true, name: true } },
          warehouse: { select: { code: true, name: true } },
        },
        orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        skuId: row.skuId,
        skuCode: row.sku.skuCode,
        skuName: row.sku.name,
        warehouseId: row.warehouseId,
        warehouseCode: row.warehouse.code,
        warehouseName: row.warehouse.name,
        status: row.status,
        conflictHash: row.conflictHash,
        candidates: (row.candidatesJson ??
          []) as unknown as ConflictCandidateObservation[],
        selectedSourceSystemId: row.selectedSourceSystemId,
        selectedSnapshotId: row.selectedSnapshotId,
        manualOverrideAvailableQty: row.manualOverrideAvailableQty,
        resolutionReason: row.resolutionReason,
        resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
        updatedAt: row.updatedAt.toISOString(),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async resolveConflict(
    authContext: AuthenticatedContext,
    conflictId: string,
    dto: ResolveConflictDto,
    meta: RequestMeta,
  ): Promise<ReconciliationConflictItem> {
    const prisma = this.prismaService.getClient();
    const conflict = await prisma.reconciliationConflict.findFirst({
      where: { id: conflictId, organizationId: authContext.organizationId },
      include: {
        sku: { select: { skuCode: true, name: true } },
        warehouse: { select: { code: true, name: true } },
      },
    });
    if (!conflict) {
      throw new NotFoundException("Reconciliation conflict not found.");
    }

    const candidates = (conflict.candidatesJson ??
      []) as unknown as ConflictCandidateObservation[];
    const reason = dto.reason.trim();
    const now = new Date();

    let selectedSnapshotId: string | null = null;
    let selectedSourceSystemId: string | null = null;
    let chosenCandidate: ConflictCandidateObservation | undefined;

    if (dto.action === "SELECT_SOURCE") {
      chosenCandidate = candidates.find(
        (c) =>
          (dto.selectedSnapshotId && c.snapshotId === dto.selectedSnapshotId) ||
          (!dto.selectedSnapshotId &&
            dto.selectedSourceSystemId &&
            c.sourceSystemId === dto.selectedSourceSystemId),
      );
      if (!chosenCandidate) {
        throw new BadRequestException(
          "Selected source snapshot does not belong to this conflict.",
        );
      }
      selectedSnapshotId = chosenCandidate.snapshotId;
      selectedSourceSystemId = chosenCandidate.sourceSystemId;
    } else if (dto.action === "MANUAL_OVERRIDE") {
      if (
        dto.manualOverrideAvailableQty === undefined ||
        dto.manualOverrideAvailableQty === null
      ) {
        throw new BadRequestException(
          "manualOverrideAvailableQty is required for MANUAL_OVERRIDE action.",
        );
      }
    }

    const nextConflictStatus =
      dto.action === "DISMISS" ? "DISMISSED" : "RESOLVED_MANUALLY";

    const updated = await prisma.$transaction(async (tx) => {
      const updatedConflict = await tx.reconciliationConflict.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: conflict.id,
          },
        },
        data: {
          status: nextConflictStatus,
          selectedSourceSystemId,
          selectedSnapshotId,
          manualOverrideAvailableQty:
            dto.action === "MANUAL_OVERRIDE"
              ? dto.manualOverrideAvailableQty
              : null,
          resolutionReason: reason,
          resolvedByUserId: authContext.userId,
          resolvedAt: now,
        },
        include: {
          sku: { select: { skuCode: true, name: true } },
          warehouse: { select: { code: true, name: true } },
        },
      });

      if (dto.action === "SELECT_SOURCE" && chosenCandidate) {
        await tx.reconciledInventoryPosition.upsert({
          where: {
            organizationId_skuId_warehouseId: {
              organizationId: authContext.organizationId,
              skuId: conflict.skuId,
              warehouseId: conflict.warehouseId,
            },
          },
          update: {
            onHandQty: chosenCandidate.onHandQty,
            reservedQty: chosenCandidate.reservedQty,
            damagedQty: chosenCandidate.damagedQty,
            blockedQty: chosenCandidate.blockedQty,
            availableQty: chosenCandidate.interpretedAvailableQty,
            inTransitQty: chosenCandidate.inTransitQty,
            status: "MANUALLY_RESOLVED",
            authoritativeSourceSystemId: chosenCandidate.sourceSystemId,
            authoritativeSnapshotId: chosenCandidate.snapshotId,
            ruleExplanation: `Operator manually selected "${chosenCandidate.sourceSystemName}" (${chosenCandidate.effectiveSnapshotAt}): ${reason}`,
            provenanceJson: {
              inputs: {
                selectedSource: chosenCandidate.sourceSystemCode,
                competingSources: candidates.map((c) => ({
                  source: c.sourceSystemCode,
                  availableQty: c.interpretedAvailableQty,
                  snapshotAt: c.effectiveSnapshotAt,
                })),
              },
              formulaOrRule: "MANUAL_SOURCE_SELECTION",
              assumptions: [
                "Manual conflict resolution over overlapping sources without adding quantities.",
              ],
              sourceRecords: { snapshots: [chosenCandidate.snapshotId] },
              calculatedAt: now.toISOString(),
            },
            reconciledAt: now,
          },
          create: {
            organizationId: authContext.organizationId,
            skuId: conflict.skuId,
            warehouseId: conflict.warehouseId,
            onHandQty: chosenCandidate.onHandQty,
            reservedQty: chosenCandidate.reservedQty,
            damagedQty: chosenCandidate.damagedQty,
            blockedQty: chosenCandidate.blockedQty,
            availableQty: chosenCandidate.interpretedAvailableQty,
            inTransitQty: chosenCandidate.inTransitQty,
            status: "MANUALLY_RESOLVED",
            authoritativeSourceSystemId: chosenCandidate.sourceSystemId,
            authoritativeSnapshotId: chosenCandidate.snapshotId,
            ruleExplanation: `Operator manually selected "${chosenCandidate.sourceSystemName}" (${chosenCandidate.effectiveSnapshotAt}): ${reason}`,
            provenanceJson: {
              inputs: { selectedSource: chosenCandidate.sourceSystemCode },
              formulaOrRule: "MANUAL_SOURCE_SELECTION",
              assumptions: ["Manual conflict resolution over overlapping sources."],
              sourceRecords: { snapshots: [chosenCandidate.snapshotId] },
              calculatedAt: now.toISOString(),
            },
            reconciledAt: now,
          },
        });
      } else if (dto.action === "MANUAL_OVERRIDE") {
        await tx.reconciledInventoryPosition.upsert({
          where: {
            organizationId_skuId_warehouseId: {
              organizationId: authContext.organizationId,
              skuId: conflict.skuId,
              warehouseId: conflict.warehouseId,
            },
          },
          update: {
            onHandQty: null,
            reservedQty: null,
            damagedQty: null,
            blockedQty: null,
            availableQty: dto.manualOverrideAvailableQty!,
            inTransitQty: null,
            status: "MANUALLY_RESOLVED",
            authoritativeSourceSystemId: null,
            authoritativeSnapshotId: null,
            ruleExplanation: `Operator entered manual override availableQty=${String(dto.manualOverrideAvailableQty)}: ${reason}`,
            provenanceJson: {
              inputs: {
                manualOverrideAvailableQty: dto.manualOverrideAvailableQty,
                competingSources: candidates.map((c) => ({
                  source: c.sourceSystemCode,
                  availableQty: c.interpretedAvailableQty,
                  snapshotAt: c.effectiveSnapshotAt,
                })),
              },
              formulaOrRule: "MANUAL_QUANTITY_OVERRIDE",
              assumptions: [
                "Manual operator override recorded cleanly without altering immutable raw source snapshots.",
              ],
              sourceRecords: {
                snapshots: candidates.map((c) => c.snapshotId),
              },
              calculatedAt: now.toISOString(),
            },
            reconciledAt: now,
          },
          create: {
            organizationId: authContext.organizationId,
            skuId: conflict.skuId,
            warehouseId: conflict.warehouseId,
            availableQty: dto.manualOverrideAvailableQty!,
            status: "MANUALLY_RESOLVED",
            ruleExplanation: `Operator entered manual override availableQty=${String(dto.manualOverrideAvailableQty)}: ${reason}`,
            provenanceJson: {
              inputs: {
                manualOverrideAvailableQty: dto.manualOverrideAvailableQty,
              },
              formulaOrRule: "MANUAL_QUANTITY_OVERRIDE",
              assumptions: ["Manual operator override recorded."],
              sourceRecords: {
                snapshots: candidates.map((c) => c.snapshotId),
              },
              calculatedAt: now.toISOString(),
            },
            reconciledAt: now,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "RECONCILIATION_CONFLICT_RESOLVED",
          entityType: "ReconciliationConflict",
          entityId: updatedConflict.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            action: dto.action,
            selectedSnapshotId,
            selectedSourceSystemId,
            manualOverrideAvailableQty: dto.manualOverrideAvailableQty ?? null,
            reason,
          },
        },
      });

      return updatedConflict;
    });

    return {
      id: updated.id,
      skuId: updated.skuId,
      skuCode: updated.sku.skuCode,
      skuName: updated.sku.name,
      warehouseId: updated.warehouseId,
      warehouseCode: updated.warehouse.code,
      warehouseName: updated.warehouse.name,
      status: updated.status,
      conflictHash: updated.conflictHash,
      candidates,
      selectedSourceSystemId: updated.selectedSourceSystemId,
      selectedSnapshotId: updated.selectedSnapshotId,
      manualOverrideAvailableQty: updated.manualOverrideAvailableQty,
      resolutionReason: updated.resolutionReason,
      resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async listRawRecords(
    authContext: AuthenticatedContext,
    query: RawRecordListQueryDto,
  ): Promise<PaginatedResult<RawImportRecordItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.importJobId ? { importJobId: query.importJobId } : {}),
      ...(search
        ? {
            OR: [
              {
                externalSkuCode: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                externalSkuName: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                externalWarehouseCode: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.rawImportRecord.count({ where }),
      prisma.rawImportRecord.findMany({
        where,
        include: {
          importJob: { select: { fileName: true } },
          sourceSystem: { select: { code: true, name: true } },
        },
        orderBy: [{ createdAt: "desc" }, { rowNumber: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        importJobId: r.importJobId,
        fileName: r.importJob.fileName,
        datasetType: r.datasetType,
        rowNumber: r.rowNumber,
        sourceSystemCode: r.sourceSystem?.code ?? null,
        sourceSystemName: r.sourceSystem?.name ?? null,
        externalSkuCode: r.externalSkuCode,
        externalSkuName: r.externalSkuName,
        externalWarehouseCode: r.externalWarehouseCode,
        externalWarehouseName: r.externalWarehouseName,
        rawTimestampText: r.rawTimestampText,
        rawPayloadJson: (r.rawPayloadJson ?? {}) as Record<string, unknown>,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }
}
