import { describe, expect, it } from "vitest";
import { buildDataReadiness } from "./data-readiness-engine.js";
import type { PrismaClient } from "../generated/prisma/client.js";

/**
 * The engine only reads; a hand-built stub keeps these tests fast and makes the
 * exact database state under test obvious at the call site.
 */
interface StubState {
  snapshotAt?: Date | null;
  positionCount?: number;
  conflictCount?: number;
  sourceRuleCount?: number;
  activeSourceCount?: number;
  skuCount?: number;
  warehouseCount?: number;
  supplierCount?: number;
  productCount?: number;
  skusLinkedToProduct?: number;
  skusWithUnitCost?: number;
  suppliersWithLeadTime?: number;
  salesMin?: Date | null;
  salesMax?: Date | null;
  salesDates?: number;
  salesSkus?: number;
  calcStartedAt?: Date | null;
  calcCompletedAt?: Date | null;
  calcStatus?: string;
  positionWarehouses?: number;
  positionSkus?: number;
}

function stubPrisma(state: StubState): PrismaClient {
  const s = {
    positionCount: 0,
    conflictCount: 0,
    sourceRuleCount: 0,
    activeSourceCount: 1,
    skuCount: 0,
    warehouseCount: 0,
    supplierCount: 0,
    productCount: 0,
    skusLinkedToProduct: 0,
    skusWithUnitCost: 0,
    suppliersWithLeadTime: 0,
    salesDates: 0,
    salesSkus: 0,
    calcStatus: "COMPLETED",
    positionWarehouses: 0,
    positionSkus: 0,
    ...state,
  };

  const rows = (n: number, value: unknown): unknown[] =>
    Array.from({ length: n }, () => value);

  return {
    inventorySnapshot: {
      findFirst: async () =>
        s.snapshotAt ? { snapshotAt: s.snapshotAt } : null,
    },
    reconciledInventoryPosition: {
      count: async (args: { where?: { status?: string } }) =>
        args.where?.status === "CONFLICT_UNRESOLVED"
          ? s.conflictCount
          : s.positionCount,
      findMany: async (args: { distinct?: string[] }) =>
        args.distinct?.[0] === "warehouseId"
          ? rows(s.positionWarehouses, { warehouseId: "w" })
          : rows(s.positionSkus, { skuId: "s" }),
    },
    sourceOwnershipRule: { count: async () => s.sourceRuleCount },
    sourceSystem: { count: async () => s.activeSourceCount },
    sKU: {
      count: async (args: {
        where?: { productId?: unknown; unitCost?: unknown };
      }) => {
        if (args.where?.productId) return s.skusLinkedToProduct;
        if (args.where?.unitCost) return s.skusWithUnitCost;
        return s.skuCount;
      },
    },
    warehouse: { count: async () => s.warehouseCount },
    supplier: {
      count: async (args: { where?: { defaultLeadTimeDays?: unknown } }) =>
        args.where?.defaultLeadTimeDays
          ? s.suppliersWithLeadTime
          : s.supplierCount,
    },
    product: { count: async () => s.productCount },
    salesDaily: {
      aggregate: async () => ({
        _min: { salesDate: s.salesMin ?? null },
        _max: { salesDate: s.salesMax ?? null },
      }),
      findMany: async (args: { distinct?: string[] }) =>
        args.distinct?.[0] === "salesDate"
          ? rows(s.salesDates, { salesDate: new Date() })
          : rows(s.salesSkus, { skuId: "s" }),
    },
    calculationRun: {
      findFirst: async () =>
        s.calcStartedAt
          ? {
              startedAt: s.calcStartedAt,
              completedAt: s.calcCompletedAt ?? null,
              status: s.calcStatus,
            }
          : null,
    },
  } as unknown as PrismaClient;
}

const NOW = new Date("2026-12-22T10:00:00.000Z");

describe("buildDataReadiness", () => {
  it("reports a brand-new organization as MISSING and names the first step", async () => {
    const result = await buildDataReadiness({
      prisma: stubPrisma({}),
      organizationId: "org-1",
      now: NOW,
    });

    expect(result.overall).toBe("MISSING");
    expect(result.canForecast).toBe(false);
    expect(result.masters.level).toBe("MISSING");
    expect(result.sales.level).toBe("MISSING");
    expect(result.blockers.map((b) => b.code)).toContain("NO_SKUS");
  });

  it("never reports absent sales history as zero demand", async () => {
    const result = await buildDataReadiness({
      prisma: stubPrisma({
        skuCount: 37,
        warehouseCount: 8,
        positionCount: 260,
        positionWarehouses: 8,
        positionSkus: 37,
        snapshotAt: new Date("2026-12-22T09:00:00.000Z"),
        calcStartedAt: new Date("2026-12-22T09:30:00.000Z"),
        calcCompletedAt: new Date("2026-12-22T09:31:00.000Z"),
      }),
      organizationId: "org-1",
      now: NOW,
    });

    // No sales rows at all: spans must stay null rather than collapsing to 0.
    expect(result.sales.firstSalesDate).toBeNull();
    expect(result.sales.lastSalesDate).toBeNull();
    expect(result.sales.daysSpanned).toBeNull();
    expect(result.sales.monthsSpanned).toBeNull();
    expect(result.sales.freshnessGapDays).toBeNull();
    expect(result.canForecast).toBe(false);

    const blocker = result.blockers.find(
      (b) => b.code === "NO_SALES_HISTORY",
    );
    expect(blocker?.severity).toBe("BLOCKING");
  });

  it("blocks forecasting when history is shorter than the org's minimum", async () => {
    const result = await buildDataReadiness({
      prisma: stubPrisma({
        skuCount: 10,
        warehouseCount: 2,
        positionCount: 20,
        positionWarehouses: 2,
        positionSkus: 10,
        supplierCount: 1,
        suppliersWithLeadTime: 1,
        snapshotAt: new Date("2026-12-22T09:00:00.000Z"),
        calcStartedAt: new Date("2026-12-22T09:30:00.000Z"),
        calcCompletedAt: new Date("2026-12-22T09:31:00.000Z"),
        salesMin: new Date("2026-12-16T00:00:00.000Z"),
        salesMax: new Date("2026-12-21T00:00:00.000Z"),
        salesDates: 6,
        salesSkus: 10,
      }),
      organizationId: "org-1",
      minHistoryDaysForForecast: 14,
      now: NOW,
    });

    expect(result.sales.daysSpanned).toBe(6);
    expect(result.canForecast).toBe(false);
    expect(result.blockers.map((b) => b.code)).toContain(
      "INSUFFICIENT_SALES_HISTORY",
    );
  });

  it("treats long history over a few products as PARTIAL, not READY", async () => {
    const result = await buildDataReadiness({
      prisma: stubPrisma({
        skuCount: 37,
        warehouseCount: 8,
        positionCount: 260,
        positionWarehouses: 8,
        positionSkus: 37,
        supplierCount: 2,
        suppliersWithLeadTime: 2,
        snapshotAt: new Date("2026-12-22T09:00:00.000Z"),
        calcStartedAt: new Date("2026-12-22T09:30:00.000Z"),
        calcCompletedAt: new Date("2026-12-22T09:31:00.000Z"),
        salesMin: new Date("2026-10-23T00:00:00.000Z"),
        salesMax: new Date("2026-12-21T00:00:00.000Z"),
        salesDates: 60,
        salesSkus: 3,
      }),
      organizationId: "org-1",
      minHistoryDaysForForecast: 14,
      now: NOW,
    });

    expect(result.sales.daysSpanned).toBe(60);
    expect(result.sales.skusWithoutSales).toBe(34);
    expect(result.sales.level).toBe("PARTIAL");
    expect(result.blockers.map((b) => b.code)).toContain(
      "PARTIAL_SALES_COVERAGE",
    );
  });

  it("flags calculations as stale when stock arrived after the last run", async () => {
    const result = await buildDataReadiness({
      prisma: stubPrisma({
        skuCount: 5,
        warehouseCount: 1,
        positionCount: 5,
        positionWarehouses: 1,
        positionSkus: 5,
        supplierCount: 1,
        suppliersWithLeadTime: 1,
        snapshotAt: new Date("2026-12-22T09:10:00.000Z"),
        calcStartedAt: new Date("2026-12-21T11:00:00.000Z"),
        calcCompletedAt: new Date("2026-12-21T11:02:00.000Z"),
        salesMin: new Date("2026-10-23T00:00:00.000Z"),
        salesMax: new Date("2026-12-21T00:00:00.000Z"),
        salesDates: 60,
        salesSkus: 5,
      }),
      organizationId: "org-1",
      now: NOW,
    });

    expect(result.calculations.isStale).toBe(true);
    expect(result.calculations.staleReason).toContain("after the last calculation");
    expect(result.blockers.map((b) => b.code)).toContain("STALE_CALCULATIONS");
  });

  it("explains excluded stock when sources disagree and no priority is set", async () => {
    const result = await buildDataReadiness({
      prisma: stubPrisma({
        skuCount: 37,
        warehouseCount: 8,
        positionCount: 260,
        conflictCount: 58,
        sourceRuleCount: 0,
        activeSourceCount: 2,
        positionWarehouses: 8,
        positionSkus: 37,
        snapshotAt: new Date("2026-12-22T09:00:00.000Z"),
        calcStartedAt: new Date("2026-12-22T09:30:00.000Z"),
        calcCompletedAt: new Date("2026-12-22T09:31:00.000Z"),
      }),
      organizationId: "org-1",
      now: NOW,
    });

    expect(result.stock.level).toBe("PARTIAL");
    expect(result.stock.hasSourcePriority).toBe(false);
    const blocker = result.blockers.find((b) => b.code === "STOCK_CONFLICTS");
    expect(blocker?.detail).toContain("left out of every total");
    expect(blocker?.actionLabel).toBe("Set source priority");
  });

  it("reports a fully loaded organization as READY with no blockers", async () => {
    const result = await buildDataReadiness({
      prisma: stubPrisma({
        skuCount: 20,
        warehouseCount: 4,
        supplierCount: 3,
        suppliersWithLeadTime: 3,
        productCount: 12,
        skusLinkedToProduct: 20,
        skusWithUnitCost: 20,
        positionCount: 80,
        positionWarehouses: 4,
        positionSkus: 20,
        snapshotAt: new Date("2026-12-22T09:00:00.000Z"),
        calcStartedAt: new Date("2026-12-22T09:30:00.000Z"),
        calcCompletedAt: new Date("2026-12-22T09:31:00.000Z"),
        salesMin: new Date("2026-06-01T00:00:00.000Z"),
        salesMax: new Date("2026-12-21T00:00:00.000Z"),
        salesDates: 200,
        salesSkus: 20,
      }),
      organizationId: "org-1",
      now: NOW,
    });

    expect(result.overall).toBe("READY");
    expect(result.canForecast).toBe(true);
    expect(result.blockers).toHaveLength(0);
  });
});
