import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  type OnModuleDestroy,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Redis } from "ioredis";

export const RATE_LIMIT_META_KEY = "aii_rate_limit";

export interface RateLimitConfig {
  limit: number;
  windowSeconds: number;
  keyPrefix: string;
}

export const RateLimit = (config: RateLimitConfig) =>
  SetMetadata(RATE_LIMIT_META_KEY, config);

/**
 * Sliding/fixed-window rate limiter supporting multi-instance Redis INCR/EXPIRE
 * with bounded in-memory Map fallback for standalone dev and automated test runs.
 */
@Injectable()
export class RateLimitGuard implements CanActivate, OnModuleDestroy {
  private readonly memoryBuckets = new Map<
    string,
    { count: number; resetAtMs: number }
  >();
  private redisClient: Redis | null = null;
  private redisInitialized = false;

  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  private getRedis(): Redis | null {
    if (this.redisInitialized) return this.redisClient;
    this.redisInitialized = true;

    const url = process.env.REDIS_URL?.trim();
    const host = process.env.REDIS_HOST?.trim();
    if (!url && !host) return null;

    try {
      this.redisClient = url
        ? new Redis(url, {
            maxRetriesPerRequest: 1,
            enableOfflineQueue: false,
            lazyConnect: true,
          })
        : new Redis({
            host: host || "localhost",
            port: Number(process.env.REDIS_PORT ?? 6379),
            maxRetriesPerRequest: 1,
            enableOfflineQueue: false,
            lazyConnect: true,
          });
      this.redisClient.on("error", () => undefined);
    } catch {
      this.redisClient = null;
    }
    return this.redisClient;
  }

  private consumeMemory(key: string, limit: number, windowMs: number) {
    const now = Date.now();
    if (this.memoryBuckets.size > 10_000) {
      for (const [k, v] of this.memoryBuckets.entries()) {
        if (v.resetAtMs <= now) this.memoryBuckets.delete(k);
      }
      if (this.memoryBuckets.size > 10_000) {
        this.memoryBuckets.clear();
      }
    }

    const existing = this.memoryBuckets.get(key);
    if (!existing || existing.resetAtMs <= now) {
      const next = { count: 1, resetAtMs: now + windowMs };
      this.memoryBuckets.set(key, next);
      return {
        allowed: 1 <= limit,
        remaining: Math.max(0, limit - 1),
        retryAfterSec: Math.ceil(windowMs / 1000),
      };
    }

    existing.count += 1;
    return {
      allowed: existing.count <= limit,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000)),
    };
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const config = this.reflector.getAllAndOverride<RateLimitConfig | undefined>(
      RATE_LIMIT_META_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!config) return true;

    const req = context.switchToHttp().getRequest<{
      ip?: string;
      headers?: Record<string, string | string[] | undefined>;
      authContext?: { organizationId?: string; userId?: string };
    }>();
    const res = context.switchToHttp().getResponse<{
      setHeader(name: string, val: string): void;
    }>();

    const ip = req.ip ?? "unknown";
    const tenantPart = req.authContext?.organizationId
      ? `org:${req.authContext.organizationId}`
      : `ip:${ip}`;
    const bucketKey = `rl:${config.keyPrefix}:${tenantPart}:${ip}`;
    const windowMs = config.windowSeconds * 1000;

    let countResult: {
      allowed: boolean;
      remaining: number;
      retryAfterSec: number;
    };

    const redis = this.getRedis();
    if (redis && redis.status === "ready") {
      try {
        const count = await redis.incr(bucketKey);
        if (count === 1) {
          await redis.pexpire(bucketKey, windowMs);
        }
        const ttlMs = await redis.pttl(bucketKey);
        countResult = {
          allowed: count <= config.limit,
          remaining: Math.max(0, config.limit - count),
          retryAfterSec:
            ttlMs > 0
              ? Math.ceil(ttlMs / 1000)
              : config.windowSeconds,
        };
      } catch {
        countResult = this.consumeMemory(bucketKey, config.limit, windowMs);
      }
    } else {
      countResult = this.consumeMemory(bucketKey, config.limit, windowMs);
    }

    res.setHeader("X-RateLimit-Limit", String(config.limit));
    res.setHeader("X-RateLimit-Remaining", String(countResult.remaining));

    if (!countResult.allowed) {
      res.setHeader("Retry-After", String(countResult.retryAfterSec));
      throw new HttpException(
        `Too many requests on ${config.keyPrefix}. Retry after ${String(countResult.retryAfterSec)}s.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  async onModuleDestroy() {
    if (this.redisClient) {
      await this.redisClient.quit().catch(() => undefined);
      this.redisClient = null;
    }
  }
}
