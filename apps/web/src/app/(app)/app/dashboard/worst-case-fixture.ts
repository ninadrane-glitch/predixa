import type { DashboardOverviewResponse } from "@aii/shared";

/**
 * A development-only stand-in for an account the demo database cannot
 * produce.
 *
 * The seeded demo organisation has two warehouses with distinct names. Real
 * accounts have twenty-eight, most of them Amazon fulfilment centres whose
 * names repeat exactly ("Amazon Warehouse Maharashtra" three times), almost
 * all of them carrying no risk at all. Every layout problem on this panel —
 * colliding axis ticks, a wall of rows reading "0 / 0", warehouses that
 * cannot be told apart — only appears at that shape, so verifying against the
 * demo data verifies nothing.
 *
 * The values below are modelled on a real account's figures. It enters
 * through the same boundary the API response does and replaces nothing else,
 * so what is on screen is the real component fed harder data.
 *
 * Reached with `?data=worst` and gated on `NODE_ENV`, so it can never be
 * served in production.
 */

type Comparison = DashboardOverviewResponse["warehouseComparison"];

const ROWS: Array<[name: string, code: string, units: number, value: number | null, cover: number | null, critical: number, atRisk: number]> = [
  ["Amazon Warehouse Gujarat", "AMZ-GJ-1", 178, 84_935.38, 91.3, 0, 0],
  ["Bangalore_MSK", "BLR-MSK", 3_019, 1_245_472.2, 91.0, 0, 0],
  ["Bhiwandi_MSK_B2B", "BHI-MSK-B2B", 0, 903, null, 0, 0],
  ["Maersk - Bhiwandi", "MAE-BHI", 50, 26_557.0, 70.4, 0, 0],
  ["Amazon Warehouse Karnataka", "AMZ-KA-1", 2, 1_022.0, 70.4, 0, 0],
  ["Amazon Warehouse Maharashtra", "AMZ-MH-1", 2, 982.0, 70.4, 0, 0],
  ["Amazon Warehouse Maharashtra", "AMZ-MH-2", 161, 78_179.11, 86.8, 0, 0],
  ["Amazon Warehouse Maharashtra", "AMZ-MH-3", 34, 18_973.98, 116.0, 0, 0],
  ["Amazon Warehouse Kolkata (CCX1)", "CCX1", 21, 10_606.01, 110.3, 0, 0],
  ["Amazon Seller Services Private Limited", "AMZ-SELLER", 58, 29_503.97, 98.0, 0, 0],
  ["Holisol - Chennai", "HOL-MAA", 14, 5_900.03, 96.8, 0, 0],
  ["Chennai_PRM", "MAA-PRM", 368, 166_334.66, 86.0, 0, 0],
  ["Amazon Warehouse Tamilnadu (CJB1)", "CJB1", 493, 235_100.16, 77.4, 0, 0],
  ["Amazon Warehouse Haryana", "AMZ-HR-1", 1, 511.0, 70.4, 0, 0],
  ["Amazon Warehouse Haryana", "AMZ-HR-2", 20, 9_743.02, 87.1, 0, 0],
  ["Amazon Warehouse Haryana", "AMZ-HR-3", 275, 126_610.19, 84.2, 0, 0],
  ["Amazon Warehouse Maharashtra Charkope", "AMZ-MH-CHK", 2, 943.0, 76.9, 0, 0],
  ["Holisol - Ahmedabad", "HOL-AMD", 30, 19_288.97, 77.0, 0, 0],
  ["Maersk - Gurgaon", "MAE-GGN", 33, 46_656.89, 5.9, 1, 1],
  ["GURGAON_MSK", "GGN-MSK", 1_325, 506_660.48, 73.0, 1, 1],
  ["GURGAON_MSK_B2B", "GGN-MSK-B2B", 16, 8_486.99, 1.0, 1, 1],
  ["Amazon Warehouse Hyderabad (HYD3)", "HYD3", 18, 8_484.97, 105.0, 0, 0],
  ["Amazon Warehouse Hyderabad", "AMZ-HYD-2", 222, 97_066.45, 92.3, 0, 0],
  ["Hyderabad_PRM", "HYD-PRM", 422, 203_139.09, 56.7, 1, 1],
  ["Amazon Warehouse Indore", "AMZ-IDR", 1, 471.0, 76.9, 0, 0],
  ["Kheda_PRM", "KHE-PRM", 658, 315_192.04, 44.7, 2, 2],
  ["Holisol - Kolkata", "HOL-CCU", 19, 8_390.97, 89.0, 0, 0],
  ["Amazon Warehouse Punjab", "AMZ-PB-1", 7, 3_112.5, 101.2, 0, 0],
];

const WAREHOUSES: Comparison = ROWS.map(
  ([warehouseName, warehouseCode, availableUnits, inventoryValue, stockCoverDays, criticalSkuCount, atRiskSkuCount]) => ({
    warehouseId: `worst-${warehouseCode}`,
    warehouseCode,
    warehouseName,
    onHandUnits: availableUnits,
    availableUnits,
    inventoryValue,
    criticalSkuCount,
    atRiskSkuCount,
    excessValue: null,
    stockCoverDays,
  }),
);

/** True when the page should swap in the fixture. Never true in production. */
export function wantsWorstCase(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("data") === "worst";
}

/** Replaces only the warehouse panel's input; every other figure is real. */
export function applyWorstCase(
  res: DashboardOverviewResponse,
): DashboardOverviewResponse {
  return { ...res, warehouseComparison: WAREHOUSES };
}
