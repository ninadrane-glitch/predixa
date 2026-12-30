import type { PrismaClient } from "../generated/prisma/client.js";
import { runOrganizationCalculations } from "../calculations/calculation-engine.js";
import { reconcileOrganizationInventory } from "../reconciliation/reconciler.js";
import { runDemandAndStockoutIntelligence } from "../forecasting/forecasting-engine.js";

/**
 * Dataset types whose import changes stock positions or demand history, and therefore
 * invalidates the organization's reconciled positions and calculation results.
 *
 * Master-data only datasets (SKUS, WAREHOUSES, SUPPLIERS) are excluded: they change naming
 * and mapping, not quantities, so they do not require a recalculation on their own.
 */
const POSITION_AFFECTING_DATASETS = new Set([
  "INVENTORY_SNAPSHOT",
  "SALES_HISTORY",
  "PURCHASE_ORDERS",
  "GOODS_RECEIPTS",
  "STOCK_TRANSFERS",
  "PRODUCT_COSTS",
]);

/** Import statuses that produced usable rows. A fully failed import must not trigger a refresh. */
const REFRESHABLE_STATUSES = new Set(["COMPLETED", "COMPLETED_WITH_ERRORS"]);

export interface PostImportRefreshResult {
  triggered: boolean;
  skippedReason: string | null;
  reconciliationRunId: string | null;
  calculationRunId: string | null;
  /** True once forecasts and stockout-risk snapshots were rebuilt from the new data. */
  forecastsRefreshed: boolean;
  /** Populated when a stage threw. The import itself is never failed because of this. */
  errors: string[];
}

export function datasetAffectsPositions(datasetType: string): boolean {
  return POSITION_AFFECTING_DATASETS.has(datasetType);
}

/**
 * Re-derives reconciled positions and inventory calculations after an import lands.
 *
 * Without this, a successful upload is written to the database but every downstream page
 * (dashboard, forecasting, stockout risk, purchase planning) keeps reading the previous
 * calculation run and appears not to have received the upload at all.
 *
 * Deliberately non-fatal: the uploaded rows are already durably persisted, so a failure to
 * re-derive must surface as a warning rather than discard a good import.
 */
export async function refreshDerivedDataAfterImport(params: {
  prisma: PrismaClient;
  organizationId: string;
  importJobId: string;
  triggeredByUserId?: string | null;
}): Promise<PostImportRefreshResult> {
  const { prisma, organizationId, importJobId, triggeredByUserId = null } = params;

  const result: PostImportRefreshResult = {
    triggered: false,
    skippedReason: null,
    reconciliationRunId: null,
    calculationRunId: null,
    forecastsRefreshed: false,
    errors: [],
  };

  const job = await prisma.importJob.findFirst({
    where: { organizationId, id: importJobId },
    select: { datasetType: true, status: true, validRows: true },
  });

  if (!job) {
    result.skippedReason = "Import job not found for this organization.";
    return result;
  }
  if (!REFRESHABLE_STATUSES.has(job.status)) {
    result.skippedReason = `Import status ${job.status} produced no committed rows.`;
    return result;
  }
  if (!datasetAffectsPositions(job.datasetType)) {
    result.skippedReason = `Dataset ${job.datasetType} does not change stock positions or demand.`;
    return result;
  }
  if (job.validRows <= 0) {
    result.skippedReason = "Import committed zero valid rows.";
    return result;
  }

  result.triggered = true;

  try {
    const reconciliation = await reconcileOrganizationInventory({
      prisma,
      organizationId,
      triggeredByUserId: triggeredByUserId ?? undefined,
      triggerType: "POST_IMPORT",
    });
    result.reconciliationRunId = reconciliation.id ?? null;
  } catch (error) {
    result.errors.push(
      `Reconciliation failed after import: ${error instanceof Error ? error.message : String(error)}`,
    );
    // Calculations read reconciled positions, so there is nothing useful to compute.
    return result;
  }

  try {
    const calculation = await runOrganizationCalculations({
      prisma,
      organizationId,
      triggeredByUserId,
      triggerType: "POST_IMPORT",
    });
    result.calculationRunId = calculation.id ?? null;
  } catch (error) {
    result.errors.push(
      `Calculation run failed after import: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  // Forecasts and stockout-risk snapshots carry their own copy of stock and
  // demand. Without this stage a new upload reached the stock pages but the
  // forecasting page and the dashboard's risk figures kept showing the
  // previous file until someone pressed "Generate Forecasts".
  try {
    await runDemandAndStockoutIntelligence({
      prisma,
      organizationId,
      triggeredByUserId,
      // No method passed: the organization's configured default is used.
    });
    result.forecastsRefreshed = true;
  } catch (error) {
    result.errors.push(
      `Forecast refresh failed after import: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  return result;
}
