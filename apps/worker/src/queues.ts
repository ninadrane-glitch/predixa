import type { ConnectionOptions } from "bullmq";

/**
 * Builds BullMQ-compatible Redis connection options from environment variables.
 * BullMQ requires maxRetriesPerRequest to be null on worker connections.
 */
export function buildRedisConnectionOptions(
  env: NodeJS.ProcessEnv = process.env,
): ConnectionOptions {
  if (env.REDIS_URL) {
    const parsed = new URL(env.REDIS_URL);
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 6379,
      password: parsed.password || undefined,
      username: parsed.username || undefined,
      maxRetriesPerRequest: null,
    };
  }

  return {
    host: env.REDIS_HOST ?? "localhost",
    port: Number(env.REDIS_PORT ?? 6379),
    maxRetriesPerRequest: null,
  };
}
