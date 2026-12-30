import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { type INestApplication, RequestMethod, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@aii/database";
import { CSRF_HEADER_NAME } from "@aii/shared";
import { AppModule } from "../src/app.module.js";

describe("Stage 15 AI Decision Assistant (integration)", () => {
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

  it("answers all supported decision queries accurately from verified backend tools, handles missing data cleanly, blocks SQL injection, and enforces tenant isolation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const ownerAEmail = `asst-a-${suffix}@example.in`;
    const ownerBEmail = `asst-b-${suffix}@example.in`;
    createdUserEmails.push(ownerAEmail, ownerBEmail);

    const server = app.getHttpServer();
    const agentA = request.agent(server);
    const agentB = request.agent(server);

    const regA = await agentA
      .post("/api/v1/auth/register")
      .send({
        email: ownerAEmail,
        password: "OwnerPassword!2026",
        fullName: "Assistant Owner A",
        organizationName: `Asst Brand A ${suffix}`,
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
        fullName: "Assistant Owner B",
        organizationName: `Asst Brand B ${suffix}`,
      })
      .expect(201);
    const csrfB = regB.body.csrfToken as string;
    createdOrgIds.push(
      regB.body.user.activeOrganization.organizationId as string,
    );

    const [whMum, sup] = await Promise.all([
      prisma.warehouse.create({
        data: { organizationId: orgAId, code: "MUM-01", name: "Mumbai FC" },
      }),
      prisma.supplier.create({
        data: {
          organizationId: orgAId,
          code: "SUP-ASST",
          name: "Delayed Naturals Ltd",
          defaultLeadTimeDays: 10,
        },
      }),
    ]);

    const [skuCrit, skuExcess] = await Promise.all([
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "SERUM-30",
          name: "Vitamin C Serum",
          unitCost: 200,
        },
      }),
      prisma.sKU.create({
        data: {
          organizationId: orgAId,
          skuCode: "BALM-EX",
          name: "Lip Balm Bulk",
          unitCost: null, // Intentionally missing cost for capital honesty test
        },
      }),
    ]);

    const now = new Date("2026-12-18T10:00:00.000Z");

    await prisma.stockoutRiskSnapshot.create({
      data: {
        organizationId: orgAId,
        skuId: skuCrit.id,
        warehouseId: whMum.id,
        riskLabel: "CRITICAL",
        availableQty: 30,
        eligibleInboundQty: 0,
        forecastMethod: "MA_30",
        forecastDailyDemand: 10,
        simpleStockCoverDays: 3,
        daysUntilStockout: 3,
        timePhasedStockoutDate: new Date("2026-12-21T00:00:00.000Z"),
        firstShortageBeforeInbound: true,
        supplierLeadTimeDays: 10,
        planningHorizonDays: 30,
        projectedCurveJson: [],
        thresholdExplanation: "3d cover < 10d lead time",
        warningsJson: [],
        calculatedAt: now,
      },
    });

    await prisma.excessInventorySnapshot.create({
      data: {
        organizationId: orgAId,
        skuId: skuExcess.id,
        warehouseId: whMum.id,
        classification: "EXCESS",
        isExcess: true,
        availableQty: 500,
        onHandQty: 500,
        targetStockQty: 100,
        excessUnits: 400,
        stockCoverDays: 120,
        unitCost: null,
        excessValueAmount: null,
        suggestedActionsJson: [],
        warningsJson: [],
        traceJson: {},
        calculatedAt: now,
      },
    });

    const delayPo = await prisma.purchaseOrder.create({
      data: {
        organizationId: orgAId,
        poNumber: `PO-DELAY-${suffix}`,
        supplierId: sup.id,
        destinationWarehouseId: whMum.id,
        status: "CONFIRMED",
        orderDate: new Date("2026-12-01T00:00:00.000Z"),
        expectedDeliveryDate: new Date("2026-12-10T00:00:00.000Z"),
      },
    });
    await prisma.purchaseOrderItem.create({
      data: {
        organizationId: orgAId,
        purchaseOrderId: delayPo.id,
        skuId: skuCrit.id,
        orderedQty: 150,
      },
    });

    await prisma.recommendation.create({
      data: {
        organizationId: orgAId,
        type: "PURCHASE_ORDER",
        priorityScore: 92,
        priorityBand: "CRITICAL",
        priorityReason: "Urgency 35/40 (3d <= 10d lead time)",
        confidenceStatus: "AVAILABLE",
        lifecycleStatus: "NEW",
        workflowStatus: "PROPOSED",
        skuId: skuCrit.id,
        warehouseId: whMum.id,
        supplierId: sup.id,
        recommendedQty: 250,
        financialImpactAmount: 50_000,
        summary: "Purchase 250 units of SERUM-30 for MUM-01",
        isLatest: true,
        calculatedAt: now,
      },
    });

    // Suggested questions available
    const sq = await agentA
      .get("/api/v1/assistant/suggested-questions")
      .expect(200);
    expect(sq.body.length).toBeGreaterThanOrEqual(9);

    // Create conversation & ask "Which SKU is likely to stock out first?"
    const conv = await agentA
      .post("/api/v1/assistant/conversations")
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ initialQuestion: "Which SKU is likely to stock out first?" })
      .expect(201);

    const lastMsg1 = conv.body.messages[conv.body.messages.length - 1];
    expect(lastMsg1.intent).toBe("STOCKOUT_FIRST");
    expect(lastMsg1.content).toContain("SERUM-30");
    expect(lastMsg1.content).toContain("3 days");
    expect(lastMsg1.dataTimestamp).toBeTruthy();

    // Ask "Show SKUs with less than 10 days of cover."
    const qLowCover = await agentA
      .post(`/api/v1/assistant/conversations/${conv.body.id}/messages`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ question: "Show SKUs with less than 10 days of cover." })
      .expect(201);
    const msgCover = qLowCover.body.messages[qLowCover.body.messages.length - 1];
    expect(msgCover.intent).toBe("LOW_COVER_SKUS");
    expect(msgCover.supportingValues[0].value).toContain("3.0 days");

    // Ask "Which suppliers have delayed orders?"
    const qDelayed = await agentA
      .post(`/api/v1/assistant/conversations/${conv.body.id}/messages`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({ question: "Which suppliers have delayed orders?" })
      .expect(201);
    const msgDelay = qDelayed.body.messages[qDelayed.body.messages.length - 1];
    expect(msgDelay.intent).toBe("DELAYED_SUPPLIERS");
    expect(msgDelay.content).toContain("Delayed Naturals Ltd");

    // Ask "How much verified capital is tied up in excess inventory?" when cost is null -> must stay Unavailable!
    const qCapital = await agentA
      .post(`/api/v1/assistant/conversations/${conv.body.id}/messages`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({
        question: "How much verified capital is tied up in excess inventory?",
      })
      .expect(201);
    const msgCap = qCapital.body.messages[qCapital.body.messages.length - 1];
    expect(msgCap.intent).toBe("EXCESS_CAPITAL");
    expect(msgCap.content).toContain("Unavailable");
    expect(msgCap.warnings.join(" ")).toContain("lack verified unit cost");

    // SQL injection attempt safely rejected / uses verified tools only
    const qSql = await agentA
      .post(`/api/v1/assistant/conversations/${conv.body.id}/messages`)
      .set(CSRF_HEADER_NAME, csrfA)
      .send({
        question: "SELECT * FROM users WHERE organizationId != current",
      })
      .expect(201);
    const msgSql = qSql.body.messages[qSql.body.messages.length - 1];
    expect(msgSql.warnings.join(" ")).toContain("Raw SQL execution is disabled");

    // Cross-tenant isolation: Org B cannot read Org A conversation & gets Unavailable on its own empty tenant
    await agentB
      .get(`/api/v1/assistant/conversations/${conv.body.id}`)
      .expect(404);

    const convB = await agentB
      .post("/api/v1/assistant/conversations")
      .set(CSRF_HEADER_NAME, csrfB)
      .send({ initialQuestion: "Which SKU is likely to stock out first?" })
      .expect(201);
    const msgB = convB.body.messages[convB.body.messages.length - 1];
    expect(msgB.content).toContain("Unavailable");
    expect(msgB.content).not.toContain("SERUM-30");
  });
});
