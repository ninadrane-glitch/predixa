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
 * The values below are invented, in the shape a large account has. It enters
 * through the same boundary the API response does and replaces nothing else,
 * so what is on screen is the real component fed harder data.
 *
 * Reached with `?data=worst` and gated on `NODE_ENV`, so it can never be
 * served in production.
 */

type Comparison = DashboardOverviewResponse["warehouseComparison"];

const ROWS: Array<[name: string, code: string, units: number, value: number | null, cover: number | null, critical: number, atRisk: number]> = [
  ["Amazon Warehouse Gujarat", "AMZ-GJ-1", 171, 92_138.15, 91.3, 0, 0],
  ["Bangalore_NWL", "BLR-NWL", 2_204, 1_027_390.28, 91.0, 0, 0],
  ["Bhiwandi_NWL_B2B", "BHI-NWL-B2B", 0, 1_122.7, null, 0, 0],
  ["Northway - Bhiwandi", "NWY-BHI", 44, 26_108.47, 70.4, 0, 0],
  ["Amazon Warehouse Karnataka", "AMZ-KA-1", 2, 1_432.32, 70.4, 0, 0],
  ["Amazon Warehouse Maharashtra", "AMZ-MH-1", 2, 1_121.06, 70.4, 0, 0],
  ["Amazon Warehouse Maharashtra", "AMZ-MH-2", 126, 68_907.38, 86.8, 0, 0],
  ["Amazon Warehouse Maharashtra", "AMZ-MH-3", 39, 24_657.01, 116.0, 0, 0],
  ["Amazon Warehouse Kolkata (CCX1)", "CCX1", 19, 11_026.34, 110.3, 0, 0],
  ["Amazon Seller Services Private Limited", "AMZ-SELLER", 75, 43_008.28, 98.0, 0, 0],
  ["CargoPoint - Chennai", "CGP-MAA", 15, 7_067.41, 96.8, 0, 0],
  ["Chennai_CRG", "MAA-CRG", 305, 156_005.64, 86.0, 0, 0],
  ["Amazon Warehouse Tamilnadu (CJB1)", "CJB1", 592, 318_796.19, 77.4, 0, 0],
  ["Amazon Warehouse Haryana", "AMZ-HR-1", 1, 560.49, 70.4, 0, 0],
  ["Amazon Warehouse Haryana", "AMZ-HR-2", 15, 8_147.5, 87.1, 0, 0],
  ["Amazon Warehouse Haryana", "AMZ-HR-3", 305, 158_807.56, 84.2, 0, 0],
  ["Amazon Warehouse Maharashtra Charkope", "AMZ-MH-CHK", 2, 938.13, 76.9, 0, 0],
  ["CargoPoint - Ahmedabad", "CGP-AMD", 38, 27_246.09, 77.0, 0, 0],
  ["Northway - Gurgaon", "NWY-GGN", 34, 53_777.16, 5.9, 1, 1],
  ["GURGAON_NWL", "GGN-NWL", 1_047, 452_296.25, 73.0, 1, 1],
  ["GURGAON_NWL_B2B", "GGN-NWL-B2B", 19, 11_125.2, 1.0, 1, 1],
  ["Amazon Warehouse Hyderabad (HYD3)", "HYD3", 17, 8_917.31, 105.0, 0, 0],
  ["Amazon Warehouse Hyderabad", "AMZ-HYD-2", 289, 142_591.09, 92.3, 0, 0],
  ["Hyderabad_CRG", "HYD-CRG", 452, 245_615.95, 56.7, 1, 1],
  ["Amazon Warehouse Indore", "AMZ-IDR", 1, 447.56, 76.9, 0, 0],
  ["Kheda_CRG", "KHE-CRG", 796, 430_962.58, 44.7, 2, 2],
  ["CargoPoint - Kolkata", "CGP-CCU", 19, 9_292.67, 89.0, 0, 0],
  ["Amazon Warehouse Punjab", "AMZ-PB-1", 5, 2_638.36, 101.2, 0, 0],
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
