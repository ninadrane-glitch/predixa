import type { AgentFinding, AgentKey } from "@aii/shared";
import { syncOrganizationAlerts } from "../alerts/alerts-engine.js";
import { runOrganizationCalculations } from "../calculations/calculation-engine.js";
import { runExcessInventoryAnalysis } from "../excess-inventory/excess-engine.js";
import { runDemandAndStockoutIntelligence } from "../forecasting/forecasting-engine.js";
import type { PrismaClient } from "../index.js";
import { syncExecutionOutcomes } from "../outcomes/outcomes-engine.js";
import { runPurchasePlanningAnalysis } from "../purchase-planning/purchase-engine.js";
import { runCentralRecommendationEngine } from "../recommendations/recommendation-engine.js";
import { reconcileOrganizationInventory } from "../reconciliation/reconciler.js";
import { runWarehouseTransferAnalysis } from "../warehouse-intelligence/warehouse-engine.js";

export interface AgentContext {
  prisma: PrismaClient;
  organizationId: string;
  triggeredByUserId: string | null;
  /** Recorded on the engine runs, e.g. `POST_IMPORT`. */
  triggerType: string;
  /** One moment for the whole workflow, so no two agents disagree about "today". */
  asOfDate: Date;
}

export interface AgentResult {
  recordsProcessed: number;
  /** Proposals this run produced, or null for agents that do not make any. */
  recommendationsCount: number | null;
  findings: AgentFinding[];
}

export type AgentRunner = (ctx: AgentContext) => Promise<AgentResult>;
export type AgentRunners = Record<AgentKey, AgentRunner>;

const STALE_STOCK_HOURS = 72;

/** Keeps zero counts out of the list: "0 conflicts" is not a finding. */
function findings(...items: AgentFinding[]): AgentFinding[] {
  return items.filter((f) => f.value > 0);
}

/**
 * Each agent calls the same engine the matching button in the app calls, with
 * the same defaults, so automatic and manual runs always give the same figures.
 */
export const AGENT_RUNNERS: AgentRunners = {
  async DATA_INTELLIGENCE(ctx) {
    const reconciliation = await reconcileOrganizationInventory({
      prisma: ctx.prisma,
      organizationId: ctx.organizationId,
      triggeredByUserId: ctx.triggeredByUserId ?? undefined,
      triggerType: ctx.triggerType,
    });
    const run = await runOrganizationCalculations(ctx);
    return {
      recordsProcessed: run.totalPositionsEvaluated,
      recommendationsCount: null,
      findings: findings(
        {
          code: "OPEN_CONFLICTS",
          label: "Stock conflicts to resolve",
          value: reconciliation.openConflictCount,
          severity: "warning",
        },
        {
          code: "UNAVAILABLE_POSITIONS",
          label: "Positions missing data",
          value: run.unavailableCount,
          severity: "warning",
        },
      ),
    };
  },

  async DEMAND_FORECASTING(ctx) {
    const { prisma, organizationId, triggeredByUserId, asOfDate } = ctx;
    const run = await runDemandAndStockoutIntelligence({
      prisma,
      organizationId,
      triggeredByUserId,
      asOfDate,
    });
    const shortHistory = await prisma.demandForecast.count({
      where: {
        organizationId,
        isLatest: true,
        confidenceStatus: { in: ["INSUFFICIENT_HISTORY", "UNAVAILABLE"] },
      },
    });
    return {
      recordsProcessed: run.forecastsCount,
      recommendationsCount: null,
      findings: findings({
        code: "INSUFFICIENT_HISTORY",
        label: "Not enough sales history to forecast",
        value: shortHistory,
        severity: "warning",
      }),
    };
  },

  // The risk of each position is calculated in the same pass as its forecast,
  // because it needs the same daily demand. This agent reads that result.
  async STOCKOUT_PREVENTION({ prisma, organizationId }) {
    const groups = await prisma.stockoutRiskSnapshot.groupBy({
      by: ["riskLabel"],
      where: { organizationId },
      _count: { _all: true },
    });
    const count = (label: string) =>
      groups.find((g) => g.riskLabel === label)?._count._all ?? 0;
    return {
      recordsProcessed: groups.reduce((sum, g) => sum + g._count._all, 0),
      recommendationsCount: null,
      findings: findings(
        {
          code: "CRITICAL_RISK",
          label: "Critical stockout risk",
          value: count("CRITICAL"),
          severity: "critical",
        },
        {
          code: "HIGH_RISK",
          label: "High stockout risk",
          value: count("HIGH"),
          severity: "warning",
        },
      ),
    };
  },

  async WAREHOUSE_OPTIMIZATION({ prisma, organizationId, triggeredByUserId, asOfDate }) {
    const run = await runWarehouseTransferAnalysis({
      prisma,
      organizationId,
      triggeredByUserId,
      asOfDate,
    });
    return {
      recordsProcessed: run.generatedCount + run.keptDecisionCount,
      recommendationsCount: run.generatedCount,
      findings: findings(
        {
          code: "FEASIBLE_TRANSFERS",
          label: "Transfers that arrive in time",
          value: run.feasibleCount,
          severity: "info",
        },
        {
          code: "LATE_TRANSFERS",
          label: "Transfers that would arrive too late",
          value: run.lateCount,
          severity: "warning",
        },
      ),
    };
  },

  async EXCESS_STOCK({ prisma, organizationId, triggeredByUserId, asOfDate }) {
    const run = await runExcessInventoryAnalysis({
      prisma,
      organizationId,
      triggeredByUserId,
      asOfDate,
      costBasisPreference: "LATEST_SKU_COST",
    });
    return {
      recordsProcessed: run.evaluatedCount,
      recommendationsCount: null,
      findings: findings(
        {
          code: "EXCESS",
          label: "Overstocked positions",
          value: run.excessCount,
          severity: "warning",
        },
        {
          code: "NON_MOVING",
          label: "Positions with no recent sales",
          value: run.nonMovingCount,
          severity: "warning",
        },
        {
          code: "SLOW_MOVING",
          label: "Slow-moving positions",
          value: run.slowMovingCount,
          severity: "info",
        },
      ),
    };
  },

  async PROCUREMENT({ prisma, organizationId, triggeredByUserId, asOfDate }) {
    const run = await runPurchasePlanningAnalysis({
      prisma,
      organizationId,
      triggeredByUserId,
      asOfDate,
    });
    const withoutSupplier = await prisma.recommendation.count({
      where: {
        organizationId,
        type: "PURCHASE_ORDER",
        isLatest: true,
        workflowStatus: "PROPOSED",
        supplierId: null,
      },
    });
    return {
      recordsProcessed: run.generatedCount,
      recommendationsCount: run.generatedCount - run.keptDecisionCount,
      findings: findings(
        {
          code: "NO_SUPPLIER",
          label: "Needs with no supplier set",
          value: withoutSupplier,
          severity: "warning",
        },
        {
          code: "KEPT_DECISIONS",
          label: "Left as you decided them",
          value: run.keptDecisionCount,
          severity: "info",
        },
      ),
    };
  },

  // Alerts go first: the recommendation engine reads the open ones.
  async DECISIONS({ prisma, organizationId, triggeredByUserId, asOfDate }) {
    const alerts = await syncOrganizationAlerts({
      prisma,
      organizationId,
      triggeredByUserId,
      asOfDate,
      staleHoursThreshold: STALE_STOCK_HOURS,
    });
    const run = await runCentralRecommendationEngine({
      prisma,
      organizationId,
      triggeredByUserId,
      asOfDate,
    });
    await syncExecutionOutcomes({ prisma, organizationId, asOfDate });
    return {
      recordsProcessed: run.totalEvaluated,
      recommendationsCount: run.createdCount + run.updatedVersionCount,
      findings: findings(
        {
          code: "NEW_ALERTS",
          label: "New or reopened alerts",
          value: alerts.createdCount + alerts.reopenedCount,
          severity: "warning",
        },
        {
          code: "RESOLVED_ALERTS",
          label: "Alerts cleared",
          value: alerts.autoResolvedCount,
          severity: "info",
        },
        {
          code: "EXPIRED_RECOMMENDATIONS",
          label: "Recommendations no longer needed",
          value: run.expiredCount,
          severity: "info",
        },
      ),
    };
  },
};
