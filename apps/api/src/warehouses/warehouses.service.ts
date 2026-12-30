import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { PaginatedResult, WarehouseItem } from "@aii/shared";
import { validateTimezoneOrThrow } from "../auth/auth.service.js";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  CreateWarehouseDto,
  UpdateWarehouseDto,
  WarehouseListQueryDto,
} from "./warehouses.dto.js";

@Injectable()
export class WarehousesService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async listWarehouses(
    authContext: AuthenticatedContext,
    query: WarehouseListQueryDto,
  ): Promise<PaginatedResult<WarehouseItem>> {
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
              { city: { contains: search, mode: "insensitive" as const } },
              { state: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const sortOrder = query.sortOrder ?? "asc";
    const orderBy =
      query.sortBy === "code"
        ? { code: sortOrder }
        : query.sortBy === "city"
          ? { city: sortOrder }
          : query.sortBy === "createdAt"
            ? { createdAt: sortOrder }
            : { name: sortOrder };

    const [total, rows] = await Promise.all([
      prisma.warehouse.count({ where }),
      prisma.warehouse.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((row) => this.toWarehouseItem(row)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async createWarehouse(
    authContext: AuthenticatedContext,
    dto: CreateWarehouseDto,
    meta: RequestMeta,
  ): Promise<WarehouseItem> {
    const prisma = this.prismaService.getClient();
    const code = dto.code.trim().toUpperCase();
    const timezone = dto.timezone?.trim()
      ? validateTimezoneOrThrow(dto.timezone.trim())
      : null;

    const duplicate = await prisma.warehouse.findUnique({
      where: {
        organizationId_code: {
          organizationId: authContext.organizationId,
          code,
        },
      },
    });
    if (duplicate) {
      throw new ConflictException(`Warehouse code "${code}" already exists.`);
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.warehouse.create({
        data: {
          organizationId: authContext.organizationId,
          code,
          name: dto.name.trim(),
          city: dto.city?.trim() || null,
          state: dto.state?.trim() || null,
          address: dto.address?.trim() || null,
          timezone,
          notes: dto.notes?.trim() || null,
          countryCode: (dto.countryCode ?? "IN").toUpperCase(),
          isFulfillmentEnabled: dto.isFulfillmentEnabled ?? true,
          isActive: dto.isActive ?? true,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "WAREHOUSE_CREATED",
          entityType: "Warehouse",
          entityId: row.id,
          metadataJson: { code: row.code, name: row.name },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return this.toWarehouseItem(created);
  }

  async updateWarehouse(
    authContext: AuthenticatedContext,
    warehouseId: string,
    dto: UpdateWarehouseDto,
    meta: RequestMeta,
  ): Promise<WarehouseItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.warehouse.findFirst({
      where: { id: warehouseId, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("Warehouse not found in active organization.");
    }

    const nextCode = dto.code?.trim().toUpperCase();
    if (nextCode && nextCode !== existing.code) {
      const conflict = await prisma.warehouse.findUnique({
        where: {
          organizationId_code: {
            organizationId: authContext.organizationId,
            code: nextCode,
          },
        },
      });
      if (conflict) {
        throw new ConflictException(`Warehouse code "${nextCode}" already exists.`);
      }
    }

    const nextTimezone =
      dto.timezone === null
        ? null
        : dto.timezone?.trim()
          ? validateTimezoneOrThrow(dto.timezone.trim())
          : undefined;

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.warehouse.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: existing.id,
          },
        },
        data: {
          code: nextCode,
          name: dto.name?.trim(),
          city: dto.city === null ? null : dto.city?.trim(),
          state: dto.state === null ? null : dto.state?.trim(),
          address: dto.address === null ? null : dto.address?.trim(),
          timezone: nextTimezone,
          notes: dto.notes === null ? null : dto.notes?.trim(),
          countryCode: dto.countryCode?.toUpperCase(),
          isFulfillmentEnabled: dto.isFulfillmentEnabled,
          isActive: dto.isActive,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "WAREHOUSE_UPDATED",
          entityType: "Warehouse",
          entityId: row.id,
          metadataJson: { code: row.code, isActive: row.isActive },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      return row;
    });

    return this.toWarehouseItem(updated);
  }

  async setWarehouseActive(
    authContext: AuthenticatedContext,
    warehouseId: string,
    isActive: boolean,
    meta: RequestMeta,
  ): Promise<WarehouseItem> {
    return this.updateWarehouse(authContext, warehouseId, { isActive }, meta);
  }

  private toWarehouseItem(row: {
    id: string;
    code: string;
    name: string;
    city: string | null;
    state: string | null;
    address: string | null;
    timezone: string | null;
    notes: string | null;
    countryCode: string;
    isFulfillmentEnabled: boolean;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): WarehouseItem {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      city: row.city,
      state: row.state,
      address: row.address,
      timezone: row.timezone,
      notes: row.notes,
      countryCode: row.countryCode,
      isFulfillmentEnabled: row.isFulfillmentEnabled,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
