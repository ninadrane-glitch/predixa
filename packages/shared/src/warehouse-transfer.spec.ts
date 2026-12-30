import { describe, expect, it } from "vitest";
import {
  calculateDestinationRequirement,
  calculateTransferableSurplus,
  evaluateTransferProposal,
  type WarehouseSkuPositionInput,
} from "./warehouse-transfer.js";

const AS_OF = "2026-12-17T12:00:00.000Z";

function makePos(
  overrides: Partial<WarehouseSkuPositionInput>,
): WarehouseSkuPositionInput {
  return {
    skuId: "sku-1",
    skuCode: "SERUM-30ML",
    skuName: "Vitamin C Serum 30ml",
    warehouseId: "wh-src",
    warehouseCode: "MUM-01",
    warehouseName: "Mumbai FC",
    availableQty: 200,
    eligibleInboundQty: 0,
    forecastDailyDemand: 10,
    stockCoverDays: 20,
    safetyStockQty: 50,
    targetStockQty: 150,
    riskLabel: "HEALTHY",
    timePhasedStockoutDate: null,
    daysUntilStockout: null,
    committedOutboundTransferQty: 0,
    isTransferOutAllowed: true,
    minTransferReserveUnits: 0,
    transferPackSize: null,
    minTransferQty: null,
    unitCost: 120,
    snapshotIds: ["snap-1"],
    poIds: [],
    ...overrides,
  };
}

describe("Stage 9 deterministic warehouse transfer & feasibility engine", () => {
  it("calculateTransferableSurplus enforces safety stock, committed outbound transfers, and configured restrictions", () => {
    const pos = makePos({
      availableQty: 200,
      safetyStockQty: 50,
      committedOutboundTransferQty: 20,
      minTransferReserveUnits: 10,
    });
    // max(0, 200 - 50 - 20 - 10) = 120
    const res = calculateTransferableSurplus(pos);
    expect(res.surplusQty).toBe(120);
    expect(res.isEligible).toBe(true);

    const disabled = calculateTransferableSurplus(
      makePos({ isTransferOutAllowed: false }),
    );
    expect(disabled.surplusQty).toBe(0);
    expect(
      disabled.warnings.some((w) => w.code === "SOURCE_TRANSFER_OUT_DISABLED"),
    ).toBe(true);

    const missingSafety = calculateTransferableSurplus(
      makePos({ safetyStockQty: null }),
    );
    expect(missingSafety.surplusQty).toBe(0);
    expect(
      missingSafety.warnings.some(
        (w) => w.code === "SOURCE_SAFETY_STOCK_UNAVAILABLE",
      ),
    ).toBe(true);
  });

  it("calculateDestinationRequirement subtracts available + eligible inbound from target stock cleanly", () => {
    const dest = makePos({
      warehouseId: "wh-dst",
      warehouseCode: "BLR-01",
      availableQty: 20,
      eligibleInboundQty: 40,
      targetStockQty: 180,
    });
    const need = calculateDestinationRequirement(dest);
    expect(need.projectedStockAfterSupply).toBe(60);
    expect(need.requirementQty).toBe(120);

    const noTarget = calculateDestinationRequirement(
      makePos({ warehouseId: "wh-dst", targetStockQty: null }),
    );
    expect(noTarget.requirementQty).toBeNull();
  });

  it("evaluateTransferProposal never drops source below safety stock and flags late arrivals as infeasible for immediate shortages", () => {
    const source = makePos({
      warehouseId: "wh-mum",
      warehouseCode: "MUM-01",
      availableQty: 200,
      safetyStockQty: 50,
      committedOutboundTransferQty: 20,
      minTransferReserveUnits: 10,
    }); // surplus = 120

    const dest = makePos({
      warehouseId: "wh-blr",
      warehouseCode: "BLR-01",
      availableQty: 20,
      eligibleInboundQty: 40,
      targetStockQty: 180,
      riskLabel: "CRITICAL",
      timePhasedStockoutDate: "2026-12-20", // 3 days from 2026-12-17
      daysUntilStockout: 3,
      poIds: ["po-1"],
    }); // need = 120

    // Timely lane (2d transit -> arrival 2026-12-19 <= 2026-12-20) with packSize=25 rounds DOWN to 100
    const timely = evaluateTransferProposal({
      source,
      destination: dest,
      lane: {
        id: "lane-1",
        transitDays: 2,
        transferCostPerUnit: 15,
        fixedTransferCost: 500,
        packSize: 25,
        minTransferQty: 25,
      },
      supplierReplenishment: {
        supplierId: "sup-1",
        supplierName: "Actives India",
        leadTimeDays: 10,
        unitCost: 120,
        moqUnits: 50,
      },
      asOfDate: AS_OF,
    })!;

    expect(timely).not.toBeNull();
    expect(timely.recommendedQty).toBe(100);
    expect(timely.maxSafeTransferQty).toBe(120);
    expect(timely.sourceAvailableAfter).toBe(100);
    expect(timely.sourceAvailableAfter).toBeGreaterThanOrEqual(
      timely.sourceSafetyStockBefore,
    );
    expect(timely.feasibilityStatus).toBe("FEASIBLE_TIMELY");
    expect(timely.isFeasibleForImmediateShortage).toBe(true);
    expect(timely.expectedArrivalDate).toBe("2026-12-19");
    expect(timely.estimatedTransferCost).toBe(2000); // 500 + 100 * 15
    expect(timely.supplierComparison?.fasterOption).toBe("TRANSFER");
    expect(timely.supplierComparison?.leadTimeAdvantageDays).toBe(8);
    expect(timely.supplierComparison?.supplierPurchaseCostEstimate).toBe(12000);

    // Late lane (5d transit -> arrival 2026-12-22 > stockout 2026-12-20) MUST NOT be shown as feasible solution
    const late = evaluateTransferProposal({
      source,
      destination: dest,
      lane: {
        id: "lane-late",
        transitDays: 5,
        transferCostPerUnit: null,
        fixedTransferCost: null,
        packSize: null,
        minTransferQty: null,
      },
      supplierReplenishment: null,
      asOfDate: AS_OF,
    })!;

    expect(late.feasibilityStatus).toBe("LATE_FOR_SHORTAGE");
    expect(late.isFeasibleForImmediateShortage).toBe(false);
    expect(late.expectedArrivalDate).toBe("2026-12-22");
    expect(late.estimatedTransferCost).toBeNull(); // never fabricates cost
    expect(
      late.warnings.some((w) => w.code === "TRANSFER_ARRIVES_AFTER_STOCKOUT"),
    ).toBe(true);

    // Unknown transit lane keeps expectedArrivalDate === null and warns cleanly
    const unknownTransit = evaluateTransferProposal({
      source,
      destination: dest,
      lane: null,
      supplierReplenishment: null,
      asOfDate: AS_OF,
    })!;

    expect(unknownTransit.feasibilityStatus).toBe("TRANSIT_TIME_UNKNOWN");
    expect(unknownTransit.expectedArrivalDate).toBeNull();
    expect(unknownTransit.isFeasibleForImmediateShortage).toBe(false);
    expect(
      unknownTransit.warnings.some((w) => w.code === "MISSING_LANE_TRANSIT_TIME"),
    ).toBe(true);
  });
});
