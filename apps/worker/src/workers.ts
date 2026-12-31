import { createPrismaClient, type PrismaClient } from "@aii/database";
import { runOrganizationCalculations } from "@aii/database/calculations";
import {
  executeImportJob,
  refreshDerivedDataAfterImport,
} from "@aii/database/imports";
import { QUEUE_NAMES } from "@aii/shared";
import { Queue, Worker } from "bullmq";
import { buildRedisConnectionOptions } from "./queues.js";

export interface ImportWorkerPayload {
  organizationId: string;
  importJobId: string;
}

export interface CalculationWorkerPayload {
  organizationId: string;
  triggeredByUserId?: string;
  asOfDateIso?: string;
  skuId?: string;
  warehouseId?: string;
}

/**
 * Recovers orphaned ImportJob & CalculationRun rows left in PROCESSING/RUNNING after an unexpected worker restart.
 */
export async function recoverStaleProcessingJobs(
  prisma: PrismaClient,
  staleMinutes = 10,
): Promise<{ recoveredImports: number; recoveredCalcs: number }> {
  const cutoff = new Date(Date.now() - staleMinutes * 60_000);
  const staleImports = await prisma.importJob.findMany({
    where: {
      status: "PROCESSING",
      startedAt: { lt: cutoff },
    },
    select: { id: true, organizationId: true },
    take: 100,
  });

  if (staleImports.length > 0) {
    await prisma.importJob.updateMany({
      where: {
        id: { in: staleImports.map((j) => j.id) },
        status: "PROCESSING",
      },
      data: {
        status: "QUEUED",
        errorMessage:
          "Recovered after worker restart; queued safely for idempotent re-execution.",
      },
    });

    const q = new Queue<ImportWorkerPayload>(QUEUE_NAMES.IMPORT_PROCESS, {
      connection: buildRedisConnectionOptions(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 200,
        removeOnFail: 200,
      },
    });
    try {
      for (const item of staleImports) {
        await q.add(
          "process-import",
          { organizationId: item.organizationId, importJobId: item.id },
          { jobId: `imp-rec-${item.id}-${String(Date.now())}` },
        );
      }
    } finally {
      await q.close().catch(() => undefined);
    }
  }

  const calcRes = await prisma.calculationRun.updateMany({
    where: {
      status: { in: ["RUNNING", "QUEUED"] },
      startedAt: { lt: cutoff },
    },
    data: {
      status: "FAILED",
      errorMessage:
        "Marked FAILED during worker recovery after exceeding stale execution threshold.",
      completedAt: new Date(),
    },
  });

  return {
    recoveredImports: staleImports.length,
    recoveredCalcs: calcRes.count,
  };
}

/**
 * Creates BullMQ worker consumers for background import processing and inventory calculations,
 * with bounded retry handling and dead-letter queue routing upon permanent failure.
 */
export function createWorkers(existingPrisma?: PrismaClient): Worker[] {
  const connection = buildRedisConnectionOptions();
  const prisma = existingPrisma ?? createPrismaClient();
  const ownsPrisma = !existingPrisma;
  const deadLetterQueue = new Queue(QUEUE_NAMES.DEAD_LETTER, {
    connection,
    defaultJobOptions: {
      removeOnComplete: false,
      removeOnFail: 1000,
    },
  });

  const importWorker = new Worker<ImportWorkerPayload>(
    QUEUE_NAMES.IMPORT_PROCESS,
    async (job) => {
      const organizationId = job.data?.organizationId;
      const importJobId = job.data?.importJobId;
      if (typeof organizationId !== "string" || typeof importJobId !== "string") {
        throw new Error(
          `Invalid import queue payload on job ${String(job.id)}: missing organizationId or importJobId.`,
        );
      }

      const result = await executeImportJob({
        prisma,
        organizationId,
        importJobId,
      });

      // Run the agents over the new rows so the upload shows up on every page.
      // Non-fatal: the rows are already committed, so a refresh failure must not fail
      // the import and send it to the dead-letter queue for a retry that would duplicate work.
      const refresh = await refreshDerivedDataAfterImport({
        prisma,
        organizationId,
        importJobId,
        log: (message) => {
          console.error(`[worker] ${message}`);
        },
      }).catch((error: unknown) => ({
        triggered: false,
        skippedReason: null,
        workflowRunId: null,
        errors: [error instanceof Error ? error.message : String(error)],
      }));

      return {
        importJobId: result.id,
        status: result.status,
        validRows: result.validRows,
        errorRows: result.errorRows,
        refreshTriggered: refresh.triggered,
        workflowRunId: refresh.workflowRunId,
        refreshErrors: refresh.errors,
      };
    },
    {
      connection,
      concurrency: 2,
    },
  );

  const calculationWorker = new Worker<CalculationWorkerPayload>(
    QUEUE_NAMES.CALCULATION_RUN,
    async (job) => {
      const organizationId = job.data?.organizationId;
      if (typeof organizationId !== "string") {
        throw new Error(
          `Invalid calculation queue payload on job ${String(job.id)}: missing organizationId.`,
        );
      }

      const run = await runOrganizationCalculations({
        prisma,
        organizationId,
        triggeredByUserId: job.data?.triggeredByUserId ?? null,
        triggerType: "BACKGROUND_QUEUE",
        asOfDate: job.data?.asOfDateIso
          ? new Date(job.data.asOfDateIso)
          : new Date(),
        skuId: job.data?.skuId,
        warehouseId: job.data?.warehouseId,
      });

      return {
        calculationRunId: run.id,
        status: run.status,
        totalPositionsEvaluated: run.totalPositionsEvaluated,
      };
    },
    {
      connection,
      concurrency: 1,
    },
  );

  const routeToDeadLetter = async (
    sourceQueue: string,
    job: { id?: string; name: string; data: unknown; attemptsMade: number; opts: { attempts?: number } } | undefined,
    err: Error,
  ) => {
    if (!job) return;
    const maxAttempts = job.opts?.attempts ?? 1;
    if (job.attemptsMade < maxAttempts) return;

    await deadLetterQueue
      .add("dead-letter-event", {
        sourceQueue,
        originalJobId: job.id ?? null,
        jobName: job.name,
        attemptsMade: job.attemptsMade,
        failedAt: new Date().toISOString(),
        errorMessage: err.message,
      })
      .catch(() => undefined);

    const orgId =
      typeof (job.data as Record<string, unknown>)?.organizationId === "string"
        ? ((job.data as Record<string, unknown>).organizationId as string)
        : null;
    if (orgId) {
      await prisma.auditLog
        .create({
          data: {
            organizationId: orgId,
            action: "BACKGROUND_JOB_DEAD_LETTERED",
            entityType: "BullMQJob",
            entityId: job.id ? String(job.id) : null,
            metadataJson: {
              sourceQueue,
              attemptsMade: job.attemptsMade,
              error: err.message,
            },
          },
        })
        .catch(() => undefined);
    }
  };

  importWorker.on("failed", (job, err) => {
    void routeToDeadLetter(QUEUE_NAMES.IMPORT_PROCESS, job, err);
  });
  calculationWorker.on("failed", (job, err) => {
    void routeToDeadLetter(QUEUE_NAMES.CALCULATION_RUN, job, err);
  });

  if (ownsPrisma) {
    let closedCount = 0;
    const handleClosed = () => {
      closedCount++;
      if (closedCount >= 2) {
        void deadLetterQueue.close().catch(() => undefined);
        void prisma.$disconnect();
      }
    };
    importWorker.on("closed", handleClosed);
    calculationWorker.on("closed", handleClosed);
  }

  return [importWorker, calculationWorker];
}
