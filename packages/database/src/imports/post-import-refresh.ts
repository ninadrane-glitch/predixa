import type { PrismaClient } from "../generated/prisma/client.js";
import {
  drainWorkflows,
  enqueueWorkflow,
  type OrchestratorOptions,
} from "../agents/orchestrator.js";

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
  /** The agent run this upload started, or the earlier one if it was already seen. */
  workflowRunId: string | null;
  /** Agents that failed. The import itself is never failed because of this. */
  errors: string[];
}

export function datasetAffectsPositions(datasetType: string): boolean {
  return POSITION_AFFECTING_DATASETS.has(datasetType);
}

/**
 * Runs every agent over the new data, so one upload updates stock, forecasts,
 * stockout risk, transfers, excess, purchasing, alerts and recommendations.
 *
 * Deliberately non-fatal: the uploaded rows are already durably persisted, so a failing
 * agent is reported in the AI Operations Centre rather than discarding a good import.
 */
export async function refreshDerivedDataAfterImport(
  params: {
    prisma: PrismaClient;
    organizationId: string;
    importJobId: string;
    triggeredByUserId?: string | null;
  } & OrchestratorOptions,
): Promise<PostImportRefreshResult> {
  const { prisma, organizationId, importJobId, triggeredByUserId = null } = params;
  const skipped = (skippedReason: string): PostImportRefreshResult => ({
    triggered: false,
    skippedReason,
    workflowRunId: null,
    errors: [],
  });

  const job = await prisma.importJob.findFirst({
    where: { organizationId, id: importJobId },
    select: {
      datasetType: true,
      status: true,
      validRows: true,
      fileName: true,
      completedAt: true,
    },
  });

  if (!job) return skipped("Import job not found for this organization.");
  if (!REFRESHABLE_STATUSES.has(job.status)) {
    return skipped(`Import status ${job.status} produced no committed rows.`);
  }
  if (!datasetAffectsPositions(job.datasetType)) {
    return skipped(
      `Dataset ${job.datasetType} does not change stock positions or demand.`,
    );
  }
  if (job.validRows <= 0) return skipped("Import committed zero valid rows.");

  const run = await enqueueWorkflow({
    prisma,
    organizationId,
    trigger: "IMPORT_COMPLETED",
    // The finish time is part of the key: a retried import commits new rows and
    // must run again, while a repeated message for the same finish must not.
    idempotencyKey: `import:${importJobId}:${job.completedAt?.toISOString() ?? "unfinished"}`,
    triggeredByUserId,
    sourceLabel: job.fileName,
  });
  await drainWorkflows({ ...params, prisma, organizationId });

  const failed = await prisma.agentRun.findMany({
    where: { organizationId, workflowRunId: run.id, status: "FAILED" },
    select: { agentKey: true, errorMessage: true },
  });
  return {
    triggered: run.created,
    skippedReason: run.created ? null : "This import was already processed.",
    workflowRunId: run.id,
    errors: failed.map((f) => `${f.agentKey}: ${f.errorMessage ?? "failed"}`),
  };
}
