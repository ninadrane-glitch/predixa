import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  DEFAULT_CURRENCY_CODE,
  type PaginatedResult,
  type SupplierItem,
  type SupplierSkuMappingItem,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  CreateSupplierDto,
  SupplierListQueryDto,
  UpdateSupplierDto,
  UpsertSupplierSkuDto,
} from "./suppliers.dto.js";

@Injectable()
export class SuppliersService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async listSuppliers(
    authContext: AuthenticatedContext,
    query: SupplierListQueryDto,
  ): Promise<PaginatedResult<SupplierItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.includeInactive ? {} : { isActive: true }),
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: "insensitive" as const } },
              { name: { contains: search, mode: "insensitive" as const } },
              { contactPerson: { contains: search, mode: "insensitive" as const } },
              { contactEmail: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const sortOrder = query.sortOrder ?? "asc";
    const orderBy =
      query.sortBy === "code"
        ? { code: sortOrder }
        : query.sortBy === "defaultLeadTimeDays"
          ? { defaultLeadTimeDays: sortOrder }
          : query.sortBy === "createdAt"
            ? { createdAt: sortOrder }
            : { name: sortOrder };

    const [total, rows] = await Promise.all([
      prisma.supplier.count({ where }),
      prisma.supplier.findMany({
        where,
        include: {
          _count: { select: { supplierSkus: { where: { isActive: true } } } },
        },
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((row) => this.toSupplierItem(row)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async createSupplier(
    authContext: AuthenticatedContext,
    dto: CreateSupplierDto,
    meta: RequestMeta,
  ): Promise<SupplierItem> {
    const prisma = this.prismaService.getClient();
    const code = dto.code.trim().toUpperCase();

    const duplicate = await prisma.supplier.findUnique({
      where: {
        organizationId_code: {
          organizationId: authContext.organizationId,
          code,
        },
      },
    });
    if (duplicate) {
      throw new ConflictException(`Supplier code "${code}" already exists.`);
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.supplier.create({
        data: {
          organizationId: authContext.organizationId,
          code,
          name: dto.name.trim(),
          contactPerson: dto.contactPerson?.trim() || null,
          contactEmail: dto.contactEmail?.trim().toLowerCase() || null,
          phone: dto.phone?.trim() || null,
          address: dto.address?.trim() || null,
          paymentTerms: dto.paymentTerms?.trim() || null,
          currencyCode: (dto.currencyCode ?? DEFAULT_CURRENCY_CODE).toUpperCase(),
          defaultLeadTimeDays: dto.defaultLeadTimeDays ?? null,
          defaultMoqUnits: dto.defaultMoqUnits ?? null,
          minOrderValue: dto.minOrderValue ?? null,
          moqNotes: dto.moqNotes?.trim() || null,
          isActive: dto.isActive ?? true,
        },
        include: {
          _count: { select: { supplierSkus: { where: { isActive: true } } } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SUPPLIER_CREATED",
          entityType: "Supplier",
          entityId: row.id,
          metadataJson: { code: row.code, name: row.name },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return this.toSupplierItem(created);
  }

  async updateSupplier(
    authContext: AuthenticatedContext,
    supplierId: string,
    dto: UpdateSupplierDto,
    meta: RequestMeta,
  ): Promise<SupplierItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.supplier.findFirst({
      where: { id: supplierId, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("Supplier not found in active organization.");
    }

    const nextCode = dto.code?.trim().toUpperCase();
    if (nextCode && nextCode !== existing.code) {
      const conflict = await prisma.supplier.findUnique({
        where: {
          organizationId_code: {
            organizationId: authContext.organizationId,
            code: nextCode,
          },
        },
      });
      if (conflict) {
        throw new ConflictException(`Supplier code "${nextCode}" already exists.`);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.supplier.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: existing.id,
          },
        },
        data: {
          code: nextCode,
          name: dto.name?.trim(),
          contactPerson:
            dto.contactPerson === null ? null : dto.contactPerson?.trim(),
          contactEmail:
            dto.contactEmail === null || dto.contactEmail === ""
              ? null
              : dto.contactEmail?.trim().toLowerCase(),
          phone: dto.phone === null ? null : dto.phone?.trim(),
          address: dto.address === null ? null : dto.address?.trim(),
          paymentTerms:
            dto.paymentTerms === null ? null : dto.paymentTerms?.trim(),
          currencyCode: dto.currencyCode?.toUpperCase(),
          defaultLeadTimeDays: dto.defaultLeadTimeDays,
          defaultMoqUnits: dto.defaultMoqUnits,
          minOrderValue: dto.minOrderValue,
          moqNotes: dto.moqNotes === null ? null : dto.moqNotes?.trim(),
          isActive: dto.isActive,
        },
        include: {
          _count: { select: { supplierSkus: { where: { isActive: true } } } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SUPPLIER_UPDATED",
          entityType: "Supplier",
          entityId: row.id,
          metadataJson: { code: row.code, isActive: row.isActive },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return this.toSupplierItem(updated);
  }

  async setSupplierActive(
    authContext: AuthenticatedContext,
    supplierId: string,
    isActive: boolean,
    meta: RequestMeta,
  ): Promise<SupplierItem> {
    return this.updateSupplier(authContext, supplierId, { isActive }, meta);
  }

  async listSupplierSkus(
    authContext: AuthenticatedContext,
    supplierId: string,
  ): Promise<SupplierSkuMappingItem[]> {
    const prisma = this.prismaService.getClient();
    const supplier = await prisma.supplier.findFirst({
      where: { id: supplierId, organizationId: authContext.organizationId },
    });
    if (!supplier) {
      throw new NotFoundException("Supplier not found in active organization.");
    }

    const rows = await prisma.supplierSKU.findMany({
      where: {
        organizationId: authContext.organizationId,
        supplierId: supplier.id,
        isActive: true,
      },
      include: {
        sku: { select: { skuCode: true, name: true } },
      },
      orderBy: [{ isPrimary: "desc" }, { sku: { skuCode: "asc" } }],
    });

    return rows.map((row) => this.toMappingItem(row));
  }

  async upsertSupplierSku(
    authContext: AuthenticatedContext,
    supplierId: string,
    dto: UpsertSupplierSkuDto,
    meta: RequestMeta,
  ): Promise<SupplierSkuMappingItem> {
    const prisma = this.prismaService.getClient();

    const [supplier, sku] = await Promise.all([
      prisma.supplier.findFirst({
        where: { id: supplierId, organizationId: authContext.organizationId },
      }),
      prisma.sKU.findFirst({
        where: { id: dto.skuId, organizationId: authContext.organizationId },
      }),
    ]);

    if (!supplier) {
      throw new NotFoundException("Supplier not found in active organization.");
    }
    if (!sku) {
      throw new NotFoundException("SKU not found in active organization.");
    }

    const saved = await prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        await tx.supplierSKU.updateMany({
          where: {
            organizationId: authContext.organizationId,
            skuId: sku.id,
            supplierId: { not: supplier.id },
            isPrimary: true,
          },
          data: { isPrimary: false },
        });
      }

      const row = await tx.supplierSKU.upsert({
        where: {
          organizationId_supplierId_skuId: {
            organizationId: authContext.organizationId,
            supplierId: supplier.id,
            skuId: sku.id,
          },
        },
        update: {
          supplierSkuRef:
            dto.supplierSkuRef === null ? null : dto.supplierSkuRef?.trim(),
          unitCost: dto.unitCost,
          currencyCode: dto.currencyCode?.toUpperCase(),
          moqUnits: dto.moqUnits,
          orderMultiple: dto.orderMultiple,
          minOrderValue: dto.minOrderValue,
          leadTimeDays: dto.leadTimeDays,
          isPrimary: dto.isPrimary,
          isActive: dto.isActive ?? true,
        },
        create: {
          organizationId: authContext.organizationId,
          supplierId: supplier.id,
          skuId: sku.id,
          supplierSkuRef: dto.supplierSkuRef?.trim() || null,
          unitCost: dto.unitCost ?? null,
          currencyCode: (dto.currencyCode ?? supplier.currencyCode).toUpperCase(),
          moqUnits: dto.moqUnits ?? null,
          orderMultiple: dto.orderMultiple ?? null,
          minOrderValue: dto.minOrderValue ?? null,
          leadTimeDays: dto.leadTimeDays ?? supplier.defaultLeadTimeDays ?? null,
          isPrimary: dto.isPrimary ?? false,
          isActive: dto.isActive ?? true,
        },
        include: {
          sku: { select: { skuCode: true, name: true } },
        },
      });

      if (dto.leadTimeDays !== undefined && dto.leadTimeDays !== null) {
        await tx.supplierLeadTime.create({
          data: {
            organizationId: authContext.organizationId,
            supplierSkuId: row.id,
            leadTimeDays: dto.leadTimeDays,
            effectiveFrom: new Date(),
            notes: "Updated via supplier SKU mapping",
          },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SUPPLIER_SKU_UPSERTED",
          entityType: "SupplierSKU",
          entityId: row.id,
          metadataJson: {
            supplierId: supplier.id,
            skuId: sku.id,
            leadTimeDays: row.leadTimeDays,
            moqUnits: row.moqUnits,
            orderMultiple: row.orderMultiple,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return this.toMappingItem(saved);
  }

  async deactivateSupplierSku(
    authContext: AuthenticatedContext,
    supplierId: string,
    mappingId: string,
    meta: RequestMeta,
  ): Promise<{ deactivated: true }> {
    const prisma = this.prismaService.getClient();
    const mapping = await prisma.supplierSKU.findFirst({
      where: {
        id: mappingId,
        supplierId,
        organizationId: authContext.organizationId,
      },
    });
    if (!mapping) {
      throw new NotFoundException(
        "Supplier-SKU mapping not found in active organization.",
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.supplierSKU.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: mapping.id,
          },
        },
        data: { isActive: false, isPrimary: false },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SUPPLIER_SKU_DEACTIVATED",
          entityType: "SupplierSKU",
          entityId: mapping.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return { deactivated: true };
  }

  private toSupplierItem(row: {
    id: string;
    code: string;
    name: string;
    contactPerson: string | null;
    contactEmail: string | null;
    phone: string | null;
    address: string | null;
    paymentTerms: string | null;
    currencyCode: string;
    defaultLeadTimeDays: number | null;
    defaultMoqUnits: number | null;
    minOrderValue: { toNumber(): number } | number | null;
    moqNotes: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    _count: { supplierSkus: number };
  }): SupplierItem {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      contactPerson: row.contactPerson,
      contactEmail: row.contactEmail,
      phone: row.phone,
      address: row.address,
      paymentTerms: row.paymentTerms,
      currencyCode: row.currencyCode,
      defaultLeadTimeDays: row.defaultLeadTimeDays,
      defaultMoqUnits: row.defaultMoqUnits,
      minOrderValue:
        row.minOrderValue !== null ? Number(row.minOrderValue) : null,
      moqNotes: row.moqNotes,
      isActive: row.isActive,
      skuMappingsCount: row._count.supplierSkus,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toMappingItem(row: {
    id: string;
    supplierId: string;
    skuId: string;
    supplierSkuRef: string | null;
    unitCost: { toNumber(): number } | null;
    currencyCode: string;
    moqUnits: number | null;
    orderMultiple: number | null;
    minOrderValue: { toNumber(): number } | number | null;
    leadTimeDays: number | null;
    isPrimary: boolean;
    isActive: boolean;
    sku: { skuCode: string; name: string };
  }): SupplierSkuMappingItem {
    return {
      id: row.id,
      supplierId: row.supplierId,
      skuId: row.skuId,
      skuCode: row.sku.skuCode,
      skuName: row.sku.name,
      supplierSkuRef: row.supplierSkuRef,
      unitCost: row.unitCost !== null ? Number(row.unitCost) : null,
      currencyCode: row.currencyCode,
      moqUnits: row.moqUnits,
      orderMultiple: row.orderMultiple,
      minOrderValue:
        row.minOrderValue !== null ? Number(row.minOrderValue) : null,
      leadTimeDays: row.leadTimeDays,
      isPrimary: row.isPrimary,
      isActive: row.isActive,
    };
  }
}
