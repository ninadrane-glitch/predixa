import { Inject, Injectable } from "@nestjs/common";
import {
  formatCurrencyAmount,
  type AssistantCitation,
  type AssistantIntent,
  type AssistantSuggestedQuestion,
  type AssistantSupportingMetric,
  type AssistantToolCallRecord,
} from "@aii/shared";
import { PrismaService } from "../prisma/prisma.service.js";

function toNum(
  val: { toNumber(): number } | number | null | undefined,
): number | null {
  if (val === null || val === undefined) return null;
  return typeof val === "number" ? val : val.toNumber();
}

export const ASSISTANT_SUGGESTED_QUESTIONS: AssistantSuggestedQuestion[] = [
  {
    id: "sq-stockout-first",
    intent: "STOCKOUT_FIRST",
    question: "Which SKU is likely to stock out first?",
    category: "Stockout Risk",
  },
  {
    id: "sq-wh-need",
    intent: "WAREHOUSE_NEED",
    question: "Which warehouse needs stock today?",
    category: "Warehouses",
  },
  {
    id: "sq-monthly-buy",
    intent: "MONTHLY_PURCHASE_PLAN",
    question: "How much should I purchase this month?",
    category: "Purchasing",
  },
  {
    id: "sq-excess-stock",
    intent: "EXCESS_STOCK",
    question: "Which products have excess stock?",
    category: "Excess Stock",
  },
  {
    id: "sq-low-cover",
    intent: "LOW_COVER_SKUS",
    question: "Show SKUs with less than 10 days of cover.",
    category: "Stock Cover",
  },
  {
    id: "sq-transfer-vs-po",
    intent: "TRANSFER_VS_PO",
    question: "Should I transfer stock or raise a PO?",
    category: "Replenishment",
  },
  {
    id: "sq-delayed-pos",
    intent: "DELAYED_SUPPLIERS",
    question: "Which suppliers have delayed orders?",
    category: "Suppliers",
  },
  {
    id: "sq-excess-capital",
    intent: "EXCESS_CAPITAL",
    question: "How much verified capital is tied up in excess inventory?",
    category: "Capital",
  },
  {
    id: "sq-why-critical",
    intent: "WHY_CRITICAL",
    question: "Why is this SKU critical?",
    category: "Explainability",
  },
];

export interface AssistantToolResolution {
  intent: AssistantIntent;
  directAnswer: string;
  toolCalls: AssistantToolCallRecord[];
  citations: AssistantCitation[];
  supportingValues: AssistantSupportingMetric[];
  recommendedAction: string | null;
  calculationExplanation: string;
  dataTimestamp: string | null;
  assumptions: string[];
  warnings: string[];
}

/**
 * Deterministic intent router + strict read-only tenant-scoped backend tools.
 * Never executes arbitrary SQL and never exposes or calculates with unverified data.
 */
@Injectable()
export class AssistantToolsService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  detectIntent(question: string): {
    intent: AssistantIntent;
    coverThresholdDays: number;
    skuSearchToken: string | null;
  } {
    const q = question.toLowerCase();

    const coverMatch = q.match(/less\s+than\s+(\d+)\s+days|under\s+(\d+)\s+days|<\s*(\d+)\s*d/);
    const coverThresholdDays = coverMatch
      ? Number(coverMatch[1] ?? coverMatch[2] ?? coverMatch[3] ?? 10)
      : 10;

    // Extract SKU code candidate like SKU-XXX or SERUM-10
    const skuMatch = question.match(/\b([A-Z]{2,}[A-Z0-9_-]*-\d+[A-Z0-9_-]*|[A-Z0-9]{2,}-\d+)\b/);
    const skuSearchToken = skuMatch ? skuMatch[1]! : null;

    if (q.includes("why") && (q.includes("critical") || skuSearchToken)) {
      return { intent: "WHY_CRITICAL", coverThresholdDays, skuSearchToken };
    }
    if (q.includes("transfer") && (q.includes("po") || q.includes("purchase") || q.includes("buy") || q.includes("raise"))) {
      return { intent: "TRANSFER_VS_PO", coverThresholdDays, skuSearchToken };
    }
    if (q.includes("delay") || (q.includes("supplier") && (q.includes("late") || q.includes("overdue") || q.includes("risk")))) {
      return { intent: "DELAYED_SUPPLIERS", coverThresholdDays, skuSearchToken };
    }
    if (q.includes("capital") || q.includes("money") || q.includes("tied up") || q.includes("value in excess")) {
      return { intent: "EXCESS_CAPITAL", coverThresholdDays, skuSearchToken };
    }
    if (q.includes("excess") || q.includes("slow-moving") || q.includes("slow moving") || q.includes("non-moving")) {
      return { intent: "EXCESS_STOCK", coverThresholdDays, skuSearchToken };
    }
    if (q.includes("less than") || q.includes("under ") || q.includes("cover") || q.includes("days of stock")) {
      return { intent: "LOW_COVER_SKUS", coverThresholdDays, skuSearchToken };
    }
    if (q.includes("purchase") || q.includes("buy") || q.includes("order") || q.includes("reorder")) {
      return { intent: "MONTHLY_PURCHASE_PLAN", coverThresholdDays, skuSearchToken };
    }
    if (q.includes("warehouse") && (q.includes("need") || q.includes("short"))) {
      return { intent: "WAREHOUSE_NEED", coverThresholdDays, skuSearchToken };
    }
    if (q.includes("stock out") || q.includes("stockout") || q.includes("first") || q.includes("risk")) {
      return { intent: "STOCKOUT_FIRST", coverThresholdDays, skuSearchToken };
    }
    return { intent: "GENERAL_SUMMARY", coverThresholdDays, skuSearchToken };
  }

  async resolveQuestion(
    organizationId: string,
    question: string,
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const org = await prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
    });

    const detected = this.detectIntent(question);
    const baseWarnings: string[] = [];

    if (/select\s+.+\s+from|drop\s+table|union\s+select/i.test(question)) {
      baseWarnings.push(
        "Raw SQL execution is disabled; query answered strictly using verified tenant-scoped tools.",
      );
    }

    switch (detected.intent) {
      case "STOCKOUT_FIRST":
        return this.getStockoutFirstTool(organizationId, org.currencyCode, baseWarnings);
      case "LOW_COVER_SKUS":
        return this.getLowCoverSkusTool(
          organizationId,
          detected.coverThresholdDays,
          baseWarnings,
        );
      case "WAREHOUSE_NEED":
        return this.getWarehouseNeedTool(organizationId, baseWarnings);
      case "MONTHLY_PURCHASE_PLAN":
        return this.getMonthlyPurchasePlanTool(
          organizationId,
          org.currencyCode,
          baseWarnings,
        );
      case "EXCESS_STOCK":
      case "EXCESS_CAPITAL":
        return this.getExcessStockAndCapitalTool(
          organizationId,
          org.currencyCode,
          detected.intent,
          baseWarnings,
        );
      case "DELAYED_SUPPLIERS":
        return this.getDelayedSuppliersTool(organizationId, baseWarnings);
      case "TRANSFER_VS_PO":
        return this.compareTransferVsPurchaseTool(
          organizationId,
          org.currencyCode,
          detected.skuSearchToken,
          baseWarnings,
        );
      case "WHY_CRITICAL":
        return this.whyCriticalSkuTool(
          organizationId,
          detected.skuSearchToken,
          baseWarnings,
        );
      default:
        return this.getGeneralDecisionSummaryTool(
          organizationId,
          org.currencyCode,
          baseWarnings,
        );
    }
  }

  private async getStockoutFirstTool(
    organizationId: string,
    currencyCode: string,
    warnings: string[],
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const snaps = await prisma.stockoutRiskSnapshot.findMany({
      where: {
        organizationId,
        riskLabel: { in: ["CRITICAL", "HIGH", "MEDIUM"] },
      },
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ daysUntilStockout: "asc" }, { simpleStockCoverDays: "asc" }],
      take: 5,
    });

    const latestTs = snaps[0]?.calculatedAt.toISOString() ?? null;
    const toolCalls: AssistantToolCallRecord[] = [
      {
        toolName: "getStockoutRisksTool",
        argumentsSummary: { organizationId, limit: 5 },
        recordCount: snaps.length,
        dataTimestamp: latestTs,
      },
    ];

    if (snaps.length === 0) {
      return {
        intent: "STOCKOUT_FIRST",
        directAnswer:
          "Unavailable: No active CRITICAL, HIGH, or MEDIUM stockout risk snapshots exist yet. Upload sales and inventory reports and run Stockout Intelligence first.",
        toolCalls,
        citations: [],
        supportingValues: [],
        recommendedAction: "Import daily sales & stock snapshots, then run Stockout Intelligence.",
        calculationExplanation:
          "Evaluated from StockoutRiskSnapshot sorted by lowest deterministic daysUntilStockout and simpleStockCoverDays.",
        dataTimestamp: null,
        assumptions: ["Strictly checks verified tenant StockoutRiskSnapshot records."],
        warnings: [...warnings, "No computed stockout risk records found for this organization."],
      };
    }

    const top = snaps[0]!;
    const cov = toNum(top.simpleStockCoverDays);
    const demand = toNum(top.forecastDailyDemand);
    const suppDays = top.daysUntilStockout ?? cov;

    return {
      intent: "STOCKOUT_FIRST",
      directAnswer: `${top.sku.skuCode} (${top.sku.name}) at warehouse ${top.warehouse.code} is projected to stock out first (${top.riskLabel}, ${suppDays !== null ? `${String(suppDays)} days until stockout` : "cover unknown"}, available ${String(top.availableQty ?? 0)} units).`,
      toolCalls,
      citations: snaps.slice(0, 3).map((s) => ({
        entityType: "SKU",
        id: s.skuId,
        label: `${s.sku.skuCode} @ ${s.warehouse.code}`,
        href: `/app/stockout-intelligence/${s.skuId}`,
      })),
      supportingValues: snaps.map((s) => {
        const d = toNum(s.simpleStockCoverDays);
        const dem = toNum(s.forecastDailyDemand);
        return {
          label: `${s.sku.skuCode} (${s.warehouse.code})`,
          value:
            s.daysUntilStockout !== null
              ? `${String(s.daysUntilStockout)}d until stockout`
              : d !== null
                ? `${d.toFixed(1)}d cover`
                : "Unavailable",
          context: `Risk: ${s.riskLabel}, Avail: ${String(s.availableQty ?? "null")}, Demand: ${dem !== null ? `${dem.toFixed(2)}/d` : "Unavailable"}`,
        };
      }),
      recommendedAction: `Inspect transfer options or expedite replenishment for ${top.sku.skuCode} at ${top.warehouse.code}.`,
      calculationExplanation: `Time-phased stockout projection uses available=${String(top.availableQty ?? 0)}, forecastDailyDemand=${demand !== null ? demand.toFixed(2) : "null"} (${top.forecastMethod}), and confirmed inbound=${String(top.eligibleInboundQty)}. Currency: ${currencyCode}.`,
      dataTimestamp: latestTs,
      assumptions: [top.thresholdExplanation],
      warnings,
    };
  }

  private async getLowCoverSkusTool(
    organizationId: string,
    maxDays: number,
    warnings: string[],
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const snaps = await prisma.stockoutRiskSnapshot.findMany({
      where: {
        organizationId,
        simpleStockCoverDays: { lt: maxDays },
      },
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
      orderBy: { simpleStockCoverDays: "asc" },
      take: 15,
    });

    const latestTs = snaps[0]?.calculatedAt.toISOString() ?? null;
    const toolCalls: AssistantToolCallRecord[] = [
      {
        toolName: "getStockoutRisksTool",
        argumentsSummary: { organizationId, maxCoverDays: maxDays },
        recordCount: snaps.length,
        dataTimestamp: latestTs,
      },
    ];

    if (snaps.length === 0) {
      return {
        intent: "LOW_COVER_SKUS",
        directAnswer: `No SKU-warehouse positions currently show verified stock cover below ${String(maxDays)} days (positions with zero or missing demand are excluded rather than returned as < ${String(maxDays)} days).`,
        toolCalls,
        citations: [],
        supportingValues: [],
        recommendedAction: "Review Forecasting or Data Imports if expected SKUs are missing history.",
        calculationExplanation: `Filtered StockoutRiskSnapshot where simpleStockCoverDays < ${String(maxDays)} (availableQty / forecastDailyDemand).`,
        dataTimestamp: latestTs,
        assumptions: ["Zero-demand and UNAVAILABLE positions are excluded to avoid infinite/zero cover distortion."],
        warnings,
      };
    }

    return {
      intent: "LOW_COVER_SKUS",
      directAnswer: `Found ${String(snaps.length)} SKU-warehouse position(s) with less than ${String(maxDays)} days of stock cover. Lowest is ${snaps[0]!.sku.skuCode} at ${snaps[0]!.warehouse.code} (${toNum(snaps[0]!.simpleStockCoverDays)?.toFixed(1) ?? "0"}d cover).`,
      toolCalls,
      citations: snaps.slice(0, 5).map((s) => ({
        entityType: "SKU",
        id: s.skuId,
        label: `${s.sku.skuCode} @ ${s.warehouse.code}`,
        href: `/app/stockout-intelligence/${s.skuId}`,
      })),
      supportingValues: snaps.map((s) => ({
        label: `${s.sku.skuCode} @ ${s.warehouse.code}`,
        value: `${toNum(s.simpleStockCoverDays)?.toFixed(1) ?? "0"} days`,
        context: `Available ${String(s.availableQty ?? 0)}, Daily Demand ${toNum(s.forecastDailyDemand)?.toFixed(2) ?? "Unavailable"}/d, Risk ${s.riskLabel}`,
      })),
      recommendedAction: "Prioritize replenishment or inter-warehouse transfers for CRITICAL positions first.",
      calculationExplanation: `simpleStockCoverDays = availableQty / forecastDailyDemand filtered strictly under ${String(maxDays)} days.`,
      dataTimestamp: latestTs,
      assumptions: ["Only positions with verified positive demand forecasts are ranked."],
      warnings,
    };
  }

  private async getWarehouseNeedTool(
    organizationId: string,
    warnings: string[],
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const snaps = await prisma.stockoutRiskSnapshot.findMany({
      where: {
        organizationId,
        riskLabel: { in: ["CRITICAL", "HIGH"] },
      },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        sku: { select: { id: true, skuCode: true } },
      },
    });

    const latestTs = snaps[0]?.calculatedAt.toISOString() ?? null;
    const byWh = new Map<
      string,
      {
        warehouseId: string;
        code: string;
        name: string;
        criticalCount: number;
        highCount: number;
        sampleSkus: string[];
      }
    >();

    for (const s of snaps) {
      const cur = byWh.get(s.warehouseId) ?? {
        warehouseId: s.warehouseId,
        code: s.warehouse.code,
        name: s.warehouse.name,
        criticalCount: 0,
        highCount: 0,
        sampleSkus: [],
      };
      if (s.riskLabel === "CRITICAL") cur.criticalCount++;
      else cur.highCount++;
      if (cur.sampleSkus.length < 3) cur.sampleSkus.push(s.sku.skuCode);
      byWh.set(s.warehouseId, cur);
    }

    const sorted = Array.from(byWh.values()).sort(
      (a, b) =>
        b.criticalCount - a.criticalCount || b.highCount - a.highCount,
    );

    const toolCalls: AssistantToolCallRecord[] = [
      {
        toolName: "getWarehouseNeedsAndComparisonTool",
        argumentsSummary: { organizationId },
        recordCount: snaps.length,
        dataTimestamp: latestTs,
      },
    ];

    if (sorted.length === 0) {
      return {
        intent: "WAREHOUSE_NEED",
        directAnswer:
          "No active warehouse currently shows CRITICAL or HIGH stockout shortages in verified snapshots.",
        toolCalls,
        citations: [],
        supportingValues: [],
        recommendedAction: "Monitor warehouse cover on Warehouse Intelligence.",
        calculationExplanation:
          "Aggregated CRITICAL and HIGH StockoutRiskSnapshot counts grouped per active warehouse.",
        dataTimestamp: latestTs,
        assumptions: ["Evaluates only positions with StockoutRiskSnapshot coverage."],
        warnings,
      };
    }

    const top = sorted[0]!;
    return {
      intent: "WAREHOUSE_NEED",
      directAnswer: `${top.code} (${top.name}) has the highest immediate need today with ${String(top.criticalCount)} critical and ${String(top.highCount)} high-risk SKUs (e.g., ${top.sampleSkus.join(", ")}).`,
      toolCalls,
      citations: sorted.map((w) => ({
        entityType: "WAREHOUSE",
        id: w.warehouseId,
        label: `${w.code} (${w.name})`,
        href: "/app/warehouse-intelligence",
      })),
      supportingValues: sorted.map((w) => ({
        label: `${w.code} — ${w.name}`,
        value: `${String(w.criticalCount)} critical / ${String(w.highCount)} high-risk SKUs`,
        context: `Sample SKUs: ${w.sampleSkus.join(", ")}`,
      })),
      recommendedAction: `Open Warehouse Intelligence to evaluate transfers into ${top.code} before issuing external POs.`,
      calculationExplanation:
        "Counts CRITICAL and HIGH risk SKU positions per warehouse from StockoutRiskSnapshot.",
      dataTimestamp: latestTs,
      assumptions: ["In-transit stock is excluded from destination availability until physically received."],
      warnings,
    };
  }

  private async getMonthlyPurchasePlanTool(
    organizationId: string,
    currencyCode: string,
    warnings: string[],
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const recs = await prisma.recommendation.findMany({
      where: {
        organizationId,
        type: "PURCHASE_ORDER",
        isLatest: true,
        lifecycleStatus: {
          in: ["NEW", "UNDER_REVIEW", "EDITED", "APPROVED", "IN_PROGRESS"],
        },
      },
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { code: true } },
        supplier: { select: { name: true } },
      },
      orderBy: { priorityScore: "desc" },
    });

    const latestTs = recs[0]?.calculatedAt.toISOString() ?? null;
    const toolCalls: AssistantToolCallRecord[] = [
      {
        toolName: "getPurchasePlanAndDelayTool",
        argumentsSummary: { organizationId, statusFilter: "OPEN_PLANNED" },
        recordCount: recs.length,
        dataTimestamp: latestTs,
      },
    ];

    if (recs.length === 0) {
      return {
        intent: "MONTHLY_PURCHASE_PLAN",
        directAnswer:
          "Unavailable: No open purchase plan recommendations exist yet. Run Purchase Planning first to generate MOQ-adjusted order quantities.",
        toolCalls,
        citations: [],
        supportingValues: [],
        recommendedAction: "Open Purchase Planning and run replenishment calculation.",
        calculationExplanation:
          "Sums net replenishment suggestions across open latest PURCHASE_ORDER recommendations.",
        dataTimestamp: null,
        assumptions: ["Excludes rejected, completed, and expired recommendations."],
        warnings: [...warnings, "No open PURCHASE_ORDER recommendations found."],
      };
    }

    let totalUnits = 0;
    let totalCost = 0;
    let missingCostLines = 0;

    for (const r of recs) {
      const qty = r.editedQty ?? r.recommendedQty ?? 0;
      totalUnits += qty;
      const val = toNum(r.financialImpactAmount);
      if (val !== null) {
        totalCost += val;
      } else {
        missingCostLines++;
      }
    }

    if (missingCostLines > 0) {
      warnings.push(
        `${String(missingCostLines)} purchase line(s) lack verified supplier unit cost and are excluded from total monetary spend.`,
      );
    }

    return {
      intent: "MONTHLY_PURCHASE_PLAN",
      directAnswer: `Open purchase plan totals ${totalUnits.toLocaleString()} units across ${String(recs.length)} SKU-warehouse recommendation(s)${missingCostLines === 0 ? ` (${formatCurrencyAmount(totalCost, currencyCode)})` : ` (${formatCurrencyAmount(totalCost, currencyCode)} across costed lines; ${String(missingCostLines)} missing cost)`}.`,
      toolCalls,
      citations: recs.slice(0, 5).map((r) => ({
        entityType: "RECOMMENDATION",
        id: r.id,
        label: `${r.sku?.skuCode ?? "SKU"} -> ${r.warehouse?.code ?? "WH"}`,
        href: "/app/purchase-planning",
      })),
      supportingValues: recs.slice(0, 6).map((r) => {
        const qty = r.editedQty ?? r.recommendedQty ?? 0;
        const val = toNum(r.financialImpactAmount);
        return {
          label: `${r.sku?.skuCode ?? "SKU"} @ ${r.warehouse?.code ?? "WH"}`,
          value: `${qty.toLocaleString()} units`,
          context: `${r.supplier?.name ?? "No supplier"} · ${val !== null ? formatCurrencyAmount(val, r.currencyCode) : "Cost unavailable"}`,
        };
      }),
      recommendedAction: "Review and approve lines on Purchase Planning before exporting or creating advisory PO drafts.",
      calculationExplanation:
        "targetStock - availableStock - eligibleInbound - approvedTransfers, adjusted sequentially by MOQ, order multiple, and MOV where cost is verified.",
      dataTimestamp: latestTs,
      assumptions: ["Includes active open PURCHASE_ORDER recommendations only."],
      warnings,
    };
  }

  private async getExcessStockAndCapitalTool(
    organizationId: string,
    currencyCode: string,
    intent: "EXCESS_STOCK" | "EXCESS_CAPITAL",
    warnings: string[],
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.excessInventorySnapshot.findMany({
      where: {
        organizationId,
        OR: [{ isExcess: true }, { isSlowMoving: true }, { isNonMoving: true }],
      },
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ excessValueAmount: "desc" }, { excessUnits: "desc" }],
    });

    const latestTs = rows[0]?.calculatedAt.toISOString() ?? null;
    const toolCalls: AssistantToolCallRecord[] = [
      {
        toolName: "getExcessAndTiedUpCapitalTool",
        argumentsSummary: { organizationId },
        recordCount: rows.length,
        dataTimestamp: latestTs,
      },
    ];

    if (rows.length === 0) {
      return {
        intent,
        directAnswer:
          "Unavailable: No excess or slow-moving inventory snapshots found. Run Excess Inventory analysis first.",
        toolCalls,
        citations: [],
        supportingValues: [],
        recommendedAction: "Run Excess Inventory analysis to compute capital tie-up and ageing.",
        calculationExplanation: "excessUnits = max(0, availableQty - targetStockQty); excessValue = excessUnits * verifiedUnitCost.",
        dataTimestamp: null,
        assumptions: ["Positions with missing sales history are never flagged as non-moving 0-demand items."],
        warnings: [...warnings, "No excess inventory snapshots computed yet."],
      };
    }

    let totalExcessUnits = 0;
    let verifiedCapital = 0;
    let valuedCount = 0;
    let missingCostCount = 0;

    for (const r of rows) {
      const units = toNum(r.excessUnits) ?? 0;
      totalExcessUnits += units;
      const val = toNum(r.excessValueAmount);
      if (val !== null) {
        verifiedCapital += val;
        valuedCount++;
      } else if (units > 0) {
        missingCostCount++;
      }
    }

    if (missingCostCount > 0) {
      warnings.push(
        `${String(missingCostCount)} excess position(s) lack verified unit cost and are excluded from capital tie-up totals.`,
      );
    }

    const capText =
      valuedCount > 0
        ? formatCurrencyAmount(verifiedCapital, currencyCode)
        : "Unavailable (missing unit costs)";

    return {
      intent,
      directAnswer:
        intent === "EXCESS_CAPITAL"
          ? `Verified capital tied up in excess inventory is ${capText} across ${Math.round(totalExcessUnits).toLocaleString()} excess units (${String(rows.length)} excess/slow-moving positions).`
          : `Identified ${String(rows.length)} excess or slow-moving SKU-warehouse positions totaling ${Math.round(totalExcessUnits).toLocaleString()} excess units (verified tied-up value: ${capText}).`,
      toolCalls,
      citations: rows.slice(0, 5).map((r) => ({
        entityType: "SKU",
        id: r.skuId,
        label: `${r.sku.skuCode} @ ${r.warehouse.code}`,
        href: "/app/excess-inventory",
      })),
      supportingValues: rows.slice(0, 6).map((r) => {
        const units = toNum(r.excessUnits);
        const val = toNum(r.excessValueAmount);
        return {
          label: `${r.sku.skuCode} @ ${r.warehouse.code}`,
          value:
            val !== null
              ? formatCurrencyAmount(val, r.currencyCode)
              : `${units !== null ? String(Math.round(units)) : "0"} units (Cost unavailable)`,
          context: `Class: ${r.classification}, Cover: ${toNum(r.stockCoverDays)?.toFixed(1) ?? "N/A"}d`,
        };
      }),
      recommendedAction: "Review pricing/promotions, pause reorders, or transfer surplus to shortage warehouses.",
      calculationExplanation:
        "excessUnits = max(0, availableQty - targetStockQty); excessValueAmount multiplies excessUnits by verified unitCost only (never coerced to 0).",
      dataTimestamp: latestTs,
      assumptions: ["Missing unit cost items preserve unit counts while marking capital as Unavailable."],
      warnings,
    };
  }

  private async getDelayedSuppliersTool(
    organizationId: string,
    warnings: string[],
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const now = new Date();
    const pos = await prisma.purchaseOrder.findMany({
      where: {
        organizationId,
        status: { in: ["UNCONFIRMED", "CONFIRMED", "PARTIALLY_RECEIVED"] },
        expectedDeliveryDate: { lt: now },
      },
      include: {
        supplier: { select: { id: true, name: true, code: true } },
        destinationWarehouse: { select: { code: true } },
        items: true,
      },
      orderBy: { expectedDeliveryDate: "asc" },
    });

    const latestTs = pos[0]?.updatedAt.toISOString() ?? null;
    const toolCalls: AssistantToolCallRecord[] = [
      {
        toolName: "getPurchasePlanAndDelayTool",
        argumentsSummary: { organizationId, delayedOnly: true },
        recordCount: pos.length,
        dataTimestamp: latestTs,
      },
    ];

    if (pos.length === 0) {
      return {
        intent: "DELAYED_SUPPLIERS",
        directAnswer:
          "No open purchase orders are currently past their expected delivery date.",
        toolCalls,
        citations: [],
        supportingValues: [],
        recommendedAction: "Continue monitoring upcoming PO delivery dates in Purchase Planning.",
        calculationExplanation:
          "Checks open PurchaseOrder records (UNCONFIRMED, CONFIRMED, PARTIALLY_RECEIVED) where expectedDeliveryDate < current UTC timestamp.",
        dataTimestamp: now.toISOString(),
        assumptions: ["Only open POs with populated expectedDeliveryDate are flagged as delayed."],
        warnings,
      };
    }

    return {
      intent: "DELAYED_SUPPLIERS",
      directAnswer: `${String(pos.length)} open purchase order(s) have passed their expected receipt date, led by ${pos[0]!.poNumber} from ${pos[0]!.supplier.name} (due ${pos[0]!.expectedDeliveryDate!.toISOString().slice(0, 10)}).`,
      toolCalls,
      citations: pos.slice(0, 5).map((p) => ({
        entityType: "PURCHASE_ORDER",
        id: p.id,
        label: `${p.poNumber} (${p.supplier.name})`,
        href: "/app/purchase-planning",
      })),
      supportingValues: pos.slice(0, 6).map((p) => {
        const openQty = p.items.reduce(
          (acc, i) => acc + Math.max(0, i.orderedQty - i.receivedQty - i.cancelledQty),
          0,
        );
        const daysLate = Math.max(
          1,
          Math.round(
            (now.getTime() - p.expectedDeliveryDate!.getTime()) / 86_400_000,
          ),
        );
        return {
          label: `${p.poNumber} (${p.supplier.name})`,
          value: `${String(daysLate)}d overdue`,
          context: `WH ${p.destinationWarehouse.code}, ${String(openQty)} open units, status ${p.status}`,
        };
      }),
      recommendedAction: "Follow up with affected suppliers to revise expected delivery dates or evaluate alternate stock transfers.",
      calculationExplanation:
        "delayDays = today - expectedDeliveryDate across open PurchaseOrder records.",
      dataTimestamp: now.toISOString(),
      assumptions: ["Cancelled and fully received POs are excluded."],
      warnings,
    };
  }

  private async compareTransferVsPurchaseTool(
    organizationId: string,
    currencyCode: string,
    skuToken: string | null,
    warnings: string[],
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const [transfers, purchases] = await Promise.all([
      prisma.recommendation.findMany({
        where: {
          organizationId,
          type: "INTER_WAREHOUSE_TRANSFER",
          isLatest: true,
          lifecycleStatus: { in: ["NEW", "UNDER_REVIEW", "EDITED", "APPROVED"] },
          ...(skuToken
            ? { sku: { skuCode: { contains: skuToken, mode: "insensitive" } } }
            : {}),
        },
        include: {
          sku: { select: { id: true, skuCode: true, name: true } },
          warehouse: { select: { code: true } },
          sourceWarehouse: { select: { code: true } },
        },
        orderBy: { priorityScore: "desc" },
        take: 5,
      }),
      prisma.recommendation.findMany({
        where: {
          organizationId,
          type: "PURCHASE_ORDER",
          isLatest: true,
          lifecycleStatus: { in: ["NEW", "UNDER_REVIEW", "EDITED", "APPROVED"] },
          ...(skuToken
            ? { sku: { skuCode: { contains: skuToken, mode: "insensitive" } } }
            : {}),
        },
        include: {
          sku: { select: { id: true, skuCode: true, name: true } },
          warehouse: { select: { code: true } },
          supplier: { select: { name: true } },
        },
        orderBy: { priorityScore: "desc" },
        take: 5,
      }),
    ]);

    const latestTs =
      transfers[0]?.calculatedAt.toISOString() ??
      purchases[0]?.calculatedAt.toISOString() ??
      null;
    const toolCalls: AssistantToolCallRecord[] = [
      {
        toolName: "compareTransferVsPurchaseTool",
        argumentsSummary: { organizationId, skuFilter: skuToken },
        recordCount: transfers.length + purchases.length,
        dataTimestamp: latestTs,
      },
    ];

    if (transfers.length === 0 && purchases.length === 0) {
      return {
        intent: "TRANSFER_VS_PO",
        directAnswer:
          "Unavailable: Neither transfer recommendations nor purchase recommendations are currently open. Run Recommendations or Warehouse & Purchase Planning first.",
        toolCalls,
        citations: [],
        supportingValues: [],
        recommendedAction: "Run Warehouse Intelligence and Purchase Planning to compare options.",
        calculationExplanation:
          "Compares feasible inter-warehouse transfer lead time & surplus against supplier replenishment lead time & MOQ.",
        dataTimestamp: null,
        assumptions: ["Transfer never draws source warehouse below safety stock."],
        warnings,
      };
    }

    const bestTr = transfers[0] ?? null;
    const trMeta = (bestTr?.metadataJson ?? {}) as Record<string, unknown>;
    const trFeasible = Boolean(trMeta.isFeasibleForImmediateShortage);
    const bestPo = purchases[0] ?? null;

    let answer = "";
    if (bestTr && trFeasible) {
      answer = `Transfer first is feasible for immediate shortage: move ${String(bestTr.recommendedQty ?? 0)} units of ${bestTr.sku?.skuCode ?? "SKU"} from ${bestTr.sourceWarehouse?.code ?? "Source"} to ${bestTr.warehouse?.code ?? "Dest"} (transit ${String(trMeta.transitDays ?? "unknown")}d vs shortage ${String(trMeta.destinationDaysUntilStockout ?? "unknown")}d), while using a PO for longer-horizon cover.`;
    } else if (bestTr && !trFeasible && bestPo) {
      answer = `Raise a PO rather than relying solely on transfer: candidate transfer for ${bestTr.sku?.skuCode ?? "SKU"} is flagged ${String(trMeta.feasibilityStatus ?? "LATE_FOR_SHORTAGE")}, whereas PO replenishment (${String(bestPo.recommendedQty ?? 0)} units from ${bestPo.supplier?.name ?? "supplier"}) restores target stock.`;
    } else if (bestPo) {
      answer = `Raise a PO (${String(bestPo.recommendedQty ?? 0)} units of ${bestPo.sku?.skuCode ?? "SKU"} at ${bestPo.warehouse?.code ?? "WH"} from ${bestPo.supplier?.name ?? "supplier"}); no donor warehouse currently has safe transferable surplus above safety stock.`;
    }

    return {
      intent: "TRANSFER_VS_PO",
      directAnswer: answer,
      toolCalls,
      citations: [
        ...transfers.slice(0, 2).map((t) => ({
          entityType: "RECOMMENDATION" as const,
          id: t.id,
          label: `Transfer ${t.sku?.skuCode ?? ""}: ${t.sourceWarehouse?.code ?? ""} -> ${t.warehouse?.code ?? ""}`,
          href: "/app/warehouse-intelligence",
        })),
        ...purchases.slice(0, 2).map((p) => ({
          entityType: "RECOMMENDATION" as const,
          id: p.id,
          label: `PO ${p.sku?.skuCode ?? ""} @ ${p.warehouse?.code ?? ""}`,
          href: "/app/purchase-planning",
        })),
      ],
      supportingValues: [
        ...(bestTr
          ? [
              {
                label: `Best Transfer (${bestTr.sku?.skuCode ?? ""})`,
                value: `${String(bestTr.recommendedQty ?? 0)} units`,
                context: `${bestTr.sourceWarehouse?.code ?? ""} -> ${bestTr.warehouse?.code ?? ""} (${String(trMeta.feasibilityStatus ?? "CHECK")})`,
              },
            ]
          : []),
        ...(bestPo
          ? [
              {
                label: `Best PO (${bestPo.sku?.skuCode ?? ""})`,
                value: `${String(bestPo.recommendedQty ?? 0)} units`,
                context: `${bestPo.supplier?.name ?? "Supplier"} · ${bestPo.financialImpactAmount !== null ? formatCurrencyAmount(toNum(bestPo.financialImpactAmount) ?? 0, currencyCode) : "Cost unavailable"}`,
              },
            ]
          : []),
      ],
      recommendedAction:
        bestTr && trFeasible
          ? "Approve and create the advisory transfer draft on Warehouse Intelligence, and size any follow-on PO net of the approved transfer."
          : "Approve the purchase recommendation on Purchase Planning.",
      calculationExplanation:
        "Compares donor transferable surplus (available - safetyStock - reserved) and lane transit time against destination shortage date and supplier lead time.",
      dataTimestamp: latestTs,
      assumptions: ["Never reduces donor warehouse below safety stock."],
      warnings,
    };
  }

  private async whyCriticalSkuTool(
    organizationId: string,
    skuToken: string | null,
    warnings: string[],
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const rec = await prisma.recommendation.findFirst({
      where: {
        organizationId,
        isLatest: true,
        ...(skuToken
          ? { sku: { skuCode: { contains: skuToken, mode: "insensitive" } } }
          : { priorityBand: "CRITICAL" }),
      },
      include: {
        sku: { select: { id: true, skuCode: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        evidences: { orderBy: { version: "desc" }, take: 1 },
      },
      orderBy: [{ priorityScore: "desc" }, { calculatedAt: "desc" }],
    });

    const latestTs = rec?.calculatedAt.toISOString() ?? null;
    const toolCalls: AssistantToolCallRecord[] = [
      {
        toolName: "getRecommendationDetailsTool",
        argumentsSummary: { organizationId, skuToken },
        recordCount: rec ? 1 : 0,
        dataTimestamp: latestTs,
      },
    ];

    if (!rec) {
      return {
        intent: "WHY_CRITICAL",
        directAnswer: skuToken
          ? `Unavailable: No active recommendation or critical evaluation found matching SKU "${skuToken}".`
          : "Unavailable: No CRITICAL recommendation currently exists in your decision inbox.",
        toolCalls,
        citations: [],
        supportingValues: [],
        recommendedAction: "Refresh Recommendations or check Stockout Intelligence.",
        calculationExplanation:
          "Inspects deterministic priorityReason and versioned RecommendationEvidence.",
        dataTimestamp: null,
        assumptions: ["Evaluates verified Recommendation records for the active organization."],
        warnings,
      };
    }

    const ev = rec.evidences[0];
    const inputs = (ev?.inputsJson ?? {}) as Record<string, unknown>;
    return {
      intent: "WHY_CRITICAL",
      directAnswer: `${rec.sku?.skuCode ?? rec.summary} (${rec.warehouse?.code ?? "Org-wide"}) is rated ${rec.priorityBand} (${String(toNum(rec.priorityScore) ?? 0)}/100): ${rec.priorityReason ?? rec.summary}`,
      toolCalls,
      citations: [
        {
          entityType: "RECOMMENDATION",
          id: rec.id,
          label: `${rec.sku?.skuCode ?? rec.type} (${rec.priorityBand})`,
          href: "/app/recommendations",
        },
        ...(rec.skuId
          ? [
              {
                entityType: "SKU" as const,
                id: rec.skuId,
                label: `Stockout Detail: ${rec.sku?.skuCode ?? ""}`,
                href: `/app/stockout-intelligence/${rec.skuId}`,
              },
            ]
          : []),
      ],
      supportingValues: Object.entries(inputs)
        .slice(0, 6)
        .map(([k, v]) => ({
          label: k,
          value: v === null || v === undefined ? "null" : String(v),
        })),
      recommendedAction: rec.recommendedAction ?? rec.summary,
      calculationExplanation:
        ev?.formulaOrRule ?? rec.priorityReason ?? "Deterministic scoring rule",
      dataTimestamp: latestTs,
      assumptions: Array.isArray(ev?.assumptionsJson)
        ? (ev.assumptionsJson as string[])
        : [],
      warnings,
    };
  }

  private async getGeneralDecisionSummaryTool(
    organizationId: string,
    currencyCode: string,
    warnings: string[],
  ): Promise<AssistantToolResolution> {
    const prisma = this.prismaService.getClient();
    const [topRecs, critCount, openAlerts] = await Promise.all([
      prisma.recommendation.findMany({
        where: {
          organizationId,
          isLatest: true,
          lifecycleStatus: { in: ["NEW", "UNDER_REVIEW", "EDITED", "APPROVED"] },
        },
        include: {
          sku: { select: { skuCode: true } },
          warehouse: { select: { code: true } },
        },
        orderBy: { priorityScore: "desc" },
        take: 4,
      }),
      prisma.stockoutRiskSnapshot.count({
        where: { organizationId, riskLabel: "CRITICAL" },
      }),
      prisma.inventoryAlert.count({
        where: { organizationId, status: { in: ["OPEN", "ACKNOWLEDGED"] } },
      }),
    ]);

    const latestTs = topRecs[0]?.calculatedAt.toISOString() ?? null;
    const toolCalls: AssistantToolCallRecord[] = [
      {
        toolName: "getRecommendationDetailsTool",
        argumentsSummary: { organizationId, limit: 4 },
        recordCount: topRecs.length,
        dataTimestamp: latestTs,
      },
    ];

    if (topRecs.length === 0 && critCount === 0 && openAlerts === 0) {
      return {
        intent: "GENERAL_SUMMARY",
        directAnswer:
          "Unavailable: No active recommendations, stockout risks, or open alerts exist yet for your organization.",
        toolCalls,
        citations: [],
        supportingValues: [],
        recommendedAction: "Import inventory/sales files and run decision engines from the Dashboard or Recommendations page.",
        calculationExplanation:
          "Queries active Recommendation, StockoutRiskSnapshot, and InventoryAlert records.",
        dataTimestamp: null,
        assumptions: ["Strictly reads persisted tenant records."],
        warnings,
      };
    }

    return {
      intent: "GENERAL_SUMMARY",
      directAnswer: `Workspace summary (${currencyCode}): ${String(critCount)} critical stockout position(s), ${String(openAlerts)} active alert(s), and ${String(topRecs.length)}+ prioritized recommendation(s) led by "${topRecs[0]?.summary ?? "reviewing alerts"}".`,
      toolCalls,
      citations: [
        {
          entityType: "REPORT",
          id: "dashboard",
          label: "Main Decision Dashboard",
          href: "/app/dashboard",
        },
        {
          entityType: "REPORT",
          id: "recommendations",
          label: "Recommendations Inbox",
          href: "/app/recommendations",
        },
      ],
      supportingValues: topRecs.map((r) => ({
        label: `${r.type} (${r.priorityBand})`,
        value: r.recommendedQty !== null ? `Qty ${String(r.recommendedQty)}` : "Action",
        context: r.summary,
      })),
      recommendedAction: "Start with CRITICAL items in the Recommendations Inbox.",
      calculationExplanation:
        "Summarizes verified Recommendation scores, StockoutRiskSnapshot counts, and InventoryAlert counts.",
      dataTimestamp: latestTs,
      assumptions: ["No LLM arithmetic applied; counts reflect current PostgreSQL state."],
      warnings,
    };
  }
}
