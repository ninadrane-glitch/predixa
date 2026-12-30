import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import { RateLimitGuard } from "./rate-limit.guard.js";
import { redactSensitiveValue } from "./structured-logger.js";

describe("Stage 18 Security Guard & Redaction", () => {
  it("enforces rate limit threshold and sets Retry-After on HTTP 429", async () => {
    const prevUrl = process.env.REDIS_URL;
    const prevHost = process.env.REDIS_HOST;
    delete process.env.REDIS_URL;
    delete process.env.REDIS_HOST;

    const reflector = {
      getAllAndOverride: () => ({
        limit: 2,
        windowSeconds: 60,
        keyPrefix: "test-login",
      }),
    } as unknown as Reflector;

    const guard = new RateLimitGuard(reflector);
    const headers: Record<string, string> = {};
    const ctx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ ip: "198.51.100.22" }),
        getResponse: () => ({
          setHeader: (k: string, v: string) => {
            headers[k] = v;
          },
        }),
      }),
    } as unknown as ExecutionContext;

    expect(await guard.canActivate(ctx)).toBe(true);
    expect(await guard.canActivate(ctx)).toBe(true);
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({
      status: 429,
    });
    expect(headers["Retry-After"]).toBeTruthy();

    await guard.onModuleDestroy();
    if (prevUrl !== undefined) process.env.REDIS_URL = prevUrl;
    if (prevHost !== undefined) process.env.REDIS_HOST = prevHost;
  });

  it("redacts sensitive credentials and tokens in structured log payloads", () => {
    const clean = redactSensitiveValue({
      userEmail: "ops@brand.in",
      password: "SuperSecretPassword!",
      refreshToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig",
      nested: {
        apiKey: "sk-live-secret-123",
        safeCount: 42,
      },
    }) as Record<string, unknown>;

    expect(clean.userEmail).toBe("ops@brand.in");
    expect(clean.password).toBe("[REDACTED]");
    expect(clean.refreshToken).toBe("[REDACTED]");
    expect((clean.nested as Record<string, unknown>).apiKey).toBe("[REDACTED]");
    expect((clean.nested as Record<string, unknown>).safeCount).toBe(42);
  });
});
