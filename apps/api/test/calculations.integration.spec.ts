import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { seedDevInventoryScenarios } from "@aii/database/seed";
import { AppModule } from "../src/app.module.js";

describe("Central Calculation Engine & Seeded Dev Scenarios (integration)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  const createdUserEmails: string[] = [];
  const createdOrgIds: string[] = [];

  beforeAll(async () => {
    prisma = createPrismaClient();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1", {
      exclude: [
        { path: "health", method: RequestMethod.GET },
        { path: "ready", method: RequestMethod.GET },
      ],
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({
        where: { id: { in: createdOrgIds } },
      });
    }
    if (createdUserEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdUserEmails } },
      });
    }
    await prisma.$disconnect();
    await app.close();
  });

  it("computes deterministic metrics and edge-case traces over seeded dev scenarios and enforces tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `calc-owner-a-${suffix}@example.in`;
    const ownerBEmail = `calc-owner-b-${suffix}@example.in`;
    const viewerAEmail = `calc-viewer-a-${suffix}@example.in`;
    createdUserEmails.push(ownerAEmail, ownerBEmail, viewerAEmail);

    const server = app.getHttpServer();
    const agentA = request.agent(server);
    const agentB = request.agent(server);
    const viewerAgent = request.agent(server);

    const regA = await agentA
      .post("/api/v1/auth/register")
      .send({
        email: ownerAEmail,
        password: "OwnerPassword!2026",
        fullName: "Owner A",
        organizationName: `Calc Brand A ${suffix}`,
      })
      .expect(201);
    const orgAId = regA.body.user.activeOrganization.organizationId as string;
    const csrfA = regA.body.csrfToken as string;
    createdOrgIds.push(orgAId);

    const regB = await agentB
      .post("/api/v1/auth/register")
      .send({
        email: ownerBEmail,
        password: "OwnerPassword!2026",
        fullName: "Owner B",
        organizationName: `Calc Brand B ${suffix}`,
      })
      .expect(201);
    const csrfB = regB.body.csrfToken as string;
    createdOrgIds.push(regB.body.user.activeOrganization.organizationId as string);

    const anchorDate = new Date("2026-12-17T12:00:00.000Z");
    const seeded = await seedDevInventoryScenarios(
      prisma,
      orgAId,
      { NODE_ENV: "test" },
      anchorDate,
    );

    const runRes = await agentA
      .post("/api/v1/calculations/run")
      .set("x-csrf-token", csrfA)
      .send({
        asOfDate: anchorDate.toISOString(),
        processSync: true,
      })
      .expect(201);

    expect(runRes.body.status).toBe("COMPLETED");
    // 8 SKUs: DEV-EXCESS-01 has 2 warehouses + 7 single-warehouse SKUs = 9 positions
    expect(runRes.body.totalPositionsEvaluated).toBe(9);

    const resultsRes = await agentA
      .get("/api/v1/calculations/results?page=1&pageSize=50")
      .expect(200);
    const items = resultsRes.body.items as Array<Record<string, unknown>>;
    const byKey = new Map(
      items.map((r) => [`${String(r.skuCode)}:${String(r.warehouseCode)}`, r]),
    );

    // 1. Multi-warehouse excess & healthy replenishment check
    const excessBlr = byKey.get("DEV-EXCESS-01:BLR-01")!;
    expect(excessBlr.availableQty).toBe(480); // 500 - 20
    expect(excessBlr.forecastDailyDemand).toBe(10);
    expect(excessBlr.safetyStockQty).toBe(70); // 10 * 7
    expect(excessBlr.targetStockQty).toBe(240); // 10 * (10 + 7) + 70
    expect(excessBlr.excessUnits).toBe(240); // 480 - 240
    expect(excessBlr.excessValueAmount).toBe(36000); // 240 * 150

    const mumRow = byKey.get("DEV-EXCESS-01:MUM-01")!;
    expect(mumRow.availableQty).toBe(110); // 120 - 10 (inTransit=15 NOT added!)
    expect(mumRow.inTransitQty).toBe(15);
    expect(mumRow.recommendedOrderQty).toBe(10); // 120 - 110

    // 2. Partial stockout + excluded UNCONFIRMED PO
    const partial = byKey.get("DEV-PARTIAL-02:BLR-01")!;
    expect(partial.availableQty).toBe(25);
    expect(partial.eligibleInboundQty).toBe(50); // 100 - 40 - 10
    expect(partial.unconfirmedPoQty).toBe(500);
    expect(partial.hasPartialStockout).toBe(true);
    expect(partial.stockoutDate).toBe("2026-12-22");
    expect(partial.recommendedOrderQty).toBe(45); // target 120 - avail 25 - inbound 50

    // 3. Verified zero demand -> ZERO_DEMAND, stockCoverDays === null (never Infinity)
    const zero = byKey.get("DEV-ZERO-03:BLR-01")!;
    expect(zero.status).toBe("ZERO_DEMAND");
    expect(zero.forecastDailyDemand).toBe(0);
    expect(zero.stockCoverDays).toBeNull();
    expect(zero.excessUnits).toBe(40);
    expect(zero.excessValueAmount).toBe(4000);

    // 4. Missing/short sales history (<7 days) -> UNAVAILABLE, never fabricates rate
    const shortRow = byKey.get("DEV-SHORT-04:BLR-01")!;
    expect(shortRow.status).toBe("UNAVAILABLE");
    expect(shortRow.forecastDailyDemand).toBeNull();

    // 5. Negative shrinkage correction exceeding stock -> clamped 0 with warning
    const negRow = byKey.get("DEV-NEGCORR-05:BLR-01")!;
    expect(negRow.availableQty).toBe(0);
    expect(negRow.status).toBe("LOW_CONFIDENCE");

    // 6. Stale inventory snapshot (>7 days) -> STALE
    const staleRow = byKey.get("DEV-STALE-06:BLR-01")!;
    expect(staleRow.status).toBe("STALE");

    // 7. Missing supplier lead time -> UNAVAILABLE lead-time demand & target stock
    const noLtRow = byKey.get("DEV-NOLT-07:BLR-01")!;
    expect(noLtRow.status).toBe("UNAVAILABLE");
    expect(noLtRow.leadTimeDemandQty).toBeNull();
    expect(noLtRow.targetStockQty).toBeNull();

    // 8. Missing cost -> excessUnits computed, excessValueAmount === null (never 0 INR)
    const noCostRow = byKey.get("DEV-NOCOST-08:BLR-01")!;
    expect(noCostRow.excessUnits).toBeGreaterThan(0);
    expect(noCostRow.excessValueAmount).toBeNull();

    // Cross-tenant isolation & RBAC checks
    const orgBRes = await agentB.get("/api/v1/calculations/results").expect(200);
    expect(orgBRes.body.items).toHaveLength(0);

    await agentB
      .post("/api/v1/calculations/run")
      .set("x-csrf-token", csrfB)
      .send({ skuId: seeded.skuByCode.get("DEV-EXCESS-01")!, processSync: true })
      .expect(404);

    // Viewer in Org A cannot trigger runs, can read results
    const inv = await agentA
      .post("/api/v1/organizations/invitations")
      .set("x-csrf-token", csrfA)
      .send({ email: viewerAEmail, role: "VIEWER" })
      .expect(201);
    const vReg = await viewerAgent
      .post("/api/v1/auth/register")
      .send({
        email: viewerAEmail,
        password: "ViewerPassword!2026",
        fullName: "Viewer A",
        organizationName: `Viewer Calc Temp ${suffix}`,
      })
      .expect(201);
    createdOrgIds.push(vReg.body.user.activeOrganization.organizationId as string);
    await viewerAgent
      .post("/api/v1/organizations/invitations/accept")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({ token: inv.body.devPreviewToken })
      .expect(200);

    await viewerAgent
      .post("/api/v1/calculations/run")
      .set("x-csrf-token", vReg.body.csrfToken)
      .send({ processSync: true })
      .expect(403);
    await viewerAgent.get("/api/v1/calculations/results").expect(200);
  });
});
