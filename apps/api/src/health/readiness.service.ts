import { Inject, Injectable } from "@nestjs/common";
import type { DependencyCheckStatus, ReadinessResponse } from "@aii/shared";
import { Redis } from "ioredis";
import { PrismaService } from "../prisma/prisma.service.js";

export type RedisPingFn = () => Promise<string>;

@Injectable()
export class ReadinessService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async checkReadiness(
    env: NodeJS.ProcessEnv = process.env,
    customRedisPing?: RedisPingFn,
  ): Promise<ReadinessResponse> {
    const [database, redis] = await Promise.all([
      this.checkDatabase(env),
      this.checkRedis(env, customRedisPing),
    ]);

    const isReady =
      database.status === "ok" &&
      (redis.status === "ok" || redis.status === "skipped");

    return {
      status: isReady ? "ready" : "not_ready",
      service: "api",
      timestamp: new Date().toISOString(),
      checks: {
        database,
        redis,
      },
    };
  }

  private async checkDatabase(
    env: NodeJS.ProcessEnv,
  ): Promise<DependencyCheckStatus> {
    if (!env.DATABASE_URL) {
      return {
        status: "error",
        message: "DATABASE_URL is not configured.",
      };
    }

    try {
      await this.prismaService.ping();
      return { status: "ok" };
    } catch (error) {
      return {
        status: "error",
        message: error instanceof Error ? error.message : "Database ping failed.",
      };
    }
  }

  private async checkRedis(
    env: NodeJS.ProcessEnv,
    customRedisPing?: RedisPingFn,
  ): Promise<DependencyCheckStatus> {
    const hasRedisConfig = Boolean(env.REDIS_URL || env.REDIS_HOST);
    if (!hasRedisConfig) {
      return {
        status: "skipped",
        message: "Redis is not configured.",
      };
    }

    if (customRedisPing) {
      try {
        const pong = await customRedisPing();
        return pong === "PONG"
          ? { status: "ok" }
          : { status: "error", message: `Unexpected Redis response: ${pong}` };
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : "Redis ping failed.",
        };
      }
    }

    const client = env.REDIS_URL
      ? new Redis(env.REDIS_URL, {
          lazyConnect: true,
          connectTimeout: 2000,
          maxRetriesPerRequest: 1,
        })
      : new Redis({
          host: env.REDIS_HOST,
          port: Number(env.REDIS_PORT ?? 6379),
          lazyConnect: true,
          connectTimeout: 2000,
          maxRetriesPerRequest: 1,
        });

    try {
      await client.connect();
      const pong = await client.ping();
      return pong === "PONG"
        ? { status: "ok" }
        : { status: "error", message: `Unexpected Redis response: ${pong}` };
    } catch (error) {
      return {
        status: "error",
        message: error instanceof Error ? error.message : "Redis ping failed.",
      };
    } finally {
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    }
  }
}
