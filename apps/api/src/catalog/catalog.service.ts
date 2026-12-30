import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  DEFAULT_CURRENCY_CODE,
  type PaginatedResult,
  type ProductCategoryItem,
  type ProductItem,
  type SkuItem,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  CreateCategoryDto,
  CreateProductDto,
  CreateSkuDto,
  ProductListQueryDto,
  SkuListQueryDto,
  UpdateProductDto,
  UpdateSkuDto,
} from "./catalog.dto.js";

@Injectable()
export class CatalogService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async listCategories(
    authContext: AuthenticatedContext,
  ): Promise<ProductCategoryItem[]> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.productCategory.findMany({
      where: { organizationId: authContext.organizationId },
      orderBy: [{ name: "asc" }],
    });

    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      parentCategoryId: row.parentCategoryId,
    }));
  }

  async createCategory(
    authContext: AuthenticatedContext,
    dto: CreateCategoryDto,
    meta: RequestMeta,
  ): Promise<ProductCategoryItem> {
    const prisma = this.prismaService.getClient();
    const code = dto.code.trim().toUpperCase();

    const existing = await prisma.productCategory.findUnique({
      where: {
        organizationId_code: {
          organizationId: authContext.organizationId,
          code,
        },
      },
    });
    if (existing) {
      throw new ConflictException(`Category code "${code}" already exists.`);
    }

    if (dto.parentCategoryId) {
      const parent = await prisma.productCategory.findFirst({
        where: {
          id: dto.parentCategoryId,
          organizationId: authContext.organizationId,
        },
      });
      if (!parent) {
        throw new NotFoundException("Parent category not found in active organization.");
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.productCategory.create({
        data: {
          organizationId: authContext.organizationId,
          code,
          name: dto.name.trim(),
          parentCategoryId: dto.parentCategoryId ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "CATEGORY_CREATED",
          entityType: "ProductCategory",
          entityId: row.id,
          metadataJson: { code: row.code, name: row.name },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return {
      id: created.id,
      code: created.code,
      name: created.name,
      parentCategoryId: created.parentCategoryId,
    };
  }

  async listProducts(
    authContext: AuthenticatedContext,
    query: ProductListQueryDto,
  ): Promise<PaginatedResult<ProductItem>> {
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
              { productCode: { contains: search, mode: "insensitive" as const } },
              { name: { contains: search, mode: "insensitive" as const } },
              { brand: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const sortOrder = query.sortOrder ?? "asc";
    const orderBy =
      query.sortBy === "productCode"
        ? { productCode: sortOrder }
        : query.sortBy === "createdAt"
          ? { createdAt: sortOrder }
          : { name: sortOrder };

    const [total, rows] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        include: {
          category: { select: { name: true } },
          _count: { select: { skus: true } },
        },
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        productCode: row.productCode,
        name: row.name,
        brand: row.brand,
        description: row.description,
        categoryId: row.categoryId,
        categoryName: row.category?.name ?? null,
        skuCount: row._count.skus,
        isActive: row.isActive,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async createProduct(
    authContext: AuthenticatedContext,
    dto: CreateProductDto,
    meta: RequestMeta,
  ): Promise<ProductItem> {
    const prisma = this.prismaService.getClient();
    const productCode = dto.productCode.trim().toUpperCase();

    const duplicate = await prisma.product.findUnique({
      where: {
        organizationId_productCode: {
          organizationId: authContext.organizationId,
          productCode,
        },
      },
    });
    if (duplicate) {
      throw new ConflictException(`Product code "${productCode}" already exists.`);
    }

    if (dto.categoryId) {
      const category = await prisma.productCategory.findFirst({
        where: {
          id: dto.categoryId,
          organizationId: authContext.organizationId,
        },
      });
      if (!category) {
        throw new NotFoundException("Category not found in active organization.");
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.product.create({
        data: {
          organizationId: authContext.organizationId,
          productCode,
          name: dto.name.trim(),
          brand: dto.brand?.trim() || null,
          description: dto.description?.trim() || null,
          categoryId: dto.categoryId ?? null,
          isActive: dto.isActive ?? true,
        },
        include: {
          category: { select: { name: true } },
          _count: { select: { skus: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PRODUCT_CREATED",
          entityType: "Product",
          entityId: row.id,
          metadataJson: { productCode: row.productCode, name: row.name },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return {
      id: created.id,
      productCode: created.productCode,
      name: created.name,
      brand: created.brand,
      description: created.description,
      categoryId: created.categoryId,
      categoryName: created.category?.name ?? null,
      skuCount: created._count.skus,
      isActive: created.isActive,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  async updateProduct(
    authContext: AuthenticatedContext,
    productId: string,
    dto: UpdateProductDto,
    meta: RequestMeta,
  ): Promise<ProductItem> {
    const prisma = this.prismaService.getClient();

    const existing = await prisma.product.findFirst({
      where: { id: productId, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("Product not found in active organization.");
    }

    const nextCode = dto.productCode?.trim().toUpperCase();
    if (nextCode && nextCode !== existing.productCode) {
      const conflict = await prisma.product.findUnique({
        where: {
          organizationId_productCode: {
            organizationId: authContext.organizationId,
            productCode: nextCode,
          },
        },
      });
      if (conflict) {
        throw new ConflictException(`Product code "${nextCode}" already exists.`);
      }
    }

    if (dto.categoryId) {
      const category = await prisma.productCategory.findFirst({
        where: {
          id: dto.categoryId,
          organizationId: authContext.organizationId,
        },
      });
      if (!category) {
        throw new NotFoundException("Category not found in active organization.");
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.product.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: existing.id,
          },
        },
        data: {
          productCode: nextCode,
          name: dto.name?.trim(),
          brand: dto.brand === null ? null : dto.brand?.trim(),
          description: dto.description === null ? null : dto.description?.trim(),
          categoryId: dto.categoryId,
          isActive: dto.isActive,
        },
        include: {
          category: { select: { name: true } },
          _count: { select: { skus: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "PRODUCT_UPDATED",
          entityType: "Product",
          entityId: row.id,
          metadataJson: { productCode: row.productCode, isActive: row.isActive },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return {
      id: updated.id,
      productCode: updated.productCode,
      name: updated.name,
      brand: updated.brand,
      description: updated.description,
      categoryId: updated.categoryId,
      categoryName: updated.category?.name ?? null,
      skuCount: updated._count.skus,
      isActive: updated.isActive,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async setProductActive(
    authContext: AuthenticatedContext,
    productId: string,
    isActive: boolean,
    meta: RequestMeta,
  ): Promise<ProductItem> {
    return this.updateProduct(authContext, productId, { isActive }, meta);
  }

  async listSkus(
    authContext: AuthenticatedContext,
    query: SkuListQueryDto,
  ): Promise<PaginatedResult<SkuItem>> {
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
              { skuCode: { contains: search, mode: "insensitive" as const } },
              { name: { contains: search, mode: "insensitive" as const } },
              { variant: { contains: search, mode: "insensitive" as const } },
              { barcode: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const sortOrder = query.sortOrder ?? "asc";
    const orderBy =
      query.sortBy === "skuCode"
        ? { skuCode: sortOrder }
        : query.sortBy === "unitCost"
          ? { unitCost: sortOrder }
          : query.sortBy === "createdAt"
            ? { createdAt: sortOrder }
            : { name: sortOrder };

    const [total, rows] = await Promise.all([
      prisma.sKU.count({ where }),
      prisma.sKU.findMany({
        where,
        include: {
          product: {
            select: {
              name: true,
              category: { select: { name: true } },
            },
          },
          _count: {
            select: {
              inventorySnapshotItems: true,
              inventoryMovements: true,
              salesOrderItems: true,
              purchaseOrderItems: true,
            },
          },
        },
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((row) => this.toSkuItem(row)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async createSku(
    authContext: AuthenticatedContext,
    dto: CreateSkuDto,
    meta: RequestMeta,
  ): Promise<SkuItem> {
    const prisma = this.prismaService.getClient();
    const skuCode = dto.skuCode.trim().toUpperCase();

    const duplicate = await prisma.sKU.findUnique({
      where: {
        organizationId_skuCode: {
          organizationId: authContext.organizationId,
          skuCode,
        },
      },
    });
    if (duplicate) {
      throw new ConflictException(`SKU code "${skuCode}" already exists.`);
    }

    if (dto.productId) {
      const product = await prisma.product.findFirst({
        where: {
          id: dto.productId,
          organizationId: authContext.organizationId,
        },
      });
      if (!product) {
        throw new NotFoundException("Product not found in active organization.");
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.sKU.create({
        data: {
          organizationId: authContext.organizationId,
          productId: dto.productId ?? null,
          skuCode,
          name: dto.name.trim(),
          variant: dto.variant?.trim() || null,
          uom: dto.uom?.trim().toUpperCase() || "UNIT",
          barcode: dto.barcode?.trim() || null,
          costBasis: dto.costBasis ?? null,
          unitCost: dto.unitCost ?? null,
          sellingPrice: dto.sellingPrice ?? null,
          currencyCode: (dto.currencyCode ?? DEFAULT_CURRENCY_CODE).toUpperCase(),
          safetyStockDays: dto.safetyStockDays ?? null,
          reorderHorizonDays: dto.reorderHorizonDays ?? null,
          isActive: dto.isActive ?? true,
        },
        include: {
          product: {
            select: { name: true, category: { select: { name: true } } },
          },
          _count: {
            select: {
              inventorySnapshotItems: true,
              inventoryMovements: true,
              salesOrderItems: true,
              purchaseOrderItems: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SKU_CREATED",
          entityType: "SKU",
          entityId: row.id,
          metadataJson: { skuCode: row.skuCode, name: row.name },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return this.toSkuItem(created);
  }

  async updateSku(
    authContext: AuthenticatedContext,
    skuId: string,
    dto: UpdateSkuDto,
    meta: RequestMeta,
  ): Promise<SkuItem> {
    const prisma = this.prismaService.getClient();

    const existing = await prisma.sKU.findFirst({
      where: { id: skuId, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("SKU not found in active organization.");
    }

    const nextCode = dto.skuCode?.trim().toUpperCase();
    if (nextCode && nextCode !== existing.skuCode) {
      const conflict = await prisma.sKU.findUnique({
        where: {
          organizationId_skuCode: {
            organizationId: authContext.organizationId,
            skuCode: nextCode,
          },
        },
      });
      if (conflict) {
        throw new ConflictException(`SKU code "${nextCode}" already exists.`);
      }
    }

    if (dto.productId) {
      const product = await prisma.product.findFirst({
        where: {
          id: dto.productId,
          organizationId: authContext.organizationId,
        },
      });
      if (!product) {
        throw new NotFoundException("Product not found in active organization.");
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.sKU.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: existing.id,
          },
        },
        data: {
          skuCode: nextCode,
          name: dto.name?.trim(),
          productId: dto.productId,
          variant: dto.variant === null ? null : dto.variant?.trim(),
          uom: dto.uom?.trim().toUpperCase(),
          barcode: dto.barcode === null ? null : dto.barcode?.trim(),
          costBasis: dto.costBasis,
          unitCost: dto.unitCost,
          sellingPrice: dto.sellingPrice,
          currencyCode: dto.currencyCode?.toUpperCase(),
          safetyStockDays: dto.safetyStockDays,
          reorderHorizonDays: dto.reorderHorizonDays,
          isActive: dto.isActive,
        },
        include: {
          product: {
            select: { name: true, category: { select: { name: true } } },
          },
          _count: {
            select: {
              inventorySnapshotItems: true,
              inventoryMovements: true,
              salesOrderItems: true,
              purchaseOrderItems: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "SKU_UPDATED",
          entityType: "SKU",
          entityId: row.id,
          metadataJson: { skuCode: row.skuCode, isActive: row.isActive },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return this.toSkuItem(updated);
  }

  async setSkuActive(
    authContext: AuthenticatedContext,
    skuId: string,
    isActive: boolean,
    meta: RequestMeta,
  ): Promise<SkuItem> {
    return this.updateSku(authContext, skuId, { isActive }, meta);
  }

  private toSkuItem(row: {
    id: string;
    productId: string | null;
    skuCode: string;
    name: string;
    variant: string | null;
    uom: string;
    barcode: string | null;
    costBasis: string | null;
    unitCost: { toNumber(): number } | null;
    sellingPrice: { toNumber(): number } | null;
    currencyCode: string;
    safetyStockDays: number | null;
    reorderHorizonDays: number | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    product: { name: string; category: { name: string } | null } | null;
    _count: {
      inventorySnapshotItems: number;
      inventoryMovements: number;
      salesOrderItems: number;
      purchaseOrderItems: number;
    };
  }): SkuItem {
    const hasHistoricalReferences =
      row._count.inventorySnapshotItems > 0 ||
      row._count.inventoryMovements > 0 ||
      row._count.salesOrderItems > 0 ||
      row._count.purchaseOrderItems > 0;

    return {
      id: row.id,
      productId: row.productId,
      productName: row.product?.name ?? null,
      categoryName: row.product?.category?.name ?? null,
      skuCode: row.skuCode,
      name: row.name,
      variant: row.variant,
      uom: row.uom,
      barcode: row.barcode,
      costBasis: row.costBasis,
      unitCost: row.unitCost !== null ? Number(row.unitCost) : null,
      sellingPrice: row.sellingPrice !== null ? Number(row.sellingPrice) : null,
      currencyCode: row.currencyCode,
      safetyStockDays: row.safetyStockDays,
      reorderHorizonDays: row.reorderHorizonDays,
      isActive: row.isActive,
      hasHistoricalReferences,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
