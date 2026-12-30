import type {
  OperationalMonitoringStatus,
  ReportDefinitionMeta,
  ReportPreviewResponse,
  ReportType,
} from "@aii/shared";
import type { PrismaClient } from "../index.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

export const REPORT_DEFINITIONS: ReportDefinitionMeta[] = [
  {
    reportType: "INVENTORY_HEALTH",
    title: "Inventory Health",
    description:
      "SKU-warehouse stock position, stockout risk label, daily demand, stock cover, and unit-cost basis.",
    primaryRoute: "/app/dashboard",
    columns: [
      { key: "skuCode", label: "SKU Code" },
      { key: "skuName", label: "SKU Name" },
      { key: "warehouseCode", label: "Warehouse" },
      { key: "availableQty", label: "Available Units" },
      { key: "eligibleInboundQty", label: "Eligible Inbound" },
      { key: "forecastDailyDemand", label: "Forecast Daily Demand" },
      { key: "stockCoverDays", label: "Stock Cover (Days)" },
      { key: "riskLabel", label: "Health / Risk Label" },
    ],
  },
  {
    reportType: "WAREHOUSE_STOCK",
    title: "Warehouse Stock",
    description:
      "Distinct stock buckets (on-hand, reserved, damaged, blocked, available, in-transit) across warehouses.",
    primaryRoute: "/app/warehouse-intelligence",
    columns: [
      { key: "warehouseCode", label: "Warehouse" },
      { key: "skuCode", label: "SKU Code" },
      { key: "skuName", label: "SKU Name" },
      { key: "onHandQty", label: "On-Hand" },
      { key: "reservedQty", label: "Reserved" },
      { key: "damagedQty", label: "Damaged" },
      { key: "blockedQty", label: "Blocked" },
      { key: "availableQty", label: "Available" },
      { key: "inTransitQty", label: "In-Transit" },
      { key: "reconciliationStatus", label: "Reconciliation Status" },
    ],
  },
  {
    reportType: "STOCKOUT_RISK",
    title: "Stockout Risk",
    description:
      "Time-phased stockout projection, lead times, reorder points, and replenishment gap risk.",
    primaryRoute: "/app/stockout-intelligence",
    columns: [
      { key: "skuCode", label: "SKU Code" },
      { key: "warehouseCode", label: "Warehouse" },
      { key: "riskLabel", label: "Risk Label" },
      { key: "availableQty", label: "Available" },
      { key: "eligibleInboundQty", label: "Inbound" },
      { key: "forecastDailyDemand", label: "Daily Demand" },
      { key: "daysUntilStockout", label: "Days Until Stockout" },
      { key: "timePhasedStockoutDate", label: "Projected Stockout Date" },
      { key: "reorderPointQty", label: "Reorder Point" },
    ],
  },
  {
    reportType: "EXCESS_INVENTORY",
    title: "Excess Inventory",
    description:
      "Inventory exceeding target stock coverage with verified unit cost and tied-up capital.",
    primaryRoute: "/app/excess-inventory",
    columns: [
      { key: "skuCode", label: "SKU Code" },
      { key: "warehouseCode", label: "Warehouse" },
      { key: "classification", label: "Classification" },
      { key: "availableQty", label: "Available Units" },
      { key: "targetStockQty", label: "Target Stock" },
      { key: "excessUnits", label: "Excess Units" },
      { key: "unitCost", label: "Verified Unit Cost" },
      { key: "excessValueAmount", label: "Excess Value" },
      { key: "ageBucket", label: "Inventory Age Bucket" },
    ],
  },
  {
    reportType: "SLOW_MOVING_INVENTORY",
    title: "Slow-Moving & Non-Moving Inventory",
    description:
      "Slow-moving, non-moving (verified 0 demand), and declining-demand SKU positions.",
    primaryRoute: "/app/excess-inventory",
    columns: [
      { key: "skuCode", label: "SKU Code" },
      { key: "warehouseCode", label: "Warehouse" },
      { key: "classification", label: "Classification" },
      { key: "availableQty", label: "Available Units" },
      { key: "recentDailyDemand", label: "Recent Daily Demand" },
      { key: "demandTrendPct", label: "Demand Trend (%)" },
      { key: "daysSinceLastSale", label: "Days Since Last Sale" },
      { key: "stockCoverDays", label: "Stock Cover (Days)" },
      { key: "ageBucket", label: "Age Bucket" },
    ],
  },
  {
    reportType: "PURCHASE_PLAN",
    title: "Purchase Plan",
    description:
      "MOQ- and multiple-adjusted purchase recommendations and linked supplier PO draft status.",
    primaryRoute: "/app/purchase-planning",
    columns: [
      { key: "skuCode", label: "SKU Code" },
      { key: "warehouseCode", label: "Destination Warehouse" },
      { key: "supplierName", label: "Supplier" },
      { key: "priorityBand", label: "Priority" },
      { key: "recommendedQty", label: "Suggested Qty" },
      { key: "effectiveQty", label: "Approved / Edited Qty" },
      { key: "financialImpactAmount", label: "Estimated Value" },
      { key: "lifecycleStatus", label: "Lifecycle Status" },
    ],
  },
  {
    reportType: "TRANSFER_RECOMMENDATIONS",
    title: "Transfer Recommendations",
    description:
      "Safe inter-warehouse stock rebalancing proposals respecting source safety stock.",
    primaryRoute: "/app/warehouse-intelligence",
    columns: [
      { key: "skuCode", label: "SKU Code" },
      { key: "sourceWarehouseCode", label: "Source Warehouse" },
      { key: "destinationWarehouseCode", label: "Destination Warehouse" },
      { key: "priorityBand", label: "Priority" },
      { key: "recommendedQty", label: "Suggested Qty" },
      { key: "effectiveQty", label: "Approved / Edited Qty" },
      { key: "lifecycleStatus", label: "Lifecycle Status" },
      { key: "summary", label: "Recommendation Summary" },
    ],
  },
  {
    reportType: "SUPPLIER_PERFORMANCE",
    title: "Supplier Performance",
    description:
      "Supplier lead times, open/completed PO counts, average delivery delays, and receipt integrity.",
    primaryRoute: "/app/suppliers",
    columns: [
      { key: "supplierCode", label: "Supplier Code" },
      { key: "supplierName", label: "Supplier Name" },
      { key: "defaultLeadTimeDays", label: "Default Lead Time (Days)" },
      { key: "totalOrders", label: "Total POs" },
      { key: "openOrders", label: "Open POs" },
      { key: "delayedOrders", label: "Delayed POs" },
      { key: "receivedOrders", label: "Received POs" },
      { key: "averageDelayDays", label: "Avg Delay (Days)" },
    ],
  },
  {
    reportType: "FORECAST_VS_ACTUAL",
    title: "Forecast vs Actual",
    description:
      "Backtest WAPE, MAPE, bias, and explicit exclusion reasons (zero-denominator / insufficient history).",
    primaryRoute: "/app/forecasting",
    columns: [
      { key: "skuCode", label: "SKU Code" },
      { key: "scopeKey", label: "Scope" },
      { key: "methodCode", label: "Forecast Method" },
      { key: "periodStart", label: "Period Start" },
      { key: "periodEnd", label: "Period End" },
      { key: "forecastedQty", label: "Forecasted Qty" },
      { key: "actualQty", label: "Actual Qty" },
      { key: "wape", label: "WAPE" },
      { key: "status", label: "Accuracy Status" },
    ],
  },
  {
    reportType: "RECOMMENDATION_OUTCOMES",
    title: "Recommendation Outcomes",
    description:
      "Execution funnel & impact measurement strictly distinguishing estimated, approved, executed, realised, and unverified impact.",
    primaryRoute: "/app/execution-outcomes",
    columns: [
      { key: "recommendationType", label: "Decision Type" },
      { key: "skuCode", label: "SKU Code" },
      { key: "warehouseCode", label: "Warehouse" },
      { key: "impactStage", label: "Impact Stage" },
      { key: "suggestedQty", label: "Suggested Qty" },
      { key: "approvedQty", label: "Approved Qty" },
      { key: "receivedQty", label: "Received Qty" },
      { key: "delayDays", label: "Delay (Days)" },
      { key: "estimatedOpportunityValue", label: "Estimated Opportunity" },
      { key: "realisedImpactValue", label: "Realised Impact" },
      { key: "finalExecutionStatus", label: "Final Status" },
    ],
  },
  {
    reportType: "DATA_QUALITY",
    title: "Data Quality",
    description:
      "Row-level import errors, unresolved reconciliation conflicts, unmapped aliases, and data quality alerts.",
    primaryRoute: "/app/data-imports",
    columns: [
      { key: "source", label: "Issue Source" },
      { key: "severity", label: "Severity" },
      { key: "code", label: "Code" },
      { key: "entity", label: "File / Alias / SKU" },
      { key: "message", label: "Diagnostic Message" },
      { key: "createdAt", label: "Timestamp" },
    ],
  },
];

export interface ReportFilterParams {
  warehouseId?: string;
  skuId?: string;
  startDate?: string;
  endDate?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}

/**
 * Queries deterministic verified datasets for any of the 11 supported operational reports,
 * guaranteeing exact parity between UI preview tables and CSV/XLSX downloads.
 */
export async function generateReportDataset(params: {
  prisma: PrismaClient;
  organizationId: string;
  reportType: ReportType;
  filters?: ReportFilterParams;
}): Promise<ReportPreviewResponse> {
  const { prisma, organizationId, reportType, filters = {} } = params;
  const def = REPORT_DEFINITIONS.find((d) => d.reportType === reportType);
  if (!def) {
    throw new Error(`Unsupported report type: ${reportType}`);
  }

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(500, Math.max(1, filters.pageSize ?? 50));

  const [org, latestSnap, latestSale, latestRun] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId } }),
    prisma.inventorySnapshot.findFirst({
      where: { organizationId },
      orderBy: { snapshotAt: "desc" },
      select: { snapshotAt: true },
    }),
    prisma.salesDaily.findFirst({
      where: { organizationId },
      orderBy: { salesDate: "desc" },
      select: { salesDate: true },
    }),
    prisma.calculationRun.findFirst({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      select: { completedAt: true, startedAt: true, createdAt: true },
    }),
  ]);

  const startDateObj = filters.startDate
    ? new Date(`${filters.startDate.slice(0, 10)}T00:00:00.000Z`)
    : null;
  const endDateObj = filters.endDate
    ? new Date(`${filters.endDate.slice(0, 10)}T23:59:59.999Z`)
    : null;
  const tsRange =
    startDateObj || endDateObj
      ? {
          ...(startDateObj ? { gte: startDateObj } : {}),
          ...(endDateObj ? { lte: endDateObj } : {}),
        }
      : undefined;

  let allRows: Array<Record<string, string | number | boolean | null>> = [];

  switch (reportType) {
    case "INVENTORY_HEALTH":
    case "STOCKOUT_RISK": {
      const snaps = await prisma.stockoutRiskSnapshot.findMany({
        where: {
          organizationId,
          ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
          ...(filters.skuId ? { skuId: filters.skuId } : {}),
          ...(filters.status ? { riskLabel: filters.status as never } : {}),
          ...(tsRange ? { calculatedAt: tsRange } : {}),
        },
        include: {
          sku: { select: { skuCode: true, name: true } },
          warehouse: { select: { code: true } },
        },
        orderBy: [{ daysUntilStockout: "asc" }, { sku: { skuCode: "asc" } }],
      });
      allRows = snaps.map(
        (s): Record<string, string | number | boolean | null> =>
          reportType === "INVENTORY_HEALTH"
          ? {
              skuCode: s.sku.skuCode,
              skuName: s.sku.name,
              warehouseCode: s.warehouse.code,
              availableQty: s.availableQty,
              eligibleInboundQty: s.eligibleInboundQty,
              forecastDailyDemand: toNum(s.forecastDailyDemand),
              stockCoverDays: toNum(s.simpleStockCoverDays),
              riskLabel: s.riskLabel,
            }
          : {
              skuCode: s.sku.skuCode,
              warehouseCode: s.warehouse.code,
              riskLabel: s.riskLabel,
              availableQty: s.availableQty,
              eligibleInboundQty: s.eligibleInboundQty,
              forecastDailyDemand: toNum(s.forecastDailyDemand),
              daysUntilStockout: s.daysUntilStockout,
              timePhasedStockoutDate: s.timePhasedStockoutDate
                ? s.timePhasedStockoutDate.toISOString().slice(0, 10)
                : null,
              reorderPointQty: toNum(s.reorderPointQty),
            },
      );
      break;
    }

    case "WAREHOUSE_STOCK": {
      const positions = await prisma.reconciledInventoryPosition.findMany({
        where: {
          organizationId,
          ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
          ...(filters.skuId ? { skuId: filters.skuId } : {}),
        },
        include: {
          sku: { select: { skuCode: true, name: true } },
          warehouse: { select: { code: true } },
        },
        orderBy: [{ warehouse: { code: "asc" } }, { sku: { skuCode: "asc" } }],
      });
      allRows = positions.map((p) => ({
        warehouseCode: p.warehouse.code,
        skuCode: p.sku.skuCode,
        skuName: p.sku.name,
        onHandQty: p.onHandQty,
        reservedQty: p.reservedQty,
        damagedQty: p.damagedQty,
        blockedQty: p.blockedQty,
        availableQty: p.availableQty,
        inTransitQty: p.inTransitQty,
        reconciliationStatus: p.status,
      }));
      break;
    }

    case "EXCESS_INVENTORY":
    case "SLOW_MOVING_INVENTORY": {
      const snaps = await prisma.excessInventorySnapshot.findMany({
        where: {
          organizationId,
          ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
          ...(filters.skuId ? { skuId: filters.skuId } : {}),
          ...(tsRange ? { calculatedAt: tsRange } : {}),
          ...(reportType === "EXCESS_INVENTORY"
            ? { isExcess: true }
            : { OR: [{ isSlowMoving: true }, { isNonMoving: true }] }),
        },
        include: {
          sku: { select: { skuCode: true } },
          warehouse: { select: { code: true } },
        },
        orderBy: [{ excessValueAmount: "desc" }, { excessUnits: "desc" }],
      });
      allRows = snaps.map(
        (e): Record<string, string | number | boolean | null> =>
          reportType === "EXCESS_INVENTORY"
          ? {
              skuCode: e.sku.skuCode,
              warehouseCode: e.warehouse.code,
              classification: e.classification,
              availableQty: e.availableQty,
              targetStockQty: toNum(e.targetStockQty),
              excessUnits: toNum(e.excessUnits),
              unitCost: toNum(e.unitCost),
              excessValueAmount: toNum(e.excessValueAmount),
              ageBucket: e.ageBucket,
            }
          : {
              skuCode: e.sku.skuCode,
              warehouseCode: e.warehouse.code,
              classification: e.classification,
              availableQty: e.availableQty,
              recentDailyDemand: toNum(e.recentDailyDemand),
              demandTrendPct: toNum(e.demandTrendPct),
              daysSinceLastSale: e.daysSinceLastSale,
              stockCoverDays: toNum(e.stockCoverDays),
              ageBucket: e.ageBucket,
            },
      );
      break;
    }

    case "PURCHASE_PLAN":
    case "TRANSFER_RECOMMENDATIONS": {
      const recs = await prisma.recommendation.findMany({
        where: {
          organizationId,
          isLatest: true,
          type:
            reportType === "PURCHASE_PLAN"
              ? "PURCHASE_ORDER"
              : "INTER_WAREHOUSE_TRANSFER",
          ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
          ...(filters.skuId ? { skuId: filters.skuId } : {}),
          ...(filters.status
            ? { lifecycleStatus: filters.status as never }
            : {}),
          ...(tsRange ? { calculatedAt: tsRange } : {}),
        },
        include: {
          sku: { select: { skuCode: true } },
          warehouse: { select: { code: true } },
          sourceWarehouse: { select: { code: true } },
          supplier: { select: { name: true } },
        },
        orderBy: { priorityScore: "desc" },
      });
      allRows = recs.map(
        (r): Record<string, string | number | boolean | null> =>
          reportType === "PURCHASE_PLAN"
          ? {
              skuCode: r.sku?.skuCode ?? null,
              warehouseCode: r.warehouse?.code ?? null,
              supplierName: r.supplier?.name ?? null,
              priorityBand: r.priorityBand,
              recommendedQty: r.recommendedQty,
              effectiveQty: r.approvedQty ?? r.editedQty ?? r.recommendedQty,
              financialImpactAmount: toNum(r.financialImpactAmount),
              lifecycleStatus: r.lifecycleStatus,
            }
          : {
              skuCode: r.sku?.skuCode ?? null,
              sourceWarehouseCode: r.sourceWarehouse?.code ?? null,
              destinationWarehouseCode: r.warehouse?.code ?? null,
              priorityBand: r.priorityBand,
              recommendedQty: r.recommendedQty,
              effectiveQty: r.approvedQty ?? r.editedQty ?? r.recommendedQty,
              lifecycleStatus: r.lifecycleStatus,
              summary: r.summary,
            },
      );
      break;
    }

    case "SUPPLIER_PERFORMANCE": {
      const suppliers = await prisma.supplier.findMany({
        where: { organizationId, isActive: true },
        include: {
          purchaseOrders: {
            where: filters.warehouseId
              ? { destinationWarehouseId: filters.warehouseId }
              : undefined,
          },
        },
        orderBy: { name: "asc" },
      });
      const now = new Date();
      allRows = suppliers.map((sup) => {
        const pos = sup.purchaseOrders;
        const openPos = pos.filter((p) =>
          ["UNCONFIRMED", "CONFIRMED", "PARTIALLY_RECEIVED"].includes(p.status),
        );
        const receivedPos = pos.filter((p) => p.status === "FULLY_RECEIVED");
        const delayed = pos.filter(
          (p) =>
            (p.supplierDelayDays !== null && p.supplierDelayDays > 0) ||
            (["UNCONFIRMED", "CONFIRMED", "PARTIALLY_RECEIVED"].includes(
              p.status,
            ) &&
              p.expectedDeliveryDate !== null &&
              p.expectedDeliveryDate < now),
        );
        const delayVals = pos
          .filter((p) => p.supplierDelayDays !== null)
          .map((p) => p.supplierDelayDays as number);
        const avgDelay =
          delayVals.length > 0
            ? Math.round(
                (delayVals.reduce((a, b) => a + b, 0) / delayVals.length) * 10,
              ) / 10
            : null;

        return {
          supplierCode: sup.code,
          supplierName: sup.name,
          defaultLeadTimeDays: sup.defaultLeadTimeDays,
          totalOrders: pos.length,
          openOrders: openPos.length,
          delayedOrders: delayed.length,
          receivedOrders: receivedPos.length,
          averageDelayDays: avgDelay,
        };
      });
      break;
    }

    case "FORECAST_VS_ACTUAL": {
      const accs = await prisma.forecastAccuracy.findMany({
        where: {
          organizationId,
          ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
          ...(filters.skuId ? { skuId: filters.skuId } : {}),
        },
        include: {
          sku: { select: { skuCode: true } },
        },
        orderBy: [{ periodEnd: "desc" }, { sku: { skuCode: "asc" } }],
      });
      allRows = accs.map((a) => ({
        skuCode: a.sku.skuCode,
        scopeKey: a.scopeKey,
        methodCode: a.methodCode,
        periodStart: a.periodStart.toISOString().slice(0, 10),
        periodEnd: a.periodEnd.toISOString().slice(0, 10),
        forecastedQty: toNum(a.forecastedQty),
        actualQty: toNum(a.actualQty),
        wape: toNum(a.wape),
        status: a.status,
      }));
      break;
    }

    case "RECOMMENDATION_OUTCOMES": {
      const outs = await prisma.recommendationOutcome.findMany({
        where: {
          organizationId,
          ...(filters.status ? { impactStage: filters.status as never } : {}),
          ...(tsRange ? { measuredAt: tsRange } : {}),
          ...(filters.warehouseId || filters.skuId
            ? {
                recommendation: {
                  ...(filters.warehouseId
                    ? { warehouseId: filters.warehouseId }
                    : {}),
                  ...(filters.skuId ? { skuId: filters.skuId } : {}),
                },
              }
            : {}),
        },
        include: {
          recommendation: {
            select: {
              type: true,
              sku: { select: { skuCode: true } },
              warehouse: { select: { code: true } },
            },
          },
        },
        orderBy: { measuredAt: "desc" },
      });
      allRows = outs.map((o) => ({
        recommendationType: o.recommendation.type,
        skuCode: o.recommendation.sku?.skuCode ?? null,
        warehouseCode: o.recommendation.warehouse?.code ?? null,
        impactStage: o.impactStage,
        suggestedQty: o.suggestedQty,
        approvedQty: o.approvedQty,
        receivedQty: o.receivedQty,
        delayDays: o.delayDays,
        estimatedOpportunityValue: toNum(o.estimatedOpportunityValue),
        realisedImpactValue: toNum(o.realisedImpactValue),
        finalExecutionStatus: o.finalExecutionStatus,
      }));
      break;
    }

    case "DATA_QUALITY": {
      const [issues, conflicts, unmappedSkus, unmappedWhs] = await Promise.all([
        prisma.dataQualityIssue.findMany({
          where: { organizationId },
          include: { importJob: { select: { fileName: true, datasetType: true } } },
          orderBy: { createdAt: "desc" },
          take: 150,
        }),
        prisma.reconciliationConflict.findMany({
          where: { organizationId, status: "OPEN" },
          include: {
            sku: { select: { skuCode: true } },
            warehouse: { select: { code: true } },
          },
        }),
        prisma.sKUAlias.findMany({
          where: {
            organizationId,
            status: { in: ["UNMAPPED", "PENDING_CONFIRMATION"] },
          },
        }),
        prisma.warehouseAlias.findMany({
          where: {
            organizationId,
            status: { in: ["UNMAPPED", "PENDING_CONFIRMATION"] },
          },
        }),
      ]);

      allRows = [
        ...conflicts.map((c) => ({
          source: "RECONCILIATION_CONFLICT",
          severity: "HIGH",
          code: "CONFLICT_OPEN",
          entity: `${c.sku.skuCode} @ ${c.warehouse.code}`,
          message: "Overlapping source stock quantities disagree.",
          createdAt: c.createdAt.toISOString(),
        })),
        ...unmappedSkus.map((sa) => ({
          source: "SKU_ALIAS",
          severity: "MEDIUM",
          code: sa.status,
          entity: `${sa.aliasCode} (${sa.sourceScopeKey})`,
          message: "External SKU alias requires confirmation.",
          createdAt: sa.createdAt.toISOString(),
        })),
        ...unmappedWhs.map((wa) => ({
          source: "WAREHOUSE_ALIAS",
          severity: "MEDIUM",
          code: wa.status,
          entity: `${wa.externalCode} (${wa.sourceScopeKey})`,
          message: "External warehouse alias requires confirmation.",
          createdAt: wa.createdAt.toISOString(),
        })),
        ...issues.map((i) => ({
          source: "IMPORT_ROW_ISSUE",
          severity: i.severity,
          code: i.errorCode,
          entity: `${i.importJob.fileName} (Row ${String(i.rowNumber ?? "?")})`,
          message: i.message,
          createdAt: i.createdAt.toISOString(),
        })),
      ];
      break;
    }
  }

  const totalRows = allRows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const pagedRows = allRows.slice((page - 1) * pageSize, page * pageSize);

  return {
    reportType,
    title: def.title,
    description: def.description,
    generatedAt: new Date().toISOString(),
    organizationName: org.name,
    currencyCode: org.currencyCode,
    timezone: org.timezone,
    dataDates: {
      latestInventorySnapshotAt: latestSnap
        ? latestSnap.snapshotAt.toISOString()
        : null,
      latestSalesDate: latestSale
        ? latestSale.salesDate.toISOString().slice(0, 10)
        : null,
      lastCalculationRunAt: latestRun
        ? (
            latestRun.completedAt ??
            latestRun.startedAt ??
            latestRun.createdAt
          ).toISOString()
        : null,
    },
    filtersApplied: {
      warehouseId: filters.warehouseId ?? null,
      skuId: filters.skuId ?? null,
      startDate: filters.startDate ?? null,
      endDate: filters.endDate ?? null,
      status: filters.status ?? null,
    },
    columns: def.columns,
    rows: pagedRows,
    totalRows,
    page,
    pageSize,
    totalPages,
  };
}

/**
 * Queries operational dataset freshness, import job failures, unmapped aliases,
 * and unresolved reconciliation conflicts for /app/reports monitoring panel.
 */
export async function getDbOperationalMonitoring(params: {
  prisma: PrismaClient;
  organizationId: string;
  asOfDate?: Date;
  staleHoursThreshold?: number;
}): Promise<Omit<OperationalMonitoringStatus, "backgroundQueueHealth">> {
  const {
    prisma,
    organizationId,
    asOfDate = new Date(),
    staleHoursThreshold = 72,
  } = params;

  const [
    lastSuccessImport,
    lastSale,
    lastSnap,
    failedImports,
    unmappedSkus,
    unmappedWhs,
    openConflicts,
  ] = await Promise.all([
    prisma.importJob.findFirst({
      where: {
        organizationId,
        datasetType: "INVENTORY_SNAPSHOT",
        status: { in: ["COMPLETED", "COMPLETED_WITH_ERRORS"] },
      },
      orderBy: { completedAt: "desc" },
    }),
    prisma.salesDaily.findFirst({
      where: { organizationId },
      orderBy: { salesDate: "desc" },
      select: { salesDate: true },
    }),
    prisma.inventorySnapshot.findFirst({
      where: { organizationId },
      orderBy: { snapshotAt: "desc" },
      select: { snapshotAt: true },
    }),
    prisma.importJob.findMany({
      where: {
        organizationId,
        status: { in: ["FAILED", "COMPLETED_WITH_ERRORS"] },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.sKUAlias.count({
      where: {
        organizationId,
        status: { in: ["UNMAPPED", "PENDING_CONFIRMATION"] },
      },
    }),
    prisma.warehouseAlias.count({
      where: {
        organizationId,
        status: { in: ["UNMAPPED", "PENDING_CONFIRMATION"] },
      },
    }),
    prisma.reconciliationConflict.count({
      where: { organizationId, status: "OPEN" },
    }),
  ]);

  const snapAgeHours = lastSnap
    ? Math.max(
        0,
        Math.round(
          (asOfDate.getTime() - lastSnap.snapshotAt.getTime()) / 3_600_000,
        ),
      )
    : null;
  const salesAgeHours = lastSale
    ? Math.max(
        0,
        Math.round(
          (asOfDate.getTime() - lastSale.salesDate.getTime()) / 3_600_000,
        ),
      )
    : null;

  return {
    generatedAt: asOfDate.toISOString(),
    lastSuccessfulInventoryImportAt: lastSuccessImport?.completedAt
      ? lastSuccessImport.completedAt.toISOString()
      : null,
    lastSuccessfulInventoryImportFile: lastSuccessImport?.fileName ?? null,
    lastSalesDate: lastSale
      ? lastSale.salesDate.toISOString().slice(0, 10)
      : null,
    lastInventorySnapshotAt: lastSnap ? lastSnap.snapshotAt.toISOString() : null,
    failedImportsCount: failedImports.length,
    recentFailedImports: failedImports.map((f) => ({
      id: f.id,
      datasetType: f.datasetType,
      fileName: f.fileName,
      status: f.status,
      errorRows: f.errorRows,
      createdAt: f.createdAt.toISOString(),
    })),
    staleDatasets: [
      {
        dataset: "Inventory Snapshot",
        lastTimestamp: lastSnap ? lastSnap.snapshotAt.toISOString() : null,
        ageHours: snapAgeHours,
        isStale: snapAgeHours === null || snapAgeHours > staleHoursThreshold,
        thresholdHours: staleHoursThreshold,
      },
      {
        dataset: "Sales History",
        lastTimestamp: lastSale
          ? lastSale.salesDate.toISOString().slice(0, 10)
          : null,
        ageHours: salesAgeHours,
        isStale: salesAgeHours === null || salesAgeHours > staleHoursThreshold,
        thresholdHours: staleHoursThreshold,
      },
    ],
    unresolvedMappingIssues: {
      unmappedSkuAliases: unmappedSkus,
      unmappedWarehouseAliases: unmappedWhs,
      openReconciliationConflicts: openConflicts,
    },
  };
}
