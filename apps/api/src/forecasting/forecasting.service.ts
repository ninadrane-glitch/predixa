import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  runDemandAndStockoutIntelligence,
  simulateSkuStockoutScenario,
} from "@aii/database/forecasting";
import { buildWarehouseStockActions } from "@aii/shared";
import type {
  CleanDemandDayEntry,
  DemandForecastItem,
  ForecastAccuracyItem,
  PaginatedResult,
  StockoutProjectionPoint,
  StockoutRiskItem,
  StockoutRiskLabel,
  StockoutRiskListResult,
  StockoutRiskSummary,
  StockoutSimulationResponse,
  WarehouseStockAction,
} from "@aii/shared";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  AccuracyListQueryDto,
  ForecastListQueryDto,
  RunForecastingDto,
  SimulateStockoutDto,
  StockoutListQueryDto,
  WarehouseActionsQueryDto,
} from "./forecasting.dto.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

@Injectable()
export class ForecastingService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async runIntelligence(
    authContext: AuthenticatedContext,
    dto: RunForecastingDto,
  ) {
    const prisma = this.prismaService.getClient();

    if (dto.weights) {
      const sum =
        dto.weights.ma7Weight + dto.weights.ma30Weight + dto.weights.ma60Weight;
      if (Math.abs(sum - 1) > 0.001) {
        throw new BadRequestException(
          `Weighted moving average weights must sum strictly to 1.0 (got ${String(sum)}).`,
        );
      }
    }

    if (dto.skuId) {
      const sku = await prisma.sKU.findFirst({
        where: { id: dto.skuId, organizationId: authContext.organizationId },
        select: { id: true },
      });
      if (!sku) {
        throw new NotFoundException("SKU not found in this organization.");
      }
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
        throw new NotFoundException("Warehouse not found in this organization.");
      }
    }

    return runDemandAndStockoutIntelligence({
      prisma,
      organizationId: authContext.organizationId,
      triggeredByUserId: authContext.userId,
      method: dto.method,
      weights: dto.weights,
      planningHorizonDays: dto.planningHorizonDays,
      highRiskBufferPct: dto.highRiskBufferPct,
      skuId: dto.skuId,
      warehouseId: dto.warehouseId,
      asOfDate: dto.asOfDate ? new Date(dto.asOfDate) : new Date(),
    });
  }

  async listForecasts(
    authContext: AuthenticatedContext,
    query: ForecastListQueryDto,
  ): Promise<PaginatedResult<DemandForecastItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      isLatest: true,
      ...(query.level === "SKU" ? { warehouseId: null } : {}),
      ...(query.level === "WAREHOUSE" ? { warehouseId: { not: null } } : {}),
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.method ? { methodCode: query.method } : {}),
      ...(query.confidenceStatus
        ? { confidenceStatus: query.confidenceStatus }
        : {}),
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
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.demandForecast.count({ where }),
      prisma.demandForecast.findMany({
        where,
        include: {
          sku: {
            select: {
              skuCode: true,
              name: true,
              product: {
                select: {
                  categoryId: true,
                  category: { select: { name: true } },
                },
              },
            },
          },
          warehouse: { select: { code: true, name: true } },
        },
        orderBy: [{ confidenceStatus: "asc" }, { expectedDailyQty: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    // Fetch current stock for each SKU to show alongside forecast
    const skuIds = [...new Set(rows.map((r) => r.skuId))];
    const latestRun = skuIds.length > 0
      ? await prisma.calculationRun.findFirst({
          where: { organizationId: authContext.organizationId },
          orderBy: { startedAt: "desc" },
          select: { id: true },
        })
      : null;
    const latestCalcs = latestRun
      ? await prisma.inventoryCalculationResult.findMany({
          where: {
            organizationId: authContext.organizationId,
            calculationRunId: latestRun.id,
            skuId: { in: skuIds },
          },
          select: { skuId: true, warehouseId: true, availableQty: true },
        })
      : [];
    const stockMap = new Map<string, number>();
    for (const c of latestCalcs) {
      const key = `${c.skuId}:${c.warehouseId ?? "ALL"}`;
      stockMap.set(key, (stockMap.get(key) ?? 0) + (typeof c.availableQty === "number" ? c.availableQty : Number(c.availableQty ?? 0)));
    }
    // Also aggregate SKU-level totals
    for (const c of latestCalcs) {
      const skuKey = `${c.skuId}:ALL`;
      if (c.warehouseId) {
        stockMap.set(skuKey, (stockMap.get(skuKey) ?? 0));
      }
    }
    // Sum all warehouse-level stock for SKU-level forecasts
    for (const sid of skuIds) {
      const total = latestCalcs
        .filter((c) => c.skuId === sid)
        .reduce((sum, c) => sum + (typeof c.availableQty === "number" ? c.availableQty : Number(c.availableQty ?? 0)), 0);
      stockMap.set(`${sid}:ALL`, total);
    }

    return {
      items: rows.map((r) => {
        const stockKey = `${r.skuId}:${r.warehouseId ?? "ALL"}`;
        const currentStock = stockMap.get(stockKey) ?? null;
        const dailyQty = toNum(r.expectedDailyQty);
        const daysOfStock = currentStock !== null && dailyQty !== null && dailyQty > 0
          ? Math.round(currentStock / dailyQty)
          : null;
        return {
          id: r.id,
          skuId: r.skuId,
          skuCode: r.sku.skuCode,
          skuName: r.sku.name,
          categoryId: r.sku.product?.categoryId ?? null,
          categoryName: r.sku.product?.category?.name ?? null,
          warehouseId: r.warehouseId,
          warehouseCode: r.warehouse?.code ?? null,
          warehouseName: r.warehouse?.name ?? null,
          scopeKey: r.scopeKey,
          methodCode: r.methodCode,
          expectedDailyQty: dailyQty,
          proj7d: toNum(r.proj7d),
          proj15d: toNum(r.proj15d),
          proj30d: toNum(r.proj30d),
          proj60d: toNum(r.proj60d),
          proj90d: toNum(r.proj90d),
          windowStartDate: r.windowStartDate
            ? r.windowStartDate.toISOString().slice(0, 10)
            : null,
          windowEndDate: r.windowEndDate
            ? r.windowEndDate.toISOString().slice(0, 10)
            : null,
          historyDaysUsed: r.historyDaysUsed,
          grossUnitsSold: r.grossUnitsSold,
          returnedUnits: r.returnedUnits,
          stockoutSuppressedDays: r.stockoutSuppressedDays,
          confidenceStatus: r.confidenceStatus,
          currentStock,
          daysOfStock,
          warnings: Array.isArray(r.warningsJson)
            ? (r.warningsJson as Array<{ code: string; message: string }>)
            : [],
          calculatedAt: r.calculatedAt.toISOString(),
        };
      }),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /**
   * Which warehouse is running low, and what to do about it.
   *
   * The forecast list answers "how much will sell"; this answers "where the
   * stock needs to be". It reads the latest forecasts and the reconciled
   * positions, and hands both to a pure function so the arithmetic is
   * deterministic and testable.
   */
  async listWarehouseActions(
    authContext: AuthenticatedContext,
    query: WarehouseActionsQueryDto,
  ): Promise<{
    items: WarehouseStockAction[];
    coverDays: number;
    method: string | null;
    calculatedAt: string;
    totals: { critical: number; warning: number; healthy: number };
    warnings: string[];
  }> {
    const prisma = this.prismaService.getClient();
    // Always from the verified session, never from the request.
    const organizationId = authContext.organizationId;
    const coverDays = query.coverDays ?? 30;
    const warnings: string[] = [];

    // Several methods can be current at once, so one must be chosen or the same
    // SKU and warehouse would be listed once per method. The organization's own
    // default wins; if it produced no forecast, fall back to whatever did and
    // say so rather than silently showing another method's numbers.
    let method: string | null = query.method ?? null;
    if (!method) {
      const [org, present] = await Promise.all([
        prisma.organization.findUnique({
          where: { id: organizationId },
          select: { defaultForecastMethod: true },
        }),
        prisma.demandForecast.groupBy({
          by: ["methodCode"],
          where: { organizationId, isLatest: true },
          _count: { _all: true },
        }),
      ]);
      const available = new Set(present.map((p) => p.methodCode));
      if (org?.defaultForecastMethod && available.has(org.defaultForecastMethod)) {
        method = org.defaultForecastMethod;
      } else if (present.length > 0) {
        const best = [...present].sort((a, b) => b._count._all - a._count._all)[0]!;
        method = best.methodCode;
        if (org?.defaultForecastMethod) {
          warnings.push(
            `Your default method (${org.defaultForecastMethod}) has no current forecast, so ${method} is shown instead.`,
          );
        }
      }
    }

    const [forecasts, positions] = await Promise.all([
      prisma.demandForecast.findMany({
        where: {
          organizationId,
          isLatest: true,
          ...(method ? { methodCode: method } : {}),
        },
        select: {
          skuId: true,
          warehouseId: true,
          expectedDailyQty: true,
          confidenceStatus: true,
          methodCode: true,
          sku: { select: { skuCode: true, name: true } },
          warehouse: { select: { name: true, code: true } },
        },
      }),
      prisma.reconciledInventoryPosition.findMany({
        where: { organizationId, status: { not: "CONFLICT_UNRESOLVED" } },
        select: {
          skuId: true,
          warehouseId: true,
          availableQty: true,
          warehouse: { select: { name: true } },
        },
      }),
    ]);

    if (forecasts.length === 0) {
      warnings.push(
        "No current forecast exists. Upload sales history, then run the forecast.",
      );
    }

    const items = buildWarehouseStockActions(
      forecasts.map((f) => ({
        skuId: f.skuId,
        skuCode: f.sku.skuCode,
        skuName: f.sku.name,
        warehouseId: f.warehouseId,
        warehouseName: f.warehouse?.name ?? null,
        // Missing stays missing: a forecast without a quantity is not zero demand.
        expectedDailyQty: f.expectedDailyQty === null ? null : Number(f.expectedDailyQty),
        confidenceStatus: f.confidenceStatus,
        methodCode: f.methodCode,
      })),
      positions
        .filter((p): p is typeof p & { warehouseId: string } => p.warehouseId !== null)
        .map((p) => ({
          skuId: p.skuId,
          warehouseId: p.warehouseId,
          warehouseName: p.warehouse?.name ?? "",
          availableQty: p.availableQty === null ? null : Number(p.availableQty),
        })),
      { coverDays },
    );

    // Only plan products that appear in the latest stock inventory. A product
    // that sells but has no row in any warehouse's stock file cannot be mapped
    // to a location, so it is left out of this view (per user request). It is
    // still counted in the warning below so nothing is dropped silently.
    const stockedSkuIds = new Set(positions.map((p) => p.skuId));
    const notInStockSkuCount = new Set(
      items.filter((i) => !stockedSkuIds.has(i.skuId)).map((i) => i.skuId),
    ).size;
    if (notInStockSkuCount > 0) {
      warnings.push(
        `${notInStockSkuCount} product${notInStockSkuCount === 1 ? "" : "s"} that sold ${notInStockSkuCount === 1 ? "is" : "are"} not in your latest stock upload, so ${notInStockSkuCount === 1 ? "it is" : "they are"} not shown here. Add ${notInStockSkuCount === 1 ? "it" : "them"} to a stock file to plan ${notInStockSkuCount === 1 ? "it" : "them"}.`,
      );
    }

    const filtered = items.filter((item) => {
      if (!stockedSkuIds.has(item.skuId)) return false;
      if (query.warehouseId && item.warehouseId !== query.warehouseId) return false;
      if (query.search) {
        const needle = query.search.toLowerCase();
        const haystack =
          `${item.skuCode} ${item.skuName} ${item.warehouseName ?? ""}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });

    return {
      items: filtered,
      coverDays,
      method,
      calculatedAt: new Date().toISOString(),
      totals: {
        critical: filtered.filter((i) => i.urgency === "CRITICAL").length,
        warning: filtered.filter((i) => i.urgency === "WARNING").length,
        healthy: filtered.filter((i) => i.urgency === "HEALTHY").length,
      },
      warnings,
    };
  }

  async listAccuracy(
    authContext: AuthenticatedContext,
    query: AccuracyListQueryDto,
  ): Promise<PaginatedResult<ForecastAccuracyItem>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.method ? { methodCode: query.method } : {}),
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
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.forecastAccuracy.count({ where }),
      prisma.forecastAccuracy.findMany({
        where,
        include: {
          sku: { select: { skuCode: true, name: true } },
          warehouse: { select: { code: true } },
        },
        orderBy: [{ periodEnd: "desc" }, { calculatedAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        skuId: r.skuId,
        skuCode: r.sku.skuCode,
        skuName: r.sku.name,
        warehouseId: r.warehouseId,
        warehouseCode: r.warehouse?.code ?? null,
        scopeKey: r.scopeKey,
        methodCode: r.methodCode,
        periodStart: r.periodStart.toISOString().slice(0, 10),
        periodEnd: r.periodEnd.toISOString().slice(0, 10),
        forecastedQty: toNum(r.forecastedQty) ?? 0,
        actualQty: toNum(r.actualQty) ?? 0,
        wape: toNum(r.wape),
        bias: toNum(r.bias),
        status: r.status,
        explanation: r.explanation,
        calculatedAt: r.calculatedAt.toISOString(),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getSkuForecastDetail(
    authContext: AuthenticatedContext,
    skuId: string,
  ): Promise<{
    sku: { id: string; skuCode: string; name: string };
    forecasts: DemandForecastItem[];
    accuracies: ForecastAccuracyItem[];
    dailySeries: CleanDemandDayEntry[];
  }> {
    const prisma = this.prismaService.getClient();
    const sku = await prisma.sKU.findFirst({
      where: { id: skuId, organizationId: authContext.organizationId },
      select: { id: true, skuCode: true, name: true },
    });
    if (!sku) {
      throw new NotFoundException("SKU not found in this organization.");
    }

    const [forecastRows, accuracyRows, dailySales, returns, snaps] =
      await Promise.all([
        prisma.demandForecast.findMany({
          where: {
            organizationId: authContext.organizationId,
            skuId: sku.id,
            isLatest: true,
          },
          include: {
            sku: {
              select: {
                skuCode: true,
                name: true,
                product: {
                  select: {
                    categoryId: true,
                    category: { select: { name: true } },
                  },
                },
              },
            },
            warehouse: { select: { code: true, name: true } },
          },
          orderBy: { warehouseId: "asc" },
        }),
        prisma.forecastAccuracy.findMany({
          where: { organizationId: authContext.organizationId, skuId: sku.id },
          include: {
            sku: { select: { skuCode: true, name: true } },
            warehouse: { select: { code: true } },
          },
          orderBy: { periodEnd: "desc" },
        }),
        prisma.salesDaily.findMany({
          where: { organizationId: authContext.organizationId, skuId: sku.id },
          orderBy: { salesDate: "asc" },
        }),
        prisma.salesReturn.findMany({
          where: { organizationId: authContext.organizationId, skuId: sku.id },
          orderBy: { returnDate: "asc" },
        }),
        prisma.inventorySnapshotItem.findMany({
          where: {
            organizationId: authContext.organizationId,
            skuId: sku.id,
            OR: [{ availableQty: 0 }, { onHandQty: 0 }],
          },
          include: { snapshot: { select: { snapshotAt: true } } },
        }),
      ]);

    const zeroDates = new Set(
      snaps.map((s) => s.snapshot.snapshotAt.toISOString().slice(0, 10)),
    );
    const seriesByDay = new Map<
      string,
      { grossUnits: number; returnedUnits: number }
    >();
    for (const s of dailySales) {
      const d = s.salesDate.toISOString().slice(0, 10);
      const cur = seriesByDay.get(d) ?? { grossUnits: 0, returnedUnits: 0 };
      cur.grossUnits += s.unitsSold;
      seriesByDay.set(d, cur);
    }
    for (const r of returns) {
      const d = r.returnDate.toISOString().slice(0, 10);
      const cur = seriesByDay.get(d) ?? { grossUnits: 0, returnedUnits: 0 };
      cur.returnedUnits += r.returnedQty;
      seriesByDay.set(d, cur);
    }
    const dailySeries: CleanDemandDayEntry[] = Array.from(seriesByDay.keys())
      .sort()
      .map((date) => {
        const entry = seriesByDay.get(date)!;
        const net = Math.max(0, entry.grossUnits - entry.returnedUnits);
        return {
          date,
          grossUnits: entry.grossUnits,
          returnedUnits: entry.returnedUnits,
          netUnits: net,
          isStockoutSuppressed: zeroDates.has(date) && net === 0,
        };
      });

    // Fetch current stock for this SKU from the latest calculation run
    const detailLatestRun = await prisma.calculationRun.findFirst({
      where: { organizationId: authContext.organizationId },
      orderBy: { startedAt: "desc" },
      select: { id: true },
    });
    const skuCalcs = detailLatestRun
      ? await prisma.inventoryCalculationResult.findMany({
          where: {
            organizationId: authContext.organizationId,
            calculationRunId: detailLatestRun.id,
            skuId: sku.id,
          },
          select: { warehouseId: true, availableQty: true },
        })
      : [];
    const detailStockMap = new Map<string, number>();
    let totalSkuStock = 0;
    for (const c of skuCalcs) {
      const qty = typeof c.availableQty === "number" ? c.availableQty : Number(c.availableQty ?? 0);
      if (c.warehouseId) detailStockMap.set(c.warehouseId, qty);
      totalSkuStock += qty;
    }

    return {
      sku,
      forecasts: forecastRows.map((r) => {
        const stock = r.warehouseId ? (detailStockMap.get(r.warehouseId) ?? null) : totalSkuStock;
        const dailyQty = toNum(r.expectedDailyQty);
        const daysOfStock = stock !== null && dailyQty !== null && dailyQty > 0
          ? Math.round(stock / dailyQty)
          : null;
        return {
          id: r.id,
          skuId: r.skuId,
          skuCode: r.sku.skuCode,
          skuName: r.sku.name,
          categoryId: r.sku.product?.categoryId ?? null,
          categoryName: r.sku.product?.category?.name ?? null,
          warehouseId: r.warehouseId,
          warehouseCode: r.warehouse?.code ?? null,
          warehouseName: r.warehouse?.name ?? null,
          scopeKey: r.scopeKey,
          methodCode: r.methodCode,
          expectedDailyQty: dailyQty,
          proj7d: toNum(r.proj7d),
          proj15d: toNum(r.proj15d),
          proj30d: toNum(r.proj30d),
          proj60d: toNum(r.proj60d),
          proj90d: toNum(r.proj90d),
          windowStartDate: r.windowStartDate
            ? r.windowStartDate.toISOString().slice(0, 10)
            : null,
          windowEndDate: r.windowEndDate
            ? r.windowEndDate.toISOString().slice(0, 10)
            : null,
          historyDaysUsed: r.historyDaysUsed,
          grossUnitsSold: r.grossUnitsSold,
          returnedUnits: r.returnedUnits,
          stockoutSuppressedDays: r.stockoutSuppressedDays,
          confidenceStatus: r.confidenceStatus,
          currentStock: stock,
          daysOfStock,
          warnings: Array.isArray(r.warningsJson)
            ? (r.warningsJson as Array<{ code: string; message: string }>)
            : [],
          calculatedAt: r.calculatedAt.toISOString(),
        };
      }),
      accuracies: accuracyRows.map((r) => ({
        id: r.id,
        skuId: r.skuId,
        skuCode: r.sku.skuCode,
        skuName: r.sku.name,
        warehouseId: r.warehouseId,
        warehouseCode: r.warehouse?.code ?? null,
        scopeKey: r.scopeKey,
        methodCode: r.methodCode,
        periodStart: r.periodStart.toISOString().slice(0, 10),
        periodEnd: r.periodEnd.toISOString().slice(0, 10),
        forecastedQty: toNum(r.forecastedQty) ?? 0,
        actualQty: toNum(r.actualQty) ?? 0,
        wape: toNum(r.wape),
        bias: toNum(r.bias),
        status: r.status,
        explanation: r.explanation,
        calculatedAt: r.calculatedAt.toISOString(),
      })),
      dailySeries,
    };
  }

  async listStockoutRisks(
    authContext: AuthenticatedContext,
    query: StockoutListQueryDto,
  ): Promise<StockoutRiskListResult> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();

    // Only snapshots for SKUs and warehouses that are still active count, so
    // this list matches the dashboard's scope (both derive from active masters)
    // and an archived SKU/warehouse never inflates the risk tallies.
    const skuFilter: Record<string, unknown> = { isActive: true };
    if (query.categoryId) {
      skuFilter.product = { categoryId: query.categoryId };
    }

    // The scope shared by the list and its summary: org + active masters +
    // warehouse/category/search filters. The riskLabel filter is applied on
    // top of this for the list only, so the summary always reports every band.
    const scopeWhere = {
      organizationId: authContext.organizationId,
      sku: skuFilter,
      warehouse: { isActive: true },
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

    const where = {
      ...scopeWhere,
      ...(query.riskLabel ? { riskLabel: query.riskLabel } : {}),
    };

    const summary = await this.buildStockoutRiskSummary(scopeWhere);

    const [total, rows] = await Promise.all([
      prisma.stockoutRiskSnapshot.count({ where }),
      prisma.stockoutRiskSnapshot.findMany({
        where,
        include: {
          sku: {
            select: {
              skuCode: true,
              name: true,
              product: {
                select: {
                  categoryId: true,
                  category: { select: { name: true } },
                },
              },
            },
          },
          warehouse: { select: { code: true, name: true } },
        },
        orderBy: [{ riskLabel: "asc" }, { daysUntilStockout: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        skuId: r.skuId,
        skuCode: r.sku.skuCode,
        skuName: r.sku.name,
        categoryId: r.sku.product?.categoryId ?? null,
        categoryName: r.sku.product?.category?.name ?? null,
        warehouseId: r.warehouseId,
        warehouseCode: r.warehouse.code,
        warehouseName: r.warehouse.name,
        riskLabel: r.riskLabel,
        availableQty: r.availableQty,
        eligibleInboundQty: r.eligibleInboundQty,
        forecastMethod: r.forecastMethod,
        forecastDailyDemand: toNum(r.forecastDailyDemand),
        simpleStockCoverDays: toNum(r.simpleStockCoverDays),
        timePhasedStockoutDate: r.timePhasedStockoutDate
          ? r.timePhasedStockoutDate.toISOString().slice(0, 10)
          : null,
        daysUntilStockout: r.daysUntilStockout,
        firstShortageBeforeInbound: r.firstShortageBeforeInbound,
        supplierLeadTimeDays: r.supplierLeadTimeDays,
        feasibleReplenishmentDate: r.feasibleReplenishmentDate
          ? r.feasibleReplenishmentDate.toISOString().slice(0, 10)
          : null,
        reorderPointQty: toNum(r.reorderPointQty),
        highRiskThresholdQty: toNum(r.highRiskThresholdQty),
        planningHorizonDays: r.planningHorizonDays,
        latestInventoryAt: r.latestInventoryAt
          ? r.latestInventoryAt.toISOString()
          : null,
        latestSalesDate: r.latestSalesDate
          ? r.latestSalesDate.toISOString().slice(0, 10)
          : null,
        projectedCurve: (r.projectedCurveJson ?? []) as unknown as StockoutProjectionPoint[],
        thresholdExplanation: r.thresholdExplanation,
        warnings: Array.isArray(r.warningsJson)
          ? (r.warningsJson as Array<{ code: string; message: string }>)
          : [],
        calculatedAt: r.calculatedAt.toISOString(),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      summary,
    };
  }

  /**
   * Counts the whole stockout-risk dataset in the given scope (every risk band)
   * so the page's KPI tiles are exact no matter the page size. A "position" is
   * one (SKU, warehouse) snapshot; "products" is the distinct SKUs behind them.
   * Deterministic: it reads only the id columns and tallies them in code.
   */
  private async buildStockoutRiskSummary(scopeWhere: {
    organizationId: string;
    [key: string]: unknown;
  }): Promise<StockoutRiskSummary> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.stockoutRiskSnapshot.findMany({
      where: scopeWhere,
      select: { skuId: true, riskLabel: true },
    });

    const emptyBucket = (): { positions: number; products: Set<string> } => ({
      positions: 0,
      products: new Set<string>(),
    });
    const buckets: Record<
      StockoutRiskLabel,
      { positions: number; products: Set<string> }
    > = {
      CRITICAL: emptyBucket(),
      HIGH: emptyBucket(),
      MEDIUM: emptyBucket(),
      HEALTHY: emptyBucket(),
      UNAVAILABLE: emptyBucket(),
    };
    const allProducts = new Set<string>();
    const criticalProducts = new Set<string>();
    const atRiskProducts = new Set<string>();

    for (const row of rows) {
      const label = row.riskLabel as StockoutRiskLabel;
      const bucket = buckets[label];
      if (!bucket) continue;
      bucket.positions += 1;
      bucket.products.add(row.skuId);
      allProducts.add(row.skuId);
      if (label === "CRITICAL") {
        criticalProducts.add(row.skuId);
        atRiskProducts.add(row.skuId);
      } else if (label === "HIGH") {
        atRiskProducts.add(row.skuId);
      }
    }

    const byLabel = Object.fromEntries(
      Object.entries(buckets).map(([label, bucket]) => [
        label,
        { positions: bucket.positions, products: bucket.products.size },
      ]),
    ) as StockoutRiskSummary["byLabel"];

    return {
      totalPositions: rows.length,
      totalProducts: allProducts.size,
      byLabel,
      criticalProducts: criticalProducts.size,
      atRiskProducts: atRiskProducts.size,
    };
  }

  async getSkuStockoutDetail(
    authContext: AuthenticatedContext,
    skuId: string,
  ): Promise<{
    sku: { id: string; skuCode: string; name: string };
    positions: StockoutRiskItem[];
    inboundOrders: Array<{
      type: "PO" | "TRANSFER";
      number: string;
      warehouseCode: string;
      status: string;
      openQty: number;
      expectedDate: string | null;
    }>;
  }> {
    const prisma = this.prismaService.getClient();
    const sku = await prisma.sKU.findFirst({
      where: { id: skuId, organizationId: authContext.organizationId },
      select: { id: true, skuCode: true, name: true },
    });
    if (!sku) {
      throw new NotFoundException("SKU not found in this organization.");
    }

    const [riskRows, poLines, transferLines] = await Promise.all([
      prisma.stockoutRiskSnapshot.findMany({
        where: { organizationId: authContext.organizationId, skuId: sku.id },
        include: {
          sku: {
            select: {
              skuCode: true,
              name: true,
              product: {
                select: {
                  categoryId: true,
                  category: { select: { name: true } },
                },
              },
            },
          },
          warehouse: { select: { code: true, name: true } },
        },
        orderBy: [{ riskLabel: "asc" }],
      }),
      prisma.purchaseOrderItem.findMany({
        where: { organizationId: authContext.organizationId, skuId: sku.id },
        include: {
          purchaseOrder: {
            select: {
              poNumber: true,
              status: true,
              expectedDeliveryDate: true,
              destinationWarehouse: { select: { code: true } },
            },
          },
        },
      }),
      prisma.stockTransferItem.findMany({
        where: { organizationId: authContext.organizationId, skuId: sku.id },
        include: {
          stockTransfer: {
            select: {
              transferNumber: true,
              status: true,
              expectedArrivalDate: true,
              destinationWarehouse: { select: { code: true } },
            },
          },
        },
      }),
    ]);

    const inboundOrders: Array<{
      type: "PO" | "TRANSFER";
      number: string;
      warehouseCode: string;
      status: string;
      openQty: number;
      expectedDate: string | null;
    }> = [];

    for (const p of poLines) {
      const openQty = Math.max(0, p.orderedQty - p.receivedQty - p.cancelledQty);
      inboundOrders.push({
        type: "PO",
        number: p.purchaseOrder.poNumber,
        warehouseCode: p.purchaseOrder.destinationWarehouse.code,
        status: p.purchaseOrder.status,
        openQty,
        expectedDate: p.purchaseOrder.expectedDeliveryDate
          ? p.purchaseOrder.expectedDeliveryDate.toISOString().slice(0, 10)
          : null,
      });
    }
    for (const t of transferLines) {
      const baseQty =
        t.stockTransfer.status === "IN_TRANSIT" && t.shippedQty > 0
          ? t.shippedQty
          : t.requestedQty;
      const openQty = Math.max(0, baseQty - t.receivedQty);
      inboundOrders.push({
        type: "TRANSFER",
        number: t.stockTransfer.transferNumber,
        warehouseCode: t.stockTransfer.destinationWarehouse.code,
        status: t.stockTransfer.status,
        openQty,
        expectedDate: t.stockTransfer.expectedArrivalDate
          ? t.stockTransfer.expectedArrivalDate.toISOString().slice(0, 10)
          : null,
      });
    }

    return {
      sku,
      positions: riskRows.map((r) => ({
        id: r.id,
        skuId: r.skuId,
        skuCode: r.sku.skuCode,
        skuName: r.sku.name,
        categoryId: r.sku.product?.categoryId ?? null,
        categoryName: r.sku.product?.category?.name ?? null,
        warehouseId: r.warehouseId,
        warehouseCode: r.warehouse.code,
        warehouseName: r.warehouse.name,
        riskLabel: r.riskLabel,
        availableQty: r.availableQty,
        eligibleInboundQty: r.eligibleInboundQty,
        forecastMethod: r.forecastMethod,
        forecastDailyDemand: toNum(r.forecastDailyDemand),
        simpleStockCoverDays: toNum(r.simpleStockCoverDays),
        timePhasedStockoutDate: r.timePhasedStockoutDate
          ? r.timePhasedStockoutDate.toISOString().slice(0, 10)
          : null,
        daysUntilStockout: r.daysUntilStockout,
        firstShortageBeforeInbound: r.firstShortageBeforeInbound,
        supplierLeadTimeDays: r.supplierLeadTimeDays,
        feasibleReplenishmentDate: r.feasibleReplenishmentDate
          ? r.feasibleReplenishmentDate.toISOString().slice(0, 10)
          : null,
        reorderPointQty: toNum(r.reorderPointQty),
        highRiskThresholdQty: toNum(r.highRiskThresholdQty),
        planningHorizonDays: r.planningHorizonDays,
        latestInventoryAt: r.latestInventoryAt
          ? r.latestInventoryAt.toISOString()
          : null,
        latestSalesDate: r.latestSalesDate
          ? r.latestSalesDate.toISOString().slice(0, 10)
          : null,
        projectedCurve: (r.projectedCurveJson ?? []) as unknown as StockoutProjectionPoint[],
        thresholdExplanation: r.thresholdExplanation,
        warnings: Array.isArray(r.warningsJson)
          ? (r.warningsJson as Array<{ code: string; message: string }>)
          : [],
        calculatedAt: r.calculatedAt.toISOString(),
      })),
      inboundOrders,
    };
  }

  async simulateScenario(
    authContext: AuthenticatedContext,
    dto: SimulateStockoutDto,
  ): Promise<StockoutSimulationResponse> {
    const prisma = this.prismaService.getClient();
    const [sku, warehouse] = await Promise.all([
      prisma.sKU.findFirst({
        where: { id: dto.skuId, organizationId: authContext.organizationId },
        select: { id: true },
      }),
      prisma.warehouse.findFirst({
        where: {
          id: dto.warehouseId,
          organizationId: authContext.organizationId,
        },
        select: { id: true },
      }),
    ]);

    if (!sku || !warehouse) {
      throw new NotFoundException(
        "SKU or Warehouse not found in this organization.",
      );
    }

    return simulateSkuStockoutScenario({
      prisma,
      organizationId: authContext.organizationId,
      skuId: dto.skuId,
      warehouseId: dto.warehouseId,
      overrides: {
        dailyDemandOverride: dto.dailyDemandOverride,
        demandGrowthPct: dto.demandGrowthPct,
        supplierLeadTimeDaysOverride: dto.supplierLeadTimeDaysOverride,
        safetyStockDaysOverride: dto.safetyStockDaysOverride,
        planningHorizonDaysOverride: dto.planningHorizonDaysOverride,
        hypotheticalInboundQty: dto.hypotheticalInboundQty,
        hypotheticalInboundDate: dto.hypotheticalInboundDate,
      },
      asOfDate: dto.asOfDate ? new Date(dto.asOfDate) : new Date(),
    });
  }
}
