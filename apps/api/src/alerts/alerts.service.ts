import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { syncOrganizationAlerts } from "@aii/database/alerts";
import type {
  AlertsSummaryStats,
  InventoryAlertItem,
  InventoryAlertStatus,
  PaginatedResult,
  PriorityBand,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  AlertNoteDto,
  AlertsQueryDto,
  AssignAlertDto,
  DismissAlertDto,
  SyncAlertsDto,
} from "./alerts.dto.js";

function deriveRelatedPath(alert: {
  alertType: string;
  skuId: string | null;
}): string {
  switch (alert.alertType) {
    case "CRITICAL_STOCKOUT":
    case "LOW_STOCK_REORDER_THRESHOLD":
    case "INSUFFICIENT_FORECAST_HISTORY":
      return alert.skuId
        ? `/app/stockout-intelligence/${alert.skuId}`
        : "/app/stockout-intelligence";
    case "EXCESS_INVENTORY":
      return "/app/excess-inventory";
    case "DELAYED_PURCHASE_ORDER":
    case "SUPPLIER_LEAD_TIME_ISSUE":
      return "/app/purchase-planning";
    case "CONFLICTING_INVENTORY_SOURCES":
    case "UNMAPPED_SKU_OR_WAREHOUSE":
      return "/app/reconciliation";
    case "FAILED_IMPORT":
    case "STALE_INVENTORY_DATA":
      return "/app/data-imports";
    default:
      return "/app/recommendations";
  }
}

@Injectable()
export class AlertsService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async sync(authContext: AuthenticatedContext, dto: SyncAlertsDto) {
    const prisma = this.prismaService.getClient();
    return syncOrganizationAlerts({
      prisma,
      organizationId: authContext.organizationId,
      triggeredByUserId: authContext.userId,
      asOfDate: dto.asOfDate ? new Date(dto.asOfDate) : new Date(),
      staleHoursThreshold: dto.staleHoursThreshold ?? 72,
    });
  }

  async summary(
    authContext: AuthenticatedContext,
  ): Promise<AlertsSummaryStats> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.inventoryAlert.findMany({
      where: { organizationId: authContext.organizationId },
      select: { status: true, severity: true },
    });

    return {
      totalOpen: rows.filter((r) => r.status === "OPEN").length,
      totalAcknowledged: rows.filter((r) => r.status === "ACKNOWLEDGED").length,
      totalResolved: rows.filter((r) => r.status === "RESOLVED").length,
      totalDismissed: rows.filter((r) => r.status === "DISMISSED").length,
      criticalOpen: rows.filter(
        (r) =>
          (r.status === "OPEN" || r.status === "ACKNOWLEDGED") &&
          r.severity === "CRITICAL",
      ).length,
      highOpen: rows.filter(
        (r) =>
          (r.status === "OPEN" || r.status === "ACKNOWLEDGED") &&
          r.severity === "HIGH",
      ).length,
      externalNotificationsEnabled: false,
      externalNotificationsNotice:
        "In-app alerts only. External email, SMS, and WhatsApp channels remain disabled until provider credentials and tenant consent are configured.",
    };
  }

  private readonly alertInclude = {
    sku: { select: { id: true, skuCode: true, name: true } },
    warehouse: { select: { id: true, code: true, name: true } },
    supplier: { select: { id: true, name: true } },
    purchaseOrder: { select: { id: true, poNumber: true } },
    assignedToUser: { select: { id: true, fullName: true } },
    acknowledgedByUser: { select: { fullName: true } },
    resolvedByUser: { select: { fullName: true } },
    alertActions: {
      orderBy: { actedAt: "desc" as const },
      include: { actorUser: { select: { fullName: true } } },
    },
  };

  private serialize(row: {
    id: string;
    organizationId: string;
    issueKey: string | null;
    alertType: string;
    severity: PriorityBand;
    status: InventoryAlertStatus;
    skuId: string | null;
    warehouseId: string | null;
    supplierId: string | null;
    purchaseOrderId: string | null;
    assignedToUserId: string | null;
    acknowledgedAt: Date | null;
    resolvedAt: Date | null;
    dismissedReason: string | null;
    reopenedCount: number;
    message: string;
    recommendedAction: string | null;
    evidenceJson: unknown;
    sourceDataJson: unknown;
    lastEvaluatedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    sku: { id: string; skuCode: string; name: string } | null;
    warehouse: { id: string; code: string; name: string } | null;
    supplier: { id: string; name: string } | null;
    purchaseOrder: { id: string; poNumber: string } | null;
    assignedToUser: { id: string; fullName: string } | null;
    acknowledgedByUser: { fullName: string } | null;
    resolvedByUser: { fullName: string } | null;
    alertActions: Array<{
      id: string;
      action: string;
      note: string | null;
      actedAt: Date;
      actorUser: { fullName: string } | null;
    }>;
  }): InventoryAlertItem {
    const rawEv = (row.evidenceJson ?? {}) as Record<string, unknown>;
    const cleanEvidence = Object.fromEntries(
      Object.entries(rawEv).filter(([k]) => k !== "_evidenceHash"),
    );

    return {
      id: row.id,
      organizationId: row.organizationId,
      issueKey: row.issueKey,
      alertType: row.alertType,
      severity: row.severity,
      status: row.status,
      skuId: row.skuId,
      skuCode: row.sku?.skuCode ?? null,
      skuName: row.sku?.name ?? null,
      warehouseId: row.warehouseId,
      warehouseCode: row.warehouse?.code ?? null,
      warehouseName: row.warehouse?.name ?? null,
      supplierId: row.supplierId,
      supplierName: row.supplier?.name ?? null,
      purchaseOrderId: row.purchaseOrderId,
      purchaseOrderNumber: row.purchaseOrder?.poNumber ?? null,
      assignedToUserId: row.assignedToUserId,
      assignedToName: row.assignedToUser?.fullName ?? null,
      acknowledgedByName: row.acknowledgedByUser?.fullName ?? null,
      acknowledgedAt: row.acknowledgedAt ? row.acknowledgedAt.toISOString() : null,
      resolvedByName: row.resolvedByUser?.fullName ?? null,
      resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
      dismissedReason: row.dismissedReason,
      reopenedCount: row.reopenedCount,
      message: row.message,
      recommendedAction: row.recommendedAction,
      evidence: cleanEvidence,
      sourceData: (row.sourceDataJson ?? {}) as Record<string, unknown>,
      relatedPath: deriveRelatedPath(row),
      actions: row.alertActions.map((a) => ({
        id: a.id,
        action: a.action,
        actorName: a.actorUser?.fullName ?? null,
        note: a.note,
        actedAt: a.actedAt.toISOString(),
      })),
      lastEvaluatedAt: row.lastEvaluatedAt
        ? row.lastEvaluatedAt.toISOString()
        : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(
    authContext: AuthenticatedContext,
    query: AlertsQueryDto,
  ): Promise<PaginatedResult<InventoryAlertItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.alertType ? { alertType: query.alertType } : {}),
      ...(query.severity ? { severity: query.severity } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.skuId ? { skuId: query.skuId } : {}),
      ...(query.assignedToUserId
        ? { assignedToUserId: query.assignedToUserId }
        : {}),
      ...(search
        ? {
            OR: [
              { message: { contains: search, mode: "insensitive" as const } },
              { alertType: { contains: search, mode: "insensitive" as const } },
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
    };

    const [total, rows] = await Promise.all([
      prisma.inventoryAlert.count({ where }),
      prisma.inventoryAlert.findMany({
        where,
        include: this.alertInclude,
        orderBy: [{ severity: "asc" }, { updatedAt: "desc" }],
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
    alertId: string,
  ): Promise<InventoryAlertItem> {
    const prisma = this.prismaService.getClient();
    const row = await prisma.inventoryAlert.findFirst({
      where: { id: alertId, organizationId: authContext.organizationId },
      include: this.alertInclude,
    });
    if (!row) {
      throw new NotFoundException("Alert not found in this organization.");
    }
    return this.serialize(row);
  }

  async assign(
    authContext: AuthenticatedContext,
    alertId: string,
    dto: AssignAlertDto,
    meta: RequestMeta,
  ): Promise<InventoryAlertItem> {
    const prisma = this.prismaService.getClient();
    const [existing, member] = await Promise.all([
      prisma.inventoryAlert.findFirst({
        where: { id: alertId, organizationId: authContext.organizationId },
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
      throw new NotFoundException("Alert not found in this organization.");
    }
    if (!member) {
      throw new BadRequestException(
        "Assignee must be an active member of the current organization.",
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.inventoryAlert.update({
        where: { id: existing.id },
        data: { assignedToUserId: dto.assigneeUserId },
      });
      await tx.inventoryAlertAction.create({
        data: {
          organizationId: authContext.organizationId,
          alertId: existing.id,
          actorUserId: authContext.userId,
          action: "ASSIGNED",
          note:
            dto.note?.trim() ||
            `Assigned alert to ${member.user.fullName}.`,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "ALERT_ASSIGNED",
          entityType: "InventoryAlert",
          entityId: existing.id,
          metadataJson: { assigneeUserId: dto.assigneeUserId },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getOne(authContext, existing.id);
  }

  async acknowledge(
    authContext: AuthenticatedContext,
    alertId: string,
    dto: AlertNoteDto,
    meta: RequestMeta,
  ): Promise<InventoryAlertItem> {
    return this.updateAlertStatus(
      authContext,
      alertId,
      "ACKNOWLEDGED",
      "ACKNOWLEDGED",
      dto.note?.trim() || "Alert acknowledged",
      meta,
    );
  }

  async resolve(
    authContext: AuthenticatedContext,
    alertId: string,
    dto: AlertNoteDto,
    meta: RequestMeta,
  ): Promise<InventoryAlertItem> {
    return this.updateAlertStatus(
      authContext,
      alertId,
      "RESOLVED",
      "RESOLVED",
      dto.note?.trim() || "Alert resolved manually",
      meta,
    );
  }

  async dismiss(
    authContext: AuthenticatedContext,
    alertId: string,
    dto: DismissAlertDto,
    meta: RequestMeta,
  ): Promise<InventoryAlertItem> {
    return this.updateAlertStatus(
      authContext,
      alertId,
      "DISMISSED",
      "DISMISSED",
      dto.reason.trim(),
      meta,
    );
  }

  private async updateAlertStatus(
    authContext: AuthenticatedContext,
    alertId: string,
    status: InventoryAlertStatus,
    action: string,
    note: string,
    meta: RequestMeta,
  ): Promise<InventoryAlertItem> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.inventoryAlert.findFirst({
      where: { id: alertId, organizationId: authContext.organizationId },
    });
    if (!existing) {
      throw new NotFoundException("Alert not found in this organization.");
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.inventoryAlert.update({
        where: { id: existing.id },
        data: {
          status,
          ...(status === "ACKNOWLEDGED"
            ? { acknowledgedByUserId: authContext.userId, acknowledgedAt: now }
            : {}),
          ...(status === "RESOLVED"
            ? { resolvedByUserId: authContext.userId, resolvedAt: now }
            : {}),
          ...(status === "DISMISSED" ? { dismissedReason: note } : {}),
        },
      });
      await tx.inventoryAlertAction.create({
        data: {
          organizationId: authContext.organizationId,
          alertId: existing.id,
          actorUserId: authContext.userId,
          action,
          note,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: `ALERT_${status}`,
          entityType: "InventoryAlert",
          entityId: existing.id,
          metadataJson: { from: existing.status, to: status, note },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getOne(authContext, existing.id);
  }
}
