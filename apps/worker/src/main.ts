import { createPrismaClient } from "@aii/database";
import { recoverStaleWorkflows } from "@aii/database/agents";
import { config as loadEnv } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWorkers, recoverStaleProcessingJobs } from "./workers.js";

const __workerDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(__workerDir, "../../../.env") });
loadEnv();

async function bootstrap(): Promise<void> {
  const prisma = createPrismaClient();
  try {
    const recovered = await recoverStaleProcessingJobs(prisma);
    await recoverStaleWorkflows({ prisma });
    if (recovered.recoveredImports > 0 || recovered.recoveredCalcs > 0) {
      console.log(
        `[worker] Recovered stale jobs on startup: ${String(recovered.recoveredImports)} import(s), ${String(recovered.recoveredCalcs)} calc run(s).`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }

  const workers = createWorkers();
  console.log(
    `[worker] Started ${String(workers.length)} BullMQ worker listeners.`,
  );

  const shutdown = async (signal: string) => {
    console.log(`[worker] Received ${signal}, closing workers...`);
    await Promise.all(workers.map((worker) => worker.close()));
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void bootstrap();
