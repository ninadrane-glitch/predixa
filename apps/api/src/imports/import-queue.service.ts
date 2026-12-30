import { Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { QUEUE_NAMES } from "@aii/shared";
import { type ConnectionOptions, Queue } from "bullmq";

export interface ImportJobQueuePayload {
  organizationId: string;
  importJobId: string;
}

export const IMPORT_ASYNC_ROW_THRESHOLD = 250;

function hasRedisConfigured(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.REDIS_URL?.trim() || env.REDIS_HOST?.trim());
}

function buildRedisConnection(env: NodeJS.ProcessEnv): ConnectionOptions {
  if (env.REDIS_URL?.trim()) {
    const parsed = new URL(env.REDIS_URL.trim());
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 6379,
      password: parsed.password || undefined,
      username: parsed.username || undefined,
      maxRetriesPerRequest: null,
    };
  }

  return {
    host: env.REDIS_HOST?.trim() || "localhost",
    port: Number(env.REDIS_PORT ?? 6379),
    maxRetriesPerRequest: null,
  };
}

@Injectable()
export class ImportQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(ImportQueueService.name);
  private queue: Queue<ImportJobQueuePayload> | null = null;

  private getOrCreateQueue(): Queue<ImportJobQueuePayload> | null {
    if (!hasRedisConfigured(process.env)) {
      return null;
    }

    if (!this.queue) {
      this.queue = new Queue<ImportJobQueuePayload>(QUEUE_NAMES.IMPORT_PROCESS, {
        connection: buildRedisConnection(process.env),
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: "exponential", delay: 2000 },
          removeOnComplete: 200,
          removeOnFail: 200,
        },
      });
    }

    return this.queue;
  }

  /**
   * Enqueues an import job on BullMQ when Redis and an active worker are present
   * (or when async execution is required for large batches). Returns true if enqueued.
   */
  async enqueueIfAvailable(
    payload: ImportJobQueuePayload,
    options: { rowCount: number; forceAsync?: boolean; processSync?: boolean },
  ): Promise<boolean> {
    if (options.processSync && process.env.NODE_ENV !== "production") {
      return false;
    }

    const queue = this.getOrCreateQueue();
    if (!queue) {
      return false;
    }

    try {
      const activeWorkers = await queue.getWorkers();
      const hasWorkers = activeWorkers.length > 0;
      const shouldQueue =
        Boolean(options.forceAsync) ||
        hasWorkers ||
        options.rowCount > IMPORT_ASYNC_ROW_THRESHOLD;

      if (!shouldQueue) {
        return false;
      }

      if (!hasWorkers && process.env.NODE_ENV !== "production") {
        this.logger.warn(
          `No active BullMQ workers for import ${payload.importJobId} (${options.rowCount} rows); running synchronous fallback in dev mode.`,
        );
        return false;
      }

      const deterministicJobId = `imp-${payload.importJobId}`;
      const existingJob = await queue.getJob(deterministicJobId);
      if (existingJob) {
        const state = await existingJob.getState();
        if (state === "completed" || state === "failed") {
          await existingJob.remove().catch(() => undefined);
        } else {
          // Already waiting/active in queue -> avoid duplicate queue item
          return true;
        }
      }

      await queue.add("process-import", payload, {
        jobId: deterministicJobId,
      });
      return true;
    } catch (error) {
      if (process.env.NODE_ENV === "production" || options.forceAsync) {
        throw error;
      }
      this.logger.warn(
        `Redis/BullMQ unavailable for import ${payload.importJobId}; running synchronous fallback (${error instanceof Error ? error.message : String(error)}).`,
      );
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.queue) {
      await this.queue.close();
      this.queue = null;
    }
  }
}
