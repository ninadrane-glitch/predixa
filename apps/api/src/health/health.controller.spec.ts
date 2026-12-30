import { ServiceUnavailableException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { describe, expect, it, vi } from "vitest";
import { PrismaService } from "../prisma/prisma.service.js";
import { HealthController } from "./health.controller.js";
import { ReadinessService } from "./readiness.service.js";

describe("HealthController & ReadinessService", () => {
  it("returns ok liveness payload from /health", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        ReadinessService,
        {
          provide: PrismaService,
          useValue: { ping: vi.fn() },
        },
      ],
    }).compile();

    const controller = moduleRef.get(HealthController);
    const result = controller.getHealth();

    expect(result.status).toBe("ok");
    expect(result.service).toBe("api");
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });

  it("reports ready when database and configured Redis both respond", async () => {
    const prismaMock = { ping: vi.fn().mockResolvedValue(undefined) };
    const service = new ReadinessService(prismaMock as unknown as PrismaService);

    const result = await service.checkReadiness(
      {
        DATABASE_URL: "postgresql://localhost:5432/test",
        REDIS_HOST: "localhost",
      },
      async () => "PONG",
    );

    expect(result.status).toBe("ready");
    expect(result.checks.database.status).toBe("ok");
    expect(result.checks.redis.status).toBe("ok");
  });

  it("skips Redis check when Redis is unconfigured and passes when DB is healthy", async () => {
    const prismaMock = { ping: vi.fn().mockResolvedValue(undefined) };
    const service = new ReadinessService(prismaMock as unknown as PrismaService);

    const result = await service.checkReadiness({
      DATABASE_URL: "postgresql://localhost:5432/test",
    });

    expect(result.status).toBe("ready");
    expect(result.checks.database.status).toBe("ok");
    expect(result.checks.redis.status).toBe("skipped");
  });

  it("throws ServiceUnavailableException from /ready when database check fails", async () => {
    const prismaMock = {
      ping: vi.fn().mockRejectedValue(new Error("Connection refused")),
    };

    const readinessService = new ReadinessService(
      prismaMock as unknown as PrismaService,
    );
    const originalDbUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://localhost:5432/test";

    try {
      const controller = new HealthController(readinessService);
      await expect(controller.getReady()).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    } finally {
      if (originalDbUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalDbUrl;
      }
    }
  });
});
