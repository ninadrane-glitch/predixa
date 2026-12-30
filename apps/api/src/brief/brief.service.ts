import { Inject, Injectable } from "@nestjs/common";
import type {
  AssistantIntent,
  AssistantSupportingMetric,
  ScreenBriefResponse,
  ScreenBriefTarget,
} from "@aii/shared";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { createConfiguredLlmProvider } from "../assistant/llm-provider.js";
import { ForecastingService } from "../forecasting/forecasting.service.js";
import type {
  StockoutListQueryDto,
  WarehouseActionsQueryDto,
} from "../forecasting/forecasting.dto.js";
import { ExcessInventoryService } from "../excess-inventory/excess-inventory.service.js";
import type { ExcessDashboardQueryDto } from "../excess-inventory/excess-inventory.dto.js";
import { PurchasePlanningService } from "../purchase-planning/purchase-planning.service.js";
import type { PurchaseRecommendationQueryDto } from "../purchase-planning/purchase-planning.dto.js";
import { WarehouseIntelligenceService } from "../warehouse-intelligence/warehouse-intelligence.service.js";

/**
 * Cross-cutting service that turns the deterministic numbers behind each
 * intelligence screen into a short plain-English brief.
 *
 * The AI only ever rewords figures that were already calculated by the
 * deterministic engine; it never performs arithmetic and never invents a
 * number. If the provider is unavailable the deterministic template provider
 * writes the brief instead, so the feature degrades gracefully and the core
 * screens keep working.
 */
@Injectable()
export class BriefService {
  private readonly llmProvider = createConfiguredLlmProvider();

  constructor(
    @Inject(ForecastingService)
    private readonly forecastingService: ForecastingService,
    @Inject(ExcessInventoryService)
    private readonly excessInventoryService: ExcessInventoryService,
    @Inject(PurchasePlanningService)
    private readonly purchasePlanningService: PurchasePlanningService,
    @Inject(WarehouseIntelligenceService)
    private readonly warehouseIntelligenceService: WarehouseIntelligenceService,
  ) {}

  async explainScreen(
    authContext: AuthenticatedContext,
    screen: ScreenBriefTarget,
  ): Promise<ScreenBriefResponse> {
    const brief =
      screen === "stockout"
        ? await this.buildStockoutBrief(authContext)
        : screen === "forecast"
          ? await this.buildForecastBrief(authContext)
          : screen === "excess"
            ? await this.buildExcessBrief(authContext)
            : screen === "purchase"
              ? await this.buildPurchaseBrief(authContext)
              : await this.buildWarehouseBrief(authContext);

    const { narrative, providerUsed } = await this.llmProvider.explain({
      question: brief.question,
      intent: brief.intent,
      directAnswer: brief.directAnswer,
      supportingValues: brief.figures,
      recommendedAction: brief.recommendedAction,
      calculationExplanation: brief.calculationExplanation,
      dataTimestamp: brief.dataTimestamp,
      assumptions: brief.assumptions,
      warnings: brief.warnings,
    });

    return {
      screen,
      narrative,
      providerUsed,
      figures: brief.figures,
      warnings: brief.warnings,
      generatedAt: new Date().toISOString(),
    };
  }

  private plural(n: number, one: string, many: string): string {
    return `${String(n)} ${n === 1 ? one : many}`;
  }

  private money(amount: number | null, currencyCode: string): string {
    if (amount === null) return "value unavailable";
    try {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: currencyCode,
        maximumFractionDigits: 0,
      }).format(amount);
    } catch {
      return `${currencyCode} ${Math.round(amount).toLocaleString("en-IN")}`;
    }
  }

  private async buildStockoutBrief(authContext: AuthenticatedContext): Promise<{
    question: string;
    intent: AssistantIntent;
    directAnswer: string;
    figures: AssistantSupportingMetric[];
    recommendedAction: string | null;
    calculationExplanation: string;
    dataTimestamp: string | null;
    assumptions: string[];
    warnings: string[];
  }> {
    const figures: AssistantSupportingMetric[] = [];
    const warnings: string[] = [];
    const assumptions: string[] = [];
    let recommendedAction: string | null = null;
    let dataTimestamp: string | null = null;

    const res = await this.forecastingService.listStockoutRisks(authContext, {
      page: 1,
      pageSize: 25,
    } as StockoutListQueryDto);
    const s = res.summary;

    figures.push(
      {
        label: "Products at critical risk",
        value: String(s.criticalProducts),
        context: `${String(s.byLabel.CRITICAL.positions)} reorder(s) to place, because a product can be low in more than one warehouse`,
      },
      {
        label: "Products at risk overall (critical + high)",
        value: String(s.atRiskProducts),
        context: `${String(s.byLabel.CRITICAL.positions + s.byLabel.HIGH.positions)} reorder(s) in total`,
      },
      { label: "Products healthy", value: String(s.byLabel.HEALTHY.products) },
      {
        label: "Products without enough sales history to judge",
        value: String(s.byLabel.UNAVAILABLE.products),
      },
      {
        label: "Products tracked",
        value: String(s.totalProducts),
        context: `across ${String(s.totalPositions)} product-in-a-warehouse records`,
      },
    );

    const top = res.items.find((i) => i.riskLabel === "CRITICAL") ?? res.items[0];
    if (top) {
      figures.push({
        label: "Most urgent right now",
        value: `${top.skuName} (${top.skuCode}) at ${top.warehouseName}`,
        context:
          top.daysUntilStockout === null
            ? "days of cover unavailable"
            : `${String(top.daysUntilStockout)} day(s) of stock left`,
      });
      dataTimestamp = top.calculatedAt;
      recommendedAction =
        s.criticalProducts > 0
          ? `Start with ${top.skuName} at ${top.warehouseName}, then work down the critical list.`
          : null;
    }

    const directAnswer =
      s.criticalProducts === 0 && s.atRiskProducts === 0
        ? "Nothing is at risk of running out right now."
        : `${this.plural(s.criticalProducts, "product runs", "products run")} out before new stock can arrive, and ${this.plural(s.atRiskProducts, "product is", "products are")} at risk once high risk is included.`;

    if (s.byLabel.UNAVAILABLE.products > 0) {
      warnings.push(
        `${this.plural(s.byLabel.UNAVAILABLE.products, "product does", "products do")} not have enough sales history for a confident forecast, so they are not judged.`,
      );
    }
    assumptions.push(
      "Counts of products and counts of reorders are different units: one product low in three warehouses is one product but three reorders.",
    );

    return {
      question: "What do my stockout risk numbers mean, and what should I do first?",
      intent: "STOCKOUT_FIRST",
      directAnswer,
      figures,
      recommendedAction,
      calculationExplanation:
        "Risk bands come from current available stock, confirmed inbound deliveries, the demand forecast and supplier lead times. A product counted once can still need a separate reorder in each warehouse where it is low.",
      dataTimestamp,
      assumptions,
      warnings,
    };
  }

  private async buildForecastBrief(authContext: AuthenticatedContext): Promise<{
    question: string;
    intent: AssistantIntent;
    directAnswer: string;
    figures: AssistantSupportingMetric[];
    recommendedAction: string | null;
    calculationExplanation: string;
    dataTimestamp: string | null;
    assumptions: string[];
    warnings: string[];
  }> {
    const figures: AssistantSupportingMetric[] = [];
    const warnings: string[] = [];
    const assumptions: string[] = [];
    let recommendedAction: string | null = null;

    const res = await this.forecastingService.listWarehouseActions(
      authContext,
      {} as WarehouseActionsQueryDto,
    );

    figures.push(
      { label: "Lines needing action today", value: String(res.totals.critical) },
      { label: "Lines to reorder soon", value: String(res.totals.warning) },
      { label: "Lines well covered", value: String(res.totals.healthy) },
      {
        label: "Cover target",
        value: `${String(res.coverDays)} days`,
        context: `forecast method ${res.method ?? "unavailable"}`,
      },
    );

    const top = res.items[0];
    if (top) {
      figures.push({
        label: "Most urgent right now",
        value: `${top.skuName} (${top.skuCode})${top.warehouseName ? ` at ${top.warehouseName}` : ""}`,
        context: `${top.suggestion.text}; ${
          top.daysLeft === null
            ? "days of cover unavailable"
            : `${String(top.daysLeft)} day(s) of stock left`
        }`,
      });
      recommendedAction = top.suggestion.text;
    }

    const directAnswer =
      res.totals.critical === 0 && res.totals.warning === 0
        ? "No product needs reordering in the current cover window."
        : `${this.plural(res.totals.critical, "line needs", "lines need")} action today and ${this.plural(res.totals.warning, "line needs", "lines need")} reordering soon.`;

    warnings.push(...res.warnings);
    assumptions.push(
      "Transfers and reorders are suggestions only; nothing is ordered or moved automatically.",
    );

    return {
      question: "What does my demand forecast say I should do?",
      intent: "WAREHOUSE_NEED",
      directAnswer,
      figures,
      recommendedAction,
      calculationExplanation:
        "For each product in each warehouse where it sells: days left = stock there divided by forecast daily demand; the shortfall to reach the cover target is met by a transfer from a warehouse with spare stock where possible, and reordered otherwise.",
      dataTimestamp: res.calculatedAt,
      assumptions,
      warnings,
    };
  }

  private async buildExcessBrief(authContext: AuthenticatedContext): Promise<{
    question: string;
    intent: AssistantIntent;
    directAnswer: string;
    figures: AssistantSupportingMetric[];
    recommendedAction: string | null;
    calculationExplanation: string;
    dataTimestamp: string | null;
    assumptions: string[];
    warnings: string[];
  }> {
    const figures: AssistantSupportingMetric[] = [];
    const warnings: string[] = [];
    const assumptions: string[] = [];

    const s = await this.excessInventoryService.getDashboard(
      authContext,
      {} as ExcessDashboardQueryDto,
    );

    figures.push(
      {
        label: "Capital tied up in excess stock",
        value: this.money(s.totalExcessValue, s.currencyCode),
        context: `${s.totalExcessUnits.toLocaleString("en-IN")} unit(s) above target, counted on ${s.quantityBasis === "ON_HAND" ? "on-hand" : "available"} stock`,
      },
      {
        label: "Products carrying excess",
        value: String(s.excessSkuCount),
        context: `${String(s.slowMovingSkuCount)} slow-moving, ${String(s.nonMovingSkuCount)} not moving at all`,
      },
      {
        label: "Products with falling demand",
        value: String(s.decliningDemandCount),
      },
    );

    const topWh = [...s.warehouseBreakdown].sort(
      (a, b) => (b.excessValueAmount ?? 0) - (a.excessValueAmount ?? 0),
    )[0];
    if (topWh) {
      figures.push({
        label: "Warehouse with the most tied-up capital",
        value: topWh.warehouseName,
        context: `${this.money(topWh.excessValueAmount, s.currencyCode)} in ${topWh.excessUnits.toLocaleString("en-IN")} excess unit(s)`,
      });
    }

    const directAnswer =
      s.excessSkuCount === 0
        ? "No product is carrying excess stock right now."
        : `${this.plural(s.excessSkuCount, "product is", "products are")} holding more stock than demand needs, tying up ${this.money(s.totalExcessValue, s.currencyCode)}.`;

    const recommendedAction =
      s.nonMovingSkuCount > 0
        ? `Start with the ${String(s.nonMovingSkuCount)} product(s) that are not moving at all, then review the slow movers before reordering them.`
        : s.excessSkuCount > 0
          ? "Review slow-moving products before their next reorder so the excess does not grow."
          : null;

    if (s.missingCostPositionsCount > 0) {
      warnings.push(
        `${this.plural(s.missingCostPositionsCount, "position has", "positions have")} no cost on file, so the capital figure is a lower bound, not the full amount.`,
      );
    }
    if (s.missingHistoryCount > 0) {
      warnings.push(
        `${this.plural(s.missingHistoryCount, "product does", "products do")} not have enough sales history to classify, so they are set aside rather than judged.`,
      );
    }
    assumptions.push(
      "Excess is stock above the cover target for current demand; it is not dead stock, and nothing is written off automatically.",
    );

    return {
      question: "Where is my capital tied up in excess stock, and what should I look at first?",
      intent: "EXCESS_STOCK",
      directAnswer,
      figures,
      recommendedAction,
      calculationExplanation:
        "For each product in each warehouse, excess = stock on hand above the target needed to cover forecast demand over the cover window. Value is excess units multiplied by unit cost; positions with no cost on file are counted in units but left out of the value.",
      dataTimestamp: new Date().toISOString(),
      assumptions,
      warnings,
    };
  }

  private async buildPurchaseBrief(authContext: AuthenticatedContext): Promise<{
    question: string;
    intent: AssistantIntent;
    directAnswer: string;
    figures: AssistantSupportingMetric[];
    recommendedAction: string | null;
    calculationExplanation: string;
    dataTimestamp: string | null;
    assumptions: string[];
    warnings: string[];
  }> {
    const figures: AssistantSupportingMetric[] = [];
    const warnings: string[] = [];
    const assumptions: string[] = [];
    let dataTimestamp: string | null = null;

    const res = await this.purchasePlanningService.listRecommendations(
      authContext,
      { page: 1, pageSize: 100 } as PurchaseRecommendationQueryDto,
    );
    const items = res.items;

    const criticalCount = items.filter((i) => i.priorityBand === "CRITICAL").length;
    const highCount = items.filter((i) => i.priorityBand === "HIGH").length;
    const delayedSuppliers = items.filter((i) => i.delayedOpenPoCount > 0).length;
    const currencyCode = items[0]?.currencyCode ?? "INR";
    let totalValue: number | null = 0;
    for (const i of items) {
      if (i.estimatedPurchaseValue === null) {
        totalValue = null;
        break;
      }
      totalValue += i.estimatedPurchaseValue;
    }

    figures.push(
      {
        label: "Purchase recommendations to review",
        value: String(res.total),
        context: `${String(criticalCount)} critical, ${String(highCount)} high priority`,
      },
      {
        label: "Estimated spend across these recommendations",
        value: this.money(totalValue, currencyCode),
        context:
          totalValue === null
            ? "some lines have no cost on file"
            : `on the suggested quantities for ${this.plural(items.length, "line", "lines")} shown`,
      },
      {
        label: "Lines held up by late supplier deliveries",
        value: String(delayedSuppliers),
      },
    );

    const top = items[0];
    if (top) {
      figures.push({
        label: "Highest priority order",
        value: `${top.skuName} (${top.skuCode}) at ${top.warehouseName}`,
        context: `suggest ordering ${top.effectiveQty.toLocaleString("en-IN")} unit(s)${top.supplierName ? ` from ${top.supplierName}` : ""}${
          top.recommendedOrderByDate ? `, order by ${top.recommendedOrderByDate.slice(0, 10)}` : ""
        }`,
      });
      dataTimestamp = top.calculatedAt;
    }

    const directAnswer =
      res.total === 0
        ? "Nothing needs ordering in the current planning window."
        : `${this.plural(res.total, "product needs", "products need")} a purchase order, ${this.plural(criticalCount, "of them critical", "of them critical")}.`;

    const recommendedAction =
      criticalCount > 0 && top
        ? `Place the critical orders first, starting with ${top.skuName} at ${top.warehouseName}.`
        : res.total > 0
          ? "Review the suggested quantities, then raise the orders with your suppliers."
          : null;

    const lowConfidence = items.filter(
      (i) =>
        i.confidenceStatus === "LOW_CONFIDENCE" ||
        i.confidenceStatus === "INSUFFICIENT_HISTORY",
    ).length;
    if (lowConfidence > 0) {
      warnings.push(
        `${this.plural(lowConfidence, "recommendation rests", "recommendations rest")} on limited sales history, so treat the quantity as a starting point and check it.`,
      );
    }
    if (totalValue === null) {
      warnings.push(
        "Some lines have no unit cost on file, so the estimated spend is a lower bound, not the full amount.",
      );
    }
    assumptions.push(
      "Quantities respect minimum order quantities and order multiples; nothing is ordered automatically.",
    );

    return {
      question: "What should I order this cycle, and which orders come first?",
      intent: "MONTHLY_PURCHASE_PLAN",
      directAnswer,
      figures,
      recommendedAction,
      calculationExplanation:
        "For each product and warehouse: the shortfall to reach the reorder target over the supplier lead time, less stock already inbound, rounded up to the supplier's minimum order quantity and order multiple. Priority weighs how soon the product runs out against the lead time.",
      dataTimestamp,
      assumptions,
      warnings,
    };
  }

  private async buildWarehouseBrief(authContext: AuthenticatedContext): Promise<{
    question: string;
    intent: AssistantIntent;
    directAnswer: string;
    figures: AssistantSupportingMetric[];
    recommendedAction: string | null;
    calculationExplanation: string;
    dataTimestamp: string | null;
    assumptions: string[];
    warnings: string[];
  }> {
    const figures: AssistantSupportingMetric[] = [];
    const warnings: string[] = [];
    const assumptions: string[] = [];

    const dash = await this.warehouseIntelligenceService.getDashboard(authContext);
    const cards = dash.warehouses;
    const currencyCode = "INR";

    const totalCritical = cards.reduce((sum, c) => sum + c.criticalSkuCount, 0);
    const totalExcess = cards.reduce((sum, c) => sum + c.excessSkuCount, 0);
    const missingCost = cards.reduce((sum, c) => sum + c.missingCostSkuCount, 0);

    figures.push(
      {
        label: "Warehouses tracked",
        value: String(cards.length),
      },
      {
        label: "Transfer opportunities between warehouses",
        value: String(dash.totalTransferOpportunities),
        context: "moving spare stock to where it is short, instead of buying more",
      },
      {
        label: "Products short across all warehouses",
        value: String(totalCritical),
      },
      {
        label: "Products in excess across all warehouses",
        value: String(totalExcess),
      },
    );

    const needy = [...cards].sort((a, b) => b.criticalSkuCount - a.criticalSkuCount)[0];
    if (needy && needy.criticalSkuCount > 0) {
      figures.push({
        label: "Warehouse under the most pressure",
        value: needy.warehouseName,
        context: `${String(needy.criticalSkuCount)} product(s) short${
          needy.inboundTransferOpportunityCount > 0
            ? `, ${String(needy.inboundTransferOpportunityCount)} could be covered by a transfer in`
            : ""
        }`,
      });
    }
    const donor = [...cards].sort(
      (a, b) => b.outboundSurplusOpportunityCount - a.outboundSurplusOpportunityCount,
    )[0];
    if (donor && donor.outboundSurplusOpportunityCount > 0) {
      figures.push({
        label: "Warehouse with the most spare stock to share",
        value: donor.warehouseName,
        context: `${String(donor.outboundSurplusOpportunityCount)} product(s) could move to a warehouse that needs them`,
      });
    }

    const directAnswer =
      dash.totalTransferOpportunities === 0
        ? "No stock needs moving between warehouses right now."
        : `${this.plural(dash.totalTransferOpportunities, "transfer could", "transfers could")} move spare stock to warehouses that are short, before buying more.`;

    const recommendedAction =
      dash.totalTransferOpportunities > 0 && needy && needy.criticalSkuCount > 0
        ? `Look at the transfers into ${needy.warehouseName} first, since it is the most short.`
        : null;

    if (missingCost > 0) {
      warnings.push(
        `${this.plural(missingCost, "product has", "products have")} no cost on file, so warehouse value figures are a lower bound.`,
      );
    }
    assumptions.push(
      "Transfers respect each warehouse's safety stock and only move stock that is genuinely spare; nothing is moved automatically.",
    );

    return {
      question: "How is stock spread across my warehouses, and what should I move?",
      intent: "WAREHOUSE_NEED",
      directAnswer,
      figures,
      recommendedAction,
      calculationExplanation:
        "Each warehouse is scored on products short of their reorder target and products in excess of it. A transfer opportunity pairs a warehouse with spare stock to one that is short, without dropping the source below its own safety stock.",
      dataTimestamp: new Date().toISOString(),
      assumptions,
      warnings,
    };
  }
}
